import { expect, test } from "@playwright/test";

/**
 * T-08: Chat SSE 統合 E2E テスト
 *
 * 前提:
 * - dev サーバーが起動済み (playwright.config.ts の webServer で自動起動)
 * - global-setup.ts で認証済み (storageState 利用)
 * - LLM 応答はモック / fixture で固定する (フレイキー防止)
 * - NEXT_PUBLIC_SSE_ENABLED=true が設定されていること
 *
 * これらのテストは at-implementer の T-03 / T-08 実装完了後に Green となる。
 * 現時点では skeleton (placeholder) として記録する。
 *
 * シナリオ:
 * 1. chat_reply 完了シナリオ
 * 2. code_request → codegen → 完了シナリオ
 * 3. streaming 中リロード → 再接続 → done シナリオ
 */

const EDITOR_URL = "/editor/00000000-0000-4000-a000-000000000001";

// LLM モック: chat_reply レスポンスを返す MSW ハンドラー相当
// Playwright では route intercept を使う
async function mockChatReply(
  page: import("@playwright/test").Page,
  assistantMessageId: string,
) {
  // POST /api/v1/chat/messages をモックして assistant_message_id を返す
  await page.route("**/api/v1/chat/messages", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        conversation_id: "conv-test-001",
        user_message_id: "user-msg-001",
        assistant_message_id: assistantMessageId,
        job_id: "job-test-001",
      }),
    });
  });

  // SSE stream エンドポイントをモックして done{phase:chat_done} を返す
  await page.route(
    `**/api/v1/chat/messages/${assistantMessageId}/stream*`,
    async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "text/event-stream",
        headers: {
          "Cache-Control": "no-cache",
          "Connection": "keep-alive",
        },
        body: [
          `event: done`,
          `data: ${JSON.stringify({
            type: "done",
            status: "completed",
            content: "テスト返答です。",
            metadata: { phase: "chat_done", response_type: "chat_reply" },
          })}`,
          ``,
          ``,
        ].join("\n"),
      });
    },
  );
}

// シナリオ 1: chat_reply 完了シナリオ
test.describe("T-08-e1: chat_reply 完了シナリオ", () => {
  test("チャット送信 → SSE done → UI 表示確認", async ({ page }) => {
    test.skip(true, "T-08: at-implementer の SSE 実装完了後に有効化する");

    const assistantMsgId = "asst-e2e-001";
    await mockChatReply(page, assistantMsgId);

    await page.goto(EDITOR_URL);
    await expect(page.locator("[data-sidebar='sidebar']")).toBeVisible({
      timeout: 30_000,
    });

    // チャットパネルを開く
    // TODO: チャットパネルのセレクタは実装に合わせて調整
    const chatPanel = page.locator("[data-panel='chat']");
    await chatPanel.click();

    // メッセージ入力
    const chatInput = page.locator("[data-testid='chat-input']");
    await chatInput.fill("テストメッセージ");
    await chatInput.press("Enter");

    // assistant pending 表示を確認
    await expect(
      page.locator("[data-testid='assistant-message-pending']"),
    ).toBeVisible({ timeout: 10_000 });

    // SSE done 受信後に完了表示
    await expect(
      page.locator("[data-testid='assistant-message-completed']"),
    ).toBeVisible({ timeout: 15_000 });

    // レスポンス内容の確認
    await expect(page.locator("text=テスト返答です。")).toBeVisible({
      timeout: 5_000,
    });
  });
});

// シナリオ 2: code_request → codegen → 完了シナリオ
test.describe("T-08-e2: code_request → codegen 完了シナリオ", () => {
  test("SSE meta → done → fetchCodegenResult → UI 確認", async ({ page }) => {
    test.skip(true, "T-08: at-implementer の SSE 実装完了後に有効化する");

    const assistantMsgId = "asst-e2e-002";
    const codegenJobId = "cg-e2e-002";

    // POST /chat/messages → assistant_message_id を返す
    await page.route("**/api/v1/chat/messages", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          conversation_id: "conv-test-002",
          user_message_id: "user-msg-002",
          assistant_message_id: assistantMsgId,
          job_id: "job-test-002",
        }),
      });
    });

    // SSE: meta → done の順に返す
    await page.route(
      `**/api/v1/chat/messages/${assistantMsgId}/stream*`,
      async (route) => {
        const metaData = JSON.stringify({
          type: "meta",
          metadata: {
            phase: "chat_understanding_done",
            response_type: "code_request",
            codegen_job_id: codegenJobId,
          },
        });
        const doneData = JSON.stringify({
          type: "done",
          status: "completed",
          metadata: {
            phase: "codegen_done",
            codegen_job_id: codegenJobId,
          },
        });
        await route.fulfill({
          status: 200,
          contentType: "text/event-stream",
          body: `event: meta\ndata: ${metaData}\n\nevent: done\ndata: ${doneData}\n\n`,
        });
      },
    );

    // codegen result endpoint をモック
    await page.route(`**/api/v1/jobs/${codegenJobId}/codegen`, async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          files: [
            { path: "src/test-component.tsx", content: "export default () => <div>test</div>", action: "create" },
          ],
        }),
      });
    });

    await page.goto(EDITOR_URL);
    await expect(page.locator("[data-sidebar='sidebar']")).toBeVisible({
      timeout: 30_000,
    });

    // チャット送信
    const chatInput = page.locator("[data-testid='chat-input']");
    await chatInput.fill("コードを生成してください");
    await chatInput.press("Enter");

    // codegen 完了後の UI 確認
    // TODO: codegen 完了後に適用されたファイルの表示セレクタを確認
    await expect(
      page.locator("[data-testid='codegen-completed']"),
    ).toBeVisible({ timeout: 30_000 });
  });
});

// シナリオ 3: streaming 中リロード → 再接続 → done シナリオ
test.describe("T-08-e3: streaming 中リロード → 再接続シナリオ", () => {
  test("SSE 接続中にページリロード → 自動再接続 → done 受信確認", async ({ page }) => {
    test.skip(true, "T-08: at-implementer の SSE 実装完了後に有効化する");

    const assistantMsgId = "asst-e2e-003";
    let requestCount = 0;

    // POST: 1回目は通常, 2回目以降はリロード後も同じ assistant_message_id を返す
    await page.route("**/api/v1/chat/messages", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          conversation_id: "conv-test-003",
          user_message_id: "user-msg-003",
          assistant_message_id: assistantMsgId,
          job_id: "job-test-003",
        }),
      });
    });

    // SSE: 1回目は応答なし (pending 状態をシミュレート), 2回目は done を返す
    await page.route(
      `**/api/v1/chat/messages/${assistantMsgId}/stream*`,
      async (route) => {
        requestCount++;
        if (requestCount === 1) {
          // 1回目: pending state を模倣 (応答を遅延)
          // Playwright の route.fulfill に遅延はないため、
          // chunk を何も送らずに接続だけ維持する (実装に依存)
          await route.fulfill({
            status: 200,
            contentType: "text/event-stream",
            body: ": keepalive\n\n",
          });
        }
        else {
          // 2回目以降 (リロード後の再接続): done を返す
          await route.fulfill({
            status: 200,
            contentType: "text/event-stream",
            body: `event: done\ndata: ${JSON.stringify({
              type: "done",
              status: "completed",
              content: "リロード後の返答",
              metadata: { phase: "chat_done", response_type: "chat_reply" },
            })}\n\n`,
          });
        }
      },
    );

    // 履歴取得をモック (リロード後に pending な assistant message が返ってくる)
    await page.route("**/api/v1/conversations/**", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          messages: [
            { id: assistantMsgId, role: "assistant", status: "pending" },
          ],
        }),
      });
    });

    await page.goto(EDITOR_URL);
    await expect(page.locator("[data-sidebar='sidebar']")).toBeVisible({
      timeout: 30_000,
    });

    // チャット送信
    const chatInput = page.locator("[data-testid='chat-input']");
    await chatInput.fill("テスト");
    await chatInput.press("Enter");

    // pending 表示を確認してからリロード
    await expect(
      page.locator("[data-testid='assistant-message-pending']"),
    ).toBeVisible({ timeout: 10_000 });

    // ページリロード
    await page.reload();
    await expect(page.locator("[data-sidebar='sidebar']")).toBeVisible({
      timeout: 30_000,
    });

    // リロード後に再接続し、done が受信されることを確認
    await expect(
      page.locator("[data-testid='assistant-message-completed']"),
    ).toBeVisible({ timeout: 15_000 });
  });
});
