# トピック・ドキュメント管理コンテキスト設計

## コンテキスト概要

**責任範囲**: トピックの作成・更新・削除、関連ドキュメントのアップロード・解析状況管理  
**変更頻度**: 低（基本的なCRUD機能であり、大きな機能追加は少ない）  
**他コンテキストとの関係**: 
- ユーザー管理コンテキストに依存（作成者情報）
- 対話セッション管理・ノウハウ管理の基盤となる

## ドメインモデル

### 1. トピック（Topic）

熟練者がノウハウ抽出を行いたい専門領域・テーマ

**属性**:
- `id: TopicId` - 一意識別子（値オブジェクト）
- `title: string` - トピック名（必須、1-200文字）
- `description?: string` - トピックの詳細説明（オプション、最大2000文字）
- `creatorId: UserId` - 作成者ID（ユーザー管理コンテキストへの依存）


**ビジネスルール**:
- タイトルは必須で空文字不可
- 作成者は変更不可

### 2. ドキュメント（Document）

トピックに関連するアップロードファイルと解析情報

**属性**:
- `id: DocumentId` - 一意識別子（値オブジェクト）
- `ownerId: UserId` - アップロード者ID（ユーザー管理コンテキストへの依存）
- `topicId: TopicId` - 関連するトピックのID
- `filename: string` - オリジナルファイル名（必須）
- `filePath: string` - ストレージ内のファイルパス
- `fileSize: number` - ファイルサイズ（バイト）
- `mimeType: string` - MIMEタイプ
- `analysisResult?: DocumentAnalysisResult` - 解析結果（ステータスと結果情報を含む）

**DocumentAnalysisResult**（Union型でステータスと結果を統合管理）:
```typescript
type DocumentAnalysisResult = 
  | { status: 'PENDING' | 'PROCESSING' }
  | { status: 'COMPLETED'; outputPath: string; summary: string, title: string }
  | { status: 'FAILED'; errorMessage: string; retryCount?: number };
```

**ビジネスルール**:
- ファイル名は必須
- ファイルサイズ制限: 50MB以下
- 対応MIMEタイプ: PDF
- 最大ページ数: 200ページ
- 解析失敗時は再処理可能
- 解析結果ファイルはS3等のオブジェクトストレージに格納

## ユースケース

### トピック管理ユースケース

**主要操作**:
1. `createTopic(input: CreateTopicInput): Promise<TopicId>` - トピック作成
2. `updateTopic(input: UpdateTopicInput): Promise<void>` - トピック更新
3. `getTopicById(topicId: TopicId): Promise<Topic | null>` - トピック取得
4. `listTopics(filter?: TopicListFilter): Promise<Topic[]>` - トピック一覧（検索条件オプション）
5. `deleteTopicById(topicId: TopicId): Promise<void>` - トピック削除

**入力型**:
```typescript
type CreateTopicInput = {
  title: string;
  description?: string;
  creatorId: UserId;
};

type UpdateTopicInput = {
  id: TopicId;
  title?: string;
  description?: string;
};

type TopicListFilter = {
  creatorId?: UserId;     // 作成者での絞り込み
  // 以下は今後拡張
  // titleSearch?: string;   // タイトル部分検索
  // limit?: number;         // 取得件数制限
  // offset?: number;        // オフセット（ページング用）
};
```

### ドキュメント管理ユースケース

**主要操作**:
1. `uploadDocument(input: UploadDocumentInput): Promise<DocumentId>` - ドキュメントアップロード
  - アップロードされたファイルからファイルサイズや MIMEタイプを取得し、検証を行う
  - 検証に問題なければ、ドキュメントを外部ストレージに保存し、データベースにレコードを作成
2. `getDocumentById(documentId: DocumentId): Promise<Document | null>` - ドキュメント取得
3. `listDocumentsByTopic(topicId: TopicId): Promise<Document[]>` - トピック別ドキュメント一覧
4. `listDocumentsByOwner(ownerId: UserId): Promise<Document[]>` - オーナー別ドキュメント一覧
5. `deleteDocumentById(documentId: DocumentId): Promise<void>` - ドキュメント削除
6. `updateAnalysisResult(update: AnalysisResultUpdate): Promise<void>` - 解析結果更新

**解析結果更新用のUnion型**:
```typescript
type AnalysisResultUpdate = 
  | { documentId: DocumentId; status: 'PROCESSING' }
  | { documentId: DocumentId; status: 'COMPLETED'; outputPath: string; summary: string; title: string }
  | { documentId: DocumentId; status: 'FAILED'; errorMessage: string; retryCount?: number };
```

**入力型**:
```typescript
type UploadDocumentInput = {
  topicId: TopicId;
  ownerId: UserId;
  tempLocalFilePath: string; // アップロードされたファイルを格納した一時ローカルパス
};
```

## Portインターフェース

### ファイル処理Port（同期処理）
```typescript
// ローカル一時ファイルからファイル情報を抽出
interface FileProcessor {
  extractFileInfo(tempFilePath: string): Promise<{
    filename: string;
    fileSize: number;
    mimeType: string;
    pageCount?: number; // PDFの場合のページ数
  }>;
}
```

### 外部ストレージPort（同期処理）
```typescript
// 外部ストレージ（S3等）へのファイル保存
interface DocumentStorage {
  uploadDocument(tempFilePath: string, metadata: {
    topicId: TopicId;
    ownerId: UserId;
    filename: string;
  }): Promise<{
    filePath: string; // ストレージ上のパス
  }>;
  
  deleteDocument(filePath: string): Promise<void>;
}
```

### 非同期解析処理Port
```typescript
// ドキュメント解析キューへの投入（非同期処理）
interface DocumentAnalysisQueue {
  enqueue(documentId: DocumentId, filePath: string): Promise<void>;
}

// 解析結果の通知受信（Webhook等）
interface AnalysisResultNotifier {
  onAnalysisCompleted(documentId: DocumentId, outputPath: string): Promise<void>;
  onAnalysisFailed(documentId: DocumentId, errorMessage: string): Promise<void>;
}
```

## uploadDocument処理フロー

1. **ファイル情報抽出**（同期）: `FileProcessor.extractFileInfo()` でローカル一時ファイルから情報取得
2. **ドメイン検証**（同期）: `DocumentModel.create()` でビジネスルール検証（ファイルサイズ、形式等）
3. **外部ストレージ保存**（同期）: `DocumentStorage.uploadDocument()` でS3等に永続保存
4. **DB保存**（同期）: `documentRepo.save()` でドキュメント情報をデータベースに保存
5. **解析キュー投入**（非同期）: `analysisQueue.enqueue()` で解析処理をキューに投入（失敗時は警告ログのみ）

## リポジトリインターフェース

### TopicRepository
```typescript
interface TopicRepository {
  save(tx: Tx, topic: Topic): Promise<void>;
  findById(tx: Tx, topicId: TopicId): Promise<Topic | null>;
  findByFilter(tx: Tx, filter?: TopicListFilter): Promise<Topic[]>;
  delete(tx: Tx, topicId: TopicId): Promise<void>;
}
```

### DocumentRepository
```typescript
interface DocumentRepository {
  save(tx: Tx, document: Document): Promise<void>;
  findById(tx: Tx, documentId: DocumentId): Promise<Document | null>;
  findByOwnerId(tx: Tx, ownerId: UserId): Promise<Document[]>;
  findByTopicId(tx: Tx, topicId: TopicId): Promise<Document[]>;
  delete(tx: Tx, documentId: DocumentId): Promise<void>;
}
```

## データベーススキーマ

### topics テーブル
```sql
CREATE TABLE topics (
  id text PRIMARY KEY,
  title text NOT NULL,
  description text,
  creator_id text NOT NULL,
  created_at timestamp DEFAULT now() NOT NULL,
  updated_at timestamp DEFAULT now() NOT NULL,
  CONSTRAINT fk_topics_creator FOREIGN KEY (creator_id) REFERENCES users(id)
);
```

### documents テーブル
```sql
CREATE TABLE documents (
  id text PRIMARY KEY,
  owner_id text NOT NULL,
  topic_id text NOT NULL,
  filename text NOT NULL,
  file_path text NOT NULL,
  file_size integer NOT NULL,
  mime_type text NOT NULL,
  analysis_result jsonb, -- DocumentAnalysisResult Union型を格納
  created_at timestamp DEFAULT now() NOT NULL,
  updated_at timestamp DEFAULT now() NOT NULL,
  CONSTRAINT fk_documents_owner FOREIGN KEY (owner_id) REFERENCES users(id),
  CONSTRAINT fk_documents_topic FOREIGN KEY (topic_id) REFERENCES topics(id) ON DELETE CASCADE
);
```

## エラー定義

### TopicUseCaseError（トピック管理統合エラー）
- `TopicNotFound` - トピックが見つからない
- `ValidationError` - 入力値検証エラー（タイトル必須、文字数制限等）
- `PermissionDenied` - 権限エラー（作成者以外の更新等）
- `DatabaseError` - データベース操作エラー
- `InternalError` - 内部エラー

### DocumentUseCaseError（ドキュメント管理統合エラー）
- `DocumentNotFound` - ドキュメントが見つからない
- `TopicNotFound` - 関連トピックが見つからない
- `ValidationError` - 入力値検証エラー（ファイル名、サイズ、形式等）
- `FileUploadError` - ファイルアップロードエラー/解析キューへの投入エラー
- `DatabaseError` - データベース操作エラー
- `InternalError` - 内部エラー

## 将来拡張予定

1. **AI解析統合**: 外部AIモジュールとの連携でドキュメント自動解析
2. **バージョン管理**: ドキュメントの更新履歴管理
3. **権限管理**: トピック・ドキュメントのアクセス制御
4. **全文検索**: ドキュメント内容の検索機能
5. **CDN統合**: 解析結果ファイルの高速配信

## 設計上の考慮事項

1. **外部依存の最小化**: ユーザー管理コンテキスト以外への依存を避ける
2. **非同期処理対応**: ドキュメント解析は非同期処理として設計。キューにジョブを投げて、ステータス更新を行う
3. **スケーラビリティ**: 大量のドキュメント・トピックに対応可能な設計
4. **データ整合性**: トピック削除時の関連ドキュメント削除（CASCADE）
5. **監査ログ**: 作成・更新・削除のタイムスタンプ管理
6. **ファイル格納戦略**: 解析結果はS3等に格納、DBにはパス情報のみ保持
7. **パフォーマンス重視**: 画像・大容量ファイルはDBに格納しない設計
