import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import ImageUpload from "../../src/models/ImageUpload.js";
import { imageService } from "../../src/services/imageService.js";

const userId = "64b000000000000000000002";
const conversationId = "64b000000000000000000001";
const imgUrl = "https://res.cloudinary.com/demo/image/upload/v1/moji_chat/messages/chat";

test("image upload token is stored as a hash and atomically claimed once", async (t) => {
  const token = "random-server-issued-one-time-upload-token";
  let filter;
  let update;
  let options;
  const record = {
    _id: "upload-record",
    publicId: "moji_chat/messages/chat",
    imgUrl,
    userId,
    conversationId,
    status: "processing",
  };
  t.mock.method(ImageUpload, "findOneAndUpdate", async (...args) => {
    [filter, update, options] = args;
    return record;
  });

  const claimed = await imageService.claimImageUploadProof(token, {
    imgUrl, userId, conversationId,
  });

  assert.equal(claimed, record);
  assert.equal(filter.tokenHash, createHash("sha256").update(token).digest("hex"));
  assert.equal(filter.imgUrl, imgUrl);
  assert.equal(filter.userId, userId);
  assert.equal(filter.conversationId, conversationId);
  assert.equal(filter.status, "pending");
  assert.ok(filter.expiresAt.$gt instanceof Date);
  assert.equal(update.$set.status, "processing");
  assert.ok(update.$set.processingLeaseUntil instanceof Date);
  assert.deepEqual(options, { returnDocument: "after" });
});

test("invalid or missing upload tokens are rejected without querying MongoDB", async (t) => {
  const lookup = t.mock.method(ImageUpload, "findOneAndUpdate", async () => {
    assert.fail("invalid token must not query the upload record");
  });

  assert.equal(await imageService.claimImageUploadProof("", {
    imgUrl, userId, conversationId,
  }), null);
  assert.equal(await imageService.claimImageUploadProof("short", {
    imgUrl, userId, conversationId,
  }), null);
  assert.equal(lookup.mock.callCount(), 0);
});

test("an already claimed or expired upload token cannot be claimed again", async (t) => {
  const lookup = t.mock.method(ImageUpload, "findOneAndUpdate", async () => null);

  const result = await imageService.claimImageUploadProof(
    "random-server-issued-one-time-upload-token",
    { imgUrl, userId, conversationId }
  );

  assert.equal(result, null);
  assert.equal(lookup.mock.callCount(), 1);
});
