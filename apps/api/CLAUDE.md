# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Commands

- **Test**: `npm test` - Runs all tests using Vitest
- **Database**: Uses Drizzle ORM with PostgreSQL
- **Package Manager**: pnpm (specified in package.json)

## Architecture

This is a Node.js API service built with a clean architecture pattern implementing authorization/authentication features.

### Core Structure

- **Domain-Driven Design**: The codebase follows DDD principles with clear separation of concerns
- **Dependency Injection**: Custom DI container implementation in `src/shared/di.ts` with extensive documentation
- **Error Handling**: Custom error system using `defineCustomError` factory for type-safe error handling
- **Transaction Management**: Database transactions are managed through `TransactionManager` interface

### Key Components

1. **Authorization Context** (`src/authz/`):
   - Domain models: `UserModel`, `ResourceModel`, `ResourcePermissionModel` with Zod validation
   - Repository pattern for data access abstraction
   - Use case layer (`AuthorizationUseCase`) for business logic
   - Drizzle PostgreSQL infrastructure implementation

2. **Shared Infrastructure** (`src/shared/`):
   - Custom DI container with singleton pattern and override capabilities for testing
   - Custom error classes with context support and error codes
   - Transaction management abstractions
   - Error mapping utilities

3. **Module System**:
   - Each context exports a module with dependency tokens and implementations
   - Plugin system for configurable policies (e.g., `ResourcePermissionDefaultPolicy`)
   - Clean separation between domain, use case, and infrastructure layers

### Testing

- Uses Vitest for testing framework
- Test files follow `*.test.ts` naming convention
- DI container supports dependency overrides for testing

### Database Schema

- Drizzle ORM with PostgreSQL backend
- Migration files in `drizzle/` directory
- Schema definitions co-located with repository implementations