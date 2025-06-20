/**
 * ファイル処理Port
 */
export interface DocumentMetadataExtractor {
  extractFileInfo(tempFilePath: string): Promise<{
    filename: string;
    fileSize: number;
    mimeType: string;
    pageCount?: number;
  }>;
}
