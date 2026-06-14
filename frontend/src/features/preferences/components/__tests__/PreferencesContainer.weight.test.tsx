// PreferencesContainer — weight 編集系テスト (2_plan.md §3: W-01〜W-06)
// @vitest-environment jsdom
import type { Preference } from "@v1/preferences/schema";
import { cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PreferencesContainer } from "../PreferencesContainer";

// sonner toast のモック
vi.mock("sonner", () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
    warning: vi.fn(),
  },
}));

// shadcn/ui Accordion mock (jsdom ではアニメーション系が動かないため)
vi.mock("@/components/ui/accordion", () => ({
  Accordion: ({ children }: { children: React.ReactNode }) => <div data-testid="accordion">{children}</div>,
  AccordionItem: ({ children }: { children: React.ReactNode }) => <div data-testid="accordion-item">{children}</div>,
  AccordionTrigger: ({ children }: { children: React.ReactNode }) => <button data-testid="accordion-trigger">{children}</button>,
  AccordionContent: ({ children }: { children: React.ReactNode }) => <div data-testid="accordion-content">{children}</div>,
}));

// Slider mock:
// onValueChange はドラッグ中のローカル state 更新のみ。
// onValueCommit が API 発火のトリガー (PreferenceRow.tsx の draftWeight 設計)。
// fireEvent.change でこの両方を 1 shot シミュレートして fetch を発火させる。
vi.mock("@/components/ui/slider", () => ({
  Slider: ({
    value,
    onValueChange,
    onValueCommit,
    min,
    max,
    disabled,
    "aria-label": ariaLabel,
  }: {
    "value": number[]
    "onValueChange"?: (val: number[]) => void
    "onValueCommit"?: (val: number[]) => void
    "min": number
    "max": number
    "step": number
    "disabled"?: boolean
    "aria-label"?: string
  }) => (
    <input
      type="range"
      aria-label={ariaLabel}
      min={min}
      max={max}
      value={value[0]}
      disabled={disabled}
      onChange={(e) => {
        const v = Number(e.target.value);
        onValueChange?.([v]);
        onValueCommit?.([v]); // drag 完了 (commit) を同時シミュレート
      }}
      data-testid="weight-slider"
    />
  ),
}));

// ---------- テストデータ ----------
const makePref = (overrides: Partial<Preference> = {}): Preference => ({
  id: "pref-001",
  user_id: "user-aaa",
  scope: "global",
  project_id: null,
  title: "フォントスタイル",
  content: "明朝体を好む",
  tags: ["font"],
  key: "subtitle.font_family",
  value: "Noto Serif JP",
  weight: 2.0,
  source: "manual",
  evidence: null,
  is_deleted: false,
  created_at: "2026-04-01T00:00:00.000Z",
  updated_at: "2026-04-23T12:34:56.000Z",
  deleted_at: null,
  effective_weight: 1.8,
  ...overrides,
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

// range input の値変更ヘルパー (userEvent は range input に対応しないため fireEvent を使う)
function changeSlider(slider: HTMLInputElement, value: string) {
  fireEvent.change(slider, { target: { value } });
}

describe("PreferencesContainer — weight 編集", () => {
  // W-01: 空状態 → PreferencesEmptyState 表示
  it("W-01: initialItems が空のとき '嗜好が学習されていません' の空状態 UI を表示する", () => {
    const { container } = render(<PreferencesContainer initialItems={[]} />);
    expect(container.textContent).toContain("まだ嗜好が学習されていません");
  });

  // W-02: 正常一覧表示 + weight スライダー 0.1〜10.0 レンジ
  it("W-02: items が存在するとき title が表示され weight スライダーが max=10 で表示される", () => {
    const { container } = render(<PreferencesContainer initialItems={[makePref()]} />);
    expect(container.textContent).toContain("フォントスタイル");

    const slider = container.querySelector("[data-testid='weight-slider']") as HTMLInputElement;
    expect(slider).not.toBeNull();
    expect(slider.min).toBe("0.1");
    expect(Number(slider.max)).toBe(10);
  });

  // W-03: Slider onValueCommit → fetch が呼ばれる
  it("W-03: Slider を操作すると PATCH fetch が呼ばれる", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({ item: makePref({ weight: 5.0, effective_weight: 4.5 }) }),
    });
    vi.stubGlobal("fetch", fetchMock);

    const { container } = render(<PreferencesContainer initialItems={[makePref({ weight: 2.0 })]} />);

    const slider = container.querySelector("[data-testid='weight-slider']") as HTMLInputElement;
    changeSlider(slider, "5");

    // fetch が呼ばれている (PATCH リクエスト)
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalled();
    });
  });

  // W-04: Slider onValueCommit → PATCH エンドポイント + method + body の weight 値検証 (M10 対応)
  it("W-04: PATCH API が /api/v1/preferences/{id} に method=PATCH, body.weight=5 で呼ばれる", async () => {
    const updatedPref = makePref({ weight: 5.0, effective_weight: 4.5 });
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({ item: updatedPref }),
    });
    vi.stubGlobal("fetch", fetchMock);

    const { container } = render(<PreferencesContainer initialItems={[makePref({ weight: 2.0 })]} />);

    const slider = container.querySelector("[data-testid='weight-slider']") as HTMLInputElement;
    changeSlider(slider, "5");

    // URL / method / body.weight を検証 (M10)
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/v1/preferences/pref-001",
        expect.objectContaining({
          method: "PATCH",
          body: JSON.stringify({ weight: 5 }),
        }),
      );
    });
  });

  // W-05: Slider onValueCommit → fetch PATCH 失敗 → 元値にロールバック + toast.error
  it("W-05: PATCH API 失敗時に toast.error が呼ばれ weight がロールバックされる", async () => {
    const { toast } = await import("sonner");
    const fetchMock = vi.fn().mockResolvedValue({
      ok: false,
      json: () => Promise.resolve({ code: 500, message: "Server Error" }),
    });
    vi.stubGlobal("fetch", fetchMock);

    const { container } = render(<PreferencesContainer initialItems={[makePref({ weight: 2.0 })]} />);

    const slider = container.querySelector("[data-testid='weight-slider']") as HTMLInputElement;
    const originalValue = slider.value;
    changeSlider(slider, "8");

    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith("嗜好の更新に失敗しました");
    });

    // ロールバック: weight スライダーが元の値に戻っている
    await waitFor(() => {
      const sliderAfter = container.querySelector("[data-testid='weight-slider']") as HTMLInputElement;
      expect(sliderAfter.value).toBe(originalValue);
    });
  });

  // W-07: weight > 10 (accept 加算で到達しうる) → 表示は実値、スライダー位置のみクランプ
  it("W-07: weight が 10 を超えるとき表示は実値のまま、スライダー位置だけ 10 にクランプされる", () => {
    const { container } = render(
      <PreferencesContainer initialItems={[makePref({ weight: 35.0 })]} />,
    );

    // 表示テキストは保存値そのまま (10.0 と偽らない)
    expect(container.textContent).toContain("35.0");

    // スライダー位置は UI レンジ上限 10 にクランプ
    const slider = container.querySelector("[data-testid='weight-slider']") as HTMLInputElement;
    expect(slider.value).toBe("10");
  });

  // W-06: エラー toast 文言確認 (fetch reject パスの別異常系)
  it("W-06: PATCH fetch が reject したとき '嗜好の更新に失敗しました' の toast.error が呼ばれる", async () => {
    const { toast } = await import("sonner");
    const fetchMock = vi.fn().mockRejectedValue(new Error("Network error"));
    vi.stubGlobal("fetch", fetchMock);

    const { container } = render(<PreferencesContainer initialItems={[makePref()]} />);

    const slider = container.querySelector("[data-testid='weight-slider']") as HTMLInputElement;
    changeSlider(slider, "9");

    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith("嗜好の更新に失敗しました");
    });
  });
});
