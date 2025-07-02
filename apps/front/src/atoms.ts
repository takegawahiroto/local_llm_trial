import { atom, useAtom, useAtomValue, useSetAtom } from "jotai";
import { atomWithStorage } from "jotai/utils";
import { atomWithLocation } from "jotai-location";
import { useCallback, useEffect, useMemo, useState } from "react";

import type { DocumentSummary } from "@/types";

import { apiClient } from "./api-client.js";

/// documents
const documentsAtomFamily = atom<DocumentSummary[]>([]);

export const useUserDocuments = () => {
  const [documents, setDocuments] = useAtom(documentsAtomFamily);
  // ポーリングの度にローディングすると画面がチカチカするので初回取得時のみローディングを表示する
  const [isLoading, setIsLoading] = useState(true);

  const fetchDocuments = useCallback(async () => {
    try {
      const res = await apiClient.api.documents.$get();
      if (!res.ok) {
        console.error((res as any).error);
        return;
      }
      const sessionRes = await apiClient.api.sessions.$get({});
      if (!sessionRes.ok) {
        console.error((sessionRes as any).error);
        return;
      }
      const sessions = await sessionRes.json();
      const docIdToSessionStatus: Record<string, "READY" | "PROCESSING"> = {
        ...Object.fromEntries(
          sessions.sessions.map((s) => [s.documentId, s.status]),
        ),
      };

      const data = await res.json();
      setDocuments(data.documents.map(d => {
        const sessionStatus = docIdToSessionStatus[d.id] ?? "NONE";
        if (d.analysisResult?.status === "COMPLETED") {
          return {
            id: d.id,
            title: d.title,
            summary: d.analysisResult.summary,
            status: "ready",
            sessionStatus,
          };
        } else if (d.analysisResult?.status === "FAILED") {
          return {
            id: d.id,
            title: d.title,
            summary: "",
            status: "error",
            sessionStatus,
          };
        }
        return {
          id: d.id,
          title: d.title,
          summary: "",
          status: "processing",
          sessionStatus,
        };
      }));
    } catch (err) {
      console.error("Error fetching documents:", err);
    } finally {
      setIsLoading(false);
    }
  }, [setDocuments]);

  useEffect(() => {
    fetchDocuments();
    // アップロード後のドキュメント状態を取得するために20秒毎にポーリング
    const interval = setInterval(fetchDocuments, 20000);
    return () => clearInterval(interval);
  }, [fetchDocuments]);

  return {
    fetchDocuments,
    documents,
    setDocuments,
    isLoading,
  };
};

/// sessionIds
const sessionIdsAtom = atomWithStorage<{ [documentId: string]: string }>("sessionIds", {});

export const useDocumentSessionId = (docId: string) => {
  const [sessionIds, setSessionIds] = useAtom(sessionIdsAtom);
  const sessionId = sessionIds[docId] ?? crypto.randomUUID();

  // NOTE: 分かりづらいがブラウザにデータ残ってしまっているので、
  // 後方互換を維持してセッション初期化判定を正確に行うため、
  // sessionId有無で初期化済み化を判定する。未初期化の場合でも
  // すぐにsessionIdを保存せずに呼び出し側での初期化成功時にonSesionInitialized()を
  // 呼び出したタイミングで保存する
  const isSessionInitialized = !!sessionIds[docId];
  const onSessionInitialized = () => {
    if (sessionIds[docId] === sessionId) {
      return; // すでに初期化済みの場合は更新しない
    }

    setSessionIds((prev) => ({
      ...prev,
      [docId]: sessionId,
    }));
  };

  return {
    sessionId,
    isSessionInitialized,
    onSessionInitialized,
  };
};

export const useClearChatSessionId = () => {
  const [_, setSessionIds] = useAtom(sessionIdsAtom);

  return (docId: string) => {
    setSessionIds((prev) => {
      const newSessionIds = { ...prev };
      delete newSessionIds[docId];
      return newSessionIds;
    });
  };
};

/// navigation
const locationAtom = atomWithLocation();

type Route =
  | { path: "/" }
  | { path: "/chat"; docId: string; isCommon: boolean }
  | { path: "/contents"; docId: string; isCommon: boolean }
  | { path: "/dashboard" };

export const useNavigate = () => {
  const setLoc = useSetAtom(locationAtom);

  return useCallback(
    (route: Route) => {
      if (route.path === "/") {
        setLoc(
          { pathname: "/", searchParams: new URLSearchParams() },
          {
            replace: true,
          },
        );
      }
      if (route.path === "/contents") {
        const params = new URLSearchParams({ docId: route.docId });
        params.set("isCommon", String(route.isCommon));

        setLoc({
          pathname: "/contents",
          searchParams: params,
        });
      }
      if (route.path === "/chat") {
        const params = new URLSearchParams({ docId: route.docId.toString() });
        params.set("isCommon", String(route.isCommon));

        setLoc({
          pathname: "/chat",
          searchParams: params,
        });
      }
      if (route.path === "/dashboard") {
        setLoc({
          pathname: "/dashboard",
        });
      }
    },
    [setLoc],
  );
};

export const useLocation = (): Route => {
  const loc = useAtomValue(locationAtom);
  const fallbackRoute: Route = useMemo(() => ({ path: "/" }), []);

  if (loc.pathname === "/") {
    return { path: "/" };
  }

  if (loc.pathname === "/contents") {
    const docId = loc.searchParams?.get("docId");
    const rawIsCommon = loc.searchParams?.get("isCommon");
    if (!docId || rawIsCommon == null) {
      return fallbackRoute;
    }

    const isCommon = rawIsCommon === "true";

    return { path: "/contents", docId, isCommon };
  }

  if (loc.pathname === "/chat") {
    const docId = loc.searchParams?.get("docId");
    const rawIsCommon = loc.searchParams?.get("isCommon");
    if (!docId || rawIsCommon == null) {
      return fallbackRoute;
    }
    const isCommon = rawIsCommon === "true";

    return { path: "/chat", docId: docId, isCommon };
  }

  if (loc.pathname === "/dashboard") {
    return { path: "/dashboard" };
  }

  return fallbackRoute;
};

// transcription correction
const transcriptionCorrectionEnabledAtom = atomWithStorage<boolean>(
  "transcriptionCorrectionEnabled",
  true,
);
export const useTranscriptionCorrectionEnabled = () => useAtom(transcriptionCorrectionEnabledAtom);
