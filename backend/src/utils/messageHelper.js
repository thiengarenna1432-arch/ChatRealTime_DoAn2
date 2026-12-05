import mongoose from "mongoose";
import Conversation from "../models/Conversation.js";
import Message from "../models/Message.js";
import ImageUpload from "../models/ImageUpload.js";

export class MessagePersistenceError extends Error {
  constructor(statusCode, message) {
    super(message);
    this.name = "MessagePersistenceError";
    this.statusCode = statusCode;
  }
}

export const buildConversationCounterUpdate = (participants, senderId) => {
  const senderKey = senderId.toString();
  const $set = {
    seenBy: [],
    [`unreadCounts.${senderKey}`]: 0,
  };
  const $inc = { __v: 1 };

  const uniqueMemberIds = new Set(
    participants.map((participant) =>
      (participant.userId?._id ?? participant.userId).toString()
    )
  );

  uniqueMemberIds.forEach((memberId) => {
    if (memberId !== senderKey) {
      $inc[`unreadCounts.${memberId}`] = 1;
    }
  });

  return { $set, $inc };
};

export const buildNewestMessageFilter = (conversationId, message) => {
  const messageId = message._id.toString();

  return {
    _id: conversationId,
    $or: [
      { lastMessageAt: { $exists: false } },
      { lastMessageAt: null },
      { lastMessageAt: { $lt: message.createdAt } },
      {
        lastMessageAt: message.createdAt,
        $or: [
          { "lastMessage._id": { $exists: false } },
          { "lastMessage._id": { $lt: messageId } },
        ],
      },
    ],
  };
};

export const updateConversationAfterCreateMessage = async (
  conversation,
  message,
  senderId,
  session
) => {
  const counterUpdate = buildConversationCounterUpdate(
    conversation.participants,
    senderId
  );

  const counterResult = await Conversation.updateOne(
    { _id: conversation._id },
    counterUpdate,
    { session }
  );

  if (counterResult.matchedCount === 0) {
    throw new MessagePersistenceError(
      404,
      "Không tìm thấy cuộc trò chuyện"
    );
  }

  await Conversation.updateOne(
    buildNewestMessageFilter(conversation._id, message),
    {
      $set: {
        lastMessageAt: message.createdAt,
        lastMessage: {
          _id: message._id.toString(),
          content: message.content,
          imgUrl: message.imgUrl,
          senderId,
          createdAt: message.createdAt,
        },
      },
    },
    { session }
  );

  const updatedConversation = await Conversation.findById(conversation._id)
    .session(session);

  if (!updatedConversation) {
    throw new MessagePersistenceError(
      404,
      "Không tìm thấy cuộc trò chuyện"
    );
  }

  return updatedConversation;
};

export const persistMessageTransaction = async ({
  conversationType,
  conversationId,
  recipientId,
  senderId,
  content,
  imgUrl,
  imageUploadId,
}) => {
  const session = await mongoose.startSession();

  try {
    return await session.withTransaction(
      async () => {
        let conversation;

        if (conversationType === "direct") {
          if (!mongoose.isValidObjectId(recipientId)) {
            throw new MessagePersistenceError(
              400,
              "recipientId không hợp lệ"
            );
          }

          if (conversationId) {
            if (!mongoose.isValidObjectId(conversationId)) {
              throw new MessagePersistenceError(
                400,
                "conversationId không hợp lệ"
              );
            }

            conversation = await Conversation.findById(conversationId)
              .session(session);

            if (!conversation) {
              throw new MessagePersistenceError(
                404,
                "Không tìm thấy cuộc trò chuyện"
              );
            }

            const participantIds = conversation.participants.map((participant) =>
              participant.userId.toString()
            );
            const isExactDirectPair =
              conversation.type === "direct" &&
              participantIds.length === 2 &&
              participantIds.includes(senderId.toString()) &&
              participantIds.includes(recipientId.toString());

            if (!isExactDirectPair) {
              throw new MessagePersistenceError(
                403,
                "Bạn không có quyền gửi tin nhắn trong cuộc trò chuyện này"
              );
            }
          } else {
            conversation = new Conversation({
              type: "direct",
              participants: [
                { userId: senderId, joinedAt: new Date() },
                { userId: recipientId, joinedAt: new Date() },
              ],
              unreadCounts: new Map(),
            });

            await conversation.save({ session });
          }
        } else if (conversationType === "group") {
          if (!mongoose.isValidObjectId(conversationId)) {
            throw new MessagePersistenceError(
              404,
              "Không tìm thấy cuộc trò chuyện"
            );
          }

          conversation = await Conversation.findById(conversationId)
            .session(session);

          if (!conversation) {
            throw new MessagePersistenceError(
              404,
              "Không tìm thấy cuộc trò chuyện"
            );
          }

          if (conversation.type !== "group") {
            throw new MessagePersistenceError(
              403,
              "Đây không phải cuộc trò chuyện nhóm"
            );
          }

          const isMember = conversation.participants.some(
            (participant) =>
              participant.userId.toString() === senderId.toString()
          );

          if (!isMember) {
            throw new MessagePersistenceError(
              403,
              "Bạn không ở trong group này."
            );
          }
        } else {
          throw new MessagePersistenceError(
            400,
            "Conversation type không hợp lệ"
          );
        }

        const [message] = await Message.create(
          [
            {
              conversationId: conversation._id,
              senderId,
              content,
              imgUrl,
            },
          ],
          { session }
        );

        // Commit image consumption atomically with the message transaction.
        if (imageUploadId) {
          const imageUpdate = await ImageUpload.updateOne(
            { _id: imageUploadId, status: "processing" },
            { $set: { status: "consumed", processingLeaseUntil: null } },
            { session }
          );
          if (imageUpdate.matchedCount === 0) {
            throw new MessagePersistenceError(
              409,
              "Ảnh upload không còn ở trạng thái hợp lệ để gửi"
            );
          }
        }

        const updatedConversation =
          await updateConversationAfterCreateMessage(
            conversation,
            message,
            senderId,
            session
          );

        return {
          message,
          conversation: updatedConversation,
        };
      },
      {
        readConcern: { level: "snapshot" },
        writeConcern: { w: "majority" },
        readPreference: "primary",
      }
    );
  } finally {
    await session.endSession();
  }
};

export const markConversationAsSeenIfUnchanged = (
  conversationId,
  userId,
  lastMessage,
  version
) => {
  return Conversation.findOneAndUpdate(
    {
      _id: conversationId,
      "participants.userId": userId,
      __v: version,
      "lastMessage._id": lastMessage._id.toString(),
      "lastMessage.createdAt": lastMessage.createdAt,
    },
    {
      $addToSet: { seenBy: userId },
      $set: { [`unreadCounts.${userId}`]: 0 },
      $inc: { __v: 1 },
    },
    { returnDocument: "after" }
  );
};

export const messagePersistence = { persist: persistMessageTransaction };

export const emitNewMessage = (io, conversation, message) => {
  const unreadCounts =
    conversation.unreadCounts instanceof Map
      ? Object.fromEntries(conversation.unreadCounts)
      : conversation.unreadCounts ?? {};

  io.to(conversation._id.toString()).emit("new-message", {
    message,
    conversation: {
      _id: conversation._id,
      lastMessage: conversation.lastMessage,
      lastMessageAt: conversation.lastMessageAt,
    },
    unreadCounts,
  });
};
