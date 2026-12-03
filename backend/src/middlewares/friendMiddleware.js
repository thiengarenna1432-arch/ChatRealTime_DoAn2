import mongoose from "mongoose";
import Conversation from "../models/Conversation.js";
import Friend from "../models/Friend.js";

const pair = (a, b) => (a < b ? [a, b] : [b, a]);

export const checkFriendship = async (req, res, next) => {
  try {
    const currentUserId = req.user._id.toString().toLowerCase();
    const body = req.body ?? {};
    const recipientId = body.recipientId;
    const memberIds = body.memberIds;

    if (memberIds !== undefined && !Array.isArray(memberIds)) {
      return res
        .status(400)
        .json({ message: "memberIds phải là một danh sách" });
    }

    const hasRecipient =
      recipientId !== undefined &&
      recipientId !== null &&
      recipientId !== "";
    const suppliedMemberIds = Array.isArray(memberIds) ? memberIds : [];

    if (!hasRecipient && suppliedMemberIds.length === 0) {
      return res
        .status(400)
        .json({ message: "Cần cung cấp recipientId hoặc memberIds" });
    }

    // Check every supplied identity. recipientId must never short-circuit
    // authorization of the separate memberIds list used to create a group.
    const candidateIds = [
      ...(hasRecipient ? [recipientId] : []),
      ...suppliedMemberIds,
    ];

    const invalidIds = candidateIds.filter(
      (id) =>
        typeof id !== "string" ||
        !mongoose.isValidObjectId(id) ||
        currentUserId === id.toLowerCase()
    );

    if (invalidIds.length > 0) {
      return res.status(400).json({
        message: hasRecipient
          ? "recipientId hoặc memberIds không hợp lệ"
          : "memberIds chứa ID không hợp lệ",
      });
    }

    // Normalize and de-duplicate IDs so casing differences cannot bypass
    // the self-invite check or cause redundant friendship lookups.
    const uniqueMemberIds = [
      ...new Set(candidateIds.map((id) => id.toLowerCase())),
    ];

    const friendChecks = uniqueMemberIds.map(async (memberId) => {
      const [userA, userB] = pair(currentUserId, memberId);
      const friend = await Friend.findOne({ userA, userB });
      return friend ? null : memberId;
    });

    const results = await Promise.all(friendChecks);
    const notFriends = results.filter(Boolean);

    if (notFriends.length > 0) {
      if (hasRecipient && suppliedMemberIds.length === 0) {
        return res
          .status(403)
          .json({ message: "Bạn chưa kết bạn với người này" });
      }

      return res
        .status(403)
        .json({ message: "Bạn chỉ có thể thêm bạn bè vào nhóm.", notFriends });
    }

    return next();
  } catch (error) {
    console.error("Lỗi xảy ra khi checkFriendship:", error);
    return res.status(500).json({ message: "Lỗi hệ thống" });
  }
};

export const checkGroupMembership = async (req, res, next) => {
  try {
    const { conversationId } = req.body;
    const userId = req.user._id;

    const conversation = await Conversation.findById(conversationId);

    if (!conversation) {
      return res.status(404).json({ message: "Không tìm thấy cuộc trò chuyện" });
    }

    if (conversation.type !== "group") {
      return res.status(403).json({ message: "Đây không phải cuộc trò chuyện nhóm" });
    }

    const isMember = conversation.participants.some(
      (p) => p.userId.toString() === userId.toString()
    );

    if (!isMember) {
      return res.status(403).json({ message: "Bạn không ở trong group này." });
    }

    req.conversation = conversation;

    next();
  } catch (error) {
    console.error("Lỗi checkGroupMembership:", error);
    return res.status(500).json({ message: "Lỗi hệ thống" });
  }
};
