import { expect, test } from "@playwright/test";

/**
 * エディタ タイムライン機能 E2E テスト。
 *
 * テストシナリオ:
 * 1. タイムラインの表示とツールバー
 * 2. ステータスバーの情報表示
 * 3. ツールバーのコントロール操作
 * 4. ズーム操作
 * 5. 空タイムラインのプレースホルダー表示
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

  test("ツール切り替え (Select/Razor) が動作する", async ({ page }) => {
    const timeline = page.locator("[aria-label='Video timeline']");

    // デフォルトは Select ツール
    await expect(timeline.locator("text=SELECT")).toBeVisible({ timeout: 5_000 });

    // Razor ツールに切り替え
    await timeline.locator("[title='Toggle Razor Tool (C)']").click();
    await expect(timeline.locator("text=RAZOR")).toBeVisible({ timeout: 3_000 });

    // Select ツールに戻す
    await timeline.locator("[title='Toggle Razor Tool (C)']").click();
    await expect(timeline.locator("text=SELECT")).toBeVisible({ timeout: 3_000 });
  });

  test("Split ボタンが存在する", async ({ page }) => {
    const timeline = page.locator("[aria-label='Video timeline']");
    await expect(timeline.locator("[title='Split at Playhead (S)']")).toBeVisible({ timeout: 5_000 });
  });

  test("スナップトグルが動作する", async ({ page }) => {
    const timeline = page.locator("[aria-label='Video timeline']");
    const snapBtn = timeline.locator("[title='Toggle Snapping (N)']");
    await expect(snapBtn).toBeVisible({ timeout: 5_000 });
    await snapBtn.click();
    await snapBtn.click();
  });

  test("ズームコントロールが表示される", async ({ page }) => {
    const timeline = page.locator("[aria-label='Video timeline']");
    await expect(timeline.locator("text=/\\d+px\\/s/")).toBeVisible({ timeout: 5_000 });
  });

  test("Shortcuts ボタンが表示される", async ({ page }) => {
    const timeline = page.locator("[aria-label='Video timeline']");
    await expect(timeline.locator("text=Shortcuts")).toBeVisible({ timeout: 5_000 });
  });
});
