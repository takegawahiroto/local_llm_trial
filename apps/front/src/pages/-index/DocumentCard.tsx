import { motion } from "framer-motion";
import { CircleAlert, Loader2, MoreVertical } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import {
  useClearChatSessionId,
  useDocumentSessionId,
  useIsSessionInReplanning,
  useNavigate,
} from "@/atoms";
import DeleteConfirmDialog from "@/components/DeleteConfirmDialog";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useChatReadyPolling } from "@/pages/-contents/hooks/useChatReadyPolling";
import { useDeleteDocument } from "@/pages/-index/hooks/useDeleteDocument";
import type { DocumentSummary } from "@/types";

interface DocumentCardProps {
  doc: DocumentSummary;
  index: number;
  onDeleteSuccess: (deletedId: string) => void;
}

export function DocumentCard({ doc, index, onDeleteSuccess }: DocumentCardProps) {
  const navigate = useNavigate();
  const clearSessionId = useClearChatSessionId();
  const { sessionId, isSessionInitialized } = useDocumentSessionId(doc.id);

  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [_, setIsDropdownOpen] = useState(false);
  const { deleteDocument, isDeleting, error } = useDeleteDocument();

  const isSessionInReplanning = useIsSessionInReplanning(doc.id);

  // アルゴ側からエラーを判定できる返り値が返ってくるようになったら、useChatReadyPollingを使ってドキュメントの状態を切り替える
  useChatReadyPolling(doc.id, sessionId, doc.is_common ?? false);

  const handleDelete = async (docId: string) => {
    const success = await deleteDocument(docId);
    if (success === true) {
      toast("資料を削除しました");
      onDeleteSuccess(doc.id);
    } else {
      toast("資料の削除に失敗しました");
      console.error("Failed to delete document:", error);
    }
  };

  return (
    <motion.div
      key={doc.id}
      layout
      initial={{ opacity: 0, scale: 0.8 }}
      animate={{ opacity: 1, scale: 1 }}
      exit={{ opacity: 0, scale: 0.8 }}
      transition={{ duration: 0.3, delay: index * 0.05 }}
      className="relative"
    >
      <Card className="h-full bg-white bg-opacity-90 shadow-lg transition-all duration-300 ease-in-out transform relative hover:scale-[1.02]">
        <div className="absolute top-2 right-2 z-30" onClick={(e) => e.stopPropagation()}>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" className="h-8 w-8 p-0">
                <MoreVertical className="h-4 w-4" />
              </Button>
            </DropdownMenuTrigger>

            <DropdownMenuContent>
              {doc.status === "ready" && !isSessionInReplanning && (
                <DropdownMenuItem
                  onClick={() => {
                    navigate({
                      path: "/contents",
                      docId: doc.id,
                      isCommon: doc.is_common ?? false,
                    });
                  }}
                >
                  対話開始ページを選択
                </DropdownMenuItem>
              )}
              {!doc.is_common && (
                <DropdownMenuItem
                  className="text-red-500 focus:text-red-500"
                  onClick={() => {
                    setIsDropdownOpen(false);
                    setTimeout(() => setIsDialogOpen(true), 0);
                  }}
                >
                  資料を削除
                </DropdownMenuItem>
              )}
              {sessionId &&
                isSessionInitialized &&
                import.meta.env.VITE_ENABLE_SETTINGS === "true" && (
                  <DropdownMenuItem
                    onClick={() => {
                      clearSessionId(doc.id);
                      toast("対話履歴をクリアしました");
                    }}
                  >
                    対話履歴をクリア
                  </DropdownMenuItem>
                )}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
        <div
          onClick={() => {
            if (doc.status === "ready") {
              navigate({
                path: "/chat",
                docId: doc.id,
                isCommon: doc.is_common ?? false,
              });
            } else {
              toast("現在このドキュメントはご利用いただけません");
            }
          }}
        >
          <CardHeader>
            <CardTitle className="text-sm">{doc.title}</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-gray-600 text-xs">
              {doc.status === "error" ? (
                <>
                  <br />
                  資料のアップロードに失敗しました
                </>
              ) : (
                `${removeHtmlElements(doc.summary).substring(0, 50)}...`
              )}
            </p>
          </CardContent>
        </div>
        {(doc.status === "processing" || isSessionInReplanning) && (
          <div className="absolute inset-0 flex items-center justify-center bg-white bg-opacity-70 z-20">
            <Loader2 className="animate-spin h-8 w-8 text-gray-500" />
          </div>
        )}
        {doc.status === "error" && (
          <div className="absolute inset-0 flex items-center justify-center bg-white bg-opacity-70 z-20">
            <CircleAlert className="h-8 w-8 text-red-500" />
          </div>
        )}
      </Card>
      <DeleteConfirmDialog
        isOpen={isDialogOpen}
        onOpenChange={setIsDialogOpen}
        onConfirm={() => handleDelete(doc.id)}
        isDeleting={isDeleting}
      />
    </motion.div>
  );
}

function removeHtmlElements(markdown: string): string {
  const withoutTags = markdown.replace(/<\/?[^>]+>/g, "");
  return withoutTags.replace(/\r?\n\s*\n/g, "\n\n").trim();
}
