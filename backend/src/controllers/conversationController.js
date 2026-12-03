import mongoose from "mongoose";
import Conversation from "../models/Conversation.js";
import Message from "../models/Message.js";
import { io } from "../socket/index.js";
import { markConversationAsSeenIfUnchanged } from "../utils/messageHelper.js";
import {
  createMessageCursor,
  parseMessagePagination,
} from "../utils/messagePagination.js";

export const createConversation = async (req, res) => {
  try {
    const { type, name, memberIds } = req.body;
    const userId = req.user._id;

    if (
      !type ||
      (type === "group" && !name) ||
      !memberIds ||
      !Array.isArray(memberIds) ||
      memberIds.length === 0
    ) {
      return res
        .status(400)
        .json({ message: "Tên nhóm và danh sách thành viên là bắt buộc" });
    }

    let conversation;

    if (type === "direct") {
      const participantId = memberIds[0];

      conversation = await Conversation.findOne({
        type: "direct",
        "participants.userId": { $all: [userId, participantId] },
      });

      if (!conversation) {
        conversation = new Conversation({
          type: "direct",
          participants: [{ userId }, { userId: participantId }],
          lastMessageAt: new Date(),
        });

        await conversation.save();
      }
    }

    if (type === "group") {
      conversation = new Conversation({
        type: "group",
        participants: [{ userId }, ...memberIds.map((id) => ({ userId: id }))],
        group: {
          name,
          createdBy: userId,
        },
        lastMessageAt: new Date(),
      });

      await conversation.save();
    }

    if (!conversation) {
      return res.status(400).json({ message: "Conversation type không hợp lệ" });
    }

    await conversation.populate([
      { path: "participants.userId", select: "displayName avatarUrl" },
      {
        path: "seenBy",
        select: "displayName avatarUrl",
      },
      { path: "lastMessage.senderId", select: "displayName avatarUrl" },
    ]);

    const participants = (conversation.participants || []).map((p) => ({
      _id: p.userId?._id,
      displayName: p.userId?.displayName,
      avatarUrl: p.userId?.avatarUrl ?? null,
      joinedAt: p.joinedAt,
    }));

    const formatted = { ...conversation.toObject(), participants };

    if (type === "group") {
      memberIds.forEach((userId) => {
        io.to(userId).emit("new-group", formatted);
      });
    }

    if (type === "direct") {
      io.to(userId).emit("new-group", formatted);
      io.to(memberIds[0]).emit("new-group", formatted);
    }

    return res.status(201).json({ conversation: formatted });
  } catch (error) {
    console.error("Lỗi khi tạo conversation", error);
    return res.status(500).json({ message: "Lỗi hệ thống" });
  }
};

export const getConversations = async (req, res) => {
  try {
    const userId = req.user._id;
    const conversations = await Conversation.find({
      "participants.userId": userId,
    })
      .sort({ lastMessageAt: -1, updatedAt: -1 })
      .populate({
        path: "participants.userId",
        select: "displayName avatarUrl",
      })
      .populate({
        path: "lastMessage.senderId",
        select: "displayName avatarUrl",
      })
      .populate({
        path: "seenBy",
        select: "displayName avatarUrl",
      });

    const formatted = conversations.map((convo) => {
      const participants = (convo.participants || []).map((p) => ({
        _id: p.userId?._id,
        displayName: p.userId?.displayName,
        avatarUrl: p.userId?.avatarUrl ?? null,
        joinedAt: p.joinedAt,
      }));

      return {
        ...convo.toObject(),
        unreadCounts: convo.unreadCounts || {},
        participants,
      };
    });

    return res.status(200).json({ conversations: formatted });
  } catch (error) {
    console.error("Lỗi xảy ra khi lấy conversations", error);
    return res.status(500).json({ message: "Lỗi hệ thống" });
  }
};

export const getMessages = async (req, res) => {
  try {
    const { conversationId } = req.params;
    const { limit = 50, cursor } = req.query;
    const pagination = parseMessagePagination(limit, cursor);

    if (pagination.error) {
      return res.status(400).json({ message: pagination.error });
    }

    // Do not disclose whether a conversation exists to non-members.
    if (!mongoose.isValidObjectId(conversationId)) {
      return res.status(404).json({
        message: "Conversation không tồn tại hoặc bạn không có quyền truy cập",
      });
    }

    const isMember = await Conversation.exists({
      _id: conversationId,
      "participants.userId": req.user._id,
    });

    if (!isMember) {
      return res.status(404).json({
        message: "Conversation không tồn tại hoặc bạn không có quyền truy cập",
      });
    }

    const query = { conversationId };

    if (pagination.cursor) {
      const { createdAt, id } = pagination.cursor;
      query.$or = id
        ? [
            { createdAt: { $lt: createdAt } },
            { createdAt, _id: { $lt: new mongoose.Types.ObjectId(id) } },
          ]
        : [{ createdAt: { $lt: createdAt } }];
    }

    let messages = await Message.find(query)
      .sort({ createdAt: -1, _id: -1 })
      .limit(pagination.pageSize + 1);

    let nextCursor = null;

    if (messages.length > pagination.pageSize) {
      nextCursor = createMessageCursor(messages[pagination.pageSize - 1]);
      messages = messages.slice(0, pagination.pageSize);
    }

    messages = messages.reverse();

    return res.status(200).json({
      messages,
      nextCursor,
    });
  } catch (error) {
    console.error("Lỗi xảy ra khi lấy messages", error);
    return res.status(500).json({ message: "Lỗi hệ thống" });
  }
};

export const getUserConversationsForSocketIO = async (userId) => {
  try {
    const conversations = await Conversation.find(
      { "participants.userId": userId },
      { _id: 1 },
    );

    return conversations.map((c) => c._id.toString());
  } catch (error) {
    console.error("Lỗi khi fetch conversations: ", error);
    return [];
  }
};

export const markAsSeen = async (req, res) => {
  try {
    const { conversationId } = req.params;
    const userId = req.user._id.toString();

    if (!mongoose.isValidObjectId(conversationId)) {
      return res.status(404).json({
        message: "Conversation không tồn tại hoặc bạn không có quyền truy cập",
      });
    }

    // Fetch only conversations the current user is a participant of.
    const conversation = await Conversation.findOne({
      _id: conversationId,
      "participants.userId": userId,
    }).lean();

    if (!conversation) {
      return res.status(404).json({
        message: "Conversation không tồn tại hoặc bạn không có quyền truy cập",
      });
    }

    const last = conversation.lastMessage;

    if (!last) {
      return res.status(200).json({ message: "Không có tin nhắn để mark as seen" });
    }

    if (last.senderId.toString() === userId) {
      return res.status(200).json({ message: "Sender không cần mark as seen" });
    }

    // Compare the conversation version and last-message watermark so a
    // concurrent send cannot be cleared using a stale read snapshot.
    const updated = await markConversationAsSeenIfUnchanged(
      conversationId,
      userId,
      last,
      conversation.__v ?? 0
    );

    if (!updated) {
      const current = await Conversation.findOne({
        _id: conversationId,
        "participants.userId": userId,
      }).lean();

      if (!current) {
        return res.status(404).json({
          message: "Conversation không tồn tại hoặc bạn không có quyền truy cập",
        });
      }

      return res.status(409).json({
        message:
          "Có tin nhắn mới trong lúc đánh dấu đã xem. Vui lòng tải lại cuộc trò chuyện trước khi thử lại.",
        myUnreadCount: current.unreadCounts?.[userId] ?? 0,
      });
    }

    io.to(conversationId).emit("read-message", {
      conversation: updated,
      lastMessage: {
        _id: updated?.lastMessage._id,
        content: updated?.lastMessage.content,
        createdAt: updated?.lastMessage.createdAt,
        sender: {
          _id: updated?.lastMessage.senderId,
        },
      },
    });

    return res.status(200).json({
      message: "Marked as seen",
      seenBy: updated?.seenBy || [],
      myUnreadCount: updated?.unreadCounts[userId] || 0,
    });
  } catch (error) {
    console.error("Lỗi khi mark as seen", error);
    return res.status(500).json({ message: "Lỗi hệ thống" });
  }
};
