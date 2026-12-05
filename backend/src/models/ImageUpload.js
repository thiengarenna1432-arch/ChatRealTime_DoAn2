import mongoose from "mongoose";

const imageUploadSchema = new mongoose.Schema({
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "User",
    required: true,
  },
  conversationId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "Conversation",
    required: true,
  },
  imgUrl: { type: String, required: true },
  publicId: { type: String, required: true },
  tokenHash: { type: String, required: true, unique: true },
  status: {
    type: String,
    enum: [
      "pending",
      "processing",
      "consumed",
      "cleanup_pending",
      "cleanup_processing",
      "reconcile_processing",
    ],
    default: "pending",
    required: true,
  },
  expiresAt: { type: Date, required: true },
  cleanupAttempts: { type: Number, default: 0, min: 0 },
  cleanupNextAttemptAt: { type: Date, default: null },
  cleanupLeaseUntil: { type: Date, default: null },
  processingLeaseUntil: { type: Date, default: null },
  cleanupLastError: { type: String, default: null },
}, { timestamps: true });

// TTL is intentionally disabled: the worker must delete Cloudinary first and
// only then remove the MongoDB proof, so failed cleanup remains retryable.
imageUploadSchema.index({ status: 1, expiresAt: 1 });
imageUploadSchema.index({ status: 1, cleanupNextAttemptAt: 1 });
imageUploadSchema.index({ status: 1, cleanupLeaseUntil: 1 });

const ImageUpload = mongoose.model("ImageUpload", imageUploadSchema);
export default ImageUpload;
