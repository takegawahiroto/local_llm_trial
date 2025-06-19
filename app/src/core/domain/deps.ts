import { defineDependency } from "@shared";

import type { ChatMessageRepository, ChatSessionRepository } from "./chat/repository";
import type { DocumentRepository } from "./document/repository";
import type { UserRepository } from "./user/repository";

export const repositories = {
  ChatSessionRepository: defineDependency<ChatSessionRepository>("ChatSessionRepository"),
  ChatMessageRepository: defineDependency<ChatMessageRepository>("ChatMessageRepository"),
  DocumentRepository: defineDependency<DocumentRepository>("DocumentRepository"),
  UserRepository: defineDependency<UserRepository>("UserRepository"),
};
