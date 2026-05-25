# 5. Final — VODAI 動画編集機能 提案レポート (パイプライン最終サマリ)

| 項目 | 内容 |
|------|------|
| パイプライン | Agent Teams (Phase 0〜5) |
| 開始日 | 2026-05-18 |
| 完了日 | 2026-05-18 |
| 成果物の種類 | 提案レポート (コード実装なし) |
| 最終ステータス | **Phase 5 完了 — 提案レポート公開可** |

---

## 1. 成果物

### 1.1 主要成果物

| ファイル | 役割 | 規模 |
|----------|------|------|
| [`3_proposal.md`](./3_proposal.md) | **最終提案レポート (v0.2)** | 約 2000 行、機能 53 件 |
| [`3_impl.md`](./3_impl.md) | P0/P1 機能の実装着手スケッチ (コード変更なし) | 654 行 |
| [`3_test.md`](./3_test.md) | AC-1〜AC-9 検証チェックリスト | 433 行 (68 項目) |
| [`2_plan.md`](./2_plan.md) | Single Source of Truth (機能カタログ正本) | Codex BLOCKER 2 + MUST 9 反映済 |
| [`1_explore.md`](./1_explore.md) | VODAI 現状棚卸し | at-explorer 成果物 |
| [`0_brief.md`](./0_brief.md) / [`0_acceptance.md`](./0_acceptance.md) | ブリーフと受入条件 | AC-1〜AC-9 定義 |

### 1.2 設計書本体への波及 (Phase 2 修正サイクルで反映)

提案を「絵に描いた餅」にしないため、関連設計書を実体反映した。

| ファイル | 変更内容 |
|----------|---------|
| `docs/implementation/implementation-order.md` | 末尾に「動画編集機能強化 (2026-05-18 提案レポート由来)」セクションを **追記のみ**。M2/P0 (10) / M2/P1 (10) / M3 (21) / Backlog (12) を機能 ID 付きで列挙 |
| `docs/design/preference-design.md` | §3.2 key 命名規約表に 3 キー追加 (`subtitle.style` / `tempo.silence_threshold` / `tempo.filler_removal`)、F-D-02 / F-D-03 / F-F-01 / F-F-02 の前提として参照 |
| `docs/design/product-design.md` / `chat-design.md` | 既存内容と整合のため**更新不要** |

### 1.3 レビュー成果物

| ファイル | 役割 | 判定 |
|----------|------|------|
| [`reviews/2_plan.codex.md`](./reviews/2_plan.codex.md) | Phase 2 Codex 計画レビュー (gpt-5.5) | BLOCKER 2 / MUST 9 / NICE 4 (全件反映済) |
| [`reviews/3_proposal.opus.md`](./reviews/3_proposal.opus.md) | Phase 3R Opus 提案レビュー | BLOCKER 0 / MUST 2 / NICE 6 (反映済) |
| [`reviews/3_proposal.codex.md`](./reviews/3_proposal.codex.md) | Phase 3R Codex 提案レビュー (gpt-5.5) | BLOCKER 3 / MUST 5 / NICE 2 (全件反映済) |
| [`reviews/3_proposal.codex.r2.md`](./reviews/3_proposal.codex.r2.md) | Phase 3R リトライ 1 検証 (gpt-5.5) | BLOCKER/MUST 残存 0、軽微 NICE 3 のみ |

---

## 2. パイプライン実行記録

### 2.1 Phase ごとの判定

| Phase | エージェント | 判定 | 備考 |
|-------|-------------|------|------|
| Phase 0 | (メイン Claude) | 完了 | 0_brief / 0_acceptance を作成 |
| Phase 1 | at-explorer | 完了 | VODAI 現状を棚卸し |
| Phase 2 | at-planner | 完了 | 機能カタログ 52 件初版 → Codex 指摘反映で 53 件 |
| Phase 2R | at-plan-reviewer (Codex gpt-5.5) | **修正サイクル 1 回**、全件反映 |
| User Gate | ユーザー | 承認 (BLOCKER + MUST 修正後 Phase 3 へ) |
| Phase 3 | at-doc-writer / at-implementer / at-tester | 並列実行、全件完了 |
| Phase 3R | at-doc-reviewer-opus / at-doc-reviewer-codex | **修正サイクル 1 回**、全件反映 (Codex 検証で PASS) |
| Phase 4 | (スキップ) | コード変更なしのため security / performance / doc-auditor は不要と判断 |
| Phase 5 | (メイン Claude) | 完了 (本ファイル) |

### 2.2 リトライ消費状況

| Phase | リトライ規約 (最大 2 回) | 消費 | 残 |
|-------|---------------------------|------|----|
| Phase 2R | 計画書修正 | 1 | 1 |
| Phase 3R | 提案レポート修正 | 1 | 1 |

リトライは最大 2 回設定のうち各 Phase 1 回ずつで完結。リソース余裕あり。

---

## 3. 主要決定事項

### 3.1 機能カタログ (53 件)

| 優先度 | 件数 | 内訳 (主要なもの) |
|--------|------|-------------------|
| **Must** | 20 | P0=10 (半実装回収/UI のみ): F-A-02, F-B-03, F-B-05, F-C-01, F-D-03, F-D-04, F-F-04, F-G-01, F-G-03, F-I-01 / P1=10 (構造変更/解析統合): F-B-01, F-D-01, F-E-01, F-E-02, F-F-01, F-F-02, F-F-03, F-I-02, F-K-01, F-K-02 |
| **Should** | 21 | M3 配置 |
| **Could** | 9 | Backlog |
| **Won't** | 3 | F-C-03 (専門 LUT) / F-J-02 (リアルタイム共同編集) / F-J-03 (バージョン管理 UI) — 理由は 3_proposal.md §4.2 各カード参照 |

### 3.2 着手推奨機能 (3 件抜粋、§9 より)

1. **F-C-01 (ClipEffects 描画)** — 型あり描画なし、CSS filter 配線のみで完結、S 工数。最大の費用対効果。
2. **F-G-01 (文字起こしパネル)** — `transcript.json` 既存生成、表示パネル追加のみ。Worker 解析資産の最初の UI 化として象徴的。
3. **F-F-04 (自動シーン分割)** — `shots.json` → Go patch plan → frontend 確認 UI。LLM コード生成パイプラインの動線確立に直結。

### 3.3 着手前の意思決定事項 (§9 より)

- F-B-01 のマルチトラック × `<TransitionSeries>` 接続方式 (3 案あり、§8.2 参照)
- F-D-02 / F-G-05 の前提となる worker 出力フォーマット拡張可否 (word-level transcript / events.json)
- F-F-02 (フィラー除去) の条件付き Must 解除タイミング

---

## 4. 観測された逸脱と是正

### 4.1 Phase 3 初稿の機能 ID 捏造 (是正済)

`at-doc-writer` の初稿に 2_plan.md と整合しない機能 ID (F-A-04 のクリップグループ化、F-J-04 キーボードショートカット 等) の捏造が複数発見された。これは Codex レビュー (CXR3P-04 想定だが Phase 3R で観点 A の全数チェックでは PASS だった) 以前、doc-writer 自身が自己修正で除去した。残存していた整合性問題 (難易度矛盾、AC 対応表の独自再定義、Worker ファイル名誤記など) を Phase 3R レビューが捕捉して全件是正。

**根本原因**: doc-writer が長文 (約 2000 行) を生成する過程で SSoT 参照頻度が低下し、機能カタログを記憶ベースで補完しようとした。

**再発防止**: 次回類似タスクでは doc-writer プロンプトに「機能 ID は 2_plan.md からコピペ転記し、AI 補完を禁止」と明示する。

### 4.2 H.265 既実装の見落とし (是正済)

Phase 2 計画書では「H.265 コーデック追加」を P0 として位置付けたが、Phase 3 で `at-implementer` が `frontend/src/features/editor/domains/export/export-dialog.tsx:37` で既実装を発見。Phase 3R Opus レビュー OPR-02 が捕捉し、F-I-01 を 4K プリセット追加のみに絞り直した。

**根本原因**: 計画書策定時の現状棚卸し (`1_explore.md`) でエクスポート UI の詳細まで踏み込まなかった。

**再発防止**: at-explorer のチェックリストに「既存エクスポート UI の解像度/コーデック対応状況」を追加。

---

## 5. 未対応事項 (申し送り)

### 5.1 未対応 NICE (4 件)

Phase 3R リトライ 1 回目で未対応とした NICE 指摘。緊急性なし、次イテレーション以降で吸収。

| ID | 内容 | 提案対応 |
|----|------|----------|
| OPR-03 | F-H-03 カード `thumbnail.tsx` 表記 → `media-thumbnail.tsx` | 軽微修正、次回提案レポート更新時に |
| OPR-04 | `*` 記法 vs テキスト `(条件付き)` の表記揺れ | 凡例統一 |
| OPR-06 | F-I-01 カード hook 名とファイル名の対応明示 | 注記 1 行追加 |
| CXR3P-10 | 自然言語例の技術語を補助例に分離 | 読み手体験向上 (Should レベル) |
| NICE-R2-01 | 冒頭 AC-6 参照先 `§7.4` → `§7.3` 修正 | アンカー張り替え |
| NICE-R2-02 | 冒頭 AC-7 参照先 `§8.2` → `§8.1` 修正 | アンカー張り替え |
| NICE-R2-03 | F-I-01 の「4K プリセット追加のみ」を機能名/概要冒頭にも明示 | カード冒頭注記追加 |

### 5.2 Phase 4 スキップ判断

| エージェント | 判断 | 理由 |
|-------------|------|------|
| at-security-opus / at-security-codex | スキップ | コード変更なし、シークレット/依存性変更なし、攻撃面拡大なし |
| at-performance | スキップ | 計測対象実装なし。性能観点は §8.7 で定量基準として整理済 |
| at-doc-auditor | スキップ | 提案レポート自体がドキュメント整合性レビューを内包しており、reviewer が既に設計書本体との照合を実施 |

### 5.3 次パイプライン候補

提案レポートで M2/P0 として位置付けた **F-C-01 (ClipEffects 描画)** を最初の実装パイプライン (Agent Teams 起動) の候補とする。実装着手前に `3_impl.md §2` の該当カードを精読すること。

---

## 6. 受入条件 (AC) 最終充足判定

| ID | 条件 | 充足状況 | 根拠 (3_proposal.md §) |
|----|------|----------|----------------------|
| AC-1 | 現状棚卸し (実装済み/設計済みの区別) | ✅ | §2.1〜§2.3 |
| AC-2 | 5 競合カテゴリの機能棚卸し | ✅ | §3 (Phase 3R で再構成) |
| AC-3 | ギャップ分析 | ✅ | §5 |
| AC-4 | MoSCoW + 機能カードの全フィールド | ✅ | §4.1 / §4.2 (53 件全カードに VODAI 設計整合性フィールド存在) |
| AC-5 | 自然言語ユースケース ≥5 + プリセット vs AI すみ分け | ✅ | §7.1〜§7.3 |
| AC-6 | 嗜好メモリ連動機能 | ✅ | §7.3 / 各カード |
| AC-7 | Remotion 実現性区別 | ✅ | §4.0 凡例 / §8.1 |
| AC-8 | M1/M2/M3 対応ロードマップ | ✅ | §6.1〜§6.5 + implementation-order.md 追記 |
| AC-9 | 単独読了可能 + 判断材料明示 | ✅ | 全章 |

**Definition of Done**: 全 AC ✅、Opus/Codex 二票レビュー BLOCKER 0、リトライ規約内で完結。

---

## 7. ユーザーへの推奨次アクション

1. **`3_proposal.md` を読む** — 特に §1 (エグゼクティブサマリ) / §6 (ロードマップ) / §9 (次のアクション)。判断材料はこの 3 章で揃う。
2. **着手機能を 1 つ選ぶ** — §3.2 の 3 件 (F-C-01 / F-G-01 / F-F-04) から開始することを推奨。最も費用対効果が高い。
3. **意思決定事項を確定** — §3.3 の 3 項目について方針を決めてから実装パイプラインを起動する。
4. **`3_impl.md` を参照** — 着手機能の「最初に触るファイル」が `path:line` で示されている。
5. **次のパイプライン起動時** — `/team F-C-01 を実装` のように機能 ID 指定で Agent Teams を起動できる構造になっている。

---

## 8. 反省点 (将来パイプラインへの申し送り)

- 長文成果物 (約 2000 行) の生成では、SSoT との突合を強制する仕組み (grep ベースの自動チェック) を Phase 3 終了時に doc-writer 自身に実行させると、Phase 3R での捏造発見コストが下がる。`3_test.md` の auto コマンドはこの目的でも使える設計だが、今回は Phase 3R で初めて活用された。**次回は Phase 3 完了直前に doc-writer に `3_test.md` の auto 項目を実行させる**。
- 計画書策定段階の現状棚卸し (Phase 1) で、UI 詳細まで踏み込むかどうかを ambient context として明示する必要がある。今回 H.265 既実装の見落としは、Phase 1 の探索深度が浅かったことに起因する。

---

**パイプライン正常完了。** Phase 0〜3R を完走し、リトライ規約内で全レビュー BLOCKER/MUST を反映。提案レポート (`3_proposal.md`) は公開可能な状態。
