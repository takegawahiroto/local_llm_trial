import { jsonb, pgTable, text, timestamp } from "drizzle-orm/pg-core";

/**
 * ユーザーテーブル
 */
export const users = pgTable("users", {
  id: text("id").primaryKey(),
  name: text("name"),
  department: text("department"),
  icon: text("icon"), // base64エンコードされたアイコン画像
  roles: jsonb("roles").$type<string[]>().default(["default"]),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

/** ユーザーテーブルの選択型 */
export type User = typeof users.$inferSelect;
/** ユーザーテーブルの挿入型 */
export type NewUser = typeof users.$inferInsert;
