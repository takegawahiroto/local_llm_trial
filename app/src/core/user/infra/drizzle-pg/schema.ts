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

/**
 * User credentials table schema
 */
export const userCredentials = pgTable("user_credentials", {
  id: text("id").primaryKey(),
  userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  username: text("username").unique().notNull(),
  hashedPassword: text("hashed_password").notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});
