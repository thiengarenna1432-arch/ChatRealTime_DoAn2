import { create } from "zustand";
import { io, type Socket } from "socket.io-client";
import { useAuthStore } from "./useAuthStore";
import type { SocketState } from "@/types/store";
import { useChatStore } from "./useChatStore";
import { joinConversationRoom } from "@/lib/socketHelpers";

const baseURL =
  import.meta.env.VITE_SOCKET_URL ||
  `${window.location.protocol}//${window.location.hostname}:5001`;

export const useSocketStore = create<SocketState>((set, get) => ({
  socket: null,
  onlineUsers: [],
  socketReady: false,
  connectSocket: () => {
    const accessToken = useAuthStore.getState().accessToken;
    const existingSocket = get().socket;

    if (existingSocket?.active) return;

    existingSocket?.disconnect();

    const socket: Socket = io(baseURL, {
      auth: { token: accessToken },
      transports: ["polling", "websocket"],
      reconnection: true,
      reconnectionAttempts: 5,
    });

    let initializationRetryCount = 0;
    let initializationRetryTimer: ReturnType<typeof setTimeout> | null = null;

    const clearInitializationRetry = () => {
      if (initializationRetryTimer) {
        clearTimeout(initializationRetryTimer);
        initializationRetryTimer = null;
      }
    };

    const scheduleInitializationRetry = () => {
      if (
        !socket.connected ||
        initializationRetryTimer ||
        initializationRetryCount >= 3
      ) {
        return;
      }

      const delay = Math.min(1000 * 2 ** initializationRetryCount, 4000);
      initializationRetryCount += 1;

      initializationRetryTimer = setTimeout(() => {
        initializationRetryTimer = null;

        if (!socket.connected) return;

        socket.emit(
          "retry-socket-initialization",
          (result: { ok?: boolean; message?: string }) => {
            if (!result?.ok) {
              console.error(
                "Không thể khởi tạo phòng Socket.IO:",
                result?.message ?? "Lỗi không xác định"
              );
              scheduleInitializationRetry();
            }
          }
        );
      }, delay);
    };

    set({ socket, socketReady: false });

    socket.on("connect", () => {
      set({ socketReady: false });
      useChatStore.getState().markMessagesStale();
      console.log("Đã kết nối với socket");
    });

    socket.on("disconnect", () => {
      set({ socketReady: false });
      useChatStore.getState().markMessagesStale();
      initializationRetryCount = 0;
      clearInitializationRetry();
    });

    socket.on("socket-ready", () => {
      if (get().socket !== socket) return;

      clearInitializationRetry();
      initializationRetryCount = 0;
      set({ socketReady: true });

      void (async () => {
        const chatStore = useChatStore.getState();
        await chatStore.fetchConversations();

        const activeConversationId =
          useChatStore.getState().activeConversationId;

        if (activeConversationId) {
          await useChatStore
            .getState()
            .syncLatestMessages(activeConversationId);
        }
      })();
    });

    socket.on(
      "socket-initialization-error",
      (result: { message?: string }) => {
        console.error(
          "Socket kết nối được nhưng chưa tải xong danh sách phòng:",
          result?.message
        );
        scheduleInitializationRetry();
      }
    );

    socket.on("connect_error", (error) => {
      console.error("Không thể kết nối socket:", error.message);
    });

    // online users
    socket.on("online-users", (userIds: string[]) => {
      set({ onlineUsers: userIds });
    });

    // new message
    socket.on("new-message", ({ message, conversation, unreadCounts }) => {
      void useChatStore.getState().addMessage(message);

      const lastMessage = {
        _id: conversation.lastMessage._id,
        content: conversation.lastMessage.content,
        createdAt: conversation.lastMessage.createdAt,
        sender: {
          _id: conversation.lastMessage.senderId,
          displayName: "",
          avatarUrl: null,
        },
      };

      const updatedConversation = {
        ...conversation,
        lastMessage,
        unreadCounts,
      };

      if (useChatStore.getState().activeConversationId === message.conversationId) {
        void useChatStore.getState().markAsSeen();
      }

      useChatStore.getState().updateConversation(updatedConversation);
    });

    // read message
    socket.on("read-message", ({ conversation, lastMessage }) => {
      const updated = {
        _id: conversation._id,
        lastMessage,
        lastMessageAt: conversation.lastMessageAt,
        unreadCounts: conversation.unreadCounts,
        seenBy: conversation.seenBy,
      };

      useChatStore.getState().updateConversation(updated);
    });

    // new group chat
    socket.on("new-group", (conversation) => {
      useChatStore.getState().addConvo(conversation);

      void joinConversationRoom(socket, conversation._id).then((result) => {
        if (!result.ok) {
          console.warn(
            "Không thể tham gia phòng mới:",
            result.message ?? "Không nhận được xác nhận từ server"
          );
        }
      });
    });
  },
  disconnectSocket: () => {
    const socket = get().socket;
    if (socket) {
      socket.disconnect();
      set({ socket: null, socketReady: false });
      useChatStore.getState().markMessagesStale();
    }
  },
}));
