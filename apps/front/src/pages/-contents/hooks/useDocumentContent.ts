import { useEffect, useState } from "react";
import { apiClient } from "@/api-client";
import type { DocumentContentDetail } from "@/types";
import { fetchUserInfo } from "@/utils/localStorageUtils";

export const useDocumentContent = (docId: string, sessionId: string, isCommon: boolean) => {
  const [doc, setDoc] = useState<DocumentContentDetail | null>(null);
  const [error, setError] = useState<string | null>(null);

  const userInfo = fetchUserInfo();

  useEffect(() => {
    if (!docId || !userInfo?.id) return;
    const fetchDoc = async () => {
      const doc = await apiClient.api.chat[":session_id"]["selectable-pages"].$get({
        param: {
          session_id: sessionId,
        }
      });
      if (!doc.ok) {
        setError("Failed to fetch document");
        return;
      }
      const data = await doc.json();
      setDoc(data);
    };

    fetchDoc();
  }, [docId, userInfo?.id, isCommon]);

  return { doc: doc, error };
};
