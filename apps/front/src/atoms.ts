import { atom, useAtom, useAtomValue, useSetAtom } from "jotai";
import { atomFamily, atomWithStorage } from "jotai/utils";
import { atomWithLocation } from "jotai-location";
import { useCallback, useEffect, useMemo, useState } from "react";

import type { DocumentSummary } from "@/types";

import { apiClient } from "./api-client.js";

/// documents
const documentsAtom = atom(async () => {
  const response = await apiClient.GET("/api/documents");
  if (response.error) {
    console.error((response as any).error);
    throw new Error("Failed to fetch documents");
  }

  return response.data;
});

export const useDocuments = ({ searchQuery }: { searchQuery?: string }) => {
  const documents = useAtomValue(documentsAtom);
  const query = searchQuery?.trim();
  const filtered = documents.filter(
    (doc) =>
      doc.title.toLowerCase().includes(query?.toLowerCase() || "") ||
      doc.content_summary.toLowerCase().includes(query?.toLowerCase() || ""),
  );

  return {
    documents: filtered,
    hasSearched: !!query,
  };
};

const documentsAtomFamily = atomFamily(() => atom<DocumentSummary[]>([]));

export const useUserDocuments = ({
  userId,
  searchQuery = "",
}: {
  userId: string;
  searchQuery?: string;
}) => {
  const [documents, setDocuments] = useAtom(documentsAtomFamily(userId));
  // ポーリングの度にローディングすると画面がチカチカするので初回取得時のみローディングを表示する
  const [isLoading, setIsLoading] = useState(true);

  const fetchDocuments = useCallback(async () => {
    if (!userId) return;
    try {
      const res = await apiClient.GET("/api/documents", {
        headers: { "X-User-Id": userId },
      });
      if (res.error) {
        console.error((res as any).error);
        return;
      }
      setDocuments(res.data);
    } catch (err) {
      console.error("Error fetching documents:", err);
    } finally {
      setIsLoading(false);
    }
  }, [userId, setDocuments]);

  useEffect(() => {
    fetchDocuments();
    // アップロード後のドキュメント状態を取得するために20秒毎にポーリング
    const interval = setInterval(fetchDocuments, 20000);
    return () => clearInterval(interval);
  }, [fetchDocuments]);

  const query = searchQuery.trim();
  const filtered = documents.filter(
    (doc) =>
      doc.title.toLowerCase().includes(query.toLowerCase()) ||
      doc.content_summary.toLowerCase().includes(query.toLowerCase()),
  );

  return {
    documents: filtered,
    setDocuments,
    isLoading,
    hasSearched: !!query,
  };
};

/// sessionIds
const sessionIdsAtom = atomWithStorage<{ [documentId: string]: string }>("sessionIds", {});
const replanningSessionIdsAtom = atomWithStorage<{ [docId: string]: string }>(
  "replanningSessionIds",
  {},
);

export const useDocumentSessionId = (docId: string) => {
  const [sessionIds, setSessionIds] = useAtom(sessionIdsAtom);
  const sessionId = sessionIds[docId] ?? crypto.randomUUID();
  const setReplanningSessionIds = useSetAtom(replanningSessionIdsAtom);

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

  const onSessionInitializedWithReplanning = () => {
    onSessionInitialized();
    setReplanningSessionIds((prev) => ({
      ...prev,
      [docId]: sessionId,
    }));
  };

  return {
    sessionId,
    isSessionInitialized,
    onSessionInitialized,
    onSessionInitializedWithReplanning,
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

export const useClearReplanningSessionId = () => {
  const setReplanningSessionIds = useSetAtom(replanningSessionIdsAtom);
  return (docId: string) => {
    setReplanningSessionIds((prev) => {
      const newSessionIds = { ...prev };
      delete newSessionIds[docId];
      return newSessionIds;
    });
  };
};

export const useIsSessionInReplanning = (docId: string): boolean => {
  const replanningSessionIds = useAtomValue(replanningSessionIdsAtom);
  return !!replanningSessionIds[docId];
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
