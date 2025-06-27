import { useState } from "react";
import { apiClient } from "@/api-client";
import { useDocumentSessionId, useNavigate } from "@/atoms";

import { fetchUserInfo } from "@/utils/localStorageUtils";

export const useChatStartPage = (docId: string, isCommon: boolean) => {
  const navigate = useNavigate();
  const [error, setError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);

  const userInfo = fetchUserInfo();
  const { sessionId, onSessionInitializedWithReplanning } = useDocumentSessionId(docId);

  const selectPage = async (startPage: number) => {
    if (!docId || !userInfo?.id || !sessionId) return;

    setIsLoading(true);
    try {
      const res = await apiClient.api.chat[":session_id"]["select-page"].$post({
        param: {
          session_id: sessionId,
        },
        json: {
          page_number: startPage,
        },
      });

      if (res.ok) {
        onSessionInitializedWithReplanning();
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
