import { App } from "@repo/api/types";

export type ChatMessage = {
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
  is_common?: boolean;
}

export type DocumentContentDetail = {}
