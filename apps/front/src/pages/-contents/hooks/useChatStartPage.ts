import { useState } from "react";
import { apiClient } from "@/api-client";
import { useDocumentSessionId, useNavigate } from "@/atoms";

export const useChatStartPage = (docId: string) => {
  const navigate = useNavigate();
  const [error, setError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);

  const { sessionId, } = useDocumentSessionId(docId);

  const selectPage = async (startPage: number) => {
    setIsLoading(true);
    try {
      const res = await apiClient.api["select-page"][":document_id"].$post({
        param: {
          document_id: docId,
        },
        json: {
          pageNumber: startPage,
        },
      });

      if (res.ok) {
        navigate({ path: "/" });
      } else {
        setError("Faled to select page");
      }
    } catch (_e) {
      setError("Faled to select page");
    } finally {
      setIsLoading(false);
    }
  };

  return { selectPage, error, sessionId, isLoading };
};
