/**
 * 型解決のフォールバック（idb-keyval の型宣言が見つからない環境用）
 * パッケージ本体は node_modules/idb-keyval に型定義を同梱しています。
 */
declare module "idb-keyval" {
  export type UseStore = <T>(
    txMode: IDBTransactionMode,
    callback: (store: IDBObjectStore) => T | PromiseLike<T>,
  ) => Promise<T>;

  export function get<T = unknown>(
    key: IDBValidKey,
    customStore?: UseStore,
  ): Promise<T | undefined>;

  export function set(
    key: IDBValidKey,
    value: unknown,
    customStore?: UseStore,
  ): Promise<void>;

  export function del(key: IDBValidKey, customStore?: UseStore): Promise<void>;
}
