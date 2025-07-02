import { InferResponseType } from "hono";
import { apiClient } from "./api-client";

export type ChatMessage = {
  role: "user" | "assistant";
  content: string;
  chat_finished: boolean;
  display_content: string;
}

export type DocumentDetail = {
  title: string
  content_markdown: string;
}

export type DocumentSummary = {
  id: string;
  title: string;
  summary: string;
  status: "ready" | "error" | "processing";
  sessionStatus: "READY" | "NONE" | "PROCESSING";
  isCommon?: boolean;
}

export type DocumentContentDetail = InferResponseType<typeof apiClient.api["select-page"][":document_id"]["$get"]>;
