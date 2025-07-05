import { z } from "zod";

// Base environment schema
const BaseEnvironmentSchema = z.object({
  // Environment metadata
  NODE_ENV: z.enum(["development", "production", "test"]).default("development"),
  ENVIRONMENT: z.enum(["dev", "production", "dummy", "test"]).default("dev"),

  // AWS Configuration
  AWS_REGION: z.string().default("ap-northeast-1"),
  AWS_ACCESS_KEY_ID: z.string().default("test"),
  AWS_SECRET_ACCESS_KEY: z.string().default("test"),
  AWS_ENDPOINT_URL: z.string().optional(),

  // LocalStack Configuration (for development)
  LOCALSTACK_HOST: z.string().default("localhost"),

  // Logging Configuration
  LOG_LEVEL: z.enum(["trace", "debug", "info", "warn", "error"]).default("info"),
  LOG_FORMAT: z.enum(["json", "dev"]).default("json"),
  LOG_CAPTURE: z.boolean().default(false),
});

// Node.js API specific configuration
const NodeApiEnvironmentSchema = BaseEnvironmentSchema.extend({
  // Server Configuration
  PORT: z.number().default(3000),

  // Azure Services
  AZURE_OPENAI_API_KEY: z.string(),
  AZURE_OPENAI_ENDPOINT: z.string(),
  AZURE_OPENAI_API_VERSION: z.string().default("2024-02-15-preview"),
  AZURE_OPENAI_MODEL_GPT4O: z.string().default("gpt-4o"),
  AZURE_OPENAI_MODEL_GPT4O_MINI: z.string().default("gpt-4o-mini"),
  AZURE_OPENAI_MODEL_GPT41: z.string().default("gpt-4-turbo"),
  
  AZURE_SPEECH_API_KEY: z.string(),
  AZURE_SPEECH_REGION: z.string().default("japaneast"),

  // AWS Bedrock
  AWS_BEDROCK_REGION: z.string().default("us-east-1"),
  AWS_BEDROCK_MODEL_ID: z.string().default("anthropic.claude-3-sonnet-20240229-v1:0"),

  // Internal Services
  PYTHON_API_URL: z.string().default("http://localhost:8002"),
  
  // Production Configuration
  SSM_PARAMETER_NAME: z.string().optional(),
});

// Python API specific configuration
const PythonApiEnvironmentSchema = BaseEnvironmentSchema.extend({
  // Azure OpenAI (same as Node.js but required for Python)
  AZURE_OPENAI_API_KEY: z.string(),
  AZURE_OPENAI_ENDPOINT: z.string(),
  AZURE_OPENAI_API_VERSION: z.string().default("2024-02-15-preview"),
  AZURE_OPENAI_MODEL_GPT4O: z.string().default("gpt-4o"),
  AZURE_OPENAI_MODEL_GPT4O_MINI: z.string().default("gpt-4o-mini"),
  AZURE_OPENAI_MODEL_GPT41: z.string().default("gpt-4-turbo"),

  // AWS Bedrock
  AWS_BEDROCK_REGION: z.string().default("us-east-1"),
  AWS_BEDROCK_MODEL_ID: z.string().default("anthropic.claude-3-sonnet-20240229-v1:0"),

  // Storage
  SESSION_S3_BUCKET: z.string().default("test-sessions"),
  
  // Internal API
  INTERNAL_API_URL_BASE: z.string().default("http://localhost:3001"),
  
  // S3 Configuration
  S3_ENDPOINT_URL: z.string().optional(),
});

// Document Parser specific configuration
const DocumentParserEnvironmentSchema = BaseEnvironmentSchema.extend({
  // AWS Claude
  AWS_CLAUDE_MODEL_SONNET: z.string().default("anthropic.claude-3-sonnet-20240229-v1:0"),
  AWS_CLAUDE_REGION: z.string().default("us-east-1"),
  
  // Document Processing
  DOCUMENT_ID: z.string().optional(),
  PDF_S3_PATH: z.string().optional(),
  OUTPUT_S3_PATH: z.string().optional(),
  
  // Internal API
  INTERNAL_API_BASE_URL: z.string().default("http://localhost:3001"),
  
  // S3 Configuration
  S3_ENDPOINT_URL: z.string().optional(),
  
  // Production Configuration
  SSM_PARAMETER_NAME: z.string().optional(),
});

// Frontend specific configuration
const FrontendEnvironmentSchema = z.object({
  // Feature Flags
  VITE_ENABLE_SETTINGS: z.boolean().default(false),
  VITE_TEST_USER_ID: z.string().optional(),
  
  // API Configuration
  VITE_API_URL: z.string().default("http://localhost:3000"),
});

// Docker Compose environment configuration
const DockerEnvironmentSchema = z.object({
  // LocalStack
  SERVICES: z.string().default("dynamodb,s3,batch"),
  DEBUG: z.number().default(1),
  DEFAULT_REGION: z.string().default("ap-northeast-1"),
  AWS_DEFAULT_REGION: z.string().default("ap-northeast-1"),
  PERSISTENCE: z.number().default(0),

  // Service URLs
  PYTHON_API_URL: z.string().default("http://python-api:8000"),
  VITE_API_URL: z.string().default("http://localhost:3000"),
});

// Type definitions
export type BaseEnvironment = z.infer<typeof BaseEnvironmentSchema>;
export type NodeApiEnvironment = z.infer<typeof NodeApiEnvironmentSchema>;
export type PythonApiEnvironment = z.infer<typeof PythonApiEnvironmentSchema>;
export type DocumentParserEnvironment = z.infer<typeof DocumentParserEnvironmentSchema>;
export type FrontendEnvironment = z.infer<typeof FrontendEnvironmentSchema>;
export type DockerEnvironment = z.infer<typeof DockerEnvironmentSchema>;

// Environment configurations for different modes
export const EnvironmentConfigs = {
  development: {
    nodeApi: {
      NODE_ENV: "development" as const,
      ENVIRONMENT: "dev" as const,
      AWS_ENDPOINT_URL: "http://localhost:4566",
      LOCALSTACK_HOST: "localhost",
      LOG_LEVEL: "debug" as const,
      LOG_FORMAT: "dev" as const,
      PYTHON_API_URL: "http://localhost:8002",
    },
    pythonApi: {
      ENVIRONMENT: "dev" as const,
      AWS_ENDPOINT_URL: "http://localhost:4566",
      S3_ENDPOINT_URL: "http://localhost:4566",
      INTERNAL_API_URL_BASE: "http://localhost:3001",
    },
    documentParser: {
      ENVIRONMENT: "dev" as const,
      AWS_ENDPOINT_URL: "http://localhost:4566",
      S3_ENDPOINT_URL: "http://localhost:4566",
      INTERNAL_API_BASE_URL: "http://localhost:3001",
    },
    frontend: {
      VITE_ENABLE_SETTINGS: true,
      VITE_API_URL: "http://localhost:3000",
    },
  },
  
  production: {
    nodeApi: {
      NODE_ENV: "production" as const,
      ENVIRONMENT: "production" as const,
      LOG_LEVEL: "info" as const,
      LOG_FORMAT: "json" as const,
    },
    pythonApi: {
      ENVIRONMENT: "production" as const,
    },
    documentParser: {
      ENVIRONMENT: "production" as const,
    },
    frontend: {
      VITE_ENABLE_SETTINGS: false,
    },
  },
  
  test: {
    nodeApi: {
      NODE_ENV: "test" as const,
      ENVIRONMENT: "test" as const,
      AWS_ENDPOINT_URL: "http://localhost:4566",
      LOG_LEVEL: "warn" as const,
      PYTHON_API_URL: "http://localhost:18000",
    },
    pythonApi: {
      ENVIRONMENT: "test" as const,
      AWS_ENDPOINT_URL: "http://localhost:4566",
      S3_ENDPOINT_URL: "http://localhost:4566",
    },
    documentParser: {
      ENVIRONMENT: "test" as const,
      AWS_ENDPOINT_URL: "http://localhost:4566",
      S3_ENDPOINT_URL: "http://localhost:4566",
    },
  },

  docker: {
    localstack: {
      SERVICES: "dynamodb,s3,batch",
      DEBUG: 1,
      DEFAULT_REGION: "ap-northeast-1",
      AWS_DEFAULT_REGION: "ap-northeast-1",
      AWS_ACCESS_KEY_ID: "test",
      AWS_SECRET_ACCESS_KEY: "test",
      PERSISTENCE: 0,
    },
    nodeApi: {
      AWS_ENDPOINT_URL: "http://localstack:4566",
      PYTHON_API_URL: "http://python-api:8000",
    },
    pythonApi: {
      AWS_ENDPOINT_URL: "http://localstack:4566",
      S3_ENDPOINT_URL: "http://localstack:4566",
    },
    documentParser: {
      AWS_ENDPOINT_URL: "http://localstack:4566",
      S3_ENDPOINT_URL: "http://localstack:4566",
    },
    frontend: {
      VITE_API_URL: "http://localhost:3000",
    },
  },
} as const;

// Schema exports
export {
  BaseEnvironmentSchema,
  NodeApiEnvironmentSchema,
  PythonApiEnvironmentSchema,
  DocumentParserEnvironmentSchema,
  FrontendEnvironmentSchema,
  DockerEnvironmentSchema,
};