# Plan Review (Codex)

## 要旨
- BLOCKER: 2 件 / MUST: 9 件 / NICE: 4 件
- 主要な懸念: AC-4 必須フィールド (VODAI 設計整合性) がカードスキーマに存在しない (BLOCKER)、AC-8 の M1/M2/M3 対応が未明示 (BLOCKER)。Remotion ラベル・競合参考・ロードマップ工数に楽観的な記述があり、そのまま Phase 3 に渡すと提案レポートへ誤認が転写される。

## Codex 所見

（codex exec --model gpt-5.5 の生出力を以下に貼る）

---

# Codex 計画書レビュー — 2_plan.md

## 総合判定
BLOCKER: 2件 / MUST: 9件 / NICE: 4件  
骨格と機能量は十分だが、AC-4/AC-8 に直結する欠落がある。  
また Remotion 実現性・競合参考・ロードマップ工数に楽観的な箇所があり、このまま Phase 3 に渡すと提案レポートへ誤認が転写される。

## 観点別レビュー

### 1. AC 充足
AC-1〜AC-3 は概ね達成可能な材料が揃っている。実装済み / 型のみ / 設計のみ未配線の区分も `1_explore.md` を使えば書ける。

ただし AC-4 は未達リスクが高い。機能カードの必須項目に「VODAI 設計、つまり LLM + Remotion + 嗜好メモリとの整合性」が明示フィールドとして存在しない。また一部機能で自然言語例や代表 GUI 操作が「なし」とされており、AC の「各機能について必ず含める」に反する。

AC-8 も不足している。ロードマップは Phase 6/7/8/9 には対応しているが、受入条件が求める M1 / M2 / M3 との対応が明示されていない。

### 2. 機能カタログの網羅性
実カウントは 52 件で、45 件以上を満たす。カテゴリ A〜L はすべて 3 件以上あり、最低本数も満たしている。

集計表の Must/Should/Could/Won't 数も実カタログと一致している。一方、§2.2 では「51 機能」と書かれており、§3.x の 52 件と矛盾している。これは修正が必要。

偏りは大きくないが、Must が AI 自動編集・字幕・未配線資産にかなり集中している。方向性は VODAI らしいが、短期ロードマップとしては過密。

### 3. 優先度判定の妥当性
半実装のトランジション F-B-01 と ClipEffects F-C-01 を Must にしているのは妥当。ただし `TimelineClip.fadeIn/fadeOut` が型あり描画なしであるにもかかわらず、Must 機能として明確に回収されていない。F-E-05 の音量エンベロープ Should に吸収するだけでは弱い。

Worker 未配線資産のうち、文字起こしパネル、自動字幕、無音圧縮、自動シーン分割、ハイライト切り出しを Must にするのは妥当。F-F-02 フィラー削除は、Voxtral の transcript がフィラー語を保持している前提が未確認なので、Must 断定は危険。確認済みなら Must、未確認なら Should または「条件付き Must」が妥当。

F-I-02 SNS 自動リフレームを Must、J/L カットとマーカーを Should にするバランスは、対象が非エンジニア・SNS 寄りなら説明可能。ただし F-I-02 は「被写体追従なしのフォーマット変換・手動クロップ補助」までを Must に限定すべき。

### 4. Remotion 実現性ラベルの正確性
F-A-01 J/L カットは Remotion 標準表現で可能だが、UI・データモデル・音声分離状態を含めると M は妥当。S ではない。

F-B-01 は注意が必要。`@remotion/transitions` の `<TransitionSeries>` は線形な連続シーケンス向けで、現状の「マルチトラック + 1 クリップ = 1 Sequence」の `ClipSequence` 構造にそのまま嵌まらない可能性がある。R-Plg / M は楽観的で、設計変更込みなら L 寄り。

F-E-01 オーディオダッキングは、Remotion の `Audio` volume をフレーム関数で制御すればプレビューとエクスポートの一致は期待できる。ただし envelope をプロジェクト状態として保持し、SSR 側でも同じ inputProps で解決する必要がある。

F-I-02 は「CSS transform だけ」では不正確。9:16 / 1:1 は Composition の width/height、Player 表示、RenderJob の出力設定、座標系、既存 1920x1080 前提の UI をまとめて扱う必要がある。

F-E-02 LUFS ノーマライズと F-H-01 プロキシ生成を FFmpeg 扱いにしているのは妥当。

### 5. 層責務との整合
§8.3 の「frontend 完結で良い」は CLAUDE.md の frontend = 描画/入力/UI 状態 + CRUD 原則から見ると危うい。無音圧縮、フィラー削除、シーン分割のような解析結果に基づく決定的編集は、Go backend が patch plan を作り、frontend は確認・適用する形が層責務に合う。

F-K-02 の暗黙却下学習も同様。frontend は「ユーザーが却下した」というイベントを送るだけにし、嗜好メモリの weight 更新・削除・監査は backend 側で行うべき。

### 6. 競合参考の妥当性
F-E-01 の競合参考に Descript Studio Sound を置くのは誤認。Studio Sound は主に音声強調、ノイズ・残響低減系であり、オートダッキングの代表例ではない。F-E-03 ノイズリダクション側に移すべき。

F-G-02 の「Adobe Sensei Auto Reframe の感情分析」も不正確。Auto Reframe は主に被写体追従・構図変更で、感情ヒートマップの根拠には弱い。

F-G-03 の「FCP Storyboard / Premiere Story Mode」も名称として怪しい。iMovie の Storyboards や Premiere の Scene Edit Detection など、正確な競合機能名に寄せた方がよい。

### 7. ロードマップの実行可能性
短期 1〜3 ヶ月で Must 19 件は個人開発規模では現実的ではない。M 難易度以上が多数あり、F-B-01、F-D-01、F-E-01、F-E-02、F-F-02、F-F-03、F-I-02、F-K-01、F-K-02 はそれぞれ独立に設計・UI・検証が必要。

短期は P0 と P1 に分けるべき。例として P0 は F-C-01、F-I-01、F-G-01、F-D-01、F-F-01、F-F-04 程度に絞る。残りの Must は「短期後半」または「中期前半」に逃がした方が、提案レポートとして信頼できる。

### 8. トレードオフ記述
§7.2 の LLM vs プリセットのすみ分けは実用的で良い。特に「決定的に解ける処理は LLM を通さない」は VODAI の方針として強い。

一方で §7.1 はもう一段具体化できる。たとえば CSS filter を何個以上重ねたらプロキシ推奨か、FFmpeg 後処理に回す基準は何か、LLM 生成コードと GUI 経路のパリティをどう検証するか、などの判断基準が欲しい。

§8.4 は有用だが、F-I-01 について「Phase 6 backend 済」と「実装状況不明」が同居しており、計画内で矛盾している。

### 9. Phase 3 の作業分担の明示
§9 で at-implementer はコード編集禁止と明記されており、異例制約は十分伝わる。at-doc-writer / at-tester の役割も明確。

ただし §9.3 のチェックリスト AC-3 に `5_proposal.md §5` とあり、正しくは `3_proposal.md §5`。Phase 3 の検証者が誤参照するので修正が必要。

## 指摘事項一覧

| ID | 判定 | 観点 | 場所 (2_plan.md の見出し) | 内容 | 推奨対応 |
|----|------|------|----------------------------|------|----------|
| CXR-01 | BLOCKER | AC 充足 | §2.1 / §3 | 機能カードに AC-4 必須の「VODAI 設計との整合性」が明示されていない。一部で操作例も欠落。 | カードスキーマに「LLM / Remotion / 嗜好メモリとの整合性」と「代表操作」を必須行として追加。 |
| CXR-02 | BLOCKER | AC 充足 / ロードマップ | §6 | AC-8 が求める M1 / M2 / M3 対応が明示されていない。 | Phase 6/7/8/9 だけでなく、既存 M1/M2/M3 との対応表を追加。 |
| CXR-03 | MUST | 優先度 | §5.2 / F-E-05 | 型あり描画なしの `fadeIn/fadeOut` が Must として回収されていない。 | F-B または C に独立 Must として追加、または F-E-05 とは別に映像フェードを明記。 |
| CXR-04 | MUST | 優先度 | F-F-02 | フィラー削除は ASR がフィラー語を保持する前提未確認のまま Must。 | Voxtral transcript の実データ確認を前提条件にし、未確認なら Should/条件付き Must に変更。 |
| CXR-05 | MUST | Remotion | F-B-01 | `<TransitionSeries>` が現行マルチトラック構造に直接合わない可能性。難易度 M は楽観的。 | R-Plg + 構造調整あり、難易度 L 寄りとして再評価。 |
| CXR-06 | MUST | Remotion | F-I-02 | SNS リフレームを CSS transform だけで説明しており不正確。 | Composition 解像度、座標系、RenderJob 出力設定まで含めて記述。 |
| CXR-07 | MUST | 層責務 | §8.3 / F-K-02 | 解析結果ベースの編集処理や嗜好更新を frontend 完結にする余地を残している。 | backend が patch plan / preference update を担当し、frontend は確認・CRUD 適用に限定。 |
| CXR-08 | MUST | 競合参考 | F-E-01 / F-G-02 / F-G-03 | Descript Studio Sound、Adobe Auto Reframe、Storyboard 系の競合参照に誤認・不正確さがある。 | 正確な競合機能名に差し替え、Studio Sound はノイズリダクション側へ移動。 |
| CXR-09 | MUST | ロードマップ | §6.1 | Must 19 件を 1〜3 ヶ月で消化する計画は個人開発として非現実的。 | P0/P1 に分割し、短期は 5〜8 件程度に絞る。 |
| CXR-10 | MUST | 内部整合性 | F-I-01 / §8.4 | 「Phase 6 backend 済」と「実装状況不明」が矛盾。 | 実装状態を再確認し、未確認なら Must/S の根拠を弱める。 |
| CXR-11 | MUST | 既存資産活用 | F-D-02 / F-G-05 | word-level timestamp、笑い/拍手イベントなど、Worker 出力に存在するか未確認の前提がある。 | 実ファイルスキーマ確認を前提条件として明記。未確認機能は Should 以下へ。 |
| CXR-12 | NICE | 出力品質 | §12 | 外部競合の参照リンク・確認日・公式資料利用方針が弱い。 | 競合機能は公式 docs/product page を引用する方針を追加。 |
| CXR-13 | NICE | 内部整合性 | §2.2 / §9.3 | §2.2 は 51 機能、集計は 52 機能。`5_proposal.md` 誤記もある。 | 52 件に統一し、`3_proposal.md §5` に修正。 |
| CXR-14 | NICE | Remotion | §3 凡例 | R-Std が UI-only とレンダ表現を混在させている。 | 「レンダ実現性」と「UI/ジョブ依存」を列分離。 |
| CXR-15 | NICE | トレードオフ | §7 / §8 | トレードオフは方向性は良いが、性能・安全・FFmpeg 移行基準が抽象的。 | fps 目標、プロキシ推奨条件、LLM 差分確認基準などを追加。 |

## サマリ
- BLOCKER: 2 件
- MUST: 9 件
- NICE: 4 件

---

## 補足
- 試行したモデルと結果:
  - gpt-5-codex: エラー `{"type":"invalid_request_error","message":"The 'gpt-5-codex' model is not supported when using Codex with a ChatGPT account."}`
  - gpt-4o: エラー `{"type":"invalid_request_error","message":"The 'gpt-4o' model is not supported when using Codex with a ChatGPT account."}`
  - gpt-5.5: 成功 (フォールバック採用)
- 使用モデル: gpt-5.5 (spec 要求の gpt-5-codex が ChatGPT アカウントで利用不可のため gpt-5.5 へフォールバック)
- レビューで実行した codex のコマンド: `codex exec --model gpt-5.5 --sandbox read-only --skip-git-repo-check --output-last-message <file> -`
- 実行日時: 2026-05-18
- Codex CLI バージョン: v0.130.0
