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
  if (user.roles?.includes("admin")) {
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

  try {
    // Create users
    console.log("Creating users...");
    const user1Id = await useCase.createUser({
      name: "Alice Johnson",
      depertment: "Engineering",
    });
    const user2Id = await useCase.createUser({ 
      name: "Bob Smith", 
      depertment: "Marketing" 
    });
    const user3Id = await useCase.createUser({
      name: "Charlie Brown",
      depertment: "Information Technology",
      roles: ["admin"],
    });

    console.log(`✅ Created users: ${user1Id}, ${user2Id}, ${user3Id}`);

    // List users
    const users = await useCase.listUsers();
    console.log(`✅ Listed ${users.length} users`);

    // Get user details
    const userDetails = await useCase.getUser(user1Id);
    if (userDetails) {
      console.log(
        `✅ User details: ${userDetails.name} (${userDetails.depertment})`,
      );
    }

    return { user1Id, user2Id, user3Id };
  } catch (error) {
    console.error("❌ Failed in basic user operations:", error);
    return null;
  }
}

async function testResourceAccess(
  useCase: Authz.UseCase,
  userIds: { user1Id: Authz.UserId; user2Id: Authz.UserId; user3Id: Authz.UserId },
) {
  console.log("\n🔐 Testing resource access...");

  try {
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
    const user1Access = await useCase.canAccess(userIds.user1Id, resources);
    console.log("Alice's default access:");
    for (const [key, access] of Object.entries(user1Access)) {
      console.log(`  ${key}: read=${access.canRead}, write=${access.canWrite}`);
    }

    // test user3 (Charlie) access - should have admin permissions
    console.log("\n👤 Testing admin access for Charlie...");
    const user3Access = await useCase.canAccess(userIds.user3Id, resources);
    console.log("Charlie's access:");
    for (const [key, access] of Object.entries(user3Access)) {
      console.log(`  ${key}: read=${access.canRead}, write=${access.canWrite}`);
    }

    // Grant write access to doc1 for user1
    console.log("\n✏ Granting write access to doc-1 for Alice...");
    await useCase.updatePermission(userIds.user1Id, resources.doc1, {
      canWrite: true,
    });
    console.log("✅ Write access granted");

    // Check access again
    const updatedAccess = await useCase.canAccess(userIds.user1Id, {
      doc1: resources.doc1,
    });
    const access = updatedAccess.doc1;
    console.log(
      `Alice's updated access to doc-1: read=${access.canRead}, write=${access.canWrite}`,
    );

    // Test user2 (Bob) access - should have default permissions only
    console.log("\n👤 Testing default access for Bob...");
    const user2Access = await useCase.canAccess(userIds.user2Id, resources);
    console.log("Bob's default access:");
    for (const [key, access] of Object.entries(user2Access)) {
      console.log(`  ${key}: read=${access.canRead}, write=${access.canWrite}`);
    }
  } catch (error) {
    console.error("❌ Failed in resource access tests:", error);
  }
}

async function testUserManagement(
  useCase: Authz.UseCase,
  userIds: { user1Id: Authz.UserId; user2Id: Authz.UserId; user3Id: Authz.UserId },
) {
  console.log("\n👥 Testing user management...");

  try {
    // Update user
    console.log("Updating Alice's department...");
    await useCase.updateUser({
      id: userIds.user1Id,
      name: "Alice Johnson",
      depertment: "Senior Engineering",
    });
    console.log("✅ User updated");

    const updatedUser = await useCase.getUser(userIds.user1Id);
    if (updatedUser) {
      console.log(
        `Updated user: ${updatedUser.name} (${updatedUser.depertment})`,
      );
    }

    // Delete user
    console.log("\nDeleting Bob...");
    await useCase.deleteUser(userIds.user2Id);
    console.log("✅ User deleted");

    const deletedUser = await useCase.getUser(userIds.user2Id);
    if (!deletedUser) {
      console.log("✅ Confirmed user no longer exists");
    }

    // List remaining users
    const remainingUsers = await useCase.listUsers();
    console.log(`✅ Remaining users: ${remainingUsers.length}`);
  } catch (error) {
    console.error("❌ Failed in user management tests:", error);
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
