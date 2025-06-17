import type { UserId } from "@core/user/domain/model";
import type { DocumentId, DocumentModel } from "./document-model";

/**
 * ドキュメントリポジトリインターフェース
 */
export interface DocumentRepository {
  /**
   * ドキュメントを保存（作成または更新）
   */
  save: (document: DocumentModel) => Promise<void>;

  /**
   * 指定されたIDのドキュメントを取得
   */
  findById: (documentId: DocumentId) => Promise<DocumentModel | null>;

  /**
   * 指定された所有者のドキュメント一覧を取得
   */
  findByOwnerId: (ownerId: UserId) => Promise<DocumentModel[]>;

  /**
   * 指定されたIDのドキュメントを削除
   */
  delete: (documentId: DocumentId) => Promise<void>;
}
