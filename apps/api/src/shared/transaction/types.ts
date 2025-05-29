import { AsyncLocalStorage } from "node:async_hooks";
import { Result } from "../result";

export type TransactionHandle = {
  readonly _brand: symbol;
};

export type Tx = TransactionHandle;

export interface TransactionManager {
  executeInTx<T>(fn: (tx: TransactionHandle) => Promise<T>): Promise<T>;
}

export class TransactionAdapter<NativeTx = unknown> {
  private txMap = new WeakMap<TransactionHandle, NativeTx>();

  public toHandle(tx: NativeTx): TransactionHandle {
    const handle: TransactionHandle = { _brand: Symbol("TransactionHandle") };
    this.txMap.set(handle, tx);
    return handle;
  }

  public toNative(handle: TransactionHandle): Result<NativeTx> {
    const tx = this.txMap.get(handle);
    if (!tx) {
      return Result.err(new Error("TransactionHandle is not valid or has been disposed."));
    }
    return Result.ok(tx);
  }
}

export type TransactionalDatabase<NativeTx> = {
  transaction<T>(fn: (tx: NativeTx) => Promise<T>): Promise<T>;
};

export class TransactionManagerAsyncLocalStorage<NativeTx = unknown> implements TransactionManager {
  private als = new AsyncLocalStorage<TransactionHandle>();

  private db: TransactionalDatabase<NativeTx>;
  public readonly txAdapter: TransactionAdapter<NativeTx>;

  constructor(db: TransactionalDatabase<NativeTx>, txContainer: TransactionAdapter<NativeTx>) {
    this.db = db;
    this.txAdapter = txContainer;
  }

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
