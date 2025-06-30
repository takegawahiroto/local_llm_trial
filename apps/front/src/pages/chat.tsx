import { ArrowLeft, CircleAlert, DownloadIcon, Loader2 } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { useLocation, useNavigate } from "@/atoms";
import { MarkdownViewer } from "@/components/DocumentViewer";
import { Button } from "@/components/ui/button";
import { AIThinkingBox } from "@/pages/-chat/AIThinkingBox";
import { ChatMessageBox } from "@/pages/-chat/ChatMessageBox";
import { useChat } from "@/pages/-chat/hooks/useChat";
import { usePrepareChat } from "@/pages/-chat/hooks/usePrepareChat";
import NetworkNodesConnectionEffect from "../components/NetworkNodeEffect.js";
import { useDownloadKnowhow } from "./-chat/hooks/useDownloadKnowhow.js";
import { MessageInputArea } from "./-chat/MessageInputArea.js";

export default function ChatPage() {
  const navigate = useNavigate();

  const route = useLocation();
  if (route.path !== "/chat") {
    console.warn("Invalid route for ChatPage:", route.path);
    navigate({ path: "/" });
    return null;
  }
  const { docId, isCommon } = route;
  const [inputText, setInputText] = useState("");
  const [scrollToAnchor, setScrollToAnchor] = useState<string | null>(null);
  const [shouldAutoScroll, setShouldAutoScroll] = useState(true);
  const lastMessageRef = useRef<HTMLDivElement>(null);

  const { error: prepareError, sessionId, document: doc } = usePrepareChat(docId, isCommon);

  const { chatMessages, sendMessageToAI, isAIThinking, error: chatError } = useChat(
    setScrollToAnchor,
    setInputText,
    isCommon,
  );
  const downloadKnowhow = useDownloadKnowhow(isCommon);

  const scrollToBottom = useCallback(() => {
    if (lastMessageRef.current && shouldAutoScroll) {
      lastMessageRef.current.scrollIntoView({
        behavior: "smooth",
        block: "start",
      });
    }
  }, [shouldAutoScroll]);

  // 最初のメッセージを表示するために空メッセージを送信
  // biome-ignore lint/correctness/useExhaustiveDependencies: sendMessageToAIの変更ではメッセージ送信しない
  useEffect(() => {
    const id = setTimeout(() => {
      if (sessionId && chatMessages.length === 0) {
        sendMessageToAI(sessionId, docId, "");
      }
    }, 300);
    return () => clearTimeout(id);
  }, [sessionId, chatMessages.length]);

  // 新しいメッセージが追加されたときのスクロール処理
  useEffect(() => {
    if (chatMessages.length > 0) {
      scrollToBottom();
    }
  }, [chatMessages, scrollToBottom]);

  const isSendDisabled =
    chatMessages.length > 0 && chatMessages[chatMessages.length - 1].chat_finished;

  return (
    <div className="relative flex flex-col h-screen bg-gradient-to-br from-blue-100 to-purple-100 overflow-hidden">
      {/* Header */}
      <div className="flex justify-between items-center relative z-10 bg-white bg-opacity-90 p-4 shadow-md">
        <ArrowLeft onClick={() => navigate({ path: "/" })} />
        <h2 className="text-lg font-semibold text-center text-blue-600">
          {doc ? doc.title : "Loading..."}
        </h2>
        <div>{/* space */}</div>
      </div>

      <div className="flex h-screen overflow-hidden">
        {!sessionId ? (
          <div className="flex items-center justify-center w-full h-full">
            <div className="flex flex-col items-center justify-center">
              {prepareError ? (
                <>
                  <CircleAlert className="h-10 w-10 mb-4 text-red-500" />
                  <p className="text-base text-red-500">
                    対話プランの作成に失敗しました。前の画面に戻るか、ページの再読み込みをして、再度お試しください。
                  </p>
                </>
              ) : (
                <>
                  <Loader2 className="animate-spin h-10 w-10 mb-4 text-muted-foreground" />
                  <p className="text-base text-muted-foreground">
                    対話プラン考え中のため少々お待ちください...
                  </p>
                </>
              )}
            </div>
          </div>
        ) : (
          <>
            <div className="w-[50%] p-4 z-10 h-full opacity-90">
              {prepareError && (
                <p className="text-red-500">
                  エラーが発生しました。前の画面に戻るか、ページの再読み込みをして、再度お試しください。
                </p>
              )}
              {doc && (
                <MarkdownViewer
                  content={doc.content_markdown}
                  scrollToAnchor={scrollToAnchor}
                  className="p-8 shadow-lg bg-white"
                />
              )}
            </div>

            <div className="w-[50%] flex flex-col mr-4">
              <div className="w-full relative z-10 flex-1 overflow-y-auto py-4 space-y-4">
                {chatMessages.map((message, index) => (
                  <div
                    key={message.id}
                    ref={index === chatMessages.length - 1 ? lastMessageRef : null}
                  >
                    <ChatMessageBox message={message} />
                  </div>
                ))}
                {isAIThinking && <AIThinkingBox text="AIが考えています..." />}
                {chatError && (
                  <p className="text-red-500">
                    エラーが発生しました。
                    <br />
                    メッセージの再送信をお試しください。
                  </p>
                )}
                {chatMessages.length > 0 && chatMessages[chatMessages.length - 1].chat_finished && (
                  <div className="flex justify-center mt-8">
                    <Button
                      onClick={() => downloadKnowhow.downloadKnowhow(docId, sessionId)}
                      className="px-6 py-2 text-white rounded-full bg-blue-500 hover:bg-blue-600"
                    >
                      <DownloadIcon className="w-6 h-6 mr-2" />
                      得られたノウハウをダウンロード
                    </Button>
                  </div>
                )}
              </div>
              <MessageInputArea
                inputText={inputText}
                setInputText={setInputText}
                chatHistory={chatMessages}
                documentTitle={doc?.title}
                documentContent={doc?.content_markdown}
                sendMessage={(userInput) => {
                  // 引数がundefinedの場合はinputTextを使用
                  const textToSend = userInput ?? inputText;
                  if (sessionId) {
                    console.log("Sending message to AI:", textToSend);
                    sendMessageToAI(sessionId, docId, textToSend);
                    setShouldAutoScroll(true); // メッセージ送信時に自動スクロールを有効化
                  }
                }}
                isSendDisabled={isSendDisabled}
              />
            </div>
          </>
        )}
      </div>

      <NetworkNodesConnectionEffect />
    </div>
  );
}
