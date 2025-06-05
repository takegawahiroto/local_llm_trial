import { type DIContainer, defineDependency, defineProvider } from "../shared";
import { drizzlePgTransactionManager } from "../shared/transaction/drizzle-pg";

import { DrizzleDocumentRepository } from "./infra/drizzle-pg/document-repository";
import { DrizzleTopicRepository } from "./infra/drizzle-pg/topic-repository";

import {
  type DocumentAnalysisQueue,
  type DocumentUseCase,
  DocumentUseCaseImpl,
} from "./usecase/document-usecase";
import { type TopicUseCase, TopicUseCaseImpl } from "./usecase/topic-usecase";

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
} from "./usecase/topic-usecase";
export type {
  DocumentUseCase,
  UploadDocumentInput,
  AnalysisResultUpdate,
  DocumentAnalysisQueue,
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
    },
    factory: ({ drizzlePgTransactionManager }, container) => {
      // オプション依存関係を手動で解決
      let documentAnalysisQueue: DocumentAnalysisQueue | undefined;
      try {
        documentAnalysisQueue = container.resolve(documentAnalysisQueueToken);
      } catch {
        // 解決できない場合はundefinedのまま
        documentAnalysisQueue = undefined;
      }

      return new DocumentUseCaseImpl(
        drizzlePgTransactionManager,
        new DrizzleDocumentRepository(drizzlePgTransactionManager.txAdapter),
        new DrizzleTopicRepository(drizzlePgTransactionManager.txAdapter),
        documentAnalysisQueue,
      );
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
