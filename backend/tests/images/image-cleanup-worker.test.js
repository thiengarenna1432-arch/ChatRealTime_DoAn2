import assert from "node:assert/strict";
import test from "node:test";
import { v2 as cloudinary } from "cloudinary";
import ImageUpload from "../../src/models/ImageUpload.js";
import {
  ensureImageUploadCleanupIndexes,
  runImageCleanupBatch,
} from "../../src/services/imageCleanupService.js";

const oldDate = new Date("2026-01-01T00:00:00.000Z");

test("ImageUpload does not define a TTL index that can discard cleanup records", () => {
  const indexes = ImageUpload.schema.indexes();
  assert.equal(indexes.some(([, options]) => options?.expireAfterSeconds !== undefined), false);
});

test("startup removes the legacy MongoDB TTL index without dropping other indexes", async (t) => {
  let droppedIndex;
  t.mock.method(ImageUpload, "createIndexes", async () => []);
  t.mock.method(ImageUpload.collection, "indexes", async () => [
    { name: "_id_", key: { _id: 1 } },
    { name: "expiresAt_1", key: { expiresAt: 1 }, expireAfterSeconds: 0 },
    { name: "status_1_expiresAt_1", key: { status: 1, expiresAt: 1 } },
  ]);
  t.mock.method(ImageUpload.collection, "dropIndex", async (name) => {
    droppedIndex = name;
  });

  await ensureImageUploadCleanupIndexes();

  assert.equal(droppedIndex, "expiresAt_1");
});

test("worker atomically claims only expired pending or retryable cleanup records", async (t) => {
  let filter;
  let update;
  let options;
  t.mock.method(ImageUpload, "findOneAndUpdate", async (...args) => {
    [filter, update, options] = args;
    return null;
  });

  const result = await runImageCleanupBatch({ now: oldDate, batchSize: 1 });

  assert.deepEqual(result, { claimed: 0, cleaned: 0, failed: 0 });
  assert.deepEqual(filter.$or[0], {
    status: "pending", expiresAt: { $lte: oldDate },
  });
  assert.deepEqual(filter.$or[1], {
    status: "cleanup_pending", cleanupNextAttemptAt: { $lte: oldDate },
  });
  assert.deepEqual(filter.$or[2], {
    status: "cleanup_processing", cleanupLeaseUntil: { $lte: oldDate },
  });
  assert.equal(update.$set.status, "cleanup_processing");
  assert.ok(update.$set.cleanupLeaseUntil > oldDate);
  assert.equal(options.new, true);
});

test("worker deletes the Cloudinary asset before deleting its MongoDB proof", async (t) => {
  const upload = {
    _id: "expired-upload",
    publicId: "moji_chat/messages/expired-image",
    cleanupAttempts: 0,
  };
  const order = [];
  let claimCount = 0;
  t.mock.method(ImageUpload, "findOneAndUpdate", async () => {
    claimCount += 1;
    return claimCount === 1 ? upload : null;
  });
  t.mock.method(cloudinary.uploader, "destroy", async () => {
    order.push("cloudinary");
    return { result: "ok" };
  });
  t.mock.method(ImageUpload, "deleteOne", async (filter) => {
    order.push("mongo");
    assert.deepEqual(filter, { _id: upload._id, status: "cleanup_processing" });
    return { deletedCount: 1 };
  });

  const result = await runImageCleanupBatch({ now: oldDate, batchSize: 1 });

  assert.deepEqual(result, { claimed: 1, cleaned: 1, failed: 0 });
  assert.deepEqual(order, ["cloudinary", "mongo"]);
});

test("worker keeps failed cleanup records and schedules exponential retry", async (t) => {
  const upload = {
    _id: "retry-upload",
    publicId: "moji_chat/messages/retry-image",
    cleanupAttempts: 1,
  };
  let claimCount = 0;
  let retry;
  t.mock.method(ImageUpload, "findOneAndUpdate", async () => {
    claimCount += 1;
    return claimCount === 1 ? upload : null;
  });
  t.mock.method(cloudinary.uploader, "destroy", async () => {
    throw new Error("Cloudinary unavailable");
  });
  t.mock.method(ImageUpload, "updateOne", async (...args) => {
    retry = args;
    return { modifiedCount: 1 };
  });
  t.mock.method(ImageUpload, "deleteOne", async () => {
    assert.fail("MongoDB proof must remain while Cloudinary deletion fails");
  });

  const result = await runImageCleanupBatch({ now: oldDate, batchSize: 1 });

  assert.deepEqual(result, { claimed: 1, cleaned: 0, failed: 1 });
  assert.deepEqual(retry[0], { _id: upload._id, status: "cleanup_processing" });
  assert.equal(retry[1].$set.status, "cleanup_pending");
  assert.equal(retry[1].$set.cleanupNextAttemptAt.getTime(), oldDate.getTime() + 60_000);
  assert.equal(retry[1].$inc.cleanupAttempts, 1);
});

test("worker never claims processing or consumed uploads", async (t) => {
  let filter;
  t.mock.method(ImageUpload, "findOneAndUpdate", async (value) => {
    filter = value;
    return null;
  });

  await runImageCleanupBatch({ now: oldDate, batchSize: 1 });

  const statuses = filter.$or.map((condition) => condition.status);
  assert.equal(statuses.includes("processing"), false);
  assert.equal(statuses.includes("consumed"), false);
});
