import { expect, vi } from "vitest";
import { ChatSessionId, ChatSessionModel } from "../domain/chat/index.js";
import { DocumentId, DocumentModel } from "../domain/document/index.js";
import { UserId, UserModel } from "../domain/user/index.js";
import type { DocumentData, UserData } from "./ports/ai-module.js";

// 共通のテストデータ
export const testSession = ChatSessionModel.fromObject({
  id: ChatSessionId.fromString("session-123"),
  userId: UserId.fromString("user-123"),
  documentId: DocumentId.fromString("doc-123"),
  status: "READY" as const,
  deleted: false,
  createdAt: new Date(),
  lastUpdatedAt: new Date(),
  lastStatusUpdated: new Date(),
});

export const testUser = UserModel.fromObject({
  id: UserId.fromString("user-123"),
  name: "Test User",
  department: "Engineering",
  roles: ["admin"],
});

export const testDocument = DocumentModel.fromObject({
  id: DocumentId.fromString("doc-123"),
  ownerId: "user-123",
  title: "Test Document",
  filename: "test.pdf",
  filePath: "documents/test.pdf",
  fileSize: 1024,
  mimeType: "application/pdf" as const,
  analysisResult: {
    status: "COMPLETED",
    imageBasePath: "/images",
    outputJsonPath: "/output.json",
    summary: "Test summary",
  },
});

// utils-ai-moduleが期待する形式のデータ
export const testUserDataForAI = {
  userId: "user-123",
  userName: "Test User",
  userDepartment: "Engineering",
} satisfies UserData;

export const testDocumentDataForAI = {
  title: "Test Document",
  documentId: "doc-123",
  outputJsonPath: "/output.json",
  imageBasePath: "/images",
} as DocumentData;

// 共通のリポジトリモック
export const createMockTransactionManager = () => ({
  executeInTx: vi.fn(),
});

export const createMockChatSessionRepository = () => ({
  findByUserIdAndDocumentId: vi.fn(),
  findById: vi.fn(),
  delete: vi.fn(),
  updateStatus: vi.fn(),
  findSummariesByUserId: vi.fn(),
  save: vi.fn(),
});

export const createMockChatMessageRepository = () => ({
  deleteBySessionId: vi.fn(),
  save: vi.fn(),
  findBySessionId: vi.fn(),
});

export const createMockUserRepository = () => ({
  getUserById: vi.fn(),
  deleteUser: vi.fn(),
  listUsers: vi.fn(),
  saveUser: vi.fn(),
});

export const createMockDocumentRepository = () => ({
  findById: vi.fn(),
  delete: vi.fn(),
  findByOwnerId: vi.fn(),
  save: vi.fn(),
});

export const createMockTextCorrectionPort = () => ({
  correctMessage: vi.fn(),
});

export const createMockAIModulePort = () => ({
  getPageContent: vi.fn(),
  sendMessage: vi.fn(),
  getChatSummary: vi.fn(),
  prepareChatSession: vi.fn(),
  checkChatPreparationStatus: vi.fn(),
  correctMessage: vi.fn(),
  getSelectablePages: vi.fn(),
  selectPage: vi.fn(),
});

export const createMockDocumentStorage = () => ({
  getImageStream: vi.fn(),
  uploadDocument: vi.fn(),
  deleteDocument: vi.fn(),
});

export const createMockMetadataExtractor = () => ({
  extractFileInfo: vi.fn(),
});

export const createMockAnalysisQueue = () => ({
  enqueue: vi.fn(),
});

// テスト用ヘルパー関数
export const expectZodValidationError = (error: unknown, expectedMessage: string) => {
  if (
    error instanceof Error &&
    error.cause &&
    typeof error.cause === "object" &&
    "issues" in error.cause
  ) {
    const zodError = error.cause as { issues: Array<{ message: string }> };
    expect(zodError.issues[0].message).toBe(expectedMessage);
  } else {
    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).toMatch(new RegExp(expectedMessage));
  }
};

export const expectRepositoryError = (error: unknown, expectedMessage: string) => {
  expect(error).toBeInstanceOf(Error);
  const errorObj = error as Error;
  if (errorObj.cause && errorObj.cause instanceof Error) {
    expect(errorObj.cause.message).toBe(expectedMessage);
  } else {
    expect(errorObj.message).toMatch(new RegExp(expectedMessage));
  }
};
