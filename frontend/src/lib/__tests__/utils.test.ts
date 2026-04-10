import { describe, expect, it } from "vitest";
import { cn } from "../utils";

describe("cn", () => {
  it("単一クラスをそのまま返す", () => {
    expect(cn("text-red-500")).toBe("text-red-500");
  });

  it("複数クラスを結合する", () => {
    expect(cn("p-4", "m-2")).toBe("p-4 m-2");
  });

  it("競合する Tailwind クラスをマージする", () => {
    expect(cn("p-4", "p-2")).toBe("p-2");
  });

  it("条件付きクラスを処理する", () => {
    expect(cn("flex", false && "hidden", "visible")).toBe("flex visible");
  });

  it("undefined と null を無視する", () => {
    expect(cn("flex", undefined, null, "block")).toBe("block");
  });

  it("空文字列を処理する", () => {
    expect(cn("", "text-sm")).toBe("text-sm");
  });

  it("引数なしで空文字列を返す", () => {
    expect(cn()).toBe("");
  });
});
