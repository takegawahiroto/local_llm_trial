import { useCallback, useState } from "react";
import { apiClient } from "@/api-client";
import type { DocumentSummary } from "@/types";
import { fetchUserInfo } from "@/utils/localStorageUtils";

export const useUploadDocument = () => {
  const [isUploading, setIsUploading] = useState(false);
  const [error, setError] = useState<string>("");

  const userInfo = fetchUserInfo();

  const uploadDocument = useCallback(
    async (file: File, title: string): Promise<DocumentSummary | null> => {
      setIsUploading(true);
      setError("");

      if (!userInfo) {
        setIsUploading(false);
        setError("User information not found");
        return null;
      }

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
    [userInfo],
  );

  return { uploadDocument, isUploading, error };
};
