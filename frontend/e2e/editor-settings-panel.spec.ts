import { expect, test } from "@playwright/test";

/**
 * エディタ 設定パネル E2E テスト。
 *
 * テストシナリオ:
 * 1. 設定パネルの表示
 * 2. プロジェクト設定フォームの存在
 * 3. キーボードショートカット参照セクション
 */

const EDITOR_URL = "/editor/00000000-0000-4000-a000-000000000001";

function sidebarNavButton(page: import("@playwright/test").Page, label: string) {
  return page.locator("[data-sidebar='menu-button']").filter({ hasText: label });
}

async function waitForEditorReady(page: import("@playwright/test").Page) {
  await page.goto(EDITOR_URL);
  await expect(page.locator("[data-sidebar='sidebar']")).toBeVisible({ timeout: 30_000 });
}

test.describe("設定パネル", () => {
  test.beforeEach(async ({ page }) => {
    await waitForEditorReady(page);
    await sidebarNavButton(page, "設定").click();
  });

  test("設定パネルが開きプロジェクト設定が表示される", async ({ page }) => {
    await expect(page.locator("text=プロジェクト名")).toBeVisible({ timeout: 5_000 });
  });

  test("アスペクト比の選択肢が表示される", async ({ page }) => {
    await expect(page.locator("text=アスペクト比")).toBeVisible({ timeout: 5_000 });
  });

  test("フレームレートの選択肢が表示される", async ({ page }) => {
    await expect(page.locator("text=フレームレート")).toBeVisible({ timeout: 5_000 });
  });

  test("キーボードショートカット参照セクションが存在する", async ({ page }) => {
    await expect(page.locator("text=キーボードショートカット")).toBeVisible({ timeout: 5_000 });
  });
});
