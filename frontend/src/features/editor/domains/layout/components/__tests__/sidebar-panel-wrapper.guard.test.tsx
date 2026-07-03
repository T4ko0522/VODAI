// @vitest-environment jsdom
import type * as React from "react";
import { act, cleanup, render, screen } from "@testing-library/react";
import { forwardRef, StrictMode, useImperativeHandle, useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SidebarProvider } from "@/components/ui/sidebar";
import { SidebarPanelWrapper } from "../sidebar-panel-wrapper";

/**
 * sidebar-panel-wrapper.test.tsx は実際の react-resizable-panels を使って
 * レンダリング結果 (DOM 属性) を検証する統合寄りのテスト。
 * こちらのファイルは、jsdom にはレイアウト計算が無いため実ライブラリでは
 * 再現しづらい「onCollapse/onExpand のガード」「マウント時 reconcile」だけを
 * 対象に、react-resizable-panels を最小限のフェイクに差し替えて検証する。
 * フェイクは Panel の imperative API (isCollapsed/collapse/expand) と
 * onCollapse/onExpand props をテストコードから直接操作できるようにするだけの
 * ものであり、実際のレイアウト計算・DOM 属性の再現は目的にしない
 * （その検証は sidebar-panel-wrapper.test.tsx が担う）。
 */

type FakePanelState = {
  collapsed: boolean
  /** imperative API の expand() が呼ばれた回数（状態が変わらない no-op 呼び出しも数える） */
  expandCalls: number
  /** imperative API の collapse() が呼ばれた回数（状態が変わらない no-op 呼び出しも数える） */
  collapseCalls: number
  onCollapse?: () => void
  onExpand?: () => void
};

function createFakePanelState(collapsed: boolean): FakePanelState {
  return { collapsed, expandCalls: 0, collapseCalls: 0 };
}

const panelMockState: Record<string, FakePanelState> = {};

/** panelMockState[id] を non-null 前提で取り出す（noUncheckedIndexedAccess 対策）。 */
function getPanelState(id: string): FakePanelState {
  const state = panelMockState[id];
  if (!state) {
    throw new Error(`panelMockState に "${id}" が見つかりません`);
  }
  return state;
}

vi.mock("react-resizable-panels", () => {
  const Panel = forwardRef<
    { isCollapsed: () => boolean, collapse: () => void, expand: () => void },
    {
      id: string
      defaultSize?: number
      onCollapse?: () => void
      onExpand?: () => void
      children?: React.ReactNode
    }
  >((props, ref) => {
    const { id, defaultSize, onCollapse, onExpand, children } = props;
    const state: FakePanelState = panelMockState[id] ?? createFakePanelState(defaultSize === 0);
    panelMockState[id] = state;
    // props（クロージャ）は render の度に最新化しておく
    state.onCollapse = onCollapse;
    state.onExpand = onExpand;

    useImperativeHandle(ref, () => ({
      isCollapsed: () => state.collapsed,
      collapse: () => {
        state.collapseCalls += 1;
        if (!state.collapsed) {
          state.collapsed = true;
          state.onCollapse?.();
        }
      },
      expand: () => {
        state.expandCalls += 1;
        if (state.collapsed) {
          state.collapsed = false;
          state.onExpand?.();
        }
      },
      // state は panelMockState[id] に一度だけ生成・格納されるオブジェクトを再利用しており
      // （再生成されない）、id が変わらない限り参照は安定するため id のみを依存に置く。
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }), [id]);

    return <div data-panel data-panel-id={id}>{children}</div>;
  });
  Panel.displayName = "MockPanel";

  function PanelGroup({ children }: { children?: React.ReactNode }) {
    return <div data-panel-group>{children}</div>;
  }

  function PanelResizeHandle({ children, ...rest }: { children?: React.ReactNode } & Record<string, unknown>) {
    return <div data-panel-resize-handle {...rest}>{children}</div>;
  }

  return { Panel, PanelGroup, PanelResizeHandle };
});

beforeEach(() => {
  vi.stubGlobal("matchMedia", vi.fn().mockImplementation((query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: vi.fn(),
    removeListener: vi.fn(),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    dispatchEvent: vi.fn(),
  })));
  for (const key of Object.keys(panelMockState)) {
    delete panelMockState[key];
  }
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const SIDEBAR_PANEL_ID = "editor-sidebar-panel";

/**
 * setIsPanelOpen 呼び出しを spy しつつ、実際の React state も更新して
 * SidebarPanelWrapper の再レンダーを起こす Harness。
 */
function Harness({
  isCinemaMode = false,
  initialIsPanelOpen = true,
  onSetIsPanelOpen,
}: {
  isCinemaMode?: boolean
  initialIsPanelOpen?: boolean
  onSetIsPanelOpen?: (value: boolean) => void
}) {
  const [isPanelOpenState, setIsPanelOpenState] = useState(initialIsPanelOpen);
  const setIsPanelOpen: React.Dispatch<React.SetStateAction<boolean>> = (updater) => {
    setIsPanelOpenState((prev) => {
      const next = typeof updater === "function"
        ? (updater as (p: boolean) => boolean)(prev)
        : updater;
      onSetIsPanelOpen?.(next);
      return next;
    });
  };

  return (
    <SidebarProvider defaultOpen>
      <SidebarPanelWrapper
        isPanelOpen={isPanelOpenState}
        isCinemaMode={isCinemaMode}
        setIsPanelOpen={setIsPanelOpen}
      >
        <div>パネル本文</div>
      </SidebarPanelWrapper>
    </SidebarProvider>
  );
}

describe("sidebarPanelWrapper — onCollapse/onExpand ガードとマウント時 reconcile", () => {
  it("shouldBeOpen が true の間に onCollapse が発火すると isPanelOpen(false) に矯正される（ユーザードラッグ由来の collapse）", () => {
    const onSetIsPanelOpen = vi.fn();
    render(<Harness onSetIsPanelOpen={onSetIsPanelOpen} />);

    // マウント直後の reconcile は isCollapsed()(false) と isPanelOpen(true) が
    // 一致しているため発火しない。ここまでの呼び出しをクリアしてから検証する。
    onSetIsPanelOpen.mockClear();
    expect(screen.getByText("パネル本文")).toBeTruthy();

    const panelState = getPanelState(SIDEBAR_PANEL_ID);
    expect(panelState.collapsed).toBe(false);

    // ユーザーがハンドルをドラッグして collapse したことをライブラリが検知した状況を再現
    act(() => {
      panelState.collapsed = true;
      panelState.onCollapse?.();
    });

    expect(onSetIsPanelOpen).toHaveBeenCalledWith(false);
    expect(screen.queryByText("パネル本文")).toBeNull();
  });

  it("shouldBeOpen が false の間に onCollapse が発火しても isPanelOpen は変化しない（プログラム由来の collapse）", () => {
    const onSetIsPanelOpen = vi.fn();
    // isCinemaMode により shouldBeOpen は false だが、isPanelOpen 自体は true のまま
    render(<Harness isCinemaMode initialIsPanelOpen onSetIsPanelOpen={onSetIsPanelOpen} />);

    // シネマモードにより mount 時点で既に collapsed=0 相当のため reconcile も
    // isCinemaMode ガードでスキップされる。ここまでの呼び出しをクリアする。
    onSetIsPanelOpen.mockClear();

    const panelState = getPanelState(SIDEBAR_PANEL_ID);
    // シネマモードによりプログラム的に collapse された状態を再現
    panelState.onCollapse?.();

    expect(onSetIsPanelOpen).not.toHaveBeenCalled();
  });

  it("マウント時、Panel が collapsed で復元されているのに isPanelOpen=true なら isPanelOpen(false) に矯正される", () => {
    // PanelGroup の autoSaveId によって Panel 自体は collapsed で復元されたが、
    // isPanelOpen（useEditorUiState 側の初期値）は true のままというケースを再現する。
    panelMockState[SIDEBAR_PANEL_ID] = createFakePanelState(true);

    const onSetIsPanelOpen = vi.fn();
    render(<Harness initialIsPanelOpen onSetIsPanelOpen={onSetIsPanelOpen} />);

    expect(onSetIsPanelOpen).toHaveBeenCalledWith(false);
    expect(screen.queryByText("パネル本文")).toBeNull();
  });

  it("マウント時、Panel が展開で復元されているのに isPanelOpen=false なら isPanelOpen(true) に矯正される", () => {
    panelMockState[SIDEBAR_PANEL_ID] = createFakePanelState(false);

    const onSetIsPanelOpen = vi.fn();
    render(<Harness initialIsPanelOpen={false} onSetIsPanelOpen={onSetIsPanelOpen} />);

    expect(onSetIsPanelOpen).toHaveBeenCalledWith(true);
    expect(screen.getByText("パネル本文")).toBeTruthy();
  });

  it("collapsed で復元されたパネルはマウント時に expand() されない（StrictMode の effect 再実行込み）", () => {
    // 実ブラウザ (Next.js dev = StrictMode) で観測された回帰の再現テスト。
    // StrictMode は mount 時に effect を「実行 → クリーンアップ → 再実行」するため、
    // 「初回実行だけ ref でスキップする」方式のガードは2回目の実行ですり抜ける。
    // その2回目で isPanelOpen(=true 初期化) と autoSave 復元済み collapsed の不一致から
    // expand() が呼ばれると、保存された collapse レイアウトが破棄されてしまう。
    // reconcile 完了 (didReconcileRef) までは命令的同期を完全に無効化していれば、
    // expand() は一度も呼ばれず collapsed のまま維持されるはずである。
    panelMockState[SIDEBAR_PANEL_ID] = createFakePanelState(true);

    const onSetIsPanelOpen = vi.fn();
    render(
      <StrictMode>
        <Harness initialIsPanelOpen onSetIsPanelOpen={onSetIsPanelOpen} />
      </StrictMode>,
    );

    const panelState = getPanelState(SIDEBAR_PANEL_ID);
    expect(panelState.expandCalls).toBe(0);
    expect(panelState.collapsed).toBe(true);
    // reconcile は expand ではなく isPanelOpen 側を false に矯正する
    expect(onSetIsPanelOpen).toHaveBeenCalledWith(false);
    expect(screen.queryByText("パネル本文")).toBeNull();
  });
});
