import multer from "multer";
import { v2 as cloudinary } from "cloudinary";

const MAX_CHAT_IMAGE_SIZE_BYTES = 5 * 1024 * 1024;

export const CHAT_IMAGE_MIME_TYPES = Object.freeze([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
]);

const chatImageMimeTypeSet = new Set(CHAT_IMAGE_MIME_TYPES);

const createCloudinaryUpload = (buffer, options) =>
  new Promise((resolve, reject) => {
    const uploadStream = cloudinary.uploader.upload_stream(
      options,
      (error, result) => {
        if (error) {
          reject(error);
        } else {
          resolve(result);
        }
      }
    );
    uploadStream.end(buffer);
  });

// Existing avatar middleware: retain its current 5 MB behavior.
export const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 1024 * 1024 * 5 },
});

export const uploadImageFromBuffer = (buffer, options = {}) =>
  createCloudinaryUpload(buffer, {
    folder: "moji_chat/avatars",
    resource_type: "image",
    transformation: [{ width: 200, height: 200, crop: "fill" }],
    ...options,
  });

// Chat images use a separate folder and are not cropped to avatar dimensions.
export const uploadChatImageFromBuffer = (buffer) =>
  createCloudinaryUpload(buffer, {
    folder: "moji_chat/messages",
    resource_type: "image",
  });

export const deleteChatImageByPublicId = (publicId) =>
  cloudinary.uploader.destroy(publicId, { resource_type: "image" });

export const chatImageUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_CHAT_IMAGE_SIZE_BYTES, files: 1 },
  fileFilter: (_req, file, callback) => {
    if (!chatImageMimeTypeSet.has(file.mimetype)) {
      const error = new Error("Chỉ chấp nhận ảnh JPEG, PNG, WebP hoặc GIF.");
      error.code = "IMAGE_TYPE_NOT_ALLOWED";
      return callback(error);
    }
    return callback(null, true);
  },
});

export const detectImageMimeType = (buffer) => {
  if (!Buffer.isBuffer(buffer)) return null;

  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return "image/jpeg";
  }

  if (
    buffer.length >= 8 &&
    buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
  ) return "image/png";

  if (
    buffer.length >= 12 &&
    buffer.toString("ascii", 0, 4) === "RIFF" &&
    buffer.toString("ascii", 8, 12) === "WEBP"
  ) return "image/webp";

  if (buffer.length >= 6 && ["GIF87a", "GIF89a"].includes(buffer.toString("ascii", 0, 6))) {
    return "image/gif";
  }

  return null;
};

// Use after chatImageUpload.single("file") and before Cloudinary upload.
export const validateChatImage = (req, res, next) => {
  const file = req.file;
  if (!file?.buffer) {
    return res.status(400).json({ message: "Vui lòng chọn một ảnh." });
  }

  const detectedMimeType = detectImageMimeType(file.buffer);
  if (
    !detectedMimeType ||
    !chatImageMimeTypeSet.has(file.mimetype) ||
    detectedMimeType !== file.mimetype
  ) {
    return res.status(415).json({
      message: "File tải lên không phải ảnh hợp lệ hoặc định dạng không khớp.",
    });
  }

  file.detectedMimeType = detectedMimeType;
  return next();
};

// Place after the Multer middleware in the chat-upload route.
export const handleChatImageUploadError = (error, _req, res, next) => {
  if (error?.code === "LIMIT_FILE_SIZE") {
    return res.status(413).json({ message: "Ảnh vượt quá dung lượng tối đa 5 MB." });
  }
  if (["LIMIT_FILE_COUNT", "LIMIT_UNEXPECTED_FILE"].includes(error?.code)) {
    return res.status(400).json({ message: "Chỉ được tải lên một ảnh trong mỗi lần gửi." });
  }
  if (error?.code === "IMAGE_TYPE_NOT_ALLOWED") {
    return res.status(415).json({ message: error.message });
  }
  return next(error);
};
