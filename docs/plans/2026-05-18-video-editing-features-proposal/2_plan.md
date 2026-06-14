# 実装計画 — 動画編集機能 提案レポート

最終更新: 2026-05-18 (Codex BLOCKER 2 + MUST 9 反映版)
作成者: at-planner
対象成果物: `docs/plans/2026-05-18-video-editing-features-proposal/3_proposal.md` (Phase 3 で at-doc-writer が作成)

## 改訂履歴

| 日付 | 改訂内容 |
|------|---------|
| 2026-05-18 (初版) | at-planner 初版作成。アドバイザー指摘 (集計表、自然言語例品質、Phase 3 制約等) を反映済。 |
| 2026-05-18 (Codex 反映版) | `reviews/2_plan.codex.md` の **BLOCKER 2 件 + MUST 9 件 + NICE 4 件** を反映。VODAI 設計整合性フィールドを全 53 機能に追加 (CXR-01)、M1/M2/M3 マイルストーン札と P0/P1 札を導入 (CXR-02 / CXR-09)、層責務違反 (F-F-* / F-K-02) を是正 (CXR-07)、F-B-01 の難易度 L 再評価 (CXR-05)、F-I-02 の Remotion 実現性精緻化 (CXR-06)、競合参考 (F-E-01 / F-G-02 / F-G-03) 差し替え (CXR-08)、Voxtral / events.json 前提が未確認の機能 (F-F-02 / F-D-02 / F-G-05) を「条件付き Must / Should」化 (CXR-04 / CXR-11)、`fadeIn/fadeOut` 半実装を独立 Must (F-B-05) として新設 (CXR-03)、F-I-01 矛盾解消 (CXR-10)、§2.2 機能数表記 (52→53) と §9.3 `5_proposal.md`→`3_proposal.md` 誤記修正 (CXR-13)、R-Std の UI-only と レンダ表現の混在解消 (CXR-14)、§8.7 にトレードオフ具体化 (fps 目標 / プロキシ推奨条件 / LLM 差分基準) 追記 (CXR-15)、§12 末尾に競合機能引用ルール追加 (CXR-12)。 |
| 2026-05-18 (本計画外への波及) | (a) `docs/implementation/implementation-order.md` 末尾に「動画編集機能強化 (2026-05-18 提案レポート由来)」セクションを **追記のみ** で新設。M2/P0 (10 件) / M2/P1 (10 件) / M3 (21 件) / Backlog (12 件) を機能 ID 付きで列挙。既存タスクは並べ替え・削除なし。(b) `docs/design/preference-design.md` §3.2 の key 命名規約表に `subtitle.style` / `tempo.silence_threshold` / `tempo.filler_removal` の 3 キー (2026-05-18 追加) を加筆。本計画の F-D-03 / F-F-01 / F-F-02 が依存する嗜好キーを正式定義。|

---

## 1. 計画の前提と方針

### 1.1 ゴール (Goal)

VODAI の動画編集機能を強化するために、**競合アプリのベストプラクティスと VODAI の既存資産 (Remotion / LLM コード生成 / Worker ML パイプライン / 嗜好メモリ) を突き合わせ、優先度付きの機能提案カタログ + ロードマップ**を `3_proposal.md` として提示する。本計画書は、その提案レポートの **骨格 + 機能リスト本体 + 優先度判定基準 + ロードマップ** を確定させる。

### 1.2 非ゴール

- **実装コードは書かない**。コード変更は Phase 3 以降を含め、本シリーズでは行わない。
- ジョブ制御 / 認証 / 課金 / ホスティングの再設計は対象外 (`0_brief.md`)。
- 個別機能の詳細設計書 (各機能の API スキーマ / DB 変更 / コンポーネント仕様) は本提案には含めない。それらは個別実装フェーズで別途設計する。

### 1.3 設計上の不変条件 (Invariants)

これらは提案する全機能が満たすべき制約。`CLAUDE.md` および設計書群から導出。

1. **エンジン固定**: Remotion 4.0.424 + `@remotion/player` (`docs/design/product-design.md` §3)。Remotion で表現できない領域 (リアルタイム音声 DSP、WebGL シェーダ、ノンリニア NLE フルセット) は除外または FFmpeg 後処理 / Web Audio API 併用での代替案を明示する。
2. **生成方式**: `LLM → AI コーディングエージェント → Remotion React コード` + `プリセット適用`。GUI は補助手段に過ぎず、最終出力は常に React コードに収束する (`docs/design/product-design.md` §6)。
3. **層責務 (CLAUDE.md)**:
   - frontend: 描画 / 入力 / UI 状態 + CRUD のみ
   - backend (Go): ジョブ制御 / 状態遷移 / LLM 集約
   - worker (Python): ASR / 話者分離 / 感情 / シーン解析 (LLM・Remotion コード生成には関与しない)
4. **後方互換性は不要**: ユーザー明示要請がない限り、互換経路は計画しない (`CLAUDE.md`)。
5. **嗜好メモリは Phase 9 マイルストーン**: 嗜好メモリ連動機能は「Phase 9 着手後に有効化」を前提に Should 以下を中心に配置。
6. **対象ユーザー**: 非エンジニア寄り個人ユーザー。Must の選定は「自然言語チャットで指示すれば完結する短い勝ち筋」を優先する。

### 1.4 自然言語例の品質基準 (アドバイザー指摘 #4)

機能ごとに記す「自然言語例」は以下の基準を満たすこと:

- ユーザーが実際にチャット欄に打ちそうな**日本語短文 (10〜30 文字)**
- 「**動詞 + 対象 + 程度**」の構造を意識する (例: 「無音を全部詰めて」「冒頭 3 秒に title プリセット」)
- 1 機能あたり 1〜3 例。あえてバリエーション (命令形 / 願望形 / 質問形) を混ぜる
- LLM 風の冗長な敬語例 (「〜していただけますか?」) は避ける

### 1.5 優先度 (MoSCoW) 判定基準

| 区分 | 基準 |
|------|------|
| **Must** | (a) 半実装 (型あり描画なし) で短期に勝ち筋が出る / (b) 既存資産 (Worker 解析結果) を UI に配線するだけで価値創出 / (c) 非エンジニアユーザーが最頻出で使う基本機能 (字幕・カット・BGM 音量) で現状欠落しているもの。 |
| **Should** | 競合の標準機能で VODAI に欠けているが、Must より実装規模が大きい / 嗜好メモリと組み合わせて真価が出る機能。 |
| **Could** | あれば嬉しいが Must / Should の充足前に着手すると分散する。実験的・先進的機能。 |
| **Won't (このフェーズで)** | (a) scope 外 (コラボ / 認証 / 課金) / (b) Remotion 制約で実現困難 / (c) VODAI の単一ユーザー個人開発前提と合わない。理由を必ず添える (AC-4)。 |

### 1.6 重複排除方針 (アドバイザー指摘 #3)

「半実装」「未配線」群は §5 ギャップ分析で集中的に列挙し、§3 機能カタログ内では「該当機能 → §5 参照」と明記して同じ根拠を 2 度書かない。

---

## 2. 提案レポート (`3_proposal.md`) の構造設計

`at-doc-writer` が以下の順序で `3_proposal.md` を作成する。各セクションが満たす受入条件 (AC) を併記する。

| § | セクション | 概要 | 対応 AC |
|---|-----------|------|---------|
| 0 | エグゼクティブサマリ | 結論 (Must トップ 5 + ロードマップ要旨) を 1 ページで | AC-9 |
| 1 | 本レポートの位置づけ | 目的・対象読者・前提・読み方 | AC-9 |
| 2 | VODAI 現状の棚卸し | 実装済み / 設計のみ / 型のみの 3 区分。`1_explore.md` を要約しレポート単独で読めるようにする | AC-1 |
| 3 | 競合ベンチマーク要約 | 5 カテゴリ (プロ / SNS / AI ネイティブ / ブラウザ / プログラマブル) ごとに取り込むべき機能根拠を 3〜5 行 | AC-2 |
| 4 | ギャップ分析 | (1) 無い / (2) 型のみ / (3) 設計のみ未配線、を機能 ID で一覧 | AC-3 |
| 5 | 機能カタログ (本論) | A〜L 12 カテゴリ × 各カード形式。最低 45 機能 | AC-3, AC-4, AC-5, AC-6, AC-7 |
| 6 | LLM / プリセットすみ分け原則 | 「いつコード生成・いつプリセット適用」の判断フロー | AC-5 |
| 7 | 嗜好メモリ連動マップ | 機能 ID × 嗜好キー対応表 | AC-6 |
| 8 | Remotion 実現性マトリクス | 機能 ID × (Remotion 標準 / プラグイン / FFmpeg 後処理 / 別エンジン / 困難) | AC-7 |
| 9 | ロードマップ案 | 短期 (1〜3 ヶ月) / 中期 (3〜6) / 長期 (6+) と既存 M1〜M3 対応 | AC-8 |
| 10 | 設計トレードオフメモ | Remotion 固定の代償、LLM vs プリセット、嗜好反映タイミング | AC-7 |
| 11 | リスクと未確定事項 | 性能 / 安全境界 / 層責務整合 / 判断材料の欠落 | AC-4, AC-9 |
| 12 | 用語集・参照リンク | 外部競合製品名 / Remotion API / 内部設計書 | AC-9 |

### 2.1 §5 機能カタログのスキーマ (Codex CXR-01 BLOCKER 対応)

機能ごとに「カード」を 1 枚作る。`### F-X-NN 機能名 [マイルストーン札]` 見出し + 直下に属性テーブル + 自然言語例の箇条書き。

**必須フィールド (Codex CXR-01 で追加)**:
- **VODAI 設計整合性**: `0_acceptance.md` AC-4 必須項目。(a) Remotion + LLM コード生成パイプラインとの相性、(b) チャット駆動 UX としての成立可能性、(c) 嗜好メモリへの寄与の有無、の最低 1 軸に必ず触れる。全 52 機能に空欄禁止で記載。
- **マイルストーン**: §6.0 で定義する `M1 / M2 / M3 / Backlog` のいずれか。Must 機能はさらに `P0 / P1` のフェーズ内優先度も併記 (例: `[M2/P0]`)。

```markdown
### F-A-01 J カット (オーディオ先行) [M3]

| 項目 | 値 |
|------|----|
| 機能 ID | F-A-01 |
| 概要 | 次クリップの音声を映像より先に開始する J 型編集 |
| Remotion 実現性 | R-Std (`<Audio>` の startFrom + `<Sequence>` ずらしで再現可能) |
| 既存資産活用 | — |
| 関連層 | F |
| 実装難易度 | M |
| 優先度 | Should |
| マイルストーン | M3 |
| VODAI 設計整合性 | Remotion `<Audio>` / `<Sequence>` の標準 API で完結。チャット指示「J カットにして」で `clip.audioOffset` を patch する codegen 軽量パスに乗る。嗜好メモリ寄与は薄い。 |
| 競合参考 | Premiere Pro / DaVinci Resolve の J/L カット |

**自然言語例**:
- 「ここを J カットにして」
- 「次の音だけ先に出して」
- 「シーン切替の前に BGM を先に流して」
```

各カテゴリ末尾に「**カテゴリ別サマリ表**」を置き、ID / 機能名 / 優先度 / 難易度 / Remotion 実現性 / マイルストーン を一覧化して読者がスキャン可能にする。

### 2.2 カテゴリ別 最低本数 (アドバイザー指摘 #2)

12 カテゴリ × 平均 4 機能 = 48 を目標とし、各カテゴリ **最低 3 本** を死守する。

| カテゴリ | 最低 | 目標 |
|---------|-----|-----|
| A. タイムライン / クリップ操作 | 4 | 5 |
| B. トランジション | 3 | 4 |
| C. クリップエフェクト / カラー | 4 | 5 |
| D. テキスト / 字幕 | 4 | 5 |
| E. 音声 / 音楽 | 4 | 5 |
| F. AI 自動編集 | 4 | 5 |
| G. ASR / 感情 / シーン解析活用 | 4 | 5 |
| H. プレビュー / プロキシ / レンダ高速化 | 3 | 4 |
| I. エクスポート / 共有 / SNS フォーマット | 3 | 4 |
| J. コラボ / バージョン管理 | 3 (主に Won't) | 3 |
| K. LLM 自然言語編集 UX | 3 | 4 |
| L. 編集嗜好メモリ連動 | 3 | 4 |
| **合計** | **42** | **53** |

本計画書では §3 で **53 機能** を列挙する (Codex CXR-03 で F-B-05 を新設したため、初版 52 から +1。内訳は §3.x 集計表参照)。

---

## 3. 機能カタログ (中核成果物)

すべての機能 ID は連番制。**優先度 / 難易度 / Remotion 実現性 / 既存資産 / 関連層 / マイルストーン / VODAI 設計整合性 / 競合参考** を必ず付ける (Codex CXR-01)。自然言語例は §1.4 の基準に従う。

> 表記凡例
> - **Remotion 実現性**: **R-Std** = Remotion 標準 / **R-Plg** = `@remotion/*` プラグイン / **Web-Audio** = Web Audio API 統合要 / **FFmpeg** = サーバ側 FFmpeg 後処理要 / **WebGL** = WebGL シェーダ統合要 / **困難** = 現実的に Remotion では困難
>   - Codex CXR-14 NICE 対応: 「レンダ表現」と「UI/ジョブ依存」の混在を避けるため、UI のみで完結する機能は `R-Std (UI のみ)` と明示。
> - **関連層**: F=frontend / B=backend / W=worker。**主従順で記載** (主担当が先)。Codex CXR-07 で「解析結果ベースの編集処理は Go backend が主、frontend は確認 + 適用」のルールを徹底する。
> - **難易度**: S (≦ 数日) / M (1〜3 週) / L (1 ヶ月+)
> - **既存資産**: ASR=`transcript.json` / Emo=`emotion.json` / Scene=`shots.json` / Silence=`silence.json` / Speaker=`pattern.json` / Events=`events.json` / Highlight=`highlights.json` / Pref=嗜好メモリ
> - **マイルストーン**: `M1 / M2 / M3 / Backlog` (§6.0 で定義)。Must は `[M*/P0]` または `[M*/P1]` でフェーズ内優先度併記。
> - **条件付き Must**: Worker 出力の前提が未確認のため Must 確定は §8.5 の事前確認項目を満たしたときのみ。満たさない場合は Should にダウングレード (Codex CXR-04 / CXR-11)。

---

### カテゴリ A: タイムライン / クリップ操作の強化

#### F-A-01 J / L カット (オーディオ先行 / 残し) [M3]

| 項目 | 値 |
|------|----|
| 概要 | 次クリップの音声を映像より先に出す (J) / 前クリップの音声を映像終了後も残す (L) |
| Remotion 実現性 | R-Std (`<Audio>` startFrom + `<Sequence>` のずらし) |
| 既存資産 | — |
| 関連層 | F |
| 難易度 | M |
| 優先度 | Should |
| マイルストーン | M3 |
| VODAI 設計整合性 | Remotion の `<Audio>` / `<Sequence>` API で完結。チャット「J カットにして」で `clip.audioOffset` (新設フィールド) を patch する codegen 軽量パスに乗る。嗜好メモリ寄与は薄い。 |
| 競合参考 | Premiere Pro / DaVinci Resolve / Final Cut Pro |

**自然言語例**: 「ここを J カットにして」「次の音だけ先に出して」「BGM を先行させて」

#### F-A-02 トラック単位ロック / ソロ / ミュート [M2/P0]

| 項目 | 値 |
|------|----|
| 概要 | トラックごとに編集ロック・ソロ再生・ミュートを切替 (50 トラック対応で必須) |
| Remotion 実現性 | R-Std (描画時 visible / volume 0 切替) |
| 既存資産 | — |
| 関連層 | F |
| 難易度 | S |
| 優先度 | **Must** |
| マイルストーン | M2 / P0 |
| VODAI 設計整合性 | `Track` 型 (frontend/.../types.ts) に `isMuted` / `isSolo` / `isLocked` を追加するだけで Remotion `<Sequence>` 描画分岐に乗る。UI 状態のみで嗜好メモリ寄与は薄い。LLM コード生成不要、純粋な GUI / patch。 |
| 競合参考 | DaVinci / Premiere の標準操作 |

**自然言語例**: 「2 トラック目をミュート」「BGM トラックだけ残して」「テキストトラックをロック」

#### F-A-03 ネスト (コンポジション / 入れ子シーケンス) [Backlog]

| 項目 | 値 |
|------|----|
| 概要 | 複数クリップを 1 つの仮想クリップにまとめ、別タイムラインで開いて編集 |
| Remotion 実現性 | R-Std (`<Sequence>` の入れ子で表現可能) |
| 既存資産 | — |
| 関連層 | F |
| 難易度 | L |
| 優先度 | Could |
| マイルストーン | Backlog |
| VODAI 設計整合性 | Remotion の入れ子 `<Sequence>` を生成する codegen を要する。チャット駆動には適すが UX 複雑化のため Could。嗜好メモリ寄与なし。 |
| 競合参考 | Premiere Pro Nested Sequences / FCP Compound Clips |

**自然言語例**: 「この 5 クリップを 1 個にまとめて」「冒頭シーンをネスト化」

#### F-A-04 マーカー / チャプター [M3]

| 項目 | 値 |
|------|----|
| 概要 | タイムラインに色付きマーカーを打ち、コメント / チャプターとして利用 |
| Remotion 実現性 | R-Std (UI のみ、レンダ出力に影響なし。チャプター書き出し時に活用) |
| 既存資産 | Highlight (ハイライト区間を自動マーカー化) |
| 関連層 | F |
| 難易度 | S |
| 優先度 | Should |
| マイルストーン | M3 |
| VODAI 設計整合性 | UI 状態のみで Remotion レンダに影響なし。Highlight 由来の自動マーカー化は backend (Go) が `highlights.json` を読み markers JSON を返す形が層責務に合う。 |
| 競合参考 | Premiere Pro / YouTube チャプター対応 |

**自然言語例**: 「ここに赤マーカー」「30 秒ごとにチャプター打って」

#### F-A-05 タイムリマップ / 可変速度 (キーフレーム) [Backlog]

| 項目 | 値 |
|------|----|
| 概要 | クリップ内で速度を時間軸に沿って可変させる (スローモーション → 通常速度のランプ等) |
| Remotion 実現性 | R-Std (`playbackRate` を `interpolate` でフレーム毎に切替) |
| 既存資産 | — |
| 関連層 | F |
| 難易度 | L |
| 優先度 | Could |
| マイルストーン | Backlog |
| VODAI 設計整合性 | Remotion `interpolate` で表現可能だが、既存の固定 `clip.speed` フィールドとの共存設計が必要 (§8.4 未確定事項参照)。チャット駆動には複雑、嗜好メモリ寄与なし。 |
| 競合参考 | DaVinci Resolve Speed Curves / FCP Speed Ramps |

**自然言語例**: 「このシーン途中からスローに」「中央 2 秒だけ 0.3 倍速」

---

### カテゴリ A サマリ

| ID | 機能名 | 優先度 | 難易度 | Remotion | マイルストーン |
|----|--------|-------|-------|----------|---------------|
| F-A-01 | J / L カット | Should | M | R-Std | M3 |
| F-A-02 | トラック ロック/ソロ/ミュート | **Must** | S | R-Std | M2/P0 |
| F-A-03 | ネスト (入れ子シーケンス) | Could | L | R-Std | Backlog |
| F-A-04 | マーカー / チャプター | Should | S | R-Std | M3 |
| F-A-05 | タイムリマップ | Could | L | R-Std | Backlog |

---

### カテゴリ B: トランジション

> §5 ギャップ分析の「型あり描画なし」群を Must で回収する。

#### F-B-01 既存型トランジションの描画実装 [M2/P1]

| 項目 | 値 |
|------|----|
| 概要 | `types.ts` で定義済みの 5 種 (cross-dissolve / fade-black / fade-white / wipe-left / wipe-right) を `ClipSequence` 内で描画 |
| Remotion 実現性 | R-Plg (`@remotion/transitions` の `<TransitionSeries>` 採用 + 構造調整) |
| 既存資産 | — |
| 関連層 | F |
| 難易度 | **L** (Codex CXR-05 で M→L 再評価) |
| 優先度 | **Must** |
| マイルストーン | M2 / P1 |
| 備考 | `@remotion/transitions` の `<TransitionSeries>` は**単一 Series 子要素を前提**とするため、現行の「マルチトラック (最大 50) × 1 クリップ = 1 `<Sequence>`」構造に直接嵌まらない。マルチトラック構造との接続方式 (各トラック毎に `TransitionSeries` を内包させる / `Composition` を再設計する) は要設計。§8.6 未確定事項参照。 |
| VODAI 設計整合性 | Remotion 標準プラグインで実現可能だが構造再設計を伴う。チャット「ディゾルブにして」で `clip.transition` を patch する codegen 軽量パスに乗る。嗜好メモリ寄与あり (`tempo.transition` キー)。 |
| 競合参考 | 全競合の標準機能 |

**自然言語例**: 「クロスディゾルブ 0.5 秒で繋いで」「黒フェードで切り替え」「全部の繋ぎ目をディゾルブに」

#### F-B-02 追加トランジション (Slide / Push / Zoom / Iris) [M3]

| 項目 | 値 |
|------|----|
| 概要 | `@remotion/transitions` がデフォルト提供する slide / fade / wipe / clock-wipe / iris 等を全網羅 |
| Remotion 実現性 | R-Plg |
| 既存資産 | — |
| 関連層 | F |
| 難易度 | M |
| 優先度 | Should |
| マイルストーン | M3 |
| VODAI 設計整合性 | F-B-01 で確立した構造の上に種類を増やすだけ。チャット「アイリスで」で `clip.transition.type` を patch。嗜好メモリ寄与あり (`tempo.transition`)。 |
| 競合参考 | CapCut / Adobe Express の豊富なトランジション集 |

**自然言語例**: 「スライドで右から入れて」「アイリスで閉じて」

#### F-B-03 トランジション デュレーション GUI 編集 (両端ドラッグ) [M2/P0]

| 項目 | 値 |
|------|----|
| 概要 | クリップ境界の中央にトランジションハンドルを表示し、両側にドラッグで長さ調整 |
| Remotion 実現性 | R-Std (UI のみ) |
| 既存資産 | — |
| 関連層 | F |
| 難易度 | S |
| 優先度 | **Must** |
| マイルストーン | M2 / P0 |
| VODAI 設計整合性 | UI のみで Remotion レンダ実装に依存しない (F-B-01 後でも先でも独立に実装可)。チャット「もう少し長く」で `clip.transition.duration` を patch。嗜好メモリ寄与あり。 |
| 競合参考 | DaVinci / Premiere の境界ドラッグ |

**代表 GUI 操作**: クリップ境界中央のハンドルをマウスでドラッグして長さを連続調整。両側にスナップポイントを提供。

**自然言語例**: 「トランジションをもう少し長く」「全部 1 秒に揃えて」

#### F-B-04 トランジション プリセット集 (LLM 生成テンプレ) [Backlog]

| 項目 | 値 |
|------|----|
| 概要 | 「映画風」「Vlog 風」「広告風」など、複数トランジション + テキストアニメを束ねたプリセット |
| Remotion 実現性 | R-Std |
| 既存資産 | Pref (好みのジャンルに応じて出し分け) |
| 関連層 | B, F |
| 難易度 | M |
| 優先度 | Could |
| マイルストーン | Backlog |
| VODAI 設計整合性 | Pref の `general.style` キーに連動するプリセット集合。Go backend がプリセット定義を保持し、frontend は選択 UI のみ。嗜好メモリ寄与大。 |
| 競合参考 | CapCut / VLLO のテーマプリセット |

**自然言語例**: 「Vlog っぽい繋ぎ方にして」「映画風のフェードで」

#### F-B-05 映像フェードイン / フェードアウト (TimelineClip.fadeIn/fadeOut 描画) [M2/P0]

> **Codex CXR-03 対応で新設**。`types.ts` に `fadeIn?: number` / `fadeOut?: number` (秒) が存在し、`timeline-clip.tsx` ではタイムライン UI 上のフェード帯を描画しているが、`clip-sequence.tsx` (Remotion Player 側) では描画されていない (`1_explore.md` §7-A 半実装群)。

| 項目 | 値 |
|------|----|
| 概要 | クリップ単位の映像不透明度フェード (opacity 0→1 / 1→0) を Remotion Player 描画に反映 |
| Remotion 実現性 | R-Std (`interpolate(frame, [0, fadeInFrames], [0, 1])` を `<Sequence>` 内の opacity に渡す) |
| 既存資産 | — |
| 関連層 | F |
| 難易度 | S |
| 優先度 | **Must** |
| マイルストーン | M2 / P0 |
| VODAI 設計整合性 | 既存型 `TimelineClip.fadeIn/fadeOut` が指す値の実体を映像不透明度として明確化、Player 描画を追加するだけ。LLM コード生成不要、UI が秒数を更新すれば即反映。F-E-05 (音量フェード) とは別系統。 |
| 競合参考 | 全競合の標準機能 (CapCut / Premiere / DaVinci) |

**自然言語例**: 「冒頭 1 秒フェードイン」「ラスト 2 秒で消えて」「全部にフェードかけて」

---

### カテゴリ B サマリ

| ID | 機能名 | 優先度 | 難易度 | Remotion | マイルストーン |
|----|--------|-------|-------|----------|---------------|
| F-B-01 | 既存 5 種トランジション描画実装 | **Must** | **L** | R-Plg | M2/P1 |
| F-B-02 | 追加トランジション集 | Should | M | R-Plg | M3 |
| F-B-03 | デュレーション GUI 編集 | **Must** | S | R-Std | M2/P0 |
| F-B-04 | トランジション プリセット集 | Could | M | R-Std | Backlog |
| F-B-05 | 映像フェード描画 (半実装回収) | **Must** | S | R-Std | M2/P0 |

---

### カテゴリ C: クリップエフェクト / カラー / フィルタ

> §5 ギャップ分析「型あり描画なし」の `ClipEffects` (brightness/contrast/saturation/hue/blur/opacity) を Must で回収。

#### F-C-01 既存型 ClipEffects の描画実装 [M2/P0]

| 項目 | 値 |
|------|----|
| 概要 | `types.ts` の `ClipEffects` 6 種 (brightness / contrast / saturation / hue / blur / opacity) を CSS `filter` プロパティで `clip-sequence.tsx` に描画する |
| Remotion 実現性 | R-Std (CSS filter は OffthreadVideo / Img に直接適用可能、SSR でも同一表現) |
| 既存資産 | — |
| 関連層 | F |
| 難易度 | S |
| 優先度 | **Must** |
| マイルストーン | M2 / P0 |
| VODAI 設計整合性 | 「型あり描画なし」半実装の最重要回収。LLM コード生成と GUI 経路のパリティ問題 (`1_explore.md` §7-C) を解消する。チャット「明るく」で `clip.effects.brightness` を patch。嗜好メモリ寄与あり (`color.tone`)。 |
| 競合参考 | 全競合 |

**自然言語例**: 「明るく」「彩度を上げて」「全部少しぼかして」

#### F-C-02 LUT / カラーグレード プリセット [M3]

| 項目 | 値 |
|------|----|
| 概要 | フィルム調 / シネマ / Vlog 明るめ / モノクロ等の LUT プリセット (CSS フィルタの合成ベース) |
| Remotion 実現性 | R-Std (filter chain) / 厳密 LUT は WebGL 拡張要 |
| 既存資産 | Pref (好みの色味を学習) |
| 関連層 | F |
| 難易度 | M |
| 優先度 | Should |
| マイルストーン | M3 |
| VODAI 設計整合性 | F-C-01 上に複数 filter を組み合わせて事前定義プリセット化。チャット「シネマっぽく」で プリセット選択。嗜好メモリ `color.palette` / `color.tone` 寄与大。 |
| 競合参考 | DaVinci Color Page (Cleanup) / CapCut Filter |

**自然言語例**: 「シネマっぽい色味で」「モノクロにして」「Vlog 風で明るく」

#### F-C-03 個別カラーホイール (リフト / ガンマ / ゲイン) [Backlog]

| 項目 | 値 |
|------|----|
| 概要 | プロ向けの 3 way カラーグレーディング (シャドウ / ミッド / ハイライトを HSL で個別調整) |
| Remotion 実現性 | 困難 (WebGL シェーダで自前実装要) |
| 既存資産 | — |
| 関連層 | F |
| 難易度 | L |
| 優先度 | **Won't (このフェーズ)** — 理由: 個人非エンジニアユーザーには過剰、WebGL 統合が重い |
| マイルストーン | Backlog (Won't) |
| VODAI 設計整合性 | Remotion 標準では困難で WebGL シェーダ統合を伴う。非エンジニアの自然言語編集に馴染まず、嗜好メモリ寄与も小さい。チャット駆動 UX に乗らないため Won't。 |
| 競合参考 | DaVinci Resolve Color Page |

**自然言語例**: なし (GUI 必須機能、Won't のため割愛)

#### F-C-04 マスキング / クロップ (キーフレーム対応) [M3]

| 項目 | 値 |
|------|----|
| 概要 | クリップの一部だけを表示するクロップ矩形 / 楕円マスク |
| Remotion 実現性 | R-Std (CSS clip-path) |
| 既存資産 | — |
| 関連層 | F |
| 難易度 | M |
| 優先度 | Should |
| マイルストーン | M3 |
| VODAI 設計整合性 | CSS clip-path で Remotion + SSR 両方で再現可能。チャット「丸く切り抜いて」で `clip.mask` を patch。嗜好メモリ寄与は小。 |
| 競合参考 | CapCut Mask / Premiere Crop |

**自然言語例**: 「左半分だけ表示」「丸く切り抜いて」

#### F-C-05 グリーンバック / クロマキー [Backlog]

| 項目 | 値 |
|------|----|
| 概要 | 緑背景を透過させて別映像と合成 |
| Remotion 実現性 | WebGL 拡張要 (Remotion 標準には無く、シェーダ自作 or 別ライブラリ) |
| 既存資産 | — |
| 関連層 | F |
| 難易度 | L |
| 優先度 | Could |
| マイルストーン | Backlog |
| VODAI 設計整合性 | WebGL シェーダ統合が必須で Remotion 標準を外れる。チャット駆動には可だが実装重く嗜好寄与なし。 |
| 競合参考 | OBS / Premiere Ultra Key |

**自然言語例**: 「緑背景を抜いて」「クロマキーで合成」

---

### カテゴリ C サマリ

| ID | 機能名 | 優先度 | 難易度 | Remotion | マイルストーン |
|----|--------|-------|-------|----------|---------------|
| F-C-01 | ClipEffects 6 種 描画実装 | **Must** | S | R-Std | M2/P0 |
| F-C-02 | LUT / カラーグレードプリセット | Should | M | R-Std | M3 |
| F-C-03 | カラーホイール (3 way) | **Won't** | L | 困難 | Backlog |
| F-C-04 | マスキング / クロップ | Should | M | R-Std | M3 |
| F-C-05 | クロマキー | Could | L | WebGL | Backlog |

---

### カテゴリ D: テキスト / 字幕 / キャプション

#### F-D-01 自動字幕生成 (ASR から) [M2/P1]

| 項目 | 値 |
|------|----|
| 概要 | `transcript.json` を読み、発話区間ごとに `textOverlay` クリップを自動生成 |
| Remotion 実現性 | R-Std (既存の TextOverlay スキーマで完結) |
| 既存資産 | **ASR (transcript.json)** |
| 関連層 | **B, F** (Codex CXR-07 対応: Go backend が transcript を読み textOverlay 配列を patch plan で返却、frontend は確認 + 適用 + Undo) |
| 難易度 | M |
| 優先度 | **Must** |
| マイルストーン | M2 / P1 |
| VODAI 設計整合性 | Go backend が `transcript.json` を読み TextOverlay 配列を JSON patch plan として返す。frontend は確認 UI と一括適用 + Undo に専念 (frontend = 描画/入力/UI 状態 + CRUD 原則)。嗜好メモリ `subtitle.*` 寄与大。 |
| 競合参考 | Descript / CapCut Auto Captions / Captions |

**自然言語例**: 「字幕を全部入れて」「話している間だけテロップ出して」

#### F-D-02 カラオケ風単語ハイライト (Word-level highlight) [M3]

| 項目 | 値 |
|------|----|
| 概要 | ASR の単語タイムスタンプを使って、現在発話中の単語だけ色やサイズを変える |
| Remotion 実現性 | R-Std (`useCurrentFrame` + 単語配列で描画) |
| 既存資産 | ASR (**word-level timestamp が前提 — §8.5 事前確認項目**) |
| 関連層 | F |
| 難易度 | M |
| 優先度 | Should (Voxtral transcript の word-level timestamp 仕様確認後に確定。Codex CXR-11 対応) |
| マイルストーン | M3 |
| VODAI 設計整合性 | Voxtral の出力スキーマに word-level timestamp が含まれることを前提とする。確認できなければ文単位ハイライトに縮退。Remotion + チャット駆動で完結、嗜好メモリ `subtitle.style` 寄与あり。 |
| 競合参考 | Captions / Opus Clip / VEED |

**自然言語例**: 「カラオケみたいに単語ごとに光らせて」「話している単語を黄色く」

#### F-D-03 字幕スタイルプリセット拡充 (TikTok / YouTube Shorts 風) [M2/P0]

| 項目 | 値 |
|------|----|
| 概要 | 現状 7 種の `TextPreset` を 20+ 種に拡充。トレンド系 (TikTok 風 / Shorts 風 / Podcast 風) |
| Remotion 実現性 | R-Std |
| 既存資産 | Pref |
| 関連層 | F |
| 難易度 | S |
| 優先度 | **Must** |
| マイルストーン | M2 / P0 |
| VODAI 設計整合性 | 既存 `panel-presets.tsx` の `TextPreset` 配列を追加するだけで Remotion + LLM + GUI に同時反映。チャット「TikTok 風」でプリセット名指定。嗜好メモリ `subtitle.font_family` / `subtitle.color` 寄与大。 |
| 競合参考 | CapCut / Captions のスタイル選択 UI |

**自然言語例**: 「TikTok 風のテロップで」「ポッドキャスト風の字幕に」

#### F-D-04 字幕の一括スタイル変更 [M2/P0]

| 項目 | 値 |
|------|----|
| 概要 | プロジェクト内の全字幕クリップを一括でフォント / 色 / 位置変更 |
| Remotion 実現性 | R-Std (UI + 一括 patch) |
| 既存資産 | Pref |
| 関連層 | F |
| 難易度 | S |
| 優先度 | **Must** |
| マイルストーン | M2 / P0 |
| VODAI 設計整合性 | 既存タイムライン state を patch するだけ。Remotion 標準。嗜好メモリ `subtitle.font_family` / `subtitle.color` を一括書き換えする UX も同居可能。 |
| 競合参考 | DaVinci Subtitle / Premiere Captions Workspace |

**自然言語例**: 「全部の字幕を Noto Sans に」「字幕を全部下に寄せて」

#### F-D-05 字幕誤認識の修正 UI (発話テキスト編集) [M3]

| 項目 | 値 |
|------|----|
| 概要 | 自動生成字幕を Descript ライクに文章単位で編集、クリップに反映 |
| Remotion 実現性 | R-Std (UI 連動) |
| 既存資産 | ASR |
| 関連層 | F |
| 難易度 | M |
| 優先度 | Should |
| マイルストーン | M3 |
| VODAI 設計整合性 | 文字起こしパネル (F-G-01) と連動。タイムラインの textOverlay クリップを inline 編集する UI。Remotion 描画は state 反映で即時。 |
| 競合参考 | Descript の Edit by Text |

**自然言語例**: 「『えーと』を全部消して」「『です』を『だよ』に直して」

---

### カテゴリ D サマリ

| ID | 機能名 | 優先度 | 難易度 | Remotion | マイルストーン |
|----|--------|-------|-------|----------|---------------|
| F-D-01 | 自動字幕生成 | **Must** | M | R-Std | M2/P1 |
| F-D-02 | カラオケ風単語ハイライト | Should (条件付き) | M | R-Std | M3 |
| F-D-03 | 字幕スタイルプリセット拡充 | **Must** | S | R-Std | M2/P0 |
| F-D-04 | 字幕の一括スタイル変更 | **Must** | S | R-Std | M2/P0 |
| F-D-05 | 字幕誤認識の修正 UI | Should | M | R-Std | M3 |

---

### カテゴリ E: 音声 / 音楽

#### F-E-01 オーディオダッキング (BGM 自動下げ) [M2/P1]

| 項目 | 値 |
|------|----|
| 概要 | ASR / silence.json から話声区間を検出し、BGM 音量を自動で下げる (例 -12dB) |
| Remotion 実現性 | R-Std (`<Audio>` の `volume` をフレーム関数で渡し interpolate。inputProps に volume envelope を保持して SSR でも同一表現) |
| 既存資産 | **ASR, Silence** |
| 関連層 | **B, F** (Codex CXR-07: Go backend が `transcript.json` / `silence.json` を読み volume envelope を patch plan で返却、frontend は確認 + 適用) |
| 難易度 | M |
| 優先度 | **Must** |
| マイルストーン | M2 / P1 |
| VODAI 設計整合性 | Go backend が解析結果から envelope JSON を生成。frontend は `<Audio>` の `volume={(f)=>envelope(f)}` で SSR・プレビューの一致を保証。inputProps として保持 (`docs/design/product-design.md` のプレビュー = SSR 同一性方針)。嗜好メモリ `audio.bgm_volume` 寄与あり。 |
| 競合参考 | **Premiere Auto Ducking / Adobe Audition Auto Ducking** (Codex CXR-08: Descript Studio Sound はノイズリダクション系のため F-E-03 へ移動) |

**自然言語例**: 「BGM 喋ってる時は下げて」「ダッキングで」「話してない時だけ BGM 大きく」

#### F-E-02 音量ノーマライズ (LUFS ターゲット) [M2/P1]

| 項目 | 値 |
|------|----|
| 概要 | クリップごとの音量を -14 LUFS (YouTube 推奨) 等に揃える |
| Remotion 実現性 | FFmpeg (`loudnorm` フィルタ) — エクスポート時にサーバ側で適用 |
| 既存資産 | — |
| 関連層 | B (Render Worker) |
| 難易度 | M |
| 優先度 | **Must** |
| マイルストーン | M2 / P1 |
| VODAI 設計整合性 | Go の Render Worker (`cmd/renderworker`) で FFmpeg `loudnorm` を 2-pass 実行。frontend はターゲット LUFS 設定 UI のみ。Remotion プレビューには反映されない (エクスポート時のみ) ことを UX で明示する。嗜好メモリ寄与なし。 |
| 競合参考 | Adobe Audition Match Loudness / Premiere LUFS Match |

**自然言語例**: 「音量を YouTube 用に揃えて」「ラウドネス調整」

#### F-E-03 ノイズリダクション [M3]

| 項目 | 値 |
|------|----|
| 概要 | 環境ノイズ / ハム / リバーブを除去する音声処理 |
| Remotion 実現性 | FFmpeg (`afftdn`, `arnndn`) + Worker での前処理 |
| 既存資産 | — |
| 関連層 | W |
| 難易度 | L |
| 優先度 | Should |
| マイルストーン | M3 |
| VODAI 設計整合性 | Python Worker が `arnndn` モデルで前処理し、結果音声を MinIO に置き換え保存 (層責務に合致)。Remotion はそのまま再生するだけ。嗜好メモリ寄与なし。 |
| 競合参考 | **Descript Studio Sound** (Codex CXR-08 で F-E-01 から移動: Studio Sound はノイズ・リバーブ低減が本領) **/ Adobe Enhance Speech** |

**自然言語例**: 「ノイズを消して」「声をクリアに」「エアコン音を消して」

#### F-E-04 BGM 自動選定 (シーンの感情に合わせて) [Backlog]

| 項目 | 値 |
|------|----|
| 概要 | `emotion.json` の感情曲線に合わせて、ライブラリから適切な BGM を提案 |
| Remotion 実現性 | R-Std (選定後は通常の `<Audio>`) |
| 既存資産 | **Emo, Scene, Pref** |
| 関連層 | B, F |
| 難易度 | L |
| 優先度 | Could |
| マイルストーン | Backlog |
| VODAI 設計整合性 | Go backend が emotion 曲線とライブラリメタデータをマッチングし候補リストを返す。frontend は選択 UI のみ。嗜好メモリ `general.style` で個人化。 |
| 競合参考 | Premiere Pro Essential Sound / Soundraw / Mubert |

**自然言語例**: 「合う BGM 提案して」「明るい曲入れて」「シーンに合わせて自動で BGM」

#### F-E-05 音量エンベロープ (ボリュームのフェード / キーフレーム) [M3]

| 項目 | 値 |
|------|----|
| 概要 | クリップ内で時間軸に沿った音量変化 (任意キーフレーム)。F-B-05 (映像フェード) とは独立した音声側エンベロープ |
| Remotion 実現性 | R-Std (`volume` を関数で渡せる) |
| 既存資産 | — |
| 関連層 | F |
| 難易度 | M |
| 優先度 | Should |
| マイルストーン | M3 |
| VODAI 設計整合性 | Remotion の `<Audio volume={(f)=>...}>` で SSR・プレビュー一致。inputProps として envelope を持つ。チャット「最後 3 秒でフェードアウト」で envelope を patch。嗜好メモリ寄与は小。 |
| 競合参考 | DaVinci Fairlight / Audacity エンベロープ |

**自然言語例**: 「BGM を最後 3 秒でフェードアウト」「冒頭は小さく入って」

---

### カテゴリ E サマリ

| ID | 機能名 | 優先度 | 難易度 | Remotion | マイルストーン |
|----|--------|-------|-------|----------|---------------|
| F-E-01 | オーディオダッキング | **Must** | M | R-Std | M2/P1 |
| F-E-02 | 音量ノーマライズ (LUFS) | **Must** | M | FFmpeg | M2/P1 |
| F-E-03 | ノイズリダクション | Should | L | FFmpeg | M3 |
| F-E-04 | BGM 自動選定 | Could | L | R-Std | Backlog |
| F-E-05 | 音量エンベロープ | Should | M | R-Std | M3 |

---

### カテゴリ F: AI 自動編集

#### F-F-01 無音圧縮 (silence trim) [M2/P1]

| 項目 | 値 |
|------|----|
| 概要 | `silence.json` から無音区間を検出し、自動で詰める / カット |
| Remotion 実現性 | R-Std (タイムライン操作のみ) |
| 既存資産 | **Silence** |
| 関連層 | **B, F** (Codex CXR-07 対応: **Go backend が `silence.json` を読み「削除すべきクリップ範囲」を patch plan として JSON で返す**。frontend は確認ダイアログ + 一括適用 + Undo に専念。解析自体は worker / 状態遷移は backend / UI は frontend という三層責務を厳守) |
| 難易度 | M |
| 優先度 | **Must** |
| マイルストーン | M2 / P1 |
| VODAI 設計整合性 | 決定的処理のため LLM は通さない (§7.2 すみ分け原則)。Go backend で patch plan を生成し、frontend は確認 + CRUD 適用に限定。嗜好メモリ `tempo.silence_threshold` 寄与あり。 |
| 競合参考 | Descript / Opus Clip / CapCut |

**自然言語例**: 「無音を全部詰めて」「沈黙カット」「無音 1 秒以上を削除」

#### F-F-02 ジャンプカット除去 / フィラーワード削除 [M2/P1]

| 項目 | 値 |
|------|----|
| 概要 | ASR から「えーと」「あの」「うーん」等を検出して削除 |
| Remotion 実現性 | R-Std |
| 既存資産 | **ASR (Voxtral transcript にフィラー語が保持される前提 — §8.5 事前確認項目)** |
| 関連層 | **B, F** (Codex CXR-07: Go backend が `transcript.json` を読み、フィラー語に該当する単語タイムスタンプから削除区間 patch plan を生成。frontend は確認 + 一括適用) |
| 難易度 | M |
| 優先度 | **条件付き Must** (Codex CXR-04 対応: Voxtral transcript がフィラー語を保持しているか **§8.5** で事前確認。保持していなければ Should へダウングレード) |
| マイルストーン | M2 / P1 |
| VODAI 設計整合性 | 決定的処理のため LLM 不使用。Go backend が patch plan を返し、frontend は確認 UI と CRUD 適用に限定。嗜好メモリ `tempo.filler_removal` 寄与あり (個人差大)。 |
| 競合参考 | Descript Filler Word Removal |

**自然言語例**: 「えーとを全部消して」「フィラーワード削除」「『あの』を消して」

#### F-F-03 ハイライト自動切り出し (盛り上がりベース) [M2/P1]

| 項目 | 値 |
|------|----|
| 概要 | `highlights.json` から盛り上がり区間を選び、ショート動画 (30 / 60 秒) 候補を生成 |
| Remotion 実現性 | R-Std |
| 既存資産 | **Highlight, Emo** |
| 関連層 | **B, F** (Go backend が `highlights.json` から候補区間を選定し新規プロジェクト案 / クリップ patch plan を返却。frontend は候補プレビュー + 採用 UI) |
| 難易度 | M |
| 優先度 | **Must** |
| マイルストーン | M2 / P1 |
| VODAI 設計整合性 | Go backend が決定的アルゴリズムで候補生成、frontend は確認 + CRUD 適用。嗜好メモリ `tempo.pace` / `general.style` で個人化候補ランキングが Phase 9 で可能。 |
| 競合参考 | Opus Clip / Vidyo.ai / Pictory |

**自然言語例**: 「ハイライトだけで 30 秒にして」「盛り上がる部分だけ抜き出して」

#### F-F-04 自動シーン分割 (シーンチェンジで自動カット) [M2/P0]

| 項目 | 値 |
|------|----|
| 概要 | `shots.json` のシーンチェンジで自動的にクリップを分割 |
| Remotion 実現性 | R-Std |
| 既存資産 | **Scene** |
| 関連層 | **B, F** (Go backend が `shots.json` を読み split timestamps を patch plan で返却、frontend は確認 + 一括 `splitClip` 適用) |
| 難易度 | S |
| 優先度 | **Must** |
| マイルストーン | M2 / P0 |
| VODAI 設計整合性 | 既存 `splitClip` ハンドラを backend が指示するシーン境界で連続実行。LLM 不使用、決定的処理。嗜好メモリ寄与は小。 |
| 競合参考 | DaVinci Resolve Scene Cut Detection / Premiere Pro Scene Edit Detection |

**自然言語例**: 「シーンごとに分割」「カット点を自動検出」

#### F-F-05 ワンクリック自動編集 (素材投入 → ドラフト生成) [M3]

| 項目 | 値 |
|------|----|
| 概要 | 動画 1 本を投入するだけで「無音圧縮 + シーン分割 + 字幕 + BGM + ダッキング」を一括適用 |
| Remotion 実現性 | R-Std (上記機能の組合せ) |
| 既存資産 | **ASR, Silence, Scene, Emo, Pref** 全活用 |
| 関連層 | B, F |
| 難易度 | L |
| 優先度 | Should |
| マイルストーン | M3 |
| VODAI 設計整合性 | F-F-01〜04 + F-D-01 + F-E-01 を Go backend で連結実行し、最終 patch plan を frontend に返す。VODAI のビジョン (素材投入 → 自動ドラフト → 微調整) の核心。嗜好メモリ寄与最大 (F-L-04 と連動)。 |
| 競合参考 | Opus Clip / Veed Magic / Descript Quick Edit |

**自然言語例**: 「いい感じに編集して」「ドラフト作って」「全部おまかせ」

---

### カテゴリ F サマリ

| ID | 機能名 | 優先度 | 難易度 | Remotion | マイルストーン |
|----|--------|-------|-------|----------|---------------|
| F-F-01 | 無音圧縮 | **Must** | M | R-Std | M2/P1 |
| F-F-02 | フィラーワード削除 | **Must (条件付き)** | M | R-Std | M2/P1 |
| F-F-03 | ハイライト自動切り出し | **Must** | M | R-Std | M2/P1 |
| F-F-04 | 自動シーン分割 | **Must** | S | R-Std | M2/P0 |
| F-F-05 | ワンクリック自動編集 | Should | L | R-Std | M3 |

---

### カテゴリ G: ASR / 感情 / シーン解析を活かした機能

> §5 ギャップ分析「設計はあるが UI 未配線」群を Must で回収する。

#### F-G-01 文字起こしパネル (ASR ファイル UI 接続) [M2/P0]

| 項目 | 値 |
|------|----|
| 概要 | `transcript.json` を読み、エディタ右パネルにタイムコード付きで表示。クリックで再生位置ジャンプ |
| Remotion 実現性 | R-Std (UI のみ) |
| 既存資産 | **ASR** |
| 関連層 | F (既存 `analyze-api.ts` を拡張、CRUD として transcript を取得して表示するのみ。frontend 層責務に合致) |
| 難易度 | S |
| 優先度 | **Must** |
| マイルストーン | M2 / P0 |
| VODAI 設計整合性 | UI のみで状態遷移なし。frontend = 描画 / 入力 / UI 状態 + CRUD 原則に完全合致。後続の F-D-01 / F-D-05 / F-F-02 への入り口となる中核機能。 |
| 競合参考 | Descript / Premiere Text-Based Editing |

**自然言語例**: 「文字起こし見せて」「『〇〇』って言った部分にジャンプ」

#### F-G-02 感情ヒートマップ (タイムライン上に感情曲線表示) [M3]

| 項目 | 値 |
|------|----|
| 概要 | `emotion.json` (AVD) の Arousal / Valence を色付き帯でタイムライン上に重ね描画 |
| Remotion 実現性 | R-Std (UI のみ) |
| 既存資産 | **Emo** |
| 関連層 | F |
| 難易度 | S |
| 優先度 | Should |
| マイルストーン | M3 |
| VODAI 設計整合性 | UI のみ。既存のハイライト可視化レーンを拡張する形で実装可能。frontend 層責務に合致。 |
| 競合参考 | **Descript Emotion Analysis** (Codex CXR-08: Adobe Auto Reframe は構図追従機能で感情分析の代表例ではない) **/ Submagic の感情ベース字幕** |

**自然言語例**: 「感情曲線を見せて」「楽しそうな部分を教えて」

#### F-G-03 シーン サムネイル一覧 (Storyboard 復活) [M2/P0]

| 項目 | 値 |
|------|----|
| 概要 | `shots.json` のシーン毎にサムネイルを並べ、ドラッグで並び替え可能なストーリーボード UI。`_initialStoryboard` の FIXME を解消 |
| Remotion 実現性 | R-Std (UI のみ) |
| 既存資産 | **Scene** |
| 関連層 | F |
| 難易度 | M |
| 優先度 | **Must** |
| マイルストーン | M2 / P0 |
| VODAI 設計整合性 | 既存の `use-timeline-state.ts` で `_initialStoryboard` として放置されている FIXME を解消。Scene 並び替え結果をタイムラインに反映。frontend のみ。 |
| 競合参考 | **iMovie Storyboards** (Codex CXR-08: FCP Storyboard / Premiere Story Mode は正式名称として怪しいので差し替え) **/ Premiere Pro Scene Edit Detection ベースの並び替え UI** |

**代表 GUI 操作**: シーンサムネイルを横並びで表示し、ドラッグ&ドロップで並び替え。並び替え結果がタイムラインに即時反映される。

**自然言語例**: 「ストーリーボード出して」「シーン一覧」「シーン並び替えたい」

#### F-G-04 話者ごと色分け表示 (Speaker パネル) [M3]

| 項目 | 値 |
|------|----|
| 概要 | `pattern.json` の話者推定を使って、文字起こしを話者ごとに色分け |
| Remotion 実現性 | R-Std (UI のみ) |
| 既存資産 | **Speaker** |
| 関連層 | F |
| 難易度 | S |
| 優先度 | Should |
| マイルストーン | M3 |
| VODAI 設計整合性 | F-G-01 文字起こしパネルの拡張。frontend のみで完結。 |
| 競合参考 | Descript Speaker Detection / Otter.ai |

**自然言語例**: 「話者ごとに色分け」「A さんの話だけ抽出」

#### F-G-05 イベントリスト (話者変化 / 沈黙ジャンプ / 感情ピーク) [M3]

| 項目 | 値 |
|------|----|
| 概要 | `events.json` と `silence.json` を統合してイベントリストを表示、クリックでジャンプ |
| Remotion 実現性 | R-Std (UI のみ) |
| 既存資産 | **Events, Silence** (events.json が「笑い」「拍手」を含むかは未確認 — §8.5 事前確認項目) |
| 関連層 | F |
| 難易度 | S |
| 優先度 | Should (Codex CXR-11 対応: events.json の中身を §8.5 で事前確認。話者変化のみであれば「話者変化リスト」に名称変更) |
| マイルストーン | M3 |
| VODAI 設計整合性 | F-G-01 ASR パネルと同居する補助 UI。frontend のみ。 |
| 競合参考 | Descript Highlight Events / Auphonic Auto Marker |

**自然言語例**: 「話者変化リスト」「沈黙ジャンプして」「次のイベントへ」

---

### カテゴリ G サマリ

| ID | 機能名 | 優先度 | 難易度 | Remotion | マイルストーン |
|----|--------|-------|-------|----------|---------------|
| F-G-01 | 文字起こしパネル | **Must** | S | R-Std | M2/P0 |
| F-G-02 | 感情ヒートマップ | Should | S | R-Std | M3 |
| F-G-03 | シーン Storyboard | **Must** | M | R-Std | M2/P0 |
| F-G-04 | 話者色分け | Should | S | R-Std | M3 |
| F-G-05 | イベントリスト | Should (条件付き) | S | R-Std | M3 |

---

### カテゴリ H: プレビュー / プロキシ / レンダリング高速化

#### F-H-01 プロキシ生成 (低解像度プレビュー) [M3]

| 項目 | 値 |
|------|----|
| 概要 | 4K 素材から 720p プロキシを自動生成。`OffthreadVideo` の src をプロキシに切替 |
| Remotion 実現性 | FFmpeg (Worker でサーバ側変換) + R-Std |
| 既存資産 | — |
| 関連層 | W, B |
| 難易度 | M |
| 優先度 | Should |
| マイルストーン | M3 |
| VODAI 設計整合性 | Python Worker が FFmpeg でプロキシ生成 → MinIO 保存。Go backend が proxy URL を返却。frontend は `OffthreadVideo` の src を「プレビュー時はプロキシ / レンダ時はオリジナル」で切り分け。嗜好メモリ寄与なし。 |
| 競合参考 | DaVinci Optimized Media / Premiere Proxies |

**自然言語例**: 「プレビュー軽くして」「プロキシで再生」

#### F-H-02 部分レンダ プリレンダ (重い領域の事前書き出し) [Backlog]

| 項目 | 値 |
|------|----|
| 概要 | エフェクト多重で重い区間を事前にレンダリングしキャッシュ |
| Remotion 実現性 | R-Std + Render Worker 拡張 |
| 既存資産 | — |
| 関連層 | B |
| 難易度 | L |
| 優先度 | Could |
| マイルストーン | Backlog |
| VODAI 設計整合性 | Go Render Worker の拡張で `selectFrame` 系を区間レンダに転用。frontend は通知のみ。嗜好メモリ寄与なし。 |
| 競合参考 | Premiere Render In to Out / DaVinci Render Cache |

**自然言語例**: 「ここをプリレンダ」

#### F-H-03 サムネイルストリップ (タイムライン上のフィルムストリップ) [M3]

| 項目 | 値 |
|------|----|
| 概要 | クリップ上に複数サムネイル (フィルムストリップ風) を並べ、内容を一目で把握可能に |
| Remotion 実現性 | R-Std (UI のみ、`shared/components/thumbnail.tsx` を拡張) |
| 既存資産 | — |
| 関連層 | F |
| 難易度 | M |
| 優先度 | Should |
| マイルストーン | M3 |
| VODAI 設計整合性 | frontend のみで完結する UI 拡張。クリップ長に応じて 2〜10 個のサムネイルを動的生成。嗜好メモリ寄与なし。 |
| 競合参考 | Final Cut Pro / Premiere Pro の標準フィルムストリップ表示 |

**代表 GUI 操作**: クリップを横方向に拡大した際、自動的に複数サムネイルを並べる。ズームレベルに応じて密度が変化。

**自然言語例**: 「サムネイル増やして」「クリップの中身見せて」 (Codex 指摘で Should は最低 1 例必須化)

---

### カテゴリ H サマリ

| ID | 機能名 | 優先度 | 難易度 | Remotion | マイルストーン |
|----|--------|-------|-------|----------|---------------|
| F-H-01 | プロキシ生成 | Should | M | FFmpeg+R-Std | M3 |
| F-H-02 | 部分プリレンダ | Could | L | R-Std | Backlog |
| F-H-03 | サムネイルストリップ | Should | M | R-Std | M3 |

---

### カテゴリ I: エクスポート / 共有 / SNS フォーマット

#### F-I-01 エクスポート UI 整備 (frontend 側の未配線解決) [M2/P0]

| 項目 | 値 |
|------|----|
| 概要 | エクスポートパネルを新設し、`/api/v1/render` 起動 → 状態 SSE 受信 → ダウンロードリンク表示の一連 UI を提供。backend のレンダ機能 (Phase 6 ✅) は完了済、frontend エクスポート専用パネルが `panels/` 内に未実装 (`1_explore.md` §7-D)。 |
| Remotion 実現性 | R-Std (UI のみ) |
| 既存資産 | — |
| 関連層 | F |
| 難易度 | S |
| 優先度 | **Must** |
| マイルストーン | M2 / P0 |
| VODAI 設計整合性 | backend (Phase 6) のレンダワーカーと render_jobs ステートマシンは完成済 (Codex CXR-10 対応: 「Phase 6 ✅ 完了」は backend を指し、frontend パネルは別件)。frontend は既存 `chat-api.ts` の SSE 受信パターンを流用してジョブ状態を表示するだけ。嗜好メモリ寄与なし。 |
| 競合参考 | 全競合の標準 UX (CapCut / Descript / Premiere Export Settings) |

**代表 GUI 操作**: ヘッダー右の「書き出す」ボタンから解像度・コーデック・フォーマット選択 → 開始 → 進捗バー → 完了で MinIO ダウンロード URL 表示。

**自然言語例**: 「書き出して」「mp4 でダウンロード」

#### F-I-02 SNS 縦動画 / 横動画 自動リフレーム (被写体追従なし、手動クロップ補助に限定) [M2/P1]

| 項目 | 値 |
|------|----|
| 概要 | 16:9 素材から 9:16 / 1:1 への**フォーマット変換 + 手動クロップ補助**。被写体追従は対象外 (将来拡張)。 |
| Remotion 実現性 | R-Std だが**マルチ要素の同期変更が必要** (Codex CXR-06 対応): (a) `Composition` の width / height 切替、(b) 既存の `CANVAS_W=1920` / `CANVAS_H=1080` ハードコード排除、(c) Player 表示 (`<Player>` 親のサイズ計算)、(d) RenderJob の出力解像度設定、(e) クリップごとの座標系 (`scale` / `position`) 再計算 / クロップ矩形 props、(f) テキストオーバーレイの `position_y` を %ベースに統一。CSS transform 単独では不正確。 |
| 既存資産 | — (Phase 9 で Scene + Speaker と組み合わせて被写体追従の伸びしろあり) |
| 関連層 | B, F (Go backend が `renderJob.config` の解像度フィールドを管理、frontend は UI 提示) |
| 難易度 | M |
| 優先度 | **Must** |
| マイルストーン | M2 / P1 |
| VODAI 設計整合性 | キャンバスサイズと座標系を inputProps として動的にし、Remotion 標準 API のみで実現。LLM コード生成不要、純粋な props 切替で SSR 一致。嗜好メモリ `layout.aspect_ratio` 寄与あり。 |
| 競合参考 | CapCut Resize / VEED Resize / Clipchamp Aspect Ratio |

**自然言語例**: 「縦動画にして」「Shorts 用 9:16 で」「TikTok 用」

#### F-I-03 マルチプリセット書き出し (YouTube / Shorts / TikTok 同時) [M3]

| 項目 | 値 |
|------|----|
| 概要 | 1 編集で複数フォーマット (1080p YouTube + 9:16 Shorts + 720p Instagram) を一括書き出し |
| Remotion 実現性 | R-Std (Render Worker のジョブ多重化) |
| 既存資産 | — |
| 関連層 | B |
| 難易度 | M |
| 優先度 | Should |
| マイルストーン | M3 |
| VODAI 設計整合性 | F-I-02 で確立した解像度可変プロジェクトを前提に、Go の RenderJob を複数同時 enqueue。frontend は組合せ選択 UI のみ。嗜好メモリ寄与なし。 |
| 競合参考 | Opus Clip / Veed Multi-Export / Submagic |

**自然言語例**: 「全部のサイズで書き出して」「YouTube と Shorts 両方」

#### F-I-04 GIF / WebM 書き出し [Backlog]

| 項目 | 値 |
|------|----|
| 概要 | GIF (Twitter / Discord 用) や WebM (透過対応) で書き出し |
| Remotion 実現性 | R-Std (`renderMedia` の codec オプション) |
| 既存資産 | — |
| 関連層 | B |
| 難易度 | S |
| 優先度 | Could |
| マイルストーン | Backlog |
| VODAI 設計整合性 | Go の RenderJob に codec フィールド追加 (`mp4 / gif / webm`)、Remotion `renderMedia` のオプション切替。嗜好メモリ寄与なし。 |
| 競合参考 | Ezgif / VEED / Clipchamp |

**自然言語例**: 「GIF で書き出して」「Discord に貼りたいから WebM で」

---

### カテゴリ I サマリ

| ID | 機能名 | 優先度 | 難易度 | Remotion | マイルストーン |
|----|--------|-------|-------|----------|---------------|
| F-I-01 | エクスポート UI | **Must** | S | R-Std | M2/P0 |
| F-I-02 | SNS 縦/横 自動リフレーム | **Must** | M | R-Std | M2/P1 |
| F-I-03 | マルチプリセット書き出し | Should | M | R-Std | M3 |
| F-I-04 | GIF / WebM 書き出し | Could | S | R-Std | Backlog |

---

### カテゴリ J: コラボ / バージョン管理 / レビュー

> 個人開発・1 ユーザー想定 (`0_brief.md` scope 外: 課金・ユーザー管理) のため、本カテゴリは **基本 Won't、最低限のローカル版バージョン管理のみ Could**。

#### F-J-01 プロジェクト スナップショット / リストア [Backlog]

| 項目 | 値 |
|------|----|
| 概要 | 任意時点のタイムライン状態を「スナップショット」として保存し、後から復元可能。チャットの「スナップショット復元ボタン」を発展 |
| Remotion 実現性 | R-Std |
| 既存資産 | — |
| 関連層 | B, F |
| 難易度 | M |
| 優先度 | Could |
| マイルストーン | Backlog |
| VODAI 設計整合性 | Go backend が CodeArtifact をバージョン管理し、frontend は復元 UI のみ。チャット履歴のスナップショット復元ボタンと統合。嗜好メモリ寄与なし。 |
| 競合参考 | DaVinci プロジェクトバージョン / Premiere Auto Save |

**自然言語例**: 「ここをセーブして」「30 分前に戻して」

#### F-J-02 共有リンク (閲覧専用プレビュー) [Backlog (Won't)]

| 項目 | 値 |
|------|----|
| 概要 | 編集中プロジェクトを Read-only リンクで共有し、コメント可能 |
| Remotion 実現性 | R-Std (Player を埋め込み) |
| 既存資産 | — |
| 関連層 | F, B (CRUD) |
| 難易度 | L |
| 優先度 | **Won't (このフェーズ)** — 理由: scope 外 (認証・ユーザー管理を伴う、個人開発前提と合わない) |
| マイルストーン | Backlog (Won't) |
| VODAI 設計整合性 | 認証・共有リンクを伴うため `0_brief.md` の scope 外。Production 後の検討。 |
| 競合参考 | Frame.io / Vimeo Review |

**自然言語例**: —

#### F-J-03 同時編集 (リアルタイムコラボ) [Backlog (Won't)]

| 項目 | 値 |
|------|----|
| 概要 | Yjs / CRDT で複数人同時編集 |
| Remotion 実現性 | R-Std (タイムライン state を CRDT 化) |
| 既存資産 | — |
| 関連層 | F, B |
| 難易度 | L |
| 優先度 | **Won't (このフェーズ)** — 理由: 個人開発・1 ユーザー前提に反する。Production 以降で再検討 |
| マイルストーン | Backlog (Won't) |
| VODAI 設計整合性 | 個人開発前提に反し scope 外。 |
| 競合参考 | Canva / Figma / Frame.io |

**自然言語例**: —

---

### カテゴリ J サマリ

| ID | 機能名 | 優先度 | 難易度 | Remotion | マイルストーン |
|----|--------|-------|-------|----------|---------------|
| F-J-01 | スナップショット / リストア | Could | M | R-Std | Backlog |
| F-J-02 | 共有リンク (Read-only) | **Won't** | L | R-Std | Backlog |
| F-J-03 | リアルタイムコラボ | **Won't** | L | R-Std | Backlog |

---

### カテゴリ K: LLM 自然言語編集 UX

#### F-K-01 ユーザー操作のリプレイ (LLM 提案の Before/After) [M2/P1]

| 項目 | 値 |
|------|----|
| 概要 | LLM が変更した内容を Before/After のサムネイルや差分ハイライトで明示 |
| Remotion 実現性 | R-Std (UI のみ) |
| 既存資産 | — |
| 関連層 | F |
| 難易度 | M |
| 優先度 | **Must** |
| マイルストーン | M2 / P1 |
| VODAI 設計整合性 | LLM 出力経路と GUI 経路のパリティ問題 (§8.2) の緩和策。frontend のみで CodeArtifact の diff を可視化。安全境界のユーザー側チェックにも寄与。嗜好メモリ寄与は間接的 (採用/却下イベントの根拠提示)。 |
| 競合参考 | Cursor / GitHub Copilot Chat の diff 表示 |

**自然言語例**: 「変更点を見せて」「何が変わった?」

#### F-K-02 「やり直して」「これ違う」 即時 Undo + 再提案 [M2/P1]

| 項目 | 値 |
|------|----|
| 概要 | チャットで「やり直して」と言うと、自動 Undo + 再 LLM 呼出。**嗜好メモリ更新 (暗黙却下) は Go backend 側で実施** |
| Remotion 実現性 | R-Std |
| 既存資産 | **Pref** |
| 関連層 | **B, F** (Codex CXR-07 対応: frontend は「却下イベント」を Go API に送るだけ。嗜好メモリの weight 更新・削除・監査は backend 側で行う。`docs/design/preference-design.md` §5.1 の weight ルールに従う) |
| 難易度 | M |
| 優先度 | **Must** |
| マイルストーン | M2 / P1 |
| VODAI 設計整合性 | チャット UI の自然言語パターン検出 → frontend が `reject_event` を Go へ POST → Go が `preference_profiles` の weight を更新 (frontend には嗜好ロジックを置かない)。LLM 再呼出も Go 経由で。`preference-design.md` §5.1 準拠: **明示的「やり直し」発話 → weight -= 0.5 / 適用後 10 秒以内の Undo (暗黙却下) → weight -= 0.3** を Go 側で書き分け。 |
| 競合参考 | Cursor の "Retry" / Captions / GitHub Copilot の reject |

**自然言語例**: 「やり直し」「これ違う」「もっと派手に」

#### F-K-03 機能候補サジェスト (チャット入力中のオートコンプリート) [M3]

| 項目 | 値 |
|------|----|
| 概要 | チャット欄に部分入力すると「無音圧縮」「字幕生成」等の候補をサジェスト |
| Remotion 実現性 | R-Std (UI のみ) |
| 既存資産 | Pref |
| 関連層 | F (候補定義は Go backend から静的取得) |
| 難易度 | M |
| 優先度 | Should |
| マイルストーン | M3 |
| VODAI 設計整合性 | frontend 側でローカル検索、または Go から候補定義 JSON を取得。嗜好メモリで上位候補をパーソナライズ。 |
| 競合参考 | Notion AI / Linear AI |

**自然言語例**: 「字…」と打つと「字幕を生成」がサジェスト / 「無…」で「無音圧縮」

#### F-K-04 操作プレビュー (実行前ドライラン) [M3]

| 項目 | 値 |
|------|----|
| 概要 | LLM が指示を解釈した時点で「何をどう変えるか」を実行前にプレビュー (例: 「以下のクリップを 3 件削除します。よろしいですか?」) |
| Remotion 実現性 | R-Std |
| 既存資産 | — |
| 関連層 | B, F (Go が意図理解 → patch plan 生成 → 確認待ち、frontend は確認 UI) |
| 難易度 | M |
| 優先度 | Should |
| マイルストーン | M3 |
| VODAI 設計整合性 | F-F-01〜04 の患者承認 UI と統合。チャット駆動 UX の信頼性を高める。嗜好メモリへの間接寄与あり (採用/却下が明確化)。 |
| 競合参考 | Cursor の preview diff / GitHub Copilot Workspace |

**自然言語例**: 「変更前に教えて」「先に確認させて」

---

### カテゴリ K サマリ

| ID | 機能名 | 優先度 | 難易度 | Remotion | マイルストーン |
|----|--------|-------|-------|----------|---------------|
| F-K-01 | LLM 提案 Before/After | **Must** | M | R-Std | M2/P1 |
| F-K-02 | やり直し + 暗黙却下学習 (backend 側で) | **Must** | M | R-Std | M2/P1 |
| F-K-03 | サジェスト | Should | M | R-Std | M3 |
| F-K-04 | 実行前ドライラン | Should | M | R-Std | M3 |

---

### カテゴリ L: 編集嗜好メモリ連動機能

> Phase 9 着手後に有効化される機能群。`docs/design/preference-design.md` の `key` 体系に沿う。

#### F-L-01 嗜好に基づくプリセット並び順最適化 [M3]

| 項目 | 値 |
|------|----|
| 概要 | テキストプリセット 7 種 (または F-D-03 拡充後 20+ 種) を、嗜好メモリの上位カテゴリ順に並び替え |
| Remotion 実現性 | R-Std (UI のみ) |
| 既存資産 | **Pref (subtitle.*)** |
| 関連層 | **B, F** (Go backend が `preference_profiles` から effective_weight 計算済みの順序を返す。frontend は受け取って描画) |
| 難易度 | S |
| 優先度 | Should |
| マイルストーン | M3 |
| VODAI 設計整合性 | `preference-design.md` §6 の注入順序ロジックを表示順にも転用。frontend には嗜好ロジックを置かない。 |
| 競合参考 | YouTube おすすめ / Spotify レコメンド (UX 観点) |

**自然言語例**: 「私の好みでソート」「使う順に並べ替え」

#### F-L-02 「これ忘れて」 / 「もうやらないで」 [M3]

| 項目 | 値 |
|------|----|
| 概要 | チャットの否定指示で嗜好メモリの該当エントリを `is_deleted = true` に (`preference-design.md` §7.1) |
| Remotion 実現性 | R-Std (UI のみ) |
| 既存資産 | **Pref** |
| 関連層 | **B, F** (Codex CXR-07: Go の chat_understanding LLM が削除意図を検出 → `preference_profiles` UPDATE。frontend は確認 UI のみ) |
| 難易度 | S |
| 優先度 | Should |
| マイルストーン | M3 |
| VODAI 設計整合性 | `preference-design.md` §7.1 のチャットからの操作経路をそのまま実装。誤学習修正の重要経路 (§7.3 トレードオフ表参照)。 |
| 競合参考 | OpenAI Memory の Forget |

**自然言語例**: 「フォントの好み忘れて」「もう Noto Sans 使わないで」

#### F-L-03 嗜好インジケータ (適用中の嗜好をリアルタイム表示) [Backlog]

| 項目 | 値 |
|------|----|
| 概要 | エディタ右上に「AI が 12 個の嗜好を考慮中」と表示。クリックで詳細展開 |
| Remotion 実現性 | R-Std (UI のみ) |
| 既存資産 | **Pref** |
| 関連層 | F (Go から effective_weight 上位リストを取得して表示) |
| 難易度 | S |
| 優先度 | Could |
| マイルストーン | Backlog |
| VODAI 設計整合性 | `preference-design.md` §7.2「将来」セクションに該当。frontend のみで実現可能。 |
| 競合参考 | GitHub Copilot Status / ChatGPT Memory |

**代表 GUI 操作**: ステータスバー的に常時表示。クリックで嗜好一覧ポップオーバーを開き、その場で個別の有効/無効を切替可能。

**自然言語例**: 「今どんな嗜好で動いてる?」 (Should ではないが Could でも 1 例書ける箇所として記載)

#### F-L-04 嗜好から自動ドラフト生成 (テンポ / 配色を反映) [M3]

| 項目 | 値 |
|------|----|
| 概要 | `tempo.pace` / `color.tone` / `subtitle.*` を反映して初回ドラフトを生成 (F-F-05 と組み合わせ) |
| Remotion 実現性 | R-Std |
| 既存資産 | **Pref + (ASR/Scene/Emo)** |
| 関連層 | **B, F** (Go backend が嗜好 + 解析結果から patch plan を生成、frontend は確認 + 適用) |
| 難易度 | L |
| 優先度 | Should |
| マイルストーン | M3 |
| VODAI 設計整合性 | VODAI のビジョン (使うほど自分専用編集者) の到達点機能。F-F-05 を嗜好で個人化。Go 側でロジック完結 (frontend に嗜好計算なし)。 |
| 競合参考 | Runway Gen-3 / Pictory / Filmora AI Copilot |

**自然言語例**: 「私の好みで自動編集」「いつものスタイルで」

---

### カテゴリ L サマリ

| ID | 機能名 | 優先度 | 難易度 | Remotion | マイルストーン |
|----|--------|-------|-------|----------|---------------|
| F-L-01 | 嗜好順プリセット並び替え | Should | S | R-Std | M3 |
| F-L-02 | 嗜好 Forget | Should | S | R-Std | M3 |
| F-L-03 | 嗜好インジケータ | Could | S | R-Std | Backlog |
| F-L-04 | 嗜好で自動ドラフト | Should | L | R-Std | M3 |

---

### 3.x 機能数 集計 (Codex 反映後)

| カテゴリ | 件数 | Must | Should | Could | Won't |
|---------|-----|------|--------|-------|------|
| A | 5 | 1 | 2 | 2 | 0 |
| B | **5** | **3** | 1 | 1 | 0 |
| C | 5 | 1 | 2 | 1 | 1 |
| D | 5 | 3 | 2 | 0 | 0 |
| E | 5 | 2 | 2 | 1 | 0 |
| F | 5 | 4 | 1 | 0 | 0 |
| G | 5 | 2 | 3 | 0 | 0 |
| H | 3 | 0 | 2 | 1 | 0 |
| I | 4 | 2 | 1 | 1 | 0 |
| J | 3 | 0 | 0 | 1 | 2 |
| K | 4 | 2 | 2 | 0 | 0 |
| L | 4 | 0 | 3 | 1 | 0 |
| **合計** | **53** | **20** | **21** | **9** | **3** |

> 提案数: **53 機能 (45 以上達成)** — 初版 52 + F-B-05 (映像フェード、Codex CXR-03 で新設) = 53。
> Must の内 2 件 (F-F-02 / F-D-02) は「条件付き Must」(§8.5 事前確認項目で確定)。
> Won't: C-03 / J-02 / J-03 の 3 件。

### マイルストーン別内訳

| マイルストーン | 件数 | 主な機能 |
|---------------|-----|---------|
| **M1 (完了済)** | 0 | (新規提案は M1 完了後の追加機能。M1 自体は MVP β = Phase 4 + 6 ✅) |
| **M2 / P0** | 10 | F-A-02 / F-B-03 / F-B-05 / F-C-01 / F-D-03 / F-D-04 / F-F-04 / F-G-01 / F-G-03 / F-I-01 |
| **M2 / P1** | 10 | F-B-01 / F-D-01 / F-E-01 / F-E-02 / F-F-01 / F-F-02 (条件付) / F-F-03 / F-I-02 / F-K-01 / F-K-02 |
| **M3** | 21 | (Should 全件) |
| **Backlog** | 12 | (Could 全件 9 + Won't 3) |
| **合計** | **53** | |

---

## 4. 競合ベンチマーク要約

`3_proposal.md` §3 用の要約。各カテゴリ 3〜5 行で「VODAI に取り込むべき機能根拠」を述べる。

### 4.1 プロ向け NLE (DaVinci Resolve / Premiere Pro / Final Cut Pro)

完全な NLE 機能は VODAI のスコープ外。ただし **J/L カット (F-A-01)** / **トラックロック (F-A-02)** / **マーカー (F-A-04)** など、編集中の頻出操作は VODAI の自然言語編集の質を底上げする。カラーホイール (F-C-03) のような重装備機能はあえて取り込まない (Won't 判断の根拠)。

### 4.2 SNS / モバイル向け (CapCut / VLLO / InShot)

トランジション / スタイル豊富さ / 縦動画リフレームの 3 点で差が大きい。**字幕スタイル拡充 (F-D-03)** と **SNS 自動リフレーム (F-I-02)** は、VODAI の対象ユーザー (非エンジニア・個人) と合致するため Must。CapCut の自動キャプション機能は VODAI でも Worker 解析を活かせば同等以上を実現可能。

### 4.3 AI ネイティブ (Descript / Runway / Captions / Opus Clip)

VODAI の Worker 解析資産 (ASR / 感情 / シーン) を活かす道筋を提供する競合群。**Descript 相当の文字起こしパネル (F-G-01) + 字幕生成 (F-D-01) + 無音圧縮 (F-F-01) + フィラー削除 (F-F-02) は Descript の中核機能**であり、VODAI でも Must。Opus Clip のハイライト切り出し (F-F-03) もすでに `highlights.json` が揃っており実装容易。

### 4.4 ブラウザ完結 (Canva Video / Adobe Express / Veed / Clipchamp)

「ログイン → すぐ編集 → SNS 投稿」のテンポ感を重視。VODAI が劣るのは **エクスポート UI (F-I-01) の存在感** と **テンプレ豊富さ** (F-B-04, F-D-03)。前者は Must、後者は Should。

### 4.5 プログラマブル (Remotion Studio / Motion Canvas / Cavalry)

VODAI と方向性が一致。ただし VODAI は「ユーザーがコードを書かない」差別化点を持つ。Remotion Studio の参考点は **再現性 (`renderMedia` SSR) と Prop-driven プレビュー**。ここから派生して **マルチプリセット書き出し (F-I-03)** や **プロキシ (F-H-01)** は採用余地が大きい。

---

## 5. ギャップ分析 (現状 vs 提案)

`1_explore.md` §3, §7-A, §5 を再構成。`3_proposal.md` §4 で展開する。

### 5.1 VODAI に「無い」機能 (純粋ギャップ)

| 機能 ID | 内容 |
|---------|------|
| F-A-01 / 04 / 05 | J/L カット、マーカー、タイムリマップ |
| F-B-04 | トランジションテーマプリセット |
| F-C-02 / 04 / 05 | LUT、マスク、クロマキー |
| F-D-01 / 02 / 05 | 自動字幕、カラオケ、字幕修正 UI |
| F-E-01〜05 | 全ての音声強化機能 (ダッキング / ノーマライズ / ノイズ除去 / BGM 自動 / エンベロープ) |
| F-F-01〜05 | 全ての AI 自動編集 |
| F-H-01〜03 | プロキシ / プリレンダ / サムネイルストリップ |
| F-I-02〜04 | SNS リフレーム / マルチ書き出し / GIF |
| F-K-01〜04 | LLM UX 全機能 |

### 5.2 VODAI に「型はあるが描画なし」(半実装) — Must 優先回収対象

| 機能 ID | 型定義場所 | 提案 |
|---------|----------|------|
| F-B-01 | `types.ts` `TransitionType` 5 種 | `ClipSequence` に描画追加 (`@remotion/transitions` 採用) |
| F-C-01 | `types.ts` `ClipEffects` 6 種 | CSS `filter` で描画追加 |
| (Fade-In/Out) | `TimelineClip.fadeIn/Out` | F-E-05 (音量) と統合または独立で実装 |

**重要**: 「型あり描画なし」は実装の死荷重。`types.ts` を信じて LLM がコード生成しても、内部プレビュー (`ClipSequence`) では効かないため「LLM が出した結果と GUI 設定の動作がズレる」バグの温床になる (`1_explore.md` §7-C 参照)。**Must で最優先解消**。

### 5.3 VODAI に「設計はあるが UI 未配線」群

| 機能 ID | 未配線資産 |
|---------|----------|
| F-D-01 / F-G-01 / F-F-02 | `transcript.json` |
| F-G-02 / F-E-04 | `emotion.json` |
| F-G-03 / F-F-04 / F-I-02 | `shots.json` |
| F-F-01 / F-E-01 / F-G-05 | `silence.json` |
| F-G-04 | `pattern.json` |
| F-G-05 | `events.json` |
| F-L-01〜04 | 嗜好メモリ (Phase 9 待ち) |
| F-I-01 | エクスポート UI (Phase 6 で backend は完了済、フロント未) |
| F-G-03 | StoryboardPanel (`_initialStoryboard` FIXME) |

**実装コストが低く Must 級**: F-G-01, F-G-03, F-F-01, F-F-04, F-D-01, F-I-01。

---

## 6. ロードマップ案

`docs/implementation/implementation-order.md` の既存マイルストーン (MVP α / β / γ / v1.0 / Production) と、本計画書独自の **M1 / M2 / M3 / Backlog** 札を以下のように紐付ける (Codex CXR-02 BLOCKER 対応)。

### 6.0 マイルストーン定義表

| 札 | 対応する既存マイルストーン | Phase | 状態 | 期間目安 | 内容 |
|----|--------------------------|------|------|---------|------|
| **M1** | MVP β (エクスポート可能) | 4 + 6 | ✅ 完了 | — | 素材アップロード + プレビュー + エクスポートまでが動く。本計画の追加機能対象外 (新規提案は M1 完了後に積み上げる)。 |
| **M2** | MVP γ (AI 対話で編集可能) | 7 + 8 | 進行中 | 1〜3 ヶ月 | Worker 解析統合 + LLM チャット完成。**短期 = M2 = Must 全件**。本計画では M2 を **P0 (1〜1.5 ヶ月、半実装回収 + UI のみ Must)** と **P1 (1.5〜3 ヶ月、解析統合 Must)** に分割 (Codex CXR-09)。 |
| **M3** | v1.0 (嗜好学習 + 全機能統合) | 9 | 未着手 | 3〜6 ヶ月 | 嗜好メモリと組み合わせて AI 編集の質を上げる。**中期 = M3 = Should 全件**。 |
| **Backlog** | Production 以降 | 10 + 11 | 未着手 | 6 ヶ月超 | Could / Won't。Production 後再評価。 |

### 6.0.1 P0 / P1 分割基準 (Codex CXR-09 対応)

Must 19→20 件 (F-B-05 新設) を「個人開発 1〜3 ヶ月で消化可能」な形に分割する。

**P0 (1〜1.5 ヶ月、10 件)**: 以下のいずれかを満たす:
- **半実装回収** (型あり描画なし、CSS / props 追加だけで動く): F-C-01 / F-B-05
- **既存資産を表示するだけ** (Worker 出力 / バックエンドの結果を CRUD として読む): F-G-01 / F-G-03 / F-I-01
- **既存型 / state にフラグ追加するだけ**: F-A-02 / F-D-04 / F-B-03
- **既存プリセット定義を追加するだけ**: F-D-03
- **既存 ハンドラを連続実行するだけ** (`shots.json` から splitClip を順次実行): F-F-04

**P1 (1.5〜3 ヶ月、10 件)**: 以下のいずれかを満たす (新規設計を伴う):
- **新規 backend エンドポイント設計** (patch plan 生成ロジック): F-D-01 / F-F-01 / F-F-02 / F-F-03 / F-E-01
- **Render Worker 拡張** (FFmpeg 統合): F-E-02
- **Composition / 座標系の再設計**: F-B-01 / F-I-02
- **LLM 出力経路の UX 設計**: F-K-01 / F-K-02

### 6.1 短期 (1〜3 ヶ月 / Must 全件) — M2

**目標**: 「半実装」「未配線」を回収し、競合の標準機能を一気に揃える。MVP γ (Phase 8 完了) に近接して着手可能。

#### 6.1.1 M2 / P0 (1〜1.5 ヶ月、10 件)

| 順序 | 機能 ID | 機能 | P0 選定根拠 | 既存 Phase 対応 |
|------|---------|------|-------------|----------------|
| 1 | F-C-01 [M2/P0] | ClipEffects 6 種 描画 | 半実装、CSS filter 追加のみ | Phase 4 補完 |
| 2 | F-B-05 [M2/P0] | 映像フェード描画 | 半実装、opacity interpolate のみ | Phase 4 補完 |
| 3 | F-I-01 [M2/P0] | エクスポート UI | backend Phase 6 ✅ 済、UI のみ | Phase 6 frontend |
| 4 | F-G-01 [M2/P0] | 文字起こしパネル | `transcript.json` を読むだけ | Phase 7 統合 |
| 5 | F-G-03 [M2/P0] | Storyboard 復活 | `shots.json` を読み FIXME 解消 | Phase 4 補完 |
| 6 | F-F-04 [M2/P0] | 自動シーン分割 | `splitClip` を `shots.json` で連打 | Phase 7 統合 |
| 7 | F-A-02 [M2/P0] | トラックロック/ソロ/ミュート | `Track` 型にフラグ追加のみ | Phase 4 補完 |
| 8 | F-D-03 [M2/P0] | 字幕スタイル拡充 (20+ 種) | プリセット配列追加のみ | Phase 4 補完 |
| 9 | F-D-04 [M2/P0] | 字幕一括スタイル | 既存 state の一括 patch のみ | Phase 4 補完 |
| 10 | F-B-03 [M2/P0] | トランジション GUI ハンドル | UI のみ (描画は F-B-01 を待たず先行可) | Phase 4 補完 |

**P0 累計 10 件 — 全 S 難易度。半実装回収と未配線資産の UI 接続で「短期で見える勝ち筋」を作る。**

#### 6.1.2 M2 / P1 (1.5〜3 ヶ月、10 件)

| 順序 | 機能 ID | 機能 | P1 選定根拠 | 既存 Phase 対応 |
|------|---------|------|-------------|----------------|
| 11 | F-B-01 [M2/P1] | トランジション 5 種 描画 | マルチトラック構造再設計を要する (難易度 L、CXR-05) | Phase 4 補完 |
| 12 | F-D-01 [M2/P1] | 自動字幕生成 | backend patch plan 新設 | Phase 7 統合 |
| 13 | F-F-01 [M2/P1] | 無音圧縮 | backend patch plan 新設 | Phase 7 統合 |
| 14 | F-F-02 [M2/P1] | フィラーワード削除 (条件付き Must) | Voxtral 前提確認後 (§8.5)、backend patch plan | Phase 7 統合 |
| 15 | F-F-03 [M2/P1] | ハイライト切り出し | backend 候補生成ロジック | Phase 7 拡張 |
| 16 | F-E-01 [M2/P1] | オーディオダッキング | backend が envelope JSON を生成 | Phase 7 統合 |
| 17 | F-E-02 [M2/P1] | LUFS ノーマライズ | Render Worker に FFmpeg 統合 | Phase 6 拡張 |
| 18 | F-I-02 [M2/P1] | SNS 縦/横 自動リフレーム | Composition / 座標系再設計 (CXR-06) | Phase 6 拡張 |
| 19 | F-K-01 [M2/P1] | LLM Before/After diff | UX 設計 + CodeArtifact diff | Phase 8 補完 |
| 20 | F-K-02 [M2/P1] | やり直し + 暗黙却下 (backend で) | Pref 更新ロジックを backend に実装 | Phase 8/9 連携 |

**P1 累計 10 件。P0 完了後の 1.5 ヶ月で消化。**

**M2 合計 20 機能 (Must 全件)**。

### 6.2 中期 (3〜6 ヶ月 / Should 中心) — M3

**目標**: Phase 9 (嗜好メモリ) と並走させ、AI 編集の質を高める。

| 機能 ID | 機能 | 既存 Phase 対応 |
|---------|------|----------------|
| F-A-01 [M3] | J/L カット | — |
| F-A-04 [M3] | マーカー / チャプター | — |
| F-B-02 [M3] | 追加トランジション集 | — |
| F-C-02 [M3] | LUT プリセット | — |
| F-C-04 [M3] | マスキング / クロップ | — |
| F-D-02 [M3] | カラオケ風単語ハイライト (条件付き) | — |
| F-D-05 [M3] | 字幕誤認識修正 UI | — |
| F-E-03 [M3] | ノイズリダクション | Phase 7 拡張 |
| F-E-05 [M3] | 音量エンベロープ | — |
| F-F-05 [M3] | ワンクリック自動編集 | Phase 9 連動 |
| F-G-02 [M3] | 感情ヒートマップ | Phase 7 統合 |
| F-G-04 [M3] | 話者色分け | Phase 7 統合 |
| F-G-05 [M3] | イベントリスト (条件付き) | Phase 7 統合 |
| F-H-01 [M3] | プロキシ生成 | — |
| F-H-03 [M3] | サムネイルストリップ | — |
| F-I-03 [M3] | マルチプリセット書き出し | Phase 6 拡張 |
| F-K-03 [M3] | サジェスト | Phase 8 補完 |
| F-K-04 [M3] | 実行前ドライラン | Phase 8 補完 |
| F-L-01 [M3] | 嗜好順プリセット | Phase 9 |
| F-L-02 [M3] | 嗜好 Forget | Phase 9 |
| F-L-04 [M3] | 嗜好ドラフト | Phase 9 連動 (F-F-05 と組み合わせ) |

**累計 21 機能 (Should 全件 / M3)**。

### 6.3 長期 (6 ヶ月超 / Could) — Backlog

**目標**: 完成度向上と差別化。v1.0 (Phase 9 完了) 以降。

| 機能 ID | 機能 |
|---------|------|
| F-A-03 [Backlog] | ネスト (入れ子) |
| F-A-05 [Backlog] | タイムリマップ |
| F-B-04 [Backlog] | トランジションテーマプリセット |
| F-C-05 [Backlog] | クロマキー |
| F-E-04 [Backlog] | BGM 自動選定 |
| F-H-02 [Backlog] | 部分プリレンダ |
| F-I-04 [Backlog] | GIF / WebM 書き出し |
| F-J-01 [Backlog] | スナップショット |
| F-L-03 [Backlog] | 嗜好インジケータ |

**累計 9 機能 (Could 全件 / Backlog)**。

### 6.4 Won't (このフェーズで実装しない) — Backlog (Won't)

| 機能 ID | 機能 | 理由 |
|---------|------|------|
| F-C-03 [Backlog/Won't] | カラーホイール (3 way) | 個人非エンジニア対象には過剰、WebGL シェーダ統合が重い |
| F-J-02 [Backlog/Won't] | 共有リンク (Read-only) | scope 外 (認証・ホスティング絡み) |
| F-J-03 [Backlog/Won't] | リアルタイムコラボ | 個人開発・1 ユーザー前提に反する。Production 以降で再検討 |

### 6.5 全機能のマイルストーン対応確認

本計画書の全 53 機能 (Codex CXR-03 で F-B-05 追加した 53 件) はすべて M1 / M2 / M3 / Backlog のいずれかに紐付いている。マイルストーン未対応の機能はゼロ (Codex CXR-02 BLOCKER 完全充足)。

---

## 7. 設計トレードオフメモ

`3_proposal.md` §10 で展開する内容の骨子。

### 7.1 Remotion 固定の代償と回避策

- **代償 1**: リアルタイム音声 DSP がない → **回避**: 音量制御は `<Audio>` の `volume` (関数化で interpolate)、ノイズ除去/LUFS は Worker / FFmpeg 後処理で対応 (F-E-02 / F-E-03)。
- **代償 2**: WebGL シェーダ非標準 → **回避**: カラーグレードは CSS filter で基本対応 (F-C-01 / F-C-02)。クロマキー (F-C-05) は別ライブラリ統合 Could 扱い。カラーホイール (F-C-03) は Won't。
- **代償 3**: フレーム単位の宣言的モデル → **回避**: タイムリマップ (F-A-05) は `playbackRate` を `interpolate` で表現可能。ただし複雑 UX のため Could。
- **副次効果**: Remotion 標準のおかげで「ブラウザプレビュー = SSR 出力」の同一性が確保される。これは強み。

### 7.2 LLM コード生成 vs プリセット適用のすみ分け原則

`3_proposal.md` §6 として独立セクション化。判断フローを明示。

```
ユーザー指示
   │
   ├─ 明示的なプリセット指名 ("title プリセット", "TikTok 風")
   │    → プリセット適用 (即時、確実、嗜好メモリに記録)
   │
   ├─ 既存プリセットを微調整 ("もう少し下に")
   │    → patchClipPropsBlock で props のみ書き換え (既存 codegen 軽量パス)
   │
   ├─ 新規スタイル創出 ("黒板に書いたような字幕")
   │    → LLM コード生成 (重い、結果検証要、安全境界チェック)
   │
   └─ タイムライン構造変更 ("無音カット", "シーン分割")
        → 専用エンドポイントで決定的処理 (LLM 不要)、嗜好メモリは Pref/Should F-F-* で更新
```

**原則**:
1. **決定的に解ける処理は LLM を通さない** (無音圧縮、シーン分割、字幕生成は ASR / Silence / Scene の直接利用)。
2. **既存プリセットで足りるなら LLM コード生成を呼ばない** (コスト・遅延・安全境界の問題)。
3. **新規スタイルのみ LLM コード生成**。安全境界 (`fs`, `eval`, `fetch` 等の禁止 import) は既存実装 (`docs/design/chat-design.md` §10) を活用。

### 7.3 嗜好メモリ反映タイミングのトレードオフ

| タイミング | メリット | デメリット |
|-----------|---------|----------|
| **生成時** (LLM プロンプト注入) | 提案そのものが嗜好に寄る (`preference-design.md` §6 既設計) | 嗜好が誤学習されているとずっと誤った提案が続く |
| **候補提示時** (複数案を提示し並び替え) | ユーザー選択で誤学習をすぐ修正可能 | LLM コール回数 / トークン消費が増える |
| **評価時** (採用/却下からのみ更新) | 学習が正確 (`preference-design.md` §5.1 weight ルール) | 提案そのものは嗜好を反映しないので初期体験が弱い |

**推奨**: 生成時 + 評価時の二重活用。F-K-02 (やり直し) と F-L-02 (Forget) で誤学習の修正経路を確保する。候補提示時はコスト懸念から Should 以下に置く。

---

## 8. リスクと未確定事項

`3_proposal.md` §11 で記述。

### 8.1 性能リスク

- **プレビュー fps 低下**: F-C-01 (filter)、F-B-01 (transitions)、F-D-02 (word-highlight) が重なると Remotion Player が 30fps を割る可能性。プロキシ (F-H-01) で緩和を計画。
- **エクスポート時間**: F-I-03 (マルチ書き出し) は Render Worker への負荷増。Phase 6 で実装済の DLQ / heartbeat を活用。
- **Worker 解析時間**: F-D-01 / F-F-01 / F-F-02 はすべて `transcript.json` / `silence.json` 起点。長尺動画では解析 5〜10 分かかる可能性、UI 上の進捗表示は Phase 7 補完で実装する。

### 8.2 LLM 生成コードの安全性

- 現状の禁止 import 検査 (`docs/design/chat-design.md` §10) を維持。F-K-01 (Before/After) で diff を見せることでユーザー側でも危険コードを検知可能にする。
- **未確定**: LLM が生成した `@remotion/three` / `@remotion/motion-blur` import を許容するか。バンドラには登録済 (`1_explore.md` §3-A) だが、内部 ClipSequence と挙動が一致しない問題あり。提案レポートで「LLM 出力経路と内部 GUI 経路の機能パリティ」をリスク項目として明示する。

### 8.3 層責務との整合

- frontend は CRUD 限定 (`CLAUDE.md`)。F-F-01 / F-F-02 / F-F-04 のような決定的処理は **Go Backend (新規エンドポイント)** に置くべきか **frontend で完結** か未確定。
  - 推奨: 大量データを伴わない (タイムライン JSON の patch だけ) なら frontend 完結で良い。`transcript.json` / `silence.json` を読む処理だけ Go か frontend かの判断は実装時に決める。
- F-E-02 (LUFS) / F-E-03 (ノイズ除去) は Worker / Render Worker 側。

### 8.3 (改訂) 層責務 — Codex CXR-07 反映後の正規パターン

frontend は CRUD 限定 (`CLAUDE.md`)。F-F-01 / F-F-02 / F-F-04 のような **解析結果ベースの編集処理 (= 決定的処理) は Go backend が patch plan を JSON で生成し、frontend は確認 + CRUD 適用 + Undo に限定**する。

| 機能 ID | 解析データ読込 | patch plan 生成 | UI 確認/適用 |
|---------|--------------|----------------|--------------|
| F-F-01 無音圧縮 | Go | Go | frontend |
| F-F-02 フィラー削除 | Go | Go | frontend |
| F-F-03 ハイライト切出 | Go | Go | frontend |
| F-F-04 シーン分割 | Go | Go | frontend |
| F-D-01 自動字幕 | Go | Go | frontend |
| F-E-01 ダッキング | Go | Go | frontend |
| F-K-02 やり直し + 嗜好更新 | — | Go (`preference_profiles` UPDATE) | frontend (reject event 送信のみ) |
| F-L-02 嗜好 Forget | — | Go | frontend |

F-E-02 (LUFS) / F-E-03 (ノイズ除去) は Worker / Render Worker 側で処理。frontend に解析・編集ロジックを持たせない原則を厳守する。

### 8.4 判断材料が欠けている項目 (Codex CXR-10 反映)

- **F-I-01 エクスポート UI**: backend のレンダ機能 (Phase 6 ✅ 完了) と frontend エクスポート専用パネルは別件。`1_explore.md` §7-D で「panels/ 内に書き出し専用コンポーネントが見当たらない」とあるため、**frontend 側のみ未実装**である可能性が高い。実装着手前に at-implementer が `3_impl.md` で `frontend/src/features/editor/domains/panels/` を再確認すること。
- **F-A-05 タイムリマップ**: 既存の `clip.speed` (固定倍速) とキーフレーム可変速度を共存させるか、置換するかは型設計の決断が要る。Backlog だが将来検討時に確定要。
- **F-L-04 嗜好ドラフト**: Phase 9 の嗜好抽出粒度 (`tempo.pace`, `color.tone`) が初期どこまで充実するかに依存。先に F-F-05 (嗜好なしのドラフト) を作り、後から L-04 で拡張する案も。

### 8.5 事前確認項目 (条件付き Must 用) — Codex CXR-04 / CXR-11 対応

以下の機能は Worker / 既存資産の出力スキーマが未確認なため「条件付き Must」「条件付き Should」として暫定優先度。at-implementer が `3_impl.md` で実物確認し、満たさない場合は §1.5 の判定基準に従いダウングレードする。

| 機能 ID | 暫定優先度 | 確認すべき内容 | 満たさない場合の取扱 |
|---------|-----------|---------------|---------------------|
| F-F-02 フィラー削除 | 条件付き Must | Voxtral `transcript.json` がフィラー語 (「えーと」「あの」等) を削除せず保持しているか | Should にダウングレード (LLM 経由でフィラーパターン推定する形に変更) |
| F-D-02 カラオケ風 | 条件付き Should | Voxtral `transcript.json` が word-level timestamp を含むか | 文単位ハイライトに縮退し、優先度据え置き |
| F-G-05 イベントリスト | 条件付き Should | `events.json` が「笑い」「拍手」などのイベント種別を含むか (現状は「話者変化」のみの可能性大) | 機能名を「話者変化リスト」に変更、内容を絞って実装 |

**確認手順**: 短時間で実物を取得できる手段 (Voxtral 出力のサンプル取得 / `worker/src/pipeline/` の出力スキーマ確認 / 既存サンプルジョブの MinIO 出力を読む) を at-implementer / at-tester で並行確認。

### 8.6 F-B-01 マルチトラック × TransitionSeries 接続方式 — Codex CXR-05 対応

`@remotion/transitions` の `<TransitionSeries>` は線形な連続シーケンスを前提とする。VODAI の現行構造 (最大 50 トラック × 各クリップ = 1 `<Sequence>`) と直接合わないため、以下のいずれかを実装着手時に決定する必要がある。

| 案 | 概要 | 利点 | 欠点 |
|----|------|------|------|
| **A. トラック毎 TransitionSeries** | 各 `Track` を 1 つの `<TransitionSeries>` でラップし、内部にクリップを並べる | 既存の `Track` 抽象を維持しつつ Remotion 標準 API に乗る | クリップが時系列で隙間や重複を持つ既存挙動と齟齬。並べ直す前処理要 |
| **B. Composition 再設計** | `MainComposition` を「トラックごとに `<TransitionSeries>` を持つ複合 Composition」に再設計 | 抽象化が綺麗 | 既存タイムライン state からのコード生成 (`timeline-to-remotion-codegen.ts`) を全面書き直し |
| **C. 自前 interpolate** | `@remotion/transitions` を使わず、`useCurrentFrame` + opacity を自前 interpolate で表現 | 既存構造維持、トランジション間の干渉小 | 5 種 (cross-dissolve / fade-black/white / wipe-l/r) を自前で書く工数 |

at-implementer が `3_impl.md` で詳細評価。F-B-01 の難易度を **M → L** に再評価した根拠 (Codex CXR-05)。

### 8.7 トレードオフの定量基準 (Codex CXR-15 NICE 反映)

§7.1 / §8.1 の抽象的記述に対し、運用上の定量基準を以下に追加。

| 観点 | 基準 | 対応機能 |
|------|------|---------|
| **プレビュー fps** | 30fps を割ったらプロキシ推奨 (F-H-01)。Player 統計を frontend で常時計測し閾値超過で UI 通知。 | F-C-01 / F-B-01 / F-D-02 重畳時 |
| **CSS filter 重畳数** | 1 クリップに 3 filter 以上 (= brightness + contrast + blur 等) を重ねた状態でプレビューが 30fps を割れば LUT (F-C-02) の事前焼き込み案内 | F-C-01 / F-C-02 |
| **FFmpeg 後処理判定** | リアルタイム DSP 不可能 (LUFS / ノイズ除去 / 音響的処理) は Render Worker FFmpeg、Remotion `<Audio> volume` で表現可能なものは Remotion 側 | F-E-01 (Remotion) / F-E-02-03 (FFmpeg) |
| **LLM 差分確認**: Before/After (F-K-01) を **必ず表示**、3 ファイル以上変更 / 50 行以上の diff は明示的確認ダイアログ | F-K-01 / F-K-04 |
| **Worker 解析タイムアウト** | 1 ファイル 10 分超で UI に「処理時間超過」表示、ジョブ DLQ 候補化 | F-D-01 / F-F-01 / F-F-02 全般 |

---

## 9. Phase 3 の作業分担 (アドバイザー指摘 #5)

**重要**: 本タスクは「提案レポート策定」であり、**コードを書かない**。Phase 3 のサブエージェント 3 種は標準とは異なる動き方をする。

### 9.1 at-doc-writer (主担当)

- **成果物**: `docs/plans/2026-05-18-video-editing-features-proposal/3_proposal.md`
- **内容**: 本計画書 §2 の構造設計に従い、§3 機能カタログを読みやすい形に再構成。`1_explore.md` の引用を本文に含めて単独可読化 (AC-9)。
- **書式**: §2.1 のカード形式 (見出し + 属性テーブル + 自然言語例の箇条書き) + カテゴリ末尾サマリ表 + AC マッピング章。
- **書式の補強事項**:
  - GUI 操作が UX の中核となる機能 (F-B-03 GUI ハンドル / F-G-03 Storyboard / F-H-03 サムネイルストリップ など) には、属性テーブル外に「**代表 GUI 操作**」セクションを 1〜3 行で補足する。
  - Should 以上の機能は、自然言語例を必ず 1 件以上記載する (本計画書で「なし (GUI)」と注記した機能 (例: F-H-03) も、`3_proposal.md` 上では捻り出して書く)。Could / Won't は省略可。
- **品質**: AC-1〜AC-9 をすべて満たすこと。`3_test.md` の自己検証チェックリスト (下記) を最終提出前に通すこと。

### 9.2 at-implementer (異例: コードを書かない)

- **禁止**: コード本体の編集・作成は一切禁止。
- **成果物**: `docs/plans/2026-05-18-video-editing-features-proposal/3_impl.md`
- **内容**: 提案を実装する場合の「実行可能性の裏付け」として、各 Must 機能について以下を箇条書きで残す:
  - 最初に触る数ファイル (絶対パスで)
  - 既存の関連型 / 関数の参照
  - 想定される注意点 (型の波及、Undo/Redo 連動、SSR レンダとの整合 等)
- **目的**: 実装着手時の調査コストを下げる。実装は別フェーズで別チームが行う。

### 9.3 at-tester (異例: コードテストを書かない)

- **禁止**: テストコード作成・実行は無い。
- **成果物**: `docs/plans/2026-05-18-video-editing-features-proposal/3_test.md`
- **内容**: 提案レポートの自己検証チェックリスト:

```markdown
## 自己検証チェックリスト

### AC-1 現状の棚卸し
- [ ] 実装済み機能が網羅されている (`1_explore.md` §2 と一致)
- [ ] 設計のみ / 型のみ / 実装済みの 3 区分が明示されている

### AC-2 ベンチマーク
- [ ] 5 カテゴリすべての競合に言及されている
- [ ] 各カテゴリから「取り込むべき機能候補」が抽出されている

### AC-3 ギャップ分析
- [ ] カテゴリ別の不足機能一覧がある
- [ ] 機能 ID で `3_proposal.md` §5 機能カタログと相互参照されている

### AC-4 優先度付き提案
- [ ] MoSCoW 分類が機能ごとに必ず付いている
- [ ] 各機能に **名前 / 説明 / 操作例 / VODAI 設計整合性 / 難易度 / 既存資産 / マイルストーン** が揃っている (Codex CXR-01 で「VODAI 設計整合性」「マイルストーン」が必須化)
- [ ] Won't は理由を伴っている
- [ ] Must は P0 / P1 に分割されている (Codex CXR-09)

### AC-5 LLM UX
- [ ] 自然言語例が 5 件以上ある
- [ ] プリセット適用と AI 生成のすみ分け方針セクションがある

### AC-6 嗜好メモリ連動
- [ ] 嗜好メモリと連動する機能が明示されている (機能 ID 一覧)

### AC-7 Remotion 制約
- [ ] R-Std / R-Plg / FFmpeg / WebGL / 困難 の区分が機能ごとに付いている
- [ ] 区分の根拠が Remotion 特性から説明されている

### AC-8 ロードマップ
- [ ] 短期 / 中期 / 長期 が分かれている
- [ ] **全機能が M1 / M2 / M3 / Backlog のいずれかに紐付いている** (Codex CXR-02)
- [ ] Must は P0 / P1 に分割されている

### AC-9 出力品質
- [ ] レポートが単独で読める (引用が本文化されている)
- [ ] テーブル形式の一覧がある
- [ ] 判断材料が明確 (なぜ Must か / なぜ Won't か)
```

---

## 10. Definition of Done

- `0_acceptance.md` の AC-1〜AC-9 をすべて満たす
- 機能数 45 件以上 (本計画では 53 件)
- 全機能に **MoSCoW / 難易度 / Remotion 実現性 / 既存資産 / 関連層 / マイルストーン / VODAI 設計整合性 / 競合参考 / 自然言語例** が付与済 (Codex CXR-01 BLOCKER 充足)
- 全機能が M1 / M2 / M3 / Backlog のいずれかに紐付け済 (Codex CXR-02 BLOCKER 充足)
- Must 機能は P0 / P1 に分割済 (Codex CXR-09 MUST 充足)
- Won't の理由が明示済 (F-C-03 / F-J-02 / F-J-03)
- `3_proposal.md` に Opus / Codex 両レビューが BLOCKER なしで通る (Phase 3R)
- `5_final.md` にレビュー集約結果が記録される
- ユーザーが提案レポートを読み、「次にどの機能を実装するか」を判断できる状態

---

## 補足 (依頼範囲外の改善余地)

- **`@remotion/transitions` を内部プレビューでも使う**: 現状は LLM 生成コード用 externals のみ。F-B-01 実装で同パッケージを内部 `ClipSequence` でも使えば、LLM 生成コードと挙動が揃う (`1_explore.md` §7-C 解消)。
- **`@remotion/captions` の活用**: 現状 externals 登録のみ。F-D-01 (自動字幕) で同パッケージのスキーマを採用すれば標準化メリットあり。
- **音声波形プレビュー**: タイムライン上に音声クリップの波形を描画する機能は競合の標準。本提案では明示しなかったが、F-H-03 (サムネイルストリップ) と同時に検討する価値あり。
- **HDR / 10bit 対応**: 高度な色管理は Remotion / ブラウザ依存で困難。Won't 級だが、提案レポートで触れる価値あり。

## 競合機能引用ルール (Codex CXR-12 NICE 反映)

`3_proposal.md` (at-doc-writer 作成) で競合機能名を出す際は以下を順守する:

1. **製品公式ドキュメント / 製品ページの URL を脚注で参照** (例: Descript Filler Word Removal → https://help.descript.com/hc/en-us/articles/...)。
2. **記憶ベースで書かない**。曖昧な機能名は実物確認後に決定。本計画書で「FCP Storyboard / Premiere Story Mode」など正確性が怪しいものは差し替え済 (F-G-03 → iMovie Storyboards / Premiere Scene Edit Detection)。
3. **確認日を明記** (例: 「Descript 公式 docs 2026-05-18 確認」)。
4. **製品名の表記**は公式表記に合わせる (商標 / 大文字小文字)。

## Codex NICE 未対応項目 (記録)

| ID | NICE 項目 | 取扱 |
|----|----------|------|
| CXR-12 | 競合機能の公式 docs 引用方針 | **反映済**: 上記「競合機能引用ルール」 |
| CXR-13 | §2.2 機能数表記 / §9.3 `5_proposal.md` 誤記 | **反映済**: 「52 機能」→「53 機能」、`5_proposal.md` → `3_proposal.md` |
| CXR-14 | R-Std の UI-only / レンダ表現混在 | **反映済**: §3 凡例に `R-Std (UI のみ)` 明示記法を追加 |
| CXR-15 | トレードオフの定量基準欠如 | **反映済**: §8.7 で fps 目標 / プロキシ条件 / LLM 差分基準などを明文化 |

全 4 件の NICE はすべて反映済。未対応はゼロ。
