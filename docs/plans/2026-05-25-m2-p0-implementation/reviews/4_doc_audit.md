# 4_doc_audit.md — Phase 4 ドキュメント整合性監査

**監査日**: 2026-05-25  
**ブランチ**: feat/m2-p0-video-editing  
**監査者**: at-doc-auditor

---

## 監査対象

| ファイル | 種別 |
|---|---|
| `docs/design/product-design.md` | 主対象 (A) |
| `docs/design/chat-design.md` | 変更対象外を確認 (A) |
| `docs/design/preference-design.md` | 変更対象外を確認 (A) |
| `docs/implementation/implementation-order.md` | 主対象 (C) |
| `frontend/src/features/editor/CLAUDE.md` | 主対象 (D) |
| `docs/plans/2026-05-25-m2-p0-implementation/3_doc.md` | 整合チェック (E) |
| `docs/plans/2026-05-18-video-editing-features-proposal/` | 連続性確認 (外) |

---

## 概要

- 監査対象: 上記 7 ファイル / グループ
- 乖離件数: BLOCKER 0 / MUST 2 / NICE 3

---

## 検出された乖離 / 古い記述 / 矛盾

### [MUST] D-1: `implementation-order.md` M2/P0 チェックボックスが未更新

- 該当: `docs/implementation/implementation-order.md:185-194`
- 現状: 9 件すべてが `[ ]` のまま (未完了表記)
- 実装: 本 PR (コミット 2〜10 + BLOCKER 修正) で 9 件すべて実装完了。F-B-03 は計画通り除外
- 推奨修正 (Phase 5 で反映):
  - `3_doc.md §2.1` の変更表に従い、以下 9 行を `[x]` に更新する
    - F-A-02 / F-B-05 / F-C-01 / F-D-03 / F-D-04 / F-F-04 / F-G-01 / F-G-03 / F-I-01
  - F-B-03 は `[ ]` のまま維持 (P1 で F-B-01 と同時実装予定)
  - `implementation-order.md:193` の `_initialStoryboard FIXME 解消` という括弧書きは、実装では `initialStoryboard` パラメータを削除済みのため、記述を `(FIXME 解消済み)` に変更するか、そのままの歴史記述として残すか Phase 5 で判断する

### [MUST] D-2: `product-design.md §1.2` に M2/P0 ユーザー可視機能が未反映

- 該当: `docs/design/product-design.md:20-30` (§1.2 主要機能)
- 現状: M2/P0 で初めてユーザーから見える機能 (ClipEffects 6 種 / Mute-Solo-Lock / 映像フェード / 4K エクスポート / Transcript パネル / Storyboard パネル / 自動シーン分割) について記述なし
- 実装: 本 PR で上記機能がすべて実装・描画確認済み
- 推奨修正 (Phase 5 で反映):
  - `3_doc.md §2.2 優先度 A` に従い、「シーン検出による自動カット点抽出」行の直下に 2 行追加
  ```
  * タイムライントラック単位の Mute / Solo / Lock、ClipEffects (brightness / contrast / saturation / hue / blur / grayscale)、映像フェードイン/アウト
  * 文字起こしパネル / シーン Storyboard / 自動シーン分割 (Worker 解析結果の UI 接続)
  ```
  - 4K エクスポートプリセット・字幕プリセット拡充 (F-D-03/F-D-04) は §6 への追記 (優先度 B) として別途判断

---

## 確認済み / 問題なし

以下の懸念事項は調査の結果、実装と一致していることを確認した。

| 懸念 | 結果 |
|---|---|
| `product-design.md` や設計書に `ClipEffects.opacity` の記述が残っているか | 記述なし。設計書は元々フィールドを列挙していないため陳腐化なし |
| `720p/1080p のみ` と書かれたエクスポート記述が残っているか | 設計書に解像度の具体値記述なし。陳腐化なし |
| `isSolo` の言及不足 | 設計書はトラック型フィールドを列挙していない。陳腐化なし |
| `chat-design.md` への影響 | 本 PR はチャット LLM 機能に変更なし。不整合なし |
| `preference-design.md` への影響 | 本 PR は嗜好メモリ機能に変更なし。不整合なし |
| `docs/design/m2/` への影響 | M2 (観測性/Phase 9/セキュリティ) 設計書と本 PR は別系統。不整合なし |

---

## 軽微な指摘 (NICE)

### [NICE] D-3: `editor/CLAUDE.md` panels 記述が追加パネルを反映していない

- 該当: `frontend/src/features/editor/CLAUDE.md:16`
- 現状: `# サイドパネル群（メディア, テキスト, インスペクタ, チャット, エラー）`
- 実装: 本 PR で `PanelTranscript` (F-G-01) / `PanelStoryboard` (F-G-03) が追加された。サイドバービューに `"transcript"` / `"storyboard"` が追加されている
- 推奨修正: `（メディア, テキスト, インスペクタ, チャット, 文字起こし, Storyboard, エラー）` に更新
- 補足: `track-history.ts` の新設 (F-A-02 §0-H) も「変更時の注意」に一言あると望ましい

### [NICE] D-4: `editor/CLAUDE.md` データフロー図に新規パネルが未記載

- 該当: `frontend/src/features/editor/CLAUDE.md:27-34` (主要なデータフロー)
- 現状: `Panels → メディア / テキスト / インスペクタ / チャット`
- 実装: 上記に加えて transcript / storyboard が配線されている
- 推奨修正: `Panels → メディア / テキスト / インスペクタ / チャット / 文字起こし / Storyboard` に更新

### [NICE] D-5: `implementation-order.md:191` F-F-04 説明文が実装手法と相違

- 該当: `docs/implementation/implementation-order.md:191`
- 現状: `F-F-04 — 自動シーン分割 (shots.json で \`splitClip\` 連打)`
- 実装: `handleAutoSplitFromShots` は既存 `handleSplitClip` を呼ばず、分割算術を内部実装して 1 回だけ `commitTimelineChange` を呼ぶ設計を採用 (3_impl.md §0-D 参照)。「splitClip 連打」は実装と一致しない説明
- 推奨修正: チェックボックスを `[x]` に更新する Phase 5 の際に、説明文を `自動シーン分割 (shots.json の cut_points_ms から一括分割)` 程度に改める

---

## 旧提案レポートとの連続性チェック

`docs/plans/2026-05-18-video-editing-features-proposal/` (前回パイプライン) で「型あり描画なし」と記録された機能の解消状況を確認した。

| 機能 | 旧レポート状態 | 本 PR 後の状態 |
|---|---|---|
| ClipEffects 6 種描画 (F-C-01) | 型あり / CSS filter 未配線 | 実装済み (`clip-effects-css.ts` + `clip-sequence.tsx`) |
| 映像フェード (F-B-05) | 型あり / opacity interpolate 未配線 | 実装済み (`clip-fade.ts` + VideoClipBody) |
| ロック/ソロ/ミュート (F-A-02) | フラグ型なし | `Track.isSolo` 追加 + M/S/L ボタン UI 実装済み |
| Storyboard FIXME (F-G-03) | `initialStoryboard` FIXME デッドコード | パラメータ削除済み + storyboard パネル実装済み |

ロードマップとの一致: 旧提案で「M2/P0」と分類された 9 機能 (F-B-03 を除く) がすべて本 PR で実装完了。連続性に問題なし。

---

## 3_doc.md 構成案との整合チェック

| 項目 | 3_doc.md の記述 | 実装との整合 |
|---|---|---|
| §2.1 チェック対象 9 件 | F-A-02 / F-B-05 / F-C-01 / F-D-03 / F-D-04 / F-F-04 / F-G-01 / F-G-03 / F-I-01 | 3_impl.md コミット 2〜10 と 1:1 対応。整合 |
| F-B-03 は除外 | 「P1 で F-B-01 と同時実装」と明記 | 実装なし。整合 |
| §2.2 優先度 A 2 行追記 | `grayscale` 含む 6 種 / Solo/Mute/Lock / Fade / Transcript / Storyboard / 自動分割 | 実装機能と一致。整合 |
| §2.2 優先度 B は別 PR 候補 | 4K / 字幕プリセット / §6.3 節追加 | Phase 5 で最終判断。整合 |
| §4 リスク「H.265 未対応の記述確認」 | 事前確認を推奨 | `product-design.md` に H.265 の言及なし。リスク顕在化なし |

差異: なし。3_doc.md の構成案は実装結果と整合している。

---

## Phase 5 反映優先度

| 優先度 | 件数 | 内容 |
|---|---|---|
| High (MUST) | 2 | D-1 `implementation-order.md` M2/P0 チェックボックス 9 件更新 / D-2 `product-design.md §1.2` 主要機能 2 行追記 |
| Med (NICE) | 3 | D-3 `editor/CLAUDE.md` panels 行更新 / D-4 `editor/CLAUDE.md` データフロー更新 / D-5 F-F-04 説明文修正 |
| Low | 0 | - |

---

## 判定

- **本 PR ブロック要因**: 0 件
- **Phase 5 反映で解消可能な乖離**: MUST 2 件 (D-1, D-2) は at-doc-writer がすでに `3_doc.md` で変更案を準備済み
- **NICE 3 件** (D-3, D-4, D-5) は `editor/CLAUDE.md` と `implementation-order.md` の補足修正。任意だが次の PR 前に更新推奨
- `docs/design/chat-design.md` / `docs/design/preference-design.md` / `docs/design/m2/*.md` は本 PR 対象外の変更がなく、整合性に問題なし
