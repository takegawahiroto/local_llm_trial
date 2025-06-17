import { AsyncLocalStorage } from "node:async_hooks";

/**
 * トランザクション内での実行を抽象化するインターフェース
 */
export interface TransactionManager<NativeTx> {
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
  executeInTx<T>(fn: () => Promise<T>): Promise<T>;

  /**
   * 現在のネイティブトランザクションを取得
   *
   * トランザクションコンテキスト内でのみ有効。トランザクション外で呼び出された場合はエラーをスローする。
   *
   * @returns 現在のネイティブトランザクション
   */
  getCurrentTx(): NativeTx;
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
 * @template NativeTx - データベース固有のトランザクション型
 */
export class AsyncLocalStorageTransactionManager<NativeTx> implements TransactionManager<NativeTx> {
  private als = new AsyncLocalStorage<NativeTx>();
  private db: TransactionalDatabase<NativeTx>;

  /**
   * TransactionManagerAsyncLocalStorageを初期化
   *
   * @param db - トランザクション対応データベース接続
   */
  constructor(db: TransactionalDatabase<NativeTx>) {
    this.db = db;
  }

  public async executeInTx<T>(fn: () => Promise<T>): Promise<T> {
    const existingTx = this.als.getStore();
    if (existingTx) {
      return fn();
    }

    return this.db.transaction(async (nativeTx) => {
      return this.als.run(nativeTx, () => fn());
    });
  }

  public getCurrentTx(): NativeTx {
    const tx = this.als.getStore();
    if (!tx) {
      throw new Error(
        "Transaction handle is not available. This method must be called within a transaction context started by 'executeInTx'.",
      );
    }
    return tx;
  }
}
