import { createToken } from '../../../di';
import { PgliteDatabase } from 'drizzle-orm/pglite';

/**
 * Database connection DI token
 */
export const DATABASE = createToken<PgliteDatabase>('Database');

/**
 * Database type for drizzle-orm/pg-lite
 */
export type Database = PgliteDatabase;
