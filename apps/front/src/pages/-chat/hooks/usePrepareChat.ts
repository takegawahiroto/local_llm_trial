import { useEffect, useRef, useState } from "react";
import { apiClient } from "@/api-client";
import { useDocumentSessionId } from "@/atoms";
import { fetchUserInfo } from "@/utils/localStorageUtils";

export const usePrepareChat = (docId: string, isCommon: boolean) => {
  const [isChatReady, setIsChatReady] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const userInfo = fetchUserInfo();
  const { sessionId, isSessionInitialized, onSessionInitialized } = useDocumentSessionId(docId);
  const isInitialRef = useRef(!isSessionInitialized);

  useEffect(() => {
    if (!docId || !userInfo?.id || !sessionId) return;

    let isMounted = true;
    const maxTime = 6 * 60 * 1000;
    let remainingTime = maxTime;

    const start = async () => {
      console.log("preparing chat ...", sessionId, isSessionInitialized, docId);
      const res = await apiClient.api.chat[":session_id"].prepare.$post({
        param: { session_id: sessionId },
      });

      if (!isMounted) return;

      if (res.ok) {
        onSessionInitialized();
        setTimeout(poll, 100);
      } else {
        setTimeout(start, 5000);
      }
    }

    const poll = async () => {
      try {
        console.log("Checking chat ready...", sessionId, isSessionInitialized, docId);
        const res = await apiClient.api.chat[":session_id"].ready.$get({
          param: { session_id: sessionId },
        });

        if (res.ok) {
          onSessionInitialized();
        }

        if (!isMounted) return;

        const data = await res.json();
        if (data.ready) {
          setIsChatReady(true);
        } else {
          if (isInitialRef.current === true) {
            isInitialRef.current = false;
          }
          remainingTime -= 10000;
          if (remainingTime <= 0) {
            setError("Chat preparation was not completed in time");
          } else {
            setTimeout(poll, 10000);
          }
        }
      } catch (_err) {
        if (isMounted) {
          setError("Failed occurred while checking chat readiness");
        }
      }
    };

    poll();

    return () => {
      isMounted = false;
    };
  }, [docId, userInfo?.id, sessionId, isCommon, isSessionInitialized, onSessionInitialized]);

  return { isChatReady, error, sessionId };
};
