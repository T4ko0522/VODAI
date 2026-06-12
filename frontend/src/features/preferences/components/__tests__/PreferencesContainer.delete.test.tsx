// PreferencesContainer — 削除フロー系テスト (2_plan.md §3: DL-01〜DL-10)
// @vitest-environment jsdom
import type { Preference } from "@v1/preferences/schema";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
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

// shadcn/ui Accordion mock
vi.mock("@/components/ui/accordion", () => ({
  Accordion: ({ children }: { children: React.ReactNode }) => <div data-testid="accordion">{children}</div>,
  AccordionItem: ({ children }: { children: React.ReactNode }) => <div data-testid="accordion-item">{children}</div>,
  AccordionTrigger: ({ children }: { children: React.ReactNode }) => <button data-testid="accordion-trigger">{children}</button>,
  AccordionContent: ({ children }: { children: React.ReactNode }) => <div data-testid="accordion-content">{children}</div>,
}));

// Slider mock (削除テストでは値変更不要、読み取り専用)
vi.mock("@/components/ui/slider", () => ({
  Slider: ({
    value,
    "aria-label": ariaLabel,
  }: {
    "value": number[]
    "onValueChange"?: (val: number[]) => void
    "onValueCommit"?: (val: number[]) => void
    "min": number
    "max": number
    "step": number
    "aria-label"?: string
  }) => (
    <input
      type="range"
      aria-label={ariaLabel}
      value={value[0]}
      readOnly
      data-testid="weight-slider"
    />
  ),
}));

// Dialog mock (shadcn の Dialog は jsdom で振る舞いが複雑)
vi.mock("@/components/ui/dialog", () => ({
  Dialog: ({ children, open }: { children: React.ReactNode, open: boolean }) => (
    open ? <div role="dialog" data-testid="delete-dialog">{children}</div> : null
  ),
  DialogContent: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  DialogHeader: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  DialogTitle: ({ children }: { children: React.ReactNode }) => <h2>{children}</h2>,
  DialogDescription: ({ children }: { children: React.ReactNode }) => <p>{children}</p>,
  DialogFooter: ({ children }: { children: React.ReactNode }) => <div data-testid="dialog-footer">{children}</div>,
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

const PREF_1 = makePref({ id: "pref-001", title: "フォントスタイル" });
const PREF_2 = makePref({ id: "pref-002", title: "BGM テンポ", key: "tempo.bgm" });

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

describe("PreferencesContainer — 削除フロー", () => {
  // DL-01: 単体「忘れる」ボタンクリック → Dialog 開く
  it("DL-01: 「忘れる」ボタンクリックで削除確認 Dialog が開く (targetCount === 1)", async () => {
    const user = userEvent.setup();
    render(<PreferencesContainer initialItems={[PREF_1]} />);

    const deleteBtn = screen.getByRole("button", { name: /フォントスタイル を忘れる/ });
    await user.click(deleteBtn);

    // screen.getByRole は要素が存在しない場合 throw する (jest-dom 不要)
    expect(screen.getByRole("dialog")).not.toBeNull();
    expect(screen.getByText("嗜好を忘れる")).not.toBeNull();
  });

  // DL-02: Dialog 確定 → DELETE 成功 → 一覧から消える + toast.success (M11 対応: URL/method/ID 検証)
  it("DL-02: Dialog 確定 → DELETE API 成功 → 一覧から消える + toast.success (URL/method 検証)", async () => {
    const { toast } = await import("sonner");
    const user = userEvent.setup();
    const fetchMock = vi.fn().mockResolvedValue({ ok: true });
    vi.stubGlobal("fetch", fetchMock);

    render(<PreferencesContainer initialItems={[PREF_1]} />);

    // 削除ボタンクリック
    const deleteBtn = screen.getByRole("button", { name: /フォントスタイル を忘れる/ });
    await user.click(deleteBtn);

    // dialog 内の「忘れる」確定ボタンをクリック
    const dialog = screen.getByRole("dialog");
    const confirmBtn = within(dialog).getByRole("button", { name: /忘れる/ });
    await user.click(confirmBtn);

    // 一覧から消えていること
    await waitFor(() => {
      expect(screen.queryByText("フォントスタイル")).toBeNull();
    });
    expect(toast.success).toHaveBeenCalledWith("1 件の嗜好を忘れました");

    // M11: DELETE が /api/v1/preferences/pref-001 に method=DELETE で呼ばれること
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/v1/preferences/pref-001",
      expect.objectContaining({ method: "DELETE" }),
    );
  });

  // DL-03: Dialog 確定 → DELETE 失敗 → toast.error + refetch
  it("DL-03: DELETE API 失敗 → toast.error が呼ばれ、refetch (GET) が実行される", async () => {
    const { toast } = await import("sonner");
    const user = userEvent.setup();

    const fetchMock = vi.fn()
      // DELETE は失敗
      .mockResolvedValueOnce({ ok: false })
      // refetch (GET) は成功
      .mockResolvedValue({
        ok: true,
        json: () => Promise.resolve({ items: [PREF_1] }),
      });
    vi.stubGlobal("fetch", fetchMock);

    render(<PreferencesContainer initialItems={[PREF_1]} />);

    const deleteBtn = screen.getByRole("button", { name: /フォントスタイル を忘れる/ });
    await user.click(deleteBtn);

    const dialog = screen.getByRole("dialog");
    const confirmBtn = within(dialog).getByRole("button", { name: /忘れる/ });
    await user.click(confirmBtn);

    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith("削除に失敗しました");
    });

    // refetch (GET /api/v1/preferences) が呼ばれていること
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/v1/preferences",
        expect.anything(),
      );
    });
  });

  // DL-04: Checkbox 複数選択 → BulkActionBar 表示
  it("DL-04: Checkbox を選択すると BulkActionBar の '選択中' テキストが表示される", async () => {
    const user = userEvent.setup();
    render(<PreferencesContainer initialItems={[PREF_1, PREF_2]} />);

    const checkboxes = screen.getAllByRole("checkbox");
    await user.click(checkboxes[0]!);

    await waitFor(() => {
      expect(screen.getByText(/件選択中/)).not.toBeNull();
    });
  });

  // DL-05: 全選択ボタン → 全 items が selectedIds に入る
  it("DL-05: 全選択ボタンクリックで全件が selectedIds に選択される", async () => {
    const user = userEvent.setup();
    render(<PreferencesContainer initialItems={[PREF_1, PREF_2]} />);

    // まず 1 件選択して BulkActionBar を表示
    const checkboxes = screen.getAllByRole("checkbox");
    await user.click(checkboxes[0]!);

    await waitFor(() => {
      expect(screen.getByText(/件選択中/)).not.toBeNull();
    });

    // 全選択ボタンをクリック
    const selectAllBtn = screen.getByRole("button", { name: /すべて選択/ });
    await user.click(selectAllBtn);

    await waitFor(() => {
      expect(screen.getByText("2 件選択中")).not.toBeNull();
    });
  });

  // DL-06: BulkActionBar 削除ボタン → Dialog 開く (targetCount === N)
  it("DL-06: BulkActionBar の削除ボタンクリックで一括削除 Dialog が開く", async () => {
    const user = userEvent.setup();
    render(<PreferencesContainer initialItems={[PREF_1, PREF_2]} />);

    // 2 件選択
    const checkboxes = screen.getAllByRole("checkbox");
    await user.click(checkboxes[0]!);
    await user.click(checkboxes[1]!);

    await waitFor(() => {
      expect(screen.getByText("2 件選択中")).not.toBeNull();
    });

    // 一括削除ボタンクリック
    const bulkDeleteBtn = screen.getByRole("button", { name: /選択を削除/ });
    await user.click(bulkDeleteBtn);

    expect(screen.getByRole("dialog")).not.toBeNull();
    // N 件の表示
    expect(screen.getByText(/2 件の嗜好を削除します/)).not.toBeNull();
  });

  // DL-07: 一括 Dialog 確定 → Promise.allSettled 全成功 → 全件 UI から消える + toast (M11 対応: URL/ID 検証)
  it("DL-07: 一括削除 API 全成功 → 全件が一覧から消え toast.success + 各 ID に DELETE が呼ばれる", async () => {
    const { toast } = await import("sonner");
    const user = userEvent.setup();
    const fetchMock = vi.fn().mockResolvedValue({ ok: true });
    vi.stubGlobal("fetch", fetchMock);

    render(<PreferencesContainer initialItems={[PREF_1, PREF_2]} />);

    // 2 件選択
    const checkboxes = screen.getAllByRole("checkbox");
    await user.click(checkboxes[0]!);
    await user.click(checkboxes[1]!);

    await waitFor(() => {
      expect(screen.getByText("2 件選択中")).not.toBeNull();
    });

    const bulkDeleteBtn = screen.getByRole("button", { name: /選択を削除/ });
    await user.click(bulkDeleteBtn);

    const dialog = screen.getByRole("dialog");
    const confirmBtn = within(dialog).getByRole("button", { name: /忘れる/ });
    await user.click(confirmBtn);

    await waitFor(() => {
      expect(toast.success).toHaveBeenCalledWith("2 件の嗜好を忘れました");
    });

    // 一覧が空になる
    await waitFor(() => {
      expect(screen.queryByText("フォントスタイル")).toBeNull();
      expect(screen.queryByText("BGM テンポ")).toBeNull();
    });

    // M11: 各 ID に DELETE が呼ばれること
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/v1/preferences/pref-001",
      expect.objectContaining({ method: "DELETE" }),
    );
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/v1/preferences/pref-002",
      expect.objectContaining({ method: "DELETE" }),
    );
  });

  // DL-08: 一括削除 部分失敗 → toast.warning (件数込み) + refetch
  it("DL-08: 一括削除で部分失敗時に toast.warning と refetch が呼ばれる", async () => {
    const { toast } = await import("sonner");
    const user = userEvent.setup();

    let deleteCallCount = 0;
    const fetchMock = vi.fn().mockImplementation((url: string, options?: RequestInit) => {
      if (options?.method === "DELETE") {
        deleteCallCount++;
        // 1 件目は成功、2 件目は失敗
        return Promise.resolve({ ok: deleteCallCount === 1 });
      }
      // GET (refetch) は成功
      return Promise.resolve({
        ok: true,
        json: () => Promise.resolve({ items: [PREF_2] }),
      });
    });
    vi.stubGlobal("fetch", fetchMock);

    render(<PreferencesContainer initialItems={[PREF_1, PREF_2]} />);

    const checkboxes = screen.getAllByRole("checkbox");
    await user.click(checkboxes[0]!);
    await user.click(checkboxes[1]!);

    await waitFor(() => {
      expect(screen.getByText("2 件選択中")).not.toBeNull();
    });

    const bulkDeleteBtn = screen.getByRole("button", { name: /選択を削除/ });
    await user.click(bulkDeleteBtn);

    const dialog = screen.getByRole("dialog");
    const confirmBtn = within(dialog).getByRole("button", { name: /忘れる/ });
    await user.click(confirmBtn);

    // M2 (Opus TOR3T-11 相当): 件数入り文言の検証
    await waitFor(() => {
      expect(toast.warning).toHaveBeenCalledWith("1 件削除しました。1 件失敗しました");
    });
  });

  // DL-09: 削除中は確定ボタン disabled + spinner 表示 (M1: タトロジー解消)
  // 実装: setIsDeleting(true) → await fetch → finally { setIsDeleteDialogOpen(false) }
  // よって fetch pending 中は必ず Dialog が残存する → if guard 不要、getByRole で必須 assert
  it("DL-09: 削除中 (isDeleting=true) はダイアログ内の確定ボタンが disabled になり spinner が表示される", async () => {
    const user = userEvent.setup();

    // DELETE が遅延 Promise (pending 中) を返す — 削除中の状態を保持するため
    let resolveDelete!: () => void;
    const fetchMock = vi.fn().mockImplementation((_url: string, options?: RequestInit) => {
      if (options?.method === "DELETE") {
        return new Promise<{ ok: boolean }>((resolve) => {
          resolveDelete = () => {
            resolve({ ok: true });
          };
        });
      }
      return Promise.resolve({ ok: true, json: () => Promise.resolve({ items: [] }) });
    });
    vi.stubGlobal("fetch", fetchMock);

    render(<PreferencesContainer initialItems={[PREF_1]} />);

    const deleteBtn = screen.getByRole("button", { name: /フォントスタイル を忘れる/ });
    await user.click(deleteBtn);

    const dialog = screen.getByRole("dialog");
    const confirmBtn = within(dialog).getByRole("button", { name: /忘れる/ }) as HTMLButtonElement;

    // クリック前は disabled でないこと
    expect(confirmBtn.disabled).toBe(false);

    // 確定ボタンクリック → 削除中に入る
    await user.click(confirmBtn);

    // DELETE fetch が呼ばれ、pending 中であること
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        expect.stringContaining("/api/v1/preferences/"),
        expect.objectContaining({ method: "DELETE" }),
      );
    });

    // 削除中は Dialog が必ず残存する (finally で閉じるため pending 中は開いている)
    // M1 (TOR3T-01): if guard を取り除き、必須 assert にする
    const dialogStillOpen = screen.getByRole("dialog"); // throw しなければ存在する
    expect(dialogStillOpen).not.toBeNull();

    const confirmBtnDuringDelete = within(dialogStillOpen).getByRole(
      "button",
      { name: /忘れる/ },
    ) as HTMLButtonElement;
    expect(confirmBtnDuringDelete.disabled).toBe(true);

    // AC-3 「+ spinner」: animate-spin クラスを持つ要素が Dialog 内に存在すること
    const spinner = dialogStillOpen.querySelector(".animate-spin");
    expect(spinner).not.toBeNull();

    // cleanup のため resolve
    resolveDelete();
    // Dialog が閉じるまで待機してクリーンアップ
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).toBeNull();
    });
  });

  // DL-10: Dialog キャンセル → state 復帰、何も削除されない
  it("DL-10: Dialog キャンセルクリックで Dialog が閉じ、削除 API は呼ばれない", async () => {
    const user = userEvent.setup();
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    render(<PreferencesContainer initialItems={[PREF_1]} />);

    const deleteBtn = screen.getByRole("button", { name: /フォントスタイル を忘れる/ });
    await user.click(deleteBtn);

    expect(screen.getByRole("dialog")).not.toBeNull();

    const cancelBtn = screen.getByRole("button", { name: /キャンセル/ });
    await user.click(cancelBtn);

    await waitFor(() => {
      expect(screen.queryByRole("dialog")).toBeNull();
    });

    // DELETE API は呼ばれていない
    expect(fetchMock).not.toHaveBeenCalled();
    // 一覧はそのまま
    expect(screen.getByText("フォントスタイル")).not.toBeNull();
  });

  // DL-11: refetch 後に消えた行の選択が selectedIds から刈り込まれる
  // (stale な選択が残ると存在しない id へ一括 DELETE が飛ぶ)
  it("DL-11: DELETE 失敗 → refetch で行が消えていたら選択件数が刈り込まれる", async () => {
    const user = userEvent.setup();

    const fetchMock = vi.fn().mockImplementation((_url: string, options?: RequestInit) => {
      if (options?.method === "DELETE") {
        return Promise.resolve({ ok: false });
      }
      // refetch: PREF_1 はサーバー側で既に消えていて PREF_2 だけ返る
      return Promise.resolve({
        ok: true,
        json: () => Promise.resolve({ items: [PREF_2] }),
      });
    });
    vi.stubGlobal("fetch", fetchMock);

    render(<PreferencesContainer initialItems={[PREF_1, PREF_2]} />);

    // 2 件とも選択
    const checkboxes = screen.getAllByRole("checkbox");
    await user.click(checkboxes[0]!);
    await user.click(checkboxes[1]!);

    await waitFor(() => {
      expect(screen.getByText("2 件選択中")).not.toBeNull();
    });

    // PREF_1 を単体削除 → DELETE 失敗 → refetch (PREF_2 のみ返る)
    const deleteBtn = screen.getByRole("button", { name: /フォントスタイル を忘れる/ });
    await user.click(deleteBtn);

    const dialog = screen.getByRole("dialog");
    const confirmBtn = within(dialog).getByRole("button", { name: /忘れる/ });
    await user.click(confirmBtn);

    // refetch で PREF_1 が消え、選択も pref-001 が刈り込まれて 1 件になる
    await waitFor(() => {
      expect(screen.queryByText("フォントスタイル")).toBeNull();
      expect(screen.getByText("1 件選択中")).not.toBeNull();
    });
  });
});

// B2 (CXR3T-02 + TOR3T-05): エラー UI テスト
// PreferencesContainer の errorMessage state は refetchItems の失敗時に発火する
// (initial fetch はなく、initialItems props 渡しの設計のため)
// 経路: DELETE 失敗 → refetch 失敗 → 「読み込みに失敗しました」+ 「再試行」ボタン表示
describe("PreferencesContainer — エラー UI", () => {
  const makePref2 = (overrides: Partial<Preference> = {}): Preference => ({
    id: "pref-err-001",
    user_id: "user-aaa",
    scope: "global",
    project_id: null,
    title: "エラーテスト嗜好",
    content: "テスト内容",
    tags: [],
    key: null,
    value: null,
    weight: 1.0,
    source: "manual",
    evidence: null,
    is_deleted: false,
    created_at: "2026-04-01T00:00:00.000Z",
    updated_at: "2026-04-23T12:34:56.000Z",
    deleted_at: null,
    effective_weight: 0.9,
    ...overrides,
  });

  // B2-1: DELETE 失敗 + refetch 失敗 → エラー UI 表示
  it("B2-1: DELETE 失敗 + refetch 失敗 → エラーメッセージと再試行ボタンが表示される", async () => {
    const user = userEvent.setup();
    const pref = makePref2();

    const fetchMock = vi.fn().mockImplementation((_url: string, options?: RequestInit) => {
      if (options?.method === "DELETE") {
        return Promise.resolve({ ok: false }); // DELETE 失敗
      }
      // refetch も失敗
      return Promise.resolve({ ok: false });
    });
    vi.stubGlobal("fetch", fetchMock);

    render(<PreferencesContainer initialItems={[pref]} />);

    const deleteBtn = screen.getByRole("button", { name: /エラーテスト嗜好 を忘れる/ });
    await user.click(deleteBtn);

    const dialog = screen.getByRole("dialog");
    const confirmBtn = within(dialog).getByRole("button", { name: /忘れる/ });
    await user.click(confirmBtn);

    // refetch も失敗したのでエラー UI が表示される
    await waitFor(() => {
      expect(screen.getByText("読み込みに失敗しました")).not.toBeNull();
    });

    // 「再試行」ボタンが存在すること
    expect(screen.getByRole("button", { name: "再試行" })).not.toBeNull();
  });

  // B2-2: 再試行ボタンクリック → refetch が再度呼ばれる
  it("B2-2: 再試行ボタンクリックで refetch が呼ばれる", async () => {
    const user = userEvent.setup();
    const pref = makePref2();
    let refetchCount = 0;

    const fetchMock = vi.fn().mockImplementation((_url: string, options?: RequestInit) => {
      if (options?.method === "DELETE") {
        return Promise.resolve({ ok: false }); // DELETE 失敗
      }
      // 1 回目の refetch (DELETE 失敗後) も失敗
      if (refetchCount === 0) {
        refetchCount++;
        return Promise.resolve({ ok: false });
      }
      // 2 回目の refetch (再試行ボタン後) は成功
      return Promise.resolve({
        ok: true,
        json: () => Promise.resolve({ items: [pref] }),
      });
    });
    vi.stubGlobal("fetch", fetchMock);

    render(<PreferencesContainer initialItems={[pref]} />);

    const deleteBtn = screen.getByRole("button", { name: /エラーテスト嗜好 を忘れる/ });
    await user.click(deleteBtn);

    const dialog = screen.getByRole("dialog");
    const confirmBtn = within(dialog).getByRole("button", { name: /忘れる/ });
    await user.click(confirmBtn);

    // エラー UI が表示されるまで待機
    await waitFor(() => {
      expect(screen.getByText("読み込みに失敗しました")).not.toBeNull();
    });

    // 再試行ボタンをクリック
    const retryBtn = screen.getByRole("button", { name: "再試行" });
    await user.click(retryBtn);

    // fetch が再び呼ばれること (refetch が再実行される)
    await waitFor(() => {
      // DELETE (1回) + refetch 失敗 (1回) + retry refetch (1回) = 計 3 回
      expect(fetchMock).toHaveBeenCalledTimes(3);
    });
  });

  // B2-3: 再試行成功 → エラー UI が消え正常一覧が表示される
  it("B2-3: 再試行成功 → エラー UI が消え items が表示される", async () => {
    const user = userEvent.setup();
    const pref = makePref2();
    const restoredPref = makePref2({ title: "復元後の嗜好" });
    let refetchCount = 0;

    const fetchMock = vi.fn().mockImplementation((_url: string, options?: RequestInit) => {
      if (options?.method === "DELETE") {
        return Promise.resolve({ ok: false }); // DELETE 失敗
      }
      // 1 回目の refetch は失敗
      if (refetchCount === 0) {
        refetchCount++;
        return Promise.resolve({ ok: false });
      }
      // 2 回目 (再試行) は成功して復元データを返す
      return Promise.resolve({
        ok: true,
        json: () => Promise.resolve({ items: [restoredPref] }),
      });
    });
    vi.stubGlobal("fetch", fetchMock);

    render(<PreferencesContainer initialItems={[pref]} />);

    const deleteBtn = screen.getByRole("button", { name: /エラーテスト嗜好 を忘れる/ });
    await user.click(deleteBtn);

    const dialog = screen.getByRole("dialog");
    const confirmBtn = within(dialog).getByRole("button", { name: /忘れる/ });
    await user.click(confirmBtn);

    await waitFor(() => {
      expect(screen.getByText("読み込みに失敗しました")).not.toBeNull();
    });

    const retryBtn = screen.getByRole("button", { name: "再試行" });
    await user.click(retryBtn);

    // 再試行成功 → エラー UI が消え items が表示される
    await waitFor(() => {
      expect(screen.queryByText("読み込みに失敗しました")).toBeNull();
      expect(screen.getByText("復元後の嗜好")).not.toBeNull();
    });
  });
});
