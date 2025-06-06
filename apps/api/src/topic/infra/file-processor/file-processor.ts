import * as fs from "node:fs/promises";
import * as path from "node:path";
import { fileTypeFromFile } from "file-type";
import * as pdfjsLib from "pdfjs-dist/legacy/build/pdf.mjs";
import type { FileProcessor } from "../../usecase/document-upload-usecase";

export class FileProcessorImpl implements FileProcessor {
  async extractFileInfo(tempFilePath: string): Promise<{
    filename: string;
    fileSize: number;
    mimeType: string;
    pageCount?: number;
  }> {
    // ファイルの存在確認
    const stats = await fs.stat(tempFilePath);
    if (!stats.isFile()) {
      throw new Error(`File not found: ${tempFilePath}`);
    }

    // ファイル情報取得
    const filename = path.basename(tempFilePath);
    const fileSize = stats.size;

    // MIMEタイプ検出
    const fileType = await fileTypeFromFile(tempFilePath);
    const mimeType = fileType?.mime || "application/octet-stream";

    // PDFの場合はページ数を取得
    let pageCount: number | undefined;
    if (mimeType === "application/pdf") {
      try {
        pageCount = await this.extractPdfPageCount(tempFilePath);
      } catch (error) {
        console.warn(`Failed to extract PDF page count: ${error}`);
        // ページ数取得に失敗してもファイル処理は続行
      }
    }

    return {
      filename,
      fileSize,
      mimeType,
      pageCount,
    };
  }

  private async extractPdfPageCount(filePath: string): Promise<number> {
    const data = await fs.readFile(filePath);
    const uint8Array = new Uint8Array(data);

    const loadingTask = pdfjsLib.getDocument({
      data: uint8Array,
      verbosity: 0, // ログ出力を抑制
    });

    const pdf = await loadingTask.promise;
    const pageCount = pdf.numPages;

    // PDFドキュメントを適切にクリーンアップ
    await pdf.destroy();

    return pageCount;
  }
}
