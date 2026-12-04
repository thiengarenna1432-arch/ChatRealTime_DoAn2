import { uploadChatImageFromBuffer } from "../middlewares/uploadMiddleware.js";

const uploadConversationImage = async (buffer) => {
  const result = await uploadChatImageFromBuffer(buffer);

  if (!result?.secure_url) {
    throw new Error("Cloudinary không trả về URL ảnh hợp lệ.");
  }

  return {
    imgUrl: result.secure_url,
    publicId: result.public_id,
  };
};

export const imageService = { uploadConversationImage };
