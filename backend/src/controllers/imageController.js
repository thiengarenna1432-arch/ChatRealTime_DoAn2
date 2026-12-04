import { imageService } from "../services/imageService.js";

export const uploadChatImage = async (req, res) => {
  try {
    const uploaded = await imageService.uploadConversationImage(req.file.buffer, {
      userId: req.user._id,
      conversationId: req.params.conversationId,
    });

    return res.status(201).json({
      imgUrl: uploaded.imgUrl,
      imageUploadToken: uploaded.imageUploadToken,
    });
  } catch (error) {
    console.error("Lỗi khi upload ảnh chat", error);
    return res.status(500).json({ message: "Không thể tải ảnh lên lúc này." });
  }
};
