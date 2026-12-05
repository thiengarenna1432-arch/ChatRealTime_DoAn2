import { chatService } from "@/services/chatService";
import type { ChatState } from "@/types/store";
import type { Message } from "@/types/chat";
import { create } from "zustand";
import { persist } from "zustand/middleware";
import { useAuthStore } from "./useAuthStore";
import { useSocketStore } from "./useSocketStore";
import { joinConversationRoom } from "@/lib/socketHelpers";

const messageSyncPromises = new Map<string, Promise<void>>();

const mergeMessages = (...collections: Message[][]): Message[] => {
  const byId = new Map<string, Message>();

  collections.flat().forEach((message) => {
    byId.set(message._id, message);
  });

  return Array.from(byId.values()).sort((left, right) => {
    const timeDifference =
      new Date(left.createdAt).getTime() -
      new Date(right.createdAt).getTime();

    if (timeDifference !== 0) return timeDifference;
    return left._id.localeCompare(right._id);
  });
};

const toLocalMessage = (message: Message, userId?: string): Message => ({
  ...message,
  isOwn: message.senderId === userId,
});

export const useChatStore = create<ChatState>()(
  persist(
    (set, get) => ({
      conversations: [],
      messages: {},
      staleConversationIds: [],
      activeConversationId: null,
      convoLoading: false, // convo loading
      messageLoading: false,
      loading: false,

      setActiveConversation: (id) => set({ activeConversationId: id }),
      reset: () => {
        set({
          conversations: [],
          messages: {},
          staleConversationIds: [],
          activeConversationId: null,
          convoLoading: false,
          messageLoading: false,
        });
      },
      fetchConversations: async () => {
        try {
          set({ convoLoading: true });
          const { conversations } = await chatService.fetchConversations();

          set({ conversations, convoLoading: false });
        } catch (error) {
          console.error("Lỗi xảy ra khi fetchConversations:", error);
          set({ convoLoading: false });
        }
      },
      fetchMessages: async (conversationId) => {
        const { activeConversationId } = get();
        const convoId = conversationId ?? activeConversationId;

        if (!convoId) return;

        const current = get().messages[convoId];
        const nextCursor =
          current?.nextCursor === undefined ? "" : current.nextCursor;

        if (nextCursor === null) return;

        set({ messageLoading: true });

        try {
          const { messages: fetched, cursor } = await chatService.fetchMessages(
            convoId,
            nextCursor
          );

          const { user } = useAuthStore.getState();
          const processed = fetched.map((message) =>
            toLocalMessage(message, user?._id)
          );

          set((state) => {
            const existing = state.messages[convoId];
            const merged = mergeMessages(existing?.items ?? [], processed);

            return {
              messages: {
                ...state.messages,
                [convoId]: {
                  items: merged,
                  hasMore: Boolean(cursor),
                  nextCursor: cursor ?? null,
                },
              },
            };
          });
        } catch (error) {
          console.error("Lỗi xảy ra khi fetchMessages:", error);
        } finally {
          set({ messageLoading: false });
        }
      },
      syncLatestMessages: async (conversationId) => {
        const inFlight = messageSyncPromises.get(conversationId);
        if (inFlight) {
          await inFlight;
          return;
        }

        const syncPromise = (async () => {
          try {
            const previousItems =
              get().messages[conversationId]?.items ?? [];
            const previousLatestId =
              previousItems.length > 0
                ? previousItems[previousItems.length - 1]._id
                : null;

            const fetchedMessages: Message[] = [];
            const seenCursors = new Set<string>();
            let pageCursor: string | undefined;
            let cursor: string | undefined;

            // Fetch every page newer than the last message already cached.
            // This prevents reconnects from silently missing messages when
            // more than one page arrived while the client was offline.
            while (true) {
              const page = await chatService.fetchMessages(
                conversationId,
                pageCursor
              );
              fetchedMessages.push(...page.messages);
              cursor = page.cursor;

              const reachedPreviousLatest =
                previousLatestId !== null &&
                page.messages.some(
                  (message) => message._id === previousLatestId
                );

              if (
                !previousLatestId ||
                reachedPreviousLatest ||
                !cursor ||
                seenCursors.has(cursor)
              ) {
                break;
              }

              seenCursors.add(cursor);
              pageCursor = cursor;
            }

            const { user } = useAuthStore.getState();
            const processed = fetchedMessages.map((message) =>
              toLocalMessage(message, user?._id)
            );

            set((state) => {
              const existing = state.messages[conversationId];
              const wasStale =
                state.staleConversationIds.includes(conversationId);
              const merged = mergeMessages(existing?.items ?? [], processed);
              const keepExistingPagination = Boolean(existing) && !wasStale;

              return {
                messages: {
                  ...state.messages,
                  [conversationId]: {
                    items: merged,
                    hasMore: keepExistingPagination
                      ? Boolean(existing?.hasMore)
                      : Boolean(cursor),
                    nextCursor: keepExistingPagination
                      ? existing?.nextCursor ?? null
                      : cursor ?? null,
                  },
                },
                staleConversationIds: state.staleConversationIds.filter(
                  (id) => id !== conversationId
                ),
              };
            });
          } catch (error) {
            set((state) => ({
              staleConversationIds: Array.from(
                new Set([...state.staleConversationIds, conversationId])
              ),
            }));
            console.error(
              `Lỗi đồng bộ tin nhắn cuộc trò chuyện ${conversationId}:`,
              error
            );
          }
        })();

        messageSyncPromises.set(conversationId, syncPromise);

        try {
          await syncPromise;
        } finally {
          messageSyncPromises.delete(conversationId);
        }
      },
      ensureMessagesSynced: async (conversationId) => {
        const state = get();
        const hasMessages = Boolean(
          state.messages[conversationId]?.items.length
        );
        const isStale =
          state.staleConversationIds.includes(conversationId);

        if (!hasMessages || isStale) {
          set({ messageLoading: true });
          try {
            await get().syncLatestMessages(conversationId);
          } finally {
            set({ messageLoading: false });
          }
        }
      },
      markMessagesStale: () => {
        set((state) => ({
          staleConversationIds: Array.from(
            new Set([
              ...state.staleConversationIds,
              ...Object.keys(state.messages),
            ])
          ),
        }));
      },
      sendDirectMessage: async (recipientId, content, imgUrl, imageUploadToken) => {
        try {
          const { activeConversationId } = get();
          const message = await chatService.sendDirectMessage(
            recipientId,
            content,
            imgUrl,
            activeConversationId || undefined,
            imageUploadToken
          );

          if (message) {
            await get().addMessage(message);
          }

          set((state) => ({
            conversations: state.conversations.map((conversation) =>
              conversation._id === activeConversationId
                ? { ...conversation, seenBy: [] }
                : conversation
            ),
          }));
        } catch (error) {
          console.error("Lỗi xảy ra khi gửi direct message", error);
          throw error;
        }
      },
      sendGroupMessage: async (conversationId, content, imgUrl, imageUploadToken) => {
        try {
          const message = await chatService.sendGroupMessage(
            conversationId,
            content,
            imgUrl,
            imageUploadToken
          );

          if (message) {
            await get().addMessage(message);
          }

          set((state) => ({
            conversations: state.conversations.map((conversation) =>
              conversation._id === conversationId
                ? { ...conversation, seenBy: [] }
                : conversation
            ),
          }));
        } catch (error) {
          console.error("Lỗi xảy ra gửi group message", error);
          throw error;
        }
      },
      addMessage: async (message) => {
        try {
          const { user } = useAuthStore.getState();
          const convoId = message.conversationId;

          if (!get().messages[convoId]?.items.length) {
            await get().syncLatestMessages(convoId);
          }

          const localMessage = toLocalMessage(message, user?._id);

          set((state) => {
            const existing = state.messages[convoId] ?? {
              items: [],
              hasMore: false,
              nextCursor: null,
            };

            return {
              messages: {
                ...state.messages,
                [convoId]: {
                  ...existing,
                  items: mergeMessages(existing.items, [localMessage]),
                },
              },
            };
          });
        } catch (error) {
          console.error("Lỗi xảy ra khi add message:", error);
        }
      },
      updateConversation: (conversation) => {
        set((state) => ({
          conversations: state.conversations.map((current) =>
            current._id === conversation._id
              ? { ...current, ...conversation }
              : current
          ),
        }));
      },
      markAsSeen: async () => {
        try {
          const { user } = useAuthStore.getState();
          const { activeConversationId, conversations } = get();

          if (!activeConversationId || !user) {
            return;
          }

          const convo = conversations.find(
            (conversation) => conversation._id === activeConversationId
          );

          if (!convo) {
            return;
          }

          if ((convo.unreadCounts?.[user._id] ?? 0) === 0) {
            return;
          }

          await chatService.markAsSeen(activeConversationId);

          set((state) => ({
            conversations: state.conversations.map((conversation) =>
              conversation._id === activeConversationId && conversation.lastMessage
                ? {
                    ...conversation,
                    unreadCounts: {
                      ...conversation.unreadCounts,
                      [user._id]: 0,
                    },
                  }
                : conversation
            ),
          }));
        } catch (error) {
          console.error("Lỗi xảy ra khi gọi markAsSeen trong store", error);
        }
      },
      addConvo: (convo) => {
        set((state) => {
          const exists = state.conversations.some(
            (conversation) =>
              conversation._id.toString() === convo._id.toString()
          );

          return {
            conversations: exists
              ? state.conversations.map((conversation) =>
                  conversation._id === convo._id
                    ? { ...conversation, ...convo }
                    : conversation
                )
              : [convo, ...state.conversations],
            activeConversationId: convo._id,
          };
        });
      },
      createConversation: async (type, name, memberIds) => {
        try {
          set({ loading: true });
          const conversation = await chatService.createConversation(
            type,
            name,
            memberIds
          );

          get().addConvo(conversation);

          const socket = useSocketStore.getState().socket;
          if (socket?.connected) {
            const result = await joinConversationRoom(socket, conversation._id);
            if (!result.ok) {
              console.warn("Không thể tham gia phòng vừa tạo:", result.message);
            }
          }
        } catch (error) {
          console.error("Lỗi xảy ra khi gọi createConversation trong store", error);
        } finally {
          set({ loading: false });
        }
      },
    }),
    {
      name: "chat-storage",
      partialize: (state) => ({ conversations: state.conversations }),
    }
  )
);
