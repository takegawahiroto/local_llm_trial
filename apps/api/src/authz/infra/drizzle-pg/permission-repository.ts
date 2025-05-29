import { and, eq, inArray } from "drizzle-orm";

import { Result, type DrizzlePgTransaction } from "../../../shared";
import { resourcePermissions } from "./schema";
import { type ResourceModel, ResourcePermissionModel, type UserId } from "../../domain/model";
import type { PermissionRepository, PermissionRepositoryError } from "../../domain/repository";
import type { TransactionAdapter, Tx } from "../../../shared/transaction/types";

/**
 * Drizzle implementation of PermissionRepository
 */
export class DrizzlePermissionRepository implements PermissionRepository {
  constructor(private readonly txContainer: TransactionAdapter<DrizzlePgTransaction>) {}

  async getPermissions(
    tx: Tx,
    userId: UserId,
    resource: Record<string, ResourceModel>,
  ): Promise<Result<Record<string, ResourcePermissionModel> | null, PermissionRepositoryError>> {
    try {
      const resourceIds = Object.values(resource).map((r) => r.id);

      if (resourceIds.length === 0) {
        return Result.ok(null);
      }
      const res = this.txContainer.toNative(tx);
      if (!res.success) {
        return Result.err({
          type: "InternalError",
          message: `Invalid transaction handle: ${res.error.message}`,
        });
      }
      const transaction = res.value;

      // Get permissions for the user and resources
      const result = await transaction
        .select()
        .from(resourcePermissions)
        .where(
          and(
            eq(resourcePermissions.userId, userId as string),
            inArray(resourcePermissions.resourceId, resourceIds),
          ),
        );

      const permissions: Record<string, ResourcePermissionModel> = {};

      for (const row of result) {
        // Find the corresponding resource key
        const resourceKey = Object.keys(resource).find(
          (key) => resource[key].id === row.resourceId,
        );

        if (resourceKey) {
          const resourceModel = resource[resourceKey];
          const permissionResult = ResourcePermissionModel.create({
            userId: userId,
            resource: resourceModel,
            canRead: row.canRead || undefined,
            canWrite: row.canWrite || undefined,
          });

          if (!permissionResult.success) {
            return Result.err({
              type: "InternalError",
              message: `Invalid permission data in database: ${permissionResult.error.message}`,
            });
          }

          permissions[resourceKey] = permissionResult.value;
        }
      }

      return Result.ok(Object.keys(permissions).length > 0 ? permissions : null);
    } catch (error) {
      return Result.err({
        type: "InternalError",
        message: `Failed to get permissions: ${error instanceof Error ? error.message : String(error)}`,
      });
    }
  }

  async savePermission(
    tx: Tx,
    permission: ResourcePermissionModel,
  ): Promise<Result<ResourcePermissionModel, PermissionRepositoryError>> {
    try {
      const now = new Date();
      const permissionId = crypto.randomUUID();

      const res = this.txContainer.toNative(tx);
      if (!res.success) {
        return Result.err({
          type: "InternalError",
          message: `Invalid transaction handle: ${res.error.message}`,
        });
      }
      const transaction = res.value;

      // Save permission directly without needing resources table
      await transaction
        .insert(resourcePermissions)
        .values({
          id: permissionId,
          userId: permission.userId as string,
          resourceId: permission.resource.id,
          resourceType: permission.resource.type,
          canRead: permission.canRead || null,
          canWrite: permission.canWrite || null,
          createdAt: now,
          updatedAt: now,
        })
        .onConflictDoUpdate({
          target: [resourcePermissions.userId, resourcePermissions.resourceId],
          set: {
            canRead: permission.canRead || null,
            canWrite: permission.canWrite || null,
            updatedAt: now,
          },
        });

      return Result.ok(permission);
    } catch (error) {
      return Result.err({
        type: "InternalError",
        message: `Failed to save permission: ${error instanceof Error ? error.message : String(error)}`,
      });
    }
  }
}
