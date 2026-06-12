// PreferencesContainer — 嗜好の手動新規作成テスト (CR-01〜CR-05)
// @vitest-environment jsdom
import type { Preference } from "@v1/preferences/schema";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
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

// Slider mock (jsdom では Radix Slider が動かないため range input に置換)
vi.mock("@/components/ui/slider", () => ({
  Slider: ({
    value,
    onValueChange,
    min,
    max,
    disabled,
    "aria-label": ariaLabel,
  }: {
    "value": number[]
    "onValueChange"?: (val: number[]) => void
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
        onValueChange?.([Number(e.target.value)]);
      }}
      data-testid="weight-slider"
    />
  ),
}));

const CREATED_PREF: Preference = {
  id: "11111111-1111-4111-aaaa-111111111111",
  user_id: "aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa",
  scope: "user",
  project_id: null,
  title: "字幕は明朝体",
  content: "字幕テキストには明朝体を使う",
  tags: ["font", "subtitle"],
  key: null,
  value: null,
  weight: 2.5,
  source: "manual",
  evidence: {},
  is_deleted: false,
  created_at: "2026-06-13T00:00:00.000Z",
  updated_at: "2026-06-13T00:00:00.000Z",
  deleted_at: null,
  effective_weight: 2.5,
};

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

async function openCreateDialog(user: ReturnType<typeof userEvent.setup>) {
  const openBtn = screen.getByRole("button", { name: /嗜好を追加/ });
  await user.click(openBtn);
  return screen.getByRole("dialog");
}

describe("PreferencesContainer — 嗜好の手動新規作成", () => {
  // CR-01: 追加ボタンでダイアログが開く (空状態でもボタンは表示される)
  it("CR-01: 空状態でも「嗜好を追加」ボタンが表示され、クリックでダイアログが開く", async () => {
    const user = userEvent.setup();
    render(<PreferencesContainer initialItems={[]} />);

    expect(screen.getByText("まだ嗜好が学習されていません")).not.toBeNull();

    const dialog = await openCreateDialog(user);
    expect(within(dialog).getByText("嗜好を追加")).not.toBeNull();
  });

  // CR-02: title が空のあいだは「追加する」が disabled
  it("CR-02: title 未入力では追加するボタンが disabled、入力すると有効になる", async () => {
    const user = userEvent.setup();
    render(<PreferencesContainer initialItems={[]} />);

    const dialog = await openCreateDialog(user);
    const submitBtn = within(dialog).getByRole("button", { name: /追加する/ }) as HTMLButtonElement;
    expect(submitBtn.disabled).toBe(true);

    await user.type(within(dialog).getByLabelText("タイトル"), "字幕は明朝体");
    expect(submitBtn.disabled).toBe(false);
  });

  // CR-03: 送信 → POST 呼び出し + 一覧反映 + toast.success + ダイアログ close
  it("CR-03: フォーム送信で POST が呼ばれ、成功時に一覧へ反映され toast.success が出る", async () => {
    const { toast } = await import("sonner");
    const user = userEvent.setup();
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 201,
      json: () => Promise.resolve({ item: CREATED_PREF }),
    });
    vi.stubGlobal("fetch", fetchMock);

    render(<PreferencesContainer initialItems={[]} />);

    const dialog = await openCreateDialog(user);
    await user.type(within(dialog).getByLabelText("タイトル"), "字幕は明朝体");
    await user.type(within(dialog).getByLabelText(/詳細/), "字幕テキストには明朝体を使う");
    await user.type(within(dialog).getByLabelText(/タグ/), "font, subtitle, font");
    fireEvent.change(within(dialog).getByTestId("weight-slider"), { target: { value: "2.5" } });

    await user.click(within(dialog).getByRole("button", { name: /追加する/ }));

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/v1/preferences",
        expect.objectContaining({
          method: "POST",
          body: JSON.stringify({
            title: "字幕は明朝体",
            content: "字幕テキストには明朝体を使う",
            tags: ["font", "subtitle"],
            weight: 2.5,
          }),
        }),
      );
    });

    // ダイアログが閉じ、一覧に追加された行が表示される
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).toBeNull();
      expect(screen.getByText("字幕は明朝体")).not.toBeNull();
    });
    expect(toast.success).toHaveBeenCalledWith("嗜好を追加しました");
  });

  // CR-04: POST 失敗 → toast.error + ダイアログは開いたまま (入力値を失わない)
  it("CR-04: POST 失敗時は toast.error が出てダイアログが開いたままになる", async () => {
    const { toast } = await import("sonner");
    const user = userEvent.setup();
    const fetchMock = vi.fn().mockResolvedValue({ ok: false, status: 500 });
    vi.stubGlobal("fetch", fetchMock);

    render(<PreferencesContainer initialItems={[]} />);

    const dialog = await openCreateDialog(user);
    await user.type(within(dialog).getByLabelText("タイトル"), "字幕は明朝体");
    await user.click(within(dialog).getByRole("button", { name: /追加する/ }));

    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith("嗜好の追加に失敗しました");
    });
    expect(screen.getByRole("dialog")).not.toBeNull();
  });

  // CR-05: キャンセルで閉じ、API は呼ばれない
  it("CR-05: キャンセルでダイアログが閉じ POST は呼ばれない", async () => {
    const user = userEvent.setup();
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    render(<PreferencesContainer initialItems={[]} />);

    const dialog = await openCreateDialog(user);
    await user.click(within(dialog).getByRole("button", { name: /キャンセル/ }));

    await waitFor(() => {
      expect(screen.queryByRole("dialog")).toBeNull();
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
