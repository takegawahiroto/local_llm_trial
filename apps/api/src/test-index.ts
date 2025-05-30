import {
  DIContainer,
  drizzlePgDatabase,
  drizzlePgTransactionManager,
  type DrizzlePgDatabase,
} from "./shared/";
import * as Authz from "./authz/module";
import { drizzle } from "drizzle-orm/pglite";

/**
 * Default permission policy for testing
 * Documents: read-only by default
 * Admin resources: no access by default
 */
const defaultPermissionPolicy: Authz.ResourcePermissionDefaultPolicy = (user, resource) => {
  if (user.roles.includes("admin")) {
    return { canRead: true, canWrite: true };
  }

  if (resource.type === "document") {
    return { canRead: true, canWrite: false };
  }
  return { canRead: false, canWrite: false };
};

async function setupDatabase(db: DrizzlePgDatabase) {
  console.log("🔧 Setting up in-memory database...");

  // Create tables manually since we don't have migrations set up
  const statements = `
CREATE TABLE "resource_permissions" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"resource_id" text NOT NULL,
	"resource_type" text NOT NULL,
	"can_read" boolean,
	"can_write" boolean,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text,
	"roles" text[] DEFAULT '{"default"}',
	"depertment" text,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "resource_permissions" ADD CONSTRAINT "resource_permissions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
`;
  for (const statement of statements.split("--> statement-breakpoint")) {
    const trimmedStatement = statement.trim();
    if (trimmedStatement) {
      await db.execute(trimmedStatement);
      console.log(`✅ Executed statement: ${trimmedStatement}`);
    }
  }

  console.log("✅ Database setup complete");
  return db;
}

async function testBasicUserOperations(useCase: Authz.UseCase) {
  console.log("\n📝 Testing basic user operations...");

  // Create users
  console.log("Creating users...");
  const user1Result = await useCase.createUser({
    name: "Alice Johnson",
    depertment: "Engineering",
  });
  const user2Result = await useCase.createUser({ name: "Bob Smith", depertment: "Marketing" });
  const user3Result = await useCase.createUser({
    name: "Charlie Brown",
    depertment: "Information Technology",
    roles: ["admin"],
  });

  if (user1Result.isErr() || user2Result.isErr() || user3Result.isErr()) {
    console.error("❌ Failed to create users");
    return null;
  }

  const user1Id = user1Result._unsafeUnwrap();
  const user2Id = user2Result._unsafeUnwrap();
  const user3Id = user3Result._unsafeUnwrap();

  console.log(`✅ Created users: ${user1Id}, ${user2Id}, ${user3Id}`);

  // List users
  const usersResult = await useCase.listUsers();
  if (usersResult.isOk()) {
    console.log(`✅ Listed ${usersResult._unsafeUnwrap().length} users`);
  }

  // Get user details
  const userDetailsResult = await useCase.getUser(user1Id);
  if (userDetailsResult.isOk() && userDetailsResult._unsafeUnwrap()) {
    const userDetails = userDetailsResult._unsafeUnwrap();
    console.log(
      `✅ User details: ${userDetails.name} (${userDetails.depertment})`,
    );
  }

  return { user1Id, user2Id, user3Id };
}

async function testResourceAccess(
  useCase: Authz.UseCase,
  userIds: { user1Id: Authz.UserId; user2Id: Authz.UserId; user3Id: Authz.UserId },
) {
  console.log("\n🔐 Testing resource access...");

  const doc1: Authz.Resource = { type: "document", id: "doc-1" };
  const doc2: Authz.Resource = { type: "document", id: "doc-2" };
  const chat1: Authz.Resource = { type: "chat", id: "chat-1" };
  const chat2: Authz.Resource = { type: "chat", id: "chat-2" };

  const resources = {
    doc1,
    doc2,
    chat1,
    chat2,
  };

  console.log("📄 Created resources: ", Object.keys(resources).join(", "));

  // Test default access for user1
  console.log("\n🔍 Testing default access for Alice...");
  const user1AccessResult = await useCase.canAccess(userIds.user1Id, resources);
  if (user1AccessResult.isOk()) {
    console.log("Alice's default access:");
    for (const [key, access] of Object.entries(user1AccessResult._unsafeUnwrap())) {
      console.log(`  ${key}: read=${access.canRead}, write=${access.canWrite}`);
    }
  }

  // test user3 (Charlie) access - should have admin permissions
  console.log("\n👤 Testing admin access for Charlie...");
  const user3AccessResult = await useCase.canAccess(userIds.user3Id, resources);
  if (user3AccessResult.isOk()) {
    console.log("Charlie's access:");
    for (const [key, access] of Object.entries(user3AccessResult._unsafeUnwrap())) {
      console.log(`  ${key}: read=${access.canRead}, write=${access.canWrite}`);
    }
  }

  // Grant write access to doc1 for user1
  console.log("\n✏ Granting write access to doc-1 for Alice...");
  const grantResult = await useCase.updatePermission(userIds.user1Id, resources.doc1, {
    canWrite: true,
  });
  if (grantResult.isOk()) {
    console.log("✅ Write access granted");

    // Check access again
    const updatedAccessResult = await useCase.canAccess(userIds.user1Id, {
      doc1: resources.doc1,
    });
    if (updatedAccessResult.isOk()) {
      const access = updatedAccessResult._unsafeUnwrap().doc1;
      console.log(
        `Alice's updated access to doc-1: read=${access.canRead}, write=${access.canWrite}`,
      );
    }
  }

  // Test user2 (Bob) access - should have default permissions only
  console.log("\n👤 Testing default access for Bob...");
  const user2AccessResult = await useCase.canAccess(userIds.user2Id, resources);
  if (user2AccessResult.isOk()) {
    console.log("Bob's default access:");
    for (const [key, access] of Object.entries(user2AccessResult._unsafeUnwrap())) {
      console.log(`  ${key}: read=${access.canRead}, write=${access.canWrite}`);
    }
  }
}

async function testUserManagement(
  useCase: Authz.UseCase,
  userIds: { user1Id: Authz.UserId; user2Id: Authz.UserId; user3Id: Authz.UserId },
) {
  console.log("\n👥 Testing user management...");

  // Update user
  console.log("Updating Alice's department...");
  const updateResult = await useCase.updateUser({
    id: userIds.user1Id,
    name: "Alice Johnson",
    depertment: "Senior Engineering",
  });
  if (updateResult.isOk()) {
    console.log("✅ User updated");

    const updatedUserResult = await useCase.getUser(userIds.user1Id);
    if (updatedUserResult.isOk() && updatedUserResult._unsafeUnwrap()) {
      const updatedUser = updatedUserResult._unsafeUnwrap();
      console.log(
        `Updated user: ${updatedUser.name} (${updatedUser.depertment})`,
      );
    }
  }

  // Delete user
  console.log("\nDeleting Bob...");
  const deleteResult = await useCase.deleteUser(userIds.user2Id);
  if (deleteResult.isOk()) {
    console.log("✅ User deleted");

    const deletedUserResult = await useCase.getUser(userIds.user2Id);
    if (deletedUserResult.isOk() && !deletedUserResult._unsafeUnwrap()) {
      console.log("✅ Confirmed user no longer exists");
    }
  }

  // List remaining users
  const remainingUsersResult = await useCase.listUsers();
  if (remainingUsersResult.isOk()) {
    console.log(`✅ Remaining users: ${remainingUsersResult._unsafeUnwrap().length}`);
  }
}

async function setupDI(db: DrizzlePgDatabase) {
  console.log("🔧 Setting up dependency injection...");

  const container = new DIContainer();

  container.registerValue(drizzlePgDatabase, db);
  container.registerValue(Authz.plugins, { permissionDefaultPolicy: defaultPermissionPolicy });
  container.registerImpl(drizzlePgTransactionManager);
  container.registerImpl(Authz.useCase.drizzlePg);

  console.log("✅ DI setup complete");
  return { container };
}

async function main() {
  try {
    console.log("🚀 Starting Authentication Context Test Application\n");

    // Setup
    const db = drizzle();
    const { container } = await setupDI(db);
    await setupDatabase(db);

    const useCase = container.resolve(Authz.useCase);

    // Run tests
    const userIds = await testBasicUserOperations(useCase);
    if (!userIds) {
      console.error("❌ Failed to create users, stopping tests");
      return;
    }

    await testResourceAccess(useCase, userIds);
    await testUserManagement(useCase, userIds);

    console.log("\n🎉 All tests completed successfully!");
  } catch (error) {
    console.error("❌ Application error:", error);
    process.exit(1);
  }
}

// Run the application
main().catch(console.error);
