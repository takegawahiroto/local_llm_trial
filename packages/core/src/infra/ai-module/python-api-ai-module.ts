import type {
  AIModulePort,
  ChatMessage,
  DocumentData,
  SelectablePageInfo,
  UserData,
} from "@repo/core";
import { createLogger } from "@repo/shared";
import createClient from "openapi-fetch";
import { InternalAPIServer } from "./internal-server.js";
import type { paths } from "./python-api-types.gen.js";

const _logger = createLogger("APIAIModulePort");

/**
 * 対話処理ポートの設定
 */
export interface APIAIModulePortConfig {
  pythonApiUrl: string;
  internalApiUrlBase: string;
}

/**
 * Python APIを使用した対話処理ポート実装
 */
export class APIAIModulePort implements AIModulePort {
  private config: APIAIModulePortConfig;
  private client: ReturnType<typeof createClient<paths>>;
  private internalServer: InternalAPIServer | null = null;

  constructor(config: APIAIModulePortConfig) {
    this.config = config;
    this.client = createClient<paths>({ baseUrl: config.pythonApiUrl });

    this.ensureInternalServer();
    process.on("exit", () => {
      this.cleanup();
    });
  }

  private async ensureInternalServer() {
    // Internal APIサーバーを起動（常時）
    if (!this.internalServer) {
      this.internalServer = new InternalAPIServer(3001);
      await this.internalServer.start();
    }
  }

  async sendMessage(
    userContext: UserData,
    sessionId: string,
    humanMessage: string,
    isReloaded: boolean,
  ): Promise<ChatMessage> {
    const { data, error } = await this.client.POST("/chat/{session_id}/completion", {
      params: {
        path: { session_id: sessionId },
      },
      body: {
        user_id: userContext.userId,
        user_name: userContext.userName,
        user_department: userContext.userDepartment,
        user_message: humanMessage,
        is_reloaded: isReloaded,
      },
    });

    if (error) {
      throw new Error(`Failed to send message: ${JSON.stringify(error)}`);
    }

    // 最後のassistantメッセージのcontentを返す
    const assistantMessage = data.messages.find((m) => m.role === "assistant");
    return {
      content: assistantMessage?.content || "",
      displayContent: assistantMessage?.display_text || "",
      chatFinished: assistantMessage?.chat_finished || false,
    };
  }

  async getPageContent(
    userContext: UserData,
    sessionId: string,
    documentContext: DocumentData,
  ): Promise<string> {
    const { data, error } = await this.client.POST("/chat/{session_id}/get_document", {
      params: {
        path: { session_id: sessionId },
      },
      body: {
        user_id: userContext.userId,
        user_name: userContext.userName,
        user_department: userContext.userDepartment,
        document_output_path: documentContext.outputJsonPath,
        image_base_path: documentContext.imageBasePath,
        image_api_base_url: `/api/documents/${documentContext.documentId}/images/`, // TODO: 外部から受け取るように修正
      },
    });

    if (error) {
      throw new Error(`Failed to get page content: ${JSON.stringify(error)}`);
    }

    return data.document_markdown;
  }

  async prepareChatSession(
    userContext: UserData,
    sessionId: string,
    documentContext: DocumentData,
  ): Promise<void> {
    await this.callPrepareChatSession(userContext, sessionId, documentContext, true);
  }

  async checkChatPreparationStatus(
    userContext: UserData,
    sessionId: string,
    documentContext: DocumentData,
  ): Promise<boolean> {
    return this.callPrepareChatSession(userContext, sessionId, documentContext, false);
  }

  private async callPrepareChatSession(
    userContext: UserData,
    sessionId: string,
    documentContext: DocumentData,
    initSession: boolean,
  ): Promise<boolean> {
    const { data, error } = await this.client.POST("/chat/{session_id}/prepare", {
      params: {
        path: { session_id: sessionId },
      },
      body: {
        user_id: userContext.userId,
        user_name: userContext.userName,
        user_department: userContext.userDepartment,
        init_session: initSession,
        document_output_path: documentContext.outputJsonPath,
      },
    });

    if (error) {
      throw new Error(`Failed to check chat preparation status: ${JSON.stringify(error)}`);
    }
    return data.is_chat_ready;
  }

  async getChatSummary(
    userContext: UserData,
    sessionId: string,
    documentContext: DocumentData,
  ): Promise<string> {
    const { data, error } = await this.client.POST("/chat/{session_id}/summary", {
      params: {
        path: { session_id: sessionId },
      },
      body: {
        user_id: userContext.userId,
        user_name: userContext.userName,
        user_department: userContext.userDepartment,
        document_output_path: documentContext.outputJsonPath,
      },
    });

    if (error) {
      throw new Error(`Failed to get chat summary: ${JSON.stringify(error)}`);
    }

    return data.summary;
  }

  async selectPage(
    sessionId: string,
    userContext: UserData,
    documentContext: DocumentData,
    pageNumber: number,
  ): Promise<void> {
    // APIは単一ページ選択のため、最初のページを使用
    const startPage = pageNumber;

    const { error } = await this.client.POST("/select_page/{session_id}", {
      params: {
        path: { session_id: sessionId },
      },
      body: {
        user_id: userContext.userId,
        user_name: userContext.userName,
        user_department: userContext.userDepartment,
        chat_session_id: sessionId,
        document_output_path: documentContext.outputJsonPath,
        start_page: startPage,
      },
    });

    if (error) {
      throw new Error(`Failed to select pages: ${JSON.stringify(error)}`);
    }
  }

  async getSelectablePages(
    sessionId: string,
    documentContext: DocumentData,
  ): Promise<SelectablePageInfo[]> {
    const { data, error } = await this.client.POST("/select_page/{session_id}/get_pages", {
      params: {
        path: { session_id: sessionId },
      },
      body: {
        document_output_path: documentContext.outputJsonPath,
        image_base_path: documentContext.imageBasePath,
        image_api_base_url: `/api/documents/${documentContext.documentId}/images/`, // TODO: 外部から受け取るように修正
      },
    });

    if (error) {
      throw new Error(`Failed to get selectable pages: ${JSON.stringify(error)}`);
    }

    return data.pages.map((page) => ({
      pageNumber: page.page_number,
      pagePreview: page.image_path,
      contentMarkdown: page.content_markdown || "",
    }));
  }

  /**
   * Internal APIサーバーをクリーンアップ
   */
  async cleanup(): Promise<void> {
    if (this.internalServer) {
      await this.internalServer.stop();
      this.internalServer = null;
    }
  }
}
