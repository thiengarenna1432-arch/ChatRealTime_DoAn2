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

  // Register the room-join handler before awaiting database operations.
  // A newly connected client can emit this event immediately after "connect".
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

  let roomInitializationPromise = null;

  const initializeConversationRooms = async () => {
    if (roomInitializationPromise) {
      return roomInitializationPromise;
    }

    roomInitializationPromise = (async () => {
      // Join the personal room before loading conversations so new-group events
      // can be received while the remaining rooms are being restored.
      await socket.join(userId);

      const conversationIds = await getUserConversationsForSocketIO(user._id);

      if (!socket.connected) {
        return false;
      }

      await Promise.all(
        conversationIds.map((conversationId) => socket.join(conversationId))
      );

      if (!socket.connected) {
        return false;
      }

      socket.emit("socket-ready");
      return true;
    })();

    try {
      return await roomInitializationPromise;
    } finally {
      roomInitializationPromise = null;
    }
  };

  socket.on("retry-socket-initialization", async (acknowledge) => {
    const reply = typeof acknowledge === "function" ? acknowledge : () => {};

    try {
      const ready = await initializeConversationRooms();
      return reply({ ok: ready });
    } catch (error) {
      console.error("Lỗi khởi tạo phòng Socket.IO:", error);
      return reply({
        ok: false,
        message: "Không thể tải danh sách cuộc trò chuyện.",
      });
    }
  });

  try {
    const ready = await initializeConversationRooms();

    if (!ready && socket.connected) {
      socket.emit("socket-initialization-error", {
        message: "Socket chưa thể tải danh sách cuộc trò chuyện.",
      });
    }
  } catch (error) {
    console.error("Lỗi khởi tạo phòng Socket.IO:", error);

    if (socket.connected) {
      socket.emit("socket-initialization-error", {
        message: "Không thể khởi tạo các phòng trò chuyện.",
      });
    }
  }
});

export { io, app, server };
