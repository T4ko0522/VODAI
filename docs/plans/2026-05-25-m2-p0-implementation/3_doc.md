# 3. Documentation Plan — M2/P0 9 機能 ドキュメント反映構成案

> **本ドキュメントは計画ベースの構成案**。実反映は `3_impl.md` 完了後に at-doc-writer が
> `docs/design/product-design.md` 等を Edit する。コード変更は行わない。

---

## §1 ドキュメント変更マップ

| 対象ファイル | 変更種別 | 変更概要 | 反映タイミング |
|---|---|---|---|
| `docs/implementation/implementation-order.md` | edit | M2/P0 9 機能のチェックボックスを `[x]` に更新。F-B-03 は未チェックのまま残す | 全機能コミット完了後 |
| `docs/design/product-design.md` | edit | §1.2 主要機能 / §6 編集モデル への極薄追記 (詳細は §2.2) | 全機能コミット完了後 |
| `docs/plans/2026-05-25-m2-p0-implementation/3_impl.md` | new | 実装記録 (implementer が書く) | implementer 完了時 |
| `docs/plans/2026-05-25-m2-p0-implementation/3_test.md` | new | テスト記録 (tester が書く) | tester 完了時 |

**変更しないドキュメント**:

| ファイル | 理由 |
|---|---|
| `docs/design/chat-design.md` | チャット LLM 機能の変更なし |
| `docs/design/preference-design.md` | 嗜好メモリ機能の変更なし |
| `docs/plans/2026-05-25-m2-p0-implementation/0_brief.md` | 履歴保持のため編集しない (§0-J に明記) |
| `docs/plans/2026-05-18-video-editing-features-proposal/*` | 旧 Proposal。本 PR スコープ外 |

---

## §2 各ドキュメントの詳細変更案

### §2.1 `docs/implementation/implementation-order.md` — チェックボックス更新

**変更箇所**: 170 行目以降「動画編集機能強化 (2026-05-18 提案レポート由来)」セクション内
「M2 / P0」リスト (185〜194 行) の 9 機能。

**チェックを `[x]` にする行**:

| 行内容 | 変更後 |
|---|---|
| `- [ ] F-A-02 — トラック単位ロック / ソロ / ミュート` | `- [x] F-A-02 — トラック単位ロック / ソロ / ミュート` |
| `- [ ] F-B-05 — 映像フェード描画 (TimelineClip.fadeIn/fadeOut の半実装回収)` | `- [x] F-B-05 — 映像フェード描画 (TimelineClip.fadeIn/fadeOut の半実装回収)` |
| `- [ ] F-C-01 — 既存型 ClipEffects 6 種の描画実装 (半実装回収)` | `- [x] F-C-01 — 既存型 ClipEffects 6 種の描画実装 (半実装回収)` |
| `- [ ] F-D-03 — 字幕スタイルプリセット拡充 (20+ 種)` | `- [x] F-D-03 — 字幕スタイルプリセット拡充 (20+ 種)` |
| `- [ ] F-D-04 — 字幕の一括スタイル変更` | `- [x] F-D-04 — 字幕の一括スタイル変更` |
| `- [ ] F-F-04 — 自動シーン分割 (shots.json で `splitClip` 連打)` | `- [x] F-F-04 — 自動シーン分割 (shots.json で `splitClip` 連打)` |
| `- [ ] F-G-01 — 文字起こしパネル (transcript.json UI 接続)` | `- [x] F-G-01 — 文字起こしパネル (transcript.json UI 接続)` |
| `- [ ] F-G-03 — シーン Storyboard 復活 (`_initialStoryboard` FIXME 解消)` | `- [x] F-G-03 — シーン Storyboard 復活 (`_initialStoryboard` FIXME 解消)` |
| `- [ ] F-I-01 — エクスポート UI 整備 (frontend 側、backend は Phase 6 ✅)` | `- [x] F-I-01 — エクスポート UI 整備 (frontend 側、backend は Phase 6 ✅)` |

**チェックを変更しない行** (F-B-03):

```
- [ ] F-B-03 — トランジション デュレーション GUI 編集
```

→ P1 (F-B-01 と同時実装) まで未チェックのまま維持。

---

### §2.2 `docs/design/product-design.md` — 極薄追記

#### 前提: 実ファイル構造との照合

タスク説明の §2.2 が想定していた「§ エクスポート機能」「§ タイムライン機能」「§ エフェクト」「§ 字幕」「§ 文字起こし」の専用セクションは、
現在の `product-design.md` には存在しない。実構造は以下のとおり。

```
1.1 プロダクト概要 / 1.2 主要機能 (箇条書き)
2.1 目的 / 2.2 非目的
3. 技術スタック / 4. コンポーネント責務 / 5. データ設計
6. 編集モデル (6.1 方針 / 6.2 統合方針)
7. ジョブ設計 / 8. LLM/メモリ設計 (TBD) / 9. セキュリティ / 10. 運用・監視
```

全体 190 行。1〜2% = **実質 2〜4 行が上限**。以下では追記すべき内容を優先度順に選別し、
各変更を逐語レベルで記述する。

#### 優先度 A: §1.2 主要機能 への 2 行追加 (最重要 / 必ず実施)

**理由**: §1.2 は VODAI の機能サマリであり、M2/P0 で初めてユーザーから見える機能 (ClipEffects / Solo / 4K / transcript / storyboard) が追加されるため。

**挿入位置**: 既存の「シーン検出による自動カット点抽出」行の直下に 2 行を追加する。

```diff
 * シーン検出による自動カット点抽出
+* タイムライントラック単位の Mute / Solo / Lock、ClipEffects (brightness / contrast / saturation / hue / blur / grayscale)、映像フェードイン/アウト
+* 文字起こしパネル / シーン Storyboard / 自動シーン分割 (Worker 解析結果の UI 接続)
```

**注**: 4K エクスポートプリセット追加 (F-I-01) と字幕プリセット拡充 (F-D-03 / F-D-04) はこの行に含めると冗長になるため、優先度 B 案として §6 に吸収する。

#### 優先度 B: §6 編集モデル への 1 節追加 (任意 / Phase 5 で判断)

実反映時に優先度 A の 2 行を追記した後、行数が 1〜2% を超えない余裕がある場合のみ実施する。

**挿入位置**: §6.2 統合方針 直後に `6.3 実装済みエフェクト / プリセット` として追加する。

```markdown
### 6.3 実装済みエフェクト・プリセット (M2/P0 時点)

* **ClipEffects**: brightness / contrast / saturation / hue / blur / grayscale (CSS filter として描画)
* **フェード**: fadeIn / fadeOut (秒単位、Remotion `interpolate` による opacity 制御)
* **字幕プリセット**: 20+ 種 (TikTok / YouTube Shorts / ニュース / 強調系)
* **エクスポート解像度**: 1080p / 4K (3840×2160) プリセット (H.265 対応済み)
```

**追記行数合計**:
- 優先度 A のみ: 2 行追加 → 約 1.0%
- A + B 両方: 8 行追加 (見出し 1 + 内容 4 + 前後空行 3) → 約 4.2% (上限を若干超過するため Phase 5 で最終判断)

→ **Phase 5 では優先度 A のみを実施し、B は別 PR 候補として明記する** ことを推奨する。

---

### §2.3 PR description テンプレート案

(Phase 5 で `gh pr create` 時に使用する本文)

```markdown
## Summary

M2/P0 9 機能の実装 (F-B-03 は除外)

## 実装機能

| ID | 機能 | 難易度 |
|---|---|---|
| F-C-01 | ClipEffects 6 種 CSS filter 描画 (brightness / contrast / saturation / hue / blur / grayscale) | S |
| F-B-05 | 映像フェードイン / フェードアウト (opacity interpolate) | S |
| F-A-02 | トラック単位 Lock / Solo / Mute (track-history.ts 追加) | S+ |
| F-D-03 | 字幕スタイルプリセット拡充 (20+ 種、TikTok / Shorts 風) | S |
| F-D-04 | 字幕の一括スタイル変更 (確認ダイアログ + Single Undo) | S |
| F-G-01 | 文字起こしパネル (transcript.json UI 接続) | S |
| F-G-03 | シーン Storyboard (`shots.json` 読み込み、FIXME 解消) | S |
| F-F-04 | 自動シーン分割 (`shots.json` の cut_points_ms で splitClip) | S |
| F-I-01 | エクスポート UI 整備 (4K プリセット追加) | XS |

## 除外した機能

- **F-B-03 (トランジション デュレーション GUI 編集)**: F-B-01 (`<TransitionSeries>` 描画移行) が M2/P1 のため、
  UI のみ実装してもプレビューに反映されない「動作しない UI」になる。P1 で F-B-01 と同一 PR で同時実装する。

## 既知の未対応事項

- **AC-8 の `confidence` 表示**: `shots.json` に `confidence` フィールドが存在しないため、本 PR では実装しない。
  実スキーマは `{ shots: [{ start_ms, end_ms }], cut_points_ms: [...] }` (AC-8 の `{ timestamp_ms, confidence }[]` 記述は誤り)。
- **F-G-01 / F-G-03 / F-F-04 の jobId**: 本 PR では `jobId` を手入力するシンプルな UI とする。
  analysis-store 化 (MediaItem への jobId 紐付け) は M2/P1 で対応。
- **AC-2 の単位表記**: `TimelineClip.fadeIn` / `fadeOut` は型定義 / 既存描画コードに従い **秒単位** で実装。
  AC-2 の「ミリ秒」表記は既存型定義と不整合のため秒として扱う。
- **ClipEffects の `opacity` フィールド**: 既存型の `opacity` を `grayscale` に置換。
  `effects.opacity` の利用箇所はテスト 1 件のみで描画パスには未接続のため回帰なし (§0-B 参照)。

## 動作確認手順

1. `just frontend-dev` で Next.js 起動
2. エディタ画面でクリップを選択 → Inspector パネル → エフェクトスライダーで brightness / contrast 等を操作 → プレビューに反映 (F-C-01)
3. Inspector パネル → fadeIn / fadeOut 入力 → プレビューで clip 冒頭 / 末尾のフェードを確認 (F-B-05)
4. タイムラインのトラックヘッダー → M / S / L ボタンをクリック → Solo ON 時に他トラックが非表示 (F-A-02)
5. テキストクリップを複数選択 → Inspector → 「一括スタイル適用」→ 確認ダイアログ → 適用 (F-D-04)
6. サイドバー「Transcript」タブ → jobId 入力 → 文字起こし一覧 → クリックでプレイヘッドジャンプ (F-G-01)
7. サイドバー「Storyboard」タブ → jobId 入力 → シーンサムネイル一覧 → クリックでジャンプ (F-G-03)
8. Storyboard パネル → 「自動シーン分割」→ クリップが cut_points_ms で分割 → Undo で元に戻る (F-F-04)
9. エクスポートダイアログ → 解像度プリセットに「4K (3840×2160)」が表示 → 選択して API ペイロード確認 (F-I-01)

## Test plan

- [ ] `pnpm --dir frontend test --run` (Vitest 全 pass)
- [ ] `pnpm --dir frontend lint` (ESLint 全 pass)
- [ ] `pnpm --dir frontend build` (Build 全 pass)
- [ ] F-C-01〜F-I-01 の手動動作確認 (上記手順)
```

---

## §3 反映のタイミング (Phase 順)

| タイミング | 作業 | 担当 |
|---|---|---|
| **Phase 3 中** (現在) | 本構成案 `3_doc.md` のみ作成。実 docs は変更しない | at-doc-writer |
| **Phase 3R レビュー後** | BLOCKER があれば §2 の変更案を修正 | at-doc-writer |
| **Phase 5 集約** | `implementation-order.md` と `product-design.md` を実反映 → ドキュメント更新コミット (1 件) | at-doc-writer |
| **PR 作成** | §2.3 の PR description テンプレートを `gh pr create -F -` で使用 | Phase 5 担当 |

---

## §4 リスク

| リスク | 対策 |
|---|---|
| `product-design.md` の追記が 1〜2% を超える | 優先度 A (2 行) のみを実施し、優先度 B (§6.3 追加) は別 PR 候補としてスキップする |
| 既存記述との矛盾 | 追記前に実ファイルを再読し、「H.265 未対応」等の記述がないことを確認してから編集する |
| `implementation-order.md` の行番号が実装後にズレる | Edit 時は行番号ではなく `[ ] F-A-02` 等のテキストマッチで old_string を指定する |
| PR description の「除外機能 / 未対応事項」漏れ | §2.3 を Phase 5 で `3_impl.md` の内容と突き合わせて最終確認する |

---

## §5 補足 / 未確定事項

- `docs/design/product-design.md` §8 LLM/メモリ設計が「TBD」のままだが、本 PR では触らない。
- F-G-01 / F-G-03 の `analyze-api.ts` fetch 関数追加は実装コミットに含まれるが、ドキュメントへの明記は今回スコープ外。
- 字幕プリセットの日本語ラベル (i18n) は将来課題として設計書への追記を見送る。
