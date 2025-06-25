import type { paths } from "./api-schema.js";

export type ChatMessage =
  paths["/api/chat"]["post"]["responses"]["200"]["content"]["application/json"]["messages"][0];

export type DocumentDetail =
  paths["/api/documents/{document_id}"]["get"]["responses"]["200"]["content"]["application/json"];

export type DocumentSummary =
  paths["/api/documents"]["get"]["responses"]["200"]["content"]["application/json"][0];

export type DocumentContentDetail =
  paths["/api/documents/{document_id}/contents"]["get"]["responses"]["200"]["content"]["application/json"];
