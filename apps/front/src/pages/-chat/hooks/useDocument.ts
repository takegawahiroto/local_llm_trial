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
      const doc = await apiClient.GET("/api/documents/{document_id}", {
        headers: {
          "X-User-Id": userInfo.id,
          "X-Session-Id": sessionId,
          "X-Is-Common-Doc": isCommon.toString(),
        },
        params: {
          path: {
            document_id: docId,
          },
        },
      });
      if (doc.error) {
        setError("Failed to fetch document");
        return;
      }
      setDoc(doc.data);
    };

    fetchDoc();
  }, [docId, userInfo?.id, sessionId, isChatReady, isCommon]);

  return { doc: doc, error };
};
