import { type ChildProcess, spawn } from "node:child_process";
import { join } from "node:path";
import type {
  AIModulePort,
  ChatMessage,
  DocumentData,
  SelectablePageInfo,
  UserData,
} from "@repo/core";
import { createLogger } from "@repo/shared";
import createClient from "openapi-fetch";
import type { paths } from "./api_schema.gen.js";
import { InternalAPIServer } from "./internal-server.js";

const logger = createLogger("APIAIModulePort");

/**
 * 対話処理ポートの設定
 */
export interface APIAIModulePortConfig {
  azureOpenAIApiKey: string;
  azureOpenAIEndpoint: string;
  azureOpenAIAPIVersion: string;
  azureOpenAIModelGPT4O: string;
  azureOpenAIModelGPT4OMini: string;
  azureOpenAIModelGPT41: string;
  awsBedrockRegion: string;
  awsBedrockModelId: string;

  sessionS3Bucket: string;
  internalApiUrlBase: string;

  // for local development, you can set this to None
  s3EndpointUrl?: string;

  // テストモード設定
  testMode?: boolean;
  testPort?: string;
}

/**
 * Python APIを使用した対話処理ポート実装
 */
export class APIAIModulePort implements AIModulePort {
  private config: APIAIModulePortConfig;

  private readonly port: string;
  private readonly baseUrl: string;
  private client: ReturnType<typeof createClient<paths>>;

  private proc: ChildProcess | null = null;
  private internalServer: InternalAPIServer | null = null;

  constructor(config: APIAIModulePortConfig) {
    this.config = config;
    this.port = config.testPort || "18000";
    this.baseUrl = `http://localhost:${this.port}`;
    this.client = createClient<paths>({ baseUrl: this.baseUrl });

    this.ensureLocalserver();
    process.on("exit", () => {
      this.cleanup();
    });
  }

  private async ensureLocalserver() {
    if (this.proc && this.proc.exitCode === null && (await this.checkServerStatus())) {
      return;
    }
    if (this.proc && this.proc.exitCode === null) {
      this.proc.kill("SIGKILL");
      this.proc = null;
    }

    // Internal APIサーバーを起動（常時）
    if (!this.internalServer) {
      this.internalServer = new InternalAPIServer(3001);
      await this.internalServer.start();
    }

    const env = {
      ...process.env,
      AZURE_OPENAI_API_KEY: this.config.azureOpenAIApiKey,
      AZURE_OPENAI_ENDPOINT: this.config.azureOpenAIEndpoint,
      AZURE_OPENAI_API_VERSION: this.config.azureOpenAIAPIVersion,
      AZURE_OPENAI_MODEL_GPT4O: this.config.azureOpenAIModelGPT4O,
      AZURE_OPENAI_MODEL_GPT4O_MINI: this.config.azureOpenAIModelGPT4OMini,
      AZURE_OPENAI_MODEL_GPT41: this.config.azureOpenAIModelGPT41,
      AWS_BEDROCK_REGION: this.config.awsBedrockRegion,
      AWS_BEDROCK_MODEL_ID: this.config.awsBedrockModelId,
      SESSION_S3_BUCKET: this.config.sessionS3Bucket,
      INTERNAL_API_URL_BASE: this.config.internalApiUrlBase,
    } as NodeJS.ProcessEnv;

    if (this.config.s3EndpointUrl) {
      env.S3_ENDPOINT_URL = this.config.s3EndpointUrl;
    }

    // テストモード時はENVIRONMENT=testを設定
    if (this.config.testMode) {
      env.ENVIRONMENT = "test";
    }

    // プロセスが終了している場合は新たに起動
    this.proc = spawn(
      "uv",
      [
        "run",
        "uvicorn",
        "api_algo.app:app",
        "--reload",
        "--host",
        "localhost",
        "--port",
        this.port,
      ],
      {
        cwd: join(import.meta.dirname, "..", "python"),
        env: env,
        stdio: "inherit",
      },
    );

    // サーバーが起動するまで待機
    let attempt = 0;
    while (attempt < 20) {
      attempt++;
      await new Promise((resolve) => setTimeout(resolve, 300));
      try {
        await this.client.GET("/health");
        return;
      } catch {
        logger.info("API AI Module server is not ready yet, retrying...");
      }
    }
    throw new Error("API AI Module server failed to start after multiple attempts.");
  }

  private async checkServerStatus(): Promise<boolean> {
    try {
      const res = await this.client.GET("/health", { signal: AbortSignal.timeout(200) });
      if (!res.response.ok) {
        return false;
      }
      return true;
    } catch {
      return false;
    }
  }

  async sendMessage(
    userContext: UserData,
    sessionId: string,
    humanMessage: string,
    isReloaded: boolean,
  ): Promise<ChatMessage> {
    await this.ensureLocalserver();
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
    await this.ensureLocalserver();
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
    await this.ensureLocalserver();
    await this.callPrepareChatSession(userContext, sessionId, documentContext, true);
  }

  async checkChatPreparationStatus(
    userContext: UserData,
    sessionId: string,
    documentContext: DocumentData,
  ): Promise<boolean> {
    await this.ensureLocalserver();
    return this.callPrepareChatSession(userContext, sessionId, documentContext, false);
  }

  private async callPrepareChatSession(
    userContext: UserData,
    sessionId: string,
    documentContext: DocumentData,
    initSession: boolean,
  ): Promise<boolean> {
    await this.ensureLocalserver();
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
    await this.ensureLocalserver();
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
    await this.ensureLocalserver();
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
    await this.ensureLocalserver();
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
   * テスト用：PythonプロセスとInternal APIサーバーをクリーンアップ
   */
  cleanup(): Promise<void> {
    return new Promise((resolve) => {
      (async () => {
        if (this.internalServer) {
          await this.internalServer.stop();
          this.internalServer = null;
        }

        if (this.proc && this.proc.exitCode === null) {
          this.proc.once("exit", () => {
            this.proc = null;
            resolve();
          });
          this.proc.kill("SIGTERM");

          setTimeout(() => {
            if (this.proc && this.proc.exitCode === null) {
              this.proc.kill("SIGKILL");
              this.proc = null;
            }
            resolve();
          }, 5000);
        } else {
          resolve();
        }
      })();
    });
  }
}
