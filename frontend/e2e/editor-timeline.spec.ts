import { expect, test } from "@playwright/test";

/**
 * エディタ タイムライン機能 E2E テスト。
 *
 * テストシナリオ:
 * 1. タイムラインの表示
 * 2. ステータスバーの情報表示
 * 3. ツールバーのタイムコード・ズーム表示
 * 4. 空タイムラインのプレースホルダー表示
 */

const EDITOR_URL = "/editor/00000000-0000-4000-a000-000000000001";

async function waitForEditorReady(page: import("@playwright/test").Page) {
  await page.goto(EDITOR_URL);
  await expect(page.locator("[data-sidebar='sidebar']")).toBeVisible({ timeout: 30_000 });
}

test.describe("タイムライン表示", () => {
  test.beforeEach(async ({ page }) => {
    await waitForEditorReady(page);
  });

  test("タイムライン領域が表示される", async ({ page }) => {
    const timeline = page.locator("[aria-label='Video timeline']");
    await expect(timeline).toBeVisible({ timeout: 10_000 });
  });

  test("ステータスバーにトラック数が表示される", async ({ page }) => {
    const statusBar = page.locator("[role='status']");
    await expect(statusBar).toBeVisible({ timeout: 10_000 });
    await expect(statusBar.locator("text=/\\d+\\s+tracks/")).toBeVisible({ timeout: 5_000 });
  });

  test("ステータスバーにクリップ数が表示される", async ({ page }) => {
    const statusBar = page.locator("[role='status']");
    await expect(statusBar).toBeVisible({ timeout: 10_000 });
    await expect(statusBar.locator("text=/\\d+\\s+clips/")).toBeVisible({ timeout: 5_000 });
  });

  test("ステータスバーにFPSが表示される", async ({ page }) => {
    const statusBar = page.locator("[role='status']");
    await expect(statusBar).toBeVisible({ timeout: 10_000 });
    await expect(statusBar.locator("text=/\\d+\\s+fps/")).toBeVisible({ timeout: 5_000 });
  });

  test("ステータスバーにズームレベルが表示される", async ({ page }) => {
    const statusBar = page.locator("[role='status']");
    await expect(statusBar).toBeVisible({ timeout: 10_000 });
    await expect(statusBar.locator("text=/Zoom:/")).toBeVisible({ timeout: 5_000 });
  });

  test("空タイムラインにプレースホルダーが表示される", async ({ page }) => {
    await expect(page.locator("text=タイムラインにクリップを追加してください")).toBeVisible({ timeout: 10_000 });
  });
});

test.describe("タイムラインツールバー", () => {
  test.beforeEach(async ({ page }) => {
    await waitForEditorReady(page);
  });

  test("タイムコード表示が存在する", async ({ page }) => {
    const timeline = page.locator("[aria-label='Video timeline']");
    // タイムコード (00:00:00 形式) が表示される — 複数あるので first()
    await expect(timeline.locator("text=/\\d{2}:\\d{2}:\\d{2}/").first()).toBeVisible({ timeout: 5_000 });
  });

  test("ズームコントロールが表示される", async ({ page }) => {
    const timeline = page.locator("[aria-label='Video timeline']");
    // TimelineToolbar にズームレベルが "NNpx/s" 形式で表示される
    await expect(timeline.locator("text=/\\d+px\\/s/")).toBeVisible({ timeout: 5_000 });
  });

  test("タブ切り替え（タイムライン / 問題）が動作する", async ({ page }) => {
    const timeline = page.locator("[aria-label='Video timeline']");

    // デフォルトは「タイムライン」タブ
    const timelineTab = timeline.locator("button:has-text('タイムライン')");
    const errorsTab = timeline.locator("button:has-text('問題')");

    await expect(timelineTab).toBeVisible({ timeout: 5_000 });
    await expect(errorsTab).toBeVisible({ timeout: 5_000 });

    // 「問題」タブに切り替え
    await errorsTab.click();

    // 「タイムライン」タブに戻す
    await timelineTab.click();
  });

  test("Undo/Redo ボタンが表示される", async ({ page }) => {
    const timeline = page.locator("[aria-label='Video timeline']");

    // Undo/Redo ボタンは初期状態で disabled（履歴がないため）
    // ボタン自体が存在することを確認
    const undoRedoGroup = timeline.locator("div:has(> button:disabled)").first();
    await expect(undoRedoGroup).toBeVisible({ timeout: 5_000 });
  });
});
