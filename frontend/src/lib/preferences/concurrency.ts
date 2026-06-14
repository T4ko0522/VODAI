/**
 * 並列実行数を制限して `Promise.allSettled` 相当の結果を得るためのヘルパー。
 * 主に bulk DELETE の self-DoS 防止 (SEC-OP-01 / SEC-CX-05) に用いる。
 */
export async function runWithConcurrency<T, R>(
  items: readonly T[],
  concurrency: number,
  worker: (item: T, index: number) => Promise<R>,
): Promise<PromiseSettledResult<R>[]> {
  if (concurrency < 1) {
    throw new Error("concurrency must be >= 1");
  }

  const results: PromiseSettledResult<R>[] = Array.from({ length: items.length });
  let cursor = 0;

  const runners = Array.from(
    { length: Math.min(concurrency, items.length) },
    async () => {
      while (cursor < items.length) {
        const index = cursor;
        cursor += 1;
        const item = items[index]!;
        try {
          const value = await worker(item, index);
          results[index] = { status: "fulfilled", value };
        }
        catch (reason) {
          results[index] = { status: "rejected", reason };
        }
      }
    },
  );

  await Promise.all(runners);
  return results;
}
