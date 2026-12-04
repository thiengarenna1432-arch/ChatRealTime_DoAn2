import { deleteChatImageByPublicId } from "../middlewares/uploadMiddleware.js";
import ImageUpload from "../models/ImageUpload.js";

const IMAGE_FOLDER_PREFIX = "moji_chat/messages/";
const DEFAULT_INTERVAL_MS = 60 * 1000;
const CLEANUP_LEASE_MS = 60 * 1000;
const RETRY_BASE_MS = 30 * 1000;
const RETRY_MAX_MS = 15 * 60 * 1000;
const DEFAULT_BATCH_SIZE = 20;

const retryDelay = (attempt) => Math.min(
  RETRY_BASE_MS * (2 ** Math.max(0, attempt - 1)),
  RETRY_MAX_MS
);

// Mongoose does not automatically remove an index that was deleted from the
// schema. Drop only the legacy expiresAt TTL index so it cannot erase retry
// records before their Cloudinary asset has been deleted.
export const ensureImageUploadCleanupIndexes = async () => {
  await ImageUpload.createIndexes();
  const indexes = await ImageUpload.collection.indexes();
  const legacyTtlIndex = indexes.find((index) =>
    index.expireAfterSeconds === 0 &&
    index.key?.expiresAt === 1 &&
    Object.keys(index.key).length === 1
  );

  if (legacyTtlIndex) {
    await ImageUpload.collection.dropIndex(legacyTtlIndex.name);
  }
};

const claimNextCleanup = (now) => ImageUpload.findOneAndUpdate(
  {
    $or: [
      { status: "pending", expiresAt: { $lte: now } },
      { status: "cleanup_pending", cleanupNextAttemptAt: { $lte: now } },
      { status: "cleanup_processing", cleanupLeaseUntil: { $lte: now } },
    ],
  },
  {
    $set: {
      status: "cleanup_processing",
      cleanupLeaseUntil: new Date(now.getTime() + CLEANUP_LEASE_MS),
    },
  },
  { new: true, sort: { expiresAt: 1, createdAt: 1 } }
);

const cleanupClaimedUpload = async (upload) => {
  if (!upload?.publicId?.startsWith(IMAGE_FOLDER_PREFIX)) {
    throw new Error("Public ID không thuộc thư mục ảnh chat được phép cleanup.");
  }

  const result = await deleteChatImageByPublicId(upload.publicId);
  if (result?.result && !["ok", "not found"].includes(result.result)) {
    throw new Error(`Cloudinary cleanup chưa hoàn tất: ${result.result}`);
  }

  // Delete the proof only after Cloudinary confirms deletion (or that the
  // asset is already absent). "not found" makes retries idempotent.
  await ImageUpload.deleteOne({
    _id: upload._id,
    status: "cleanup_processing",
  });
};

const recordCleanupFailure = async (upload, error, now) => {
  const attempts = Number(upload.cleanupAttempts || 0) + 1;
  await ImageUpload.updateOne(
    { _id: upload._id, status: "cleanup_processing" },
    {
      $set: {
        status: "cleanup_pending",
        cleanupNextAttemptAt: new Date(now.getTime() + retryDelay(attempts)),
        cleanupLeaseUntil: null,
        cleanupLastError: String(error?.message || error).slice(0, 500),
      },
      $inc: { cleanupAttempts: 1 },
    }
  );
};

export const runImageCleanupBatch = async ({
  now = new Date(),
  batchSize = DEFAULT_BATCH_SIZE,
} = {}) => {
  let claimed = 0;
  let cleaned = 0;
  let failed = 0;

  for (let index = 0; index < batchSize; index += 1) {
    const upload = await claimNextCleanup(now);
    if (!upload) break;
    claimed += 1;

    try {
      await cleanupClaimedUpload(upload);
      cleaned += 1;
    } catch (error) {
      failed += 1;
      try {
        await recordCleanupFailure(upload, error, now);
      } catch (recordError) {
        // The lease lets another worker recover this record after a crash.
        console.error("Không thể lưu lịch thử lại cleanup ảnh", recordError);
      }
      console.error("Cleanup ảnh Cloudinary thất bại; sẽ thử lại", error);
    }
  }

  return { claimed, cleaned, failed };
};

export const startImageCleanupWorker = ({
  intervalMs = DEFAULT_INTERVAL_MS,
  batchSize = DEFAULT_BATCH_SIZE,
} = {}) => {
  const run = () => runImageCleanupBatch({ batchSize }).catch((error) => {
    console.error("Worker cleanup ảnh gặp lỗi", error);
  });

  void run();
  const timer = setInterval(run, intervalMs);
  timer.unref?.();
  return () => clearInterval(timer);
};
