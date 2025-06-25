import { useCallback, useState } from "react";
import { apiClient } from "@/api-client";
import { fetchUserInfo } from "@/utils/localStorageUtils";

export const useDeleteDocument = () => {
  const [isDeleting, setIsDeleting] = useState(false);
  const [error, setError] = useState<string>("");

  const userInfo = fetchUserInfo();

  const deleteDocument = useCallback(
    async (docId: string) => {
      setIsDeleting(true);
      setError("");

      if (!userInfo) {
        setError("User information not found");
        setIsDeleting(false);
        return;
      }

      try {
        await apiClient.DELETE("/api/documents/{document_id}", {
          headers: { "X-User-Id": userInfo.id },
          params: {
            path: {
              document_id: docId,
            },
          },
        });
        return true;
      } catch (err) {
        setError((err as Error).message);
        return false;
      } finally {
        setIsDeleting(false);
      }
    },
    [userInfo],
  );

  return { deleteDocument, isDeleting, error };
};
