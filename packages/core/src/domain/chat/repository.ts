import type { Tx } from "@repo/shared";
import type { DocumentId } from "../document/index.js";
import type { UserId } from "../user/index.js";
import type {
  ChatMessageModel,
  ChatSessionId,
  ChatSessionModel,
  ChatSessionStatus,
  ChatSessionSummary,
} from "./model.js";

/**
 * 対話セッションリポジトリインターフェース
 */
export interface ChatSessionRepository {
  /**
   * 対話セッションを保存（作成または更新）
   */
  save: (tx: Tx, session: ChatSessionModel) => Promise<void>;

  /**
   * 指定されたIDの対話セッションを取得
   */
  findById: (tx: Tx, sessionId: ChatSessionId) => Promise<ChatSessionModel | null>;

  /**
   * 指定されたユーザーIDとドキュメントIDの対話セッション一覧を取得
   */
  findByUserIdAndDocumentId: (
    tx: Tx,
    userId: UserId,
    documentId: DocumentId,
  ) => Promise<ChatSessionModel[]>;

  /**
   * 指定されたユーザーIDの対話セッション概要一覧を取得
   */
  findSummariesByUserId: (tx: Tx, userId?: UserId) => Promise<ChatSessionSummary[]>;

  /**
   * 指定されたIDの対話セッションを削除
   */
  delete: (tx: Tx, sessionId: ChatSessionId) => Promise<void>;

  /**
   * 指定されたIDの対話セッションのステータスを更新
   */
  updateStatus: (tx: Tx, sessionId: ChatSessionId, status: ChatSessionStatus) => Promise<void>;
}

/**
 * 対話メッセージリポジトリインターフェース
 */
export interface ChatMessageRepository {
  /**
   * 対話メッセージを保存（作成のみ）
   */
  save: (tx: Tx, message: ChatMessageModel) => Promise<void>;

  /**
   * 指定されたセッションIDの対話メッセージ一覧を取得
   */
  findBySessionId: (tx: Tx, sessionId: ChatSessionId) => Promise<ChatMessageModel[]>;

  /**
   * 指定されたセッションIDの対話メッセージを全て削除（cascade削除用）
   */
  deleteBySessionId: (tx: Tx, sessionId: ChatSessionId) => Promise<void>;
}
