import { afterEach, describe, expect, it } from "vitest";

import {
  __getModuleCacheKeysForTests,
  __resetCdnModuleLoaderForTests,
  __setModuleCacheLimitForTests,
  __setModuleImporterForTests,
  __setRetrySleepForTests,
  installDependencies,
} from "../services/cdn-module-loader";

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

    // 各 CDN で 1 回ずつ試行される（恒久失敗のためプロバイダ内リトライはなし）
    expect(attempts).toBe(3);
    expect(result.modules.gsap).toBeUndefined();
    expect(result.fetchErrors).toHaveLength(1);
    expect(result.fetchErrors[0]?.name).toBe("gsap");
  });

  it("esm.sh が失敗しても jsdelivr フォールバックで成功する", async () => {
    const urls: string[] = [];
    __setRetrySleepForTests(async () => {});
    __setModuleImporterForTests(async (url) => {
      urls.push(url);
      if (url.includes("esm.sh")) {
        throw new Error("503 Service Unavailable");
      }
      return { default: "ok" };
    });

    const result = await installDependencies(JSON.stringify({
      dependencies: {
        gsap: "^3.12.0",
      },
    }));

    expect(result.fetchErrors).toHaveLength(0);
    expect(result.modules.gsap).toBeTruthy();
    expect(urls.some(url => url.includes("esm.sh"))).toBe(true);
    expect(urls.some(url => url.includes("cdn.jsdelivr.net"))).toBe(true);
  });

  it("全 CDN 失敗時は結合されたエラーを返す", async () => {
    __setRetrySleepForTests(async () => {});
    __setModuleImporterForTests(async (url) => {
      throw new Error(`failed: ${url}`);
    });

    const result = await installDependencies(JSON.stringify({
      dependencies: {
        gsap: "^3.12.0",
      },
    }));

    expect(result.modules.gsap).toBeUndefined();
    expect(result.fetchErrors).toHaveLength(1);
    expect(result.fetchErrors[0]?.error).toContain("esm.sh");
    expect(result.fetchErrors[0]?.error).toContain("jsdelivr");
    expect(result.fetchErrors[0]?.error).toContain("unpkg");
  });

  it("上限超過時は LRU で最古のキャッシュを追い出す", async () => {
    __setModuleCacheLimitForTests(2);
    __setModuleImporterForTests(async url => ({ default: url }));

    await installDependencies(JSON.stringify({
      dependencies: {
        gsap: "^3.12.0",
      },
    }));
    await installDependencies(JSON.stringify({
      dependencies: {
        "framer-motion": "^11.0.0",
      },
    }));
    await installDependencies(JSON.stringify({
      dependencies: {
        three: "^0.170.0",
      },
    }));

    const keys = __getModuleCacheKeysForTests();
    expect(keys).toHaveLength(2);
    expect(keys).toContain("framer-motion@11.0.0");
    expect(keys).toContain("three@0.170.0");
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
        "framer-motion": "^11.0.0",
      },
    }));
    await installDependencies(JSON.stringify({
      dependencies: {
        gsap: "^3.12.0",
      },
    }));
    await installDependencies(JSON.stringify({
      dependencies: {
        three: "^0.170.0",
      },
    }));

    const keys = __getModuleCacheKeysForTests();
    expect(keys).toHaveLength(2);
    expect(keys).toContain("gsap@3.12.0");
    expect(keys).toContain("three@0.170.0");
    expect(keys).not.toContain("framer-motion@11.0.0");
    // gsap, framer-motion, three の3回のみ fetch。3回目の gsap は cache hit。
    expect(attempts).toBe(3);
  });
});
