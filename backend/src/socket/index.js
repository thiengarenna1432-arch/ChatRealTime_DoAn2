import { Server } from "socket.io";
import http from "http";
import express from "express";
import mongoose from "mongoose";
import Conversation from "../models/Conversation.js";
import { socketAuthMiddleware } from "../middlewares/socketMiddleware.js";
import { getUserConversationsForSocketIO } from "../controllers/conversationController.js";

const app = express();

const server = http.createServer(app);

const allowedOrigins = [
  process.env.CLIENT_URL,
  "http://localhost:5173",
  "http://127.0.0.1:5173",
].filter(Boolean);

const io = new Server(server, {
  cors: {
    origin: (origin, callback) => {
      if (!origin || allowedOrigins.includes(origin)) {
        return callback(null, true);
      }
      return callback(new Error("Không được phép truy cập CORS"));
    },
    credentials: true,
  },
});

io.use(socketAuthMiddleware);

const onlineUsers = new Map(); // {userId: Set<socketId>}

io.on("connection", async (socket) => {
  const user = socket.user;

  // console.log(`${user.displayName} online với socket ${socket.id}`);

  const userId = user._id.toString();
  let userSockets = onlineUsers.get(userId);
  const becameOnline = !userSockets;

  if (!userSockets) {
    userSockets = new Set();
    onlineUsers.set(userId, userSockets);
  }

  userSockets.add(socket.id);

  if (becameOnline) {
    io.emit("online-users", Array.from(onlineUsers.keys()));
  }

  socket.on("disconnect", () => {
    const connectedSockets = onlineUsers.get(userId);
    connectedSockets?.delete(socket.id);

    if (connectedSockets?.size === 0) {
      onlineUsers.delete(userId);
      io.emit("online-users", Array.from(onlineUsers.keys()));
    }
    /* console.log(`socket disconnected: ${socket.id}`); */
  });

  const conversationIds = await getUserConversationsForSocketIO(user._id);
  conversationIds.forEach((id) => {
    socket.join(id);
  });

  socket.on("join-conversation", async (conversationId, acknowledge) => {
    const reply = typeof acknowledge === "function" ? acknowledge : () => {};

    if (
      typeof conversationId !== "string" ||
      !mongoose.isValidObjectId(conversationId)
    ) {
      return reply({
        ok: false,
        message: "Conversation ID không hợp lệ.",
      });
    }

    try {
      const isMember = await Conversation.exists({
        _id: conversationId,
        "participants.userId": user._id,
      });

      if (!isMember) {
        return reply({
          ok: false,
          message: "Bạn không có quyền tham gia cuộc trò chuyện này.",
        });
      }

      await socket.join(conversationId);
      return reply({ ok: true, conversationId });
    } catch (error) {
      console.error("Lỗi kiểm tra quyền tham gia conversation:", error);
      return reply({
        ok: false,
        message: "Không thể tham gia cuộc trò chuyện.",
      });
    }
  });

  socket.join(user._id.toString());
});

export { io, app, server };
