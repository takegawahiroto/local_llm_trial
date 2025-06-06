import { type UserId, UserId as UserIdFactory } from "@api/user/domain/model";
import { z } from "zod";
import { DocumentDomainError } from "./error";
import { type TopicId, TopicId as TopicIdFactory } from "./topic-model";

const ErrCodes = DocumentDomainError.codes;

/**
 * UserIdのカスタムZodスキーマ
 */
const userIdZodSchema = z
  .string()
  .min(1)
  .transform((val) => UserIdFactory.fromString(val));

/**
 * TopicIdのカスタムZodスキーマ
 */
const topicIdZodSchema = z
  .string()
  .min(1)
  .transform((val) => TopicIdFactory.fromString(val));

/**
 * ドキュメントID値オブジェクト
 */
export type DocumentId = z.infer<typeof documentIdSchema>;

declare const documentIdBrand: unique symbol;

const documentIdSchema = z
  .string()
  .min(1, "Document ID cannot be empty")
  .brand<typeof documentIdBrand>();

/**
 * DocumentId値オブジェクトに関する操作とユーティリティ
 */
export const DocumentId = {
  /**
   * 文字列からバリデーション付きでDocumentIdを作成
   */
  fromString: (id: string): DocumentId => {
    const validation = documentIdSchema.safeParse(id);
    if (!validation.success) {
      throw new DocumentDomainError(validation.error.message, ErrCodes.ModelValidationError);
    }
    return validation.data;
  },
};

/**
 * ドキュメント解析結果のUnion型
 */
export type DocumentAnalysisResult =
  | { status: "PENDING" | "PROCESSING" }
  | { status: "COMPLETED"; outputPath: string; summary: string; title: string }
  | { status: "FAILED"; errorMessage: string; retryCount?: number };

/**
 * ドキュメントモデル
 */
export type DocumentModel = Readonly<z.infer<typeof documentModelSchema>>;

/**
 * DocumentModel作成用の入力型
 */
export type DocumentModelInput = z.input<typeof documentModelSchema>;

declare const documentModelBrand: unique symbol;

const documentModelSchema = z
  .object({
    id: documentIdSchema,
    ownerId: userIdZodSchema,
    topicId: topicIdZodSchema,
    filename: z.string().min(1, "Filename is required"),
    filePath: z.string().min(1, "File path is required"),
    fileSize: z
      .number()
      .int()
      .min(1, "File size must be positive")
      .max(50 * 1024 * 1024, "File size must be 50MB or less"),
    mimeType: z.enum(["application/pdf"], {
      errorMap: () => ({ message: "Only PDF files are supported" }),
    }),
    analysisResult: z
      .union([
        z.object({ status: z.enum(["PENDING", "PROCESSING"]) }),
        z.object({ 
          status: z.literal("COMPLETED"), 
          outputPath: z.string().min(1),
          summary: z.string().min(1),
          title: z.string().min(1)
        }),
        z.object({
          status: z.literal("FAILED"),
          errorMessage: z.string().min(1),
          retryCount: z.number().int().min(0).optional(),
        }),
      ])
      .optional(),
  })
  .brand<typeof documentModelBrand>();

/**
 * DocumentModelに関する操作とユーティリティ
 */
export const DocumentModel = {
  /**
   * バリデーション付きでプレーンオブジェクトからDocumentModelを作成
   */
  fromObject: (input: DocumentModelInput): DocumentModel => {
    const validation = documentModelSchema.safeParse(input);
    if (!validation.success) {
      // 特定のバリデーションエラーを確認して適切なエラーコードを設定
      const issues = validation.error.issues;
      for (const issue of issues) {
        if (issue.path.includes("fileSize") && issue.code === "too_big") {
          throw new DocumentDomainError(
            `File size ${input.fileSize} bytes exceeds limit of ${50 * 1024 * 1024} bytes`,
            ErrCodes.FileSizeExceeded
          );
        }
        if (issue.path.includes("mimeType") && issue.code === "invalid_enum_value") {
          throw new DocumentDomainError(
            `Unsupported file type: ${input.mimeType}. Only PDF files are supported.`,
            ErrCodes.UnsupportedFileType
          );
        }
      }
      // その他のバリデーションエラー
      throw new DocumentDomainError(validation.error.message, ErrCodes.ModelValidationError);
    }
    return validation.data;
  },

  /**
   * 自動生成IDで新しいDocumentModelを作成
   */
  create: (
    input: Omit<DocumentModelInput, "id" | "analysisResult">,
  ): DocumentModel => {
    const documentData = {
      ...input,
      id: crypto.randomUUID(),
      analysisResult: { status: "PENDING" as const },
    };
    return DocumentModel.fromObject(documentData);
  },

  /**
   * 解析結果を更新
   */
  updateAnalysisResult: (
    document: DocumentModel,
    analysisResult: DocumentAnalysisResult,
  ): DocumentModel => {
    const updatedData = {
      ...document,
      analysisResult,
    };
    return DocumentModel.fromObject(updatedData);
  },

  /**
   * ファイルサイズ制限チェック
   */
  validateFileSize: (sizeInBytes: number): void => {
    const MAX_SIZE = 50 * 1024 * 1024; // 50MB
    if (sizeInBytes > MAX_SIZE) {
      throw new DocumentDomainError(
        `File size ${sizeInBytes} bytes exceeds limit of ${MAX_SIZE} bytes`,
        ErrCodes.FileSizeExceeded,
      );
    }
  },

  /**
   * MIMEタイプ制限チェック
   */
  validateMimeType: (mimeType: string): void => {
    if (mimeType !== "application/pdf") {
      throw new DocumentDomainError(
        `Unsupported file type: ${mimeType}. Only PDF files are supported.`,
        ErrCodes.UnsupportedFileType,
      );
    }
  },
};
