import { createWriteStream, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname } from "node:path";
import { DIContainer } from "@repo/shared";
import PDFDocument from "pdfkit";
import { onTestFinished } from "vitest";

import { testConfig } from "../config.js";
import { registerCoreDependencies } from "../deps.js";
import { LocalDocumentStorage } from "../infra/ports/document-storage/local-document-storage.js";
import { createTestDynamoDBClient, setupTestDynamoDBTables } from "../test-utils.js";

/**
 * テスト用のDynamoDBデータベースを初期化し、テーブルを作成
 */
export const setupDbAndContainer = async () => {
  const container = new DIContainer();
  const docClient = await createTestDynamoDBClient();
  const config = await testConfig();

  const { deleteTables } = await setupTestDynamoDBTables(docClient, config.dynamoDBTableNames);
  onTestFinished(deleteTables);

  const tokens = registerCoreDependencies(container, config);
  container.overrideValue(tokens.documentStorage, new LocalDocumentStorage(createTempDir()));

  return {
    tokens: { ...tokens },
    container,
  };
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
export const createTestFile = async (
  filename: string,
  content?: string,
  enableAutoRemove?: boolean,
) => {
  const tempDir = mkdtempSync(`${tmpdir()}/test-file`);
  if (enableAutoRemove !== false) {
    onTestFinished(() => {
      try {
        rmSync(tempDir, { recursive: true, force: true });
      } catch {}
    });
  }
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
