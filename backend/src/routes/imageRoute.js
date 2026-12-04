import express from "express";
import { uploadChatImage } from "../controllers/imageController.js";
import {
  chatImageUpload,
  handleChatImageUploadError,
  validateChatImage,
} from "../middlewares/uploadMiddleware.js";
import { authorizeConversationImageUpload } from "../middlewares/imageValidationMiddleware.js";

const router = express.Router();

router.post(
  "/chat/:conversationId",
  authorizeConversationImageUpload,
  chatImageUpload.single("file"),
  validateChatImage,
  uploadChatImage
);

// Multer errors are handled only for routes in this router.
router.use(handleChatImageUploadError);

export default router;
