"use client";

import type * as React from "react";
import type { ReactNode } from "react";
import type { ImperativePanelHandle } from "react-resizable-panels";
import { useEffect, useRef, useState } from "react";
import { Panel, PanelResizeHandle } from "react-resizable-panels";
import { useSidebar } from "@/components/ui/sidebar";
import { PANEL_LAYOUT_CONSTANTS } from "../../../constants";

/**
 * エディタ左サイドバー右隣の「パネル領域」。react-resizable-panels の Panel を
 * 自前で保持し、リサイズハンドルも自身で描画する（PanelGroup の直接の子である必要が
 * あるため、呼び出し側の editor.tsx からは Fragment として展開される）。
 * 開閉条件: サイドバー（アイコンレール）が開いている & パネルが開いている
 * & シネマモードでない。いずれかが false の間は Panel を collapse してスペースを
 * 譲る。PanelResizeHandle は常にマウントしたまま hidden/disabled で見た目上
 * 消す（react-resizable-panels は「パネル数 = ハンドル数 + 1」を前提にしており、
 * 隣接する Panel を保持したままハンドルだけ unmount すると内部状態が不整合になるため）。
 */
type SidebarPanelWrapperProps = {
  children: ReactNode
  isPanelOpen: boolean
  isCinemaMode: boolean
  setIsPanelOpen: React.Dispatch<React.SetStateAction<boolean>>
};

export function SidebarPanelWrapper({
  children,
  isPanelOpen,
  isCinemaMode,
  setIsPanelOpen,
}: SidebarPanelWrapperProps) {
  const { open: isSidebarOpen } = useSidebar();
  const panelRef = useRef<ImperativePanelHandle>(null);
  const shouldBeOpen = isPanelOpen && !isCinemaMode && isSidebarOpen;
  // 初回マウント時の開閉状態は Panel の defaultSize（下記、マウント時点の
  // shouldBeOpen を1度だけ捕捉）に委ねる。autoSaveId の保存レイアウトがあれば
  // ライブラリ側がそれを優先して復元する。
  const initialShouldBeOpenRef = useRef(shouldBeOpen);

  // ---- マウント直後のシーケンス制御 ----
  // 次の順序を厳密に保証する:
  //   (1) PanelGroup(autoSaveId) が保存レイアウトを復元する（マウントコミット）
  //   (2) reconcile effect が isCollapsed() を読んで isPanelOpen を矯正する
  //       （hasMounted 再レンダー後のコミット。下記コメント参照）
  //   (3) それ以降のみ、shouldBeOpen の変化を collapse()/expand() へ命令的に同期する
  //
  // didReconcileRef: (2) が完了するまで (3) の同期 effect を完全に無効化するゲート。
  //   isPanelOpen は毎マウント true で初期化されるため、ゲートなしだと同期 effect が
  //   「shouldBeOpen=true なのに collapsed」と判断し、autoSave が復元した collapse を
  //   expand() で破棄してしまう（特に StrictMode の effect 再実行では初回ガード用の
  //   ref がすり抜けて2回目の実行が本処理まで到達するため、実ブラウザ dev で再現した）。
  // prevShouldBeOpenRef: 同期 effect は「前回同期した値から実際に変化した」ときだけ
  //   命令的 API を呼ぶ。reconcile 完了時に矯正後の値で初期化することで、矯正による
  //   再レンダーや StrictMode の effect 再実行を「変化」と誤認しない。
  const didReconcileRef = useRef(false);
  const prevShouldBeOpenRef = useRef(shouldBeOpen);

  // (3) shouldBeOpen 変化の命令的同期。
  // シネマモードやアイコンレール折りたたみによる collapse/expand はプログラム的に
  // 発火するため、その時点の shouldBeOpen（この render のクロージャ値）が false なら
  // ユーザー操作由来ではないと判断し isPanelOpen へ書き戻さない（onCollapse/onExpand 側）。
  // ハンドルは shouldBeOpen が false の間 disabled になる（下記）ため、ドラッグ由来の
  // collapse/expand は必ず shouldBeOpen === true のタイミングでのみ発生する。
  useEffect(() => {
    // reconcile 完了前は何もしない（上記シーケンス制御コメント参照）。
    // didReconcileRef が true になった後は PanelGroup のレイアウト計算も完了しているため
    // isCollapsed()/collapse()/expand() を安全に呼べる。
    if (!didReconcileRef.current)
      return;
    if (prevShouldBeOpenRef.current === shouldBeOpen)
      return;
    prevShouldBeOpenRef.current = shouldBeOpen;
    const panel = panelRef.current;
    if (!panel)
      return;
    if (shouldBeOpen && panel.isCollapsed()) {
      panel.expand();
    }
    else if (!shouldBeOpen && !panel.isCollapsed()) {
      panel.collapse();
    }
  }, [shouldBeOpen]);

  // (2) マウント時の明示的 reconcile。PanelGroup の autoSaveId により Panel 自体の
  // 開閉状態は localStorage から復元されるが、isPanelOpen（useEditorUiState 側の
  // ローカル state）は常に自前のデフォルト値で初期化される。両者はこれまで
  // 「react-resizable-panels 3.0.6 がマウント時に実際の復元状態と defaultSize の
  // 期待値が食い違うと onCollapse を発火する」という非公開挙動に依存して間接的に
  // 揃っていたが、ライブラリのバージョン挙動に依存させないため、マウント後に
  // isCollapsed() を直接読んで isPanelOpen を明示的に矯正する。
  // シネマモード中 / アイコンレール折りたたみ中はそれらの要因で強制的に collapse
  // されているだけなので、その collapse 状態を isPanelOpen の判定材料にはしない
  // （ただしその場合も didReconcileRef は立てて (3) の同期を解放する）。
  //
  // hasMounted を介してもう1レンダー遅らせているのは、マウント直後の同一コミットの
  // effect フラッシュでは PanelGroup 側のレイアウト計算がまだ確定しておらず、
  // isCollapsed() が "Panel size not found" 例外になりうるため。
  // Panel は PanelGroup の子であり、React は子→親の順で effect を実行するため、
  // レイアウトを計算する PanelGroup 側の effect は本コンポーネントの初回 effect より
  // 後に実行される。setHasMounted による再レンダーを1回挟むことで、その PanelGroup 側
  // の effect が完了した後のコミットで isCollapsed() を読む。
  const [hasMounted, setHasMounted] = useState(false);
  useEffect(() => {
    // マウント後にもう1レンダーだけ意図的に発生させるためのフラグ更新
    // （このコンポーネント内で導出できる値ではなく、上記コメントの通り
    // PanelGroup 側のレイアウト計算完了を1コミット分だけ待つのが目的）。
    // eslint-disable-next-line react-hooks-extra/no-direct-set-state-in-use-effect
    setHasMounted(true);
  }, []);
  useEffect(() => {
    if (!hasMounted || didReconcileRef.current)
      return;
    const panel = panelRef.current;
    if (!panel)
      return;
    let reconciledIsPanelOpen = isPanelOpen;
    if (!isCinemaMode && isSidebarOpen) {
      const isActuallyCollapsed = panel.isCollapsed();
      if (isActuallyCollapsed === isPanelOpen) {
        reconciledIsPanelOpen = !isActuallyCollapsed;
        setIsPanelOpen(reconciledIsPanelOpen);
      }
    }
    // 矯正後の値で prev を初期化し、矯正による再レンダーで (3) の同期 effect が
    // 「変化した」と誤認して collapse()/expand() を呼ばないようにする。
    prevShouldBeOpenRef.current = reconciledIsPanelOpen && !isCinemaMode && isSidebarOpen;
    didReconcileRef.current = true;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- hasMounted が true になった直後の 1 回だけ実行する reconcile
  }, [hasMounted]);

  return (
    <>
      <Panel
        ref={panelRef}
        id="editor-sidebar-panel"
        order={0}
        collapsible
        collapsedSize={0}
        minSize={PANEL_LAYOUT_CONSTANTS.SIDEBAR_MIN_SIZE}
        maxSize={PANEL_LAYOUT_CONSTANTS.SIDEBAR_MAX_SIZE}
        defaultSize={initialShouldBeOpenRef.current ? PANEL_LAYOUT_CONSTANTS.SIDEBAR_DEFAULT_SIZE : 0}
        onCollapse={() => {
          if (shouldBeOpen)
            setIsPanelOpen(false);
        }}
        onExpand={() => {
          if (shouldBeOpen)
            setIsPanelOpen(true);
        }}
        className="flex min-w-0 flex-col overflow-hidden border-r border-(--border-default) bg-(--surface-0)"
      >
        {shouldBeOpen ? children : null}
      </Panel>
      <PanelResizeHandle
        id="sidebar-resize-handle"
        aria-label="サイドパネルの幅を調整"
        disabled={!shouldBeOpen}
        className={`group relative w-1.5 shrink-0 cursor-ew-resize bg-transparent transition-colors hover:bg-(--accent-primary)/40 focus-visible:bg-(--accent-primary)/40 data-resize-handle-active:bg-(--accent-primary)/40 ${shouldBeOpen ? "" : "hidden"}`}
      >
        <div className="pointer-events-none absolute inset-y-0 left-1/2 w-px -translate-x-1/2 bg-(--border-default) group-hover:bg-(--accent-primary)/60" />
      </PanelResizeHandle>
    </>
  );
}
