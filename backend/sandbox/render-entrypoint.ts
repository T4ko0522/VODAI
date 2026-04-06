/**
 * Build Sandbox エントリポイント
 *
 * 使い捨てコンテナ内で実行される。
 * /input/ からワークスペースファイルとレンダリング設定を読み取り、
 * Remotion SSR で mp4 を /output/output.mp4 に書き出す。
 *
 * exit 0: 成功
 * exit 1: エラー（stderr にエラー情報を出力）
 */

import { readFileSync, existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { bundle } from "@remotion/bundler";
import { renderMedia, selectComposition } from "@remotion/renderer";

const INPUT_DIR = "/input";
const OUTPUT_DIR = "/output";
const CONFIG_PATH = join(INPUT_DIR, "render-config.json");

type RenderConfig = {
  compositionId: string;
  fps: number;
  width: number;
  height: number;
  codec: "h264" | "h265";
};

function loadConfig(): RenderConfig {
  if (!existsSync(CONFIG_PATH)) {
    throw new Error(`render-config.json not found at ${CONFIG_PATH}`);
  }
  const raw = readFileSync(CONFIG_PATH, "utf-8");
  const parsed: unknown = JSON.parse(raw);

  if (
    typeof parsed !== "object" ||
    parsed === null ||
    !("compositionId" in parsed) ||
    !("fps" in parsed) ||
    !("width" in parsed) ||
    !("height" in parsed) ||
    !("codec" in parsed)
  ) {
    throw new Error("Invalid render-config.json structure");
  }

  return parsed as RenderConfig;
}

async function main(): Promise<void> {
  const config = loadConfig();

  const entryPoint = join(INPUT_DIR, "src", "index.tsx");
  if (!existsSync(entryPoint)) {
    throw new Error(`Entry point not found: ${entryPoint}`);
  }

  // /tmp/remotion-bundle にバンドル出力（tmpfs 上）
  const bundleDir = "/tmp/remotion-bundle";
  mkdirSync(bundleDir, { recursive: true });

  console.log("[sandbox] Bundling workspace...");
  const bundleLocation = await bundle({
    entryPoint,
    outDir: bundleDir,
    // ワークスペースの public/ を静的ファイルとして提供
    publicDir: join(INPUT_DIR, "public"),
  });

  console.log("[sandbox] Selecting composition...");
  const composition = await selectComposition({
    serveUrl: bundleLocation,
    id: config.compositionId,
  });

  // 解像度を設定で上書き
  const overriddenComposition = {
    ...composition,
    width: config.width,
    height: config.height,
    fps: config.fps,
  };

  mkdirSync(OUTPUT_DIR, { recursive: true });
  const outputPath = join(OUTPUT_DIR, "output.mp4");

  console.log(
    `[sandbox] Rendering ${config.width}x${config.height}@${config.fps}fps (${config.codec})...`,
  );

  await renderMedia({
    composition: overriddenComposition,
    serveUrl: bundleLocation,
    codec: config.codec === "h265" ? "h265" : "h264",
    outputLocation: outputPath,
  });

  console.log(`[sandbox] Render complete: ${outputPath}`);
}

main().catch((err: unknown) => {
  const message = err instanceof Error ? err.message : String(err);
  // エラー情報を構造化して stderr に出力（Orchestrator が収集）
  const errorOutput = JSON.stringify({
    error: true,
    message,
    timestamp: new Date().toISOString(),
  });
  process.stderr.write(errorOutput + "\n");
  process.exit(1);
});
