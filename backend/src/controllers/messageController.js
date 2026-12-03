import {
  emitNewMessage,
  MessagePersistenceError,
  persistMessageTransaction,
} from "../utils/messageHelper.js";
import { io } from "../socket/index.js";

export const sendDirectMessage = async (req, res) => {
  try {
    const { recipientId, content, conversationId } = req.body;
    const senderId = req.user._id;

    if (!content) {
      return res.status(400).json({ message: "Thiếu nội dung" });
    }

    const { message, conversation } = await persistMessageTransaction({
      conversationType: "direct",
      conversationId,
      recipientId,
      senderId,
      content,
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
    const { conversationId, content } = req.body;
    const senderId = req.user._id;

    if (!content) {
      return res.status(400).json("Thiếu nội dung");
    }

    const { message, conversation } = await persistMessageTransaction({
      conversationType: "group",
      conversationId: req.conversation?._id ?? conversationId,
      senderId,
      content,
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
