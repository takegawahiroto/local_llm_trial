import type { Tx } from "../../shared";
import type { UserId } from "../../user/domain/model";
import type { DocumentId, DocumentModel } from "./document-model";
import type { TopicId, TopicModel } from "./topic-model";

/**
 * トピックフィルター
 */
export type TopicListFilter = {
  creatorId?: UserId;
};

/**
 * トピックリポジトリインターフェース
 */
export interface TopicRepository {
  /**
   * トピックを保存（作成または更新）
   */
  save: (tx: Tx, topic: TopicModel) => Promise<void>;

  /**
   * 指定されたIDのトピックを取得
   */
  findById: (tx: Tx, topicId: TopicId) => Promise<TopicModel | null>;

  /**
   * フィルター条件でトピックを検索
   */
  findByFilter: (tx: Tx, filter?: TopicListFilter) => Promise<TopicModel[]>;

  /**
   * 指定されたIDのトピックを削除
   */
  delete: (tx: Tx, topicId: TopicId) => Promise<void>;
}

/**
 * ドキュメントリポジトリインターフェース
 */
export interface DocumentRepository {
  /**
   * ドキュメントを保存（作成または更新）
   */
  save: (tx: Tx, document: DocumentModel) => Promise<void>;

  /**
   * 指定されたIDのドキュメントを取得
   */
  findById: (tx: Tx, documentId: DocumentId) => Promise<DocumentModel | null>;

  /**
   * 指定された所有者のドキュメント一覧を取得
   */
  findByOwnerId: (tx: Tx, ownerId: UserId) => Promise<DocumentModel[]>;

  /**
   * 指定されたトピックのドキュメント一覧を取得
   */
  findByTopicId: (tx: Tx, topicId: TopicId) => Promise<DocumentModel[]>;

  /**
   * 指定されたIDのドキュメントを削除
   */
  delete: (tx: Tx, documentId: DocumentId) => Promise<void>;
}
