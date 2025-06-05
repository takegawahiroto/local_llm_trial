import { pgTable, text, timestamp } from "drizzle-orm/pg-core";

/**
 * Users table schema
 */
export const users = pgTable("users", {
  id: text("id").primaryKey(),
  name: text("name"),
  roles: text("roles").array().default([]),
  department: text("department"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});
