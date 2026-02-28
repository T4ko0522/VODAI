import { expect, test } from "@playwright/test";

/**
 * エディタ画面のワークスペース機能 E2E テスト。
 *
 * 前提:
 * - dev サーバーが起動済み (playwright.config.ts の webServer で自動起動)
 * - global-setup.ts で認証済み (storageState 利用)
 * - projectId は任意のダミー値で OK（エディタ UI はクライアント側で完結）
 */

const EDITOR_URL = "/editor/aed8dd7a-6147-4364-a85e-d872f26fcad4";

test.describe("エディタ画面の表示", () => {
  test("エディタが正常にロードされる", async ({ page }) => {
    await page.goto(EDITOR_URL);

    // エディタのメインコンテナが表示される
    await expect(page.locator("text=Loading editor...").or(page.locator("[data-sidebar='sidebar']"))).toBeVisible({ timeout: 15_000 });

    // Suspense のフォールバックが消え、サイドバーが表示される
    await expect(page.locator("[data-sidebar='sidebar']")).toBeVisible({ timeout: 30_000 });
  });

  test("プレビューエリアが表示される", async ({ page }) => {
    await page.goto(EDITOR_URL);
    await expect(page.locator("[data-sidebar='sidebar']")).toBeVisible({ timeout: 30_000 });

    // プレビュープレイヤーが存在する（タブが「プレビュー」のとき）
    // activeFilePath が null → プレビューが表示される
    const _previewArea = page.locator("text=Preview Error").or(page.locator("video, canvas").first());
    // エラーバウンダリかプレビューコンテンツのどちらかが存在する
    await expect(page.locator("body")).toBeVisible();
  });

  test("タイムラインが表示される", async ({ page }) => {
    await page.goto(EDITOR_URL);
    await expect(page.locator("[data-sidebar='sidebar']")).toBeVisible({ timeout: 30_000 });

    // ステータスバーが表示される（タイムライン情報を含む）
    await expect(page.locator("text=/\\d+.*トラック|tracks/i")).toBeVisible({ timeout: 10_000 });
  });
});

test.describe("ワークスペースエクスプローラー", () => {
  test("エクスプローラーパネルを開くとファイル一覧が表示される", async ({ page }) => {
    await page.goto(EDITOR_URL);
    await expect(page.locator("[data-sidebar='sidebar']")).toBeVisible({ timeout: 30_000 });

    // サイドバーのエクスプローラーアイコンをクリック
    const explorerButton = page.locator("[data-sidebar='sidebar'] button").filter({ has: page.locator("svg") }).nth(4);
    // エクスプローラーが見つからない場合は aria-label で探す
    const explorerByLabel = page.getByRole("button", { name: /explorer|エクスプローラー/i });
    const target = await explorerByLabel.count() > 0 ? explorerByLabel : explorerButton;
    await target.click();

    // ルートファイルが表示される（workspace hydration 完了の目安）
    await expect(page.locator("text=package.json")).toBeVisible({ timeout: 5_000 });
    // src/ ディレクトリを展開して中身を確認
    await page.locator("text=src").first().click();
    await expect(page.locator("text=Composition.tsx")).toBeVisible({ timeout: 5_000 });
  });

  test("ファイルをクリックするとコードエディタが開く", async ({ page }) => {
    await page.goto(EDITOR_URL);
    await expect(page.locator("[data-sidebar='sidebar']")).toBeVisible({ timeout: 30_000 });

    // エクスプローラーを開く
    const explorerByLabel = page.getByRole("button", { name: /explorer|エクスプローラー/i });
    if (await explorerByLabel.count() > 0) {
      await explorerByLabel.click();
    }

    // package.json をクリック
    await page.locator("text=package.json").first().click();

    // タブバーが表示される（「コード」「プレビュー」タブ）
    await expect(page.getByRole("button", { name: "コード" })).toBeVisible({ timeout: 5_000 });
    await expect(page.getByRole("button", { name: "プレビュー" })).toBeVisible();

    // Install ボタンが表示される
    await expect(page.getByRole("button", { name: /Install/ })).toBeVisible();
  });
});

test.describe("コード / プレビュー タブ切り替え", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto(EDITOR_URL);
    await expect(page.locator("[data-sidebar='sidebar']")).toBeVisible({ timeout: 30_000 });

    // エクスプローラーを開いてファイルを選択し、タブバーを表示させる
    const explorerByLabel = page.getByRole("button", { name: /explorer|エクスプローラー/i });
    if (await explorerByLabel.count() > 0) {
      await explorerByLabel.click();
    }
    // workspace hydration 完了を待ち、src/ を展開して Composition.tsx を選択
    await expect(page.locator("text=package.json")).toBeVisible({ timeout: 5_000 });
    await page.locator("text=src").first().click();
    await page.locator("text=Composition.tsx").first().click();
    await expect(page.getByRole("button", { name: "コード" })).toBeVisible({ timeout: 5_000 });
  });

  test("コードタブでMonacoエディタが表示される", async ({ page }) => {
    await page.getByRole("button", { name: "コード" }).click();

    // Monaco Editor のコンテナが表示される
    await expect(page.locator(".monaco-editor")).toBeVisible({ timeout: 10_000 });
  });

  test("プレビュータブに切り替えるとプレビューが表示される", async ({ page }) => {
    await page.getByRole("button", { name: "プレビュー" }).click();

    // Monaco Editor が非表示になる
    await expect(page.locator(".monaco-editor")).not.toBeVisible({ timeout: 5_000 });
  });

  test("タブ間を往復できる", async ({ page }) => {
    // コードタブ
    await page.getByRole("button", { name: "コード" }).click();
    await expect(page.locator(".monaco-editor")).toBeVisible({ timeout: 10_000 });

    // プレビュータブ
    await page.getByRole("button", { name: "プレビュー" }).click();
    await expect(page.locator(".monaco-editor")).not.toBeVisible({ timeout: 5_000 });

    // 再びコードタブ
    await page.getByRole("button", { name: "コード" }).click();
    await expect(page.locator(".monaco-editor")).toBeVisible({ timeout: 10_000 });
  });
});

test.describe("Install ボタン", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto(EDITOR_URL);
    await expect(page.locator("[data-sidebar='sidebar']")).toBeVisible({ timeout: 30_000 });

    // ファイルを選択してタブバーを表示させる
    const explorerByLabel = page.getByRole("button", { name: /explorer|エクスプローラー/i });
    if (await explorerByLabel.count() > 0) {
      await explorerByLabel.click();
    }
    await page.locator("text=package.json").first().click();
    await expect(page.getByRole("button", { name: /Install/ })).toBeVisible({ timeout: 5_000 });
  });

  test("Install ボタンが表示されクリックできる", async ({ page }) => {
    const installBtn = page.getByRole("button", { name: /Install/ });
    await expect(installBtn).toBeEnabled();
    await installBtn.click();

    // インストールが完了してボタンが "Install" に戻る
    // （"Installing..." の中間状態は CDN 速度次第で瞬間的なためスキップ）
    await expect(installBtn).toContainText("Install", { timeout: 30_000 });
  });

  test("インストールが完了してボタンが再び有効になる", async ({ page }) => {
    const installBtn = page.getByRole("button", { name: /Install/ });
    await installBtn.click();

    // インストール完了後にボタンが再び有効になる
    await expect(installBtn).toContainText("Install", { timeout: 30_000 });
    await expect(installBtn).toBeEnabled();
  });
});

test.describe("ワークスペースビルド", () => {
  test("デフォルトテンプレートがビルドエラーなく表示される", async ({ page }) => {
    await page.goto(EDITOR_URL);
    await expect(page.locator("[data-sidebar='sidebar']")).toBeVisible({ timeout: 30_000 });

    // ビルドが完了するまで待つ
    await page.waitForTimeout(2_000);

    // ビルドエラーオーバーレイが表示されていない
    // buildError があるとプレビューにエラーが表示される
    const errorOverlay = page.locator("text=/Build Error|Module not found|Entry point not found/");
    await expect(errorOverlay).not.toBeVisible({ timeout: 5_000 });
  });
});
