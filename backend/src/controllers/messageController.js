import {
  emitNewMessage,
  MessagePersistenceError,
  messagePersistence,
} from "../utils/messageHelper.js";
import { imageService } from "../services/imageService.js";
import { io } from "../socket/index.js";

const isTrustedCloudinaryImageUrl = (value) => {
  if (typeof value !== "string" || !value.trim()) return false;
  try {
    const url = new URL(value);
    const segments = url.pathname.split("/").filter(Boolean);
    return url.protocol === "https:" && url.hostname === "res.cloudinary.com" &&
      !url.username && !url.password && segments.length >= 4 &&
      segments[1] === "image" && segments[2] === "upload";
  } catch {
    return false;
  }
};

export const validateMessagePayload = (content, imgUrl) => {
  const normalizedContent = typeof content === "string" ? content.trim() : "";
  const normalizedImgUrl = typeof imgUrl === "string" ? imgUrl.trim() : "";
  if (!normalizedContent && !normalizedImgUrl) {
    return { error: "Tin nhắn phải có nội dung hoặc hình ảnh" };
  }
  if (normalizedImgUrl && !isTrustedCloudinaryImageUrl(normalizedImgUrl)) {
    return { error: "Đường dẫn hình ảnh không hợp lệ" };
  }
  return {
    content: normalizedContent || undefined,
    imgUrl: normalizedImgUrl || undefined,
  };
};

const getImageClaims = async (req, payload, conversationId) => {
  if (!payload.imgUrl) {
    if (req.body.imageUploadToken) {
      return { error: "Thông tin xác thực ảnh không hợp lệ" };
    }
    return { claims: null };
  }

  if (!conversationId) {
    return { error: "Cần conversationId khi gửi ảnh" };
  }

  const claims = await imageService.claimImageUploadProof(
    req.body.imageUploadToken,
    {
      imgUrl: payload.imgUrl,
      userId: req.user._id,
      conversationId,
    }
  );

  return claims
    ? { claims }
    : { error: "Ảnh chưa được upload hợp lệ hoặc thông tin upload đã hết hạn" };
};

const persistWithImageCleanup = async (input, claims) => {
  try {
    return await messagePersistence.persist(input);
  } catch (error) {
    if (claims) {
      try {
        await imageService.deleteUploadedImage(claims);
      } catch (cleanupError) {
        // Preserve the original persistence error; cleanup failure is logged for follow-up.
        console.error("Không thể dọn ảnh Cloudinary sau khi gửi tin nhắn thất bại", cleanupError);
      }
    }
    throw error;
  }
};

export const sendDirectMessage = async (req, res) => {
  try {
    const { recipientId, content, conversationId, imgUrl } = req.body;
    const senderId = req.user._id;
    const payload = validateMessagePayload(content, imgUrl);
    if (payload.error) return res.status(400).json({ message: payload.error });

    const image = await getImageClaims(req, payload, conversationId);
    if (image.error) return res.status(400).json({ message: image.error });

    const { message, conversation } = await persistWithImageCleanup({
      conversationType: "direct",
      conversationId,
      recipientId,
      senderId,
      ...payload,
    }, image.claims);

    if (image.claims) {
      try {
        await imageService.markImageUploadConsumed(image.claims);
      } catch (error) {
        // Persistence already committed. Keep the record in processing on update failure so cleanup never risks deleting a sent image.
        console.error("Không thể đánh dấu ảnh đã được sử dụng", error);
      }
    }

    // Socket.IO must only notify clients after MongoDB has committed.
    emitNewMessage(io, conversation, message);

    return res.status(201).json({ message });
  } catch (error) {
    console.error("Lỗi xảy ra khi gửi tin nhắn trực tiếp", error);

    if (error instanceof MessagePersistenceError) {
      return res.status(error.statusCode).json({ message: error.message });
    }

    return res.status(500).json({ message: "Lỗi hệ thống" });
  }
};

export const sendGroupMessage = async (req, res) => {
  try {
    const { conversationId, content, imgUrl } = req.body;
    const senderId = req.user._id;
    const targetConversationId = req.conversation?._id ?? conversationId;
    const payload = validateMessagePayload(content, imgUrl);
    if (payload.error) return res.status(400).json({ message: payload.error });

    const image = await getImageClaims(req, payload, targetConversationId);
    if (image.error) return res.status(400).json({ message: image.error });

    const { message, conversation } = await persistWithImageCleanup({
      conversationType: "group",
      conversationId: targetConversationId,
      senderId,
      ...payload,
    }, image.claims);

    if (image.claims) {
      try {
        await imageService.markImageUploadConsumed(image.claims);
      } catch (error) {
        // Persistence already committed. Keep the record in processing on update failure so cleanup never risks deleting a sent image.
        console.error("Không thể đánh dấu ảnh đã được sử dụng", error);
      }
    }

    // Socket.IO must only notify clients after MongoDB has committed.
    emitNewMessage(io, conversation, message);

    return res.status(201).json({ message });
  } catch (error) {
    console.error("Lỗi xảy ra khi gửi tin nhắn nhóm", error);

    if (error instanceof MessagePersistenceError) {
      return res.status(error.statusCode).json({ message: error.message });
    }

    return res.status(500).json({ message: "Lỗi hệ thống" });
  }
};
