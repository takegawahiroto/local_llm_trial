import { useCallback } from "react";
import { apiClient } from "@/api-client";
import { fetchUserInfo } from "@/utils/localStorageUtils";

export const useDownloadKnowhow = (isCommon: boolean) => {
  const userInfo = fetchUserInfo();

  const downloadKnowhow = useCallback(
    async (docId: string, sessionId: string) => {
      const res = await apiClient.api.chat[":session_id"].download.$get(
        {
          param: {
            session_id: sessionId,
          },
        },
      );
      if (!res.ok) {
        throw new Error(`Failed to download knowhow: ${await res.text()}`);
      }

      const data = await res.blob();
      const url = window.URL.createObjectURL(data);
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
