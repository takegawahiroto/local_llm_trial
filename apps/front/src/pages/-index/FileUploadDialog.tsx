import { Loader, Trash2, Upload } from "lucide-react";
import { useState } from "react";
import type { FileRejection } from "react-dropzone";
import { useDropzone } from "react-dropzone";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { useUploadDocument } from "@/pages/-index/hooks/useUploadDocument";
import type { DocumentSummary } from "@/types";
import { getPdfPageCount } from "@/utils/pdfUtils";

interface FileUploadDialogProps {
  onUploadSuccess: (newDoc: DocumentSummary) => void;
}

const MAX_LENGTH = 50;
const MAX_PAGES = 200;

const FileUploadDialog = ({ onUploadSuccess }: FileUploadDialogProps) => {
  const [isOpen, setIsOpen] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [title, setTitle] = useState<string>("");
  const [errorMessage, setErrorMessage] = useState<string>("");

  const isTitleValid = title.length <= MAX_LENGTH;

  const { uploadDocument, isUploading, error } = useUploadDocument();

  const { getRootProps, getInputProps, open } = useDropzone({
    noClick: true,
    accept: { "application/pdf": [] },
    onDrop: async (acceptedFiles: File[], rejectedFiles: FileRejection[]) => {
      setErrorMessage("");
      if (acceptedFiles.length + rejectedFiles.length > 1) {
        setErrorMessage("ファイルは一つのみ選択可能です");
        setFile(null);
        return;
      }
      if (rejectedFiles.length > 0) {
        setErrorMessage("PDFファイルのみアップロードできます");
        setFile(null);
        return;
      }
      if (acceptedFiles.length === 1) {
        const selectedFile = acceptedFiles[0];
        const pageCount = await getPdfPageCount(selectedFile);
        if (pageCount === null) {
          setErrorMessage("PDFのページ数を取得できませんでした");
          setFile(null);
          return;
        }
        if (pageCount > MAX_PAGES) {
          setErrorMessage(`PDFのページ数は最大${MAX_PAGES}枚までです（現在: ${pageCount}枚）`);
          setFile(null);
          return;
        }

        setFile(selectedFile);
      }
    },
  });

  const handleCloseDialog = () => {
    setFile(null);
    setErrorMessage("");
    setTitle("");
    setIsOpen(false);
  };

  const handleUpload = async () => {
    if (file && title.trim()) {
      const newDoc = await uploadDocument(file, title);
      if (newDoc) {
        onUploadSuccess(newDoc);
      }
      handleCloseDialog();
    }
  };

  return (
    <Dialog open={isOpen} onOpenChange={(open) => (open ? setIsOpen(true) : handleCloseDialog())}>
      <DialogTrigger asChild>
        <Button variant="outline" className="gap-2 shadow-md" onClick={() => setIsOpen(true)}>
          <Upload className="h-6 w-6" />
          資料をアップロード
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-[80vw] sm:max-h-[80vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>資料をアップロード</DialogTitle>
          <DialogDescription className="text-gray-500">
            ※PDFファイルは最大200枚までアップロード可能です
          </DialogDescription>
        </DialogHeader>
        <div className="mb-4">
          <label htmlFor="title" className="block text-m font-medium text-gray-700">
            タイトル
          </label>
          <Input
            id="title"
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            className="mt-1 px-4 duration-300 ease-in-out"
            placeholder="タイトルを入力してください"
          />
          {!isTitleValid && (
            <span className="text-red-500 text-xs ml-2">※50文字以内で入力してください</span>
          )}
        </div>
        {file ? (
          <div className="p-4 bg-gray-100 rounded border border-gray-300">
            <div className="flex items-center justify-between">
              <p>{file.name}</p>
              <Button variant="destructive" size="sm" onClick={() => setFile(null)}>
                <Trash2 className="mr-2 h-4 w-4" /> 削除
              </Button>
            </div>
          </div>
        ) : (
          <div
            {...getRootProps({ className: "dropzone" })}
            className="p-4 bg-gray-50 rounded border border-dashed border-gray-400 text-center"
          >
            <Input {...getInputProps()} />
            <DialogDescription className="mb-3 leading-normal">
              ここにPDFファイルをドラッグ＆ドロップ
              <br />
              または
            </DialogDescription>
            <Button variant="outline" onClick={open}>
              ファイルを選択
            </Button>
            {errorMessage && <p className="text-red-500 mt-3">{errorMessage}</p>}
          </div>
        )}
        <div className="flex justify-end mt-4">
          <Button variant="outline" onClick={handleCloseDialog} className="mr-2">
            キャンセル
          </Button>
          <Button
            variant="primary"
            disabled={!file || title.trim() === "" || isUploading}
            onClick={handleUpload}
          >
            {isUploading ? (
              <>
                <Loader className="animate-spin h-5 w-5 mr-2" />
                アップロード
              </>
            ) : (
              "アップロード"
            )}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
};

export default FileUploadDialog;
