import { useEffect, useRef, useState } from "react";
import { apiClient } from "@/api-client";
import { useClearReplanningSessionId, useIsSessionInReplanning } from "@/atoms";
import { fetchUserInfo } from "@/utils/localStorageUtils";

export const useChatReadyPolling = (docId: string, sessionId: string, isCommon: boolean) => {
  const [_ready, setReady] = useState(false);
  // const [error, setError] = useState<string | null>(null); // 5/21現在はアルゴからエラーは返ってこない
  const userInfo = fetchUserInfo();
  const clearReplanningSessionId = useClearReplanningSessionId();
  const hasStartedPolling = useRef(false);
  const isSessionInReplanning = useIsSessionInReplanning(docId);

  const shouldStartPolling = !!docId && !!userInfo?.id && !!sessionId && isSessionInReplanning;

  useEffect(() => {
    if (!shouldStartPolling || hasStartedPolling.current) return;

    hasStartedPolling.current = true;
    let isMounted = true;
    const maxTime = 12 * 60 * 1000; // アルゴ側で10分のタイムアウトを設定しているが、念のため15分で設定
    let remainingTime = maxTime;

    const poll = async () => {
      try {
        const res = await apiClient.POST("/api/chat/ready-status", {
          headers: {
            "X-User-Id": userInfo.id,
            "X-Is-Common-Doc": isCommon.toString(),
          },
          body: {
            session_id: sessionId,
            document_id: docId,
          },
          parseAs: "json",
        });

        if (!isMounted) return;

        if (res.data?.ready || remainingTime <= 0) {
          setReady(true);
          clearReplanningSessionId(docId);
        } else {
          remainingTime -= 10000;
          setTimeout(poll, 10000);
        }
      } catch (e) {
        setReady(true);
        clearReplanningSessionId(docId);
        console.error("Polling error:", e);
      }
    };
    poll();
    return () => {
      isMounted = false;
    };
  }, [docId, userInfo?.id, sessionId, isCommon, clearReplanningSessionId, shouldStartPolling]);

  // return { ready , error  };
};
