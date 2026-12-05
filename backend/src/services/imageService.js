import { createHash, randomBytes } from "node:crypto";
import {
  deleteChatImageByPublicId,
  uploadChatImageFromBuffer,
} from "../middlewares/uploadMiddleware.js";
import ImageUpload from "../models/ImageUpload.js";

const IMAGE_PROOF_TTL_MS = 15 * 60 * 1000;
const IMAGE_FOLDER_PREFIX = "moji_chat/messages/";
const CLEANUP_RETRY_BASE_MS = 30 * 1000;
const PROCESSING_LEASE_MS = 24 * 60 * 60 * 1000;

const hashToken = (token) =>
  createHash("sha256").update(token).digest("hex");

const uploadConversationImage = async (buffer, ownership) => {
  const result = await uploadChatImageFromBuffer(buffer);

  if (!result?.secure_url || !result?.public_id) {
    throw new Error("Cloudinary không trả về URL ảnh hợp lệ.");
  }

  if (!result.public_id.startsWith(IMAGE_FOLDER_PREFIX)) {
    try {
      await deleteChatImageByPublicId(result.public_id);
    } catch (cleanupError) {
      console.error("Không thể dọn ảnh Cloudinary có public ID ngoài thư mục chat", cleanupError);
    }
    throw new Error("Cloudinary trả về public_id không thuộc thư mục ảnh chat.");
  }

  const imageUploadToken = randomBytes(32).toString("base64url");
  try {
    await ImageUpload.create({
      userId: ownership.userId,
      conversationId: ownership.conversationId,
      imgUrl: result.secure_url,
      publicId: result.public_id,
      tokenHash: hashToken(imageUploadToken),
      expiresAt: new Date(Date.now() + IMAGE_PROOF_TTL_MS),
    });
  } catch (error) {
    try {
      await deleteChatImageByPublicId(result.public_id);
    } catch (cleanupError) {
      console.error("Không thể dọn ảnh Cloudinary khi lưu thông tin upload thất bại", cleanupError);
    }
    throw error;
  }

  return {
    imgUrl: result.secure_url,
    imageUploadToken,
  };
};

// Atomic pending -> processing transition makes the upload token single-use,
// including when the backend runs on multiple instances.
const claimImageUploadProof = async (token, { imgUrl, userId, conversationId }) => {
  if (typeof token !== "string" || token.length < 32 || token.length > 256) {
    return null;
  }

  const now = new Date();
  return ImageUpload.findOneAndUpdate(
    {
      tokenHash: hashToken(token),
      imgUrl,
      userId,
      conversationId,
      status: "pending",
      expiresAt: { $gt: now },
    },
    { $set: {
      status: "processing",
      processingLeaseUntil: new Date(now.getTime() + PROCESSING_LEASE_MS),
    } },
    { returnDocument: "after" }
  );
};

const markImageUploadConsumed = async (claims) => {
  if (!claims?._id) return;
  await ImageUpload.updateOne(
    { _id: claims._id, status: "processing" },
    { $set: { status: "consumed", processingLeaseUntil: null } }
  );
};

const deleteUploadedImage = async (claims) => {
  if (!claims?.publicId?.startsWith(IMAGE_FOLDER_PREFIX)) return;

  try {
    await deleteChatImageByPublicId(claims.publicId);
    if (claims._id) {
      await ImageUpload.deleteOne({ _id: claims._id, status: "processing" });
    }
  } catch (error) {
    if (claims._id) {
      try {
        await ImageUpload.updateOne(
          { _id: claims._id, status: "processing" },
          {
            $set: {
              status: "cleanup_pending",
              cleanupNextAttemptAt: new Date(Date.now() + CLEANUP_RETRY_BASE_MS),
              cleanupLastError: String(error?.message || error).slice(0, 500),
            },
            $inc: { cleanupAttempts: 1 },
          }
        );
      } catch (recordError) {
        console.error("Không thể lưu trạng thái chờ thử lại cleanup ảnh", recordError);
      }
    }
    throw error;
  }
};

export const imageService = {
  uploadConversationImage,
  claimImageUploadProof,
  markImageUploadConsumed,
  deleteUploadedImage,
};
