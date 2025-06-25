import { AnimatePresence, motion } from "framer-motion";
import { ListTree, Loader2 } from "lucide-react";
import { Suspense, useState } from "react";
import { useNavigate, useUserDocuments } from "@/atoms";
import NetworkNodesConnectionEffect from "@/components/NetworkNodeEffect";
import UsageInstruction from "@/components/UsageInstruction";
import UserEditDialog from "@/components/UserEditDialog";
import UserForm from "@/components/UserForm";
import { Button } from "@/components/ui/button";
import { Toaster } from "@/components/ui/sonner";
import FileUploadDialog from "@/pages/-index/FileUploadDialog";
import type { DocumentSummary } from "@/types";

import { fetchUserInfo, saveUserInfo } from "@/utils/localStorageUtils";
import { DocumentCard } from "./-index/DocumentCard.js";

export default function IndexPage() {
  const [userInfo, setUserInfo] = useState(() => fetchUserInfo());
  const randomId = () => crypto.randomUUID();
  const handleSave = (department: string, name: string) => {
    const newUserInfo = {
      id: userInfo?.id || randomId(),
      department,
      name,
    };
    saveUserInfo(newUserInfo);
    setUserInfo(newUserInfo);
  };
  const navigate = useNavigate();

  return (
    <div className="relative flex flex-col h-screen bg-gradient-to-br from-blue-100 to-purple-100 overflow-hidden">
      {userInfo && (
        <div className="absolute top-4 right-4 z-50">
          <UserEditDialog userInfo={userInfo} onSave={handleSave} />
        </div>
      )}
      <Suspense fallback={LoadingSpinner()}>
        <ContentArea
          userInfo={userInfo}
          onSave={handleSave}
          navigateToDashboard={() => navigate({ path: "/dashboard" })}
        />
      </Suspense>
      <NetworkNodesConnectionEffect />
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
  userInfo: { id: string; department: string; name: string } | null;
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

function Registration({ onSave }: { onSave: (department: string, name: string) => void }) {
  return (
    <>
      <motion.p className="text-center text-gray-700">
        以下のフォームに所属と名前を入力し、登録してください。
        <br />
        登録後、アプリのご利用が可能になります。
      </motion.p>
      <UserForm userInfo={null} onSave={onSave} buttonText="登録" mode="register" />
    </>
  );
}

function ContentArea({
  userInfo,
  onSave,
  navigateToDashboard,
}: {
  userInfo: { id: string; department: string; name: string } | null;
  onSave: (department: string, name: string) => void;
  navigateToDashboard: () => void;
}) {
  // こちらを使うとローカルのドキュメントを表示する
  // const { documents } = useDocuments({});
  const { documents, setDocuments, isLoading } = useUserDocuments({
    userId: userInfo?.id || "",
  });

  const handleUploadSuccess = async (newDoc: DocumentSummary) => {
    setDocuments((prevDocs) => [newDoc, ...prevDocs]);
  };
  const handleDeleteSuccess = async (deletedId: string) => {
    setDocuments((prevDocs) => prevDocs.filter((doc) => doc.id !== deletedId));
  };
  const contentComponent = (() => {
    if (userInfo === null) {
      return <Registration onSave={onSave} />;
    }

    if (isLoading) {
      return <LoadingSpinner />;
    }

    return <Documents documents={documents} onDeleteSuccess={handleDeleteSuccess} />;
  })();

  return (
    <>
      <motion.div
        className="w-full max-w-4xl mx-auto p-4 flex flex-col min-h-screen z-10 overflow-y-auto"
        initial={false}
        animate={{ gap: "2rem" }}
      >
        <InstructionAndActions
          userInfo={userInfo}
          onUploadSuccess={handleUploadSuccess}
          navigateToDashboard={navigateToDashboard}
        />
        {contentComponent}
      </motion.div>
      <Toaster />
    </>
  );
}
