// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { Panel, PanelGroup } from "react-resizable-panels";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SidebarProvider } from "@/components/ui/sidebar";
import { SidebarPanelWrapper } from "../sidebar-panel-wrapper";

// shadcn の Sidebar (useSidebar 内部の useIsMobile) が window.matchMedia に依存するため、
// jsdom 未実装の matchMedia を最小限ポリフィルする。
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
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

/**
 * SidebarPanelWrapper は PanelGroup の直接の子でなければならないため、
 * 最小限の PanelGroup + SidebarProvider（useSidebar 用）でラップして検証する。
 * isPanelOpen の開閉は親側の state として持たせ、実際のトグル操作を再現する。
 */
function Harness({ isCinemaMode = false }: { isCinemaMode?: boolean }) {
  const [isPanelOpen, setIsPanelOpen] = useState(true);
  return (
    <SidebarProvider defaultOpen>
      <button type="button" onClick={() => setIsPanelOpen(p => !p)}>
        トグル
      </button>
      <PanelGroup direction="horizontal">
        <SidebarPanelWrapper
          isPanelOpen={isPanelOpen}
          isCinemaMode={isCinemaMode}
          setIsPanelOpen={setIsPanelOpen}
        >
          <div>パネル本文</div>
        </SidebarPanelWrapper>
        <Panel id="center-panel" order={1}>
          <div>中央カラム</div>
        </Panel>
      </PanelGroup>
    </SidebarProvider>
  );
}

describe("sidebarPanelWrapper", () => {
  it("PanelGroup 内で Panel と PanelResizeHandle が描画される", () => {
    const { container } = render(<Harness />);

    expect(container.querySelector("[data-panel-group]")).not.toBeNull();
    expect(container.querySelector("[data-panel]")).not.toBeNull();
    const handle = screen.getByLabelText("サイドパネルの幅を調整");
    expect(handle).toBeTruthy();
    expect(handle.className).not.toMatch(/\bhidden\b/);
    expect(screen.getByText("パネル本文")).toBeTruthy();
  });

  it("isPanelOpen のトグルでパネル本文とリサイズハンドルの表示が切り替わる", async () => {
    const user = userEvent.setup();
    render(<Harness />);

    expect(screen.getByText("パネル本文")).toBeTruthy();
    expect(screen.getByLabelText("サイドパネルの幅を調整").className).not.toMatch(/\bhidden\b/);

    await user.click(screen.getByRole("button", { name: "トグル" }));

    // 閉じている間はパネル本文を描画しない。リサイズハンドル自体は
    // react-resizable-panels の内部整合性のためマウントし続けるが、
    // hidden クラスで視覚的に消し、disabled で操作不能にする。
    expect(screen.queryByText("パネル本文")).toBeNull();
    const collapsedHandle = screen.getByLabelText("サイドパネルの幅を調整");
    expect(collapsedHandle.className).toMatch(/\bhidden\b/);
    expect(collapsedHandle.getAttribute("data-panel-resize-handle-enabled")).toBe("false");

    await user.click(screen.getByRole("button", { name: "トグル" }));

    expect(screen.getByText("パネル本文")).toBeTruthy();
    expect(screen.getByLabelText("サイドパネルの幅を調整").className).not.toMatch(/\bhidden\b/);
  });

  it("シネマモード中はパネル本文が表示されずリサイズハンドルも無効化される", () => {
    render(<Harness isCinemaMode />);

    expect(screen.queryByText("パネル本文")).toBeNull();
    const handle = screen.getByLabelText("サイドパネルの幅を調整");
    expect(handle.className).toMatch(/\bhidden\b/);
    expect(handle.getAttribute("data-panel-resize-handle-enabled")).toBe("false");
  });
});
