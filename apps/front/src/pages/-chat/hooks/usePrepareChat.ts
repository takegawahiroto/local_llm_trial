import { useEffect, useRef, useState } from "react";
import { apiClient } from "@/api-client";
import { DocumentDetail } from "@/types";

export const usePrepareChat = (docId: string, isCommon: boolean) => {
  const [state, setState] = useState<{
    error: string | null;
    sessionId: string | null;
    document: DocumentDetail | null;
  }>({
    error: null,
    sessionId: null,
    document: null,
  });

  const initializeRequestedRef = useRef<boolean>(false);

  useEffect(() => {
    let isMounted = true;
    const maxTime = 6 * 60 * 1000;
    let remainingTime = maxTime;

    const getSessionId = async (docId: string) => {
      const res = await apiClient.api.chat["open"].$post({
        json: {
          documentId: docId,
        }
      });
      if (!res.ok) {
        throw new Error("Failed to create chat session");
      }
      const data = await res.json();
      return data.sessionId;
    }
    const initSession = async (sessionId: string) => {
      if (initializeRequestedRef.current) return;

      initializeRequestedRef.current = true;

      const res = await apiClient.api.chat[":session_id"].prepare.$post({
        param: { session_id: sessionId },
      });
      if (!res.ok) {
        throw new Error("Failed to initialize chat session");
      }
      return false;
    }

    const poll = async (sessionId: string) => {
      while (remainingTime > 0 && isMounted) {
        const res = await apiClient.api.chat[":session_id"].ready.$get({
          param: { session_id: sessionId },
        });
        const data = await res.json();
        if (data?.ready) {
          return;
        }
        await new Promise((resolve) => setTimeout(resolve, 500));
        remainingTime -= 500;
      }
    }

    const getDocumentToShow = async (sessionId: string) => {
      const res = await apiClient.api.chat[":session_id"].document.$get({
        param: { session_id: sessionId },
      });
      if (!res.ok) {
        throw new Error("Failed to fetch document details");
      }
      const data = await res.json();
      return data;
    }

    const start = async () => {
      try {
        const sessionId = await getSessionId(docId);
        if (!sessionId) {
          setState({
            error: "Failed to create chat session",
            sessionId: null,
            document: null,
          });
          return;
        }

        await initSession(sessionId);
        await poll(sessionId);
        const doc = await getDocumentToShow(sessionId);

        setState({
          error: null,
          sessionId: sessionId,
          document: {
            title: doc.title,
            content_markdown: doc.markdownContent,
          },
        });
        return;
      }
      catch (err) {
        setState({
          error: "Failed to prepare chat session: " + (err as Error).message,
          sessionId: null,
          document: null,
        });
        return;
      }
    };
    start();

    return () => {
      isMounted = false;
    };
  }, [docId]);

  return state;
};
