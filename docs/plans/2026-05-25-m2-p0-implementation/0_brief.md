# 0. Brief — M2/P0 動画編集機能 10 件 実装

## 背景

`docs/plans/2026-05-18-video-editing-features-proposal/3_proposal.md` で策定した動画編集機能強化ロードマップのうち、**M2/P0 (短期 / 即効施策 / 半実装回収 + UI のみ Must)** 10 機能を本パイプラインで実装する。

P0 は「型あり描画なし」「フラグ追加のみ」「Worker 出力を読むだけ」のいずれかに該当する低リスク機能群であり、難易度はいずれも **S または M**。原計画 (`3_proposal.md` §6.2) では 1〜1.5 ヶ月想定の規模だが、本パイプラインではユーザー判断により **1 worktree / 1 PR / 機能単位 1 コミット** で進める。

## スコープ (in scope)

下記 10 機能を本 PR (`feat/m2-p0-video-editing`) で実装する。実装順序は `3_proposal.md` §9.2 に従う。

| # | 機能 ID | 機能名 | 難易度 | 主担当層 |
|--:|:--------|:-------|:------:|:---------|
| 1 | F-C-01  | 既存型 ClipEffects 6 種 描画実装 (CSS filter 配線) | S | frontend |
| 2 | F-B-05  | 映像フェードイン/フェードアウト 描画 (opacity interpolate) | S | frontend |
| 3 | F-A-02  | トラック単位 ロック / ソロ / ミュート | S | frontend |
| 4 | F-B-03  | トランジション デュレーション GUI 編集 (両端ドラッグ) | S | frontend |
| 5 | F-D-03  | 字幕スタイルプリセット拡充 (TikTok / Shorts 風 20+ 種) | S | frontend |
| 6 | F-D-04  | 字幕の一括スタイル変更 | S | frontend |
| 7 | F-G-01  | 文字起こしパネル (`transcript.json` UI 接続) | S | frontend |
| 8 | F-G-03  | シーン Storyboard 復活 (`shots.json` 読み込み) | M | frontend |
| 9 | F-F-04  | 自動シーン分割 (`shots.json` で `splitClip` 連打) | S | frontend |
| 10 | F-I-01 | エクスポート UI 整備 (4K プリセット追加のみ。H.265 既実装) | S | frontend |

10 機能はすべて **frontend に閉じる**。`backend/` (Go) や `worker/` (Python) のソース変更は本 PR では行わない (`.claude/rules/nextjs_backend.md` の越境を避ける)。

## 非スコープ (out of scope)

- M2/P1 10 件 (新規 backend エンドポイント、構造変更を伴う) — 別パイプライン
- M3 / Backlog 機能 — 別パイプライン
- 既存設計書 (`docs/design/*.md`) の改変 — 本 PR は機能実装のみ
- `worker/` の解析結果 JSON スキーマ変更 — 既存スキーマを読むだけ
- `backend/` のジョブ制御・状態遷移 — frontend からは既存 API のみ利用

## 実装方針 (要約)

- **1 機能 1 コミット**: `feedback_granular-commits.md` に従い、機能ごとに `feat(editor): 🎨 …` 形式の 1 コミットを作る (gitmoji 必須)
- **TDD**: 探索 → Red (Vitest 失敗) → Green → Refactor
- **既存パターン踏襲**: `frontend/src/features/editor/domains/*/` の既存構造を維持。新規ディレクトリ / 抽象化を導入しない (`feedback_user-gate-cadence.md` の教訓)
- **半実装回収**: 既存型 (`ClipEffects` / `TimelineClip.fadeIn` 等) はそのまま使う。型変更は最小限
- **Server Component 優先**: `.claude/rules/frontend.md` の「Server Component デフォルト」「`"use client"` は必要最小限」を遵守
- **テスト**: Vitest (unit / component) を機能ごとに追加。E2E (Playwright) は本 PR ではスコープ外 (M3 で別途整備)

## 既知のリスク (advisor 指摘)

1. **PR が大きくなりすぎてレビュー困難**: 10 機能 1 PR は機能間バグの切り分けとロールバック単位の喪失リスクが高い。ユーザー判断で受容済み。
2. **完走しない可能性**: 1 セッションで 10 機能を完走するには時間制約が厳しい。Phase 3 の段階で Sub-PR への分割を再検討する Gate を設ける。
3. **依存重複**: F-A-02 / F-A-03 (M2/P1) でトラック型の同時編集が発生する可能性 — 本 PR 内では `isSolo?` 追加のみに限定し、`isVisible?` 等の追加は P1 へ繰越。
4. **`<TransitionSeries>` 採用方針 (F-B-01) は P1**: F-B-03 (GUI ハンドル) は描画ロジックを変えず UI のみ実装する。

## 関連ドキュメント

- `docs/plans/2026-05-18-video-editing-features-proposal/2_plan.md` — 機能カタログ 53 件 (本 PR 対象 10 件の詳細)
- `docs/plans/2026-05-18-video-editing-features-proposal/3_proposal.md` — 最終提案レポート (§4 機能カタログ、§9 次のアクション)
- `docs/plans/2026-05-18-video-editing-features-proposal/3_impl.md` — 実装スケッチ (§2 M2/P0 機能スケッチ)
- `docs/plans/2026-05-18-video-editing-features-proposal/3_test.md` — テスト計画
- `docs/implementation/implementation-order.md` — 実装順序 (M2/P0 セクション)
- `docs/design/product-design.md` — プロダクト全体設計
- `.claude/rules/frontend.md` — frontend コード生成ルール

## 成果物

- `feat/m2-p0-video-editing` ブランチ
- 機能ごとの 10+ コミット (gitmoji 付き Conventional Commits)
- Vitest テスト (機能ごと)
- 必要に応じて `docs/design/product-design.md` 等への薄い追記
- `5_final.md` 集約
- GitHub PR (本 worktree から作成)
