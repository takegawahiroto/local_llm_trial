import { App } from "@repo/api/types";

export type ChatMessage = {
  content: string;
  chat_finished: boolean;
  display_content: string;
}

export type DocumentDetail = {
  title: string
}

export type DocumentSummary = {}

export type DocumentContentDetail = {}
