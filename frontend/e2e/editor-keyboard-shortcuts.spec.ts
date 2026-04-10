import { expect, test } from "@playwright/test";

/**
 * エディタ キーボードショートカット E2E テスト。
 *
 * テストシナリオ:
 * 1. "?" キーでショートカットモーダルを開く
 * 2. Done ボタンまたは背景クリックでモーダルを閉じる
 * 3. モーダル内のカテゴリ一覧確認
 * 4. モーダル内の検索機能
 */

const EDITOR_URL = "/editor/00000000-0000-4000-a000-000000000001";

async function waitForEditorReady(page: import("@playwright/test").Page) {
  await page.goto(EDITOR_URL);
  await expect(page.locator("[data-sidebar='sidebar']")).toBeVisible({ timeout: 30_000 });
}

/** ショートカットモーダルを "?" キーで開く */
async function openShortcutsModal(page: import("@playwright/test").Page) {
  await page.keyboard.press("?");
  await expect(page.locator("h3:has-text('Keyboard Shortcuts')")).toBeVisible({ timeout: 5_000 });
}

test.describe("キーボードショートカット", () => {
  test.beforeEach(async ({ page }) => {
    await waitForEditorReady(page);
  });

  test("? キーでショートカット一覧が表示される", async ({ page }) => {
    await openShortcutsModal(page);
  });

  test("Done ボタンでモーダルを閉じられる", async ({ page }) => {
    await openShortcutsModal(page);

    // Done ボタンで閉じる
    await page.getByRole("button", { name: "Done" }).click();
    await expect(page.locator("h3:has-text('Keyboard Shortcuts')")).not.toBeVisible({ timeout: 3_000 });
  });

  test("モーダル内にカテゴリが表示される", async ({ page }) => {
    await openShortcutsModal(page);

    // カテゴリタブが存在する
    await expect(page.locator("button:has-text('Playback')")).toBeVisible();
    await expect(page.locator("button:has-text('Editing')")).toBeVisible();
    await expect(page.locator("button:has-text('Timeline')")).toBeVisible();
  });

  test("モーダル内で検索できる", async ({ page }) => {
    await openShortcutsModal(page);

    // 検索ボックスに入力
    const searchInput = page.locator("input[placeholder='Search shortcuts...']");
    await searchInput.fill("Undo");

    // Undo ショートカットが表示される
    await expect(page.locator("text=Undo")).toBeVisible({ timeout: 3_000 });
  });
});
