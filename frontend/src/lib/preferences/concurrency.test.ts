import { describe, expect, it, vi } from "vitest";
import { runWithConcurrency } from "./concurrency";

describe("runWithConcurrency", () => {
  it("全件 fulfilled を順序通り返す", async () => {
    const items = [1, 2, 3, 4, 5];
    const results = await runWithConcurrency(items, 2, async value => value * 10);

    expect(results).toHaveLength(5);
    expect(results.map(r => (r.status === "fulfilled" ? r.value : null))).toEqual([
      10,
      20,
      30,
      40,
      50,
    ]);
  });

  it("rejected 要素が混在しても他の要素は完走する", async () => {
    const items = [1, 2, 3, 4];
    const results = await runWithConcurrency(items, 2, async (value) => {
      if (value === 2)
        throw new Error("boom");
      return value;
    });

    expect(results[0]).toEqual({ status: "fulfilled", value: 1 });
    expect(results[1]?.status).toBe("rejected");
    expect(results[2]).toEqual({ status: "fulfilled", value: 3 });
    expect(results[3]).toEqual({ status: "fulfilled", value: 4 });
  });

  it("空配列は空結果を返す", async () => {
    const worker = vi.fn(async (value: number) => value);
    const results = await runWithConcurrency([], 5, worker);
    expect(results).toEqual([]);
    expect(worker).not.toHaveBeenCalled();
  });

  it("concurrency が要素数を超えても動く", async () => {
    const items = [1, 2];
    const results = await runWithConcurrency(items, 10, async value => value);
    expect(results.map(r => (r.status === "fulfilled" ? r.value : null))).toEqual([1, 2]);
  });

  it("concurrency=1 は逐次実行になり、同時実行数が 1 を超えない", async () => {
    const items = [1, 2, 3];
    let inFlight = 0;
    let maxInFlight = 0;

    await runWithConcurrency(items, 1, async (value) => {
      inFlight += 1;
      maxInFlight = Math.max(maxInFlight, inFlight);
      await Promise.resolve();
      inFlight -= 1;
      return value;
    });

    expect(maxInFlight).toBe(1);
  });

  it("concurrency=5 で同時実行数が 5 を超えない", async () => {
    const items = Array.from({ length: 20 }, (_, i) => i);
    let inFlight = 0;
    let maxInFlight = 0;

    await runWithConcurrency(items, 5, async (value) => {
      inFlight += 1;
      maxInFlight = Math.max(maxInFlight, inFlight);
      await Promise.resolve();
      await Promise.resolve();
      inFlight -= 1;
      return value;
    });

    expect(maxInFlight).toBeLessThanOrEqual(5);
    expect(maxInFlight).toBeGreaterThan(0);
  });

  it("concurrency < 1 はエラーで弾く", async () => {
    await expect(runWithConcurrency([1], 0, async value => value)).rejects.toThrow(
      "concurrency must be >= 1",
    );
  });
});
