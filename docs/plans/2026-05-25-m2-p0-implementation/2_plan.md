# 2. Plan — M2/P0 9 機能 実装計画 (User Gate 2026-05-25 確定版)

## ゴール

`feat/m2-p0-video-editing` worktree において M2/P0 **9 機能** (F-C-01 / F-B-05 / F-A-02 / F-D-03 / F-D-04 / F-G-01 / F-G-03 / F-F-04 / F-I-01) を **frontend に閉じた 1 PR** で完成させる。1 機能 = 1 コミット (gitmoji 付き) を厳守し、Vitest によるユニット / コンポーネントテストを各機能に付随させる。

> **User Gate 2026-05-25**: 当初 10 機能から **F-B-03 を本 PR スコープから除外**。0_brief.md は履歴保持のため変更しない。除外の根拠と P1 復活方針は §0-J を参照。

## スコープ

- **やる**: 0_brief.md §スコープ表の 10 機能のうち **F-B-03 を除いた 9 機能**。共通 fetch 関数 (`analyze-api.ts`) の先行追加、`docs/design/product-design.md` の極めて薄い追記 (機能フラグ追加レベル) を許容する。
- **やらない**: M2/P1 以降、F-B-03 (P1 で F-B-01 と同時実装)、`backend/` (Go) / `worker/` (Python) のコード変更、`worker` 解析 JSON スキーマ変更、E2E (Playwright)、`<TransitionSeries>` 採用 (F-B-01) 等の描画ロジック改修、新規ドメインディレクトリ作成、共通化のための抽象化レイヤー追加。

---

## §0 解釈ズレの確定 (User Gate 反映版 / §0-A〜§0-J)

> 本節は **AC ファイル自体は触らず**、`2_plan.md` 内で「読み替えルール」を確定する。実装者はここに従う。  
> User Gate 2026-05-25 で BLOCKER 3 件 / MUST 8 件すべて確定済み。

### §0-A 乖離 1: 3_impl.md の F-ID 不一致 (確定済み)

- `docs/plans/2026-05-18-video-editing-features-proposal/3_impl.md` §2 の F-D-03 / F-D-04 / F-F-04 は別機能 (フレーム単位ジャンプ / スナップ精度 / AI ハイライト) のコードスケッチ。
- **本 PR では `0_brief.md` を SSoT とする**。`3_impl.md` の該当節は **参照しない**。`2_plan.md` の各機能節と `2_plan.md (2026-05-18 版)` の機能カタログ (F-D-03=字幕プリセット、F-D-04=字幕一括変更、F-F-04=自動シーン分割) のみを参照する。

### §0-B 乖離 2: `ClipEffects` 型 vs AC-1 (opacity ↔ grayscale)

**現状確認 (grep 結果)**:
- 既存型: `{ brightness, contrast, saturation, hue, blur, opacity }` (`types.ts:18-25`)
- `effects.opacity` の実利用箇所: **テストファイル 1 件のみ** (`timeline-data-codegen.test.ts:91`)。描画パス / GUI からは未参照
- AC-1 の指定: `{ brightness, contrast, saturation, hue, blur, grayscale }`

**選択肢比較**:

| 案 | 内容 | メリット | デメリット |
|---|---|---|---|
| (a) | `opacity` 残し `grayscale` 追加 (7 種化) | 既存型を壊さない | 半実装 `opacity` を未配線で残す。CLAUDE.md「後方互換性は明示要望なし限り作らない」原則に反する |
| (b) | AC-1 を「opacity 含む 6 種」に読み替え | 型ノータッチ | `grayscale` が永久に未対応。チャット LLM が CSS filter として `grayscale` を要求した時に詰む。`fadeIn`/`fadeOut` (F-B-05) と `opacity` が役割重複 |
| (c) | **`opacity` を `grayscale` に置換 (6 種維持)** | AC-1 完全充足 / `fadeIn`/`fadeOut` と役割重複しない / 半実装の死蔵を解消 | 既存テスト 1 件 (`timeline-data-codegen.test.ts:91`) の更新が必要 |

**採用**: **(c) `opacity` → `grayscale` 置換**。

**理由**:
- `effects.opacity` は描画にも UI にも繋がっておらず、置換しても回帰なし
- F-B-05 で実装する `fadeIn`/`fadeOut` (秒単位、`interpolate` 由来の opacity) が「動画全体の透明度」を担うため、`effects.opacity` (静的な不透明度) は重複機能 (CLAUDE.md「補助経路を作らない」原則違反になる)
- 既存テストの値を 6 種すべて指定する形 (`grayscale: 0`) に書き換えるだけで済む

**CSS filter 変換表 (最終確定)**:
- `brightness`: 範囲 -100..100 / デフォルト 0 → `brightness(${1 + v/100})`
- `contrast`: 範囲 -100..100 / デフォルト 0 → `contrast(${1 + v/100})`
- `saturation`: 範囲 -100..100 / デフォルト 0 → `saturate(${1 + v/100})`
- `hue`: 範囲 -180..180 / デフォルト 0 → `hue-rotate(${v}deg)`
- `blur`: 範囲 0..20 / デフォルト 0 → `blur(${Math.max(0,v)}px)`
- `grayscale`: 範囲 0..100 / デフォルト 0 → `grayscale(${v/100})`

**全リポジトリ grep 結果 (Codex MUST-3 検証として実施)**:
- `frontend` 内 `effects.opacity` 利用箇所: **1 件のみ** (`frontend/src/features/editor/domains/preview/__tests__/timeline-data-codegen.test.ts:91`)
- `backend/` / `worker/` 内 `effects.opacity` 利用箇所: **0 件** (関心レイヤー外なので想定通り)
- `ClipEffects` 型の参照箇所: `frontend/src/features/editor/types.ts:18` (定義) / `types.ts:46` (`TimelineClip.effects?: ClipEffects` 参照) の 2 件のみ。描画 / GUI 経路への配線は皆無

→ 置換による回帰リスクは検証済みでゼロ。**User Gate 2026-05-25 で承認済み**。

### §0-C 乖離 3: `shots.json` スキーマ vs AC-8

**確定スキーマ** (`worker/src/video/scenes.py:56-63` で確認済み):
```jsonc
{
  "detector": "...",
  "threshold": 0.27,
  "shots": [{ "start_ms": 0, "end_ms": 1234 }, ...],
  "cut_points_ms": [1234, 5678, ...]
}
```

**AC-8 の `{ timestamp_ms, confidence }[]` 記述は誤り**。本計画では下記の通り読み替える:

- **F-G-03 (Storyboard 表示)**: `shots[].start_ms` を起点に各シーンのサムネイル列を表示する (`end_ms` は次シーンの境界として補助利用)
- **F-F-04 (自動分割)**: `cut_points_ms[]` をループして `splitClip` を呼ぶ (絶対時刻 ms → 秒変換)

`confidence` は worker 側で出力されないため UI で表示しない。AC-8 受入確認時は「サムネイルクリックでジャンプ」「FIXME 解消」のみを判定基準とする (confidence 表示は本 PR スコープ外)。

**PR description 補足**: 「`shots.json` に `confidence` フィールドが存在しないため、AC-8 記載の confidence 表示は本 PR では実装しない」と明記する (Codex MUST-1)。

### §0-D 乖離 4 (advisor 指摘): F-F-04 の AC-9 内部矛盾

AC-9 は「1 アクション = 1 Undo」かつ「既存 `splitClip` を変更しない」と書かれているが、`handleSplitClip` は内部で `commitTimelineChange` を呼ぶため **N 回呼ぶと N 件履歴に積まれる** (リテラルには両立不可能)。さらに ID 生成が `Date.now()-split` で同期ループでは衝突する。

**採用解釈 (確定)**:
- 「`splitClip` を変更しない」= 既存関数の **シグネチャ / 内部ロジックを保持** し、別関数 `handleAutoSplitFromShots` を `use-timeline-state.ts` に **新規追加** する。
- `handleAutoSplitFromShots` は `splitClip` の **分割算術 (offset 補正・duration 分割)** を内部参照しつつ、**最終 diff を 1 回だけ `commitTimelineChange` に渡す**。
- ID 衝突は `clip-${Date.now()}-split-${idx}-${random}` で回避。

シグネチャ:
```ts
handleAutoSplitFromShots: (clipId: string, cutPointsMs: number[]) => void;
```

AC-9 リテラル (「`splitClip` を変更しない」かつ「1 Undo」) は両立不可能なため上記読み替えを採用する。**User Gate 2026-05-25 で承認済み** (Codex MUST-5)。

### §0-E 乖離 5 (advisor 指摘): jobId のソース

**現状**: `panel-analysis.tsx` が `LocalJob` 配列をコンポーネントローカル state に持つ。`jobId` はパネル内に閉じている。

**確定**:
- 本 PR では `jobId` の共有ストア化は **やらない** (新規抽象化禁止原則)
- F-G-01 / F-G-03 / F-F-04 の各パネルは、**`jobId` 入力フィールド (テキスト or media 選択 → analyze 経由で取得した jobId を貼る)** を持つシンプルな UI とする
- これは P1 (M2/P1) で「jobId を MediaItem に持たせる」「analysis-store を導入する」等の本格対応する。
- 実装者は P1 への移行を意識して、`getAnalyzeTranscript(jobId)` / `getAnalyzeShots(jobId)` を pure fetcher として書く (jobId 取得手段に依存しない形)

### §0-F 乖離 6 (advisor 指摘): AC-5 の配置先パスと「新規ディレクトリ禁止」の衝突

AC-5 は「`frontend/src/features/editor/domains/text/` 配下に配置」と指定。`0_brief.md` 実装方針は「新規ディレクトリ / 抽象化を導入しない」。

**採用解釈**: **既存 `domains/panels/components/` 配下に `text-presets.ts` を新設** し、`panel-presets.tsx` がそれを import する形にする。

**理由**:
- `domains/text/` の新設は新規ドメイン作成に該当し `0_brief.md` 違反
- 用途 (`TextPreset` 配列定義) は既存 `panel-presets.tsx` に完全に閉じている
- 字幕プリセット拡充は P1 で「テキスト選択 UI」を分割する際に `domains/panels/` 内で再編する余地を残す
- 本決定は §0 に明記して AC-5 の配置先指定からの逸脱を可視化する

**User Gate 2026-05-25 で承認済み** (Codex BLOCKER-1)。

### §0-G 乖離 7: AC-2 の単位記述 (ミリ秒 vs 秒)

**現状確認**:
- AC-2: 「`TimelineClip.fadeIn` / `fadeOut` (**ミリ秒**) が ...」
- 型定義 (`types.ts:48-49`): `fadeIn?: number // Duration in **seconds** for fade-in`
- 既存描画 (`timeline-clip.tsx:137`): `width: ${clip.fadeIn * zoomLevel}px` — `zoomLevel` は px/sec なので **秒前提**

**採用**: **AC-2 のミリ秒記述は誤り**。型コメントと既存描画コードに従い **秒単位** として扱う。

**理由**:
- 型定義および既存 UI のフェードインジケーター描画が秒単位
- AC-2 の他の項目 (interpolate / クランプ) は単位非依存なので、秒として実装しても受入条件全体は満たせる
- 仮にミリ秒に変更すると既存 `timeline-clip.tsx:137` の表示が 1000 倍になる → 既存挙動の regression

**PR description 補足**: 「`TimelineClip.fadeIn` / `fadeOut` は **秒単位**で扱う。AC-2 のミリ秒表記は型定義 / 既存描画コードと不整合のため秒として実装した」と明記する (Codex MUST-2)。

### §0-H 乖離 8: AC-3 の Undo 実装方針 (track-history 新設)

**現状**: `commitTimelineChange` は `TimelineClip[]` 専用で `Track[]` には非対応。AC-3 はリテラルには「`commitTimelineChange` に通す」と書かれているが、対象が clip ではなく track のため `commitTimelineChange` をそのまま使うのは不可能。

**採用**: **track-history.ts を新規追加** (`timeline-history.ts` パターンを踏襲)、`commitTrackChange(updater)` を提供。Track の Undo/Redo を独立した履歴で管理する。

**理由**:
- AC-3 の意図 (「Solo を間違えて押した時に戻せる」) を達成するには Track 履歴が必須
- `commitTimelineChange` の Track 対応は API シグネチャ変更を伴い影響範囲大。本 PR では新規 hook 拡張のみで対応
- 将来的に clip + track を統合した `commitProjectChange` に移行する余地を残す

**0_brief.md 原則からの逸脱を明示**:
- `0_brief.md` 実装方針「新規ディレクトリ / 抽象化を導入しない」に部分的に抵触するが、これは AC-3 の Undo 要件を満たすための **最小限の新規ファイル追加** (`track-history.ts` 単独) であり、抽象化レイヤー / 共通 API 化は行わない。`timeline-history.ts` をコピーベースに同パターンで実装し、関心を分離する。

**User Gate 2026-05-25 で承認済み** (Codex BLOCKER-2)。

### §0-I コミット数の確定

- 0_brief.md「機能ごと 1 コミット」 = 当初 10 コミット → F-B-03 除外で **9 機能 = 9 コミット**
- 本計画では §3-A の決定に基づき、**機能ではない準備コミット 1 件** (analyze-api.ts fetch 関数追加) を加える
- ドキュメント追記コミットは 0〜1 件 (`implementation-order.md` のチェック追加程度のみ)
- **合計 10〜11 コミット** が目安。実装者は §4 コミット計画を厳守する

### §0-J BLOCKER-3 確定: F-B-03 (トランジション GUI 編集) を本 PR から除外

**決定**: F-B-03 (トランジション デュレーション GUI 編集 / 両端ドラッグ) を **本 PR スコープから外す**。

**理由**:
- F-B-01 (`<TransitionSeries>` 描画移行) は M2/P1 マイルストーンに割り当て済みであり、本 PR では実施しない
- F-B-01 未実装の状態で F-B-03 (UI ドラッグハンドル) のみ実装しても、**duration を変更してもプレビューに反映されない**「動作しない UI」になる
- 「動作しない UI を本番に出さない」方針 (ユーザー判断)。F-B-01 と F-B-03 は P1 で **同一 PR で同時実装**する

**取り扱い**:
- 0_brief.md は履歴保持のため **編集しない** (M2/P0 10 機能の記述はそのまま残る)
- §1 から F-B-03 セクションは削除し、跡地に「除外」マークを残す
- §4 コミット計画から F-B-03 を削除
- §6 / §7 の AC-4 行を「P1 で対応 / 本 PR 未実装」に更新
- 機能数表記は全体的に「10 機能 → **9 機能**」に統一

**User Gate 2026-05-25 で承認済み** (Codex BLOCKER-3)。

---

## §1 各機能の詳細実装計画 (9 機能 / F-B-03 は §0-J で除外)

> 各機能は **Red → Green → Refactor** の TDD で進める。テスト先行で書き、失敗確認後に実装、緑化は §5 の節目チェックで保証する。

### F-C-01: ClipEffects 6 種 CSS filter 描画 (Difficulty: S)

**触るファイル**:
- `frontend/src/features/editor/types.ts:18-25` (edit) — `opacity` を `grayscale` に置換
- `frontend/src/features/editor/domains/preview/compositions/clip-sequence.tsx:136-142` (edit) — `mediaStyle` に CSS filter 文字列を追加
- `frontend/src/features/editor/domains/preview/utils/clip-effects-css.ts` (add) — `effectsToFilterString(effects: ClipEffects): string` を切り出す
- `frontend/src/features/editor/domains/preview/utils/__tests__/clip-effects-css.test.ts` (add) — unit test
- `frontend/src/features/editor/domains/preview/__tests__/timeline-data-codegen.test.ts:91` (edit) — `opacity: 100` を `grayscale: 0` に置換
- `frontend/src/features/editor/domains/panels/components/inspector-panel.tsx` (edit) — 6 種のスライダー UI を追加 (既存 `fadeIn`/`fadeOut` スライダー直下に配置)

**コントラクト**:
```ts
// clip-effects-css.ts
export function effectsToFilterString(effects: ClipEffects | undefined): string | undefined;
// undefined 入力 → undefined を返す (default 値時は filter を発行しない)
// brightness=0,contrast=0,...,grayscale=0 → undefined (全部デフォルトなら filter なし)
// brightness=10 → "brightness(1.1)"
// 複数指定 → "brightness(1.1) contrast(1.2) grayscale(0.5)"
```

**データフロー**:
- `effects` (TimelineClip) → `effectsToFilterString` → `mediaStyle.filter` (`OffthreadVideo` / `Img` に適用)
- inspector の Slider → `handleClipUpdate(id, { effects: { ...prev, brightness: v } })` → 再描画

**`use client` 判断**: `clip-effects-css.ts` は pure function (server OK)。inspector-panel.tsx は既に `"use client"`

**既存パターン再利用**:
- スライダー UI は既存 `fadeIn`/`fadeOut` スライダーと同形 (`inspector-panel.tsx:1282-1340` 周辺) — Slider + 数値入力 + リセットボタンの組
- インポートする CSS filter 関数群は単一ファイルにまとめ、`memo` でラップしない (純関数)

**エッジケース**:
- すべてのフィールドが default → filter undefined (browser に空文字列を渡さない)
- `blur` 負値 → `Math.max(0, v)` でクランプ
- `hue` 範囲外 → 範囲外でも `deg` 単位なので CSS が処理 (バリデーションは inspector の Slider 側で `min`/`max` を設定)

**テスト計画 (Red → Green)**:
1. `clip-effects-css.test.ts`:
   - default 値のみ → `undefined`
   - `brightness: 50` → `"brightness(1.5)"`
   - `contrast: -50` → `"contrast(0.5)"`
   - `saturation: 0, hue: 90` → `"hue-rotate(90deg)"` (hue のみ)
   - `blur: 5` → `"blur(5px)"`
   - `grayscale: 100` → `"grayscale(1)"`
   - 複数組み合わせ → 空白区切りで連結 (順序固定)
   - `blur: -3` → `"blur(0px)"` (クランプ)
2. `clip-sequence.test.tsx` 追加ケース:
   - `effects: { brightness: 10, ... }` → `mediaStyle.filter` が文字列に含まれる
   - `effects` 未指定 → `mediaStyle.filter` が undefined

**コミット案**: `feat(editor): ✨ ClipEffects 6 種 CSS filter 描画を実装 (F-C-01)`

**LOC 目安**: 約 250 行 (utils 50 / inspector 130 / test 70) — S サイズ

---

### F-B-05: 映像フェードイン / フェードアウト (Difficulty: S)

**触るファイル**:
- `frontend/src/features/editor/domains/preview/compositions/clip-sequence.tsx` (edit) — `<Sequence>` 直下に **inner component (例: `<VideoClipBody>`)** を切り出し、その内側で `useCurrentFrame()` を呼んで opacity を `interpolate` で算出 (詳細は下記「重要設計判断」)
- `frontend/src/features/editor/domains/preview/utils/clip-fade.ts` (add) — `computeFadeOpacity(frame, durationFrames, fadeInFrames, fadeOutFrames): number`
- `frontend/src/features/editor/domains/preview/utils/__tests__/clip-fade.test.ts` (add) — unit test
- `frontend/src/features/editor/domains/preview/compositions/__tests__/clip-sequence.test.tsx` (edit) — fade ケース追加

**コントラクト**:
```ts
// clip-fade.ts
export function clampFadeFrames(
  fadeInFrames: number,
  fadeOutFrames: number,
  durationFrames: number,
): { fadeIn: number, fadeOut: number };
// fadeIn + fadeOut > duration → 比率に応じて縮小 (AC-2 の境界クランプ)

export function computeFadeOpacity(
  frame: number,
  durationFrames: number,
  fadeInFrames: number,
  fadeOutFrames: number,
): number; // 0..1
```

**データフロー**:
- `clip.fadeIn` (秒) → `Math.round(fadeIn * fps)` フレーム → `interpolate(frame, [0, fadeInFrames], [0, 1])` で算出
- 結果を `mediaStyle.opacity` に適用 (F-C-01 の filter とは独立)

**重要設計判断**:
- `clip-sequence.tsx` は **`<Sequence>` の内側で `useCurrentFrame()` を呼ぶ**形にリファクタする。現状 `useCurrentFrame` は TextOverlay 用ヘルパー内のみで使用されている。Video/Image レンダリング用に **`<Sequence>` 直下に専用 inner component を切り出す** (関数コンポーネントとして `<VideoClipBody>` 等)。これにより relative frame を取得できる
- 内側コンポーネント分割なしで `useCurrentFrame` を呼ぶと `<Sequence>` の relative frame が取れない (Remotion 仕様)

**`use client` 判断**: `clip-fade.ts` pure function (server OK)。`clip-sequence.tsx` は Remotion の hook を使うので Remotion 環境内 (client-only)

**既存パターン再利用**:
- TextOverlay 内の `interpolate` パターン (`clip-sequence.tsx:18-21`) を踏襲
- `extrapolateLeft: "clamp", extrapolateRight: "clamp"` を明示

**エッジケース**:
- `fadeIn === 0 && fadeOut === 0` → opacity = 1 (filter 発行しない)
- `fadeIn + fadeOut > duration` → 比率縮小 (合計が duration を超えない)
- `fadeIn` のみ → exit 時の opacity は 1
- `duration === 0` クリップは描画自体されない (現状の `Math.max(1, ...)` で防御済み)

**テスト計画**:
1. `clip-fade.test.ts`:
   - `clampFadeFrames(30, 30, 100)` → `{30, 30}` (合計 < duration)
   - `clampFadeFrames(60, 60, 100)` → `{50, 50}` (合計 > duration、比率縮小)
   - `clampFadeFrames(150, 0, 100)` → `{100, 0}` (single side > duration)
   - `computeFadeOpacity(0, 100, 30, 30)` → 0
   - `computeFadeOpacity(15, 100, 30, 30)` → 0.5
   - `computeFadeOpacity(30, 100, 30, 30)` → 1
   - `computeFadeOpacity(85, 100, 30, 30)` → 0.5 (fadeOut 中)
   - `computeFadeOpacity(100, 100, 30, 30)` → 0
   - fadeIn=0 → 開始から opacity=1
2. `clip-sequence.test.tsx`:
   - `fadeIn: 1, fadeOut: 1, duration: 5` の clip → 描画される (regression)

**コミット案**: `feat(editor): ✨ 映像フェードイン/アウト描画 (opacity interpolate, F-B-05)`

**LOC 目安**: 約 180 行 — S サイズ

---

### F-A-02: トラック単位 ロック / ソロ / ミュート (Difficulty: S)

**ミュート / ソロ / ロックのセマンティクス (User Gate 確定 / Codex MUST-6)**:

| 状態 | 映像 | 音声 | 編集操作 |
|---|---|---|---|
| **ミュート** (`track.isMuted`) | 描画継続 (表示) | 非出力 (volume=0) | 通常編集可 |
| **ソロ** (`track.isSolo`) | 選択 Track 以外を描画スキップ | 選択 Track 以外を音声出力スキップ | 通常編集可 |
| **ロック** (`track.isLocked`) | 描画継続 | 出力継続 | ドラッグ / リサイズ不可 (既存 `clip.isLocked || track.isLocked` 判定で実装済み) |

- ミュートは **音声のみ無効化**。映像は引き続き表示される (ビデオ編集ソフトの一般的な挙動)
- ソロは **選択 Track 以外を映像・音声ともにスキップ** (映像も非表示)。複数 Solo は OR で扱い、Solo 付きトラックすべてを表示
- Solo + Mute 両方 ON のトラック → Solo は満たすので描画される、ただし音声は Mute により 0
- 描画スキップは `main-composition.tsx` の派生計算 (`hasSolo ? filter(isSolo) : all`) で実現する。state を追加しない

**触るファイル**:
- `frontend/src/features/editor/types.ts:55-62` (edit) — `Track` に `isSolo?: boolean` 追加
- `frontend/src/features/editor/domains/preview/compositions/main-composition.tsx` (edit) — `tracks.some(t => t.isSolo)` 判定 → solo フィルタを **描画時計算** (派生 state 禁止)
- `frontend/src/features/editor/domains/timeline/components/timeline.tsx` または `timeline-track-header.tsx` (add) — M/S/L ボタン
- `frontend/src/features/editor/domains/timeline/components/__tests__/track-header.test.tsx` (add) — ボタン操作テスト
- `frontend/src/features/editor/domains/preview/compositions/__tests__/main-composition.test.tsx` (add) — solo フィルタテスト

**コントラクト**:
- `Track` 型に `isSolo?: boolean` 追加 (既存 `isMuted?` / `isLocked?` と同形)
- `main-composition.tsx` の描画は:
  ```ts
  const hasSolo = sortedTracks.some(t => t.isSolo);
  const visibleTracks = hasSolo ? sortedTracks.filter(t => t.isSolo) : sortedTracks;
  // muted: ClipSequence 側で audio-track または video の volume を 0 にする (映像は描画継続)
  ```
- `clip-sequence.tsx` 側で `track.isMuted` の場合に `volume = 0` を渡す (`OffthreadVideo` / `Audio`)。映像レンダリングはそのまま続行 (audio-only mute セマンティクスの実装ポイント)
- 単一の `TrackRow` 内で M/S/L ボタンを縦並びまたは横並びで配置 (aria-label 必須)
- ロックされたトラックのクリップ: 既存 `timeline-clip.tsx:52` で `isLocked = clip.isLocked || track.isLocked` 判定済み → そのまま機能する

**データフロー**:
- ボタンクリック → `handleTrackUpdate(trackId, { isSolo: !track.isSolo })` → setTracks
- **Undo/Redo は handleTrackUpdate の方の追加対応が必要**: 現在 `handleTrackUpdate` は履歴に積まない。AC-3 「Undo / Redo 対象として `commitTimelineChange` に通す」を満たすには Track 履歴も必要。
- ただし `commitTimelineChange` は `TimelineClip[]` 専用。**Track の Undo は現状サポートされていない**。本 PR では:
  1. M/S/L のトグルを `setTracks` のみで実装 (履歴なし) し、AC-3 の Undo 要件を「P1 で対応」と §6 リスクに明記する
  2. または `tracks` の最小限な diff 構造 (例: `track-history.ts`) を新規追加して 1 アクション = 1 Undo にする

**採用**: **(2) 専用 history を追加**。`timeline-history.ts` を参考に `track-history.ts` を新規追加。理由: AC-3 が明示的に Undo を要求しており、Solo 多用時に元に戻せないと UX 破綻のため

**`use client` 判断**: TrackHeader は `onClick` を持つので `"use client"` 必須

**既存パターン再利用**:
- `MuteIcon`, `LockIcon` は既存 (`shared/components/icons`)
- `handleTrackUpdate` は既存 (拡張)
- Undo history パターンは `timeline-history.ts` を参考

**エッジケース**:
- Solo を全 OFF → 全トラック表示
- Solo + Mute 両方 ON → Solo 条件は満たすので描画される。ただし音声は Mute により無効 (volume=0)。映像は描画される (= audio-only mute セマンティクス)
- Locked + Solo → Solo は ON 可能、Lock は別軸 (Lock は move/trim を抑制するのみ)
- 1 件もソロ指定がない → 通常通り全トラック描画 / 全音声出力 (ソロ機能の自然な無効状態)

**テスト計画**:
1. `track-header.test.tsx`: M/S/L クリック → handleTrackUpdate が呼ばれる
2. `main-composition.test.tsx`: 任意のトラックが `isSolo: true` の時、それ以外のトラックの clip は描画されないことを assertion
3. `main-composition.test.tsx`: 全部 `isSolo: false` の時、全 clip 描画
4. `track-history.test.ts`: track diff の apply / undo / redo

**コミット案**: `feat(editor): ✨ トラック単位 ロック/ソロ/ミュート (F-A-02)`

**LOC 目安**: 約 350 行 (history 80 / track-header 100 / main-composition 30 / test 140) — S+ サイズ

---

### ~~F-B-03: トランジション デュレーション GUI 編集 (両端ドラッグ)~~ — **本 PR では実装しない (§0-J)**

**除外理由**: F-B-01 (`<TransitionSeries>` 描画移行) が P1 のため、UI で編集してもプレビュー反映されない「動作しない UI」になる。P1 で F-B-01 と同一 PR で同時実装する。

**P1 復活時の参照**: 詳細な設計案 (フック構造 / mousedown→delta 計算 / クランプ仕様 / テスト計画) は git history (本ファイル User Gate 反映前リビジョン) を参照、または P1 計画で再策定する。

---

### F-D-03: 字幕スタイルプリセット拡充 (20+ 種) (Difficulty: S)

**触るファイル**:
- `frontend/src/features/editor/domains/panels/components/text-presets.ts` (add) — 20 種以上の `TextPreset` 定数を集約
- `frontend/src/features/editor/domains/panels/components/panel-presets.tsx` (edit) — `DEFAULT_PRESETS` をインポートに変更
- `frontend/src/features/editor/domains/panels/components/__tests__/text-presets.test.ts` (add) — id が ASCII / kebab-case で全件ユニーク

**コントラクト**:
- 既存 `TextPreset = { id: string, label: string, overlay: Partial<TextOverlayStyle> }` をそのまま使用
- 既存 7 種 + **新規 13 種以上** = 合計 20 種以上を `text-presets.ts` 内 `DEFAULT_PRESETS` 配列で公開
- `id` は ASCII / kebab-case (例: `tiktok-bold-yellow`, `shorts-outline-white`, `subscribe-popup`)
- `label` は日本語 OK (i18n は将来課題)

**新規 13 種のカテゴリ案 (実装時に最終化)**:
- TikTok 風 (4): `tiktok-bold-yellow`, `tiktok-neon-pink`, `tiktok-meme-stroke`, `tiktok-callout`
- Shorts 風 (3): `shorts-clean-white`, `shorts-bottom-banner`, `shorts-thumbnail-style`
- ニュース / Vlog 風 (3): `news-lower-third`, `vlog-handwritten`, `interview-name-tag`
- 強調系 (3): `emphasis-bounce`, `emphasis-rainbow-stroke`, `emphasis-pop`
- 補完 1 種は実装者裁量

**データフロー**:
- 配列定義のみ。既存の `panel-presets.tsx` UI (drag/click) はそのまま機能する

**`use client` 判断**: `text-presets.ts` は単なる定数エクスポート (server OK)。`panel-presets.tsx` は既に `"use client"`

**既存パターン再利用**:
- 既存 `DEFAULT_PRESETS` (7 件) と同じスキーマ
- `strokes` / `dropShadows` / `animation` の既存パターン

**エッジケース**:
- 描画破壊しないことを確認: 各プリセットの `overlay` フィールドが `TextOverlayStyle` schema に適合していること (zod parse の対象)
- `id` 重複防止 — テストで全 id 一意性を assertion

**テスト計画**:
1. `text-presets.test.ts`:
   - `DEFAULT_PRESETS.length >= 20`
   - 全 `id` が ASCII / kebab-case 形式 (正規表現 `/^[a-z]+(-[a-z0-9]+)*$/`)
   - 全 `id` が一意
   - 各 `overlay` が `textOverlayStyleSchema.partial()` で parse 成功 (`schemas.ts` 参照)

**コミット案**: `feat(editor): ✨ 字幕プリセット 20+ 種を text-presets.ts に集約 (F-D-03)`

**LOC 目安**: 約 350 行 (定数 300 / test 50) — S サイズ

**注 (§0-F)**: AC-5 の「`domains/text/` 配下」指定からの逸脱。`0_brief.md` の「新規ディレクトリ禁止」を優先したため `domains/panels/components/text-presets.ts` に配置する

---

### F-D-04: 字幕の一括スタイル変更 (Difficulty: S)

**触るファイル**:
- `frontend/src/features/editor/domains/panels/components/inspector-panel.tsx` (edit) — 複数選択時の表示分岐 + 「一括適用」ボタン
- `frontend/src/features/editor/domains/timeline/hooks/use-timeline-state.ts` (edit) — `handleBulkUpdateClips(clipIds: string[], chg: Partial<TimelineClip>)` を追加
- `frontend/src/features/editor/domains/panels/components/__tests__/bulk-style-confirm.test.tsx` (add)
- `frontend/src/features/editor/domains/timeline/hooks/__tests__/use-timeline-state-bulk.test.ts` (add)

**コントラクト**:
```ts
// use-timeline-state.ts
handleBulkUpdateClips: (clipIds: string[], changes: Partial<TimelineClip>) => void;
// 内部で 1 度だけ commitTimelineChange を呼ぶ (single Undo transaction)
```

**確認ダイアログ — 「個別カスタマイズ」判定ルール (確定 / Codex MUST-4)**:

**ルールの本質**: 「プリセットと**完全一致するか**」の単純比較。完全一致しないものを「カスタマイズ済み」とみなし、ダイアログを出す。プリセット一致 = 「ユーザーがカスタマイズしていない」とみなして無確認で上書きする。

選択中の各 clip について、その `textOverlay` の **以下の主要フィールド** を `DEFAULT_PRESETS` (= F-D-03 の 20+ 種) **のいずれの overlay とも deep-equal で一致しない**場合、「個別カスタマイズあり」と判定する:

```ts
// 比較対象フィールド (固定)
const SIGNATURE_FIELDS = [
  "color", "fontSize", "fontFamily", "fontWeight",
  "backgroundColor", "backgroundOpacity",
  "strokes", "dropShadows", "textShadow",
] as const;

function isCustomized(overlay: TextOverlayStyle): boolean {
  return !DEFAULT_PRESETS.some(p =>
    SIGNATURE_FIELDS.every(f => deepEqual(overlay[f], p.overlay[f]))
  );
}
```

**比較対象外** (= 差分があってもカスタマイズと判定しない):
- `text` (内容)
- `position` (配置位置はユーザーが自然に変更するため)
- `animation` (時間的属性で個別 clip に閉じる)
- `rotation`, `textAlign` (副次属性)

**確認ダイアログのトリガー**:
- 適用先 clip のうち 1 件でも `isCustomized === true` のものがあれば shadcn `Dialog` を開く
- ダイアログ本文: 「N 件中 M 件がカスタマイズ済みです。上書きしますか?」
- shadcn `Dialog` を新規 wrapper ではなく直接利用

**データフロー**:
- 複数 clip 選択中 → inspector に「一括スタイル適用」セクション表示
- プリセット選択 → 差分検出 → 差分があれば確認ダイアログ → confirm で `handleBulkUpdateClips`

**`use client` 判断**: inspector-panel.tsx は既に `"use client"`

**既存パターン再利用**:
- `Dialog` (shadcn) は既存 (`export-dialog.tsx` 参照)
- `commitTimelineChange` の 1 transaction パターンは既存

**エッジケース**:
- 1 件しか選択していない場合 → 一括 UI 非表示、通常の inspector 表示
- textOverlay を持たない clip (video/image) を含む → ダイアログで「N 件中 M 件が字幕クリップです」表示

**テスト計画**:
1. `use-timeline-state-bulk.test.ts`:
   - `handleBulkUpdateClips(["c1","c2","c3"], { textOverlay: { fontSize: 60 } })` → 3 件すべて更新
   - history が 1 件だけ追加 (1 undo)
   - undo で 3 件すべて元に戻る
2. `bulk-style-confirm.test.tsx`:
   - 個別カスタマイズあり → ダイアログ表示
   - confirm 押下 → onConfirm 呼ばれる

**コミット案**: `feat(editor): ✨ 字幕クリップの一括スタイル適用 (single undo, F-D-04)`

**LOC 目安**: 約 280 行 — S サイズ

---

### F-G-01: 文字起こしパネル (`transcript.json` UI 接続) (Difficulty: S)

**触るファイル**:
- `frontend/src/features/editor/domains/panels/services/analyze-api.ts` (edit) — `getAnalyzeTranscript(jobId)` 追加 (§3 で先行コミット)
- `frontend/src/features/editor/domains/panels/components/panel-transcript.tsx` (add)
- `frontend/src/features/editor/domains/layout/components/sidebar.tsx` (edit) — `SidebarView` に `"transcript"`、`SIDEBAR_NAV_ITEMS` に項目追加
- `frontend/src/features/editor/domains/layout/components/editor.tsx` (edit) — `panel-transcript` をマウント
- `frontend/src/features/editor/domains/panels/components/__tests__/panel-transcript.test.tsx` (add)

**コントラクト** (transcript.json 実スキーマ — `worker/src/domain/asr.py` で確認済):
```ts
type TranscriptResult = {
  language: string
  duration_ms: number
  model: string
  segments: { start_ms: number, end_ms: number, text: string, speaker_id?: string }[]
  words?: { start_ms: number, end_ms: number, word: string, speaker_id?: string }[]
};

// analyze-api.ts
export async function getAnalyzeTranscript(jobId: string): Promise<TranscriptResult>;
```

**panel-transcript.tsx の責務**:
- `jobId` 入力フォーム (テキスト) + 「読み込み」ボタン (§0-E)
- loading / error / success の 3 状態固定描画
- 各 segment クリック → `onSeek(segment.start_ms / 1000)`

**データフロー**:
- `jobId` 入力 → `getAnalyzeTranscript(jobId)` → segments を `<ul>` でリンダリング
- segment クリック → editor.tsx 側で渡される `onSeek` (= `setCurrentTime`) で再生位置移動

**`use client` 判断**: fetch + useState + onClick を持つので **`"use client"` 必須**。理由を明記しコメント

**既存パターン再利用**:
- `panel-analysis.tsx` の loading/error pattern (`describeError`, `isAnalyzeApiError`)
- `panel-presets.tsx` の `memo`/`useCallback` 構造
- editor.tsx 内の playhead seek 関数 (`useEditorPlayback().seek` または `setCurrentTime`)

**エッジケース**:
- jobId 空 → 「ジョブ ID を入力してください」状態
- 404 (transcript 未生成) → 「文字起こし未生成 / 分析を先に実行してください」エラー
- 大規模 segments (1000+) → 仮想化は本 PR スコープ外 (リストの最大長は worker 側で制限済み)
- speaker_id 未指定 → 表示なし

**テスト計画**:
1. `panel-transcript.test.tsx`:
   - loading 状態: jobId 入力 + 読み込み中スピナー表示
   - success 状態: segments が `<button>` でレンダリング、各 button クリックで onSeek 呼ばれる
   - error 状態: 404 で error メッセージ表示

**コミット案**: `feat(editor): ✨ 文字起こしパネルを transcript.json に接続 (F-G-01)`

**LOC 目安**: 約 320 行 — S サイズ

---

### F-G-03: シーン Storyboard (`shots.json` 読み込み) (Difficulty: M)

**触るファイル**:
- `frontend/src/features/editor/domains/panels/services/analyze-api.ts` (edit) — `getAnalyzeShots(jobId)` 追加 (§3 で先行)
- `frontend/src/features/editor/domains/panels/components/panel-storyboard.tsx` (add)
- `frontend/src/features/editor/domains/layout/components/sidebar.tsx` (edit) — `"storyboard"` 追加
- `frontend/src/features/editor/domains/layout/components/editor.tsx` (edit) — マウント
- `frontend/src/features/editor/domains/timeline/hooks/use-timeline-state.ts:174` (edit) — `initialStoryboard: _initialStoryboard // FIXME: unused` の FIXME を解消

**FIXME 解消手順 (実装着手時の必須前確認)**:
1. **先に grep**: `frontend/src` 全体で `initialStoryboard` の参照箇所を確認 (`Grep pattern="initialStoryboard"`)
2. 呼び出し側 (`editor.tsx` 等) でこの param を渡しているか確認
3. **分岐**:
   - **(a) 渡しているコードがない場合**: `UseTimelineStateOptions` から `initialStoryboard` 削除 + 関数引数からも削除
   - **(b) 渡しているコードがある場合**: param を残し、`panel-storyboard.tsx` で受け取って初期表示する形に配線する (FIXME を機能化する)
4. どちらの分岐になっても、同一コミット (F-G-03) 内で型エラーが出ない状態に揃える
- `frontend/src/features/editor/domains/panels/components/__tests__/panel-storyboard.test.tsx` (add)

**コントラクト**:
```ts
// analyze-api.ts
type ShotsResult = {
  detector: string
  threshold: number
  shots: { start_ms: number, end_ms: number }[]
  cut_points_ms: number[]
};
export async function getAnalyzeShots(jobId: string): Promise<ShotsResult>;
```

**panel-storyboard.tsx の責務**:
- jobId 入力フォーム (§0-E)
- shots[].start_ms をベースにサムネイル一覧 (グリッド表示)
- サムネイル本体は **既存 `frontend/src/features/editor/shared/components/media-thumbnail.tsx` を再利用** (AC-8)。再利用の際は new abstraction 作らない
- ※ サムネイル画像は本 PR では「対応する media のサムネイル」+「start_ms ラベル」のみ表示。フレーム抽出は P1 (M2/P1 で別途キャッシュ実装)
- クリックで `onSeek(shots[i].start_ms / 1000)`

**データフロー**:
- jobId → `getAnalyzeShots` → `shots[]` を render → クリックで onSeek

**`use client` 判断**: fetch + useState + onClick → `"use client"` 必須

**既存パターン再利用**:
- `media-thumbnail.tsx` (shared/components 内、要パス確認)
- `panel-transcript.tsx` (F-G-01) の loading/error pattern を踏襲 — ただし共通化はしない (2 箇所での重複は許容、4 箇所目で抽象化)

**エッジケース**:
- `shots` 空 → 「シーンが検出されませんでした」
- `start_ms === 0` の最初のシーンも表示する
- media が timeline に複数ある場合 → 現状は最初の media を対象にする (MVP)

**テスト計画**:
1. `panel-storyboard.test.tsx`:
   - shots 3 件読込 → 3 つのサムネイル button
   - クリック → onSeek が `start_ms / 1000` で呼ばれる
   - FIXME 解消: `initialStoryboard` 不使用パラメータが `useTimelineStateOptions` から削除されていることを assertion (型 + 呼び出し側)

**コミット案**: `feat(editor): ✨ シーン Storyboard パネルを shots.json に接続 (F-G-03)`

**LOC 目安**: 約 350 行 — M サイズ

---

### F-F-04: 自動シーン分割 (`shots.json` で splitClip 連打) (Difficulty: S)

**触るファイル**:
- `frontend/src/features/editor/domains/timeline/hooks/use-timeline-state.ts` (edit) — `handleAutoSplitFromShots(clipId, cutPointsMs)` 追加 (§0-D 決定)
- `frontend/src/features/editor/domains/panels/components/panel-storyboard.tsx` (edit) — 「全シーンで分割」ボタン (F-G-03 と同居)
- `frontend/src/features/editor/domains/timeline/hooks/__tests__/use-timeline-state-auto-split.test.ts` (add)

**コントラクト** (§0-D で確定):
```ts
handleAutoSplitFromShots: (clipId: string, cutPointsMs: number[]) => void;
// 内部で diff 構築 → commitTimelineChange を 1 度だけ呼ぶ
// ID は `clip-${Date.now()}-split-${idx}-${random}` で衝突回避
```

**実装方針**:
1. cutPointsMs を秒に変換し、対象 clip の `clip.start` 〜 `clip.start + clip.duration` の範囲内のものだけ取り出す
2. 範囲内の cut point を昇順ソート
3. 既存 `handleSplitClip` の **算術 (offset 補正・duration 分割) を参考に**、N 個の TimelineClip を構築
4. `commitTimelineChange(prev => [...other, ...splitClips])` で 1 度だけ commit
5. 「`splitClip` を変更しない」原則: 既存関数を削除も変更もしない。新規関数として並立させる

**UI ボタン配置**:
- panel-storyboard.tsx 内 (F-G-03 と同パネル) に「全シーンで分割」ボタンを置く
- どの clip に対して分割するかは **現在選択中の clip** か、**最初の video/audio clip**
- ボタン押下 → 100 シーン超でも UI ブロックしないように **`requestIdleCallback` のラップは不要** (commit が 1 回なので React render 1 サイクル)
- 1000+ シーン時は warning toast、本 PR ではブロック許容 (P1 で chunking)

**`use client` 判断**: hook 内 (既に client)、panel (既に client)

**エッジケース**:
- cut_points_ms が clip 範囲外 → スキップ
- cut_points_ms が空 → 何もしない
- 分割結果に duration < 0.1s が含まれる → スキップ (既存 `handleSplitClip` の安全規定 `firstDuration < 0.1` を踏襲)

**テスト計画**:
1. `use-timeline-state-auto-split.test.ts`:
   - clip (start=0, duration=10) に対し cut_points_ms=[2000, 5000, 8000] → 4 件に分割 (duration 2,3,3,2)
   - history が 1 件だけ追加 (single undo)
   - undo で元の 1 件に戻る
   - 範囲外 cut_points を除外
   - 空配列 → no-op
   - 既存 `handleSplitClip` の挙動を破壊しない (regression: 既存テスト pass)

**コミット案**: `feat(editor): ✨ shots.json で自動シーン分割 (1 undo, F-F-04)`

**LOC 目安**: 約 250 行 — S サイズ

---

### F-I-01: エクスポート UI 整備 (4K プリセット追加) (Difficulty: S)

**触るファイル**:
- `frontend/src/features/editor/constants.ts:27-31` (edit) — `EXPORT_CONSTANTS.RESOLUTIONS` に `"4k": { width: 3840, height: 2160 }` 追加
- `frontend/src/features/editor/domains/export/state/export-store.ts:3` (edit) — `Resolution = "720p" | "1080p" | "4k"`
- `frontend/src/features/editor/domains/export/components/export-dialog.tsx:24-27` (edit) — `RESOLUTION_OPTIONS` に 4K 追加
- `frontend/src/features/editor/domains/export/__tests__/export-dialog.test.tsx` (add) または既存があれば edit

**コントラクト**:
- `Resolution` 型: 3 値の union
- `RESOLUTIONS` 定数に 4K エントリ
- `startExport` の payload は既存通り `{ resolution, fps, codec }` (backend 検証なしを確認済み)

**`use client` 判断**: export-dialog.tsx は既に `"use client"`。constants / store は server OK (型のみ)

**エッジケース**:
- 4K + H.265 の組み合わせで render_jobs API へ正常に POST されることを確認 (テスト)
- `inspector-panel.tsx:48-49` の `CANVAS_W = 1920, CANVAS_H = 1080` ハードコードは inspector の text overlay position 計算用であり 4K 出力には影響しない (調査済み)。本 PR では触らない (1_explore.md 補足の通り)

**テスト計画**:
1. `export-dialog.test.tsx`:
   - 4K ボタンクリック → store.settings.resolution が "4k" になる
   - エクスポート開始 → fetch の body に `resolution: "4k", codec: "h265"` が含まれる (MSW 等で interception)

**コミット案**: `feat(editor): ✨ エクスポート UI に 4K プリセット追加 (F-I-01)`

**LOC 目安**: 約 120 行 — S サイズ

---

## §2 ファイル衝突マトリクス & 編集順序

| ファイル | 編集する機能 | 編集順序 | まとめる項目 |
|---|---|---|---|
| `types.ts` | F-C-01 (opacity→grayscale), F-A-02 (isSolo) | F-C-01 → F-A-02 | 別コミット (型 1 件ずつ) |
| `clip-sequence.tsx` | F-C-01 (filter), F-B-05 (opacity interp), F-A-02 (track.isMuted → volume=0) | F-C-01 → F-B-05 → F-A-02 | F-B-05 で inner component 化、F-A-02 で `track.isMuted` 配線 |
| `main-composition.tsx` | F-A-02 (solo filter) | F-A-02 のみ | n/a |
| `use-timeline-state.ts` | F-A-02 (track history), F-D-04 (bulk update), F-F-04 (auto split) | F-A-02 → F-D-04 → F-F-04 | history 拡張は F-A-02 で完了 |
| `inspector-panel.tsx` | F-C-01 (sliders), F-D-04 (bulk UI) | F-C-01 → F-D-04 | スライダー追加が先、その後 multi-select |
| `sidebar.tsx` | F-G-01 (transcript), F-G-03 (storyboard) | F-G-01 → F-G-03 | NavItem 追加 2 件 |
| `editor.tsx` | F-G-01, F-G-03 | F-G-01 → F-G-03 | panel mount 追加 2 件 |
| `analyze-api.ts` | F-G-01, F-G-03 (F-F-04 は F-G-03 と共有) | §3 で **先行コミット** | 1 回でまとめる |
| `panel-storyboard.tsx` | F-G-03 (作成), F-F-04 (ボタン追加) | F-G-03 → F-F-04 | 別コミット |

**重要**: F-A-02 が最初に来ると `use-timeline-state.ts` の構造 (track-history) が後続に影響する。**実装順序は §4 に従い、F-A-02 を Step 4 に置く** (型変更 = F-C-01 / F-B-05 を先行させ、配線の不確実性を減らす)。

**F-B-03 除外による変更**: `timeline-clip.tsx` への transition ハンドル追加 / `use-transition-resize.ts` 新設は本 PR では発生しない。

---

## §3 共有ユーティリティの先行実装

### §3-A `analyze-api.ts` の先行追加 (1 コミット)

F-G-01 / F-G-03 / F-F-04 で共通利用する fetch 関数を **機能着手前** に追加する。

**追加内容**:
```ts
// analyze-api.ts (既存に追記)
export type TranscriptSegment = { start_ms: number, end_ms: number, text: string, speaker_id?: string };
export type TranscriptResult = {
  language: string, duration_ms: number, model: string,
  segments: TranscriptSegment[], words?: { start_ms: number, end_ms: number, word: string, speaker_id?: string }[],
};
export type ShotItem = { start_ms: number, end_ms: number };
export type ShotsResult = {
  detector: string, threshold: number, shots: ShotItem[], cut_points_ms: number[],
};

export async function getAnalyzeTranscript(jobId: string): Promise<TranscriptResult> {
  const res = await fetch(
    `/api/v1/analyze/${encodeURIComponent(jobId)}/result/transcript`,
    { credentials: "include" },
  );
  return await parseJsonOrThrow<TranscriptResult>(res);
}

export async function getAnalyzeShots(jobId: string): Promise<ShotsResult> {
  const res = await fetch(
    `/api/v1/analyze/${encodeURIComponent(jobId)}/result/shots`,
    { credentials: "include" },
  );
  return await parseJsonOrThrow<ShotsResult>(res);
}
```

**テスト**: 既存 `analyze-api.test.ts` (あれば) に正常系 + 4xx エラー系を追加。

**コミット案**: `chore(editor): 🔧 analyze-api に transcript/shots fetch を追加 (P0 準備)`

### §3-B 既存テストの更新 (独立コミット化しない)

F-C-01 の §0-B 決定により、`timeline-data-codegen.test.ts:91` の `opacity: 100` を `grayscale: 0` に置換。これは型変更コミットと **同一コミット (#3 F-C-01)** に含める (型と整合する変更のため)。**§3-B は独立コミット化しない**。

---

## §4 コミット計画 (11 コミット / F-B-03 除外反映済み)

> 順序は依存解決順。gitmoji + Conventional + 日本語。**Lint / Vitest は機能ごとではなく §5 の節目チェック (Group A/B/C/D) で実施** (Codex MUST-8)。

| # | コミットメッセージ | 種別 | グループ | 主要ファイル数 | LOC 目安 |
|--:|---|:--:|:--:|--:|--:|
| 1 | `chore(editor): 🔧 analyze-api に transcript/shots fetch を追加 (P0 準備)` | 準備 | A | 2 | ~120 |
| 2 | `feat(editor): ✨ エクスポート UI に 4K プリセット追加 (F-I-01)` | 機能 | A | 4 | ~120 |
| 3 | `feat(editor): ✨ ClipEffects 6 種 CSS filter 描画を実装 (F-C-01)` | 機能 | B | 5 | ~250 |
| 4 | `feat(editor): ✨ 映像フェードイン/アウト描画 (opacity interpolate, F-B-05)` | 機能 | B | 4 | ~180 |
| 5 | `feat(editor): ✨ トラック単位 ロック/ソロ/ミュート (F-A-02)` | 機能 | C | 5 | ~350 |
| 6 | `feat(editor): ✨ 字幕プリセット 20+ 種を text-presets.ts に集約 (F-D-03)` | 機能 | D | 3 | ~350 |
| 7 | `feat(editor): ✨ 字幕クリップの一括スタイル適用 (single undo, F-D-04)` | 機能 | D | 4 | ~280 |
| 8 | `feat(editor): ✨ 文字起こしパネルを transcript.json に接続 (F-G-01)` | 機能 | D | 5 | ~320 |
| 9 | `feat(editor): ✨ シーン Storyboard パネルを shots.json に接続 (F-G-03)` | 機能 | D | 5 | ~350 |
| 10 | `feat(editor): ✨ shots.json で自動シーン分割 (1 undo, F-F-04)` | 機能 | D | 3 | ~250 |
| 11 | `docs: 📝 implementation-order.md の M2/P0 完了マークを更新` | docs (任意) | — | 1 | ~10 |

**合計**: 11 コミット (機能 9 + 準備 1 + docs 1)。docs は最小限。

**コミット並び替えの理由**:
- F-I-01 (#2) を最序盤に移動: 独立性が高く、Group A の節目チェックで分離検証可能
- F-C-01 / F-B-05 を Group B: 描画系を連続実装し、clip-sequence.tsx 編集を局所化
- F-A-02 を Group C: track-history 新設の影響を切り離して検証
- F-D-03 〜 F-F-04 を Group D: パネル系を一括処理、最後に full check

**gitmoji 選定基準**:
- `✨ feat`: 新機能 (9 件)
- `🔧 chore`: 設定 / インフラ / 準備 (1 件)
- `📝 docs`: ドキュメントのみ (1 件)
- `🐛 fix`: 想定外バグ修正時 (本 PR では使わない見込み)
- `♻️ refactor`: F-B-05 の inner component 分割は F-B-05 内に含めるため独立 refactor コミットは作らない

**ロールバック単位**: 1 機能 = 1 コミットなので、`git revert <hash>` で個別機能を取り除ける。

**節目チェック (`pnpm --dir frontend lint && pnpm --dir frontend test --run`)**:
- Group A 完了後 (コミット #1〜#2): independent な準備系を分離検証
- Group B 完了後 (コミット #3〜#4): 描画系の regression なし確認
- Group C 完了後 (コミット #5): track-history の独立性確認
- Group D 完了後 (コミット #6〜#10): パネル系 + auto-split を一括検証
- **最終コミット直前 (#11 の前)**: `lint + type-check + vitest + build` の full check (AC-11 充足判定)

---

## §5 テスト計画サマリ

### 機能ごとのテスト本数目安 (F-B-03 除外反映)

| 機能 | unit | component | 合計 |
|---|--:|--:|--:|
| F-C-01 | 8 | 2 | 10 |
| F-B-05 | 9 | 1 | 10 |
| F-A-02 | 4 | 2 | 6 |
| F-D-03 | 3 | 0 | 3 |
| F-D-04 | 3 | 1 | 4 |
| F-G-01 | 0 | 3 | 3 |
| F-G-03 | 0 | 3 | 3 |
| F-F-04 | 5 | 0 | 5 |
| F-I-01 | 0 | 2 | 2 |
| **合計** | **32** | **14** | **46** |

### 既存テストへの影響

- `clip-sequence.test.tsx`: F-C-01 / F-B-05 で **新規ケース追加のみ**、既存 ケース は破壊しない (regression として全 pass を確認)
- `timeline-data-codegen.test.ts:91`: F-C-01 で `opacity: 100` → `grayscale: 0` 置換のみ (compile error 回避)
- `use-editor-playback.test.tsx`: F-G-01 / F-G-03 で利用するが、テスト追加なし (既存 hook を変更しないため)

### E2E 方針

- Playwright (`just frontend-test-e2e`) は **本 PR スコープ外** (0_brief.md §実装方針)
- M3 で別途整備。本 PR では Vitest のみで CI 通過を判定する

### lint / type-check 戦略 (User Gate 確定 / Codex MUST-8)

機能ごとに strict lint を回すのではなく、**節目単位でまとめて lint + type-check + Vitest を実行する**:

| グループ | 対象コミット | 節目チェック内容 |
|:--:|---|---|
| Group A | #1 analyze-api / #2 F-I-01 | `pnpm --dir frontend lint` + `pnpm --dir frontend test --run` |
| Group B | #3 F-C-01 / #4 F-B-05 | 同上 (clip-sequence.test 既存ケース全 pass を必ず確認) |
| Group C | #5 F-A-02 | 同上 (track-history の Undo / Redo を必ず手動確認) |
| Group D | #6〜#10 (F-D-03 / F-D-04 / F-G-01 / F-G-03 / F-F-04) | 同上 |
| **Final** | #11 docs の **前** | **full check**: `lint` + `tsc --noEmit` (type-check) + `vitest --run` + `pnpm --dir frontend build` (Server / Client 境界検証) |

- `feedback_run-lint.md` の「実装完了時に pnpm lint を実行」は **節目単位で実行する**と解釈する (実装完了 = グループ完了)
- 異常検出時はそのグループ内のコミットを修正、必要なら `git commit --amend` ではなく **新規 fix コミットを積む** (gitmoji `🐛`)
- 最終 full check で異常があれば、本 PR は AC-11 (横断品質) を満たさないので必ず解決

---

## §6 リスクと緩和策

### 高リスク

| リスク | 影響 | 緩和策 |
|---|---|---|
| 1 セッションで 9 機能完走しない | PR が中途半端、テストが赤の状態でレビュー入り | グループ単位でテスト通過を厳守。Group D 中で時間切れの場合、F-F-04 / F-G-03 を P0' として次セッション化を Phase 3 ゲートで判断 |
| F-A-02 の Track Undo 実装が肥大化 | history 拡張が他機能に波及、回帰リスク | track-history.ts を独立ファイル化、既存 `timeline-history.ts` は触らない (新規追加のみ) |
| F-B-05 の `<Sequence>` 内 `useCurrentFrame` リファクタが他機能に影響 | preview rendering の regression | F-B-05 コミット直後の Group B 節目チェックで clip-sequence.test.tsx 既存ケース全 pass を確認 |
| 9 機能の cross-effect 不具合 | レビュー困難 | 機能単位コミット + PR description にセクション分け + グループ節目チェック |
| `media-thumbnail.tsx` の実体パス未確認 | F-G-03 でビルド失敗 | 実装着手時に `frontend/src/features/editor/shared/` 配下を実地確認、不在なら既存 `panel-media.tsx` のサムネイルパターンを inline で再利用 |

### 中リスク

- **jobId 手入力フロー (§0-E)**: ユーザビリティ低下。**緩和**: P1 で **`analysis-store` 化** + MediaItem に jobId 紐付け予定 (本 PR では実施しない)。本 PR の動作確認は「`/api/v1/analyze/start` で取得した `job_id` をパネル内テキスト入力欄に貼り付けて検証」フローで行う。PR description にこの手順を明記する (Codex MUST-7)
- 字幕プリセット 20 種の品質 (見た目の重複)。**緩和**: 実装者裁量、各プリセットに `label` を付けて視覚的に区別可能にする。テストは枚数と id 一意性のみ
- **F-D-04 カスタマイズ判定 (`DEFAULT_PRESETS` 依存)**: F-D-03 で追加する 20 種プリセットの順序や fields に変動があると判定結果が変わる。**緩和**: F-D-04 のテストでは F-D-03 完了後の固定 `DEFAULT_PRESETS` をスナップショット参照する形にする

### 低リスク

- F-I-01 の 4K backend 未検証 (1_explore.md で grep 確認済) — 万一 backend で 4K が reject される場合、別途 backend に PR を切る (本 PR ではフロント側のみ)
- `inspector-panel.tsx:48-49` の CANVAS ハードコード — 本 PR では触らないと明記済み
- F-B-03 除外による P1 復活時の再策定コスト — P1 計画策定時に F-B-01 と同時設計する想定で許容

---

## §7 受入条件再確認 (AC-1〜AC-12 対応マップ / User Gate 反映版)

| AC | 機能 | 解釈変更 (§0) | 充足コミット |
|---|---|---|---|
| AC-1 | F-C-01 | opacity → grayscale 置換 (§0-B) | #3 |
| AC-2 | F-B-05 | ミリ秒 → 秒として実装 (§0-G) | #4 |
| AC-3 | F-A-02 | Track Undo を専用 track-history で実装 (§0-H)。ミュート = audio-only / Solo = 映像 + 音声両方スキップ (Codex MUST-6) | #5 |
| AC-4 | F-B-03 | **本 PR では未実装 (§0-J)**。P1 で F-B-01 と同時実装 | — (P1) |
| AC-5 | F-D-03 | 配置先 `domains/panels/components/text-presets.ts` (§0-F) | #6 |
| AC-6 | F-D-04 | 確認ダイアログは shadcn Dialog 直接利用 + プリセット完全一致比較 (Codex MUST-4) | #7 |
| AC-7 | F-G-01 | jobId 入力フォーム形 (§0-E)。動作確認手順は下記参照 | #8 |
| AC-8 | F-G-03 | shots[].start_ms を使用、confidence 非表示 (§0-C)。動作確認手順は下記参照 | #9 |
| AC-9 | F-F-04 | `handleAutoSplitFromShots` を新規追加 (§0-D)。動作確認手順は下記参照 | #10 |
| AC-10 | F-I-01 | (変更なし) | #2 |
| AC-11 | 横断品質 | グループ節目 + 最終 full check で lint / vitest / build 全パス、`"use client"` 必要箇所のみ (§5 / Codex MUST-8) | 全コミット |
| AC-12 | ドキュメント整合性 | `implementation-order.md` の M2/P0 行を更新 (F-B-03 のみ未完了マーク維持) | #11 |

**AC-7 / AC-8 / AC-9 共通 — jobId 手入力受入フロー (Codex MUST-7)**:

1. ローカルで `worker` と `backend` を立ち上げる (`just docker-up && just backend-dev && just worker-dev`)
2. 解析対象のメディアをアップロード、`/api/v1/analyze/start` (または既存 `panel-analysis` の解析実行ボタン) で解析ジョブを開始
3. レスポンスまたは `panel-analysis` 内表示から `job_id` (UUID) を取得
4. 文字起こしパネル / Storyboard パネル / 自動分割ボタン に **`job_id` を貼り付け** て読み込み
5. 結果が表示され、シーク / 分割が動作することを確認

PR description にもこの手順を明記する。P1 で **`analysis-store` 化 → MediaItem に jobId 紐付け** を実装すると、手入力は不要になる予定。

---

## §8 マイルストーン対応 (`docs/implementation/implementation-order.md`)

- 該当箇所の **M2/P0 セクション 10 件のチェックボックス** のうち **9 件 (F-B-03 を除く)** を本 PR で `[x]` に更新する (#11)
- F-B-03 は未チェックのまま残し、P1 (F-B-01 と同時) で完了予定
- それ以外の M2/P1 / M3 セクションは触らない
- 本 PR で完了する 9 機能は `docs/plans/2026-05-18-video-editing-features-proposal/3_proposal.md §9.1` の F-A-02 / F-B-05 / F-C-01 / F-D-03 / F-D-04 / F-F-04 / F-G-01 / F-G-03 / F-I-01 に対応 (F-B-03 のみ繰越)

---

## §9 補足 (依頼範囲外の改善余地 — 本 PR では実装しない)

- **`analysis-store` + MediaItem への jobId 紐付け** (P1 確定): `panel-transcript` / `panel-storyboard` / `panel-autosplit` の jobId 手入力フローを廃止し、media 選択で自動解決する。本 PR の中リスクとして §6 にも記載
- **サムネイル画像のフレーム抽出** (P1 候補): F-G-03 の Storyboard に実フレーム画像 (worker でキャプチャ済または canvas 抽出) を表示
- **`<TransitionSeries>` 採用 (F-B-01) + GUI 編集 (F-B-03)** (P1 同時実装確定): 本 PR では F-B-03 を除外したため、P1 で F-B-01 と一緒に 1 PR として実装。GUI ハンドル単体では動作しないため、描画と UI を必ずセットでリリースする
- **inspector-panel.tsx の `CANVAS_W / CANVAS_H` ハードコード解消** (P1): 出力 resolution 連動にする
- **4K + 60fps の負荷ベンチ** (M3): 出力品質 / プレビュー fps 計測
