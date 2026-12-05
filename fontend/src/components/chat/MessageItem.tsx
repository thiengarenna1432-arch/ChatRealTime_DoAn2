import { useState } from "react";
import { cn, formatMessageTime } from "@/lib/utils";
import type { Conversation, Message, Participant } from "@/types/chat";
import UserAvatar from "./UserAvatar";
import { Card } from "../ui/card";
import { Badge } from "../ui/badge";
import {
  Dialog,
  DialogContent,
  DialogTitle,
} from "../ui/dialog";
import { Button } from "../ui/button";
import { RefreshCw, X } from "lucide-react";

interface MessageItemProps {
  message: Message;
  index: number;
  messages: Message[];
  selectedConvo: Conversation;
  lastMessageStatus: "delivered" | "seen";
}

const MessageItem = ({
  message,
  index,
  messages,
  selectedConvo,
  lastMessageStatus,
}: MessageItemProps) => {
  const [isImageOpen, setIsImageOpen] = useState(false);
  const [isImageUnavailable, setIsImageUnavailable] = useState(false);
  const [imageRetryKey, setImageRetryKey] = useState(0);
  const prev = index + 1 < messages.length ? messages[index + 1] : undefined;

  const isShowTime =
    index === 0 ||
    new Date(message.createdAt).getTime() -
      new Date(prev?.createdAt || 0).getTime() >
      300000; // 5 phút

  const isGroupBreak = isShowTime || message.senderId !== prev?.senderId;

  const participant = selectedConvo.participants.find(
    (p: Participant) => p._id.toString() === message.senderId.toString()
  );

  return (
    <>
      {/* time */}
      {isShowTime && (
        <span className="flex justify-center text-xs text-muted-foreground px-1">
          {formatMessageTime(new Date(message.createdAt))}
        </span>
      )}

      <div
        className={cn(
          "flex gap-2 message-bounce mt-1",
          message.isOwn ? "justify-end" : "justify-start"
        )}
      >
        {/* avatar */}
        {!message.isOwn && (
          <div className="w-8 shrink-0">
            {isGroupBreak && (
              <UserAvatar
                type="chat"
                name={participant?.displayName ?? "Moji"}
                avatarUrl={participant?.avatarUrl ?? undefined}
              />
            )}
          </div>
        )}

        {/* tin nhắn */}
        <div
          className={cn(
            "min-w-0 max-w-[min(85%,28rem)] space-y-1 flex flex-col",
            message.isOwn ? "items-end" : "items-start"
          )}
        >
          <Card
            className={cn(
              "min-w-0 max-w-full p-2 sm:p-3",
              message.isOwn ? "chat-bubble-sent border-0" : "chat-bubble-received"
            )}
          >
            {message.imgUrl && (
              <>
                {isImageUnavailable ? (
                  <div
                    role="status"
                    className="flex min-h-20 min-w-48 flex-col items-center justify-center gap-2 rounded-md bg-muted/60 px-4 py-3 text-center text-xs text-muted-foreground"
                  >
                    <span>Không thể tải ảnh này.</span>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => {
                        setIsImageUnavailable(false);
                        setImageRetryKey((key) => key + 1);
                      }}
                      className="h-7 gap-1.5 px-2"
                    >
                      <RefreshCw className="size-3" />
                      Thử tải lại
                    </Button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setIsImageOpen(true)}
                    className="block max-w-full cursor-zoom-in rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    aria-label="Mở ảnh kích thước lớn"
                  >
                    <img
                      key={imageRetryKey}
                      src={message.imgUrl}
                      alt="Ảnh được gửi trong cuộc trò chuyện"
                      loading="lazy"
                      onError={() => {
                        console.warn("Không thể tải ảnh trong tin nhắn", {
                          messageId: message._id,
                        });
                        setIsImageUnavailable(true);
                        setIsImageOpen(false);
                      }}
                      className="block max-h-[min(18rem,45vw)] max-w-full w-auto rounded-md object-contain"
                    />
                  </button>
                )}

                <Dialog open={isImageOpen && !isImageUnavailable} onOpenChange={setIsImageOpen}>
                  <DialogContent
                    showCloseButton={false}
                    className="flex h-[100dvh] w-screen max-w-none items-center justify-center rounded-none border-0 bg-black/95 p-3 shadow-none sm:h-[95dvh] sm:w-[95vw] sm:max-w-[95vw] sm:rounded-lg sm:p-6"
                  >
                    <DialogTitle className="sr-only">
                      Xem ảnh trong cuộc trò chuyện
                    </DialogTitle>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      onClick={() => setIsImageOpen(false)}
                      className="absolute right-3 top-3 z-10 size-10 rounded-full bg-white/10 text-white hover:bg-white/20 hover:text-white"
                      aria-label="Đóng ảnh"
                    >
                      <X className="size-5" />
                    </Button>
                    <img
                      src={message.imgUrl}
                      alt="Ảnh phóng to trong cuộc trò chuyện"
                      onError={() => {
                        setIsImageUnavailable(true);
                        setIsImageOpen(false);
                      }}
                      className="max-h-[85dvh] max-w-[95vw] object-contain"
                    />
                  </DialogContent>
                </Dialog>
              </>
            )}
            {message.content?.trim() && (
              <p className={cn("text-sm leading-relaxed break-words", message.imgUrl && "mt-2")}>
                {message.content}
              </p>
            )}
          </Card>

          {/* seen/ delivered */}
          {message.isOwn && message._id === selectedConvo.lastMessage?._id && (
            <Badge
              variant="outline"
              className={cn(
                "text-xs px-1.5 py-0.5 h-4 border-0",
                lastMessageStatus === "seen"
                  ? "bg-primary/20 text-primary"
                  : "bg-muted text-muted-foreground"
              )}
            >
              {lastMessageStatus}
            </Badge>
          )}
        </div>
      </div>
    </>
  );
};

export default MessageItem;
