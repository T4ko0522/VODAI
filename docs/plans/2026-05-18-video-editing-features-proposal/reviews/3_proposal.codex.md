# Doc Review (Codex)

## 要旨
- BLOCKER: 3 / MUST: 5 / NICE: 2
- 主要な懸念: feature ID の欠落・捏造なし (観点 A 合格)。ただし F-A-03 難易度 (L vs M) と F-I-02 難易度 (§4.1 と詳細カード間で M/L 混在) の属性不一致が BLOCKER。冒頭 AC 対応表が 0_acceptance.md の AC 定義を置き換え形式で再定義している点も BLOCKER。Worker 出力ファイル名 (shots.json / silence.json) と文書記載 (scene_changes.json / silence_events.json) の乖離が MUST。

## Codex output

# 3_proposal.md レビュー (Codex)

## 総合判定
BLOCKER: 3 / MUST: 5 / NICE: 2

## 指摘事項一覧

| ID | 判定 | 観点 | 場所 | 内容 | 推奨対応 |
|----|------|------|------|------|----------|
| CXR3P-01 | BLOCKER | A | §4.1 (F-A-03 行) | F-A-03 難易度が `M`。2_plan.md source of truth は `L`。既知不一致だが未修正。 | §4.1 と F-A-03 詳細カードを `L` に統一。 |
| CXR3P-02 | BLOCKER | A | §4.1 (F-I-02 行) / §6.3 / 詳細カード | F-I-02 詳細カードと §6.3 では難易度 `L`、2_plan.md と §4.1 は `M`。source of truth 外の属性変更。 | 2_plan.md に合わせて `M` に戻すか、2_plan.md 側を正式改訂してから同期。 |
| CXR3P-03 | BLOCKER | B | §冒頭 AC 対応表 (lines 15-27) | 冒頭の「受入条件 (AC)」表が 0_acceptance.md の AC-1〜AC-9 を再定義している。自己整理表としては許容不可。 | 0_acceptance.md 原文の AC 定義に差し替え、各 AC の本文参照と充足状況を再対応。 |
| CXR3P-04 | MUST | B | §3 競合ベンチマーク | AC-2 が要求する 5競合カテゴリではなく、機能テーマ別カテゴリになっている。ブラウザ完結、Remotion/プログラマブルの棚卸しが不足。 | 0_acceptance.md の5カテゴリ単位で §3 を再構成し、各カテゴリから候補機能を抽出。 |
| CXR3P-05 | MUST | C | §5.3 / §1.2 等 (Worker 出力名が複数箇所) | Worker 出力名が文書内で `scene_changes.json` / `silence_events.json` とされるが、実コード/README は `shots.json` / `silence.json`。 | 実装正本に合わせて `shots.json` / `silence.json` に統一。別名なら明示。 |
| CXR3P-06 | MUST | C | §4.2 F-G-02 詳細カード / 付録 B | Descript の `Emotion Analysis` は公式根拠を確認できない。Descript は AI Clips / highlights の参照なら妥当。 | F-G-02 の競合を別製品に差し替えるか、Descript は「highlight detection / AI Clips」に限定。 |
| CXR3P-07 | MUST | D | §6.2 / §9.2 (F-G-03 担当層表記) | F-G-03 は詳細カードでは `F` だが、§6.2 と §9.2 で `B, F` / Go patch plan 先行と読める。Storyboard 表示は frontend UI が正。 | F-G-03 は `F` に統一し、Go patch plan は F-F-04 自動シーン分割側だけに限定。 |
| CXR3P-08 | MUST | C | §4.2 F-B-01 詳細カード / §6.3 | F-B-01 は `R-Plg` だが §6.3 は `<TransitionSeries>` 非使用の CSS 独自実装。ラベルと実装方針が揺れる。 | M2 は `R-Std(CSS自前)`、M3 で `R-Plg` 移行、のように時期を分けて明記。 |
| CXR3P-09 | NICE | C | §4.2 F-G-03 詳細カード / 付録 B | iMovie Storyboards は実在するが、VODAI の「自動シーン一覧」とは用途が少し違う。 | 「概念参照」と明記し、直接競合は Premiere Scene Edit Detection 等を主に置く。 |
| CXR3P-10 | NICE | E | §4.2 各所 (F-E-01、F-E-02、F-H-01 等) | 自然言語例に「ダッキング」「ラウドネス」「プロキシ」など技術語が残る。 | 非エンジニア発話を主、技術語は補助例に分離。 |

## 観点別所見

### A: feature ID 一致検証

3_proposal.md §4.1 の ID セットは 2_plan.md の 53件と一致。欠落・捏造 ID は見つからない。MoSCoW と M2/P0・P1 の割当も概ね一致。

ただし属性不一致は BLOCKER。既知の F-A-03 難易度 `L → M` に加え、F-I-02 が §4.1 では `M`、詳細カードとロードマップでは `L` になっている。

### B: AC 充足確認

冒頭 AC 表の乖離は BLOCKER。これは「達成状況の独自整理」ではなく、`AC-1` などの ID と「条件」を明示しており、0_acceptance.md の受入条件を置き換えて見える。

実内容は AC-1/3/4/5/6/7/8/9 をかなり満たしているが、AC-2 は未充足。要求された 5競合カテゴリ単位の棚卸しではなく、機能テーマ別ベンチマークになっている。

### C: 事実の正確性

F-E-01 の Premiere Pro Essential Sound Auto Ducking 参照は正確。Adobe 公式にも Essential Sound の Ducking が説明されている。

F-G-02 の Descript Emotion Analysis は根拠不足。Descript 公式で確認できるのは AI Clips / highlights 系で、emotion analysis として書くのは危険。

F-G-03 の iMovie Storyboards は Apple 公式で実在確認できるが、テンプレート/shot list の機能であり、VODAI の自動シーン一覧とは近い概念参照に留めるのが妥当。

Remotion では、TransitionSeries は専用の Sequence/Transition 構造を要求するため、F-B-01 の非互換説明は妥当。F-I-02 は Composition width/height、Player サイズ、RenderJob、座標系変更まで説明されており十分。

検証参照 URL:
- https://helpx.adobe.com/premiere-pro/using/auto-ducking.html
- https://www.descript.com/clips
- https://support.apple.com/guide/imovie-iphone/create-a-storyboard-project-knad42dc8b8/ios
- https://www.remotion.dev/docs/transitions/transitionseries
- https://www.remotion.dev/docs/composition

### D: 層責務違反

§8.3 の責務表は妥当。無音圧縮・フィラー削除・シーン分割の patch plan 生成、嗜好メモリ weight 更新・削除・監査を Go backend に置いている点は正しい。

ただし F-G-03 Storyboard の関連層が、詳細カードでは `F`、ロードマップでは `B, F` と揺れている。表示 UI は frontend、Go patch plan は F-F-04 側に限定すべき。

### E: 文書品質

§1 は数値、P0 10件、理由が明確で意思決定材料として機能する。§6 も M1/M2/M3 対応と期間が明示されている。§9 はチェックリスト形式で具体的。

自然言語例は量は十分。ただし一部に技術語が残るため、非エンジニア発話として少し硬い。

### F: アンカーリンク・用語集・改訂履歴

目次アンカーは主要見出しと対応している。付録Aの用語集、改訂履歴テーブルも存在する。BLOCKER/MUST なし。

## サマリー
BLOCKER: 3 / MUST: 5 / NICE: 2

---

## 補足
- 試行したモデルと結果:
  - gpt-5-codex: 成功 (gpt-5-codex が ChatGPT アカウントで利用可能だったことを確認)
- 使用モデル: gpt-5-codex
- Codex CLI がリポジトリを実際に検索したことを確認 (`shots.json` / `silence.json` の実コード照合など)
- 実行日時: 2026-05-18
- Codex CLI バージョン: v0.130.0
- コマンド: `codex exec --model gpt-5-codex --sandbox read-only --skip-git-repo-check --output-last-message /tmp/3_proposal_codex_raw.md -`
