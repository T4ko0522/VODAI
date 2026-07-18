# エディタ UI/UX 改善方針 (2026-07-04)

`frontend/src/features/editor/` の調査結果に基づく改善方針。調査の根拠は各項目に記載。

## 方針の柱

1. **「機能はあるが繋がっていない」ものを配線または撤去する** — 実装済みロジックが UI に露出していない箇所を最優先で解消する。コスト最小で体験が向上する。
2. **編集の基本導線を欠落なく成立させる** — シネマモード中の再生操作、プレビュー内トランスポートなど「操作できなくなる瞬間」を無くす。
3. **AI 提案フローを「勝手に適用」から「確認して適用」へ** — diff プレビュー + accept/reject を導入し、プロダクトのコア価値 (提案の採用/却下 = 嗜好学習の入力) を UI として成立させる。
4. **デザイントークンとタイポスケールの統一** — 生 `neutral-*`/`blue-*` 直値とad-hocな `text-[10px]` 等を CSS 変数トークン・定義済みスケールへ寄せる。
5. **永続化戦略の一貫化** — markers / チャット履歴の揮発を解消する。

## 優先度付きバックログ

### P1: 導線バグ・即効性の高い配線 (小〜中)

| # | 項目 | 内容 / 受入条件 | 根拠 |
|---|------|----------------|------|
| 1 | プレビュー内トランスポート | preview-player にトランスポートバー (再生/一時停止・1フレーム移動・先頭/末尾ジャンプ・時間表示) を追加。シネマモード中も再生/シーク操作が可能になること | editor.tsx:714 でシネマモード時にタイムラインごとアンマウントされ操作不能 |
| 2 | スナップ設定 UI | use-timeline-snap.ts の `toggleSnapEnabled` / `toggleSnapOption` / `setGridInterval` をタイムラインツールバーのメニューとして配線。スナップ ON/OFF がユーザーから制御できること | timeline.tsx:233-241 で全て未使用 (`_` プレフィックス) |
| 3 | Zoom to Fit の本実装 | コンテンツ全長と表示幅から zoomLevel を計算して真の fit にする | editor.tsx:439-441 は 40px 固定 |
| 4 | 問題バッジの実数化 | timeline-toolbar.tsx:129 のハードコード `1` を実際のエラー件数に置換 | panel-errors のデータと不整合 |
| 5 | デッドコード撤去 | timeline-toolbar.tsx:191-264 のレンダープレビュー UI (未配線) を削除。マーカー dblclick (timeline-markers.tsx:34) は配線 or 削除を判断 | 永久に非表示のコード |

### P2: AI 提案フロー (中〜大)

| # | 項目 | 内容 / 受入条件 |
|---|------|----------------|
| 6 | 提案 diff プレビュー | codegen 完了時に既存 workspace-diff.ts / line-diff.ts を用いた差分表示をチャット内 (または右パネル) に出す |
| 7 | accept / reject UI | diff を確認して「適用」「破棄」を選べる。適用時のみ workspace へ反映。決定は将来の嗜好学習 API へ送れる形 (イベント) にしておく |
| 8 | コードのロールバック | 適用前 workspace スナップショットを保持し、user メッセージからの巻き戻しでタイムラインだけでなくコードも復元する |
| 9 | チャット履歴の復元 | リロード時に GET /conversations/{id}/messages で履歴を復元 (chat-design.md §2.4 の設計をフロントで実装) |

### P3: 編集体験の底上げ (中)

| # | 項目 | 内容 / 受入条件 |
|---|------|----------------|
| 10 | トラックヘッダ列 | タイムライン左端にトラック名 + ミュート/ロックのヘッダ列を追加 |
| 11 | フルスクリーン | プレビューの requestFullscreen 対応 (シネマモードとは別) |
| 12 | 再生速度変更 | 0.25x〜2x の playbackRate 切替 |
| 13 | マーカー永続化 | markers を workspace-store (IndexedDB) 側へ移し、リロードで消えないようにする |

### P4: デザイン一貫性 (横断・機械的)

| # | 項目 | 内容 / 受入条件 |
|---|------|----------------|
| 14 | カラートークン統一 | editor 配下の生 `neutral-*` / `blue-*` (約58箇所) を `--surface-*` / `--accent-*` / `--text-*` / `--border-*` トークンへ置換 |
| 15 | タイポスケール定義 | `text-[10px]` / `text-[11px]` を廃し、`text-xs`/`text-sm`/`text-base` の使い分け規約を frontend.md に追記して適用 (新規 UI は text-base 優先の既存規約に整合) |
| 16 | クリップ色の一重定義 | constants.ts の Tailwind クラスと hex の二重定義を解消 |

### 対象外 (今回はやらない)

- `sidebar-panel-wrapper.tsx` の複雑さ解消 (react-resizable-panels 依存のリファクタはリスクが高く、独立タスクとする)
- `editor.tsx` / `use-timeline-state.ts` / `inspector-panel.tsx` の分割リファクタ (機能変更と混ぜない)
- `_panel-files.tsx` 等アンダースコア接頭辞コンポーネントの本線化

## 作業ルール

- TDD: 変更対象にテストが書ける場合は Red → Green で進める (Vitest / Testing Library)
- 各バックログ項目を完了するごとに `just frontend-lint` と `just frontend-test` を通す
- `.claude/rules/frontend.md` に準拠 ("use client" 最小化、shadcn/ui は Wrapper で拡張、text-base 優先)
- コミットは項目単位で分割 (git-commit スキルの規約に従う)
