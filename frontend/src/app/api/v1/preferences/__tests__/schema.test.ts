// preferences/schema.ts の Zod スキーマ単体テスト (2_plan.md §3: S-01〜S-09)
import { describe, expect, it } from "vitest";
import {
  CreatePreferenceRequestSchema,
  PatchPreferenceRequestSchema,
  PreferenceSchema,
  PreferencesListResponseSchema,
} from "../schema";

const VALID_PREFERENCE = {
  id: "550e8400-e29b-41d4-a716-446655440000",
  user_id: "550e8400-e29b-41d4-a716-446655440001",
  scope: "global",
  project_id: null,
  title: "フォントスタイル",
  content: "明朝体を好む",
  tags: ["font", "subtitle"],
  key: "subtitle.font_family",
  value: "Noto Serif JP",
  weight: 2.5,
  source: "manual" as const,
  evidence: null,
  is_deleted: false,
  created_at: "2026-04-01T00:00:00.000Z",
  updated_at: "2026-04-23T12:34:56.000Z",
  deleted_at: null,
  effective_weight: 2.3,
};

describe("PatchPreferenceRequestSchema", () => {
  // S-01: weight=0.1 (下限) が受け入れられる
  it("S-01: weight=0.1 は下限として受け入れられる", () => {
    const result = PatchPreferenceRequestSchema.safeParse({ weight: 0.1 });
    expect(result.success).toBe(true);
  });

  // S-02: weight=100.0 (上限) が受け入れられる
  it("S-02: weight=100.0 は上限として受け入れられる", () => {
    const result = PatchPreferenceRequestSchema.safeParse({ weight: 100.0 });
    expect(result.success).toBe(true);
  });

  // S-03: weight=0.09 (下限未満) で Zod error
  it("S-03: weight=0.09 は下限未満で拒否される", () => {
    const result = PatchPreferenceRequestSchema.safeParse({ weight: 0.09 });
    expect(result.success).toBe(false);
  });

  // S-04: weight=100.01 (上限超過) で Zod error
  it("S-04: weight=100.01 は上限超過で拒否される", () => {
    const result = PatchPreferenceRequestSchema.safeParse({ weight: 100.01 });
    expect(result.success).toBe(false);
  });

  // S-05: リクエストボディに source を含めない (strict スキーマで失敗)
  it("S-05: リクエストボディに source を含めると拒否される (strict スキーマ)", () => {
    const result = PatchPreferenceRequestSchema.safeParse({ source: "manual" });
    expect(result.success).toBe(false);
  });

  // S-06: 空 body は safeParse 後に Object.keys(payload).length === 0 で 400 となる
  it("S-06: 空のオブジェクトは Zod parse は成功するが空ペイロードとなる", () => {
    const result = PatchPreferenceRequestSchema.safeParse({});
    // strict スキーマだが全フィールドが optional → 空は parse 成功
    expect(result.success).toBe(true);
    if (result.success) {
      expect(Object.keys(result.data)).toHaveLength(0);
    }
  });

  // S-07: title と tags の部分更新が許容される
  it("S-07: title と tags の部分更新が許容される", () => {
    const result = PatchPreferenceRequestSchema.safeParse({
      title: "新しいタイトル",
      tags: ["tag-a", "tag-b"],
    });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.title).toBe("新しいタイトル");
      expect(result.data.tags).toEqual(["tag-a", "tag-b"]);
    }
  });

  // tags が配列以外の場合は拒否される
  it("tags が文字列 (配列でない) の場合は拒否される", () => {
    const result = PatchPreferenceRequestSchema.safeParse({ tags: "not-an-array" });
    expect(result.success).toBe(false);
  });
});

describe("PreferenceSchema (出力 DTO)", () => {
  // S-08: フル DTO の parse が成功する
  it("S-08: 正しい DTO 形状は parse に成功する", () => {
    const result = PreferenceSchema.safeParse(VALID_PREFERENCE);
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.id).toBe(VALID_PREFERENCE.id);
      expect(result.data.effective_weight).toBe(VALID_PREFERENCE.effective_weight);
    }
  });

  // effective_weight が含まれていないと失敗する
  it("effective_weight が欠落した場合は parse に失敗する", () => {
    const { effective_weight: _ew, ...without } = VALID_PREFERENCE;
    const result = PreferenceSchema.safeParse(without);
    expect(result.success).toBe(false);
  });
});

describe("PreferencesListResponseSchema (出力レスポンス)", () => {
  // S-09: flat な Preference[] を含む items フィールドで parse 成功
  it("S-09: flat Preference[] を含む items フィールドで parse 成功する", () => {
    const result = PreferencesListResponseSchema.safeParse({
      items: [VALID_PREFERENCE],
    });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.items).toHaveLength(1);
    }
  });

  // 空配列も有効
  it("空の items 配列も有効", () => {
    const result = PreferencesListResponseSchema.safeParse({ items: [] });
    expect(result.success).toBe(true);
  });
});

describe("CreatePreferenceRequestSchema", () => {
  // C-S01: title のみで作成でき、content/tags/weight にデフォルトが入る
  it("C-S01: title のみ → success、content='' / tags=[] / weight=1.0 のデフォルトが補完される", () => {
    const result = CreatePreferenceRequestSchema.safeParse({ title: "字幕は明朝体" });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data).toEqual({
        title: "字幕は明朝体",
        content: "",
        tags: [],
        weight: 1.0,
      });
    }
  });

  // C-S02: title 空文字 (trim 後) は拒否
  it("C-S02: title が空白のみ → 400 相当の失敗", () => {
    const result = CreatePreferenceRequestSchema.safeParse({ title: "   " });
    expect(result.success).toBe(false);
  });

  // C-S03: .strict() — source を含む body は拒否 (repo が manual を強制するため)
  it("C-S03: source を含む body → 失敗 (strict)", () => {
    const result = CreatePreferenceRequestSchema.safeParse({ title: "嗜好", source: "system" });
    expect(result.success).toBe(false);
  });

  // C-S04: weight 範囲外は拒否 (POST は手動レンジ 0.1〜10.0、PATCH の 100.0 とは契約分離)
  it("C-S04: weight=0 / weight=10.1 → 失敗、weight=10.0 → 成功", () => {
    expect(CreatePreferenceRequestSchema.safeParse({ title: "嗜好", weight: 0 }).success).toBe(false);
    expect(CreatePreferenceRequestSchema.safeParse({ title: "嗜好", weight: 10.1 }).success).toBe(false);
    expect(CreatePreferenceRequestSchema.safeParse({ title: "嗜好", weight: 10.0 }).success).toBe(true);
  });
});
