import { LoaderCircle, Mic, Send, StopCircle, Wand2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useTranscriptionCorrectionEnabled } from "@/atoms";
import { type AutosizeTextAreaRef, AutosizeTextarea } from "@/components/ui/auto-size-textarea";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import type { ChatMessage } from "@/types";
import { useSpeechToText } from "./hooks/useSpeachToText.js";
import { useTranscriptionCorrection } from "./hooks/useTranscriptionCorrection.js";

// 修正状態の型定義
type CorrectionState = {
  originalText: string;
  correctedText: string | null;
  isProcessing: boolean;
};

export function MessageInputArea({
  inputText,
  setInputText,
  sendMessage,
  isSendDisabled,
  chatHistory,
  documentTitle,
  documentContent,
}: {
  inputText: string;
  setInputText: (text: string) => void;
  sendMessage: (userInput?: string) => void;
  isSendDisabled?: boolean;
  chatHistory: ChatMessage[];
  documentTitle?: string;
  documentContent?: string;
}) {
  const cachedDocument = useRef<string | undefined>(undefined);
  const inputAreaRef = useRef<AutosizeTextAreaRef>(null);
  const [preservedText, setPreservedText] = useState<string>("");
  const [correctionEnabled, setCorrectionEnabled] = useTranscriptionCorrectionEnabled();

  // 修正状態の管理
  const [correctionState, setCorrectionState] = useState<CorrectionState>({
    originalText: "",
    correctedText: null,
    isProcessing: false,
  });

  // 音声認識の誤変換修正hookを使用
  const { correctTranscription } = useTranscriptionCorrection({
    chatHistory,
    documentTitle,
    documentContent,
  });

  const stt = useSpeechToText({ backend: "azure", language: "ja-JP" });

  // 入力状態をリセットする関数
  const resetInputState = () => {
    setInputText("");
    setPreservedText("");
    setCorrectionState({
      originalText: "",
      correctedText: null,
      isProcessing: false,
    });
    if (inputAreaRef.current) {
      inputAreaRef.current.textArea.style.height = "";
    }
    stt.stopRecognition();
  };

  // テキスト全体を修正する関数
  const handleCorrectText = async (textToCorrect?: string): Promise<string | undefined> => {
    const text = textToCorrect || inputText;
    if (!text.trim() || correctionState.isProcessing) return;

    setCorrectionState((prev) => ({ ...prev, isProcessing: true }));

    try {
      const corrected = await correctTranscription(text);
      if (corrected) {
        setInputText(corrected);
        setCorrectionState({
          originalText: text,
          correctedText: corrected,
          isProcessing: false,
        });
        return corrected;
      }
    } catch (error) {
      console.error("Error correcting text:", error);
      setCorrectionState((prev) => ({ ...prev, isProcessing: false }));
    }
  };

  // メッセージ送信処理
  const handleSend = async () => {
    if (!inputText.trim()) return;

    // 送信前に修正機能がオンで未修正のテキストがあれば修正を実行
    if (correctionEnabled && stt.state === "recording") {
      // 音声認識停止・修正が完了するのを待ってから送信
      await stt.stopRecognition();
      const correctedText = await handleCorrectText(inputText);
      sendMessage(correctedText);
      resetInputState();
    } else {
      sendMessage();
      resetInputState();
    }
  };

  // テキスト入力が手動で変更された場合
  const handleTextChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    const newText = e.target.value;
    setInputText(newText);

    // 手動編集の場合は修正状態をリセット
    setCorrectionState({
      originalText: newText,
      correctedText: null,
      isProcessing: false,
    });
  };

  // 音声録音の処理
  const handleVoiceRecord = async () => {
    if (stt.state === "initializing") return;

    stt.clear();
    setPreservedText(inputText);

    if (stt.state === "recording") {
      await stt.stopRecognition();
      // 録音停止時に修正機能がオンなら修正を実行
      if (correctionEnabled && inputText.trim()) {
        await handleCorrectText(inputText);
      }
    } else if (stt.state === "stopped") {
      await stt.startRecognition();
    } else {
      throw new Error("Invalid state");
    }
  };

  const handleCrrectionEnabledChange = (enabled: boolean) => {
    setCorrectionEnabled(enabled);
    // 修正機能がONになった場合で、テキストがあり未修正の場合
    if (enabled && inputText.trim() && !correctionState.correctedText) {
      handleCorrectText();
    }
    // 修正機能がOFFになった場合で、修正済みテキストがある場合は元に戻す
    else if (!enabled && correctionState.correctedText) {
      setInputText(correctionState.originalText);
    }
    // 修正機能がONで修正済みテキストがある場合は修正テキストを表示
    else if (enabled && correctionState.correctedText) {
      setInputText(correctionState.correctedText);
    }
  };

  // 初回レンダリング時にキャッシュのためのリクエストを送信
  useEffect(() => {
    const id = setTimeout(() => {
      if (documentContent !== cachedDocument.current) {
        console.log("execute correctTranscription for cache");
        cachedDocument.current = documentContent;
        correctTranscription("キャッシュのためのリクエスト");
      }
    }, 100);
    return () => clearTimeout(id);
  }, [documentContent, correctTranscription]);

  // 音声認識テキストの更新時の処理
  useEffect(() => {
    if (!stt.recognizedText || stt.state !== "recording") return;

    const newText = preservedText ? preservedText + stt.recognizedText.trim() : stt.recognizedText;

    setInputText(newText);

    // 音声認識テキストを原文として保存
    setCorrectionState({
      originalText: newText,
      correctedText: null,
      isProcessing: false,
    });
  }, [stt.recognizedText, stt.state, setInputText, preservedText]);

  // 送信ボタンの無効状態
  const isSendButtonDisabled = isSendDisabled || correctionState.isProcessing || !inputText.trim();

  // マイクボタンのスタイルとアイコン
  const getMicButtonStyle = () => {
    switch (stt.state) {
      case "recording":
        return {
          className: "bg-red-500 text-white animate-pulse [animation-duration:500ms]",
          icon: <StopCircle size={18} />,
        };
      case "initializing":
        return {
          className: "bg-gray-200 hover:bg-gray-300",
          icon: <LoaderCircle className="animate-spin" size={18} />,
        };
      default:
        return {
          className: "bg-gray-200 hover:bg-gray-300",
          icon: <Mic size={18} />,
        };
    }
  };

  const micButtonStyle = getMicButtonStyle();

  return (
    <div className="w-full relative z-10 bg-white bg-opacity-90 p-2 mb-4 rounded-lg shadow-lg">
      <div className="relative">
        <AutosizeTextarea
          ref={inputAreaRef}
          minHeight={60}
          maxHeight={35 * 5}
          value={inputText}
          onChange={handleTextChange}
          className="w-full border rounded-lg px-4 py-2 pb-10 focus:outline-none focus:ring-2 focus:ring-blue-500 transition-all duration-300 ease-in-out"
          placeholder="メッセージを入力..."
        />

        {/* 左下に自動修正アイコン */}
        <div className="absolute bottom-2 left-2">
          <TooltipProvider>
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  type="button"
                  onClick={() => handleCrrectionEnabledChange(!correctionEnabled)}
                  variant="ghost"
                  size="icon"
                  className={`p-1 h-8 w-8 rounded-full transition-all duration-300 ease-in-out ${
                    correctionEnabled ? "text-blue-500" : "text-gray-400"
                  }`}
                >
                  {correctionState.isProcessing ? (
                    <LoaderCircle className="animate-spin" size={18} />
                  ) : (
                    <Wand2 size={18} />
                  )}
                </Button>
              </TooltipTrigger>
              <TooltipContent side="top">
                {correctionEnabled
                  ? "自動修正ON（元のテキストに戻すにはクリック）"
                  : "自動修正OFF（修正するにはクリック）"}
              </TooltipContent>
            </Tooltip>
          </TooltipProvider>
        </div>

        {/* 右下にマイクと送信ボタン */}
        <div className="absolute bottom-2 right-2 flex space-x-1.5">
          <button
            type="button"
            onClick={handleVoiceRecord}
            className={`flex justify-center items-center h-8 w-8 rounded-full transition-all duration-300 ease-in-out transform ${micButtonStyle.className}`}
          >
            {micButtonStyle.icon}
          </button>
          <button
            type="button"
            onClick={handleSend}
            disabled={isSendButtonDisabled}
            className={`flex items-center justify-center h-8 w-8 rounded-full transition-all duration-300 ease-in-out transform 
              ${isSendButtonDisabled ? "bg-gray-400 cursor-not-allowed" : "bg-blue-500 hover:bg-blue-600"} 
              text-white`}
          >
            <Send size={18} />
          </button>
        </div>
      </div>
    </div>
  );
}
