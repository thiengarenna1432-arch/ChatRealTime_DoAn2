import { useAuthStore } from "@/stores/useAuthStore";
import type { Conversation } from "@/types/chat";
import { useEffect, useRef, useState } from "react";
import { Button } from "../ui/button";
import { ImagePlus, Send, X } from "lucide-react";
import { Input } from "@/components/ui/input";
import EmojiPicker from "./EmojiPicker";
import { useChatStore } from "@/stores/useChatStore";
import { chatService } from "@/services/chatService";
import { toast } from "sonner";

const MAX_IMAGE_SIZE_BYTES = 5 * 1024 * 1024;
const ALLOWED_IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp", "image/gif"];

const MessageInput = ({ selectedConvo }: { selectedConvo: Conversation }) => {
  const { user } = useAuthStore();
  const { sendDirectMessage, sendGroupMessage } = useChatStore();
  const [value, setValue] = useState("");
  const [selectedImage, setSelectedImage] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [isSending, setIsSending] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!previewUrl) return;
    return () => URL.revokeObjectURL(previewUrl);
  }, [previewUrl]);

  if (!user) return null;

  const handleImageSelection = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    // Allow selecting the same file again after removing or rejecting it.
    event.target.value = "";

    if (!file) return;
    if (!ALLOWED_IMAGE_TYPES.includes(file.type)) {
      toast.error("Chỉ chấp nhận ảnh JPEG, PNG, WebP hoặc GIF.");
      return;
    }
    if (file.size > MAX_IMAGE_SIZE_BYTES) {
      toast.error("Ảnh vượt quá dung lượng tối đa 5 MB.");
      return;
    }

    setSelectedImage(file);
    setPreviewUrl(URL.createObjectURL(file));
  };

  const removeSelectedImage = () => {
    setSelectedImage(null);
    setPreviewUrl(null);
  };

  const sendMessage = async () => {
    const messageContent = value.trim();
    if ((!messageContent && !selectedImage) || isSending) return;

    setIsSending(true);
    try {
      let imageData: { imgUrl: string; imageUploadToken: string } | undefined;

      if (selectedImage) {
        imageData = await chatService.uploadChatImage(selectedConvo._id, selectedImage);
      }

      if (selectedConvo.type === "direct") {
        const otherUser = selectedConvo.participants.find(
          (participant) => participant._id !== user._id
        );
        if (!otherUser) {
          throw new Error("Không tìm thấy người nhận tin nhắn.");
        }
        await sendDirectMessage(
          otherUser._id,
          messageContent,
          imageData?.imgUrl,
          imageData?.imageUploadToken
        );
      } else {
        await sendGroupMessage(
          selectedConvo._id,
          messageContent,
          imageData?.imgUrl,
          imageData?.imageUploadToken
        );
      }

      setValue("");
      setSelectedImage(null);
      setPreviewUrl(null);
    } catch (error) {
      console.error("Lỗi khi gửi tin nhắn:", error);
      toast.error("Không thể gửi tin nhắn. Vui lòng thử lại.");
    } finally {
      setIsSending(false);
    }
  };

  const handleKeyPress = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      void sendMessage();
    }
  };

  return (
    <div className="flex flex-col gap-2 p-3 min-h-[56px] bg-background">
      {previewUrl && (
        <div className="relative w-fit max-w-full rounded-lg border border-border/60 p-2">
          <img
            src={previewUrl}
            alt="Ảnh xem trước"
            className="max-h-40 max-w-full rounded-md object-contain"
          />
          <Button
            type="button"
            variant="destructive"
            size="icon"
            className="absolute -right-2 -top-2 size-7 rounded-full"
            onClick={removeSelectedImage}
            disabled={isSending}
            aria-label="Hủy ảnh đã chọn"
          >
            <X className="size-4" />
          </Button>
        </div>
      )}

      <div className="flex items-center gap-2">
        <input
          ref={fileInputRef}
          type="file"
          accept="image/jpeg,image/png,image/webp,image/gif"
          className="hidden"
          onChange={handleImageSelection}
          disabled={isSending}
        />
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="hover:bg-primary/10 transition-smooth"
          onClick={() => fileInputRef.current?.click()}
          disabled={isSending}
          aria-label="Chọn ảnh"
        >
          <ImagePlus className="size-4" />
        </Button>

        <div className="flex-1 relative">
          <Input
            onKeyDown={handleKeyPress}
            value={value}
            onChange={(event) => setValue(event.target.value)}
            placeholder="Soạn tin nhắn..."
            className="pr-20 h-9 bg-white border-border/50 focus:border-primary/50 transition-smooth resize-none"
            disabled={isSending}
          />
          <div className="absolute right-2 top-1/2 transform -translate-y-1/2 flex items-center gap-1">
            <EmojiPicker
              onChange={(emoji: string) => setValue((current) => `${current}${emoji}`)}
            />
          </div>
        </div>

        <Button
          type="button"
          onClick={() => void sendMessage()}
          className="bg-gradient-chat hover:shadow-glow transition-smooth hover:scale-105"
          disabled={isSending || (!value.trim() && !selectedImage)}
          aria-label="Gửi tin nhắn"
        >
          <Send className="size-4 text-white" />
        </Button>
      </div>
      {isSending && (
        <p className="text-xs text-muted-foreground" role="status">
          {selectedImage ? "Đang tải ảnh và gửi tin nhắn..." : "Đang gửi tin nhắn..."}
        </p>
      )}
    </div>
  );
};

export default MessageInput;
