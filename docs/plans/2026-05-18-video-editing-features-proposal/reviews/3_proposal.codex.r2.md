# Codex 提案レポート再レビュー — 3_proposal.md (Phase 3R リトライ 1 回目検証)

> レビュー対象: `docs/plans/2026-05-18-video-editing-features-proposal/3_proposal.md` (v0.2)
> レビュー日: 2026-05-18
> レビュー者: doc-reviewer-codex (at-doc-reviewer-codex エージェント)
> 比較基準: `reviews/3_proposal.codex.md` (前回 Codex 指摘) / `reviews/3_proposal.opus.md` (Opus 指摘) / `0_acceptance.md` / `2_plan.md`

---

## 総合判定

- BLOCKER 残存: **0 件**
- 新規 BLOCKER: **0 件**
- MUST 残存: **0 件**
- 新規 MUST: **0 件**
- NICE: **3 件** (新規、リトライ修正起因の軽微な参照ずれ)
- 推奨アクション: **Phase 5 へ進行可**

---

## 反映確認

前回指摘 (CXR3P-01〜08 / OPR-01〜02) の反映状況を、grep 結果 + Codex 独立所見で判定。

| 前回指摘 ID | 判定種別 | 反映状況 | 根拠 |
|------------|---------|---------|------|
| CXR3P-01 | BLOCKER | **PASS** | §4.1 サマリー表 L279 `Could / L`、詳細カード L409 `難易度 L` — 全箇所 L に統一 |
| CXR3P-02 / OPR-01 | BLOCKER / MUST | **PASS** | §4.1 L316 `M`、詳細カード L1262 `難易度 M`、§6.3 L1695 `M`、§9.3 L1907 `難易度 M` — 全箇所 M (2_plan.md SSoT 準拠) に統一 |
| CXR3P-03 | BLOCKER | **PASS** | 冒頭 AC 表が「原文要旨」列として 0_acceptance.md 定義を要約形式で参照し、各 AC の本文参照先を明示。自己再定義ではない |
| OPR-02 | MUST | **PASS** | H.265 は全箇所「既実装済み」文脈で記述され、P0 作業は「4K (2160p) プリセット追加のみ」に統一 (§1.2 L86 / §1.2 P0 表 L84 / F-I-01 VODAI 設計整合性 L1251 / §5.4 L1645 / §6.2 L1673) |
| CXR3P-04 | MUST | **PASS** | §3.1 プロ向け NLE / §3.2 SNS 向け / §3.3 AI ネイティブ / §3.4 ブラウザ完結 / §3.5 Remotion プログラマブル の 5 カテゴリ構成 |
| CXR3P-05 | MUST | **PASS** | `scene_changes.json` / `silence_events.json` ゼロヒット (grep 確認)。`shots.json` / `silence.json` に全文統一 |
| CXR3P-06 | MUST | **PASS** | F-G-02 詳細カード L1088 「Descript AI Clips / Highlights (感情・ハイライト自動検出機能)」に差し替え済み |
| CXR3P-07 | MUST | **PASS** | §4.1 L309 `R-Std(UI)` / 詳細カード L1100 `関連層 F` / §6.2 L1678 `F` — 全箇所 F に統一。§9.2 L1902 も「frontend のみ」と明記 |
| CXR3P-08 | MUST | **PASS** | §2.4 L152「M2/P1 では `<TransitionSeries>` を採用する方針」明記。§6.3 L1688「`@remotion/transitions <TransitionSeries>` 採用 + マルチトラック接続方式要設計」明記。§8.1 L1823「M2/P1 では `@remotion/transitions <TransitionSeries>` を採用する方針」明記 |

---

## 自己整合性チェック

### 機能 ID 件数

| 指標 | 申告値 | 確認結果 |
|------|--------|---------|
| 総機能数 | 53 件 | PASS (§4.1 集計注記と Codex 独立確認で一致) |
| Must | 20 件 | PASS |
| Should | 21 件 | PASS |
| Could | 9 件 | PASS |
| Won't | 3 件 | PASS |
| M2/P0 | 10 件 | PASS |
| M2/P1 | 10 件 | PASS |
| M3 | 21 件 | PASS |
| Backlog (Could+Won't) | 12 件 | PASS |

### 改訂履歴

v0.2 エントリに「Phase 3R レビュー反映: Opus MUST 2 (F-I-02 難易度, H.265 既実装) + Codex BLOCKER 3 (F-A-03 難易度, F-I-02 難易度統一, AC テーブル 0_acceptance.md 原文対応) + MUST 5 (§3 競合カテゴリ再構成, Worker ファイル名 shots.json/silence.json 統一, F-G-02 Descript AI Clips, F-G-03 担当層 F 統一, F-B-01 TransitionSeries 方針明記)」が記録されている。**PASS**

---

## 新規所見 (NICE 3 件)

リトライ修正に起因する軽微な参照ずれ。いずれも意味は読み手に伝わるため MUST 以上ではない。

### NICE-R2-01: AC-6 参照先 §7.4 は嗜好メモリ連動ではなく品質基準

- **場所**: §冒頭 AC 対応表 L26「充足 | §7.4, §4.2 各カード」
- **内容**: §7.4 の見出しは「自然言語例の品質基準」。嗜好メモリ連動 (AC-6 主旨) の主説明は §7.3 嗜好学習フィードバックループが該当する。
- **推奨**: 参照を `§7.3, §4.2 各カード` に修正。

### NICE-R2-02: AC-7 参照先 §8.2 より §8.1 が主

- **場所**: §冒頭 AC 対応表 L27「充足 | §4.0 凡例, §4.1, §8.2」
- **内容**: §8.2 は「LLM 生成コードと GUI 操作の動作不一致問題」。Remotion 標準/プラグイン/別エンジンの区別根拠 (AC-7) は §8.1「Remotion 固定による制約と回避策」に集中している。
- **推奨**: 参照を `§4.0 凡例, §4.1, §8.1` に修正。

### NICE-R2-03: F-I-01 機能名/概要冒頭に実作業 (4K プリセット追加) が見えない

- **場所**: F-I-01 機能名「エクスポート UI 整備」/ 詳細カード概要
- **内容**: 機能名は初稿のまま汎用的で、読み手が最初に目にする §1.2 P0 表でも「既実装確認済み → 4K (2160p) プリセット追加のみ」と注記に押し込まれている。他の P0 施策は概要冒頭に実作業内容を書いているため、一貫性がやや欠ける。
- **推奨**: 機能名を「エクスポート UI 整備 (4K プリセット追加)」などに補足するか、詳細カード概要冒頭に「P0 作業は 4K (2160p) 解像度プリセット追加のみ」と先記する。

---

## モデル選定メモ

- 第一選択: `gpt-5-codex` — 試行結果: **エラー** (`The 'gpt-5-codex' model is not supported when using Codex with a ChatGPT account.`)
- フォールバック: `gpt-5.5` — **成功**
- 使用モデル: `gpt-5.5` (Codex CLI v0.130.0)
- コマンド: `codex exec --model gpt-5.5 --sandbox read-only --skip-git-repo-check --output-last-message /tmp/r2_raw3.txt -`
- 実行日時: 2026-05-18

---

## 補足

前回指摘 (Codex BLOCKER 3 + MUST 5 / Opus MUST 2) の全 10 項目が PASS 判定となった。リトライ修正で新規 BLOCKER / MUST は発生していない。NICE 3 件は「参照先のセクション番号ずれ」と「機能名の簡潔さ」であり、提案レポートの意思決定材料としての価値を損なうものではない。Phase 5 集約に進んで差し支えない。
