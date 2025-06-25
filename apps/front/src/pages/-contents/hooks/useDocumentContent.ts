import { useEffect, useState } from "react";
import { apiClient } from "@/api-client";
import type { DocumentContentDetail } from "@/types";
import { fetchUserInfo } from "@/utils/localStorageUtils";

export const useDocumentContent = (docId: string, isCommon: boolean) => {
  const [doc, setDoc] = useState<DocumentContentDetail | null>(null);
  const [error, setError] = useState<string | null>(null);

  const userInfo = fetchUserInfo();

  useEffect(() => {
    if (!docId || !userInfo?.id) return;
    const fetchDoc = async () => {
      const doc = await apiClient.GET("/api/documents/{document_id}/contents", {
        headers: {
          "X-User-Id": userInfo.id,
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
  }, [docId, userInfo?.id, isCommon]);

  return { doc: doc, error };
};
