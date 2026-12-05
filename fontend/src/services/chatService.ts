import api from "@/lib/axios";
import type { ConversationResponse, Message } from "@/types/chat";

interface FetchMessageProps {
  messages: Message[];
  cursor?: string;
}

export interface ChatImageUploadResult {
  imgUrl: string;
  imageUploadToken: string;
}

const pageLimit = 50;

export const chatService = {
  async uploadChatImage(
    conversationId: string,
    file: File
  ): Promise<ChatImageUploadResult> {
    const formData = new FormData();
    formData.append("file", file);

    const res = await api.post(`/images/chat/${conversationId}`, formData);
    return {
      imgUrl: res.data.imgUrl,
      imageUploadToken: res.data.imageUploadToken,
    };
  },

  async fetchConversations(): Promise<ConversationResponse> {
    const res = await api.get("/conversations");
    return res.data;
  },

  async fetchMessages(id: string, cursor?: string): Promise<FetchMessageProps> {
    const params = new URLSearchParams({ limit: String(pageLimit) });
    if (cursor) params.set("cursor", cursor);
    const res = await api.get(`/conversations/${id}/messages?${params.toString()}`);

    return { messages: res.data.messages, cursor: res.data.nextCursor };
  },

  async sendDirectMessage(
    recipientId: string,
    content: string = "",
    imgUrl?: string,
    conversationId?: string,
    imageUploadToken?: string
  ) {
    const res = await api.post("/messages/direct", {
      recipientId,
      content,
      imgUrl,
      conversationId,
      imageUploadToken,
    });

    return res.data.message;
  },

  async sendGroupMessage(
    conversationId: string,
    content: string = "",
    imgUrl?: string,
    imageUploadToken?: string
  ) {
    const res = await api.post("/messages/group", {
      conversationId,
      content,
      imgUrl,
      imageUploadToken,
    });
    return res.data.message;
  },

  async markAsSeen(conversationId: string) {
    const res = await api.patch(`/conversations/${conversationId}/seen`);
    return res.data;
  },

  async createConversation(
    type: "direct" | "group",
    name: string,
    memberIds: string[]
  ) {
    const res = await api.post("/conversations", { type, name, memberIds });
    return res.data.conversation;
  },
};
