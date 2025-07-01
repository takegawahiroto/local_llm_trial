import { useCallback, useState } from "react";
import { apiClient } from "@/api-client";
import type { DocumentSummary } from "@/types";

export const useUploadDocument = () => {
  const [isUploading, setIsUploading] = useState(false);
  const [error, setError] = useState<string>("");


  const uploadDocument = useCallback(
    async (file: File, title: string): Promise<DocumentSummary | null> => {
      setIsUploading(true);
      setError("");

      const formData = new FormData();
      formData.append("title", title);
      formData.append("file", file);

      try {
        const res = await apiClient.api.documents.upload.$post({}, {
          init: {
            body: formData,
          }
        });
        if (!res.ok) {
          setError(`Upload failed: ${await res.text()}`);
          return null;
        }
        const { id } = await res.json();

        const newDoc: DocumentSummary = {
          id,
          title: title,
          summary: "",
          status: "processing",
        };
        return newDoc;
      } catch (err) {
        setError((err as Error).message);
        return null;
      } finally {
        setIsUploading(false);
      }
    },
    [],
  );

  return { uploadDocument, isUploading, error };
};
