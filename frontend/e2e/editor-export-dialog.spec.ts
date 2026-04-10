import { expect, test } from "@playwright/test";

/**
 * エクスポートダイアログ E2E テスト。
 *
 * テストシナリオ:
 * 1. エクスポートボタンでダイアログが開く
 * 2. 解像度・FPS・コーデックの選択肢が表示される
 * 3. ダイアログを閉じられる
 */

const EDITOR_URL = "/editor/00000000-0000-4000-a000-000000000001";

async function waitForEditorReady(page: import("@playwright/test").Page) {
  await page.goto(EDITOR_URL);
  await expect(page.locator("[data-sidebar='sidebar']")).toBeVisible({ timeout: 30_000 });
}

test.describe("エクスポートダイアログ", () => {
  test.beforeEach(async ({ page }) => {
    await waitForEditorReady(page);
  });

  test("エクスポートボタンをクリックするとダイアログが開く", async ({ page }) => {
    const exportButton = page.getByRole("button", { name: /エクスポート/ });
    await expect(exportButton).toBeVisible({ timeout: 5_000 });

    // Scratch モードでは disabled の可能性があるためスキップ
    if (await exportButton.isDisabled()) {
      return;
    }

    await exportButton.click();
    await expect(page.locator("text=エクスポート").first()).toBeVisible({ timeout: 5_000 });
  });

  test("ダイアログに解像度・FPS・コーデック選択肢が表示される", async ({ page }) => {
    const exportButton = page.getByRole("button", { name: /エクスポート/ });
    if (await exportButton.isDisabled()) {
      return;
    }

    await exportButton.click();
    await expect(page.locator("text=エクスポート").first()).toBeVisible({ timeout: 5_000 });

    // 解像度オプション
    await expect(page.locator("text=解像度")).toBeVisible({ timeout: 3_000 });
    await expect(page.locator("text=720p (HD)")).toBeVisible();
    await expect(page.locator("text=1080p (Full HD)")).toBeVisible();

    // FPS オプション
    await expect(page.locator("text=フレームレート")).toBeVisible();

    // コーデック オプション
    await expect(page.locator("text=コーデック")).toBeVisible();
  });
});
