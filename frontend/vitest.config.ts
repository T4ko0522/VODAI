import path from "node:path";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: {
      "@": path.resolve(process.cwd(), "src"),
      "@v1": path.resolve(process.cwd(), "src/app/api/v1"),
      "server-only": path.resolve(process.cwd(), "src/__mocks__/server-only.ts"),
      // react-resizable-panels の package.json#exports は Node 条件で
      // edge-light（SSR 前提・isBrowser 固定 false）ビルドを返すため、Vitest
      // (Node プロセス上の jsdom) だとレイアウト計算が完了せず
      // "Panel size not found" で例外になる。実行時に `typeof window` を見て
      // 分岐する汎用 development ビルドへ強制的に解決する。
      "react-resizable-panels": path.resolve(process.cwd(), "node_modules/react-resizable-panels/dist/react-resizable-panels.development.js"),
    },
  },
  test: {
    environment: "jsdom",
    exclude: ["e2e/**", "**/node_modules/**", "**/.next/**", "**/_*.ts", "**/_*.tsx"],
    testTimeout: 30000,
    pool: "threads",
    coverage: {
      provider: "v8",
      include: ["src/**/*.{ts,tsx}"],
      exclude: [
        "src/**/*.test.{ts,tsx}",
        "src/**/__tests__/**",
        "src/__test-utils__/**",
        "src/__mocks__/**",
        "src/components/ui/**",
        "src/types/**",
        "src/**/*.d.ts",
        // Next.js ページ・レイアウト（Server Component / 薄いラッパー → E2E 向き）
        "src/app/**/page.tsx",
        "src/app/**/layout.tsx",
        // barrel export のみのファイル（ロジックなし）
        "src/components/icons/index.ts",
        "src/features/billing/index.ts",
        "src/features/editor/domains/*/index.ts",
        "src/features/editor/shared/index.ts",
        // Provider ラッパー（テスト側で暗黙的にカバー）
        "src/store/provider.tsx",
      ],
      reporter: ["text", "html", "json-summary"],
      reportsDirectory: "./coverage",
      thresholds: {
        lines: 10,
        functions: 10,
        branches: 10,
        statements: 10,
      },
    },
  },
});
