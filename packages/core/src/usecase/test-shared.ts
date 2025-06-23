import { createWriteStream, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname } from "node:path";
import type { DIContainer } from "@repo/shared";
import PDFDocument from "pdfkit";
import { onTestFinished } from "vitest";
import { providers } from "../deps.js";
import { testTableNames } from "#infra/db-dynamodb/__tests__/test-config.js";

/**
 * テスト用のPgLiteデータベースを初期化し、テーブルを作成
 */
export const setupDb = async (container: DIContainer) => {
  // import { createRequire } from "node:module";
  // import { PGlite } from "@electric-sql/pglite";
  // import { drizzle } from "drizzle-orm/pglite";
  // const { pushSchema } = createRequire(import.meta.url)("drizzle-kit/api");
  // import * as schema from "../infra/db-drizzle-pg/schemas";
  // const client = new PGlite();
  // onTestFinished(() => {
  //   client.close();
  // });
  //
  // const db = drizzle(client);
  //
  // // Drizzleスキーマから直接テーブル作成
  // const result = await pushSchema(schema, db);
  // await result.apply();
  //
  // providers.Transaction.drizzlePg(db, container);
  // providers.repositories.drizzlePg(container);
  // return db;

  const endpoint = process.env.AWS_ENDPOINT_URL || "http://localhost:4566";
  const region = process.env.AWS_DEFAULT_REGION || "us-east-1";

  const { DynamoDBClient } = await import("@aws-sdk/client-dynamodb");
  const { DynamoDBDocumentClient } = await import("@aws-sdk/lib-dynamodb");
  const client = new DynamoDBClient({
    endpoint,
    region,
    credentials: {
      accessKeyId: process.env.AWS_ACCESS_KEY_ID || "test",
      secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY || "test",
    },
    // LocalStackではSSLを無効にする
    ...(endpoint.includes("localhost") && {
      forcePathStyle: true,
      tls: false,
    }),
  });

  const db = DynamoDBDocumentClient.from(client);
  await providers.transaction.dynamodb(db, container);

  // テストごとにユニークなテーブル名を生成（ランダムサフィックス付き）
  const testId = Math.random().toString(36).substring(2, 8);
  const uniqueTableNames = {
    chatMessage: `${testTableNames.chatMessages}-${testId}`,
    chatSession: `${testTableNames.chatSessions}-${testId}`,
    user: `${testTableNames.users}-${testId}`,
    document: `${testTableNames.documents}-${testId}`,
    basicAuthInfo: `dev-basic-auth-info-${testId}`,
  };

  providers.repositories.dynamodb(container, uniqueTableNames);

  // ユニークなテーブルを作成（最適化済み構造）
  const { createTable } = await import("#infra/db-dynamodb/__tests__/test-config.js");
  await createTable(client, uniqueTableNames.user, "userId", "SK");
  
  // Documents テーブル（最適化版）
  await createTable(client, uniqueTableNames.document, "id", "SK", [
    {
      indexName: "OwnerDocumentsIndex",
      pkName: "ownerId",
      skName: "uploadedAt",
    },
  ]);
  
  // Chat Sessions テーブル（最適化版）
  await createTable(client, uniqueTableNames.chatSession, "id", "SK", [
    {
      indexName: "UserSessionsIndex",
      pkName: "userId",
      skName: "lastUpdatedAt",
    },
    {
      indexName: "UserDocumentSessionsIndex",
      pkName: "userId#documentId",
      skName: "lastUpdatedAt",
    },
  ]);
  
  await createTable(client, uniqueTableNames.chatMessage, "sessionId", "SK");

  // テスト終了時にテーブルを削除
  onTestFinished(async () => {
    try {
      const { DeleteTableCommand } = await import("@aws-sdk/client-dynamodb");
      await client.send(new DeleteTableCommand({ TableName: uniqueTableNames.user }));
      await client.send(new DeleteTableCommand({ TableName: uniqueTableNames.document }));
      await client.send(new DeleteTableCommand({ TableName: uniqueTableNames.chatSession }));
      await client.send(new DeleteTableCommand({ TableName: uniqueTableNames.chatMessage }));
    } catch (error) {
      console.warn("Failed to cleanup test tables:", error);
    }
  });

  return db;
};

/**
 * テスト用の一時ディレクトリを作成
 * テスト終了時に自動的に削除される
 */
export const createTempDir = () => {
  const tempDir = mkdtempSync(`${tmpdir()}/test-`);
  onTestFinished(() => {
    try {
      rmSync(tempDir, { recursive: true, force: true });
    } catch {}
  });
  return tempDir;
};

/**
 * テスト用のファイル作成
 *
 * @param filename - 作成するファイル名
 * @param content - ファイルに書き込む内容。省略時はPDFヘッダーを含むダミーPDFを作成
 */
export const createTestFile = async (filename: string, content?: string) => {
  const tempDir = mkdtempSync(`${tmpdir()}/test-file`);
  onTestFinished(() => {
    try {
      rmSync(tempDir, { recursive: true, force: true });
    } catch {}
  });
  const filePath = `${tempDir}/${filename}`;

  mkdirSync(dirname(filePath), { recursive: true });

  if (content) {
    writeFileSync(filePath, content);
  } else if (filePath.endsWith(".pdf")) {
    await new Promise((resolve, reject) => {
      const doc = new PDFDocument();
      const strem = createWriteStream(filePath);
      doc.pipe(strem);
      doc.fontSize(25).text("ダミーPDFファイル", {
        align: "center",
      });
      doc.moveDown();
      doc.fontSize(16).text("これは Node.js と pdfkit ライブラリで生成されました。", {
        align: "left",
        indent: 20,
        height: 100,
        lineGap: 10,
      });
      strem.on("finish", () => {
        resolve(filePath);
      });
      strem.on("error", (err) => {
        reject(err);
      });

      doc.end();
    });
  } else {
    writeFileSync(filePath, "dummy file content");
  }
  return filePath;
};
