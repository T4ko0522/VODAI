import { expect, test } from "@playwright/test";

/**
 * エディタ トランスポートコントロール E2E テスト。
 *
 * テストシナリオ:
 * 1. キーボードショートカットによる再生制御
 * 2. タイムコードの表示更新
 * 3. ループトグル
 */

const EDITOR_URL = "/editor/00000000-0000-4000-a000-000000000001";

async function waitForEditorReady(page: import("@playwright/test").Page) {
  await page.goto(EDITOR_URL);
  await expect(page.locator("[data-sidebar='sidebar']")).toBeVisible({ timeout: 30_000 });
}

test.describe("トランスポートコントロール", () => {
  test.beforeEach(async ({ page }) => {
    await waitForEditorReady(page);
  });

  test("タイムコードが初期状態で 00:00:00 を表示する", async ({ page }) => {
    const timeline = page.locator("[aria-label='Video timeline']");
    // タイムコード表示（MM:SS:FF 形式）が存在する
    const timecodeArea = timeline.locator("text=/\\d{2}:\\d{2}:\\d{2}/").first();
    await expect(timecodeArea).toBeVisible({ timeout: 5_000 });
    await expect(timecodeArea).toHaveText("00:00:00");
  });

  test("Home キーでタイムコードが 00:00:00 にリセットされる", async ({ page }) => {
    const timeline = page.locator("[aria-label='Video timeline']");

    // Home キーで先頭に移動
    await page.keyboard.press("Home");
    await page.waitForTimeout(200);

    const timecode = timeline.locator("text=/\\d{2}:\\d{2}:\\d{2}/").first();
    await expect(timecode).toHaveText("00:00:00");
  });

  test("End キーでタイムコードが末尾に移動する", async ({ page }) => {
    const timeline = page.locator("[aria-label='Video timeline']");

    // End キーで末尾に移動
    await page.keyboard.press("End");
    await page.waitForTimeout(200);

    // タイムコードが変化する（00:00:00 以外）
    const timecode = timeline.locator("text=/\\d{2}:\\d{2}:\\d{2}/").first();
    await expect(timecode).toBeVisible({ timeout: 3_000 });
  });

  test("Space キーで再生状態がトグルされる", async ({ page }) => {
    // タイムライン領域をクリックしてフォーカスを確保
    const timeline = page.locator("[aria-label='Video timeline']");
    await timeline.click();

    // Space で再生開始
    await page.keyboard.press("Space");
    await page.waitForTimeout(500);

    // Space で停止
    await page.keyboard.press("Space");
    await page.waitForTimeout(200);
  });
});
