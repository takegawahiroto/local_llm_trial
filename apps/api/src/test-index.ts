import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { DIContainer } from './di';
import { DATABASE } from './authn/infra/drizzle/database';
import { USER_REPOSITORY, RESOURCE_PERMISSION_DEFAULT_POLICY } from './authn/domain/repository';
import { DrizzleUserRepository } from './authn/infra/drizzle/user-repository';
import { DrizzlePermissionRepository } from './authn/infra/drizzle/permission-repository';
import { AuthorizationUseCaseImpl } from './authn/usecase/authn';
import { UserId, UserModel, ResourceModel, ResourcePermissionDefaultPolicy } from './authn/domain/model';
import { users, resourcePermissions } from './authn/infra/drizzle/schema';

/**
 * Default permission policy for testing
 * Documents: read-only by default
 * Admin resources: no access by default
 */
const defaultPermissionPolicy: ResourcePermissionDefaultPolicy = (resource) => {
  if (resource.type === 'document') {
    return { canRead: true, canWrite: false };
  }
  if (resource.type === 'admin') {
    return { canRead: false, canWrite: false };
  }
  return { canRead: false, canWrite: false };
};

async function setupDatabase() {
  console.log('🔧 Setting up in-memory database...');
  
  // Create in-memory PGlite database
  const client = new PGlite();
  const db = drizzle(client);
  
  // Create tables manually since we don't have migrations set up
  await client.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      name TEXT,
      depertment TEXT,
      created_at TIMESTAMP DEFAULT NOW() NOT NULL,
      updated_at TIMESTAMP DEFAULT NOW() NOT NULL
    );
  `);
  
  await client.exec(`
    CREATE TABLE IF NOT EXISTS resource_permissions (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      resource_id TEXT NOT NULL,
      resource_type TEXT NOT NULL,
      can_read BOOLEAN,
      can_write BOOLEAN,
      created_at TIMESTAMP DEFAULT NOW() NOT NULL,
      updated_at TIMESTAMP DEFAULT NOW() NOT NULL,
      UNIQUE(user_id, resource_id)
    );
  `);
  
  console.log('✅ Database setup complete');
  return db;
}

async function setupDI(db: any) {
  console.log('🔧 Setting up dependency injection...');
  
  const container = new DIContainer();
  
  // Register database
  container.register(DATABASE, { useValue: db });
  
  // Register repositories
  container.register(USER_REPOSITORY, {
    useFactory: (c) => new DrizzleUserRepository(c.resolve(DATABASE))
  });
  
  const permissionRepo = new DrizzlePermissionRepository(db);
  
  // Register default permission policy
  container.register(RESOURCE_PERMISSION_DEFAULT_POLICY, {
    useValue: defaultPermissionPolicy
  });
  
  console.log('✅ DI setup complete');
  return { container, permissionRepo };
}

async function testBasicUserOperations(useCase: AuthorizationUseCaseImpl) {
  console.log('\n📝 Testing basic user operations...');
  
  // Create users
  console.log('Creating users...');
  const user1Result = await useCase.createUser('Alice Johnson', 'Engineering');
  const user2Result = await useCase.createUser('Bob Smith', 'Marketing');
  const user3Result = await useCase.createUser('Charlie Brown', 'Admin');
  
  if (!user1Result.success || !user2Result.success || !user3Result.success) {
    console.error('❌ Failed to create users');
    return null;
  }
  
  const user1Id = user1Result.value;
  const user2Id = user2Result.value;
  const user3Id = user3Result.value;
  
  console.log(`✅ Created users: ${user1Id}, ${user2Id}, ${user3Id}`);
  
  // List users
  const usersResult = await useCase.listUsers();
  if (usersResult.success) {
    console.log(`✅ Listed ${usersResult.value.length} users`);
  }
  
  // Get user details
  const userDetailsResult = await useCase.getUser(user1Id);
  if (userDetailsResult.success && userDetailsResult.value) {
    console.log(`✅ User details: ${userDetailsResult.value.name} (${userDetailsResult.value.depertment})`);
  }
  
  return { user1Id, user2Id, user3Id };
}

async function testResourceAccess(useCase: AuthorizationUseCaseImpl, userIds: { user1Id: UserId, user2Id: UserId, user3Id: UserId }) {
  console.log('\n🔐 Testing resource access...');
  
  // Create test resources
  const doc1Result = ResourceModel.create({ type: 'document', id: 'doc-1' });
  const doc2Result = ResourceModel.create({ type: 'document', id: 'doc-2' });
  const adminPanelResult = ResourceModel.create({ type: 'admin', id: 'admin-panel' });
  
  if (!doc1Result.success || !doc2Result.success || !adminPanelResult.success) {
    console.error('❌ Failed to create resources');
    return;
  }
  
  const resources = {
    'doc1': doc1Result.value,
    'doc2': doc2Result.value,
    'adminPanel': adminPanelResult.value,
  };
  
  console.log('📄 Created resources: doc-1, doc-2, admin-panel');
  
  // Test default access for user1
  console.log('\n🔍 Testing default access for Alice...');
  const user1AccessResult = await useCase.canAccess(userIds.user1Id, resources);
  if (user1AccessResult.success) {
    console.log('Alice\'s default access:');
    for (const [key, access] of Object.entries(user1AccessResult.value)) {
      console.log(`  ${key}: read=${access.canRead}, write=${access.canWrite}`);
    }
  }
  
  // Grant write access to doc1 for user1
  console.log('\n✏️ Granting write access to doc-1 for Alice...');
  const grantResult = await useCase.updatePermission(userIds.user1Id, resources.doc1, { canWrite: true });
  if (grantResult.success) {
    console.log('✅ Write access granted');
    
    // Check access again
    const updatedAccessResult = await useCase.canAccess(userIds.user1Id, { doc1: resources.doc1 });
    if (updatedAccessResult.success) {
      const access = updatedAccessResult.value.doc1;
      console.log(`Alice's updated access to doc-1: read=${access.canRead}, write=${access.canWrite}`);
    }
  }
  
  // Grant admin access to user3
  console.log('\n👑 Granting admin access to Charlie...');
  const adminGrantResult = await useCase.updatePermission(userIds.user3Id, resources.adminPanel, { canRead: true, canWrite: true });
  if (adminGrantResult.success) {
    console.log('✅ Admin access granted');
    
    const adminAccessResult = await useCase.canAccess(userIds.user3Id, { adminPanel: resources.adminPanel });
    if (adminAccessResult.success) {
      const access = adminAccessResult.value.adminPanel;
      console.log(`Charlie's admin access: read=${access.canRead}, write=${access.canWrite}`);
    }
  }
  
  // Test user2 (Bob) access - should have default permissions only
  console.log('\n👤 Testing default access for Bob...');
  const user2AccessResult = await useCase.canAccess(userIds.user2Id, resources);
  if (user2AccessResult.success) {
    console.log('Bob\'s default access:');
    for (const [key, access] of Object.entries(user2AccessResult.value)) {
      console.log(`  ${key}: read=${access.canRead}, write=${access.canWrite}`);
    }
  }
}

async function testUserManagement(useCase: AuthorizationUseCaseImpl, userIds: { user1Id: UserId, user2Id: UserId, user3Id: UserId }) {
  console.log('\n👥 Testing user management...');
  
  // Update user
  console.log('Updating Alice\'s department...');
  const updateResult = await useCase.updateUser(userIds.user1Id, 'Alice Johnson', 'Senior Engineering');
  if (updateResult.success) {
    console.log('✅ User updated');
    
    const updatedUserResult = await useCase.getUser(userIds.user1Id);
    if (updatedUserResult.success && updatedUserResult.value) {
      console.log(`Updated user: ${updatedUserResult.value.name} (${updatedUserResult.value.depertment})`);
    }
  }
  
  // Delete user
  console.log('\nDeleting Bob...');
  const deleteResult = await useCase.deleteUser(userIds.user2Id);
  if (deleteResult.success) {
    console.log('✅ User deleted');
    
    const deletedUserResult = await useCase.getUser(userIds.user2Id);
    if (deletedUserResult.success && !deletedUserResult.value) {
      console.log('✅ Confirmed user no longer exists');
    }
  }
  
  // List remaining users
  const remainingUsersResult = await useCase.listUsers();
  if (remainingUsersResult.success) {
    console.log(`✅ Remaining users: ${remainingUsersResult.value.length}`);
  }
}

async function main() {
  try {
    console.log('🚀 Starting Authentication Context Test Application\n');
    
    // Setup
    const db = await setupDatabase();
    const { container, permissionRepo } = await setupDI(db);
    
    // Create use case
    const userRepo = container.resolve(USER_REPOSITORY);
    const defaultPolicy = container.resolve(RESOURCE_PERMISSION_DEFAULT_POLICY);
    const useCase = new AuthorizationUseCaseImpl(userRepo, permissionRepo, defaultPolicy);
    
    // Run tests
    const userIds = await testBasicUserOperations(useCase);
    if (!userIds) {
      console.error('❌ Failed to create users, stopping tests');
      return;
    }
    
    await testResourceAccess(useCase, userIds);
    await testUserManagement(useCase, userIds);
    
    console.log('\n🎉 All tests completed successfully!');
    
  } catch (error) {
    console.error('❌ Application error:', error);
    process.exit(1);
  }
}

// Run the application
main().catch(console.error);
