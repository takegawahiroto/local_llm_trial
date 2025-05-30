import { and, eq, inArray } from "drizzle-orm";

import type { DrizzlePgTransaction, TransactionAdapter, Tx } from "../../../shared";
import { type ResourceModel, ResourcePermissionModel, type UserId } from "../../domain/model";
import type { PermissionRepository } from "../../domain/repository";
import { AuthzDomainError } from "../../domain/error";

import { resourcePermissions } from "./schema";

const ErrCodes = AuthzDomainError.codes;

/**
 * Drizzle implementation of PermissionRepository
 */
export class DrizzlePermissionRepository implements PermissionRepository {
  constructor(private readonly txAdapter: TransactionAdapter<DrizzlePgTransaction>) {}

  async getPermissions(
    tx: Tx,
    userId: UserId,
    resource: Record<string, ResourceModel>,
  ): Promise<Record<string, ResourcePermissionModel | null>> {
    try {
      const resourceIds = Object.values(resource).map((r) => r.id);
      const transaction = this.txAdapter.toNative(tx);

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
          permissions[resourceKey] = ResourcePermissionModel.fromObject({
            userId: userId,
            resource: resourceModel,
            canRead: row.canRead || undefined,
            canWrite: row.canWrite || undefined,
          });
        }
      }

      return permissions;
    } catch (error) {
      throw new AuthzDomainError("Failed to get permissions", ErrCodes.DatabseError, {
        cause: error,
      });
    }
  }

  async savePermission(tx: Tx, permission: ResourcePermissionModel): Promise<void> {
    try {
      const now = new Date();
      const permissionId = crypto.randomUUID();

      const transaction = this.txAdapter.toNative(tx);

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
    } catch (error) {
      throw new AuthzDomainError("Failed to save permission", ErrCodes.DatabseError, {
        cause: error,
      });
    }
  }
}
