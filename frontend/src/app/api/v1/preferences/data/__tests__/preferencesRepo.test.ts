// preferencesRepo.ts ユニットテスト (2_plan.md §3: R-01〜R-13)
// Supabase クライアントは vi.hoisted でモックし、アプリ層のロジックを隔離する
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

// ---------- Supabase クライアント mock ----------
const mockSupabaseAdmin = vi.fn();

vi.mock("@/lib/supabase/server", () => ({
  supabaseAdmin: () => mockSupabaseAdmin(),
}));

// decay も mock して決定論的な値を返す
vi.mock("@/lib/preferences/decay", () => ({
  calculateEffectiveWeight: vi.fn((weight: number) => weight * 0.9),
}));

// ---------- テストデータ ----------
// UUID 形式が必要 (PreferenceSchema が z.string().uuid() を要求するため)
const USER_ID = "aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa";
const OTHER_USER_ID = "bbbbbbbb-bbbb-4bbb-bbbb-bbbbbbbbbbbb";
const PREF_ID = "cccccccc-cccc-4ccc-aaaa-cccccccccccc";
const OTHER_PREF_ID = "eeeeeeee-eeee-4eee-aaaa-eeeeeeeeeeee";

const PREF_ROW = {
  id: PREF_ID,
  user_id: USER_ID,
  scope: "global",
  project_id: null,
  title: "テスト嗜好",
  content: "テスト内容",
  tags: ["tag1"],
  key: "subtitle.font_family",
  value: "Noto Sans JP",
  weight: 2.0,
  source: "manual",
  evidence: null,
  is_deleted: false,
  created_at: "2026-04-01T00:00:00.000Z",
  updated_at: "2026-04-23T12:34:56.000Z",
  deleted_at: null,
};

const OTHER_USER_ROW = {
  ...PREF_ROW,
  id: "dddddddd-dddd-4ddd-aaaa-dddddddddddd",
  user_id: OTHER_USER_ID,
};

afterEach(() => {
  vi.clearAllMocks();
  vi.useRealTimers();
});

// ---------- テスト本体 ----------
describe("listPreferences", () => {
  // M4 (TOR3T-04): R-01 で weight 2 段目ソートを検証
  it("R-01: userId フィルタ・is_deleted=false フィルタ・order (updated_at desc + weight desc) ・limit が呼ばれ rows を返す", async () => {
    // Arrange
    const orderFn = vi.fn();
    const limitFn = vi.fn().mockResolvedValue({ data: [PREF_ROW], error: null });
    const selectFn = vi.fn();
    const eqFn = vi.fn();

    const chain = {
      select: vi.fn(() => chain),
      eq: vi.fn(() => chain),
      order: vi.fn(() => chain),
      limit: limitFn,
    };
    eqFn.mockReturnValue(chain);
    orderFn.mockReturnValue(chain);
    selectFn.mockReturnValue(chain);
    chain.select = selectFn;
    chain.eq = eqFn;
    chain.order = orderFn;

    mockSupabaseAdmin.mockReturnValue({ from: vi.fn(() => chain) });

    const { listPreferences } = await import("../preferencesRepo");

    // Act
    const result = await listPreferences(USER_ID);

    // Assert
    expect(result).toHaveLength(1);
    expect(result[0]?.id).toBe(PREF_ID);
    // eq が user_id と is_deleted で 2 回呼ばれている
    expect(eqFn).toHaveBeenCalledWith("user_id", USER_ID);
    expect(eqFn).toHaveBeenCalledWith("is_deleted", false);
    // M4: 2 段ソート検証 (updated_at desc + weight desc)
    expect(orderFn).toHaveBeenCalledWith("updated_at", { ascending: false });
    expect(orderFn).toHaveBeenCalledWith("weight", { ascending: false });
    expect(orderFn).toHaveBeenCalledTimes(2);
    // limit(200) が呼ばれている
    expect(limitFn).toHaveBeenCalledWith(200);
  });

  it("R-02: Supabase エラー時は例外を throw する", async () => {
    const supabaseError = new Error("DB connection failed");
    const chain = {
      select: vi.fn(() => chain),
      eq: vi.fn(() => chain),
      order: vi.fn(() => chain),
      limit: vi.fn().mockResolvedValue({ data: null, error: supabaseError }),
    };
    mockSupabaseAdmin.mockReturnValue({ from: vi.fn(() => chain) });

    const { listPreferences } = await import("../preferencesRepo");
    await expect(listPreferences(USER_ID)).rejects.toThrow("DB connection failed");
  });

  it("R-03: 他人の row が返ってきても .eq('user_id', userId) フィルタが呼ばれている (owner guard)", async () => {
    // mock は他人の row を返すが、eq フィルタが user_id で正しく呼ばれていることを確認
    const chain = {
      select: vi.fn(() => chain),
      eq: vi.fn(() => chain),
      order: vi.fn(() => chain),
      limit: vi.fn().mockResolvedValue({ data: [OTHER_USER_ROW], error: null }),
    };
    const eqFn = chain.eq;
    mockSupabaseAdmin.mockReturnValue({ from: vi.fn(() => chain) });

    const { listPreferences } = await import("../preferencesRepo");
    const result = await listPreferences(USER_ID);

    // eq("user_id", userId) が必ず付与されていること (owner guard の存在を確認)
    expect(eqFn).toHaveBeenCalledWith("user_id", USER_ID);
    // eq("is_deleted", false) も付与されていること
    expect(eqFn).toHaveBeenCalledWith("is_deleted", false);
    // 返り値も確認 (mock が返した他人 row をそのまま返す、フィルタは DB 側に委譲)
    expect(result).toHaveLength(1);
  });
});

describe("getPreferenceById", () => {
  // M3 (TOR3T-03): R-04 で id/user_id/is_deleted の 3 条件すべてを assert
  it("R-04: 正常系 — .eq('id', id) / .eq('user_id', userId) / .eq('is_deleted', false) が付与されて row を返す", async () => {
    const maybeSingleFn = vi.fn().mockResolvedValue({ data: PREF_ROW, error: null });
    const chain = {
      select: vi.fn(() => chain),
      eq: vi.fn(() => chain),
      maybeSingle: maybeSingleFn,
    };
    mockSupabaseAdmin.mockReturnValue({ from: vi.fn(() => chain) });

    const { getPreferenceById } = await import("../preferencesRepo");
    const result = await getPreferenceById(PREF_ID, USER_ID);

    expect(result).not.toBeNull();
    expect(result?.id).toBe(PREF_ID);
    // M3: 3 条件すべてを assert
    expect(chain.eq).toHaveBeenCalledWith("id", PREF_ID);
    expect(chain.eq).toHaveBeenCalledWith("user_id", USER_ID);
    expect(chain.eq).toHaveBeenCalledWith("is_deleted", false);
    expect(chain.eq).toHaveBeenCalledTimes(3);
  });

  // M3 (TOR3T-03): R-05 で他人 id 渡し時も 3 条件を assert
  it("R-05: 他人の id を渡すと null が返る (owner guard) — 3 条件フィルタが付与されていること", async () => {
    const maybeSingleFn = vi.fn().mockResolvedValue({ data: null, error: null });
    const chain = {
      select: vi.fn(() => chain),
      eq: vi.fn(() => chain),
      maybeSingle: maybeSingleFn,
    };
    mockSupabaseAdmin.mockReturnValue({ from: vi.fn(() => chain) });

    const { getPreferenceById } = await import("../preferencesRepo");
    const result = await getPreferenceById(OTHER_PREF_ID, USER_ID);

    expect(result).toBeNull();
    // M3: id / user_id / is_deleted の 3 条件を assert
    expect(chain.eq).toHaveBeenCalledWith("id", OTHER_PREF_ID);
    expect(chain.eq).toHaveBeenCalledWith("user_id", USER_ID);
    expect(chain.eq).toHaveBeenCalledWith("is_deleted", false);
  });

  // M3 (TOR3T-03): R-06 で is_deleted=false フィルタを明示 assert
  it("R-06: is_deleted=true のレコードは null が返る — .eq('id', id) / .eq('is_deleted', false) が付与", async () => {
    // mock は null を返す (is_deleted=false 条件で除外されるため)
    const maybeSingleFn = vi.fn().mockResolvedValue({ data: null, error: null });
    const chain = {
      select: vi.fn(() => chain),
      eq: vi.fn(() => chain),
      maybeSingle: maybeSingleFn,
    };
    mockSupabaseAdmin.mockReturnValue({ from: vi.fn(() => chain) });

    const { getPreferenceById } = await import("../preferencesRepo");
    const result = await getPreferenceById(PREF_ID, USER_ID);

    expect(result).toBeNull();
    expect(chain.eq).toHaveBeenCalledWith("id", PREF_ID);
    expect(chain.eq).toHaveBeenCalledWith("is_deleted", false);
    expect(chain.eq).toHaveBeenCalledWith("user_id", USER_ID);
  });

  // B1 (CXR3T-01): getPreferenceById の Supabase エラーパス
  it("R-04E: Supabase エラー時は例外を throw する", async () => {
    const supabaseError = { message: "Connection refused" };
    const maybeSingleFn = vi.fn().mockResolvedValue({ data: null, error: supabaseError });
    const chain = {
      select: vi.fn(() => chain),
      eq: vi.fn(() => chain),
      maybeSingle: maybeSingleFn,
    };
    mockSupabaseAdmin.mockReturnValue({ from: vi.fn(() => chain) });

    const { getPreferenceById } = await import("../preferencesRepo");
    await expect(getPreferenceById(PREF_ID, USER_ID)).rejects.toMatchObject({
      message: "Connection refused",
    });
  });
});

describe("updatePreference", () => {
  // M3 (TOR3T-03): R-07 で id/user_id/is_deleted の 3 条件すべてを assert
  it("R-07: 正常系 — .eq('id', id) / .eq('user_id', userId) / .eq('is_deleted', false) 付与 + source: 'manual' 強制注入", async () => {
    const updatedRow = { ...PREF_ROW, weight: 5.0, source: "manual" };
    const maybeSingleFn = vi.fn().mockResolvedValue({ data: updatedRow, error: null });
    const chain = {
      update: vi.fn(() => chain),
      eq: vi.fn(() => chain),
      select: vi.fn(() => chain),
      maybeSingle: maybeSingleFn,
    };
    mockSupabaseAdmin.mockReturnValue({ from: vi.fn(() => chain) });

    const { updatePreference } = await import("../preferencesRepo");
    const result = await updatePreference(PREF_ID, USER_ID, { weight: 5.0 });

    expect(result).not.toBeNull();
    expect(result?.source).toBe("manual");
    // M3: 3 条件すべてを assert
    expect(chain.eq).toHaveBeenCalledWith("id", PREF_ID);
    expect(chain.eq).toHaveBeenCalledWith("user_id", USER_ID);
    expect(chain.eq).toHaveBeenCalledWith("is_deleted", false);
    expect(chain.eq).toHaveBeenCalledTimes(3);
    // update には source: "manual" が含まれているはず
    expect(chain.update).toHaveBeenCalledWith(
      expect.objectContaining({ source: "manual" }),
    );
  });

  // M3 (TOR3T-03): R-08 で他人 row 更新時も 3 条件を assert
  it("R-08: 他人の row は更新できない (maybeSingle が null を返す) — id / user_id / is_deleted 3 条件付与", async () => {
    const maybeSingleFn = vi.fn().mockResolvedValue({ data: null, error: null });
    const chain = {
      update: vi.fn(() => chain),
      eq: vi.fn(() => chain),
      select: vi.fn(() => chain),
      maybeSingle: maybeSingleFn,
    };
    mockSupabaseAdmin.mockReturnValue({ from: vi.fn(() => chain) });

    const { updatePreference } = await import("../preferencesRepo");
    const result = await updatePreference(OTHER_PREF_ID, USER_ID, { weight: 3.0 });

    expect(result).toBeNull();
    // M3: id / user_id / is_deleted の 3 条件を assert
    expect(chain.eq).toHaveBeenCalledWith("id", OTHER_PREF_ID);
    expect(chain.eq).toHaveBeenCalledWith("user_id", USER_ID);
    expect(chain.eq).toHaveBeenCalledWith("is_deleted", false);
  });

  // M7 (CXR3T-06): R-09 で source='chat' を強制注入して manual で上書きされることを検証
  it("R-09: リクエストに source='chat' を強制注入しても source='manual' で上書きされる", async () => {
    const maybeSingleFn = vi.fn().mockResolvedValue({ data: { ...PREF_ROW, source: "manual" }, error: null });
    const chain = {
      update: vi.fn(() => chain),
      eq: vi.fn(() => chain),
      select: vi.fn(() => chain),
      maybeSingle: maybeSingleFn,
    };
    mockSupabaseAdmin.mockReturnValue({ from: vi.fn(() => chain) });

    const { updatePreference } = await import("../preferencesRepo");
    // M7: 型外の source: "chat" を強制注入
    await updatePreference(
      PREF_ID,
      USER_ID,
      { weight: 2.0, ...{ source: "chat" } } as Parameters<typeof updatePreference>[2],
    );

    // update payload で source が "manual" に書き換わっていること
    expect(chain.update).toHaveBeenCalledWith(
      expect.objectContaining({ source: "manual" }),
    );
    // source: "chat" が渡されていないこと
    expect(chain.update).not.toHaveBeenCalledWith(
      expect.objectContaining({ source: "chat" }),
    );
  });

  // B1 (CXR3T-01): updatePreference の Supabase エラーパス
  it("R-07E: Supabase エラー時は例外を throw する", async () => {
    const supabaseError = { message: "Update failed" };
    const maybeSingleFn = vi.fn().mockResolvedValue({ data: null, error: supabaseError });
    const chain = {
      update: vi.fn(() => chain),
      eq: vi.fn(() => chain),
      select: vi.fn(() => chain),
      maybeSingle: maybeSingleFn,
    };
    mockSupabaseAdmin.mockReturnValue({ from: vi.fn(() => chain) });

    const { updatePreference } = await import("../preferencesRepo");
    await expect(updatePreference(PREF_ID, USER_ID, { weight: 5.0 })).rejects.toMatchObject({
      message: "Update failed",
    });
  });
});

describe("softDeletePreference", () => {
  // M2 (TOR3T-02 + CXR3T-07): R-10 で deleted_at が ISO 8601 文字列で ≒ now() であることを検証
  // M3 (TOR3T-03): 3 条件すべての assert
  it("R-10: 正常系 — is_deleted=true, deleted_at=ISO8601文字列 が SET され id/user_id/is_deleted=false の 3 条件付き", async () => {
    vi.useFakeTimers();
    const FIXED_NOW = new Date("2026-05-25T10:00:00.000Z");
    vi.setSystemTime(FIXED_NOW);

    const maybeSingleFn = vi.fn().mockResolvedValue({ data: { id: PREF_ID }, error: null });
    const chain = {
      update: vi.fn(() => chain),
      eq: vi.fn(() => chain),
      select: vi.fn(() => chain),
      maybeSingle: maybeSingleFn,
    };
    mockSupabaseAdmin.mockReturnValue({ from: vi.fn(() => chain) });

    const { softDeletePreference } = await import("../preferencesRepo");
    const result = await softDeletePreference(PREF_ID, USER_ID);

    expect(result).not.toBeNull();
    expect(result?.id).toBe(PREF_ID);
    // M2: deleted_at が ISO 8601 文字列で、固定時刻と一致すること
    expect(chain.update).toHaveBeenCalledWith(
      expect.objectContaining({
        is_deleted: true,
        deleted_at: FIXED_NOW.toISOString(),
      }),
    );
    // deleted_at が ISO 8601 形式であること (追加の正規表現チェック)
    const updateCallArg = (chain.update.mock.calls[0] as unknown[])[0] as Record<string, unknown>;
    const deletedAt = updateCallArg.deleted_at as string;
    expect(typeof deletedAt).toBe("string");
    expect(deletedAt).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/);
    // M3: 3 条件すべてを assert
    expect(chain.eq).toHaveBeenCalledWith("id", PREF_ID);
    expect(chain.eq).toHaveBeenCalledWith("user_id", USER_ID);
    expect(chain.eq).toHaveBeenCalledWith("is_deleted", false);
    expect(chain.eq).toHaveBeenCalledTimes(3);

    vi.useRealTimers();
  });

  it("R-11: 既に論理削除済みのレコードは null を返す (二重削除で 404 発生の根拠)", async () => {
    // is_deleted=false 条件により 0 行になるため null を返す
    const maybeSingleFn = vi.fn().mockResolvedValue({ data: null, error: null });
    const chain = {
      update: vi.fn(() => chain),
      eq: vi.fn(() => chain),
      select: vi.fn(() => chain),
      maybeSingle: maybeSingleFn,
    };
    mockSupabaseAdmin.mockReturnValue({ from: vi.fn(() => chain) });

    const { softDeletePreference } = await import("../preferencesRepo");
    const result = await softDeletePreference(PREF_ID, USER_ID);

    expect(result).toBeNull();
  });

  // M3 (TOR3T-03): R-12 で他人 row 削除時も 3 条件を assert
  it("R-12: 他人の row は削除できない (maybeSingle が null を返す) — id / user_id / is_deleted 3 条件付与", async () => {
    const maybeSingleFn = vi.fn().mockResolvedValue({ data: null, error: null });
    const chain = {
      update: vi.fn(() => chain),
      eq: vi.fn(() => chain),
      select: vi.fn(() => chain),
      maybeSingle: maybeSingleFn,
    };
    mockSupabaseAdmin.mockReturnValue({ from: vi.fn(() => chain) });

    const { softDeletePreference } = await import("../preferencesRepo");
    const result = await softDeletePreference(OTHER_PREF_ID, USER_ID);

    expect(result).toBeNull();
    // M3: id / user_id / is_deleted の 3 条件を assert
    expect(chain.eq).toHaveBeenCalledWith("id", OTHER_PREF_ID);
    expect(chain.eq).toHaveBeenCalledWith("user_id", USER_ID);
    expect(chain.eq).toHaveBeenCalledWith("is_deleted", false);
  });

  // B1 (CXR3T-01): softDeletePreference の Supabase エラーパス
  it("R-10E: Supabase エラー時は例外を throw する", async () => {
    const supabaseError = { message: "Delete failed" };
    const maybeSingleFn = vi.fn().mockResolvedValue({ data: null, error: supabaseError });
    const chain = {
      update: vi.fn(() => chain),
      eq: vi.fn(() => chain),
      select: vi.fn(() => chain),
      maybeSingle: maybeSingleFn,
    };
    mockSupabaseAdmin.mockReturnValue({ from: vi.fn(() => chain) });

    const { softDeletePreference } = await import("../preferencesRepo");
    await expect(softDeletePreference(PREF_ID, USER_ID)).rejects.toMatchObject({
      message: "Delete failed",
    });
  });
});

// SEC-CX-01 緩和: repo 境界で userId UUID assertion が effective か検証する。
// supabaseAdmin() を呼ぶ前に Zod が throw して fail-closed することを担保する。
describe("userId UUID assertion (SEC-CX-01)", () => {
  it("R-SEC-01: listPreferences は空文字 userId で Zod エラー、Supabase に到達しない", async () => {
    const fromFn = vi.fn();
    mockSupabaseAdmin.mockReturnValue({ from: fromFn });

    const { listPreferences } = await import("../preferencesRepo");
    await expect(listPreferences("")).rejects.toThrow();
    expect(fromFn).not.toHaveBeenCalled();
  });

  it("R-SEC-02: getPreferenceById は非 UUID userId で Zod エラー、Supabase に到達しない", async () => {
    const fromFn = vi.fn();
    mockSupabaseAdmin.mockReturnValue({ from: fromFn });

    const { getPreferenceById } = await import("../preferencesRepo");
    await expect(getPreferenceById(PREF_ID, "not-a-uuid")).rejects.toThrow();
    expect(fromFn).not.toHaveBeenCalled();
  });

  it("R-SEC-03: updatePreference は非 UUID userId で Zod エラー", async () => {
    const fromFn = vi.fn();
    mockSupabaseAdmin.mockReturnValue({ from: fromFn });

    const { updatePreference } = await import("../preferencesRepo");
    await expect(
      updatePreference(PREF_ID, "', OR 1=1--", { weight: 1 }),
    ).rejects.toThrow();
    expect(fromFn).not.toHaveBeenCalled();
  });

  it("R-SEC-04: softDeletePreference は非 UUID userId で Zod エラー", async () => {
    const fromFn = vi.fn();
    mockSupabaseAdmin.mockReturnValue({ from: fromFn });

    const { softDeletePreference } = await import("../preferencesRepo");
    await expect(softDeletePreference(PREF_ID, "xxx")).rejects.toThrow();
    expect(fromFn).not.toHaveBeenCalled();
  });

  it("R-SEC-05: cross-user — 他人 userId を渡すと 0 件相当 (mock では null を返す)", async () => {
    // RLS バイパス + .eq("user_id", OTHER_USER_ID) で他人の id ヒットしない経路を確認
    const maybeSingleFn = vi.fn().mockResolvedValue({ data: null, error: null });
    const chain = {
      select: vi.fn(() => chain),
      eq: vi.fn(() => chain),
      maybeSingle: maybeSingleFn,
    };
    mockSupabaseAdmin.mockReturnValue({ from: vi.fn(() => chain) });

    const { getPreferenceById } = await import("../preferencesRepo");
    const result = await getPreferenceById(PREF_ID, OTHER_USER_ID);

    expect(result).toBeNull();
    // user_id 条件が正しく OTHER_USER_ID で呼ばれていること
    expect(chain.eq).toHaveBeenCalledWith("user_id", OTHER_USER_ID);
  });
});

describe("mapPreference", () => {
  it("R-13: mapPreference が effective_weight を含む DTO を返す", async () => {
    const { mapPreference } = await import("../preferencesRepo");
    const { calculateEffectiveWeight } = await import("@/lib/preferences/decay");

    const dto = mapPreference(PREF_ROW, new Date("2026-04-23T12:34:56.000Z"));

    expect(dto.id).toBe(PREF_ROW.id);
    expect(dto.effective_weight).toBeDefined();
    expect(typeof dto.effective_weight).toBe("number");
    // calculateEffectiveWeight が呼ばれていること
    expect(calculateEffectiveWeight).toHaveBeenCalledWith(
      PREF_ROW.weight,
      PREF_ROW.updated_at,
      expect.any(Date),
    );
  });
});

describe("createPreference", () => {
  // C-R01: insert payload に owner / scope=user / source=manual が固定で入る
  it("C-R01: user_id / scope='user' / project_id=null / source='manual' / evidence={} が insert に渡り row を返す", async () => {
    const singleFn = vi.fn().mockResolvedValue({ data: PREF_ROW, error: null });
    const selectFn = vi.fn(() => ({ single: singleFn }));
    const insertFn = vi.fn(() => ({ select: selectFn }));
    mockSupabaseAdmin.mockReturnValue({ from: vi.fn(() => ({ insert: insertFn })) });

    const { createPreference } = await import("../preferencesRepo");

    const result = await createPreference(USER_ID, {
      title: "字幕は明朝体",
      content: "字幕テキストには明朝体を使う",
      tags: ["font"],
      weight: 2.0,
    });

    expect(result.id).toBe(PREF_ID);
    expect(insertFn).toHaveBeenCalledWith({
      user_id: USER_ID,
      scope: "user",
      project_id: null,
      title: "字幕は明朝体",
      content: "字幕テキストには明朝体を使う",
      tags: ["font"],
      weight: 2.0,
      source: "manual",
      evidence: {},
    });
  });

  // C-R02: 不正 userId は owner guard (UUID assertion) で throw
  it("C-R02: userId が UUID でない → throw (Supabase へ到達しない)", async () => {
    const fromFn = vi.fn();
    mockSupabaseAdmin.mockReturnValue({ from: fromFn });

    const { createPreference } = await import("../preferencesRepo");

    await expect(
      createPreference("not-a-uuid", { title: "嗜好", content: "", tags: [], weight: 1.0 }),
    ).rejects.toThrow();
    expect(fromFn).not.toHaveBeenCalled();
  });

  // C-R03: Supabase error → throw
  it("C-R03: insert が error を返す → throw", async () => {
    const singleFn = vi.fn().mockResolvedValue({ data: null, error: new Error("insert failed") });
    const selectFn = vi.fn(() => ({ single: singleFn }));
    const insertFn = vi.fn(() => ({ select: selectFn }));
    mockSupabaseAdmin.mockReturnValue({ from: vi.fn(() => ({ insert: insertFn })) });

    const { createPreference } = await import("../preferencesRepo");

    await expect(
      createPreference(USER_ID, { title: "嗜好", content: "", tags: [], weight: 1.0 }),
    ).rejects.toThrow("insert failed");
  });
});
