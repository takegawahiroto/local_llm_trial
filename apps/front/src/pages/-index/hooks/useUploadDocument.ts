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
        setError("User information not found");
        setIsUploading(false);
        return null;
      }

      const formData = new FormData();
      formData.append("document_id", crypto.randomUUID());
      formData.append("title", title);
      formData.append("file", file);

      try {
        const res = await apiClient.POST("/api/documents/upload", {
          headers: { "X-User-Id": userInfo.id },
          body: formData as any,
          parseAs: "json",
        });
        if (res.error) {
          setError(`Upload failed: ${res.error}`);
          return null;
        }
        const { id, title, status } = res.data;

        const newDoc: DocumentSummary = {
          id,
          title: title,
          content_summary: "",
          status: status,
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
