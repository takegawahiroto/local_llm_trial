import { useEffect, useState } from "react";
import { apiClient } from "@/api-client";
import { useDocumentSessionId } from "@/atoms";
import type { DocumentDetail } from "@/types";
import { fetchUserInfo } from "@/utils/localStorageUtils";

export const useDocument = (docId: string, isChatReady: boolean, isCommon: boolean) => {
  const [doc, setDoc] = useState<DocumentDetail | null>(null);
  const [error, setError] = useState<string | null>(null);

  const userInfo = fetchUserInfo();
  const { sessionId } = useDocumentSessionId(docId);

  useEffect(() => {
    if (!docId || !userInfo?.id || !sessionId || !isChatReady) return;

    const fetchDoc = async () => {
      const doc = await apiClient.api.documents[":document_id"].$get({
        param: {
          document_id: docId,
        },
      });

      if (!doc.ok) {
        setError("Failed to fetch document");
        return;
      }
      const data = await doc.json();
      if (!data || !data.analysisResult || data.analysisResult.status !== "COMPLETED") {
        setError("Document analysis result not found");
        return;
      }
      setDoc({
        title: data.analysisResult.title,
      });
    };

    fetchDoc();
  }, [docId, userInfo?.id, sessionId, isChatReady, isCommon]);

  return { doc: doc, error };
};
