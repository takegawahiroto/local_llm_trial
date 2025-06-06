import { type DIContainer, defineDependency, defineProvider } from "@api/shared";
import { drizzlePgTransactionManager } from "@api/shared/transaction/drizzle-pg";

import { DrizzleDocumentRepository } from "./infra/drizzle-pg/document-repository";
import { DrizzleTopicRepository } from "./infra/drizzle-pg/topic-repository";

import {
  type DocumentAnalysisQueue,
  type DocumentUseCase,
  DocumentUseCaseImpl,
  DocumentUploadUseCaseImpl,
  DocumentManagementUseCaseImpl,
} from "./usecase/document-usecase";
import { type TopicUseCase, TopicUseCaseImpl } from "./usecase/topic-usecase";
import { LocalDocumentStorage } from "./infra/storage/local-document-storage";
import { FileProcessorImpl } from "./infra/file-processor/file-processor";

/**
 * トピック・ドキュメント管理コンテキストのモジュール定義
 */

// 型エクスポート
export { TopicId } from "./domain/topic-model";
export { DocumentId } from "./domain/document-model";
export type {
  TopicUseCase,
  CreateTopicInput,
  UpdateTopicInput,
  TopicDetail,
  TopicSummary,
} from "./usecase/topic-usecase";
export type {
  DocumentUseCase,
  UploadDocumentInput,
  AnalysisResultUpdate,
  DocumentAnalysisQueue,
  DocumentDetail,
  DocumentSummary,
} from "./usecase/document-usecase";
export type { TopicListFilter } from "./domain/repository";

/**
 * トピック管理ユースケースの依存関係トークン
 */
const topicUseCaseToken = defineDependency<TopicUseCase>("Topic.UseCase");

/**
 * ドキュメント管理ユースケースの依存関係トークン
 */
const documentUseCaseToken = defineDependency<DocumentUseCase>("Document.UseCase");

/**
 * ドキュメント解析キューの依存関係トークン（オプション）
 */
export const documentAnalysisQueueToken =
  defineDependency<DocumentAnalysisQueue>("Document.AnalysisQueue");

/**
 * トピック管理ユースケースの実装定義
 */
export const topicUseCase = {
  /** ユースケースの依存関係トークン */
  token: topicUseCaseToken,

  /**
   * Drizzle PostgreSQL実装を用いるTopicUseCase
   */
  drizzlePg: defineProvider(topicUseCaseToken, {
    dependencies: {
      drizzlePgTransactionManager: drizzlePgTransactionManager.token,
    },
    factory: ({ drizzlePgTransactionManager }) => {
      return new TopicUseCaseImpl(
        drizzlePgTransactionManager,
        new DrizzleTopicRepository(drizzlePgTransactionManager.txAdapter),
      );
    },
  }),
};

/**
 * ドキュメント管理ユースケースの実装定義
 */
export const documentUseCase = {
  /** ユースケースの依存関係トークン */
  token: documentUseCaseToken,

  /**
   * Drizzle PostgreSQL実装を用いるDocumentUseCase
   */
  drizzlePg: defineProvider(documentUseCaseToken, {
    dependencies: {
      drizzlePgTransactionManager: drizzlePgTransactionManager.token,
      documentAnalysisQueue: documentAnalysisQueueToken,
    },
    factory: ({ drizzlePgTransactionManager, documentAnalysisQueue }) => {
      // FileProcessorとDocumentStorageの仮実装を作成
      const fileProcessor = new FileProcessorImpl();
      const documentStorage = new LocalDocumentStorage("./uploads");
      
      const uploadUseCase = new DocumentUploadUseCaseImpl(
        drizzlePgTransactionManager,
        new DrizzleDocumentRepository(drizzlePgTransactionManager.txAdapter),
        new DrizzleTopicRepository(drizzlePgTransactionManager.txAdapter),
        fileProcessor,
        documentStorage,
        documentAnalysisQueue,
      );
      
      const managementUseCase = new DocumentManagementUseCaseImpl(
        drizzlePgTransactionManager,
        new DrizzleDocumentRepository(drizzlePgTransactionManager.txAdapter),
      );
      
      return new DocumentUseCaseImpl(uploadUseCase, managementUseCase);
    },
  }),
};

/**
 * トピック・ドキュメント管理モジュールの登録
 */
export const registerTopicManagementModule = (
  container: DIContainer,
  args: {
    impl: { type: "drizzlePg" };
    documentAnalysisQueue?: DocumentAnalysisQueue;
  },
) => {
  switch (args.impl.type) {
    case "drizzlePg":
      // オプションの解析キューを登録
      if (args.documentAnalysisQueue) {
        container.registerValue(documentAnalysisQueueToken, args.documentAnalysisQueue);
      }

      container.registerProvider(topicUseCase.drizzlePg);
      container.registerProvider(documentUseCase.drizzlePg);
      return;
    default:
      throw new Error(`Unsupported TopicManagementModule implementation: ${args.impl}`);
  }
};
