import { boolean, pgTable, text, timestamp } from "drizzle-orm/pg-core";
import { documents } from "@core/document/infra/drizzle-pg/schema";

/**
 * Chat sessions table schema
 */
export const chatSessions = pgTable("chat_sessions", {
  id: text("id").primaryKey(),
  userId: text("user_id").notNull(),
  documentId: text("document_id")
    .notNull()
    .references(() => documents.id, { onDelete: "cascade" }),
  deleted: boolean("deleted").default(false).notNull(),
  lastUpdatedAt: timestamp("last_updated_at").defaultNow().notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

/**
 * Chat messages table schema
 */
export const chatMessages = pgTable("chat_messages", {
  id: text("id").primaryKey(),
  sessionId: text("session_id")
    .notNull()
    .references(() => chatSessions.id, { onDelete: "cascade" }),
  userId: text("user_id").notNull(),
  sender: text("sender").notNull(), // "HUMAN" | "AI"
  content: text("content").notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});
