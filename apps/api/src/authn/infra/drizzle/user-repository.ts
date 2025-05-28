import { eq } from 'drizzle-orm';
import { Result } from '../../../commons';
import { UserRepository, UserRepositoryError } from '../../domain/repository';
import { UserId, UserModel } from '../../domain/model';
import { Database, DATABASE } from './database';
import { users } from './schema';

/**
 * Drizzle implementation of UserRepository
 */
export class DrizzleUserRepository implements UserRepository {
  constructor(private readonly db: Database) {}

  async listUsers(): Promise<Result<UserId[], UserRepositoryError>> {
    try {
      const result = await this.db.select({ id: users.id }).from(users);
      
      const userIds: UserId[] = [];
      for (const row of result) {
        const userIdResult = UserId.fromString(row.id);
        if (!userIdResult.success) {
          return Result.err({
            type: 'InternalError',
            message: `Invalid user ID in database: ${userIdResult.error.message}`
          });
        }
        userIds.push(userIdResult.value);
      }
      
      return Result.ok(userIds);
    } catch (error) {
      return Result.err({
        type: 'InternalError',
        message: `Failed to list users: ${error instanceof Error ? error.message : String(error)}`
      });
    }
  }

  async getUserById(userId: UserId): Promise<Result<UserModel | null, UserRepositoryError>> {
    try {
      const result = await this.db
        .select()
        .from(users)
        .where(eq(users.id, userId as string))
        .limit(1);

      if (result.length === 0) {
        return Result.ok(null);
      }

      const row = result[0];
      const userModelResult = UserModel.fromObject({
        id: row.id,
        name: row.name || undefined,
        depertment: row.depertment || undefined,
      });

      if (!userModelResult.success) {
        return Result.err({
          type: 'InternalError',
          message: `Invalid user data in database: ${userModelResult.error.message}`
        });
      }

      return Result.ok(userModelResult.value);
    } catch (error) {
      return Result.err({
        type: 'InternalError',
        message: `Failed to get user by ID: ${error instanceof Error ? error.message : String(error)}`
      });
    }
  }

  async saveUser(user: UserModel): Promise<Result<UserModel, UserRepositoryError>> {
    try {
      const now = new Date();
      
      await this.db
        .insert(users)
        .values({
          id: user.id as string,
          name: user.name || null,
          depertment: user.depertment || null,
          createdAt: now,
          updatedAt: now,
        })
        .onConflictDoUpdate({
          target: users.id,
          set: {
            name: user.name || null,
            depertment: user.depertment || null,
            updatedAt: now,
          },
        });

      return Result.ok(user);
    } catch (error) {
      return Result.err({
        type: 'InternalError',
        message: `Failed to save user: ${error instanceof Error ? error.message : String(error)}`
      });
    }
  }

  async deleteUser(userId: UserId): Promise<Result<void, UserRepositoryError>> {
    try {
      await this.db
        .delete(users)
        .where(eq(users.id, userId as string));

      return Result.ok(undefined);
    } catch (error) {
      return Result.err({
        type: 'InternalError',
        message: `Failed to delete user: ${error instanceof Error ? error.message : String(error)}`
      });
    }
  }
}
