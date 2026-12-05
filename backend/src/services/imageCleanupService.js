import { deleteChatImageByPublicId } from "../middlewares/uploadMiddleware.js";
import ImageUpload from "../models/ImageUpload.js";
import Message from "../models/Message.js";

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
  { returnDocument: "after", sort: { expiresAt: 1, createdAt: 1 } }
);

// Recover a send that was interrupted after claiming its proof. The long
// processing lease avoids racing an ordinary message transaction. Before any
// deletion, check whether the message transaction committed.
const claimExpiredProcessing = (now) => ImageUpload.findOneAndUpdate(
  {
    $or: [
      { status: "processing", processingLeaseUntil: { $lte: now } },
      { status: "reconcile_processing", cleanupLeaseUntil: { $lte: now } },
    ],
  },
  {
    $set: {
      status: "reconcile_processing",
      cleanupLeaseUntil: new Date(now.getTime() + CLEANUP_LEASE_MS),
    },
  },
  { returnDocument: "after", sort: { processingLeaseUntil: 1, createdAt: 1 } }
);

const reconcileClaimedProcessing = async (upload, now) => {
  const persistedMessage = await Message.exists({
    conversationId: upload.conversationId,
    senderId: upload.userId,
    imgUrl: upload.imgUrl,
  });

  if (persistedMessage) {
    await ImageUpload.updateOne(
      { _id: upload._id, status: "reconcile_processing" },
      {
        $set: {
          status: "consumed",
          processingLeaseUntil: null,
          cleanupLeaseUntil: null,
        },
      }
    );
    return;
  }

  await ImageUpload.updateOne(
    { _id: upload._id, status: "reconcile_processing" },
    {
      $set: {
        status: "cleanup_pending",
        cleanupNextAttemptAt: now,
        cleanupLeaseUntil: null,
      },
    }
  );
};

const cleanupClaimedUpload = async (upload) => {
  if (!upload?.publicId?.startsWith(IMAGE_FOLDER_PREFIX)) {
    throw new Error("Public ID không thuộc thư mục ảnh chat được phép cleanup.");
  }

  const result = await deleteChatImageByPublicId(upload.publicId);
  if (!["ok", "not found"].includes(result?.result)) {
    throw new Error(`Cloudinary cleanup chưa xác nhận hoàn tất: ${result?.result ?? "không có kết quả"}`);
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
  let reconciled = 0;

  for (let index = 0; index < batchSize; index += 1) {
    const upload = await claimNextCleanup(now);
    if (!upload) {
      const processingUpload = await claimExpiredProcessing(now);
      if (!processingUpload) break;

      try {
        await reconcileClaimedProcessing(processingUpload, now);
        reconciled += 1;
      } catch (error) {
        failed += 1;
        try {
          // Keep the reconciliation claim recoverable after a worker crash.
          await ImageUpload.updateOne(
            { _id: processingUpload._id, status: "reconcile_processing" },
            {
              $set: {
                cleanupLeaseUntil: new Date(now.getTime() + CLEANUP_LEASE_MS),
                cleanupLastError: String(error?.message || error).slice(0, 500),
              },
            }
          );
        } catch (recordError) {
          console.error("Không thể lưu lease đối soát ảnh", recordError);
        }
        console.error("Không thể đối soát trạng thái ảnh đang gửi", error);
      }
      continue;
    }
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

  return { claimed, cleaned, failed, reconciled };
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
