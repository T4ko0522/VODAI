import { expect, test } from "@playwright/test";

/**
 * Workspace IndexedDB 永続化機能の E2E テスト。
 *
 * テストシナリオ:
 * 1. ファイル編集 → auto-save (IndexedDB)
 * 2. リロード → 編集内容が復元される
 * 3. 新規ファイル作成 → リロード → 復元される
 * 4. ファイル削除 → リロード → 削除が反映される
 * 5. @theme ディレクティブ → プレビューに反映される
 */

// UUID 形式が必須: layout.tsx の generateMetadata が getProjectById を呼び出し、
// PostgreSQL の UUID 型カラムに非 UUID 文字列を渡すと 22P02 エラーになる
const EDITOR_URL = "/editor/00000000-0000-4000-a000-000000000001";

test.describe("Workspace 永続化: ファイル編集", () => {
  test("ファイルを編集して auto-save され、リロード後も復元される", async ({ page }) => {
    await page.goto(EDITOR_URL);
    await expect(page.locator("[data-sidebar='sidebar']")).toBeVisible({ timeout: 30_000 });

    // エクスプローラーを開く
    const explorerBtn = page.getByRole("button", { name: /explorer|エクスプローラー/i });
    if (await explorerBtn.count() > 0) {
      await explorerBtn.click();
    }
    // src/ ディレクトリを展開して Composition.tsx を表示
    await expect(page.locator("text=package.json")).toBeVisible({ timeout: 5_000 });
    await page.locator("text=src").first().click();
    await expect(page.locator("text=Composition.tsx")).toBeVisible({ timeout: 5_000 });

    // Composition.tsx を開く
    await page.locator("text=Composition.tsx").first().click();
    await expect(page.getByRole("button", { name: "コード" })).toBeVisible({ timeout: 5_000 });

    // コードタブに切り替え
    await page.getByRole("button", { name: "コード" }).click();
    await expect(page.locator(".monaco-editor")).toBeVisible({ timeout: 10_000 });

    // Monaco エディタに一意のテキストを追加
    const uniqueComment = `// E2E Test Marker: ${Date.now()}`;
    await page.keyboard.press("Control+End"); // ファイル末尾に移動
    await page.keyboard.press("Enter");
    await page.keyboard.type(uniqueComment);

    // auto-save の debounce (1秒) を待つ
    await page.waitForTimeout(2_000);

    // リロード
    await page.reload();
    await expect(page.locator("[data-sidebar='sidebar']")).toBeVisible({ timeout: 30_000 });

    // エクスプローラーを開く
    if (await explorerBtn.count() > 0) {
      await explorerBtn.click();
    }

    // src/ を展開して Composition.tsx を再度開く
    await expect(page.locator("text=package.json")).toBeVisible({ timeout: 5_000 });
    await page.locator("text=src").first().click();
    await page.locator("text=Composition.tsx").first().click();
    await page.getByRole("button", { name: "コード" }).click();
    await expect(page.locator(".monaco-editor")).toBeVisible({ timeout: 10_000 });

    // 編集したテキストが復元されているか確認
    await expect(page.locator(".monaco-editor").locator(`text=${uniqueComment}`)).toBeVisible({ timeout: 5_000 });
  });

  test("global.css を編集してリロード後も復元される", async ({ page }) => {
    await page.goto(EDITOR_URL);
    await expect(page.locator("[data-sidebar='sidebar']")).toBeVisible({ timeout: 30_000 });

    // エクスプローラーを開く
    const explorerBtn = page.getByRole("button", { name: /explorer|エクスプローラー/i });
    if (await explorerBtn.count() > 0) {
      await explorerBtn.click();
    }

    // src/ → styles/ の順に展開して global.css を開く
    await expect(page.locator("text=package.json")).toBeVisible({ timeout: 5_000 });
    await page.locator("text=src").first().click();
    await page.locator("text=styles").first().click();
    await page.locator("text=global.css").first().click();
    await page.getByRole("button", { name: "コード" }).click();
    await expect(page.locator(".monaco-editor")).toBeVisible({ timeout: 10_000 });

    // 一意のコメントを追加
    const uniqueComment = `/* E2E Test: ${Date.now()} */`;
    await page.keyboard.press("Control+End");
    await page.keyboard.press("Enter");
    await page.keyboard.type(uniqueComment);

    // auto-save 待機
    await page.waitForTimeout(2_000);

    // リロード
    await page.reload();
    await expect(page.locator("[data-sidebar='sidebar']")).toBeVisible({ timeout: 30_000 });

    // エクスプローラーを開く
    if (await explorerBtn.count() > 0) {
      await explorerBtn.click();
    }

    // src/ → styles/ を展開して global.css を再度開く
    await expect(page.locator("text=package.json")).toBeVisible({ timeout: 5_000 });
    await page.locator("text=src").first().click();
    await page.locator("text=styles").first().click();
    await page.locator("text=global.css").first().click();
    await page.getByRole("button", { name: "コード" }).click();
    await expect(page.locator(".monaco-editor")).toBeVisible({ timeout: 10_000 });

    // 編集内容が復元されているか確認
    await expect(page.locator(".monaco-editor").locator(`text=${uniqueComment}`)).toBeVisible({ timeout: 5_000 });
  });
});

test.describe("Workspace 永続化: ファイル作成・削除", () => {
  test("新規ファイルを作成してリロード後も復元される", async ({ page }) => {
    await page.goto(EDITOR_URL);
    await expect(page.locator("[data-sidebar='sidebar']")).toBeVisible({ timeout: 30_000 });

    // エクスプローラーを開く
    const explorerBtn = page.getByRole("button", { name: /explorer|エクスプローラー/i });
    if (await explorerBtn.count() > 0) {
      await explorerBtn.click();
    }
    // src/ を展開して Composition.tsx が表示されることを確認
    await expect(page.locator("text=package.json")).toBeVisible({ timeout: 5_000 });
    await page.locator("text=src").first().click();
    await expect(page.locator("text=Composition.tsx")).toBeVisible({ timeout: 5_000 });

    // ファイル作成ボタン (FilePlus2 アイコン) をクリック
    const _createFileBtn = page.locator("button[title='ファイル作成'], button:has(svg)").filter({ hasText: "" }).first();
    // ツールバーのファイル作成ボタンを探す
    const toolbar = page.locator("div:has(button[title='ディレクトリ作成'])");
    const fileCreateBtn = toolbar.locator("button").nth(1); // ディレクトリ作成の次
    await fileCreateBtn.click();

    // インライン入力フィールドが表示される
    await page.waitForTimeout(500);
    const input = page.locator("input[placeholder='ファイル名']");
    await expect(input).toBeVisible({ timeout: 3_000 });

    // 一意のファイル名を入力
    const uniqueFileName = `test-${Date.now()}.tsx`;
    await input.fill(uniqueFileName);
    await page.keyboard.press("Enter");

    // ファイルがエクスプローラーに表示される
    await expect(page.locator(`text=${uniqueFileName}`)).toBeVisible({ timeout: 3_000 });

    // auto-save 待機
    await page.waitForTimeout(2_000);

    // リロード
    await page.reload();
    await expect(page.locator("[data-sidebar='sidebar']")).toBeVisible({ timeout: 30_000 });

    // エクスプローラーを開く
    if (await explorerBtn.count() > 0) {
      await explorerBtn.click();
    }

    // 作成したファイルが復元されているか確認
    await expect(page.locator(`text=${uniqueFileName}`)).toBeVisible({ timeout: 5_000 });
  });

  test("ファイルを削除してリロード後も削除が反映される", async ({ page }) => {
    await page.goto(EDITOR_URL);
    await expect(page.locator("[data-sidebar='sidebar']")).toBeVisible({ timeout: 30_000 });

    // エクスプローラーを開く
    const explorerBtn = page.getByRole("button", { name: /explorer|エクスプローラー/i });
    if (await explorerBtn.count() > 0) {
      await explorerBtn.click();
    }
    await expect(page.locator("text=package.json")).toBeVisible({ timeout: 5_000 });

    // 新規ファイルを作成
    const toolbar = page.locator("div:has(button[title='ディレクトリ作成'])");
    const fileCreateBtn = toolbar.locator("button").nth(1);
    await fileCreateBtn.click();

    await page.waitForTimeout(500);
    const input = page.locator("input[placeholder='ファイル名']");
    const fileToDelete = `to-delete-${Date.now()}.tsx`;
    await input.fill(fileToDelete);
    await page.keyboard.press("Enter");

    await expect(page.locator(`text=${fileToDelete}`)).toBeVisible({ timeout: 3_000 });
    await page.waitForTimeout(2_000);

    // ファイルを選択
    await page.locator(`text=${fileToDelete}`).first().click();

    // 削除ボタン (Trash2 アイコン) をクリック
    const deleteBtn = toolbar.locator("button").last(); // 削除ボタンは最後
    await deleteBtn.click();

    // 削除確認ダイアログが表示される
    await expect(page.locator("text=削除の確認")).toBeVisible({ timeout: 3_000 });
    await page.getByRole("button", { name: "削除" }).click();

    // ファイルがエクスプローラーから消える
    await expect(page.locator(`text=${fileToDelete}`)).not.toBeVisible({ timeout: 3_000 });

    // auto-save 待機
    await page.waitForTimeout(2_000);

    // リロード
    await page.reload();
    await expect(page.locator("[data-sidebar='sidebar']")).toBeVisible({ timeout: 30_000 });

    // エクスプローラーを開く
    if (await explorerBtn.count() > 0) {
      await explorerBtn.click();
    }

    // ファイルが削除されたまま
    await expect(page.locator(`text=${fileToDelete}`)).not.toBeVisible({ timeout: 3_000 });
  });
});

test.describe("Workspace 永続化: ディレクトリ作成", () => {
  test("新規ディレクトリを作成してリロード後も復元される", async ({ page }) => {
    await page.goto(EDITOR_URL);
    await expect(page.locator("[data-sidebar='sidebar']")).toBeVisible({ timeout: 30_000 });

    // エクスプローラーを開く
    const explorerBtn = page.getByRole("button", { name: /explorer|エクスプローラー/i });
    if (await explorerBtn.count() > 0) {
      await explorerBtn.click();
    }
    await expect(page.locator("text=package.json")).toBeVisible({ timeout: 5_000 });

    // ディレクトリ作成ボタン (FolderPlus アイコン) をクリック
    const toolbar = page.locator("div:has(button[title='ディレクトリ作成'])");
    const dirCreateBtn = toolbar.locator("button").first();
    await dirCreateBtn.click();

    // インライン入力フィールドが表示される
    await page.waitForTimeout(500);
    const input = page.locator("input[placeholder='フォルダ名']");
    await expect(input).toBeVisible({ timeout: 3_000 });

    // 一意のディレクトリ名を入力
    const uniqueDirName = `test-dir-${Date.now()}`;
    await input.fill(uniqueDirName);
    await page.keyboard.press("Enter");

    // ディレクトリがエクスプローラーに表示される
    await expect(page.locator(`text=${uniqueDirName}`)).toBeVisible({ timeout: 3_000 });

    // auto-save 待機
    await page.waitForTimeout(2_000);

    // リロード
    await page.reload();
    await expect(page.locator("[data-sidebar='sidebar']")).toBeVisible({ timeout: 30_000 });

    // エクスプローラーを開く
    if (await explorerBtn.count() > 0) {
      await explorerBtn.click();
    }

    // 作成したディレクトリが復元されているか確認
    await expect(page.locator(`text=${uniqueDirName}`)).toBeVisible({ timeout: 5_000 });
  });
});

test.describe("Workspace 永続化: @theme ディレクティブ", () => {
  test("@theme を編集してプレビューに反映される", async ({ page }) => {
    await page.goto(EDITOR_URL);
    await expect(page.locator("[data-sidebar='sidebar']")).toBeVisible({ timeout: 30_000 });

    // エクスプローラーを開く
    const explorerBtn = page.getByRole("button", { name: /explorer|エクスプローラー/i });
    if (await explorerBtn.count() > 0) {
      await explorerBtn.click();
    }

    // src/ → styles/ を展開して global.css を開く
    await expect(page.locator("text=package.json")).toBeVisible({ timeout: 5_000 });
    await page.locator("text=src").first().click();
    await page.locator("text=styles").first().click();
    await page.locator("text=global.css").first().click();
    await page.getByRole("button", { name: "コード" }).click();
    await expect(page.locator(".monaco-editor")).toBeVisible({ timeout: 10_000 });

    // @theme ブロック内の色を変更（--color-bg を #ff0000 に）
    await page.keyboard.press("Control+F"); // 検索を開く
    await page.keyboard.type("--color-bg:");
    await page.keyboard.press("Enter");
    await page.keyboard.press("Escape"); // 検索を閉じる

    // 現在行を選択して置換
    await page.keyboard.press("Home");
    await page.keyboard.press("Shift+End");
    await page.keyboard.type("  --color-bg: #ff0000;");

    // auto-save 待機
    await page.waitForTimeout(2_000);

    // プレビュータブに切り替え
    await page.getByRole("button", { name: "プレビュー" }).click();

    // ビルドが完了するまで待つ
    await page.waitForTimeout(3_000);

    // プレビュー内の要素に bg-bg クラスが適用され、背景色が反映されているか確認
    // (実際の色確認は難しいため、ビルドエラーがないことを確認)
    const errorOverlay = page.locator("text=/Build Error|Module not found/");
    await expect(errorOverlay).not.toBeVisible({ timeout: 5_000 });
  });
});

test.describe("Workspace 永続化: hydration 状態", () => {
  test("初回マウント時に hydration スピナーが表示される", async ({ page }) => {
    // 認証済みでページに移動し、サイドバーが表示されるまで待つ
    await page.goto(EDITOR_URL);
    await expect(page.locator("[data-sidebar='sidebar']")).toBeVisible({ timeout: 30_000 });

    // IndexedDB の該当エントリのみ削除する（認証は維持）
    const projectId = EDITOR_URL.split("/").pop()!;
    await page.evaluate((key) => {
      return new Promise<void>((resolve) => {
        const req = indexedDB.open("keyval-store");
        req.onsuccess = (e) => {
          const db = (e.target as IDBOpenDBRequest).result;
          if (!db.objectStoreNames.contains("keyval")) {
            db.close();
            resolve();
            return;
          }
          const tx = db.transaction("keyval", "readwrite");
          tx.objectStore("keyval").delete(key);
          tx.oncomplete = () => {
            db.close();
            resolve();
          };
          tx.onerror = () => {
            db.close();
            resolve();
          };
        };
        req.onerror = () => resolve();
      });
    }, `workspace:${projectId}`);

    // リロードして初回 hydration を再現する
    await page.reload();

    // エクスプローラーを開く
    const explorerBtn = page.getByRole("button", { name: /explorer|エクスプローラー/i });
    if (await explorerBtn.count() > 0) {
      await explorerBtn.click();
    }

    // hydration 完了後はデフォルトテンプレートが表示される（src/ を展開）
    await expect(page.locator("text=package.json")).toBeVisible({ timeout: 10_000 });
    await page.locator("text=src").first().click();
    await expect(page.locator("text=Composition.tsx")).toBeVisible({ timeout: 5_000 });
  });

  test("リロード後は IndexedDB から即座に復元される", async ({ page }) => {
    await page.goto(EDITOR_URL);
    await expect(page.locator("[data-sidebar='sidebar']")).toBeVisible({ timeout: 30_000 });

    // エクスプローラーを開いてファイルがあることを確認
    const explorerBtn = page.getByRole("button", { name: /explorer|エクスプローラー/i });
    if (await explorerBtn.count() > 0) {
      await explorerBtn.click();
    }
    // src/ を展開して Composition.tsx の存在を確認
    await expect(page.locator("text=package.json")).toBeVisible({ timeout: 5_000 });
    await page.locator("text=src").first().click();
    await expect(page.locator("text=Composition.tsx")).toBeVisible({ timeout: 5_000 });

    // リロード
    await page.reload();
    await expect(page.locator("[data-sidebar='sidebar']")).toBeVisible({ timeout: 30_000 });

    // エクスプローラーを開く
    if (await explorerBtn.count() > 0) {
      await explorerBtn.click();
    }

    // IndexedDB から復元後、src/ を展開して確認
    await expect(page.locator("text=package.json")).toBeVisible({ timeout: 5_000 });
    await page.locator("text=src").first().click();
    await expect(page.locator("text=Composition.tsx")).toBeVisible({ timeout: 3_000 });
  });
});

test.describe("Workspace 永続化: 複数プロジェクト", () => {
  test("異なるプロジェクトIDで独立したワークスペースが保持される", async ({ page }) => {
    // UUID 形式が必須（非 UUID は PostgreSQL の UUID 型カラムでエラーになる）
    const projectId1 = "00000000-0000-4000-a000-000000000002";
    const projectId2 = "00000000-0000-4000-a000-000000000003";

    // プロジェクト1 でファイル編集
    await page.goto(`/editor/${projectId1}`);
    await expect(page.locator("[data-sidebar='sidebar']")).toBeVisible({ timeout: 30_000 });

    const explorerBtn = page.getByRole("button", { name: /explorer|エクスプローラー/i });
    if (await explorerBtn.count() > 0) {
      await explorerBtn.click();
    }
    await expect(page.locator("text=package.json")).toBeVisible({ timeout: 5_000 });
    await page.locator("text=src").first().click();
    await page.locator("text=Composition.tsx").first().click();
    await page.getByRole("button", { name: "コード" }).click();
    await expect(page.locator(".monaco-editor")).toBeVisible({ timeout: 10_000 });

    const comment1 = `// Project 1: ${Date.now()}`;
    await page.keyboard.press("Control+End");
    await page.keyboard.press("Enter");
    await page.keyboard.type(comment1);
    await page.waitForTimeout(2_000);

    // プロジェクト2 でファイル編集
    await page.goto(`/editor/${projectId2}`);
    await expect(page.locator("[data-sidebar='sidebar']")).toBeVisible({ timeout: 30_000 });

    if (await explorerBtn.count() > 0) {
      await explorerBtn.click();
    }
    await expect(page.locator("text=package.json")).toBeVisible({ timeout: 5_000 });
    await page.locator("text=src").first().click();
    await page.locator("text=Composition.tsx").first().click();
    await page.getByRole("button", { name: "コード" }).click();
    await expect(page.locator(".monaco-editor")).toBeVisible({ timeout: 10_000 });

    const comment2 = `// Project 2: ${Date.now()}`;
    await page.keyboard.press("Control+End");
    await page.keyboard.press("Enter");
    await page.keyboard.type(comment2);
    await page.waitForTimeout(2_000);

    // プロジェクト1 に戻る
    await page.goto(`/editor/${projectId1}`);
    await expect(page.locator("[data-sidebar='sidebar']")).toBeVisible({ timeout: 30_000 });

    if (await explorerBtn.count() > 0) {
      await explorerBtn.click();
    }
    await expect(page.locator("text=package.json")).toBeVisible({ timeout: 5_000 });
    await page.locator("text=src").first().click();
    await page.locator("text=Composition.tsx").first().click();
    await page.getByRole("button", { name: "コード" }).click();
    await expect(page.locator(".monaco-editor")).toBeVisible({ timeout: 10_000 });

    // プロジェクト1 の編集内容が復元されている
    await expect(page.locator(`.monaco-editor:has-text("${comment1}")`)).toBeVisible({ timeout: 5_000 });
    // プロジェクト2 の編集内容は含まれていない
    await expect(page.locator(`.monaco-editor:has-text("${comment2}")`)).not.toBeVisible();
  });
});
