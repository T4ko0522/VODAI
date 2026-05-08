import { expect, test } from "@playwright/test";

/**
 * エディタ サイドバーナビゲーション E2E テスト。
 *
 * 注意: デフォルトの activeView は "media" で isPanelOpen は true。
 * つまりメディアパネルは初期状態で開いている。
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

test.describe("サイドバーナビゲーション", () => {
  test.beforeEach(async ({ page }) => {
    await waitForEditorReady(page);
  });

  test("ファイルパネルを開くとファイルツリーが表示される", async ({ page }) => {
    await sidebarNavButton(page, "ファイル").click();
    await expect(page.locator("text=package.json")).toBeVisible({ timeout: 5_000 });
  });

  test("メディアパネルを開くとインポートボタンが表示される", async ({ page }) => {
    // デフォルトで media が active なので、一度別パネルに切り替えてから戻す
    await sidebarNavButton(page, "ファイル").click();
    await expect(page.locator("text=package.json")).toBeVisible({ timeout: 5_000 });

    await sidebarNavButton(page, "メディア").click();
    await expect(page.getByRole("button", { name: "メディアをインポート" }).first()).toBeVisible({ timeout: 5_000 });
  });

  test("フォントパネルを開くとフォント関連UIが表示される", async ({ page }) => {
    await sidebarNavButton(page, "フォント").click();
    // panel-text のプレビュー文言で開閉を判定
    await expect(page.locator("text=プレビューテキスト")).toBeVisible({ timeout: 5_000 });
  });

  test("設定パネルを開くと設定UIが表示される", async ({ page }) => {
    await sidebarNavButton(page, "設定").click();
    // settings-panel のプロジェクト名ラベルで開閉を判定
    await expect(page.locator("text=プロジェクト名")).toBeVisible({ timeout: 5_000 });
  });

  test("パネル間を切り替えられる", async ({ page }) => {
    // ファイルパネルを開く
    await sidebarNavButton(page, "ファイル").click();
    await expect(page.locator("text=package.json")).toBeVisible({ timeout: 5_000 });

    // テキストパネルに切り替え
    await sidebarNavButton(page, "フォント").click();
    await page.waitForTimeout(500);

    // ファイルパネルに戻る
    await sidebarNavButton(page, "ファイル").click();
    await expect(page.locator("text=package.json")).toBeVisible({ timeout: 5_000 });
  });

  test("同じパネルを再クリックするとパネルが閉じる", async ({ page }) => {
    // ファイルパネルを開く
    await sidebarNavButton(page, "ファイル").click();
    await expect(page.locator("text=package.json")).toBeVisible({ timeout: 5_000 });

    // 同じボタンを再クリックでトグル
    await sidebarNavButton(page, "ファイル").click();
    // パネルが閉じた（package.json が非表示になる）
    await expect(page.locator("text=package.json")).not.toBeVisible({ timeout: 5_000 });
  });
});
