import {
  emitNewMessage,
  MessagePersistenceError,
  persistMessageTransaction,
} from "../utils/messageHelper.js";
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

export const sendDirectMessage = async (req, res) => {
  try {
    const { recipientId, content, conversationId, imgUrl } = req.body;
    const senderId = req.user._id;
    const payload = validateMessagePayload(content, imgUrl);
    if (payload.error) return res.status(400).json({ message: payload.error });

    const { message, conversation } = await persistMessageTransaction({
      conversationType: "direct",
      conversationId,
      recipientId,
      senderId,
      ...payload,
    });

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
    const payload = validateMessagePayload(content, imgUrl);
    if (payload.error) return res.status(400).json({ message: payload.error });

    const { message, conversation } = await persistMessageTransaction({
      conversationType: "group",
      conversationId: req.conversation?._id ?? conversationId,
      senderId,
      ...payload,
    });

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
