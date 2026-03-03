import { afterEach, describe, expect, it } from "vitest";

import {
  __getModuleCacheKeysForTests,
  __resetCdnModuleLoaderForTests,
  __setModuleCacheLimitForTests,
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

  it("上限超過時は LRU で最古のキャッシュを追い出す", async () => {
    __setModuleCacheLimitForTests(2);
    __setModuleImporterForTests(async (url) => ({ default: url }));

    await installDependencies(JSON.stringify({
      dependencies: {
        gsap: "^3.12.0",
      },
    }));
    await installDependencies(JSON.stringify({
      dependencies: {
        anime: "^3.2.0",
      },
    }));
    await installDependencies(JSON.stringify({
      dependencies: {
        clsx: "^2.1.0",
      },
    }));

    const keys = __getModuleCacheKeysForTests();
    expect(keys).toHaveLength(2);
    expect(keys).toContain("anime@3.2.0");
    expect(keys).toContain("clsx@2.1.0");
    expect(keys).not.toContain("gsap@3.12.0");
  });

  it("アクセスしたエントリは LRU 順序で更新される", async () => {
    __setModuleCacheLimitForTests(2);
    let attempts = 0;
    __setModuleImporterForTests(async (url) => {
      attempts += 1;
      return { default: url };
    });

    await installDependencies(JSON.stringify({
      dependencies: {
        gsap: "^3.12.0",
      },
    }));
    await installDependencies(JSON.stringify({
      dependencies: {
        anime: "^3.2.0",
      },
    }));
    await installDependencies(JSON.stringify({
      dependencies: {
        gsap: "^3.12.0",
      },
    }));
    await installDependencies(JSON.stringify({
      dependencies: {
        clsx: "^2.1.0",
      },
    }));

    const keys = __getModuleCacheKeysForTests();
    expect(keys).toHaveLength(2);
    expect(keys).toContain("gsap@3.12.0");
    expect(keys).toContain("clsx@2.1.0");
    expect(keys).not.toContain("anime@3.2.0");
    // gsap, anime, clsx の3回のみ fetch。3回目の gsap は cache hit。
    expect(attempts).toBe(3);
  });
});
