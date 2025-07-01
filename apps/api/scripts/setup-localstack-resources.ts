#!/usr/bin/env node

import { DynamoDBClient, CreateTableCommand, DescribeTableCommand, CreateTableCommandInput } from "@aws-sdk/client-dynamodb";
import { S3Client, CreateBucketCommand, HeadBucketCommand } from "@aws-sdk/client-s3";
import { localEnvConfig } from "@repo/core/config";
import { DynamoDBTable } from "@repo/shared/infra/dynamodb";

process.env["NODE_ENV"] = process.env.NODE_ENV || "development";

const config = await localEnvConfig({
  azureOpenAiApiKey: "dummy-azure-openai-api-key"
});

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
  endpoint: config.dynamoDBEndpointUrl,
  credentials: {
    accessKeyId: "test",
    secretAccessKey: "test",
  },
});

const s3Client = new S3Client({
  region: "ap-northeast-1",
  endpoint: config.s3EndpointUrl,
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
      const response = await fetch(`http://${process.env.LOCALSTACK_HOST}/_localstack/health`);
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
    if (config.documentStorage.type === "s3") {
      await createBucketIfNotExists(config.documentStorage.bucketName);
    }
    if (config.textCorrection.type === "azure-openai") {
      await createBucketIfNotExists(config.textCorrection.cacheBucketName);
    }

    // Create DynamoDB tables
    console.log("🗄  Creating DynamoDB tables...");
    for (const [key, tableName] of Object.entries(config.dynamoDBTableNames)) {
      if (tableSchemas[key]) {
        await createTableIfNotExists(tableName, tableSchemas[key]);
      } else {
        console.warn(`!  No schema found for table key: ${key}`);
      }
    }

    console.log("🎉 LocalStack resources setup completed!");
    console.log("");
    console.log("📋 Created resources:");

  } catch (error) {
    console.error("❌ Failed to setup LocalStack resources:", error);
    process.exit(1);
  }
}

main();
