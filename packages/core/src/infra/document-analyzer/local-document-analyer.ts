import { spawn } from "node:child_process";
import type { DocumentAnalysisQueue } from "../../usecase/ports/index.js";
import { join } from "node:path";

/**
 * Local implementation of the DocumentAnalysisQueue interface.
 */
export class LocalDocumentAnalysisQueue implements DocumentAnalysisQueue {
  async enqueue(documentId: string, filePath: string): Promise<void> {
    const args = JSON.stringify({
      document_id: documentId,
      pdf_s3_uri: filePath,
      output_s3_uri: new URL(".", filePath).toString(),
    });
    const cwd = join(import.meta.dirname, "..", "..", "..", "..", "..", "apps", "document-parser");
    const proc = spawn("npm", ["run", "start", "--", args], {
      cwd,
      env: { ...process.env },
      stdio: "inherit",
    });

    proc.on("close", (code) => {
      if (code === 0) {
        console.log(`Document parser completed successfully for ${documentId}`);
      } else {
        console.error(`Document parser failed for ${documentId} with code ${code}`);
      }
    });
    proc.on("error", (err) => {
      console.error(`Failed to start document parser for ${documentId}:`, err);
    });
  }
}
