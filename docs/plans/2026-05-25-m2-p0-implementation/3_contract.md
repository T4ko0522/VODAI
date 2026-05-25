# コントラクト (M2/P0 9 機能)

> at-tester への SSoT。実装ファイルのシグネチャはここを参照する。変更は必ず理由を添えること。

---

## 型 / インタフェース

### `types.ts` 変更

```ts
// ClipEffects: opacity → grayscale に置換 (§0-B)
export type ClipEffects = {
  brightness: number  // -100 to 100, default 0
  contrast: number    // -100 to 100, default 0
  saturation: number  // -100 to 100, default 0
  hue: number         // -180 to 180, default 0
  blur: number        // 0 to 20, default 0
  grayscale: number   // 0 to 100, default 0  ← opacity から置換
};

// Track: isSolo 追加 (F-A-02)
export type Track = {
  id: string
  name: string
  volume?: number
  isMuted?: boolean
  isLocked?: boolean
  isSolo?: boolean  // ← 追加
  order: number
};
```

### `analyze-api.ts` 追加型 (§3-A / F-G-01 / F-G-03)

```ts
export type TranscriptSegment = {
  start_ms: number
  end_ms: number
  text: string
  speaker_id?: string
};

export type TranscriptResult = {
  language: string
  duration_ms: number
  model: string
  segments: TranscriptSegment[]
  words?: { start_ms: number, end_ms: number, word: string, speaker_id?: string }[]
};

export type ShotItem = {
  start_ms: number
  end_ms: number
};

export type ShotsResult = {
  detector: string
  threshold: number
  shots: ShotItem[]
  cut_points_ms: number[]
};
```

### `export-store.ts` 変更 (F-I-01)

```ts
// Resolution 型に "4k" を追加
type Resolution = "720p" | "1080p" | "4k";
```

### `text-presets.ts` 新規型 (F-D-03)

```ts
// 既存 TextPreset 型をそのまま利用 (panel-presets.tsx で定義されている型)
// id: ASCII / kebab-case で全件ユニーク
// label: 日本語 OK
// overlay: Partial<TextOverlayStyle>
export const DEFAULT_PRESETS: TextPreset[];  // 20 種以上
```

---

## 関数シグネチャ

### `clip-effects-css.ts` (新規 — F-C-01)

```ts
// 戻り値 undefined = デフォルト値のみ → filter プロパティを発行しない
export function effectsToFilterString(effects: ClipEffects | undefined): string | undefined;
```

**事前条件**: `effects` は `ClipEffects` 型または `undefined`  
**事後条件**:
- 全フィールドがデフォルト値 (brightness=0, contrast=0, saturation=0, hue=0, blur=0, grayscale=0) の場合は `undefined` を返す
- `blur` 負値は `Math.max(0, v)` でクランプ
- 複数指定は半角スペース区切りで連結 (順序固定: brightness → contrast → saturation → hue → blur → grayscale)

**CSS filter 変換**:
- `brightness: v` → `brightness(${1 + v/100})`
- `contrast: v` → `contrast(${1 + v/100})`
- `saturation: v` → `saturate(${1 + v/100})`
- `hue: v` → `hue-rotate(${v}deg)`
- `blur: v` → `blur(${Math.max(0,v)}px)`
- `grayscale: v` → `grayscale(${v/100})`

---

### `clip-fade.ts` (新規 — F-B-05)

```ts
// fadeIn + fadeOut > durationFrames の場合は比率で縮小
export function clampFadeFrames(
  fadeInFrames: number,
  fadeOutFrames: number,
  durationFrames: number,
): { fadeIn: number, fadeOut: number };

// 0..1 の opacity を返す (Remotion interpolate ラッパー)
// extrapolateLeft: "clamp", extrapolateRight: "clamp"
export function computeFadeOpacity(
  frame: number,
  durationFrames: number,
  fadeInFrames: number,
  fadeOutFrames: number,
): number;
```

**事前条件**: `frame` は 0 以上、`durationFrames` は正の整数  
**事後条件**:
- `fadeIn === 0 && fadeOut === 0` → `1` を返す (no-op)
- `fadeIn > 0` → frame=0 で 0, frame=fadeInFrames で 1
- `fadeOut > 0` → frame=durationFrames-fadeOutFrames で 1, frame=durationFrames で 0

---

### `track-history.ts` (新規 — F-A-02)

`timeline-history.ts` パターンを踏襲した Track 専用 Undo/Redo。

```ts
export type TracksDiff = {
  before: Track[]
  after: Track[]
};

export function buildTracksDiff(before: Track[], after: Track[]): TracksDiff;
export function applyUndoTracksDiff(current: Track[], diff: TracksDiff): Track[];
export function applyRedoTracksDiff(current: Track[], diff: TracksDiff): Track[];
```

---

### `use-timeline-state.ts` 追加ハンドラ (F-D-04 / F-F-04)

```ts
// 複数クリップの一括スタイル変更 — 1 回の commitTimelineChange で Undo 1 件 (F-D-04)
handleBulkUpdateClips: (clipIds: string[], changes: Partial<TimelineClip>) => void;

// shots.json の cut_points_ms で自動シーン分割 — 1 回の commitTimelineChange で Undo 1 件 (F-F-04, §0-D)
handleAutoSplitFromShots: (clipId: string, cutPointsMs: number[]) => void;
```

**`handleBulkUpdateClips` 事前条件**: `clipIds` は timeline 上の clip ID の部分集合  
**事後条件**: `clipIds` に対応する全クリップに `changes` が適用される。undo で一度に元に戻る。

**`handleAutoSplitFromShots` 事前条件**: `clipId` は timeline 上の clip の ID  
**事後条件**:
- `cutPointsMs` の各値を秒変換し、対象 clip の `[start, start+duration]` 範囲外はスキップ
- 結果の分割 clip の `duration < 0.1s` はスキップ
- ID は `clip-${Date.now()}-split-${idx}-${random}` パターン (衝突回避)
- 空配列 → no-op
- `commitTimelineChange` を 1 度だけ呼ぶ (1 Undo 単位)
- 既存 `handleSplitClip` は変更しない

---

### `analyze-api.ts` 追加関数 (§3-A)

```ts
export async function getAnalyzeTranscript(jobId: string): Promise<TranscriptResult>;
// GET /api/v1/analyze/:jobId/result/transcript
// 4xx → AnalyzeApiError をスロー (既存 parseJsonOrThrow パターン)

export async function getAnalyzeShots(jobId: string): Promise<ShotsResult>;
// GET /api/v1/analyze/:jobId/result/shots
// 4xx → AnalyzeApiError をスロー
```

---

## エラー型

- `AnalyzeApiError` — 既存。`getAnalyzeTranscript` / `getAnalyzeShots` でもそのまま利用。
- 新規エラー型の追加なし。

---

## 入出力契約

### F-C-01 (ClipEffects CSS filter)

- 入力: `TimelineClip.effects?: ClipEffects`
- 出力: `mediaStyle.filter: string | undefined` (clip-sequence.tsx の `OffthreadVideo` / `Img` / `Audio` の style prop)
- 副作用: なし (純関数 `effectsToFilterString` を経由)

### F-B-05 (フェード opacity)

- 入力: `TimelineClip.fadeIn?: number` / `fadeOut?: number` (秒単位, §0-G)
- 出力: Remotion `<Sequence>` 直下の inner component (`<VideoClipBody>`) で `useCurrentFrame()` → `computeFadeOpacity` → `mediaStyle.opacity`
- 副作用: なし

### F-A-02 (ロック / ソロ / ミュート)

- 入力: `Track.isSolo?` / `Track.isMuted?` / `Track.isLocked?`
- 出力:
  - Solo → `main-composition.tsx` で `hasSolo ? filter(isSolo) : all` の派生計算
  - Muted → `clip-sequence.tsx` で `volume={track.isMuted ? 0 : clip.volume ?? 1}` (映像は描画継続)
  - Locked → 既存 `timeline-clip.tsx` の `clip.isLocked || track.isLocked` 判定がそのまま機能
- 副作用: `commitTrackChange(updater)` による Track 履歴への記録

### F-D-03 (字幕プリセット拡充)

- 入力: `DEFAULT_PRESETS` 配列 (20 種以上)
- 出力: `panel-presets.tsx` からの import → 既存 UI でドラッグ/クリック適用可能
- 副作用: なし

### F-D-04 (一括スタイル変更)

- 入力: 複数選択 clip のIDリスト + 適用する `Partial<TextOverlayStyle>`
- 出力: 全対象クリップの `textOverlay` 更新 (1 Undo 単位)
- 副作用: `commitTimelineChange` 1 回、個別カスタマイズ clip がある場合は shadcn `Dialog` 表示

### F-G-01 (transcript パネル)

- 入力: ユーザー入力 `jobId` (テキストフォーム)
- 出力: `getAnalyzeTranscript(jobId)` → segments リスト表示 / クリックで `onSeek(start_ms / 1000)`
- 副作用: fetch

### F-G-03 (Storyboard パネル)

- 入力: ユーザー入力 `jobId`
- 出力: `getAnalyzeShots(jobId)` → shots サムネイル グリッド / クリックで `onSeek(start_ms / 1000)`
- 副作用: fetch

### F-F-04 (自動シーン分割)

- 入力: `clipId: string`, `cutPointsMs: number[]` (panel-storyboard.tsx から渡される)
- 出力: timeline に分割 clip を追加 (1 Undo 単位)
- 副作用: `commitTimelineChange` 1 回

### F-I-01 (4K プリセット)

- 入力: export-dialog.tsx の 4K ボタンクリック
- 出力: `export-store.settings.resolution === "4k"` → render_jobs POST body `{ resolution: "4k", ... }`
- 副作用: API POST

---

## メモ (at-tester 向け)

- `ClipEffects.grayscale` は `0..100` の数値。`grayscale(v/100)` で CSS filter に変換される。
- `TimelineClip.fadeIn` / `fadeOut` は **秒単位** (§0-G)。ミリ秒ではない。
- `handleAutoSplitFromShots` は既存 `handleSplitClip` を内部で呼ばない。算術のみを参考に独立実装。
- `track-history.ts` のインタフェースは `timeline-history.ts` の `TimelineClipsDiff` / `buildTimelineClipsDiff` / `applyUndo*` / `applyRedo*` を Track 版に読み替えたもの。
- テストファイルの配置:
  - `clip-effects-css.test.ts` → `domains/preview/utils/__tests__/`
  - `clip-fade.test.ts` → `domains/preview/utils/__tests__/`
  - `track-history.test.ts` → `domains/timeline/__tests__/`
  - `track-header.test.tsx` → `domains/timeline/components/__tests__/`
  - `main-composition.test.tsx` → `domains/preview/compositions/__tests__/`
  - `text-presets.test.ts` → `domains/panels/components/__tests__/`
  - `use-timeline-state-bulk.test.ts` → `domains/timeline/hooks/__tests__/`
  - `use-timeline-state-auto-split.test.ts` → `domains/timeline/hooks/__tests__/`
  - `bulk-style-confirm.test.tsx` → `domains/panels/components/__tests__/`
  - `panel-transcript.test.tsx` → `domains/panels/components/__tests__/`
  - `panel-storyboard.test.tsx` → `domains/panels/components/__tests__/`
  - `export-dialog.test.tsx` → `domains/export/__tests__/`
