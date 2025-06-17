import { type DIContainer, defineDependency, defineProvider } from "@core/shared";
import { drizzlePgTransactionManager } from "@core/shared/transaction/drizzle-pg";

import { DrizzleDocumentRepository } from "./infra/drizzle-pg/document-repository";

import {
  type DocumentUploadUseCase,
  type DocumentAnalysisQueue,
  DocumentUploadUseCaseImpl,
  type DocumentStorage,
} from "./usecase/upload-usecase";
import {
  type DocumentManagementUseCase,
  DocumentManagementUseCaseImpl,
} from "./usecase/management-usecase";
import { PdfFileProcessorImpl } from "./infra/file-processor/file-processor";

// 内部トークン
const documentUploadUseCaseToken =
  defineDependency<DocumentUploadUseCase>("Document.UploadUseCase");
const documentManagementUseCaseToken = defineDependency<DocumentManagementUseCase>(
  "Document.ManagementUseCase",
);

const documentAnalysisQueue = defineDependency<DocumentAnalysisQueue>("Document.AnalysisQueue");
const documentStorage = defineDependency<DocumentStorage>("Document.Storage");

/**
 * ドキュメント管理ユースケースの実装定義
 */
export const documentManagementUseCaseProvider = {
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
export const documentUploadUseCaseProvider = {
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
      const fileProcessor = new PdfFileProcessorImpl();

      return new DocumentUploadUseCaseImpl(
        drizzlePgTransactionManager,
        new DrizzleDocumentRepository(drizzlePgTransactionManager.txAdapter),
        fileProcessor,
        documentStorage,
        documentAnalysisQueue,
      );
    },
  }),
};

/**
 * ドキュメントアップロードユースケースの登録
 */
export const registerDocumentUploadUseCase = (
  container: DIContainer,
  args: {
    db: { type: "drizzlePg" };
    storage: DocumentStorage;
    analysisQueue: DocumentAnalysisQueue;
  },
) => {
  container.registerValue(documentStorage, args.storage);
  container.registerValue(documentAnalysisQueue, args.analysisQueue);
  switch (args.db.type) {
    case "drizzlePg":
      container.registerProvider(documentUploadUseCaseProvider.drizzlePg);
      break;
    default:
      throw new Error(`Unsupported DocumentUploadUseCase implementation: ${args.db.type}`);
  }
};

/**
 * ドキュメント管理ユースケースの登録
 */
export const registerDocumentManagementUseCase = (
  container: DIContainer,
  args: {
    db: { type: "drizzlePg" };
  },
) => {
  switch (args.db.type) {
    case "drizzlePg":
      container.registerProvider(documentManagementUseCaseProvider.drizzlePg);
      return;
    default:
      throw new Error(`Unsupported DocumentManagementUseCase implementation: ${args.db.type}`);
  }
};

/**
 * ドキュメントコンテキストの登録
 */
export const registerDocumentContext = (
  container: DIContainer,
  args: {
    db: { type: "drizzlePg" };
    storage: DocumentStorage;
    analysisQueue: DocumentAnalysisQueue;
  },
) => {
  registerDocumentUploadUseCase(container, args);
  registerDocumentManagementUseCase(container, args);
};
