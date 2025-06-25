# コーディング規約

### 型安全性
- 可能な場合はランタイムチェックよりもコンパイル時の安全性を優先
- `any`型の仕様は避け、明示的な型定義を行か、本質的に型が不定の場合は、`zod`を用いてパースを行い、その結果を利用
- 状態や状態に伴うパラメータが存在するようなunion型を利用する

## テスト

### テスト対象
- ユースケース層の公開インターフェース
- 複雑なロジックを持つドメイン層のモデル/関数
- 複雑な操作を行うインフラ層のリポジトリ

### テスト範囲・方針
- 極力モックを使用せずに、Dockerやシミュレーターを使用することで実際のデータベース・外部APIとの統合テストを行う

### テストファイル/実行
- 実装ファイルが存在するディレクトリに`__tests__`ディレクトリを作成し、`*.test.ts`としてテストファイルを配置

### テスト構造
- テストフレームワークは`vitest`を使用
- 論理的なグループ化のために**ネストしたdescribeブロック**を使用
- **記述的なテスト名**を記述（ビジネスロジックは日本語、技術的な内容は英語）
- **包括的なエッジケース**とエラー条件を含める

```typescript
describe("<コンテキスト名>.<Domain/UseCase/Infra>", () => {
  describe("<対象の実装クラス/モデル/ユースケース名>", () => {
    test("具体的な動作の説明", () => {
      // テスト実装
    });
  });
});
```

## エラーハンドリング
- 各層のロジック上重要なエラー(ユーザーに通知・個別にアクションを取ってもらう必要があるものなど)は**カスタムエラー**を定義し、適切な情報を含める。
- 各層でのエラー変換等は行わない。`domain/<context>/errors.ts`にエラーをまとめて定義。
- カスタムエラーを`@repo/shared`に定義されている`CustomErrorBase`を継承して定義する。

```typescript
// **カスタムエラー定義**
import { CustomErrorBase } from "@repo/shared";
class UserValidationError extends CustomErrorBase {
  // コンストラクタ不要！
}

// **カスタムエラーの使用例**
import { throwIfCustomError } from "@shared";

try {
  await userUseCase.createUser(userData);
} catch (error) {
  if (error instanceof UserValidationError) {
    // エラーごとに個別の対処が必要な場合
  }
  // カスタムエラーは再throw, 及びそれ以外はErrorとしてthrow
  throwIfCustomError(error);
  throw new Error("Failed to create user", { cause: error });
}
```

## コメント

- パブリックインターフェースと複雑なロジックには**JSDocコメント**
- ビジネスロジックの説明には**日本語コメント**
- 技術的な実装詳細には**英語コメント**
- 自明なコメントは避け、「なぜ」に焦点を当てる

### コードドキュメント
```typescript
/**
 * ユーザーの権限を確認する
 * @param userId - 確認対象のユーザーID
 * @param resourceId - アクセス対象のリソースID
 * @returns 権限がある場合はtrue
 */
export async function checkPermission(userId: UserId, resourceId: ResourceId): Promise<boolean> {
  ...
}
```

