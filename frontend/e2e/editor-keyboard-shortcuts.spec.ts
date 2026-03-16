import { expect, test } from "@playwright/test";

/**
 * エディタ キーボードショートカット E2E テスト。
 *
 * テストシナリオ:
 * 1. Shortcuts ボタンでモーダルを開く
 * 2. Done ボタンまたは背景クリックでモーダルを閉じる
 * 3. モーダル内のショートカット一覧確認
 */

const EDITOR_URL = "/editor/00000000-0000-4000-a000-000000000001";

async function waitForEditorReady(page: import("@playwright/test").Page) {
  await page.goto(EDITOR_URL);
  await expect(page.locator("[data-sidebar='sidebar']")).toBeVisible({ timeout: 30_000 });
}

test.describe("キーボードショートカット", () => {
  test.beforeEach(async ({ page }) => {
    await waitForEditorReady(page);
  });

  test("Shortcuts ボタンクリックでショートカット一覧が表示される", async ({ page }) => {
    const timeline = page.locator("[aria-label='Video timeline']");

    // Shortcuts ボタンをクリック
    await timeline.locator("text=Shortcuts").click();

    // ショートカットモーダルが開く（タイトル "Keyboard Shortcuts" を確認）
    await expect(page.locator("h3:has-text('Keyboard Shortcuts')")).toBeVisible({ timeout: 5_000 });
  });

  test("Done ボタンでモーダルを閉じられる", async ({ page }) => {
    const timeline = page.locator("[aria-label='Video timeline']");

    // Shortcuts ボタンをクリック
    await timeline.locator("text=Shortcuts").click();
    await expect(page.locator("h3:has-text('Keyboard Shortcuts')")).toBeVisible({ timeout: 5_000 });

    // Done ボタンで閉じる
    await page.getByRole("button", { name: "Done" }).click();
    await expect(page.locator("h3:has-text('Keyboard Shortcuts')")).not.toBeVisible({ timeout: 3_000 });
  });

  test("モーダル内にカテゴリが表示される", async ({ page }) => {
    const timeline = page.locator("[aria-label='Video timeline']");
    await timeline.locator("text=Shortcuts").click();
    await expect(page.locator("h3:has-text('Keyboard Shortcuts')")).toBeVisible({ timeout: 5_000 });

    // カテゴリタブが存在する
    await expect(page.locator("button:has-text('Playback')")).toBeVisible();
    await expect(page.locator("button:has-text('Editing')")).toBeVisible();
    await expect(page.locator("button:has-text('Timeline')")).toBeVisible();
  });

  test("モーダル内で検索できる", async ({ page }) => {
    const timeline = page.locator("[aria-label='Video timeline']");
    await timeline.locator("text=Shortcuts").click();
    await expect(page.locator("h3:has-text('Keyboard Shortcuts')")).toBeVisible({ timeout: 5_000 });

    // 検索ボックスに入力
    const searchInput = page.locator("input[placeholder='Search shortcuts...']");
    await searchInput.fill("Undo");

    // Undo ショートカットが表示される
    await expect(page.locator("text=Undo")).toBeVisible({ timeout: 3_000 });
  });
});
