import { useCallback } from "react";
import { apiClient } from "@/api-client";
import { fetchUserInfo } from "@/utils/localStorageUtils";

export const useDownloadKnowhow = (isCommon: boolean) => {
  const userInfo = fetchUserInfo();

  const downloadKnowhow = useCallback(
    async (docId: string, sessionId: string) => {
      const res = await apiClient.GET("/api/chat/download/{document_id}/{session_id}", {
        headers: {
          "X-User-Id": userInfo?.id,
          "X-Is-Common-Doc": isCommon.toString(),
        },
        params: {
          path: {
            session_id: sessionId,
            document_id: docId,
          },
        },
        parseAs: "blob",
      });
      if (res.error) {
        throw new Error(`Failed to download knowhow: ${res.error}`);
      }

      const url = window.URL.createObjectURL(res.data);
      const a = document.createElement("a");
      a.href = url;
      a.download = `knowhow_${docId}_${sessionId}.csv`;
      a.className = "hidden";
      document.body.appendChild(a);
      a.click();
      window.URL.revokeObjectURL(url);
      document.body.removeChild(a);
    },
    [userInfo?.id, isCommon],
  );

  return { downloadKnowhow };
};
