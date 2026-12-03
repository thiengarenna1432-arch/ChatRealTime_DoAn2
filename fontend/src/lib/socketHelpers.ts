import type { Socket } from "socket.io-client";

export interface ConversationJoinResult {
  ok: boolean;
  conversationId?: string;
  message?: string;
}

export const joinConversationRoom = (
  socket: Socket,
  conversationId: string,
  timeoutMs = 8000
): Promise<ConversationJoinResult> => {
  return new Promise((resolve) => {
    if (!socket.connected) {
      resolve({ ok: false, message: "Socket chưa kết nối." });
      return;
    }

    let settled = false;
    const timeout = setTimeout(() => {
      if (settled) return;
      settled = true;
      resolve({
        ok: false,
        message: "Hết thời gian chờ xác nhận tham gia cuộc trò chuyện.",
      });
    }, timeoutMs);

    socket.emit(
      "join-conversation",
      conversationId,
      (result: ConversationJoinResult) => {
        if (settled) return;
        settled = true;
        clearTimeout(timeout);
        resolve(result);
      }
    );
  });
};
