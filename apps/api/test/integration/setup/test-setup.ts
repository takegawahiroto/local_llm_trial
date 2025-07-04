/** biome-ignore-all lint/suspicious/noExplicitAny: 異常データテストのために必要 */

import {
  CreateBucketCommand,
  DeleteBucketCommand,
  DeleteObjectsCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { createWriteStream, mkdtempSync } from "node:fs";
import fs from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { registerUserAuthInfo } from "@repo/basic-auth";
import { basicAuthInfoTable } from "@repo/basic-auth/infra/db-dynamodb";
import {
  getOrCreateChatSession,
  updateAnalysisResult,
  uploadDocument,
  upsertUser,
} from "@repo/core";
import { MockAIChatModule } from "@repo/core/infra/ports/ai-module/mock-ai-module";
import { MockTextCorrectionPort } from "@repo/core/infra/ports/text-correction/mock-text-correction";
import { ChatMessageTable, ChatSessionTable, DocumentTable, UserTable } from "@repo/core/schema";
import { bindPartial } from "@repo/shared";
import PDFDocument from "pdfkit";
import { MockDocumentAnalysisQueue } from "@repo/core/infra/ports/document-analyzer/mock-document-analyzer";
import { type App, createApp } from "../../../src/app.js";
import { createLocalEnvDependencies } from "../../../src/config.js";

// テスト専用S3バケット設定
export const testS3Buckets = {
  documents: "test-integration-documents",
  images: "test-integration-images",
  textCache: "test-integration-text-cache",
};

// テスト専用DynamoDBテーブル設定（一意性のためランダム接尾辞付き）
function generateTestTableNames() {
  const suffix = Math.random().toString(36).substring(2, 8);
  return {
    user: `real-data-test-user-${suffix}`,
    document: `real-data-test-document-${suffix}`,
    chatSession: `real-data-test-chat-session-${suffix}`,
    chatMessage: `real-data-test-chat-message-${suffix}`,
    basicAuthInfo: `real-data-test-basic-auth-info-${suffix}`,
  };
}

// テストデータ設定
export const testData = {
  documentId: "test-document-with-real-data",
  userId: "test-user-real-data",
  adminUserId: "admin-user-real-data",
  sessionId: null as string | null,
};

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

// LocalStack S3クライアント作成
export function createTestS3Client() {
  return new S3Client({
    region: "ap-northeast-1",
    endpoint: "http://localhost:4566",
    credentials: {
      accessKeyId: "test",
      secretAccessKey: "test",
    },
    forcePathStyle: true,
  });
}

// LocalStack健康確認
export async function waitForLocalStack() {
  console.log("⏳ Waiting for LocalStack to be ready...");
  let retries = 30;
  while (retries > 0) {
    try {
      const response = await fetch("http://localhost:4566/_localstack/health");
      if (response.ok) {
        console.log("✅ LocalStack is ready");
        return;
      }
    } catch {
      // Continue waiting
    }
    await new Promise((resolve) => setTimeout(resolve, 1000));
    retries--;
  }
  throw new Error("LocalStack did not become ready in time");
}

// テスト専用S3バケット作成
export async function createTestS3Buckets() {
  const s3Client = createTestS3Client();

  console.log("📦 Creating test S3 buckets...");
  for (const [key, bucketName] of Object.entries(testS3Buckets)) {
    try {
      await s3Client.send(
        new CreateBucketCommand({
          Bucket: bucketName,
          CreateBucketConfiguration: {
            LocationConstraint: "ap-northeast-1",
          },
        }),
      );
      console.log(`✅ Created S3 bucket: ${bucketName}`);
    } catch (error: any) {
      if (error.name === "BucketAlreadyExists" || error.name === "BucketAlreadyOwnedByYou") {
        console.log(`S3 bucket ${bucketName} already exists`);
      } else {
        throw error;
      }
    }
  }
}

// 実テストファイルをS3にアップロード（実際のdocumentIdを使用）
export async function uploadTestFilesToS3(actualDocumentId: string) {
  const s3Client = createTestS3Client();

  console.log("📤 Uploading test files to S3...");
  console.log(`Using document ID: ${actualDocumentId}`);

  // PDFファイルアップロード
  const pdfPath = join(__dirname, "../../data/document_2025-07-04T01-00-01-849Z.pdf");
  try {
    const pdfBuffer = await fs.readFile(pdfPath);
    await s3Client.send(
      new PutObjectCommand({
        Bucket: testS3Buckets.documents,
        Key: `documents/${actualDocumentId}/document_2025-07-04T01-00-01-849Z.pdf`,
        Body: pdfBuffer,
        ContentType: "application/pdf",
      }),
    );
    console.log("✅ Uploaded PDF to S3");
  } catch (error) {
    console.warn(`! Could not upload PDF: ${error}`);
  }

  // 画像ファイルアップロード
  const imagePath = join(__dirname, "../../data/images/document_2025-07-04T01-00-01-849Z/1.jpg");
  try {
    const imageBuffer = await fs.readFile(imagePath);
    const imageS3Key = `documents/${actualDocumentId}/images/document_2025-07-04T01-00-01-849Z/1.jpg`;
    await s3Client.send(
      new PutObjectCommand({
        Bucket: testS3Buckets.documents, // 同じdocumentsバケットを使用
        Key: imageS3Key,
        Body: imageBuffer,
        ContentType: "image/jpeg",
      }),
    );
    console.log(`✅ Uploaded image to S3: ${testS3Buckets.documents}/${imageS3Key}`);
  } catch (error) {
    console.warn(`! Could not upload image: ${error}`);
  }
}

// 解析済みドキュメントデータをDynamoDBに投入
export async function insertAnalyzedDocumentData(allDeps: any, actualDocumentId: string) {
  console.log("💾 Inserting analyzed document data...");

  // 解析結果データ読み込み
  const analysisResultPath = join(__dirname, "../../data/document_upload_result.json");
  try {
    const analysisResultData = JSON.parse(await fs.readFile(analysisResultPath, "utf-8"));

    // updateAnalysisResultを使って解析結果を更新
    await bindPartial(
      updateAnalysisResult,
      allDeps,
    )({
      input: {
        documentId: actualDocumentId,
        result: {
          status: "COMPLETED",
          imageBasePath: `s3://${testS3Buckets.documents}/documents/${actualDocumentId}/images`,
          outputJsonPath: `s3://${testS3Buckets.documents}/analysis-output/${actualDocumentId}`,
          summary:
            analysisResultData.document_reader_result?.document_knowhow_plain?.knowhow_items?.[0]
              ?.content || "Test document analysis summary",
          documentReaderResult: analysisResultData.document_reader_result,
          dialoguePlan: analysisResultData.dialogue_plan,
        },
      },
    });

    console.log("✅ Inserted analyzed document data");
  } catch (error) {
    console.warn(`! Could not insert analysis data: ${error}`);
  }
}

// テストユーザー作成
export async function createTestUsers(allDeps: any) {
  console.log("👤 Creating test users...");

  try {
    const upsertUserUseCase = bindPartial(upsertUser, allDeps);

    // テストユーザー作成
    await upsertUserUseCase({
      input: {
        id: testData.userId,
        name: "Real Data Test User",
        department: "Real Data Test Department",
      },
    });

    // 管理者ユーザー作成
    await upsertUserUseCase({
      input: {
        id: testData.adminUserId,
        name: "Real Data Admin User",
        department: "Real Data Admin Department",
      },
    });

    // 認証情報登録
    const registerUserAuthInfoUseCase = bindPartial(registerUserAuthInfo, allDeps);

    await registerUserAuthInfoUseCase({
      input: {
        userId: testData.userId,
        username: "real-data-user",
        password: "real-data-password",
      },
    });

    await registerUserAuthInfoUseCase({
      input: {
        userId: testData.adminUserId,
        username: "real-data-admin",
        password: "real-data-admin-password",
      },
    });

    console.log("✅ Created test users");
  } catch (error) {
    console.warn(`! Could not create test users: ${error}`);
  }
}

// 実テストデータの完全初期化
export async function initializeRealTestData(allDeps: any, actualDocumentId: string) {
  await uploadTestFilesToS3(actualDocumentId);
  await insertAnalyzedDocumentData(allDeps, actualDocumentId);
  await createTestUsers(allDeps);
}

// テスト専用S3バケットクリーンアップ
export async function cleanupTestS3Buckets() {
  const s3Client = createTestS3Client();

  console.log("🧹 Cleaning up test S3 buckets...");
  for (const bucketName of Object.values(testS3Buckets)) {
    try {
      // バケット内オブジェクト一覧取得
      const objects = await s3Client.send(
        new ListObjectsV2Command({
          Bucket: bucketName,
        }),
      );

      // オブジェクトが存在する場合は削除
      if (objects.Contents && objects.Contents.length > 0) {
        await s3Client.send(
          new DeleteObjectsCommand({
            Bucket: bucketName,
            Delete: {
              Objects: objects.Contents.map((obj) => ({ Key: obj.Key })),
            },
          }),
        );
      }

      // バケット削除
      await s3Client.send(new DeleteBucketCommand({ Bucket: bucketName }));
      console.log(`✅ Cleaned up S3 bucket: ${bucketName}`);
    } catch (error) {
      console.warn(`! Could not cleanup bucket ${bucketName}: ${error}`);
    }
  }
}

// テスト用PDF作成ヘルパー
export async function createTestPDF(): Promise<string> {
  const tempDir = mkdtempSync(`${tmpdir()}/real-data-test-`);
  const filePath = `${tempDir}/test-document.pdf`;

  await new Promise<void>((resolve, reject) => {
    const doc = new PDFDocument();
    const stream = createWriteStream(filePath);
    doc.pipe(stream);
    doc.fontSize(25).text("Real Data Test PDF", { align: "center" });
    doc.moveDown();
    doc.fontSize(16).text("This is a test PDF for real data integration tests.", {
      align: "left",
      indent: 20,
      height: 100,
      lineGap: 10,
    });
    stream.on("finish", () => resolve());
    stream.on("error", reject);
    doc.end();
  });

  return filePath;
}

// 共通テストセットアップ
export async function setupIntegrationTest() {
  console.log("🚀 Setting up real data integration tests...");

  // LocalStack健康確認
  await waitForLocalStack();

  // テスト専用S3バケット作成
  await createTestS3Buckets();

  // 一意のテーブル名生成
  const testDynamoTables = generateTestTableNames();

  // テスト用アプリケーション設定作成
  const { config, deps, diContainer, resolveAll } = await createLocalEnvDependencies({
    dynamoDBTableNames: testDynamoTables,
    basicAuthTableName: testDynamoTables.basicAuthInfo,
    // S3設定をテスト用にオーバーライド
    documentStorage: {
      bucketName: testS3Buckets.documents,
      prefix: "documents/",
    },
    textCorrection: {
      type: "azure-openai" as const,
      azureOpenAIEndpoint: "https://dummy.openai.azure.com/",
      azureOpenAIModel: "gpt-4o",
      azureOpenAIApiKey: "dummy-key",
      azureOpenAIApiVersion: "2024-02-01",
      cacheBucketName: testS3Buckets.textCache,
      cachePrefix: "text-correction-cache/",
    },
    aiModule: {
      baseUrl: "http://dummy-ai-module/",
      azureOpenAIEndpoint: "https://dummy.openai.azure.com/",
      azureOpenAIApiVersion: "2024-02-01",
      azureOpenAIModelGPT4O: "gpt-4o",
      azureOpenAIModelGPT4OMini: "gpt-4o-mini",
      azureOpenAIModelGPT41: "gpt-4-turbo",
      awsBedrockRegion: "us-east-1",
      awsBedrockModelId: "anthropic.claude-3-sonnet-20240229-v1:0",
      sessionS3Bucket: testS3Buckets.images,
    },
  });

  // DynamoDBテーブル作成
  const deleteTables: (() => Promise<void>)[] = [];
  for (const [name, schema] of Object.entries({
    [config.dynamodbTableNames.user]: UserTable,
    [config.dynamodbTableNames.chatSession]: ChatSessionTable,
    [config.dynamodbTableNames.chatMessage]: ChatMessageTable,
    [config.dynamodbTableNames.document]: DocumentTable,
    [config.dynamodbTableNames.basicAuthInfo]: basicAuthInfoTable,
  })) {
    deleteTables.push(
      await schema.createTestTable(await diContainer.resolve(deps.dynamodbDocClient), name),
    );
  }

  // モックサービス設定
  diContainer.overrideValue(deps.aiModulePort, new MockAIChatModule());
  diContainer.overrideValue(deps.documentAnalysisQueue, new MockDocumentAnalysisQueue());
  diContainer.overrideValue(deps.textCorrectionPort, new MockTextCorrectionPort());

  const allDeps = await resolveAll();

  // ドキュメントアップロード（解析前データとして）
  const tempFilePath = await createTestPDF();
  try {
    testData.documentId = await bindPartial(
      uploadDocument,
      allDeps,
    )({
      input: {
        ownerId: testData.userId,
        tempLocalFilePath: tempFilePath,
        title: "Real Data Test Document",
      },
    });
  } finally {
    await fs.unlink(tempFilePath);
  }

  // 実テストデータ初期化
  await initializeRealTestData(allDeps, testData.documentId);

  // チャットセッション作成
  testData.sessionId = await bindPartial(
    getOrCreateChatSession,
    allDeps,
  )({
    input: {
      documentId: testData.documentId,
      userId: testData.userId,
    },
  });

  // テストアプリ作成
  const testApp = await createApp(allDeps, {
    apiKey: "dummy-api-key",
    region: "dummy-region",
  });

  console.log(`✅ Test setup completed. Document ID: ${testData.documentId}`);

  return { testApp, deleteTables };
}

// 共通テストクリーンアップ
export async function cleanupIntegrationTest(deleteTables: (() => Promise<void>)[]) {
  console.log("🧹 Cleaning up test resources...");

  // DynamoDBテーブル削除
  if (deleteTables) {
    for (const deleteTable of deleteTables) {
      await deleteTable();
    }
  }

  // S3バケットクリーンアップ
  await cleanupTestS3Buckets();

  console.log("✅ Test cleanup completed");
}

// 認証付きテストクライアント用ヘルパー
export const authHeader = "Basic cmVhbC1kYXRhLXVzZXI6cmVhbC1kYXRhLXBhc3N3b3Jk"; // real-data-user:real-data-password

export const getAuthenticatedClient = async (app: App) => {
  const { testClient } = await import("hono/testing");
  return testClient(app, undefined, undefined, { headers: { Authorization: authHeader } });
};