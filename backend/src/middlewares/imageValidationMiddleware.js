import mongoose from "mongoose";
import Conversation from "../models/Conversation.js";

const NO_ACCESS_MESSAGE =
  "Conversation không tồn tại hoặc bạn không có quyền truy cập";

// This middleware must run before Multer so non-members cannot make the
// server buffer an upload or send it to Cloudinary.
export const authorizeConversationImageUpload = async (req, res, next) => {
  try {
    const { conversationId } = req.params;
    if (!mongoose.isValidObjectId(conversationId)) {
      return res.status(404).json({ message: NO_ACCESS_MESSAGE });
    }

    const conversation = await Conversation.exists({
      _id: conversationId,
      "participants.userId": req.user._id,
    });

    if (!conversation) {
      return res.status(404).json({ message: NO_ACCESS_MESSAGE });
    }

    return next();
  } catch (error) {
    return next(error);
  }
};
