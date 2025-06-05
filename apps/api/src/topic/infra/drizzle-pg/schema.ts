import { integer, jsonb, pgTable, text, timestamp } from "drizzle-orm/pg-core";

/**
 * Topics table schema
 */
export const topics = pgTable("topics", {
  id: text("id").primaryKey(),
  title: text("title").notNull(),
  description: text("description"),
  creatorId: text("creator_id").notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

/**
 * Documents table schema
 */
export const documents = pgTable("documents", {
  id: text("id").primaryKey(),
  ownerId: text("owner_id").notNull(),
  topicId: text("topic_id").notNull(),
  filename: text("filename").notNull(),
  filePath: text("file_path").notNull(),
  fileSize: integer("file_size").notNull(),
  mimeType: text("mime_type").notNull(),
  analysisResult: jsonb("analysis_result"),
  uploadedAt: timestamp("uploaded_at").defaultNow().notNull(),
  analyzedAt: timestamp("analyzed_at"),
});
