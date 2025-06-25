# 画像取得API実装計画書（改訂版）

## 概要

PDFドキュメント解析時に生成される画像の配信機能を実装する。現在はPython側で生成された画像がローカルに保存されているが、Node.js APIで効率的に配信できるようにする。

## 現状の問題

1. **パス管理の分散**: Python側でハードコード、Node.js側で変換処理
2. **ストレージ不整合**: 解析時ローカル保存、ドキュメントはS3保存
3. **変換ロジックの不適切な配置**: Port層での画像パス変換処理
4. **エンドポイント未実装**: `/api/documents/:document_id/images/*`

## 改善アプローチ：Python側での完全なパス変換

### 基本戦略
- **責任の分離**: Python側が完全な画像URL生成を担当
- **ハードコード排除**: `analysisResult.imageBasePath`を活用した動的変換
- **Node.js最適化**: Port層から変換ロジックを完全削除

## アーキテクチャ設計

### 1. ドメインモデル修正

#### DocumentAnalysisResult型修正
```typescript
// packages/core/src/domain/document/model.ts
export type DocumentAnalysisResult =
  | { status: "PENDING" | "PROCESSING" }
  | { 
      status: "COMPLETED"; 
      outputPath: string; 
      summary: string; 
      title: string;
      imageBasePath: string; // 必須に変更: S3内の画像ベースパス
    }
  | { status: "FAILED"; errorMessage: string; retryCount?: number };
```

### 2. ユースケース型修正

#### DocumentData型拡張
```typescript
// packages/core/src/usecase/ports/ai-module.ts
export type DocumentData = {
  documentId: string;
  outputPath: string;
  imageBasePath: string; // 新規追加: 必須フィールド
};
```

### 3. ユースケース実装修正

#### getDocumentDataメソッド修正
```typescript
// packages/core/src/usecase/chat-with-ai.ts
private async getDocumentData(tx: Tx, documentId: DocumentId, _userId: UserId) {
  const document = await this.documentRepository.findById(tx, DocumentId.fromString(documentId));
  if (!document) {
    throw new ChatValidationError(`Document not found: ${documentId}`);
  }
  if (document.analysisResult?.status !== "COMPLETED") {
    throw new ChatValidationError("Document analysis is not completed");
  }
  return {
    documentId: document.id,
    outputPath: document.analysisResult.outputPath,
    imageBasePath: document.analysisResult.imageBasePath, // 必須フィールドとして追加
  };
}
```

### 4. Python API通信修正

#### APIAIModulePort修正
```typescript
// packages/core/src/infra/ports/ai-module/api-ai-module.ts
async getPageContent(
  userContext: UserData,
  sessionId: string,
  documentContext: DocumentData,
): Promise<PageContentInfo> {
  const { data, error } = await this.client.GET("/chat/{session_id}/document", {
    params: {
      path: { session_id: sessionId },
    },
    body: {
      user_id: userContext.userId,
      user_name: userContext.userName,
      user_department: userContext.userDepartment,
      document_output_path: documentContext.outputPath,
      // 新規追加: パス変換情報をPython側に渡す
      image_base_path: documentContext.imageBasePath, // 置き換え対象パス
      image_api_base_url: `/api/documents/${documentContext.documentId}/images/` // 置き換え先URL
    },
  });

  if (error) {
    throw new Error(`Failed to get page content: ${JSON.stringify(error)}`);
  }

  // Python側で変換済みのため、そのまま返却
  return {
    title: `Document Content for Session ${sessionId}`,
    markdownContent: data.document_markdown, // 変換処理削除
  };
}

// convertImagePathsメソッドを削除
```

### 5. 既存ポート拡張

#### DocumentStorage拡張
```typescript
// packages/core/src/usecase/ports/document-storage.ts
export interface DocumentStorage {
  // 既存メソッド
  uploadDocument(
    tempFilePath: string,
    metadata: {
      ownerId: UserId;
      filename: string;
    },
  ): Promise<{
    filePath: string;
    uploadedAt: Date;
  }>;

  deleteDocument(filePath: string): Promise<void>;

  // 新規追加: 画像取得機能
  /**
   * 指定された画像のストリームを取得
   * @param documentId ドキュメントID
   * @param imagePath 相対画像パス (例: "subfolder/page_1.jpg")
   * @param clientETag クライアント側のETag (If-None-Matchヘッダー値)
   * @returns 画像ストリーム情報またはnull(304 Not Modified)
   */
  getImageStream(
    documentId: string,
    imagePath: string,
    clientETag?: string
  ): Promise<ImageStreamResult | null>;
}

export type ImageStreamResult = {
  stream: ReadableStream;
  mimeType: string;
  fileName: string;
  fileSize?: number;
  lastModified?: Date;
  etag?: string; // ETagキャッシュ判定用
};
```

### 6. S3アダプター実装拡張

#### S3DocumentStorage拡張
```typescript
// packages/core/src/infra/ports/document-storage/s3-document-storage.ts
export class S3DocumentStorage implements DocumentStorage {
  // 既存の実装...

  // 新規追加: 画像取得機能
  async getImageStream(
    documentId: string,
    imagePath: string,
    clientETag?: string
  ): Promise<ImageStreamResult | null> {
    const s3Key = `documents/${documentId}/images/${imagePath}`;
    
    // HeadObjectでメタデータ取得（ETag確認用）
    const headCommand = new HeadObjectCommand({
      Bucket: this.bucketName,
      Key: s3Key
    });

    try {
      const headResponse = await this.s3Client.send(headCommand);
      const serverETag = headResponse.ETag?.replace(/"/g, '');
      
      // ETagキャッシュ判定
      if (clientETag && serverETag && clientETag === serverETag) {
        return null; // 304 Not Modified
      }

      // 画像データ取得
      const getCommand = new GetObjectCommand({
        Bucket: this.bucketName,
        Key: s3Key
      });
      
      const response = await this.s3Client.send(getCommand);
      
      return {
        stream: response.Body as ReadableStream,
        mimeType: response.ContentType || this.getMimeTypeFromPath(imagePath),
        fileName: path.basename(imagePath),
        fileSize: response.ContentLength,
        lastModified: response.LastModified,
        etag: serverETag
      };
    } catch (error) {
      if (error.name === 'NoSuchKey') {
        throw new Error(`Image not found: ${documentId}/${imagePath}`);
      }
      throw error;
    }
  }

  private getMimeTypeFromPath(filePath: string): string {
    const extension = path.extname(filePath).toLowerCase();
    const imageTypes: Record<string, string> = {
      ".jpg": "image/jpeg",
      ".jpeg": "image/jpeg", 
      ".png": "image/png",
      ".gif": "image/gif",
      ".webp": "image/webp"
    };
    return imageTypes[extension] || "application/octet-stream";
  }
}
```

### 7. UseCase拡張

#### DocumentManagementUseCase拡張
```typescript
// packages/core/src/usecase/document-management.ts
export class DocumentManagementUseCase {
  constructor(
    // 既存の依存関係...
    private documentStorage: DocumentStorage // 追加
  ) {}

  // 既存メソッド...

  // 新規追加: 画像取得メソッド
  async getDocumentImage(
    documentId: string,
    imagePath: string,
    userId: string,
    clientETag?: string
  ): Promise<ImageStreamResult | null> {
    // 1. ドキュメント存在・所有権確認
    const document = await this.getDocumentById(documentId, userId);
    if (!document) {
      throw new Error("Document not found");
    }

    // 2. 画像取得（ETag判定含む）
    return await this.documentStorage.getImageStream(
      documentId,
      imagePath,
      clientETag
    );
  }
}
```

### 8. APIエンドポイント実装

```typescript
// apps/api/src/app.ts
.get("/api/documents/:document_id/images/*", async (c) => {
  const documentId = c.req.param("document_id");
  const imagePath = c.req.param("*");
  const userId = c.get(basicAuthUserIdKey);

  try {
    // UseCase経由で画像取得
    const clientETag = c.req.header("If-None-Match");
    const imageResult = await documentManagementUseCase.getDocumentImage(
      documentId,
      imagePath,
      userId,
      clientETag
    );

    // キャッシュヒット判定
    if (imageResult === null) {
      return c.body(null, { status: 304 }); // Not Modified
    }

    // レスポンス返却
    const headers: Record<string, string> = {
      "Content-Type": imageResult.mimeType,
      "Cache-Control": "public, max-age=31536000", // 1年キャッシュ
      "Content-Disposition": `inline; filename="${imageResult.fileName}"`
    };

    if (imageResult.fileSize) {
      headers["Content-Length"] = imageResult.fileSize.toString();
    }
    
    if (imageResult.etag) {
      headers["ETag"] = `"${imageResult.etag}"`;
    }

    if (imageResult.lastModified) {
      headers["Last-Modified"] = imageResult.lastModified.toUTCString();
    }

    return c.body(imageResult.stream, { headers });

  } catch (error) {
    if (error.message.includes("Document not found")) {
      return c.json({ error: "Document not found" }, 404);
    }
    if (error.message.includes("Image not found")) {
      return c.json({ error: "Image not found" }, 404);
    }
    logger.error("Error serving image:", { documentId, imagePath, error });
    return c.json({ error: "Internal server error" }, 500);
  }
})
```

## データフロー

### アップロード〜解析フロー
```
1. PDF Upload → S3 → DB(PENDING) → Analysis Queue
2. Python解析 → 画像生成(local) → Node.js S3転送API呼び出し
3. S3転送完了 → updateAnalysisResult(imageBasePath含む)
4. DB更新(COMPLETED + imageBasePath必須)
```

### 画像配信フロー
```
1. getPageContent() → Python側でmarkdown+画像URL変換
2. フロント画像要求 → /api/documents/:id/images/*
3. S3から直接配信
```

## Python側の処理変更点

### APIエンドポイント修正

#### `/chat/{session_id}/document` エンドポイント修正
```python
# Python API側での実装例
@app.get("/chat/{session_id}/document")
async def get_document_content(
    session_id: str,
    request: GetDocumentContentRequest
):
    """
    対話用ドキュメント内容取得（画像パス変換付き）
    """
    # 既存のmarkdown取得処理
    markdown_content = get_raw_markdown_content(request.document_output_path)
    
    # Node.jsから受信した情報を使って動的にパス変換
    if request.image_base_path and request.image_api_base_url:
        markdown_content = convert_image_paths(
            markdown_content,
            request.image_base_path,
            request.image_api_base_url
        )
    
    return GetDocumentContentResponse(
        document_markdown=markdown_content
    )

# リクエスト型修正
class GetDocumentContentRequest(BaseModel):
    user_id: str
    user_name: str
    user_department: str
    document_output_path: str
    # 新規追加フィールド
    image_base_path: Optional[str] = None  # 置き換え対象パス（例: "parse_document/images/"）
    image_api_base_url: Optional[str] = None  # 置き換え先URL（例: "/api/documents/doc123/images/"）
```

### パス変換ロジック
```python
def convert_image_paths(markdown: str, image_base_path: str, image_api_base_url: str) -> str:
    """
    markdownの画像パスを動的に変換
    image_base_path: "parse_document/images/" (analysisResultから取得)
    image_api_base_url: "/api/documents/doc123/images/" (Node.jsから受信)
    """
    # より正確な画像タグの置換
    import re
    
    # <img src="parse_document/images/xxx" のパターンを検出して置換
    pattern = rf'(<img\s+[^>]*src=")({re.escape(image_base_path)}[^"]*)"([^>]*>)'
    
    def replace_match(match):
        prefix = match.group(1)  # <img src="
        old_path = match.group(2)  # parse_document/images/xxx
        suffix = match.group(3)   # ">
        
        # 相対パス部分を抽出（image_base_pathを除去）
        relative_path = old_path.replace(image_base_path, "", 1)
        new_path = image_api_base_url + relative_path
        
        return f'{prefix}{new_path}"{suffix}'
    
    return re.sub(pattern, replace_match, markdown)
```

## 具体的な改修内容

### 1. ドメインモデル修正
- **ファイル**: `packages/core/src/domain/document/model.ts`
- **内容**: `imageBasePath`を必須フィールドに変更

### 2. ユースケース型修正
- **ファイル**: `packages/core/src/usecase/ports/ai-module.ts`
- **内容**: `DocumentData`に`imageBasePath`必須フィールド追加

### 3. ユースケース実装修正
- **ファイル**: `packages/core/src/usecase/chat-with-ai.ts`
- **内容**: `getDocumentData()`で`imageBasePath`を含める

### 4. AIModulePort修正
- **ファイル**: `packages/core/src/infra/ports/ai-module/api-ai-module.ts`
- **内容**: Python APIにパス変換情報を渡し、変換ロジックを削除

### 5. ポート・アダプター作成
- **ファイル**: `packages/core/src/usecase/ports/document-storage.ts`
- **内容**: `getImageStream`メソッド追加

- **ファイル**: `packages/core/src/infra/ports/document-storage/s3-document-storage.ts`
- **内容**: S3ベースの画像ストレージ実装

### 6. ユースケース拡張
- **ファイル**: `packages/core/src/usecase/document-manage.ts`
- **内容**: `getDocumentImage()`メソッド追加

### 7. APIエンドポイント実装
- **ファイル**: `apps/api/src/app.ts`
- **内容**: `/api/documents/:document_id/images/*`の実装

### 8. Python APIエンドポイント修正
- **ファイル**: Python API側 `/chat/{session_id}/document`エンドポイント
- **内容**: リクエスト型に`image_base_path`と`image_api_base_url`フィールド追加
- **処理**: 受信した情報を使ってmarkdown内の画像パスを動的変換

## セキュリティ・パフォーマンス考慮

### セキュリティ
- **認可**: 既存のdocument ownership check流用
- **パストラバーサル対策**: imagePath検証
- **エラーハンドリング**: 適切なエラーレスポンス

### パフォーマンス
- **キャッシュ**: S3配信時の長期Cache-Controlヘッダー設定
- **ストリーミング**: 大容量画像の効率的配信
- **ETag**: 304 Not Modifiedによるキャッシュ最適化

## エラーハンドリング

### エラー型定義
```typescript
// packages/core/src/domain/errors/image-errors.ts
export class ImageNotFoundError extends Error {
  constructor(documentId: string, imagePath: string) {
    super(`Image not found: ${documentId}/${imagePath}`);
    this.name = "ImageNotFoundError";
  }
}

export class ImageStorageError extends Error {
  constructor(message: string, cause?: Error) {
    super(message);
    this.name = "ImageStorageError";
    this.cause = cause;
  }
}
```

## 実装順序

1. **ドメインモデル修正** - `imageBasePath`必須化
2. **ユースケース型修正** - `DocumentData`拡張
3. **ユースケース実装修正** - `getDocumentData()`更新
4. **ポートインターフェース作成** - `DocumentStorage`拡張
5. **S3アダプター実装** - 画像取得機能追加
6. **ユースケース拡張** - `DocumentManagementUseCase`更新
7. **APIエンドポイント実装** - 画像配信API作成
8. **AIModulePort修正** - 変換ロジック削除、Python API拡張
9. **Python APIエンドポイント修正** - `/chat/{session_id}/document`の拡張

## テスト方針

### 単体テスト
- DocumentStorageのモック実装
- 各メソッドの正常・異常系テスト
- Python API連携のテスト

### 統合テスト
- 実際のS3との連携テスト
- エンドポイントのE2Eテスト
- Python連携テスト

## 運用考慮事項

### モニタリング
- 画像配信のアクセスログ
- S3転送処理のエラーログ  
- パフォーマンスメトリクス

### 容量管理
- S3ストレージ使用量監視
- 不要画像の削除ポリシー
- 画像最適化の検討

## 改善効果

### 技術的改善
- **責任の明確化**: Python側が完全な画像URL生成を担当
- **保守性向上**: ハードコード排除による柔軟性
- **パフォーマンス向上**: Node.js側の処理削減

### 開発効率
- **変更容易性**: 画像パス仕様変更時の影響範囲最小化
- **テスト性**: ロジック分離によるテストの簡素化
- **デバッグ性**: 責任範囲の明確化