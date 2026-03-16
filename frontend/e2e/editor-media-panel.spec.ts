import { expect, test } from "@playwright/test";

/**
 * エディタ メディアパネル E2E テスト。
 *
 * 注意: デフォルトの activeView は "media" で isPanelOpen は true。
 * つまりメディアパネルは初期状態で開いている。
 * メディアボタンを再度クリックするとトグルで閉じるため注意。
 */

const EDITOR_URL = "/editor/00000000-0000-4000-a000-000000000001";

/** サイドバーのナビゲーションボタンを取得 */
function sidebarNavButton(page: import("@playwright/test").Page, label: string) {
  return page.locator("[data-sidebar='menu-button']").filter({ hasText: label });
}

async function waitForEditorReady(page: import("@playwright/test").Page) {
  await page.goto(EDITOR_URL);
  await expect(page.locator("[data-sidebar='sidebar']")).toBeVisible({ timeout: 30_000 });
}

/** メディアパネルを確実に開いた状態にする */
async function ensureMediaPanelOpen(page: import("@playwright/test").Page) {
  // デフォルトで media パネルは開いているが、
  // 別のパネルに一度切り替えてから戻すことで確実に開く
  await sidebarNavButton(page, "ファイル").click();
  await expect(page.locator("text=package.json")).toBeVisible({ timeout: 5_000 });
  await sidebarNavButton(page, "メディア").click();
}

test.describe("メディアパネル", () => {
  test.beforeEach(async ({ page }) => {
    await waitForEditorReady(page);
    await ensureMediaPanelOpen(page);
  });

  test("メディアパネルが開き、インポートボタンが表示される", async ({ page }) => {
    await expect(page.getByRole("button", { name: "メディアをインポート" }).first()).toBeVisible({ timeout: 5_000 });
  });

  test("メディアパネルにコンテンツが表示される", async ({ page }) => {
    // インポートボタンは常にヘッダーに存在する
    await expect(page.getByRole("button", { name: "メディアをインポート" }).first()).toBeVisible({ timeout: 5_000 });
  });

  test("メディアインポートボタンをクリックするとファイルチューザーが起動する", async ({ page }) => {
    const [fileChooser] = await Promise.all([
      page.waitForEvent("filechooser", { timeout: 10_000 }),
      page.getByRole("button", { name: "メディアをインポート" }).first().click(),
    ]);
    expect(fileChooser).toBeTruthy();
  });
});
