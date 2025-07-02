import type { Tx } from "@repo/shared";
import { ChatSessionPermissionDeniedError } from "./chat/error.js";
import { ChatSessionModel } from "./chat/model.js";
import type { ChatSessionRepository } from "./chat/repository.js";
import { DocumentNotFoundError } from "./document/error.js";
import type { DocumentId } from "./document/model.js";
import type { DocumentRepository } from "./document/repository.js";
import { UserNotFoundError } from "./user/error.js";
import type { UserId } from "./user/model.js";
import type { UserRepository } from "./user/repository.js";

export const getActiveChatSession = async (
  tx: Tx,
  userId: UserId,
  documentId: DocumentId,
  chatSessionRepository: ChatSessionRepository,
): Promise<ChatSessionModel | undefined> => {
  const existingSessions = await chatSessionRepository.findByUserIdAndDocumentId(
    tx,
    userId,
    documentId,
  );

  const activeSessions = existingSessions.filter((session) => !session.deleted);

  // 既存のセッションがある場合は最新のものを返す（作成日時でソート）
  if (activeSessions.length > 0) {
    const latestSession = activeSessions.reduce((latest, current) => {
      return current.createdAt > latest.createdAt ? current : latest;
    });
    return latestSession;
  }
  return undefined;
};

export const findOrCreateChatSession = async ({
  tx,
  input,
  chatSessionRepository,
  userRepository,
  documentRepository,
}: {
  tx: Tx;
  input: { userId: UserId; documentId: DocumentId };
  chatSessionRepository: ChatSessionRepository;
  userRepository: UserRepository;
  documentRepository: DocumentRepository;
}) => {
  const userId = input.userId;
  const documentId = input.documentId;
  const user = await userRepository.getUserById(tx, userId);

  if (!user) {
    throw new UserNotFoundError(`User not found: ${input.userId}`);
  }

  // ドキュメントの存在確認
  const document = await documentRepository.findById(tx, documentId);
  if (!document) {
    throw new DocumentNotFoundError(`Document not found: ${input.documentId}`);
  }

  if (document.ownerId !== userId) {
    throw new ChatSessionPermissionDeniedError(
      `Document ${input.documentId} does not belong to user ${input.userId}`,
    );
  }

  const activeSession = await getActiveChatSession(tx, userId, documentId, chatSessionRepository);
  if (activeSession) {
    return activeSession.id;
  }

  // 既存のセッションがない場合は新規作成
  const chatSession = ChatSessionModel.create({
    userId,
    documentId,
  });

  await chatSessionRepository.save(tx, chatSession);
  return chatSession.id;
};
