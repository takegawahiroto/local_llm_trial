import { useEffect, useRef, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";

import useAzureTTS from "@/pages/-chat/hooks/useAzureTTS";
import type { ChatMessage } from "@/types";

export function ChatMessageBox({ message }: { message: ChatMessage }) {
  if (message.role !== "user" && message.role !== "assistant") {
    return null;
  }
  return (
    <div className={`flex ${message.role === "user" ? "justify-end" : "justify-start"}`}>
      {message.role === "assistant" ? (
        <AIMessage text={message.content ?? ""} displayOnlyText={message.display_content} />
      ) : (
        <UserMessage text={message.content ?? ""} />
      )}
    </div>
  );
}

const UserMessage = ({ text }: { text: string }) => {
  return (
    <div className="max-w-[88%] px-4 py-2 rounded-lg shadow-lg transition-all duration-300 ease-in-out transform bg-blue-500 text-white">
      <span>{text}</span>
    </div>
  );
};

const AIMessage = ({ text, displayOnlyText = "" }: { text: string; displayOnlyText?: string }) => {
  const [displayText, setDisplayText] = useState("");
  const [currentIndex, setCurrentIndex] = useState(0);
  const isAudioSynthesizedRef = useRef(false);
  const { synthesizeSpeech, stopSpeech } = useAzureTTS();

  // biome-ignore lint/correctness/useExhaustiveDependencies: 1回だけ呼び出すため
  useEffect(() => {
    if (!isAudioSynthesizedRef.current) {
      isAudioSynthesizedRef.current = true;
      synthesizeSpeech(text);
    }
  }, []);

  useEffect(() => {
    return () => {
      stopSpeech();
    };
  }, [stopSpeech]);

  const textToDisplay = displayOnlyText === "" ? text : `${text}\n${displayOnlyText}`;

  useEffect(() => {
    if (currentIndex < textToDisplay.length) {
      const timeout = setTimeout(() => {
        setDisplayText((prevText) => prevText + textToDisplay[currentIndex]);
        setCurrentIndex((prevIndex) => prevIndex + 1);
      }, 20);
      return () => clearTimeout(timeout);
    }
  }, [currentIndex, textToDisplay]);

  const commonClasses = "prose top-0 left-0 px-4 py-2 rounded-lg";

  return (
    <div className="relative max-w-[88%]">
      {/* 自動スクロールのタイプライターエフェクト中に高さが変わらないようにするため、隠れたテキストを表示する */}
      <ReactMarkdown className={`invisible ${commonClasses}`} remarkPlugins={[remarkGfm]}>
        {textToDisplay}
      </ReactMarkdown>

      <ReactMarkdown
        className={`${commonClasses} absolute shadow-lg transition-all duration-300 ease-in-out transform bg-white`}
        remarkPlugins={[remarkGfm]}
      >
        {displayText}
      </ReactMarkdown>
    </div>
  );
};
