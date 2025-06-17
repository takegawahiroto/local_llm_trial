import { createWriteStream, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { tmpdir } from "node:os";

import { drizzle } from "drizzle-orm/pglite";
import { PGlite } from "@electric-sql/pglite";

import { onTestFinished } from "vitest";

import PDFDocument from "pdfkit";

import { createRequire } from "node:module";
const { pushSchema } = createRequire(import.meta.url)("drizzle-kit/api");

import type { DIContainer } from "./shared";
import * as schema from "./schemas";
import { registerDrizzlePgTransactionManager, drizzlePgTransactionManager } from "./shared/transaction/drizzle-pg";

/**
 * テスト用のPgLiteデータベースを初期化し、テーブルを作成
 */
export const setupPgLiteDb = async (container: DIContainer) => {
  const client = new PGlite();
  onTestFinished(() => {
    client.close();
  });

  const db = drizzle(client);

  // Drizzleスキーマから直接テーブル作成
  const result = await pushSchema(schema, db);
  await result.apply();

  registerDrizzlePgTransactionManager(container, db);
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
 * テスト内でトランザクション境界を設定してテストを実行するヘルパー関数
 * リファクタリング後はアプリケーション層でトランザクション境界を設定する必要があるため
 */
export const runInTransaction = async <T>(
  container: DIContainer,
  testFn: () => Promise<T>
): Promise<T> => {
  const txManager = await container.resolve(drizzlePgTransactionManager.token);
  return txManager.executeInTx(async () => {
    return await testFn();
  });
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
