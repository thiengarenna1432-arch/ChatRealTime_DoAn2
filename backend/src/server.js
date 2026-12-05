import "dotenv/config";
import express from "express";
import mongoose from "mongoose";
import { connectDB } from "./libs/db.js";
import authRoute from "./routes/authRoute.js";
import userRoute from "./routes/userRoute.js";
import friendRoute from "./routes/friendRoute.js";
import messageRoute from "./routes/messageRoute.js";
import conversationRoute from "./routes/conversationRoute.js";
import imageRoute from "./routes/imageRoute.js";
import cookieParser from "cookie-parser";
import { protectedRoute } from "./middlewares/authMiddleware.js";
import cors from "cors";
import swaggerUi from "swagger-ui-express";
import fs from "fs";
import { app, server } from "./socket/index.js";
import { v2 as cloudinary } from "cloudinary";
import {
  ensureImageUploadCleanupIndexes,
  startImageCleanupWorker,
} from "./services/imageCleanupService.js";

import { createCorsOriginCallback } from "./config/cors.js";
import { getHealthResponse } from "./utils/healthCheck.js";

// const app = express();
const PORT = process.env.PORT || 5001;

// middlewares
app.use(express.json());
app.use(cookieParser());
app.use(
  cors({
    origin: createCorsOriginCallback(),
    credentials: true,
  })
);

app.get("/healthz", (_req, res) => {
  const health = getHealthResponse(mongoose.connection.readyState === 1);
  return res.status(health.statusCode).json(health.body);
});

// CLOUDINARY Configuration
cloudinary.config({
  cloud_name: process.env.CLOUDINARY_API_NAME,
  api_key: process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET,
});

// swagger
const swaggerDocument = JSON.parse(fs.readFileSync("./src/swagger.json", "utf8"));

app.use("/api-docs", swaggerUi.serve, swaggerUi.setup(swaggerDocument));

// public routes
app.use("/api/auth", authRoute);

// private routes
app.use(protectedRoute);
app.use("/api/users", userRoute);
app.use("/api/friends", friendRoute);
app.use("/api/messages", messageRoute);
app.use("/api/conversations", conversationRoute);
app.use("/api/images", imageRoute);

const startServer = async () => {
  if (!process.env.ACCESS_TOKEN_SECRET) {
    throw new Error("Thiếu ACCESS_TOKEN_SECRET trong biến môi trường.");
  }

  await connectDB();
  await ensureImageUploadCleanupIndexes();
  startImageCleanupWorker();

  server.listen(PORT, () => {
    console.log(`server bắt đầu trên cổng ${PORT}`);
  });
};

startServer().catch((error) => {
  console.error("Không thể khởi động backend:", error);
  process.exit(1);
});
