import { useEffect, useState } from "react";
import { apiClient } from "@/api-client";
import type { DocumentContentDetail } from "@/types";

export const useDocumentContent = (docId: string, isCommon: boolean) => {
  const [doc, setDoc] = useState<DocumentContentDetail | null>(null);
  const [error, setError] = useState<string | null>(null);


  useEffect(() => {
    const fetchDoc = async () => {
      const doc = await apiClient.api["select-page"][":document_id"].$get({
        param: {
          document_id: docId,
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
  }, [docId, isCommon]);

  return { doc: doc, error };
};
