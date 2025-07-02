import { useCallback, useState } from "react";

import { apiClient } from "@/api-client";
import type { ChatMessage } from "@/types";
import { fetchUserInfo } from "@/utils/localStorageUtils";

const TIMEOUT_MS = 60_000; // Azure OAIのレスポンス遅延対策として60秒のタイムアウトを設定

type ChatMessageWithId = ChatMessage & { id: string };

const randomId = () => {
  return crypto.randomUUID();
};

export const useChat = (
  setScrollToAnchor: (id: string | null) => void,
  setInputText: (text: string) => void,
  isCommon: boolean,
) => {
  const [chatMessages, setChatMessages] = useState<ChatMessageWithId[]>([]);
  const [isAIThinking, setIsAIThinking] = useState(false);
  const [error, setError] = useState<string>();

  const userInfo = fetchUserInfo();

  const sendMessageToAI = useCallback(
    async (session_id: string, isFirstMessage: boolean, newUserMessage: string) => {
      if (isAIThinking) {
        return; // AIが考え中の場合は何もしない
      }

      setIsAIThinking(true);
      setError(undefined);

      const lastUserMessage = {
        id: randomId(),
        role: "user",
        content: newUserMessage,
        chat_finished: false,
        display_content: "",
      } as const;
      if (!isFirstMessage) {
        setChatMessages((prev) => [...prev, lastUserMessage]);
      }

      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), TIMEOUT_MS);

      try {
        const res = await apiClient.api.chat[":session_id"].$post({
          param: { session_id },
          json: {
            humanMessage: newUserMessage,
            isFirstMessage: isFirstMessage,
          },
        }, { init: { signal: controller.signal } });
        if (!res.ok) {
          console.error("Error in chat API response:", await res.json());
          throw new Error("Chat API error");
        }

        const { message } = await res.json();
        const messageId = randomId();
        setScrollToAnchor(messageId);
        setChatMessages((prev) => [
          ...prev,
          {
            role: "assistant",
            id: messageId,
            content: message.content,
            display_content: message.displayContent,
            chat_finished: message.chatFinished,
          } satisfies ChatMessageWithId,
        ]);
      } catch (err) {
        // エラーが発生した場合、最後のユーザーメッセージ以降を削除し、
        // 入力欄に最後のユーザーメッセージを表示する
        console.log("Messages: ", chatMessages, "lastUserMessage", lastUserMessage);
        setInputText(lastUserMessage?.content ?? "");

        setChatMessages((prev) => {
          let newMessages = [...prev];
          const lastUserMessageIndex = newMessages.findIndex(
            (msg) => msg.id === lastUserMessage.id,
          );
          if (lastUserMessageIndex !== -1) {
            newMessages = newMessages.slice(0, lastUserMessageIndex);
          }
          return newMessages;
        });

        setError((err as Error).message);
      } finally {
        clearTimeout(timeoutId);
        setIsAIThinking(false);
      }
    },
    [isAIThinking, setScrollToAnchor, userInfo, setInputText, chatMessages, isCommon.toString],
  );

  return { chatMessages, sendMessageToAI, isAIThinking, error };
};
