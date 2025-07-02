import type { Tx } from "@repo/shared";

import {
  ChatSessionNotFoundError,
  ChatSessionPermissionDeniedError,
} from "../domain/chat/error.js";
import { ChatSessionId } from "../domain/chat/model.js";
import type { ChatSessionRepository } from "../domain/chat/repository.js";
import { DocumentValidationError } from "../domain/document/error.js";
import type { DocumentRepository } from "../domain/document/repository.js";
import { UserValidationError } from "../domain/user/error.js";
import type { UserId } from "../domain/user/model.js";
import type { UserRepository } from "../domain/user/repository.js";

import type { DocumentData, UserData } from "./ports/ai-module.js";

export const getValidChatRelatedData = async (args: {
  tx: Tx;
  sessionId: ChatSessionId;
  userId: UserId;
  chatSessionRepository: ChatSessionRepository;
  userRepository: UserRepository;
  documentRepository: DocumentRepository;
  checkPermissions?: boolean; // オプションで権限チェックを行うかどうか
}) => {
  const userProfile = await args.userRepository.getUserById(args.tx, args.userId);
  if (!userProfile) {
    throw new UserValidationError(`User not found: ${args.userId}`);
  }

  if (userProfile.name === undefined || userProfile.department === undefined) {
    throw new UserValidationError("User profile is incomplete");
  }

  const session = await args.chatSessionRepository.findById(
    args.tx,
    ChatSessionId.fromString(args.sessionId),
  );
  if (!session) {
    throw new ChatSessionNotFoundError(`Chat session not found: ${args.sessionId}`);
  }
  if (session.deleted) {
    throw new ChatSessionNotFoundError("Cannot access deleted chat session");
  }

  const document = await args.documentRepository.findById(args.tx, session.documentId);
  if (!document) {
    throw new DocumentValidationError(`Document not found: ${session.documentId}`);
  }
  if (document.analysisResult?.status !== "COMPLETED") {
    throw new DocumentValidationError(`Document analysis is not completed: ${session.documentId}`);
  }

  if (args.checkPermissions !== false) {
    if (session.userId !== args.userId) {
      throw new ChatSessionPermissionDeniedError(
        `Permission denied for chat session: ${args.sessionId}`,
      );
    }
  }
  return {
    session,
    userData: {
      userId: userProfile.id,
      userName: userProfile.name,
      userDepartment: userProfile.department,
    } satisfies UserData,
    documentData: {
      title: document.title,
      documentId: document.id,
      outputJsonPath: document.analysisResult.outputJsonPath,
      imageBasePath: document.analysisResult.imageBasePath,
    } satisfies DocumentData & { title: string },
  };
};
