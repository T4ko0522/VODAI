// ビルド時に Chrome Headless Shell を /app/node_modules/.remotion に
// ダウンロードするためのスクリプト。実行時は read-only rootfs なので
// ここでダウンロードを済ませておく。
import { ensureBrowser } from "@remotion/renderer";

ensureBrowser()
  .then(() => {
    console.log("[ensure-browser] Remotion browser ready");
  })
  .catch((err: unknown) => {
    console.error("[ensure-browser] failed:", err);
    process.exit(1);
  });
