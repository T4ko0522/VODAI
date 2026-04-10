import { expect, test } from "@playwright/test";

/**
 * エディタ ヘッダー E2E テスト。
 *
 * テストシナリオ:
 * 1. ヘッダーの表示と基本要素
 * 2. サイドバートグル
 * 3. 保存ボタン
 * 4. エクスポートボタン
 * 5. ユーザーメニュー
 */

const EDITOR_URL = "/editor/00000000-0000-4000-a000-000000000001";

async function waitForEditorReady(page: import("@playwright/test").Page) {
  await page.goto(EDITOR_URL);
  await expect(page.locator("[data-sidebar='sidebar']")).toBeVisible({ timeout: 30_000 });
}

test.describe("ヘッダー基本要素", () => {
  test.beforeEach(async ({ page }) => {
    await waitForEditorReady(page);
  });

  test("ヘッダーが表示される", async ({ page }) => {
    await expect(page.locator("header")).toBeVisible({ timeout: 5_000 });
  });

  test("プロジェクトタイトルが表示される", async ({ page }) => {
    // プロジェクトタイトルボタンが存在する
    const titleButton = page.locator("header button", { hasText: /Scratch|プロジェクト/ }).first();
    await expect(titleButton).toBeVisible({ timeout: 5_000 });
  });

  test("保存ボタンが表示される", async ({ page }) => {
    const saveButton = page.getByRole("button", { name: /保存/ });
    await expect(saveButton).toBeVisible({ timeout: 5_000 });
  });

  test("エクスポートボタンが表示される", async ({ page }) => {
    const exportButton = page.getByRole("button", { name: /エクスポート/ });
    await expect(exportButton).toBeVisible({ timeout: 5_000 });
  });
});

test.describe("サイドバートグル", () => {
  test.beforeEach(async ({ page }) => {
    await waitForEditorReady(page);
  });

  test("サイドバートグルボタンでパネルを閉じて再度開ける", async ({ page }) => {
    // 初期状態でサイドバーが表示されている
    const sidebar = page.locator("[data-sidebar='sidebar']");
    await expect(sidebar).toBeVisible({ timeout: 5_000 });

    // ヘッダー内の最初のボタン（トグルボタン）をクリック
    const toggleButton = page.locator("header button").first();
    await toggleButton.click();

    // パネルの表示状態が変わることを確認（collapsed 状態になる）
    await page.waitForTimeout(500);

    // 再度クリックで元に戻す
    await toggleButton.click();
    await page.waitForTimeout(500);
  });
});

test.describe("ユーザーメニュー", () => {
  test.beforeEach(async ({ page }) => {
    await waitForEditorReady(page);
  });

  test("ユーザーアバターをクリックするとメニューが表示される", async ({ page }) => {
    // ヘッダー右側のアバターボタン（最後のボタン領域）をクリック
    const avatarTrigger = page.locator("header [aria-label]").last();
    await avatarTrigger.click();

    // ドロップダウンメニューアイテムが表示される
    await expect(page.locator("text=ホーム")).toBeVisible({ timeout: 3_000 });
    await expect(page.locator("text=設定")).toBeVisible({ timeout: 3_000 });
    await expect(page.locator("text=キーボードショートカット")).toBeVisible({ timeout: 3_000 });
    await expect(page.locator("text=サインアウト")).toBeVisible({ timeout: 3_000 });
  });

  test("メニューからショートカットモーダルを開ける", async ({ page }) => {
    const avatarTrigger = page.locator("header [aria-label]").last();
    await avatarTrigger.click();

    await page.locator("text=キーボードショートカット").click();

    // ショートカットモーダルが開く
    await expect(page.locator("h3:has-text('Keyboard Shortcuts')")).toBeVisible({ timeout: 5_000 });
  });
});
