import { type DIContainer, defineDependency, defineProvider } from "@api/shared";
import { drizzlePgTransactionManager } from "@api/shared/transaction/drizzle-pg";

import { DrizzleDocumentRepository } from "./infra/drizzle-pg/document-repository";
import { DrizzleTopicRepository } from "./infra/drizzle-pg/topic-repository";

import {
  type DocumentUploadUseCase,
  type DocumentAnalysisQueue,
  DocumentUploadUseCaseImpl,
  type DocumentStorage,
} from "./usecase/document-upload-usecase";
import {
  type DocumentManagementUseCase,
  DocumentManagementUseCaseImpl,
} from "./usecase/document-management-usecase";
import { type TopicUseCase, TopicUseCaseImpl } from "./usecase/topic-usecase";
import { FileProcessorImpl } from "./infra/file-processor/file-processor";
import { LocalDocumentStorage } from "./infra/storage/local-document-storage";
import { S3DocumentStorage } from "./infra/storage/s3-document-storage";
import { AwsBatchAnalysisQueue } from "./infra/analysis-queue/aws-batch-analysis-queue";

// エラークラスをエクスポート
export {
  TopicValidationError,
  TopicNotFoundError,
  TopicPermissionDeniedError,
  TopicAlreadyExistsError,
  DocumentValidationError,
  DocumentNotFoundError,
} from "./errors";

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
export type { TopicListFilter } from "./domain/repository";

/**
 * トピック管理ユースケースの依存関係トークン
 */
const topicUseCaseToken = defineDependency<TopicUseCase>("Topic.UseCase");

/**
 * ドキュメント管理ユースケースの依存関係トークン
 */
const documentUploadUseCaseToken =
  defineDependency<DocumentUploadUseCase>("Document.UploadUseCase");

const documentManagementUseCaseToken = defineDependency<DocumentManagementUseCase>(
  "Document.ManagementUseCase",
);

/**
 * ドキュメント解析キューの依存関係トークン
 */
export const documentAnalysisQueue =
  defineDependency<DocumentAnalysisQueue>("Document.AnalysisQueue");

export const documentStorage = defineDependency<DocumentStorage>("Document.Storage");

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
export const documentManagementUseCase = {
  /** ユースケースの依存関係トークン */
  token: documentManagementUseCaseToken,

  /**
   * Drizzle PostgreSQL実装を用いるDocumentManagementUseCase
   */
  drizzlePg: defineProvider(documentManagementUseCaseToken, {
    dependencies: {
      drizzlePgTransactionManager: drizzlePgTransactionManager.token,
    },
    factory: ({ drizzlePgTransactionManager }) => {
      return new DocumentManagementUseCaseImpl(
        drizzlePgTransactionManager,
        new DrizzleDocumentRepository(drizzlePgTransactionManager.txAdapter),
      );
    },
  }),
};

/**
 * ドキュメントアップロードユースケースの実装定義
 */
export const documentUploadUseCase = {
  /** ユースケースの依存関係トークン */
  token: documentUploadUseCaseToken,

  /**
   * Drizzle PostgreSQL実装を用いるDocumentUseCase
   */
  drizzlePg: defineProvider(documentUploadUseCaseToken, {
    dependencies: {
      drizzlePgTransactionManager: drizzlePgTransactionManager.token,
      documentAnalysisQueue,
      documentStorage,
    },
    factory: ({ drizzlePgTransactionManager, documentAnalysisQueue, documentStorage }) => {
      const fileProcessor = new FileProcessorImpl();

      return new DocumentUploadUseCaseImpl(
        drizzlePgTransactionManager,
        new DrizzleDocumentRepository(drizzlePgTransactionManager.txAdapter),
        new DrizzleTopicRepository(drizzlePgTransactionManager.txAdapter),
        fileProcessor,
        documentStorage,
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
    db: { type: "drizzlePg" };
    storage:
      | { type: "local"; basePath: string }
      | { type: "s3"; bucketName: string; prefix: string; endpointUrl?: string };
    analysisQueue:
      | { type: "mock" }
      | { type: "aws-batch"; jobDefinitionName: string; jobQueueName: string };
  },
) => {
  switch (args.storage.type) {
    case "local":
      container.registerValue(documentStorage, new LocalDocumentStorage(args.storage.basePath));
      break;
    case "s3":
      container.registerValue(
        documentStorage,
        new S3DocumentStorage({
          bucketName: args.storage.bucketName,
          prefix: args.storage.prefix,
          endpointUrl: args.storage.endpointUrl,
        }),
      );
      break;
    default:
      throw new Error(`Unsupported DocumentStorage implementation: ${args.storage}`);
  }

  switch (args.analysisQueue.type) {
    case "mock":
      container.registerValue(documentAnalysisQueue, {
        enqueue: async () => {},
      });
      break;
    case "aws-batch":
      container.registerValue(
        documentAnalysisQueue,
        new AwsBatchAnalysisQueue({
          jobDefinitionName: args.analysisQueue.jobDefinitionName,
          jobQueueName: args.analysisQueue.jobQueueName,
        }),
      );
      break;
    default:
      throw new Error(`Unsupported DocumentAnalysisQueue implementation: ${args.analysisQueue}`);
  }

  switch (args.db.type) {
    case "drizzlePg":
      container.registerProvider(topicUseCase.drizzlePg);
      container.registerProvider(documentUploadUseCase.drizzlePg);
      container.registerProvider(documentManagementUseCase.drizzlePg);
      break;
    default:
      throw new Error(`Unsupported TopicManagementModule implementation: ${args.db.type}`);
  }
};
