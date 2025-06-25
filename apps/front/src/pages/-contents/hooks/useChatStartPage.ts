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
      const res = await apiClient.POST("/api/chat/start-page", {
        headers: {
          "X-User-Id": userInfo.id,
          "X-Is-Common-Doc": isCommon.toString(),
        },
        body: {
          session_id: sessionId,
          document_id: docId,
          start_page: startPage,
        },
        parseAs: "json",
      });

      if (res.response.ok) {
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
