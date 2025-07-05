import { createLogger } from "@repo/shared";
import createClient from "openapi-fetch";
import type { paths } from "./python-api-types.gen.js";

const logger = createLogger("HttpPythonApiClient");

export interface HttpPythonApiClientConfig {
  baseUrl: string;
  timeout?: number;
}

/**
 * HTTP client for Python API using generated types
 */
export class HttpPythonApiClient {
  private client: ReturnType<typeof createClient<paths>>;

  constructor(config: HttpPythonApiClientConfig) {
    this.client = createClient<paths>({
      baseUrl: config.baseUrl,
    });
  }

  /**
   * Health check
   */
  async healthCheck() {
    const { data, error } = await this.client.GET("/health");

    if (error) {
      logger.error("Python API health check failed", { error });
      throw new Error(`Health check failed: ${JSON.stringify(error)}`);
    }

    return data;
  }

  /**
   * Chat completion
   */
  async chatCompletion(
    sessionId: string,
    request: {
      user_id: string;
      user_name: string;
      user_department: string;
      user_message: string;
      is_reloaded: boolean;
    },
  ) {
    const { data, error } = await this.client.POST("/chat/{session_id}/completion", {
      params: {
        path: { session_id: sessionId },
      },
      body: request,
    });

    if (error) {
      logger.error("Chat completion failed", { context: { sessionId }, error });
      throw new Error(`Chat completion failed: ${JSON.stringify(error)}`);
    }

    return data;
  }

  /**
   * Chat preparation
   */
  async chatPrepare(
    sessionId: string,
    request: {
      user_id: string;
      user_name: string;
      user_department: string;
      init_session: boolean;
      document_output_path: string;
    },
  ) {
    const { data, error } = await this.client.POST("/chat/{session_id}/prepare", {
      params: {
        path: { session_id: sessionId },
      },
      body: request,
    });

    if (error) {
      logger.error("Chat preparation failed", { context: { sessionId }, error });
      throw new Error(`Chat preparation failed: ${JSON.stringify(error)}`);
    }

    return data;
  }

  /**
   * Get document for chat
   */
  async getDocumentForChat(
    sessionId: string,
    request: {
      user_id: string;
      user_name: string;
      user_department: string;
      document_output_path: string;
      image_base_path?: string;
      image_api_base_url?: string;
    },
  ) {
    const { data, error } = await this.client.POST("/chat/{session_id}/get_document", {
      params: {
        path: { session_id: sessionId },
      },
      body: request,
    });

    if (error) {
      logger.error("Get document for chat failed", { context: { sessionId }, error });
      throw new Error(`Get document for chat failed: ${JSON.stringify(error)}`);
    }

    return data;
  }

  /**
   * Export chat summary
   */
  async exportSummary(
    sessionId: string,
    request: {
      user_id: string;
      user_name: string;
      user_department: string;
    },
  ) {
    const { data, error } = await this.client.POST("/chat/{session_id}/summary", {
      params: {
        path: { session_id: sessionId },
      },
      body: request,
    });

    if (error) {
      logger.error("Export summary failed", { context: { sessionId }, error });
      throw new Error(`Export summary failed: ${JSON.stringify(error)}`);
    }

    return data;
  }

  /**
   * Select page for chat
   */
  async selectPageForChat(
    sessionId: string,
    request: {
      user_id: string;
      user_name: string;
      user_department: string;
      chat_session_id: string;
      document_output_path: string;
      start_page: number;
    },
  ) {
    const { data, error } = await this.client.POST("/select_page/{session_id}", {
      params: {
        path: { session_id: sessionId },
      },
      body: request,
    });

    if (error) {
      logger.error("Select page for chat failed", { context: { sessionId }, error });
      throw new Error(`Select page for chat failed: ${JSON.stringify(error)}`);
    }

    return data;
  }

  /**
   * Get selectable pages
   */
  async getSelectablePages(
    sessionId: string,
    request: {
      document_output_path: string;
      image_base_path: string;
      image_api_base_url: string;
    },
  ) {
    const { data, error } = await this.client.POST("/select_page/{session_id}/get_pages", {
      params: {
        path: { session_id: sessionId },
      },
      body: request,
    });

    if (error) {
      logger.error("Get selectable pages failed", { context: { sessionId }, error });
      throw new Error(`Get selectable pages failed: ${JSON.stringify(error)}`);
    }

    return data;
  }

  /**
   * Check if chat is ready
   */
  async isChatReady(
    sessionId: string,
    request: {
      user_id: string;
      user_name: string;
      user_department: string;
    },
  ) {
    const { data, error } = await this.client.POST("/select_page/{session_id}/is-chat-ready", {
      params: {
        path: { session_id: sessionId },
      },
      body: request,
    });

    if (error) {
      logger.error("Check chat ready failed", { context: { sessionId }, error });
      throw new Error(`Check chat ready failed: ${JSON.stringify(error)}`);
    }

    return data;
  }
}
