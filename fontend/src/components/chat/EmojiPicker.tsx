import { useEffect, useRef, useState } from "react";
import EmojiPickerReact, {
  Theme,
  type EmojiClickData,
} from "emoji-picker-react";
import { Smile } from "lucide-react";
import { useThemeStore } from "@/stores/useThemeStore";

interface EmojiPickerProps {
  onChange: (value: string) => void;
}

const EmojiPicker = ({ onChange }: EmojiPickerProps) => {
  const { isDark } = useThemeStore();
  const [isOpen, setIsOpen] = useState(false);
  const pickerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleOutsideClick = (event: MouseEvent) => {
      if (
        isOpen &&
        pickerRef.current &&
        !pickerRef.current.contains(event.target as Node)
      ) {
        setIsOpen(false);
      }
    };

    document.addEventListener("mousedown", handleOutsideClick);
    return () => document.removeEventListener("mousedown", handleOutsideClick);
  }, [isOpen]);

  const handleEmojiClick = (emoji: EmojiClickData) => {
    onChange(emoji.emoji);
  };

  return (
    <div ref={pickerRef} className="relative">
      <button
        type="button"
        className="cursor-pointer"
        aria-label="Mở bảng emoji"
        onClick={() => setIsOpen((open) => !open)}
      >
        <Smile className="size-4" />
      </button>

      {isOpen && (
        <div className="absolute bottom-10 right-0 z-50">
          <EmojiPickerReact
            onEmojiClick={handleEmojiClick}
            theme={isDark ? Theme.DARK : Theme.LIGHT}
            width={320}
            height={400}
          />
        </div>
      )}
    </div>
  );
};

export default EmojiPicker;