# Toyota KT API

RESTful API server for the Toyota KT (Knowledge Transfer) application, built with Hono.js and TypeScript.

## Development

### Prerequisites

- Node.js 18+
- pnpm
- Docker (for LocalStack S3 services)

### Setup

1. Install dependencies:
   ```bash
   pnpm install
   ```

2. Set up environment variables:
   ```bash
   # Copy and configure environment files
   cp .env.development .env.local
   # Edit .env.local with your actual API keys and credentials
   ```

3. Start development server:
   ```bash
   pnpm dev
   ```

The API server will start on `http://localhost:3000`.

## Testing

This project includes comprehensive test coverage with both unit and integration tests.

### Test Types

1. **Unit Tests** (`src/app.test.ts`)
   - Tests individual API endpoints with mocked dependencies
   - Fast execution, no external dependencies
   - Run with: `pnpm test`

2. **Integration Tests** (`src/health.integration.test.ts`)
   - Tests against real development server
   - Validates server startup and health endpoints
   - Run with: `pnpm test:health`

3. **Full Integration Tests** (`src/integration.test.ts`)
   - Comprehensive API testing with authentication
   - Requires test data setup
   - Run with: `pnpm test:integration`

### Running Tests

#### Basic Commands (package.json)

```bash
# Run all tests (uses vitest default config)
pnpm test

# Set up test data (required for auth tests)
pnpm setup-test-data
```

#### Testing via mise

```bash
# Main test suite (recommended)
mise test-api                # Unit + health integration tests

# Full integration tests (with authentication)
mise test-api-integration   # Includes test data setup

# Development mode
mise test-api-watch         # Watch mode for development

# Project-wide testing
mise test                   # All packages (core, shared, api)
```

### Test Data Setup

For full integration tests with authentication, you need to set up test users in the database:

```bash
# Set up test users in the database
pnpm setup-test-data
```

This creates the following test users:
- `test-user:test-password` (primary test user)
- `admin:admin-password`
- `readonly:readonly-password`

## API Endpoints

### Public Endpoints

- `GET /health` - Health check endpoint

### Protected Endpoints (require Basic Authentication)

#### Speech Token
- `GET /api/speach-token` - Get Azure Speech API token

#### Chat
- `POST /api/chat/correct-transcription` - Correct speech transcription
- `POST /api/chat/:session_id` - Send chat message
- `GET /api/chat/:session_id/download` - Download chat summary
- `POST /api/chat/:session_id/prepare` - Prepare chat session
- `GET /api/chat/:session_id/ready` - Check chat preparation status
- `POST /api/chat/:session_id/select-page` - Select document page
- `GET /api/chat/:session_id/selectable-pages` - Get selectable pages

#### Documents
- `GET /api/documents` - List user documents
- `GET /api/documents/:document_id` - Get document by ID
- `POST /api/documents/upload` - Upload new document
- `DELETE /api/documents/:document_id` - Delete document

## Authentication

The API uses HTTP Basic Authentication. In development mode, you can use the test credentials created by the setup script.

Example:
```bash
curl -H "Authorization: Basic dGVzdC11c2VyOnRlc3QtcGFzc3dvcmQ=" \
     http://localhost:3000/api/documents
```

## Environment Configuration

The application supports environment variable expansion in development mode. Variables are loaded from:

1. `.env.local` (highest priority, not committed)
2. `.env.development` (committed, for shared dev config)

Environment variables support expansion syntax:
```bash
# In .env files
S3_ENDPOINT_URL=http://${LOCALSTACK_HOST}
DATABASE_URL=postgresql://${DB_USER}:${DB_PASS}@${DB_HOST}/toyota_kt
```

## Architecture

- **Framework**: Hono.js (lightweight web framework)
- **Database**: PostgreSQL (production) / PGLite (development)
- **Authentication**: Custom Basic Auth with Argon2 password hashing
- **Dependencies**: Dependency Injection with custom DI container
- **Storage**: AWS S3 (LocalStack for development)
- **AI Integration**: Azure OpenAI for text processing

## Development Scripts

```bash
pnpm dev              # Start development server
pnpm build            # Build for production
pnpm test             # Run unit tests
pnpm test:health      # Run health integration tests
pnpm test:integration # Run all integration tests
pnpm setup-test-data  # Set up test users in database
```