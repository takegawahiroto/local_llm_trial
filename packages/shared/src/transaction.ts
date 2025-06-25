import { AsyncLocalStorage } from "node:async_hooks";

/**
 * トランザクションハンドル
 *
 * ネイティブトランザクション型をUseCase層で直接操作しないために抽象化する型。
 * TransactionAdapterを通じてネイティブトランザクション型と相互変換して利用する。
 *
 * TransactionManagerの実装がネイティブトランザクション型を作成し、
 * TransactionAdapterに登録、UseCase層からInfra層に渡され、
 * Infra層で再度ネイティブトランザクション型に変換される。
 */
export type TransactionHandle = {
  readonly _brand: symbol;
};

/**
 * TransactionHandleの短縮形
 */
export type Tx = TransactionHandle;

/**
 * トランザクション内での実行を抽象化するインターフェース
 */
export interface TransactionManager {
  /**
   * トランザクション内で関数を実行
   *
   * 指定された関数をデータベーストランザクション内で実行する際に利用できるメソッド。
   *
   * 以下の制約を満たすように実装する。出来ない場合は明示的に説明を記述すること
   * - トランザクションの開始、コミットは自動的に行われる。
   * - 関数内でthrowされた場合、トランザクションは自動的にロールバックされる
   *
   * @param fn - トランザクション内で実行する関数
   * @returns 関数の実行結果を含むPromise
   */
  executeInTx<T>(fn: (tx: TransactionHandle) => Promise<T>): Promise<T>;
}

/**
 * トランザクションアダプター
 *
 * ネイティブトランザクション型と抽象化されたTransactionHandleの
 * 相互変換を行う具象クラス
 *
 * @template NativeTx - ネイティブトランザクション型
 */
export interface TransactionAdapter<NativeTx> {
  /**
   * ネイティブトランザクションからハンドルを作成
   *
   * @param tx - ネイティブトランザクションオブジェクト
   * @returns 新しく生成されたTransactionHandle
   */
  toHandle(tx: NativeTx): TransactionHandle;

  /**
   * ハンドルからネイティブトランザクションを取得
   *
   * @param handle - 変換するTransactionHandle
   * @returns ネイティブトランザクション
   * @throws エラー - ハンドルが存在しない場合はErrorをスロー
   */
  toNative(handle: TransactionHandle): NativeTx;
}

/**
 * トランザクション対応データベースインターフェース
 */
export type TransactionalDatabase<NativeTx> = {
  /**
   * トランザクション内で関数を実行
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
 * ハンドルを自動的に伝播し、トランザクションがすでに開始されている場合、
 * 新たに開始せずに既存のトランザクションを再利用します。
 *
 * @template NativeTx - データベース固有のトランザクション型（デフォルト: unknown）
 */
export class AsyncLocalStorageTransactionManager<NativeTx>
  implements TransactionManager, TransactionAdapter<NativeTx>
{
  private db: TransactionalDatabase<NativeTx>;
  public readonly marker: symbol | undefined;

  private als = new AsyncLocalStorage<TransactionHandle>();
  private txMap = new WeakMap<TransactionHandle, NativeTx>();

  /**
   * TransactionManagerAsyncLocalStorageを初期化
   *
   * @param db - トランザクション対応データベース接続
   * @param marker - オプションのマーカーシンボル
   */
  constructor(db: TransactionalDatabase<NativeTx>, marker?: symbol) {
    this.db = db;
    this.marker = marker;
  }

  /**
   * ネイティブトランザクションからハンドルを作成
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
   * @param handle - 変換するTransactionHandle
   * @returns ネイティブトランザクション
   * @throws エラー - ハンドルが存在しない場合はErrorをスロー
   */
  public toNative(handle: TransactionHandle): NativeTx {
    const tx = this.txMap.get(handle);
    if (tx === undefined) {
      throw new Error("TransactionHandle does not exist or has expired");
    }
    return tx;
  }

  async executeInTx<T>(fn: (tx: TransactionHandle) => Promise<T>): Promise<T> {
    const existingTx = this.als.getStore();
    if (existingTx) {
      return fn(existingTx);
    }

    return this.db.transaction(async (nativeTx) => {
      const tx = this.toHandle(nativeTx);
      return this.als.run(tx, () => fn(tx));
    });
  }
}

/**
 * モック/Transaction不要なケースで利用するTransactionManagerの実装
 *
 * ハンドル管理はAsyncLocalStorageが利用されるが、型変換以外の機能は存在しない。
 * ネイティブトランザクション型は`unknown`で、一切の機能を持たない。
 *
 */
export class NoopTransactionManager implements TransactionManager, TransactionAdapter<unknown> {
  public readonly marker: symbol | undefined;

  private als = new AsyncLocalStorage<TransactionHandle>();
  private txMap = new WeakMap<TransactionHandle, unknown>();

  /**
   * 初期化
   * @param marker - オプションのマーカーシンボル, 特定ケースでインスタンスの判別に利用
   */
  constructor(marker?: symbol) {
    this.marker = marker;
  }

  /**
   * ネイティブトランザクションからハンドルを作成
   *
   * @param tx - ネイティブトランザクションオブジェクト
   * @returns 新しく生成されたTransactionHandle
   */
  public toHandle(tx: unknown): TransactionHandle {
    const handle: TransactionHandle = { _brand: Symbol("TransactionHandle") };
    this.txMap.set(handle, tx);
    return handle;
  }

  /**
   * ハンドルからネイティブトランザクションを取得
   *
   * @param handle - 変換するTransactionHandle
   * @returns ネイティブトランザクション
   * @throws エラー - ハンドルが存在しない場合はErrorをスロー
   */
  public toNative(handle: TransactionHandle): unknown {
    const tx = this.txMap.get(handle);
    if (tx === undefined) {
      throw new Error("TransactionHandle does not exist or has expired");
    }
    return tx;
  }

  async executeInTx<T>(fn: (tx: TransactionHandle) => Promise<T>): Promise<T> {
    const existingTx = this.als.getStore();
    if (existingTx) {
      return fn(existingTx);
    }

    const tx = this.toHandle({});
    return this.als.run(tx, () => fn(tx));
  }
}
