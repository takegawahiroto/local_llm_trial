#!/usr/bin/env node

import { DynamoDBClient, CreateTableCommand, DescribeTableCommand, CreateTableCommandInput } from "@aws-sdk/client-dynamodb";
import { S3Client, CreateBucketCommand, HeadBucketCommand } from "@aws-sdk/client-s3";
import { DynamoDBTable } from "@repo/shared/infra/dynamodb";

process.env["NODE_ENV"] = process.env.NODE_ENV || "development";

// Import configuration from config.ts
const { env } = await import("../src/config.js");

// Parse environment configuration
const LOCALSTACK_HOST = process.env.LOCALSTACK_HOST || "localhost:4566";
const S3_ENDPOINT_URL = `http://${LOCALSTACK_HOST}`;
const DYNAMODB_ENDPOINT_URL = `http://${LOCALSTACK_HOST}`;

// Get S3 configurations from env
const documentStorageConfig = env.DOCUMENT_STORAGE_S3_URI;
const textCorrectionConfig = env.TEXT_CORRECTION_CACHE_S3_URI;

// Get DynamoDB table names from env
const tableNames = env.DYNAMODB_TABLE_NAMES;

// Import table schemas from packages
const { UserTable, DocumentTable, ChatSessionTable, ChatMessageTable } = await import("@repo/core/schema");
const { basicAuthInfoTable } = await import("@repo/basic-auth/infra/db-dynamodb");

// Table schema mapping
const tableSchemas = {
  user: UserTable,
  document: DocumentTable,
  chatSession: ChatSessionTable,
  chatMessage: ChatMessageTable,
  basicAuthInfo: basicAuthInfoTable,
};

// Initialize AWS clients for LocalStack
const dynamodbClient = new DynamoDBClient({
  region: "ap-northeast-1",
  endpoint: DYNAMODB_ENDPOINT_URL,
  credentials: {
    accessKeyId: "test",
    secretAccessKey: "test",
  },
});

const s3Client = new S3Client({
  region: "ap-northeast-1",
  endpoint: S3_ENDPOINT_URL,
  credentials: {
    accessKeyId: "test",
    secretAccessKey: "test",
  },
  forcePathStyle: true,
});

// Helper functions
async function waitForLocalStack() {
  console.log("⏳ Waiting for LocalStack to be ready...");
  let retries = 30;
  while (retries > 0) {
    try {
      const response = await fetch(`http://${LOCALSTACK_HOST}/_localstack/health`);
      if (response.ok) {
        console.log("✅ LocalStack is ready");
        return;
      }
    } catch (error) {
      // Continue waiting
    }
    await new Promise(resolve => setTimeout(resolve, 1000));
    retries--;
  }
  throw new Error("LocalStack did not become ready in time");
}

async function createTableIfNotExists(tableName: string, schema: DynamoDBTable) {
  try {
    await dynamodbClient.send(new DescribeTableCommand({ TableName: tableName }));
    console.log(`Table ${tableName} already exists`);
  } catch (error) {
    if (error.name === "ResourceNotFoundException") {
      console.log(`Creating table ${tableName}...`);
      const createTableParams: CreateTableCommandInput = {
        TableName: tableName,
        BillingMode: "PAY_PER_REQUEST",
        ...schema.input,
      };
      await dynamodbClient.send(new CreateTableCommand(createTableParams));
      console.log(`✅ Created table ${tableName}`);
    } else {
      throw error;
    }
  }
}

async function createBucketIfNotExists(bucketName: string) {
  try {
    await s3Client.send(new HeadBucketCommand({ Bucket: bucketName }));
    console.log(`S3 bucket ${bucketName} already exists`);
  } catch (error) {
    if (error.name === "NotFound") {
      console.log(`Creating S3 bucket ${bucketName}...`);
      await s3Client.send(new CreateBucketCommand({
        Bucket: bucketName,
        CreateBucketConfiguration: {
          LocationConstraint: "ap-northeast-1",
        },
      }));
      console.log(`✅ Created S3 bucket ${bucketName}`);
    } else {
      throw error;
    }
  }
}

async function main() {
  try {
    console.log("🚀 Setting up LocalStack resources...");

    // Wait for LocalStack to be ready
    await waitForLocalStack();

    // Create S3 buckets
    console.log("📦 Creating S3 buckets...");
    if (documentStorageConfig) {
      await createBucketIfNotExists(documentStorageConfig.bucketName);
    }
    if (textCorrectionConfig && textCorrectionConfig.bucketName !== documentStorageConfig?.bucketName) {
      await createBucketIfNotExists(textCorrectionConfig.bucketName);
    }

    // Create DynamoDB tables
    console.log("🗄  Creating DynamoDB tables...");
    if (tableNames) {
      for (const [key, tableName] of Object.entries(tableNames)) {
        if (tableSchemas[key]) {
          await createTableIfNotExists(tableName, tableSchemas[key]);
        } else {
          console.warn(`!  No schema found for table key: ${key}`);
        }
      }
    } else {
      console.log("No table names configured, skipping DynamoDB table creation");
    }

    console.log("🎉 LocalStack resources setup completed!");
    console.log("");
    console.log("📋 Created resources:");

    if (documentStorageConfig) {
      console.log(`   📦 S3 bucket: ${documentStorageConfig.bucketName}`);
    }

    console.log("   🗄  DynamoDB tables:");
    if (tableNames) {
      for (const [key, tableName] of Object.entries(tableNames)) {
        console.log(`      - ${tableName} (${key})`);
      }
    }

    console.log("");
    console.log("🌐 LocalStack endpoints:");
    console.log(`   - DynamoDB: ${DYNAMODB_ENDPOINT_URL}`);
    console.log(`   - S3: ${S3_ENDPOINT_URL}`);

  } catch (error) {
    console.error("❌ Failed to setup LocalStack resources:", error);
    process.exit(1);
  }
}

main();
