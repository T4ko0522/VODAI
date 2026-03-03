import type { Page } from "@playwright/test";
import { expect, test } from "@playwright/test";

const EDITOR_URL = "/editor/00000000-0000-4000-a000-000000000001";

type BuildLogRecord = {
  event?: string
  projectId?: string
};

function parseBuildLog(text: string): BuildLogRecord | null {
  try {
    const parsed = JSON.parse(text) as BuildLogRecord;
    return parsed.event === "editor.build.succeeded" ? parsed : null;
  }
  catch {
    return null;
  }
}

async function openCompositionCodeEditor(page: Page): Promise<void> {
  const filesPanelBtn = page.getByRole("button", { name: "ファイル" });
  if (await filesPanelBtn.count() > 0) {
    await filesPanelBtn.click();
  }

  await expect(page.locator("text=package.json")).toBeVisible({ timeout: 20_000 });
  await page.locator("text=src").first().click();
  await page.locator("text=Composition.tsx").first().click();
  await page.getByRole("button", { name: "コード" }).click();
  await expect(page.locator(".monaco-editor")).toBeVisible({ timeout: 10_000 });
}

async function appendLineInMonaco(page: Page, line: string): Promise<void> {
  const editor = page.locator(".monaco-editor").first();
  await editor.click();
  await page.keyboard.press("Control+End");
  await page.keyboard.press("Enter");
  await page.keyboard.type(line);
}

test.describe("workspace build cache", () => {
  test("連続編集してもビルド成功が継続し、ビルド失敗ログが出ない", async ({ page }) => {
    const successBuildLogs: BuildLogRecord[] = [];
    const failedBuildLogs: BuildLogRecord[] = [];
    page.on("console", (msg) => {
      const text = msg.text();
      const record = parseBuildLog(text);
      if (record?.event === "editor.build.succeeded") {
        successBuildLogs.push(record);
        return;
      }
      try {
        const parsed = JSON.parse(text) as BuildLogRecord;
        if (parsed.event === "editor.build.failed") {
          failedBuildLogs.push(parsed);
        }
      }
      catch {
        // noop
      }
    });

    await page.goto(EDITOR_URL);
    await expect(page.locator("[data-sidebar='sidebar']")).toBeVisible({ timeout: 30_000 });
    await openCompositionCodeEditor(page);

    // 1回目の編集
    await appendLineInMonaco(page, `// e2e-cache-first-${Date.now()}`);
    await page.waitForTimeout(2_000);

    // 2回目の編集
    await appendLineInMonaco(page, `// e2e-cache-second-${Date.now()}`);
    await page.waitForTimeout(2_000);

    expect(successBuildLogs.length).toBeGreaterThanOrEqual(2);
    expect(failedBuildLogs.length).toBe(0);
  });
});
