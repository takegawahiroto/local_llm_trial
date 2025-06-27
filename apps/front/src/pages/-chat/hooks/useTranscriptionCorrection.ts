import { useCallback, useState } from "react";
import type { ChatMessage } from "@/types";
import { apiClient } from "@/api-client";

interface UseTranscriptionCorrectionProps {
  chatHistory?: ChatMessage[];
  documentTitle?: string;
  documentContent?: string;
}

export function useTranscriptionCorrection({
  chatHistory = [],
  documentTitle = "",
  documentContent = "",
}: UseTranscriptionCorrectionProps) {
  const [isProcessing, setIsProcessing] = useState(false);
  const [originalText, setOriginalText] = useState<string>("");
  const [correctedText, setCorrectedText] = useState<string>("");

  // LLMを使用してテキストを修正する関数
  const correctTranscription = useCallback(
    async (text: string) => {
      if (!text.trim() || isProcessing) return text;

      try {
        setIsProcessing(true);
        setOriginalText(text);

        // 直近のチャット履歴を取得（最大5件）
        const recentChatHistory = chatHistory.slice(-5);

        // FastAPIエンドポイントを呼び出して修正を行う
        const response = await apiClient.api.chat["correct-transcription"].$post({
          json: {
            message: text,
            context: {
              documentContent: documentContent || "",
              lastMessages: recentChatHistory.map((msg) => msg.content),
            },
          },
        });

        if (!response.ok) throw new Error("Failed to correct transcription");

        const data = await response.json();
        const corrected = data.correctedText;

        setCorrectedText(corrected);
        return corrected;
      } catch (error) {
        console.error("Error correcting transcription:", error);
        return text; // エラー時は元のテキストを返す
      } finally {
        setIsProcessing(false);
      }
    },
    [isProcessing, chatHistory, documentTitle, documentContent],
  );

  return {
    correctTranscription,
    isProcessing,
    originalText,
    correctedText,
  };
}
