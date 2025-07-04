# apps/api 結合テスト拡張計画書

## 概要

apps/apiの結合テストを実際のバッチ解析結果データを使って拡張し、より現実的な統合テストを実現する。

## 現状分析

### 既存テストデータ
- `apps/api/test/data/document_2025-07-04T01-00-01-849Z.pdf`: 実際のPDFファイル
- `apps/api/test/data/document_upload_result.json`: バッチ解析済みの結果データ
  - document_reader_result: 解析結果（ページ情報、画像パス等）
  - dialogue_plan: 対話プラン（質問リスト、ノウハウアイテム等）
- `apps/api/test/data/images/`: 解析済み画像データ

### 既存APIエンドポイント
- **ユーザー管理**: `/api/user/register`, `/api/user`
- **認証**: Basic認証
- **ドキュメント**: `/api/documents/*`, `/api/documents/upload`, `/api/documents/:id`
- **チャット**: `/api/chat/open`, `/api/chat/:id`, `/api/chat/correct-transcription`
- **セッション管理**: `/api/sessions`, `/api/chat/:id/prepare`, `/api/chat/:id/ready`
- **画像取得**: `/api/documents/:id/images/:filename`

### 既存LocalStack環境
- DynamoDB: user, document, chat-session, chat-message, basic-auth-info テーブル
- S3: 設定ファイルで指定されたバケット
- 起動スクリプト: `scripts/ensure-localstack.sh`
- リソース作成: `apps/api/scripts/setup-localstack-resources.ts`

## 拡張計画

### 1. テスト用S3バケット設計

#### 新規テスト専用バケット
```typescript
const testS3Buckets = {
  documents: 'test-integration-documents',    // PDFファイル保存用
  images: 'test-integration-images',          // 解析済み画像保存用
  textCache: 'test-integration-text-cache'    // テキスト修正キャッシュ用
};
```

### 2. テストファイル構成

```
apps/api/src/
├── integration.test.ts                      (既存基本テスト)
└── integration-with-real-data.test.ts       (新規：実データテスト)

apps/api/test/
├── data/                                    (既存実データ)
│   ├── document_2025-07-04T01-00-01-849Z.pdf
│   ├── document_upload_result.json
│   └── images/
└── INTEGRATION_TEST_PLAN.md                 (この計画書)
```

### 3. テストコード内初期化戦略

#### beforeAll内での完全初期化
```typescript
beforeAll(async () => {
  // 1. LocalStack基本環境確認
  await waitForLocalStack();
  
  // 2. テスト専用S3バケット作成
  await createTestS3Buckets();
  
  // 3. テスト専用DynamoDBテーブル作成
  await createTestDynamoTables();
  
  // 4. 実テストデータの初期化
  await initializeRealTestData();
  
  // 5. アプリケーション依存性注入（テスト用設定）
  testApp = await createTestApp();
});
```

#### 主要初期化関数

**S3バケット作成**
```typescript
async function createTestS3Buckets() {
  // LocalStack S3にテスト専用バケット作成
  // bucketName: test-integration-* 形式
}
```

**実データアップロード**
```typescript
async function uploadTestFilesToS3() {
  // test/data/document_*.pdf → S3バケット
  // test/data/images/* → S3バケット（適切なキー構造で）
}
```

**解析済みデータ投入**
```typescript
async function insertAnalyzedDocumentData() {
  // document_upload_result.json をパース
  // DocumentTable に analysis_status="COMPLETED" で投入
  // dialogue_plan, knowhow_items 等も含めて完全データ投入
}
```

**テストユーザー作成**
```typescript
async function createTestUsers() {
  // 実データテスト用のユーザー・認証情報作成
  // Basic認証用のテストクレデンシャル設定
}
```

### 4. テストケース設計

#### A. S3統合テスト
1. **ドキュメントストレージテスト**
   - 新規バケットへのPDFアップロード・取得
   - 実ファイルでのメタデータ検証

2. **画像取得API詳細テスト**
   - 実画像ファイルでのストリーミング処理
   - ETag、Last-Modified、Content-Type ヘッダー検証
   - 304 Not Modified レスポンス動作確認

#### B. 解析済みデータ活用テスト
1. **ドキュメント詳細取得**
   - 実PDFファイルでのメタデータ取得
   - 解析結果（knowhow_items、dialogue_plan）の正確性確認

2. **ページ選択機能**
   - 実画像データでのページ選択
   - 解析結果のページ情報との整合性確認

3. **質問生成機能**
   - document_based_question_list を使った質問生成
   - カテゴリ別質問フィルタリング

#### C. チャット機能実データテスト
1. **セッション作成・管理**
   - 解析済みドキュメントでのセッション作成
   - dialogue_plan に基づく初期化
   - セッション状態管理（prepare/ready）

2. **対話フロー**
   - 実際のknowHow_itemsを使った質問生成
   - 専門用語を含むテキスト修正機能
   - AIモジュール連携（Mockでの動作確認）

3. **チャット準備・実行**
   - セッション準備プロセス
   - チャット開始から終了までの完全フロー
   - サマリー生成・ダウンロード機能

#### D. エンドツーエンドワークフロー
1. **完全対話セッション**
   - 実データでの 準備→対話→まとめ の完全フロー
   - マルチユーザー同時アクセス想定

2. **エラーハンドリング**
   - 不正データでの適切なエラー処理
   - リソース不足時の動作確認

#### E. パフォーマンステスト
1. **大容量ファイル処理**
   - 実画像ファイルでのストリーミング性能
   - 同時アクセス時のS3パフォーマンス

2. **データベース処理**
   - 大量データでのクエリ性能
   - トランザクション処理の正確性

### 5. クリーンアップ戦略

#### afterAll での完全削除
```typescript
afterAll(async () => {
  // S3バケット内容・バケット削除
  await cleanupTestS3Buckets();
  
  // DynamoDBテーブル削除
  await cleanupTestDynamoTables();
  
  // 一時ファイル削除
  await cleanupTempFiles();
});
```

### 6. テスト実行制御

#### 個別実行コマンド
```bash
# 基本テストのみ
pnpm test src/integration.test.ts

# 実データテストのみ  
pnpm test src/integration-with-real-data.test.ts

# 全テスト実行
pnpm test

# 型チェック・Lint
turbo check
turbo test
```

#### 環境変数制御（オプション）
```bash
# 実データテストを含む完全テスト
TEST_WITH_REAL_DATA=true pnpm test
```

## 実装順序

### Phase 1: 基盤整備
1. **テスト用S3バケット作成関数**
2. **実データ初期化関数群**
3. **テスト用アプリケーション設定**

### Phase 2: 基本機能テスト
1. **S3統合テスト**
2. **解析済みデータ取得テスト**
3. **画像取得APIテスト**

### Phase 3: 高度機能テスト
1. **チャット機能実データテスト**
2. **セッション管理テスト**
3. **質問生成・対話フローテスト**

### Phase 4: 統合・性能テスト
1. **エンドツーエンドワークフローテスト**
2. **パフォーマンステスト**
3. **エラーハンドリングテスト**

## 期待される成果

1. **現実的なテストカバレッジ**
   - 実際のバッチ解析結果を使った統合テスト
   - 本番環境に近い条件でのテスト実行

2. **バグ検出力向上**
   - 実データでの隠れたバグ・エッジケースの発見
   - パフォーマンス問題の早期発見

3. **開発効率向上**
   - テスト環境の完全自動化
   - 継続的インテグレーションでの信頼性向上

4. **保守性向上**
   - テストコード内での完全なリソース管理
   - クリーンアップの自動化

## 注意事項

1. **LocalStack依存**
   - LocalStackサービスの安定稼働が前提
   - ポート4566の競合回避

2. **テストデータ管理**
   - 実データファイルのサイズ管理
   - テスト用リソースの適切なクリーンアップ

3. **実行時間**
   - S3/DynamoDB初期化による実行時間増加
   - CI/CD環境での実行時間考慮

4. **セキュリティ**
   - テスト用クレデンシャルの管理
   - 本番データの混入防止