import { type TransactionManager, throwIfCustomError } from "@repo/shared";
import { z } from "zod";
import { PageNumber } from "../domain/chat/model.js";
import type { ChatSessionRepository } from "../domain/chat/repository.js";
import { DocumentId } from "../domain/document/model.js";
import type { DocumentRepository } from "../domain/document/repository.js";
import { findOrCreateChatSession } from "../domain/services.js";
import { UserId } from "../domain/user/model.js";
import type { UserRepository } from "../domain/user/repository.js";
import type { AIModulePort, SelectablePageInfo } from "./ports/ai-module.js";
import { getValidChatRelatedData } from "./utils-ai-module.js";

/**
 * ページ選択用入力データのzodスキーマ
 */
export const SelectPageInputSchema = z.object({
  documentId: z.string().min(1, "Document ID is required"),
  userId: z.string().min(1, "User ID is required"),
  pageNumber: z.number().int().min(1, "Page number must be a positive integer"),
});

/**
 * ページ選択用入力データ
 */
export type SelectPageInput = z.infer<typeof SelectPageInputSchema>;

export const selectPage = async ({
  input,
  transactionManager,
  aiModulePort,
  chatSessionRepository,
  userRepository,
  documentRepository,
}: {
  input: SelectPageInput;
  transactionManager: TransactionManager;
  aiModulePort: AIModulePort;
  chatSessionRepository: ChatSessionRepository;
  userRepository: UserRepository;
  documentRepository: DocumentRepository;
}): Promise<void> => {
  try {
    const pageNumber = PageNumber.fromNumber(input.pageNumber);
    const documentId = DocumentId.fromString(input.documentId);
    const userId = UserId.fromString(input.userId);

    const sessionId = await transactionManager.executeInTx(async (tx) => {
      return findOrCreateChatSession({
        tx,
        input: {
          userId,
          documentId,
        },
        chatSessionRepository,
        userRepository,
        documentRepository,
      });
    });

    const { session, userData, documentData } = await transactionManager.executeInTx(async (tx) => {
      return getValidChatRelatedData({
        tx,
        sessionId,
        userId,
        chatSessionRepository,
        userRepository,
        documentRepository,
      });
    });

    await aiModulePort.selectPage(
      session.id,
      userData,
      documentData,
      PageNumber.toNumber(pageNumber),
    );
  } catch (error) {
    throwIfCustomError(error);
    throw new Error("Failed to select page", { cause: error });
  }
};

/**
 * 選択可能ページ情報のzodスキーマ
 **/
export const GetSelectablePagesInputSchema = z.object({
  documentId: z.string().min(1, "Document ID is required"),
  userId: z.string().min(1, "User ID is required"),
});

/**
 * 選択可能ページ情報の入力データ
 **/
export type GetSelectablePagesInput = z.input<typeof GetSelectablePagesInputSchema>;

/**
 * 選択可能ページ情報を取得するための入力データ
 */
export const getSelectablePages = async ({
  input,
  transactionManager,
  aiModulePort,
  userRepository,
  chatSessionRepository,
  documentRepository,
}: {
  input: GetSelectablePagesInput;
  transactionManager: TransactionManager;
  aiModulePort: AIModulePort;
  userRepository: UserRepository;
  chatSessionRepository: ChatSessionRepository;
  documentRepository: DocumentRepository;
}): Promise<{ title: string; pages: SelectablePageInfo[] }> => {
  try {
    const documentId = DocumentId.fromString(input.documentId);
    const userId = UserId.fromString(input.userId);
    const sessionId = await transactionManager.executeInTx(async (tx) => {
      return findOrCreateChatSession({
        tx,
        input: {
          userId,
          documentId,
        },
        chatSessionRepository,
        userRepository,
        documentRepository,
      });
    });

    const { session, documentData } = await transactionManager.executeInTx(async (tx) => {
      return getValidChatRelatedData({
        tx,
        sessionId,
        userId,
        chatSessionRepository,
        userRepository,
        documentRepository,
      });
    });
    const pages = await aiModulePort.getSelectablePages(session.id, documentData);
    return {
      title: documentData.title,
      pages: pages,
    };
  } catch (error) {
    throwIfCustomError(error);
    throw new Error("Failed to get selectable pages", { cause: error });
  }
};
