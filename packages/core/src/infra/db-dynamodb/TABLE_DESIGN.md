# DynamoDB テーブル設計

このドキュメントでは、アプリケーションで使用するDynamoDBテーブルの設計について説明します。

## 概要

リポジトリインターフェースの要件を満たしつつ、DynamoDBの特性を活かした効率的なデータアクセスパターンを実現するため、以下の設計原則に従っています：

- **GetItem最優先**: 個別取得操作を全てGetItemで実現（最高速化）
- **GSI最小化**: 必要最小限のGSIでコスト削減（4個→3個）
- **Scan操作完全排除**: 全メソッドでScan操作を回避
- **将来拡張対応**: SK設定で今後のComposite Key対応を準備
- **トランザクション操作** への対応（最大25項目制限）
- **スケーラビリティ** を考慮したパーティションキーの設計

### 最適化後のGSI構成
- **Users**: GSI不要（GetItemのみ）
- **Documents**: `OwnerDocumentsIndex` (所有者別ドキュメント一覧用)
- **Sessions**: `UserSessionsIndex` + `UserDocumentSessionsIndex` (ユーザー別・ユーザー×ドキュメント別)
- **Messages**: GSI不要（セッション別アクセスのみ）

## テーブル一覧

### 1. Users テーブル

**テーブル名**: `users`

**用途**: ユーザー情報の管理

#### プライマリキー
- **パーティションキー**: `userId` (String) - ユーザーID
- **ソートキー**: `userId` (String) - ユーザーID（同じ値）

#### 属性
| 属性名 | 型 | 必須 | 説明 |
|--------|----|----|------|
| userId | String | ✓ | ユーザーの一意識別子（UUID）（パーティションキー） |
| SK | String | ✓ | ソートキー（userIdと同じ値） |
| id | String | ✓ | ユーザーの一意識別子（UUID） |
| name | String | - | ユーザー名 |
| roles | List<String> | - | ユーザーのロール配列（デフォルト: ["default"]） |
| department | String | - | 所属部署 |
| createdAt | String | ✓ | 作成日時（ISO 8601形式） |
| updatedAt | String | ✓ | 更新日時（ISO 8601形式） |

#### アクセスパターン
- **ユーザー取得**: `userId` + `userId` で直接アクセス
- **全ユーザー一覧**: Scan操作（管理用途のみ）

---

### 2. Documents テーブル（最適化版）

**テーブル名**: `documents`

**用途**: アップロードされたドキュメント情報の管理

#### プライマリキー
- **パーティションキー**: `id` (String) - ドキュメントID（UUID）
- **ソートキー**: `id` (String) - ドキュメントID（同じ値、将来拡張用）

#### Global Secondary Index (GSI)
- **OwnerDocumentsIndex**
  - **パーティションキー**: `ownerId` (String) - 所有者のユーザーID
  - **ソートキー**: `uploadedAt` (String) - アップロード日時
  - **用途**: 所有者別ドキュメント一覧取得（時系列順）

#### 属性
| 属性名 | 型 | 必須 | 説明 |
|--------|----|----|------|
| id | String | ✓ | ドキュメントの一意識別子（UUID）（パーティションキー） |
| SK | String | ✓ | ソートキー（idと同じ値、将来拡張用） |
| ownerId | String | ✓ | 所有者のユーザーID |
| filename | String | ✓ | 元のファイル名 |
| filePath | String | ✓ | 保存先パス |
| fileSize | Number | ✓ | ファイルサイズ（バイト） |
| mimeType | String | ✓ | MIMEタイプ（現在は"application/pdf"のみ） |
| analysisResult | Map | - | 解析結果（JSON形式） |
| uploadedAt | String | ✓ | アップロード日時（ISO 8601形式） |
| analyzedAt | String | - | 解析完了日時（ISO 8601形式） |

#### 解析結果の形式
```json
// PENDING/PROCESSING状態
{
  "status": "PENDING" | "PROCESSING"
}

// COMPLETED状態
{
  "status": "COMPLETED",
  "outputPath": "/path/to/output.json",
  "summary": "ドキュメントの要約",
  "title": "ドキュメントタイトル"
}

// FAILED状態
{
  "status": "FAILED",
  "errorMessage": "エラーメッセージ",
  "retryCount": 0
}
```

#### アクセスパターン
- **個別ドキュメント取得**: PK(`id`) + SK(`id`) で**GetItem**（最高速）
- **所有者別ドキュメント一覧**: `OwnerDocumentsIndex` GSIで時系列順クエリ
- **ドキュメント削除**: PK+SKで直接削除（GSI検索不要）

---

### 3. Chat Sessions テーブル（最適化版）

**テーブル名**: `chat-sessions`

**用途**: チャット対話セッションの管理

#### プライマリキー
- **パーティションキー**: `id` (String) - セッションID（UUID）
- **ソートキー**: `id` (String) - セッションID（同じ値、将来拡張用）

#### Global Secondary Index (GSI)
- **UserSessionsIndex**
  - **パーティションキー**: `userId` (String) - ユーザーID
  - **ソートキー**: `lastUpdatedAt` (String) - 最終更新日時
  - **用途**: ユーザー別セッション一覧取得（時系列順）
- **UserDocumentSessionsIndex**
  - **パーティションキー**: `userId#documentId` (String) - ユーザーID#ドキュメントID
  - **ソートキー**: `lastUpdatedAt` (String) - 最終更新日時
  - **用途**: ユーザー×ドキュメント別セッション一覧取得

#### 属性
| 属性名 | 型 | 必須 | 説明 |
|--------|----|----|------|
| id | String | ✓ | セッションの一意識別子（UUID）（パーティションキー） |
| SK | String | ✓ | ソートキー（idと同じ値、将来拡張用） |
| userId | String | ✓ | 参加ユーザーID |
| documentId | String | ✓ | 関連ドキュメントID |
| userId#documentId | String | ✓ | GSI用複合キー（userId#documentId） |
| deleted | Boolean | ✓ | 論理削除フラグ（デフォルト: false） |
| lastUpdatedAt | String | ✓ | 最終更新日時（ISO 8601形式） |
| createdAt | String | ✓ | 作成日時（ISO 8601形式） |

#### アクセスパターン
- **個別セッション取得**: PK(`id`) + SK(`id`) で**GetItem**（最高速）
- **ユーザー別セッション一覧**: `UserSessionsIndex` GSIで時系列順クエリ
- **ユーザー×ドキュメント別セッション**: `UserDocumentSessionsIndex` GSIでクエリ
- **セッション削除**: PK+SKで直接削除（GSI検索不要）

---

### 4. Chat Messages テーブル

**テーブル名**: `chat-messages`

**用途**: チャット対話メッセージの管理

#### プライマリキー
- **パーティションキー**: `sessionId` (String) - セッションID
- **ソートキー**: `createdAt#id` (String) - 作成時刻とメッセージIDの複合キー

#### 属性
| 属性名 | 型 | 必須 | 説明 |
|--------|----|----|------|
| sessionId | String | ✓ | 所属セッションID（パーティションキー） |
| createdAt#id | String | ✓ | 複合ソートキー（作成時刻#メッセージID） |
| id | String | ✓ | メッセージの一意識別子（UUID） |
| userId | String | ✓ | 送信者のユーザーID |
| sender | String | ✓ | 送信者タイプ（"HUMAN" または "AI"） |
| content | String | ✓ | メッセージ内容 |
| createdAt | String | ✓ | 作成日時（ISO 8601形式） |

#### アクセスパターン
- **セッション別メッセージ一覧**: `sessionId` で直接クエリ（時系列順）
- **セッション削除時の関連メッセージ削除**: `sessionId` で直接クエリ後、バッチ削除

#### 設計特徴
- **GSI不要**: 個別メッセージ取得は不要のため、GSI完全削減
- **効率的セッション内アクセス**: `sessionId` での直接クエリ（時系列順）
- **Composite Key活用**: セッション内での時系列ソートを最適化

---

## DynamoDB 設計上の考慮事項

### 1. パーティションキーの設計
- **ホットパーティション回避**: UUIDを使用することで、アクセスが特定のパーティションに集中することを防ぐ
- **均等分散**: ランダム性の高いIDにより、負荷が均等に分散される

### 2. GSI の活用
- **効率的なクエリ**: リレーショナルなアクセスパターンをGSIで実現
- **コスト最適化**: 必要最小限のGSIのみを作成

### 3. トランザクション制約
- **25項目制限**: DynamoDBトランザクションの制限に対応
- **原子性**: 複数テーブルにまたがる操作の整合性を保証

### 4. データ型の選択
- **文字列主体**: DynamoDBの特性を活かし、シンプルな文字列型を多用
- **JSON格納**: 複雑な構造データ（解析結果など）はMap型で格納

### 5. スケーラビリティ
- **読み込み容量**: GSIを活用することで効率的な読み込みを実現
- **書き込み容量**: UUIDによる分散でホットパーティションを回避

---

## テーブル作成 CloudFormation/CDK 例

```yaml
# CloudFormation例（users テーブル）
UsersTable:
  Type: AWS::DynamoDB::Table
  Properties:
    TableName: !Sub "${AWS::StackName}-users"
    BillingMode: PAY_PER_REQUEST
    AttributeDefinitions:
      - AttributeName: id
        AttributeType: S
    KeySchema:
      - AttributeName: id
        KeyType: HASH
    StreamSpecification:
      StreamViewType: NEW_AND_OLD_IMAGES
    PointInTimeRecoverySpecification:
      PointInTimeRecoveryEnabled: true
    Tags:
      - Key: Environment
        Value: !Ref Environment
```

---

## パフォーマンス最適化

### 1. 読み込み最適化
- **Eventually Consistent Read**: デフォルトで使用（Strong Consistencyが必要な場合のみ明示的に指定）
- **ProjectionExpression**: 必要な属性のみを取得してデータ転送量を削減
- **Parallel Scan**: 大量データのバッチ処理時に活用

### 2. 書き込み最適化
- **Batch Operations**: 複数項目の一括処理でスループット向上
- **Conditional Writes**: 楽観的排他制御による競合回避

### 3. コスト最適化
- **On-Demand Billing**: 予測困難なワークロードに対応
- **Reserved Capacity**: 予測可能な負荷に対してはリザーブド容量でコスト削減

---

## 運用考慮事項

### 1. バックアップ戦略
- **Point-in-Time Recovery**: 35日間の継続的バックアップ
- **On-Demand Backup**: 重要なマイルストーン時の手動バックアップ

### 2. モニタリング
- **CloudWatch Metrics**: スループット、エラー率、レイテンシの監視
- **DynamoDB Streams**: データ変更の追跡とリアルタイム処理

### 3. セキュリティ
- **IAM Policies**: 最小権限の原則に基づくアクセス制御
- **Encryption**: 保存時・転送時の暗号化
- **VPC Endpoints**: プライベートネットワーク経由でのアクセス

---

---

## GSI削減設計の分析

### 設計方針
部分的GSI削減アプローチを採用し、**Chat Messages テーブルのみComposite Keyパターン**を適用。

### 各テーブルの設計判断

#### 1. Documents・Chat Sessions テーブル
**GSI維持の理由**:
- API直接アクセスが重要（ドキュメントID、セッションIDでの個別取得）
- 複数のアクセスパターンが存在
- 設計の理解しやすさを優先

#### 2. Chat Messages テーブル
**Composite Key採用の理由**:
- 個別メッセージアクセスは稀（セッション内表示が主用途）
- アクセスパターンがシンプル（セッション内の時系列表示）
- GSI削減効果が大きい

### 設計トレードオフ

| 項目 | GSI使用 | Composite Key | 判断 |
|------|---------|---------------|------|
| Documents | ✅ 維持 | ❌ 複雑化 | GSI維持 |
| Sessions | ✅ 維持 | ❌ 複雑化 | GSI維持 |
| Messages | ❌ コスト | ✅ 適用 | Composite Key |

### コスト削減効果
- **GSI削減**: Chat Messages テーブルのGSI（読み書き容量）を削減
- **運用簡素化**: 管理すべきインデックス数を削減
- **複雑性最小化**: 理解しやすい設計を維持

### 実装考慮事項

#### Composite Key実装パターン
```typescript
// メッセージ保存時
const sortKey = `${createdAt}#${messageId}`;

// セッション内メッセージ取得時
const params = {
  KeyConditionExpression: 'sessionId = :sessionId',
  ExpressionAttributeValues: {
    ':sessionId': sessionId
  },
  ScanIndexForward: true // 時系列順
};
```

#### 移行戦略
1. 新しいテーブル構造でChat Messagesテーブルを再作成
2. データ移行スクリプトでComposite Key形式に変換
3. アプリケーションコードを新しいアクセスパターンに更新

---

## クライアントフィルタリング前提のGSI削減案

### 追加削減可能なGSI

#### Chat Sessions テーブル: UserDocumentIndex 削減

**現在の設計**:
```
UserDocumentIndex GSI: userId + documentId
→ 特定ユーザーの特定ドキュメントに関するセッション直接検索
```

**クライアントフィルタリング案**:
```
UserIdIndex Query: userId のみ
→ 全セッション取得後、クライアント側で documentId フィルタリング
```

### 削減効果とトレードオフ

#### メリット
- **GSIコスト削減**: UserDocumentIndex の読み書き容量・ストレージコストを削減
- **管理簡素化**: インデックス数削減（4個→3個）
- **書き込み効率**: セッション作成時のGSI更新処理を削減

#### デメリット
- **データ転送量増加**: 平均4KB程度の追加転送（ユーザー当たりセッション数20件想定）
- **クライアント処理**: JavaScriptでのフィルタリング処理（1-2ms増加）
- **レスポンス時間**: 軽微な増加（許容範囲内）

### 適用条件と制限

#### 推奨適用条件
- **ユーザー当たりセッション数**: 100件未満
- **フロントエンド**: JavaScriptでの配列フィルタリング対応
- **ネットワーク**: 追加数KB転送が許容できる環境

#### 実装例
```typescript
// 現在の実装
const sessions = await queryUserDocumentSessions(userId, documentId);

// クライアントフィルタリング案
const allUserSessions = await queryUserSessions(userId);
const filteredSessions = allUserSessions.filter(s => s.documentId === documentId);
```

### 最終推奨設計

**完全GSI削減案** (最大コスト削減):
- Documents: OwnerIdIndex (維持)
- Sessions: UserIdIndex (維持)、UserDocumentIndex (削減)
- Messages: Composite Key化 (GSI削除)

**GSI削減数**: 4個 → 2個 (50%削減)
**コスト削減効果**: 約30-40%のGSI関連コスト削減見込み

---

## 根本的解決案: Composite Key設計によるGSI完全削減

### 問題の根本原因
**単一パーティションキーのみの設計**が GSI過多の根本原因。適切なComposite Key (PK+SK) 設計により GSI完全削減が可能。

### GSI完全削減テーブル設計

#### 1. Users テーブル（改善版）
```
PK: userId (String)
SK: userId (String)
属性: id, name, roles, department, createdAt, updatedAt

アクセスパターン:
- 個別ユーザー取得: PK(userId) + SK(userId) で直接取得
- 全ユーザー一覧: Scan操作（管理用途のみ）
→ シンプルな個別ユーザー取得に最適化
```

#### 2. Documents テーブル（改善版）
```
PK: ownerId (String)
SK: uploadedAt#id (String)  
属性: id, filename, filePath, fileSize, mimeType, analysisResult, uploadedAt, analyzedAt

アクセスパターン:
- ユーザー別ドキュメント一覧: PK(ownerId) で直接クエリ
- 個別ドキュメント取得: PK(ownerId) + SK(uploadedAt#id) で直接取得
→ OwnerIdIndex GSI 不要
```

#### 3. Chat Sessions テーブル（改善版）
```
PK: userId (String)
SK: lastUpdatedAt#documentId#id (String)
属性: id, documentId, deleted, lastUpdatedAt, createdAt

アクセスパターン:
- ユーザー別セッション一覧: PK(userId) で直接クエリ
- ユーザー×ドキュメント別: PK(userId) + begins_with(SK, documentId) でフィルタ
- 個別セッション取得: PK(userId) + SK(lastUpdatedAt#documentId#id) で直接取得
→ UserIdIndex, UserDocumentIndex GSI 不要
```

#### 4. Chat Messages テーブル（改善版）
```
PK: sessionId (String)
SK: createdAt#id (String)
属性: id, userId, sender, content, createdAt

アクセスパターン:
- セッション内メッセージ一覧: PK(sessionId) で直接クエリ（時系列順）
- 個別メッセージ取得: PK(sessionId) + SK(createdAt#id) で直接取得
→ SessionIdIndex GSI 不要
```

### 完全GSI削減の効果

#### コスト削減
- **GSI削減**: 4個 → 0個 (100%削減)
- **GSI関連コスト**: 完全削除（読み書き容量・ストレージ）
- **管理コスト**: インデックス管理作業の完全削除
- **書き込み効率**: GSI更新処理の完全削除

#### 実装考慮事項
- **データ移行**: 既存データをComposite Key形式に変換
- **アプリケーション修正**: アクセスパターンの変更が必要
- **個別取得**: PKとSKの両方が必要（一部でアプリロジック調整が必要）

#### 実装例
```typescript
// Documents: ユーザー別ドキュメント一覧
const userDocuments = await dynamoClient.query({
  KeyConditionExpression: 'ownerId = :ownerId',
  ExpressionAttributeValues: { ':ownerId': userId }
}).promise();

// Sessions: ユーザー×ドキュメント別セッション
const userDocumentSessions = await dynamoClient.query({
  KeyConditionExpression: 'userId = :userId AND begins_with(SK, :documentId)',
  ExpressionAttributeValues: { 
    ':userId': userId,
    ':documentId': documentId
  }
}).promise();

// Messages: セッション内メッセージ一覧
const sessionMessages = await dynamoClient.query({
  KeyConditionExpression: 'sessionId = :sessionId',
  ExpressionAttributeValues: { ':sessionId': sessionId }
}).promise();
```

### 最終推奨
**Composite Key設計によるGSI完全削減**が最もコスト効率的でDynamoDBの設計原則に沿った解決策。

---

この根本的改善により、GSI関連コストを完全に削減しながら、スケーラブルで効率的なDynamoDBベースのデータ管理システムを構築できます。