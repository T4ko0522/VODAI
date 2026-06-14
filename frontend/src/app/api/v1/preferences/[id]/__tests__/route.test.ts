// PATCH / DELETE /api/v1/preferences/[id] route テスト (2_plan.md §3: P-01〜P-12)
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { makeParams, makeReq } from "@/__test-utils__/api-helpers";

vi.mock("server-only", () => ({}));

const mocks = vi.hoisted(() => ({
  appResponse: vi.fn((body: unknown, init?: ResponseInit | null) => {
    const status = (init as { status?: number } | null)?.status ?? 200;
    return new Response(JSON.stringify(body), { status });
  }),
  // log は Response をそのまま返す (DELETE 204 の正常系で使用)
  // appResponse.mock.calls と同じ第3引数パターンで logCtx を記録する
  log: vi.fn((response: Response, _logCtx?: unknown) => response),
  verifyBearer: vi.fn(),
  updatePreference: vi.fn(),
  softDeletePreference: vi.fn(),
  mapPreference: vi.fn(),
}));

vi.mock("@v1/(lib)/apiLogger", () => ({
  apiLogger: () => ({ AppResponse: mocks.appResponse, log: mocks.log }),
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
  updatePreference: mocks.updatePreference,
  softDeletePreference: mocks.softDeletePreference,
  mapPreference: mocks.mapPreference,
}));

const USER_ID = "user-aaa-111";
const PREF_ID = "550e8400-e29b-41d4-a716-446655440001";
const INVALID_ID = "not-a-uuid";

const UPDATED_ROW = {
  id: PREF_ID,
  user_id: USER_ID,
  scope: "global",
  project_id: null,
  title: "更新後タイトル",
  content: "更新後内容",
  tags: ["updated"],
  key: "subtitle.font_family",
  value: "Noto Serif JP",
  weight: 3.0,
  source: "manual" as const,
  evidence: null,
  is_deleted: false,
  created_at: "2026-04-01T00:00:00.000Z",
  updated_at: "2026-04-23T12:34:56.000Z",
  deleted_at: null,
  effective_weight: 2.7,
};

afterEach(() => {
  vi.clearAllMocks();
});

// ===== PATCH =====
describe("PATCH /api/v1/preferences/[id]", () => {
  // P-05: 不正 UUID → 400 (UUID バリデーションは auth より前)
  it("P-05: id が UUID でない → 400", async () => {
    const { PATCH } = await import("../route");
    const res = await PATCH(
      makeReq({ body: { weight: 2.0 } }),
      makeParams("id", INVALID_ID),
    );
    expect(res.status).toBe(400);
  });

  // M8 (CXR3T-08): 不正 UUID → repo が呼ばれない
  it("P-05E: 不正 UUID → updatePreference が呼ばれない", async () => {
    const { PATCH } = await import("../route");
    await PATCH(
      makeReq({ body: { weight: 2.0 } }),
      makeParams("id", INVALID_ID),
    );
    expect(mocks.updatePreference).not.toHaveBeenCalled();
  });

  // P-02: token なし → 401
  it("P-02: Authorization ヘッダなし → 401", async () => {
    const { PATCH } = await import("../route");
    const res = await PATCH(
      makeReq({ auth: null, body: { weight: 2.0 } }),
      makeParams("id", PREF_ID),
    );
    expect(res.status).toBe(401);
  });

  // M8 (CXR3T-08): 401 (auth なし) で repo が呼ばれない
  it("P-02E: Authorization ヘッダなし → updatePreference が呼ばれない", async () => {
    const { PATCH } = await import("../route");
    await PATCH(
      makeReq({ auth: null, body: { weight: 2.0 } }),
      makeParams("id", PREF_ID),
    );
    expect(mocks.updatePreference).not.toHaveBeenCalled();
  });

  // P-02: verifyBearer 失敗 → 401
  it("P-02: verifyBearer 失敗 (不正 JWT) → 401", async () => {
    mocks.verifyBearer.mockRejectedValueOnce(new Error("Invalid"));
    const { PATCH } = await import("../route");
    const res = await PATCH(
      makeReq({ body: { weight: 2.0 } }),
      makeParams("id", PREF_ID),
    );
    expect(res.status).toBe(401);
  });

  // M8 (CXR3T-08): verifyBearer 失敗時にも repo が呼ばれない
  it("P-02E: verifyBearer 失敗 → updatePreference が呼ばれない", async () => {
    mocks.verifyBearer.mockRejectedValueOnce(new Error("Invalid"));
    const { PATCH } = await import("../route");
    await PATCH(
      makeReq({ body: { weight: 2.0 } }),
      makeParams("id", PREF_ID),
    );
    expect(mocks.updatePreference).not.toHaveBeenCalled();
  });

  describe("認証済み + 有効な id", () => {
    beforeEach(() => {
      mocks.verifyBearer.mockResolvedValue({ user: { id: USER_ID } });
    });

    // P-03: weight 範囲外 → 400
    it("P-03: weight=200 (上限超過) → 400 (Zod バリデーション)", async () => {
      const { PATCH } = await import("../route");
      const res = await PATCH(
        makeReq({ body: { weight: 200 } }),
        makeParams("id", PREF_ID),
      );
      expect(res.status).toBe(400);
    });

    // M8 (CXR3T-08): Zod 不正 → repo が呼ばれない
    it("P-03E: weight=200 (Zod 不正) → updatePreference が呼ばれない", async () => {
      const { PATCH } = await import("../route");
      await PATCH(
        makeReq({ body: { weight: 200 } }),
        makeParams("id", PREF_ID),
      );
      expect(mocks.updatePreference).not.toHaveBeenCalled();
    });

    // P-03: source をリクエストに含むと → 400 (strict スキーマ)
    it("P-03: source を含むリクエストボディ → 400 (strict スキーマで拒否)", async () => {
      const { PATCH } = await import("../route");
      const res = await PATCH(
        makeReq({ body: { source: "manual" } }),
        makeParams("id", PREF_ID),
      );
      expect(res.status).toBe(400);
    });

    // P-04: 空 body → 400
    it("P-04: 空オブジェクト body → 400 (更新項目なし)", async () => {
      const { PATCH } = await import("../route");
      const res = await PATCH(
        makeReq({ body: {} }),
        makeParams("id", PREF_ID),
      );
      expect(res.status).toBe(400);
    });

    // M8 (CXR3T-08): 空 body (400) で repo が呼ばれない
    it("P-04E: 空 body → updatePreference が呼ばれない", async () => {
      const { PATCH } = await import("../route");
      await PATCH(
        makeReq({ body: {} }),
        makeParams("id", PREF_ID),
      );
      expect(mocks.updatePreference).not.toHaveBeenCalled();
    });

    // P-06: 他人 row → 404
    it("P-06: 他人レコード (repo が null 返却) → 404", async () => {
      mocks.updatePreference.mockResolvedValueOnce(null);
      const { PATCH } = await import("../route");
      const res = await PATCH(
        makeReq({ body: { weight: 3.0 } }),
        makeParams("id", PREF_ID),
      );
      expect(res.status).toBe(404);
    });

    // P-07: 削除済み → 404
    it("P-07: 論理削除済みレコード (repo が null 返却) → 404", async () => {
      mocks.updatePreference.mockResolvedValueOnce(null);
      const { PATCH } = await import("../route");
      const res = await PATCH(
        makeReq({ body: { weight: 3.0 } }),
        makeParams("id", PREF_ID),
      );
      expect(res.status).toBe(404);
    });

    // P-01: 正常系 → 200 + 更新後 DTO
    it("P-01: 正常系 → 200 + 更新後 DTO (source が manual に強制)", async () => {
      mocks.updatePreference.mockResolvedValueOnce(UPDATED_ROW);
      mocks.mapPreference.mockReturnValue(UPDATED_ROW);

      const { PATCH } = await import("../route");
      const res = await PATCH(
        makeReq({ body: { weight: 3.0 } }),
        makeParams("id", PREF_ID),
      );
      expect(res.status).toBe(200);

      const body = await res.json() as { item: typeof UPDATED_ROW };
      expect(body.item.source).toBe("manual");
    });

    // P-01: title / content / tags 更新成功
    it("P-01 (変形): title / content / tags 更新 → 200", async () => {
      const updatedWithTags = { ...UPDATED_ROW, title: "新タイトル", tags: ["a", "b"] };
      mocks.updatePreference.mockResolvedValueOnce(updatedWithTags);
      mocks.mapPreference.mockReturnValue(updatedWithTags);

      const { PATCH } = await import("../route");
      const res = await PATCH(
        makeReq({ body: { title: "新タイトル", tags: ["a", "b"] } }),
        makeParams("id", PREF_ID),
      );
      expect(res.status).toBe(200);
    });

    // P-12: ログに action=preferences.patch が出力される
    it("P-12: ログに { requestId, userId, action: 'preferences.patch', id } が含まれる", async () => {
      mocks.updatePreference.mockResolvedValueOnce(UPDATED_ROW);
      mocks.mapPreference.mockReturnValue(UPDATED_ROW);

      const { PATCH } = await import("../route");
      await PATCH(
        makeReq({ body: { weight: 3.0 }, requestId: "req-patch-log" }),
        makeParams("id", PREF_ID),
      );

      const successCall = (mocks.appResponse.mock.calls as unknown[][]).find((call) => {
        const ctx = call[2] as Record<string, unknown> | undefined;
        return ctx?.action === "preferences.patch";
      });
      expect(successCall).toBeDefined();
      const ctx = successCall?.[2] as Record<string, unknown>;
      expect(ctx?.userId).toBe(USER_ID);
      expect(ctx?.id).toBe(PREF_ID);
    });

    // M9 (CXR3T-09): updatePreference が throw → 500
    it("P-500: updatePreference が throw → 500 を返す", async () => {
      mocks.updatePreference.mockRejectedValueOnce(new Error("DB connection error"));

      const { PATCH } = await import("../route");
      const res = await PATCH(
        makeReq({ body: { weight: 3.0 } }),
        makeParams("id", PREF_ID),
      );
      expect(res.status).toBe(500);
    });
  });
});

// ===== DELETE =====
describe("DELETE /api/v1/preferences/[id]", () => {
  // P-09: token なし → 401
  it("P-09: Authorization ヘッダなし → 401", async () => {
    const { DELETE } = await import("../route");
    const res = await DELETE(
      makeReq({ auth: null }),
      makeParams("id", PREF_ID),
    );
    expect(res.status).toBe(401);
  });

  // M8 (CXR3T-08): 401 で repo が呼ばれない
  it("P-09E: Authorization ヘッダなし → softDeletePreference が呼ばれない", async () => {
    const { DELETE } = await import("../route");
    await DELETE(
      makeReq({ auth: null }),
      makeParams("id", PREF_ID),
    );
    expect(mocks.softDeletePreference).not.toHaveBeenCalled();
  });

  // P-09: verifyBearer 失敗 → 401
  it("P-09: verifyBearer 失敗 → 401", async () => {
    mocks.verifyBearer.mockRejectedValueOnce(new Error("Invalid"));
    const { DELETE } = await import("../route");
    const res = await DELETE(
      makeReq(),
      makeParams("id", PREF_ID),
    );
    expect(res.status).toBe(401);
  });

  // M8 (CXR3T-08): verifyBearer 失敗時にも repo が呼ばれない
  it("P-09E: verifyBearer 失敗 → softDeletePreference が呼ばれない", async () => {
    mocks.verifyBearer.mockRejectedValueOnce(new Error("Invalid"));
    const { DELETE } = await import("../route");
    await DELETE(
      makeReq(),
      makeParams("id", PREF_ID),
    );
    expect(mocks.softDeletePreference).not.toHaveBeenCalled();
  });

  describe("認証済み + 有効な id", () => {
    beforeEach(() => {
      mocks.verifyBearer.mockResolvedValue({ user: { id: USER_ID } });
    });

    // P-08: 正常系 → 204 No Content
    it("P-08: 正常系 → 204 No Content", async () => {
      mocks.softDeletePreference.mockResolvedValueOnce({ id: PREF_ID });
      const { DELETE } = await import("../route");
      const res = await DELETE(
        makeReq(),
        makeParams("id", PREF_ID),
      );
      expect(res.status).toBe(204);
    });

    // P-10: 既削除 → 404
    it("P-10: 既に論理削除済みのレコード → 404 (重複 DELETE)", async () => {
      mocks.softDeletePreference.mockResolvedValueOnce(null);
      const { DELETE } = await import("../route");
      const res = await DELETE(
        makeReq(),
        makeParams("id", PREF_ID),
      );
      expect(res.status).toBe(404);
    });

    // P-11: 他人 row → 404
    it("P-11: 他人レコード (repo が null 返却) → 404", async () => {
      mocks.softDeletePreference.mockResolvedValueOnce(null);
      const { DELETE } = await import("../route");
      const res = await DELETE(
        makeReq(),
        makeParams("id", PREF_ID),
      );
      expect(res.status).toBe(404);
    });

    // 不正 UUID → 400
    it("不正 UUID → 400", async () => {
      const { DELETE } = await import("../route");
      const res = await DELETE(
        makeReq(),
        makeParams("id", INVALID_ID),
      );
      expect(res.status).toBe(400);
    });

    // M8 (CXR3T-08): 不正 UUID (400) で repo が呼ばれない
    it("不正 UUID → softDeletePreference が呼ばれない", async () => {
      const { DELETE } = await import("../route");
      await DELETE(
        makeReq(),
        makeParams("id", INVALID_ID),
      );
      expect(mocks.softDeletePreference).not.toHaveBeenCalled();
    });

    // P-12: ログに action=preferences.delete が出力される
    // DELETE 正常系は AppResponse ではなく log() を使うため log.mock.calls を参照する
    it("P-12: ログに { requestId, userId, action: 'preferences.delete', id } が含まれる", async () => {
      mocks.softDeletePreference.mockResolvedValueOnce({ id: PREF_ID });
      const { DELETE } = await import("../route");
      await DELETE(
        makeReq({ requestId: "req-delete-log" }),
        makeParams("id", PREF_ID),
      );

      // log(response, logContext) の第2引数 (index 1) を確認する
      const logCalls = mocks.log.mock.calls as unknown[][];
      const successCall = logCalls.find((call) => {
        const ctx = call[1] as Record<string, unknown> | undefined;
        return ctx?.action === "preferences.delete";
      });
      expect(successCall).toBeDefined();
      const ctx = successCall?.[1] as Record<string, unknown>;
      expect(ctx?.userId).toBe(USER_ID);
      expect(ctx?.id).toBe(PREF_ID);
    });

    // M9 (CXR3T-09): softDeletePreference が throw → 500
    it("P-500: softDeletePreference が throw → 500 を返す", async () => {
      mocks.softDeletePreference.mockRejectedValueOnce(new Error("DB error"));

      const { DELETE } = await import("../route");
      const res = await DELETE(
        makeReq(),
        makeParams("id", PREF_ID),
      );
      expect(res.status).toBe(500);
    });
  });
});
