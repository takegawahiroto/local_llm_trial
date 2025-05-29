import { AsyncLocalStorage } from "node:async_hooks";
import { Result } from "../result";

/**
 * トランザクションハンドル
 * 
 * データベーストランザクションの抽象化されたハンドルを表します。
 * ブランド型を使用して型安全性を確保し、ネイティブトランザクション
 * オブジェクトとの直接的な結合を避けます。
 */
export type TransactionHandle = {
  readonly _brand: symbol;
};

/**
 * トランザクション型エイリアス
 * 
 * TransactionHandleの短縮形として使用されます。
 * コード全体での一貫性と可読性を向上させるために提供されています。
 */
export type Tx = TransactionHandle;

/**
 * トランザクション管理インターフェース
 * 
 * データベーストランザクションのライフサイクル管理を抽象化します。
 * 具体的なデータベース実装に依存しない統一されたトランザクション
 * 実行インターフェースを提供します。
 */
export interface TransactionManager {
  /**
   * トランザクション内で関数を実行
   * 
   * 指定された関数をデータベーストランザクション内で実行します。
   * トランザクションの開始、コミット、ロールバックは自動的に管理されます。
   * ネストしたトランザクション呼び出しの場合は、既存のトランザクションを再利用します。
   * 
   * @param fn - トランザクション内で実行する関数
   * @returns 関数の実行結果を含むPromise
   * @throws 関数内でエラーが発生した場合、トランザクションは自動的にロールバックされます
   */
  executeInTx<T>(fn: (tx: TransactionHandle) => Promise<T>): Promise<T>;
}

/**
 * トランザクションアダプター
 * 
 * ネイティブデータベーストランザクションオブジェクトと抽象化された
 * TransactionHandleの間の変換を管理します。WeakMapを使用して
 * メモリリークを防ぎながら、ハンドルとネイティブオブジェクトの
 * マッピングを維持します。
 * 
 * @template NativeTx - ネイティブトランザクション型（デフォルト: unknown）
 */
export class TransactionAdapter<NativeTx = unknown> {
  /**
   * ハンドルとネイティブトランザクションのマッピング
   * 
   * WeakMapを使用することで、ハンドルが参照されなくなった際の
   * 自動的なガベージコレクションを可能にします。
   */
  private txMap = new WeakMap<TransactionHandle, NativeTx>();

  /**
   * ネイティブトランザクションからハンドルを作成
   * 
   * データベース固有のトランザクションオブジェクトを受け取り、
   * 抽象化されたTransactionHandleを生成します。生成されたハンドルは
   * 内部的にネイティブトランザクションとマッピングされます。
   * 
   * @param tx - ネイティブトランザクションオブジェクト
   * @returns 新しく生成されたTransactionHandle
   */
  public toHandle(tx: NativeTx): TransactionHandle {
    const handle: TransactionHandle = { _brand: Symbol("TransactionHandle") };
    this.txMap.set(handle, tx);
    return handle;
  }

  /**
   * ハンドルからネイティブトランザクションを取得
   * 
   * TransactionHandleを受け取り、対応するネイティブトランザクション
   * オブジェクトを取得します。ハンドルが無効または破棄されている場合は
   * エラーを返します。
   * 
   * @param handle - 変換するTransactionHandle
   * @returns ネイティブトランザクションまたはエラーを含むResult
   */
  public toNative(handle: TransactionHandle): Result<NativeTx> {
    const tx = this.txMap.get(handle);
    if (!tx) {
      return Result.err(new Error("TransactionHandle is not valid or has been disposed."));
    }
    return Result.ok(tx);
  }
}

/**
 * トランザクション対応データベースインターフェース
 * 
 * データベーストランザクション機能を提供するデータベース接続の
 * 抽象化インターフェースです。具体的なデータベース実装（PostgreSQL、
 * MySQL等）に依存しない統一されたトランザクション実行機能を定義します。
 * 
 * @template NativeTx - データベース固有のトランザクション型
 */
export type TransactionalDatabase<NativeTx> = {
  /**
   * トランザクション内で関数を実行
   * 
   * データベース固有のトランザクション機能を使用して、指定された関数を
   * トランザクション内で実行します。関数が正常に完了した場合はコミット、
   * エラーが発生した場合は自動的にロールバックを行います。
   * 
   * @param fn - トランザクション内で実行する関数
   * @returns 関数の実行結果を含むPromise
   */
  transaction<T>(fn: (tx: NativeTx) => Promise<T>): Promise<T>;
};

/**
 * AsyncLocalStorageベースのトランザクション管理実装
 * 
 * Node.jsのAsyncLocalStorageを使用してトランザクションコンテキストを管理する
 * TransactionManagerの実装です。非同期処理チェーン全体でトランザクション
 * ハンドルを自動的に伝播し、ネストしたトランザクション呼び出しを適切に処理します。
 * 
 * @template NativeTx - データベース固有のトランザクション型（デフォルト: unknown）
 */
export class TransactionManagerAsyncLocalStorage<NativeTx = unknown> implements TransactionManager {
  /**
   * 非同期ローカルストレージ
   * 
   * 現在のトランザクションハンドルを非同期実行コンテキスト内で
   * 自動的に伝播するために使用されます。
   */
  private als = new AsyncLocalStorage<TransactionHandle>();

  /**
   * データベース接続インスタンス
   * 
   * トランザクション実行のためのデータベース接続を保持します。
   */
  private db: TransactionalDatabase<NativeTx>;
  
  /**
   * トランザクションアダプター
   * 
   * ネイティブトランザクションとTransactionHandleの変換を管理します。
   * 読み取り専用として公開され、リポジトリ層での変換処理に使用されます。
   */
  public readonly txAdapter: TransactionAdapter<NativeTx>;

  /**
   * TransactionManagerAsyncLocalStorageのコンストラクタ
   * 
   * データベース接続とトランザクションアダプターを受け取り、
   * AsyncLocalStorageベースのトランザクション管理を初期化します。
   * 
   * @param db - トランザクション対応データベース接続
   * @param txContainer - トランザクションアダプターインスタンス
   */
  constructor(db: TransactionalDatabase<NativeTx>, txContainer: TransactionAdapter<NativeTx>) {
    this.db = db;
    this.txAdapter = txContainer;
  }

  /**
   * トランザクション内で関数を実行
   * 
   * 指定された関数をデータベーストランザクション内で実行します。
   * 既存のトランザクションコンテキストが存在する場合はそれを再利用し、
   * 存在しない場合は新しいトランザクションを開始します。
   * 
   * AsyncLocalStorageを使用することで、関数内で呼び出される他の関数でも
   * 同じトランザクションハンドルが自動的に利用可能になります。
   * 
   * @param fn - トランザクション内で実行する関数
   * @returns 関数の実行結果を含むPromise
   * @throws 関数内でエラーが発生した場合、トランザクションは自動的にロールバックされます
   */
  async executeInTx<T>(fn: (tx: TransactionHandle) => Promise<T>): Promise<T> {
    const existingTx = this.als.getStore();
    if (existingTx) {
      return fn(existingTx);
    }

    return this.db.transaction(async (nativeTx) => {
      const tx = this.txAdapter.toHandle(nativeTx);
      return this.als.run(tx, () => fn(tx));
    });
  }
}
