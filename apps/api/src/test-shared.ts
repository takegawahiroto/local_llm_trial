import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { tmpdir } from "node:os";

import { drizzle } from "drizzle-orm/pglite";
import { PGlite } from "@electric-sql/pglite";

import { onTestFinished } from "vitest";

import { createRequire } from "node:module";
const { pushSchema } = createRequire(import.meta.url)("drizzle-kit/api");

import type { DIContainer } from "./shared";
import * as schema from "./schemas";
import { registerDrizzlePgTransactionManager } from "./shared/transaction/drizzle-pg";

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
 * テスト用のpdfファイル作成
 */
export const createTestPdfFile = (filePath: string, content?: string) => {
  mkdirSync(dirname(filePath), { recursive: true });

  if (content) {
    writeFileSync(filePath, content);
  } else if (filePath.endsWith(".pdf")) {
    // 簡単なPDFヘッダーでfile-typeの検出を可能にする
    const pdfHeader = Buffer.from([
      0x25,
      0x50,
      0x44,
      0x46,
      0x2d,
      0x31,
      0x2e,
      0x34, // %PDF-1.4
      0x0a,
      0x25,
      0xc4,
      0xe5,
      0xf2,
      0xe5,
      0xeb,
      0xa7,
      0xf3,
      0xa0,
      0xd0,
      0xc4,
      0xc6,
      0x0a,
      // 簡単なPDFコンテンツ
      ...Buffer.from(
        "1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj 2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj 3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 612 792]>>endobj xref 0 4 0000000000 65535 f 0000000010 00000 n 0000000053 00000 n 0000000107 00000 n trailer<</Size 4/Root 1 0 R>>startxref 171 %%EOF",
      ),
    ]);
    writeFileSync(filePath, pdfHeader);
  } else {
    writeFileSync(filePath, "dummy file content");
  }
};
