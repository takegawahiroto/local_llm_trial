import { z } from "zod";
import { type UserId, UserId as UserIdFactory } from "../../user/domain/model";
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
  | { status: "COMPLETED"; outputPath: string }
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
        z.object({ status: z.literal("COMPLETED"), outputPath: z.string().min(1) }),
        z.object({
          status: z.literal("FAILED"),
          errorMessage: z.string().min(1),
          retryCount: z.number().int().min(0).optional(),
        }),
      ])
      .optional(),
    uploadedAt: z.date(),
    analyzedAt: z.date().optional(),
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
      throw new DocumentDomainError(validation.error.message, ErrCodes.ModelValidationError);
    }
    return validation.data;
  },

  /**
   * 自動生成IDで新しいDocumentModelを作成
   */
  create: (
    input: Omit<DocumentModelInput, "id" | "uploadedAt" | "analyzedAt" | "analysisResult">,
  ): DocumentModel => {
    const documentData = {
      ...input,
      id: crypto.randomUUID(),
      analysisResult: { status: "PENDING" as const },
      uploadedAt: new Date(),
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
      analyzedAt:
        analysisResult.status === "COMPLETED" || analysisResult.status === "FAILED"
          ? new Date()
          : document.analyzedAt,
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
