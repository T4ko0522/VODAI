# 0. Acceptance — M2/P0 動画編集機能 10 件 実装 受入条件

## 受入条件 (AC)

### AC-1: F-C-01 既存型 ClipEffects 描画実装

- [ ] `ClipEffects` 型 (brightness / contrast / saturation / hue / blur / grayscale の 6 種) が Remotion Composition のクリップ描画に CSS filter として配線されている。
- [ ] LLM / GUI から `effects: { brightness: 1.5 }` を設定すると、プレビューに反映される。
- [ ] Vitest で各エフェクトが CSS filter 文字列を正しく生成することを検証する。
- [ ] ESLint / type check が通る。

### AC-2: F-B-05 映像フェードイン / フェードアウト 描画

- [ ] `TimelineClip.fadeIn` / `fadeOut` (ミリ秒) が Remotion `interpolate` 経由で opacity に反映される。
- [ ] フェード時間がクリップ長を超える場合のクランプロジックを実装する。
- [ ] Vitest で interpolate の境界値テストを追加する。

### AC-3: F-A-02 トラック単位 ロック / ソロ / ミュート

- [ ] `Track` 型に `isSolo?: boolean` を追加 (既存 `isMuted?` / `isLocked?` は再利用)。
- [ ] タイムライン UI のトラックヘッダーに M / S / L ボタン (アイコン) を追加する (aria-label 必須)。
- [ ] Solo が 1 件以上ある場合、Solo 以外のトラックは描画スキップする (派生計算、別 state にしない)。
- [ ] ロックされたトラックのクリップはドラッグ / リサイズ不可。
- [ ] Undo / Redo 対象として `commitTimelineChange` に通す。

### AC-4: F-B-03 トランジション デュレーション GUI 編集 (両端ドラッグ)

- [ ] トランジションの両端ハンドルをドラッグして duration を変更できる。
- [ ] 最小値 (1 フレーム相当) でクランプする。
- [ ] 描画ロジック (F-B-01 の `<TransitionSeries>` 採用) には触れない — UI のみ変更。
- [ ] Vitest でハンドル操作 → state 変更のロジックを検証する。

### AC-5: F-D-03 字幕スタイルプリセット拡充

- [ ] TikTok / YouTube Shorts 風プリセットを **20 種以上** 追加する (CSS 定数として `frontend/src/features/editor/domains/text/` 配下に配置)。
- [ ] プリセット選択 UI から適用できる。
- [ ] 既存字幕レンダリングを破壊しない。
- [ ] プリセット名は ASCII / kebab-case で安定したキー値とする (i18n 想定で日本語ラベルは別途持つ)。

### AC-6: F-D-04 字幕の一括スタイル変更

- [ ] 選択中の字幕クリップ複数に対し、1 操作でスタイルを一括適用できる。
- [ ] 個別カスタマイズしている字幕は確認ダイアログを経て上書きする (誤操作防止)。
- [ ] Undo / Redo 1 回で元に戻せる (Single transaction)。

### AC-7: F-G-01 文字起こしパネル (`transcript.json` UI 接続)

- [ ] Worker 出力 `transcript.json` (既存スキーマ) を読み、文字起こしパネルに表示する。
- [ ] 各セグメントクリックでプレイヘッドが該当タイムにジャンプする。
- [ ] パネルはサイドバーの 1 タブとして配置する (UI 新規ペイン追加は最小限)。
- [ ] エラー (transcript 未生成 / 読み込み失敗) は loading / error / success の 3 状態で固定描画する。

### AC-8: F-G-03 シーン Storyboard (`shots.json` 読み込み)

- [ ] `shots.json` (`{ timestamp_ms, confidence }[]`) を読み、シーンサムネイル一覧を表示する。
- [ ] サムネイルクリックで該当タイムにジャンプする。
- [ ] 既存の `media-thumbnail.tsx` 等の thumbnail コンポーネントを再利用する (新規共通化はしない)。
- [ ] FIXME / TODO コメントを残さず仕上げる。

### AC-9: F-F-04 自動シーン分割 (`shots.json` で `splitClip` 連打)

- [ ] `shots.json` を読み、対象クリップに対して各シーン境界で `splitClip` を実行する。
- [ ] 操作は単一の Undo 単位として記録する (1 アクション = 1 Undo)。
- [ ] 既存 `splitClip` 関数を変更しない (呼び出すだけ)。
- [ ] 多数 (例: 100 シーン) でも UI がブロックしない (必要なら `requestIdleCallback` 等を検討)。

### AC-10: F-I-01 エクスポート UI 整備 (4K プリセット追加)

- [ ] `export-dialog.tsx` の解像度プリセットに **4K (3840×2160)** を追加する。
- [ ] H.265 コーデックは既実装済み (`export-dialog.tsx:37`) — 触らない。
- [ ] 4K + H.265 の組み合わせで `render_jobs` API へ正しく投げられることを確認する。
- [ ] Vitest でプリセット選択 → API ペイロード生成のロジックを検証する。

### AC-11: 横断品質

- [ ] `pnpm --dir frontend lint` が通る (`feedback_run-lint.md` に従う)。
- [ ] `pnpm --dir frontend test` (Vitest) が通る。
- [ ] `pnpm --dir frontend build` が通る (Server / Client Component 境界の検証含む)。
- [ ] 新規追加コードに `// FIXME` / `// TODO` を残さない (やむを得ない場合は `5_final.md` に未対応として記録する)。
- [ ] `.claude/rules/frontend.md` 違反がないこと: `"use client"` は必要最小限 / `useEffect` 乱用しない / 派生 state を持たない / shadcn/ui を直接改造しない。
- [ ] 1 機能 1 コミット (gitmoji 付き Conventional Commits) を厳守する。

### AC-12: ドキュメント整合性

- [ ] 既存設計書 (`docs/design/product-design.md` 等) との整合がとれている (大幅な追記は別 PR、薄い追記のみ可)。
- [ ] `5_final.md` にレビュー集約結果が記録される。
- [ ] PR description で「実装した 10 機能」「除外したもの」「既知の未対応事項」を明示する。

## Definition of Done

- AC-1〜AC-12 がすべて満たされる。
- `3_impl.md` / `3_test.md` / `3_doc.md` のすべての成果物に対し、Opus + Codex の二票レビュー (Phase 3R) で BLOCKER なし。
- `pnpm --dir frontend lint` / `test` / `build` が CI を通る見込みで通る (ローカル実行で確認)。
- `5_final.md` にパイプライン記録が残り、PR が作成されている。
- ユーザーが PR を読んで、各機能の動作確認方法が分かる状態。
