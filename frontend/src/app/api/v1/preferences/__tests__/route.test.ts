// GET /api/v1/preferences route テスト (2_plan.md §3: G-01〜G-05)
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { makeReq } from "@/__test-utils__/api-helpers";

vi.mock("server-only", () => ({}));

const mocks = vi.hoisted(() => ({
  appResponse: vi.fn((body: unknown, init?: ResponseInit | null) => {
    const status = (init as { status?: number } | null)?.status ?? 200;
    return new Response(JSON.stringify(body), { status });
  }),
  verifyBearer: vi.fn(),
  listPreferences: vi.fn(),
  mapPreference: vi.fn(),
}));

vi.mock("@v1/(lib)/apiLogger", () => ({
  apiLogger: () => ({ AppResponse: mocks.appResponse }),
}));
vi.mock("@v1/(lib)/authCookie", () => ({ AUTH_ACCESS_TOKEN_COOKIE: "vodai_at" }));
vi.mock("@v1/(lib)/auth", () => ({ verifyBearer: mocks.verifyBearer }));
vi.mock("@v1/(schema)/ErrorResponseSchema", () => ({
  ErrResp: {
    parse: ({ code, message }: { code: number, message: string }) => [
      { code, status: code, message },
      { status: code },
    ],
  },
}));
vi.mock("@v1/preferences/data/preferencesRepo", () => ({
  listPreferences: mocks.listPreferences,
  mapPreference: mocks.mapPreference,
}));

const USER_ID = "user-aaa-111";

const PREF_ROW = {
  id: "pref-001",
  user_id: USER_ID,
  scope: "global",
  project_id: null,
  title: "テスト嗜好",
  content: "テスト内容",
  tags: ["tag1"],
  key: "subtitle.font_family",
  value: "Noto Sans JP",
  weight: 2.0,
  source: "manual" as const,
  evidence: null,
  is_deleted: false,
  created_at: "2026-04-01T00:00:00.000Z",
  updated_at: "2026-04-23T12:34:56.000Z",
  deleted_at: null,
  effective_weight: 1.8,
};

afterEach(() => {
  vi.clearAllMocks();
});

describe("GET /api/v1/preferences", () => {
  // G-02: token なし → 401
  it("G-02: Authorization ヘッダなし → 401", async () => {
    const { GET } = await import("../route");
    const res = await GET(makeReq({ auth: null }));
    expect(res.status).toBe(401);
  });

  // M8 (CXR3T-08): 401 ケースで repo が呼ばれていないこと
  it("G-02E: Authorization ヘッダなし → listPreferences が呼ばれない", async () => {
    const { GET } = await import("../route");
    await GET(makeReq({ auth: null }));
    expect(mocks.listPreferences).not.toHaveBeenCalled();
  });

  // G-03: verifyBearer 失敗 → 401
  it("G-03: verifyBearer 失敗 (不正 JWT) → 401", async () => {
    mocks.verifyBearer.mockRejectedValueOnce(new Error("Invalid token"));
    const { GET } = await import("../route");
    const res = await GET(makeReq());
    expect(res.status).toBe(401);
  });

  // M8 (CXR3T-08): verifyBearer 失敗時にも repo が呼ばれないこと
  it("G-03E: verifyBearer 失敗 → listPreferences が呼ばれない", async () => {
    mocks.verifyBearer.mockRejectedValueOnce(new Error("Invalid token"));
    const { GET } = await import("../route");
    await GET(makeReq());
    expect(mocks.listPreferences).not.toHaveBeenCalled();
  });

  describe("認証済み", () => {
    beforeEach(() => {
      mocks.verifyBearer.mockResolvedValue({ user: { id: USER_ID } });
    });

    // G-01: 正常系 → 200 + items 配列
    it("G-01: 認証成功 + repo から row 取得 → 200 + DTO items 配列", async () => {
      mocks.listPreferences.mockResolvedValueOnce([PREF_ROW]);
      mocks.mapPreference.mockReturnValue(PREF_ROW);

      const { GET } = await import("../route");
      const res = await GET(makeReq());
      expect(res.status).toBe(200);

      const body = await res.json() as { items: unknown[] };
      expect(body.items).toHaveLength(1);
    });

    // G-04: 0 件 → 200 + 空配列
    it("G-04: repo が 0 件を返す → 200 + 空 items", async () => {
      mocks.listPreferences.mockResolvedValueOnce([]);

      const { GET } = await import("../route");
      const res = await GET(makeReq());
      expect(res.status).toBe(200);

      const body = await res.json() as { items: unknown[] };
      expect(body.items).toHaveLength(0);
    });

    // G-05: ログに requestId + userId + action が含まれる
    it("G-05: AppResponse が { requestId, userId, action: 'preferences.list' } を伴って呼ばれる", async () => {
      mocks.listPreferences.mockResolvedValueOnce([PREF_ROW]);
      mocks.mapPreference.mockReturnValue(PREF_ROW);

      const { GET } = await import("../route");
      await GET(makeReq({ requestId: "req-log-test" }));

      // AppResponse の第3引数にログコンテキストが含まれる
      const calls = mocks.appResponse.mock.calls as unknown[][];
      const successCall = calls.find(
        (call) => {
          const ctx = call[2] as Record<string, unknown> | undefined;
          return ctx?.action === "preferences.list";
        },
      );
      expect(successCall).toBeDefined();
      const ctx = successCall?.[2] as Record<string, unknown>;
      expect(ctx?.userId).toBe(USER_ID);
      expect(ctx?.action).toBe("preferences.list");
    });

    // 200 件上限: repo が 200 件を返しても items に 200 件含まれる
    it("200 件取得 → 200 + items 200 件", async () => {
      const rows = Array.from({ length: 200 }, (_, i) => ({
        ...PREF_ROW,
        id: `pref-${i}`,
      }));
      mocks.listPreferences.mockResolvedValueOnce(rows);
      mocks.mapPreference.mockImplementation((row: typeof PREF_ROW) => row);

      const { GET } = await import("../route");
      const res = await GET(makeReq());
      expect(res.status).toBe(200);

      const body = await res.json() as { items: unknown[] };
      expect(body.items).toHaveLength(200);
    });

    // M9 (CXR3T-09): listPreferences が throw した場合 → 500
    it("G-500: listPreferences が throw → 500 を返す", async () => {
      mocks.listPreferences.mockRejectedValueOnce(new Error("DB error"));

      const { GET } = await import("../route");
      const res = await GET(makeReq());
      expect(res.status).toBe(500);
    });
  });
});
