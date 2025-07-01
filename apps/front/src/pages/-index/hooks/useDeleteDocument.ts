import { useCallback, useState } from "react";
import { apiClient } from "@/api-client";

export const useDeleteDocument = () => {
  const [isDeleting, setIsDeleting] = useState(false);
  const [error, setError] = useState<string>("");

  const deleteDocument = useCallback(
    async (docId: string) => {
      setIsDeleting(true);
      setError("");

      try {
        await apiClient.api.documents[":document_id"].$delete({
          param: {
            document_id: docId,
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
    [],
  );

  return { deleteDocument, isDeleting, error };
};
