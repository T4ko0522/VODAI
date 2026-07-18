import { afterEach, describe, expect, it, vi } from "vitest";
import { listConversationMessages, listConversations } from "../chat-api";

const PROJECT_ID = "72e5f82b-2dd0-4d1e-a5b8-7ce95eb601b6";
const CONVERSATION_ID = "8f73f0cb-2b9f-44b7-bdf6-f3799df83585";

afterEach(() => {
  vi.restoreAllMocks();
});

describe("chat history api", () => {
  it("listConversations: 成功時に conversations を返す", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(JSON.stringify({
        conversations: [
          {
            id: CONVERSATION_ID,
            user_id: "11111111-1111-4111-8111-111111111111",
            project_id: PROJECT_ID,
            title: "",
            message_count: 1,
            last_message_at: "2026-07-04T00:00:00.000Z",
            created_at: "2026-07-04T00:00:00.000Z",
            updated_at: "2026-07-04T00:00:00.000Z",
          },
        ],
      }), { status: 200 }),
    );

    await expect(listConversations(PROJECT_ID)).resolves.toHaveLength(1);
    expect(fetchMock).toHaveBeenCalledWith(
      `/api/v1/conversations?project_id=${encodeURIComponent(PROJECT_ID)}&limit=1`,
      { method: "GET", credentials: "include" },
    );
  });

  it("listConversations: HTTP エラー時に message を優先して throw する", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(JSON.stringify({ message: "会話一覧を取得できません" }), { status: 502 }),
    );

    await expect(listConversations(PROJECT_ID)).rejects.toThrow("会話一覧を取得できません");
  });

  it("listConversations: スキーマ不一致時に throw する", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(JSON.stringify({ conversations: [{ id: "not-uuid" }] }), { status: 200 }),
    );

    await expect(listConversations(PROJECT_ID)).rejects.toThrow("会話一覧レスポンスのスキーマが不正です");
  });

  it("listConversationMessages: 成功時に messages を返す", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(JSON.stringify({
        messages: [
          {
            id: "22222222-2222-4222-8222-222222222222",
            role: "user",
            status: "completed",
            content: "こんにちは",
            created_at: "2026-07-04T00:00:00.000Z",
          },
        ],
      }), { status: 200 }),
    );

    await expect(listConversationMessages(CONVERSATION_ID)).resolves.toHaveLength(1);
    expect(fetchMock).toHaveBeenCalledWith(
      `/api/v1/conversations/${encodeURIComponent(CONVERSATION_ID)}/messages`,
      { method: "GET", credentials: "include" },
    );
  });

  it("listConversationMessages: HTTP エラー時に throw する", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(JSON.stringify({ message: "メッセージ一覧を取得できません" }), { status: 500 }),
    );

    await expect(listConversationMessages(CONVERSATION_ID)).rejects.toThrow("メッセージ一覧を取得できません");
  });

  it("listConversationMessages: スキーマ不一致時に throw する", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(JSON.stringify({ messages: [{ role: "user" }] }), { status: 200 }),
    );

    await expect(listConversationMessages(CONVERSATION_ID)).rejects.toThrow("メッセージ一覧レスポンスのスキーマが不正です");
  });
});
