import { pgTable, text, boolean, timestamp } from 'drizzle-orm/pg-core';

/**
 * Users table schema
 */
export const users = pgTable('users', {
  id: text('id').primaryKey(),
  name: text('name'),
  depertment: text('depertment'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

/**
 * Resources table schema
 */
export const resources = pgTable('resources', {
  id: text('id').primaryKey(),
  type: text('type').notNull(),
});

/**
 * Resource permissions table schema
 */
export const resourcePermissions = pgTable('resource_permissions', {
  id: text('id').primaryKey(),
  userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  resourceId: text('resource_id').notNull().references(() => resources.id, { onDelete: 'cascade' }),
  resourceType: text('resource_type').notNull(),
  canRead: boolean('can_read'),
  canWrite: boolean('can_write'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});
