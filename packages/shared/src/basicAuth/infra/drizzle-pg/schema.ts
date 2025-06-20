import { pgTable, text, timestamp } from "drizzle-orm/pg-core";

/**
 * User credentials table schema
 */
export const userCredentialsTable = pgTable("user_credentials", {
  id: text("id").primaryKey(),
  userId: text("user_id").notNull(),
  username: text("username").unique().notNull(),
  hashedPassword: text("hashed_password").notNull(),
  salt: text("salt").notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});
