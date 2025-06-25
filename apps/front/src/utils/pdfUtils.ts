import * as pdfjsLib from "pdfjs-dist";
import pdfWorker from "pdfjs-dist/build/pdf.worker?worker";

pdfjsLib.GlobalWorkerOptions.workerPort = new pdfWorker();

/**
 * PDF のページ数を取得する関数
 * @param file - PDFファイル
 * @returns ページ数
 */
export async function getPdfPageCount(file: File): Promise<number | null> {
  try {
    const arrayBuffer = await file.arrayBuffer();
    const loadingTask = pdfjsLib.getDocument({ data: arrayBuffer });
    const pdf = await loadingTask.promise;

    return pdf.numPages;
  } catch (error) {
    console.error("PDFのページ数を取得できませんでした:", error);
    return null;
  }
}
