import { AnimatePresence, motion } from "framer-motion";
import { ListTree, Loader2 } from "lucide-react";
import { Suspense, useEffect } from "react";
import { useNavigate, useUserDocuments } from "@/atoms";
import NetworkNodesConnectionEffect from "@/components/NetworkNodeEffect";
import UsageInstruction from "@/components/UsageInstruction";
import UserEditDialog from "@/components/UserEditDialog";
import UserForm from "@/components/UserForm";
import { Button } from "@/components/ui/button";
import { Toaster } from "@/components/ui/sonner";
import FileUploadDialog from "@/pages/-index/FileUploadDialog";
import type { DocumentSummary } from "@/types";

import { DocumentCard } from "./-index/DocumentCard.js";
import { useUserProfile } from "./-index/hooks/useUserProfile.js";

export default function IndexPage() {
  const userProfile = useUserProfile();
  const { documents, isLoading, fetchDocuments } = useUserDocuments();
  const navigate = useNavigate();

  useEffect(() => {
    userProfile.fetchUserProfile();
  }, []);

  const contentComponent = (() => {
    if (isLoading) {
      return <LoadingSpinner />;
    }

    return <Documents documents={documents} onDeleteSuccess={() => fetchDocuments()} />;
  })();

  return (
    <div className="relative flex flex-col h-screen bg-gradient-to-br from-blue-100 to-purple-100 overflow-y-auto">
      <NetworkNodesConnectionEffect />
      <div className="w-full max-w-4xl mx-auto p-4 flex flex-col items-center justify-between z-10">
        <InstructionAndActions
          userInfo={userProfile.userProfile}
          onUploadSuccess={() => fetchDocuments()}
          navigateToDashboard={() => navigate({ path: "/dashboard" })}
        />
        {userProfile.userProfile && (
          <>
            <div className="absolute top-4 right-4 z-50">
              <UserEditDialog userInfo={userProfile.userProfile} onSave={userProfile.registerUser} />
            </div>
            <Suspense fallback={LoadingSpinner()}>
              <motion.div
                className="w-full mx-auto p-4 flex flex-col overflow-y-auto"
                initial={false}
                animate={{ gap: "2rem" }}
              >
                {contentComponent}
              </motion.div>
              <Toaster />
            </Suspense>
          </>
        )}
        {!userProfile.isLoading && !userProfile.userProfile && (
          <Registration onSave={userProfile.registerUser} isRegistering={userProfile.isRegistering} error={userProfile.registrationError} />
        )}
      </div>
    </div>
  );
}

function LoadingSpinner() {
  return (
    <div className="flex items-center justify-center h-screen">
      <Loader2 className="w-12 h-12 animate-spin text-blue-500 text-opacity-50" />
    </div>
  );
}

function InstructionAndActions({
  userInfo,
  onUploadSuccess,
  navigateToDashboard,
}: {
  userInfo: { department: string; name: string } | undefined;
  onUploadSuccess: (newDoc: DocumentSummary) => void;
  navigateToDashboard: () => void;
}) {
  return (
    <motion.div
      className="relative"
      initial={false}
      animate={{ marginTop: "10vh" }}
      transition={{ duration: 0.5 }}
    >
      <div className="mb-4">
        <UsageInstruction />
        {userInfo && (
          <div className="flex gap-4 justify-end mt-2">
            <Button variant="outline" onClick={() => navigateToDashboard()} className="shadow-md">
              <ListTree className="mr-2" />
              ノウハウ一覧(トライアル)を表示
            </Button>
            <FileUploadDialog onUploadSuccess={onUploadSuccess} />
          </div>
        )}
      </div>
    </motion.div>
  );
}

function Documents({
  documents,
  onDeleteSuccess,
}: {
  documents: DocumentSummary[];
  onDeleteSuccess: (deletedId: string) => void;
}) {
  return (
    <>
      <AnimatePresence mode="popLayout">
        <motion.div className="grid gap-4 mt-1 grid-cols-3" layout>
          {documents.map((doc, index) => (
            <DocumentCard key={doc.id} doc={doc} index={index} onDeleteSuccess={onDeleteSuccess} />
          ))}
        </motion.div>
      </AnimatePresence>
      {documents.length === 0 && (
        <motion.p
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="text-center text-gray-500 mt-4"
        >
          資料が見つかりません。
          <br />
          右上のボタンから資料をアップロードしてください
        </motion.p>
      )}
    </>
  );
}

function Registration({
  onSave,
  error,
  isRegistering
}: {
  onSave: (department: string, name: string) => void,
  error?: string,
  isRegistering?: boolean
}
) {
  return (
    <>
      <p className="mt-12 text-center text-gray-700">
        以下のフォームに所属と名前を入力し、登録してください。
        <br />
        登録後、アプリのご利用が可能になります。
      </p>
      {error && (
        <p className="text-red-500 text-center mt-4">
          {error}
        </p>
      )}
      <UserForm userInfo={undefined} onSave={onSave} buttonText={isRegistering ? "..." : "登録"} mode="register" />
    </>
  );
}
