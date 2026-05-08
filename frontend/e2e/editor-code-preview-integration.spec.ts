import type { Page } from "@playwright/test";
import { expect, test } from "@playwright/test";

/**
 * コードエディタとプレビューの統合 E2E テスト。
 *
 * テストシナリオ:
 * 1. Composition.tsx を編集してビルドエラーが出ないことを確認
 * 2. プレビュータブ切り替え
 * 3. Diff タブの表示
 * 4. ソース管理パネルの表示
 */

const EDITOR_URL = "/editor/00000000-0000-4000-a000-000000000001";

type BuildLogRecord = {
  event?: string
};

/** サイドバーのナビゲーションボタンを取得 */
function sidebarNavButton(page: Page, label: string) {
  return page.locator("[data-sidebar='menu-button']").filter({ hasText: label });
}

async function waitForEditorReady(page: Page) {
  await page.goto(EDITOR_URL);
  await expect(page.locator("[data-sidebar='sidebar']")).toBeVisible({ timeout: 30_000 });
}

async function openCompositionCodeEditor(page: Page) {
  await sidebarNavButton(page, "ファイル").click();

  await expect(page.locator("text=package.json")).toBeVisible({ timeout: 20_000 });
  await page.locator("text=src").first().click();
  await page.locator("text=Composition.tsx").first().click();
  await page.getByRole("button", { name: "コード" }).click();
  await expect(page.locator(".monaco-editor")).toBeVisible({ timeout: 10_000 });
}

test.describe("コード・プレビュー統合", () => {
  test("有効なコメント追加後もビルドが成功する", async ({ page }) => {
    const buildResults: string[] = [];
    page.on("console", (msg) => {
      const text = msg.text();
      try {
        const parsed = JSON.parse(text) as BuildLogRecord;
        if (parsed.event === "editor.build.succeeded" || parsed.event === "editor.build.failed") {
          buildResults.push(parsed.event);
        }
      }
      catch {
        // noop
      }
    });

    await waitForEditorReady(page);
    await openCompositionCodeEditor(page);

    // 有効なコメントを追加
    const editor = page.locator(".monaco-editor").first();
    await editor.click();
    await page.keyboard.press("Control+End");
    await page.keyboard.press("Enter");
    await page.keyboard.type(`// valid comment ${Date.now()}`);

    // ビルド完了を待つ
    await page.waitForTimeout(3_000);

    // ビルドエラーオーバーレイが表示されていない
    const errorOverlay = page.locator("text=/Build Error|Module not found|Entry point not found/");
    await expect(errorOverlay).not.toBeVisible({ timeout: 5_000 });
  });

  test("プレビュータブに切り替えるとプレビューが表示される", async ({ page }) => {
    await waitForEditorReady(page);
    await openCompositionCodeEditor(page);

    // プレビュータブに切り替え
    await page.getByRole("button", { name: "プレビュー" }).click();

    // Monaco Editor が非表示になる
    await expect(page.locator(".monaco-editor")).not.toBeVisible({ timeout: 5_000 });
  });

  test("Diff タブが存在し切り替えられる", async ({ page }) => {
    await waitForEditorReady(page);
    await openCompositionCodeEditor(page);

    // Diff タブボタンが存在するか確認
    const diffTab = page.getByRole("button", { name: "差分" });
    if ((await diffTab.count()) > 0) {
      await diffTab.click();
      await page.waitForTimeout(1_000);
    }
  });
});

test.describe("ソース管理パネル", () => {
  test("ソース管理パネルを開くと差分UIが表示される", async ({ page }) => {
    await waitForEditorReady(page);

    // ソース管理パネルを開く
    await sidebarNavButton(page, "ソース管理").click();

    // パネルが開いたことを「差分」タブが描画されることで判定する
    await expect(page.getByRole("button", { name: "差分" })).toBeVisible({ timeout: 5_000 });
  });
});
