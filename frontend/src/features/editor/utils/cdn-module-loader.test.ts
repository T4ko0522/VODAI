import { afterEach, describe, expect, it } from "vitest";

import {
  __resetCdnModuleLoaderForTests,
  __setModuleImporterForTests,
  __setRetrySleepForTests,
  installDependencies,
} from "./cdn-module-loader";

afterEach(() => {
  __resetCdnModuleLoaderForTests();
});

describe("installDependencies", () => {
  it("一時エラー時は指数バックオフでリトライして成功する", async () => {
    let attempts = 0;
    __setRetrySleepForTests(async () => {});
    __setModuleImporterForTests(async () => {
      attempts += 1;
      if (attempts < 3) {
        throw new Error("Failed to fetch dynamically imported module");
      }
      return { default: "ok" };
    });

    const result = await installDependencies(JSON.stringify({
      dependencies: {
        gsap: "^3.12.0",
      },
    }));

    expect(attempts).toBe(3);
    expect(result.fetchErrors).toHaveLength(0);
    expect(result.modules.gsap).toBeTruthy();
  });

  it("404 などの恒久失敗はリトライせずに失敗を返す", async () => {
    let attempts = 0;
    __setRetrySleepForTests(async () => {});
    __setModuleImporterForTests(async () => {
      attempts += 1;
      throw new Error("404 Not Found");
    });

    const result = await installDependencies(JSON.stringify({
      dependencies: {
        gsap: "^3.12.0",
      },
    }));

    expect(attempts).toBe(1);
    expect(result.modules.gsap).toBeUndefined();
    expect(result.fetchErrors).toHaveLength(1);
    expect(result.fetchErrors[0]?.name).toBe("gsap");
  });
});
