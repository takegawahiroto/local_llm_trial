export { ChatMessageId } from "./domain/chat-message-model";
export { ChatSessionId } from "./domain//chat-session-model";

export {
  AIModuleCommunicationError,
  ChatSessionNotFoundError,
  ChatSessionPermissionDeniedError,
  ChatValidationError,
  MessageCorrectionError,
  PageOutOfRangeError,
} from "./errors";

export type {
  ContextManagementPort,
  ConversationPort,
  MessageCorrectionPort,
  PageContentInfo,
  SelectablePageInfo,
} from "./usecase/ports";

export type {
  ChatContextUseCase,
  GetSelectablePagesInput,
  SelectPageInput,
} from "./usecase/context";

export type {
  ChatMessageUseCase,
  GetPageContentInput,
  CorrectMessageInput,
  SendMessageInput,
} from "./usecase/message";

export type {
  ChatSessionUseCase,
  CreateChatSessionInput,
} from "./usecase/session";

export {
  chatMessageUseCaseProvider,
  chatSessionUseCaseProvider,
  chatContextUseCaseProvider,
  registerChatContext,
  registerChatContextUseCase,
  registerChatSessionUseCase,
  registerChatMessageUseCase,
} from "./deps";
