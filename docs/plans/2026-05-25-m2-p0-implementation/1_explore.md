# 1. Explore — M2/P0 10 機能 現状調査

## §1 全体所見

### 重要な乖離 (discrepancy)

**(乖離1) F-ID と機能名の不一致**: `docs/plans/2026-05-18-video-editing-features-proposal/3_impl.md` の §2 では F-D-03 が「フレーム単位ジャンプ / ショートカット」、F-D-04 が「スナップ精度設定」、F-F-04 が「AI ハイライト表示」に対応している。一方、`docs/plans/2026-05-25-m2-p0-implementation/0_brief.md` (権威ソース) では F-D-03=「字幕プリセット 20+」、F-D-04=「字幕一括変更」、F-F-04=「自動シーン分割」となっている。`0_brief.md` を正とするが、`3_impl.md` のコードスケッチは別機能のものである点に注意。

**(乖離2) ClipEffects 型 vs AC-1 の 6 種**: `frontend/src/features/editor/types.ts:18-25` の `ClipEffects` 型は `{ brightness, contrast, saturation, hue, blur, opacity }` の 6 種。AC-1 では `brightness / contrast / saturation / hue / blur / grayscale` と記されており **opacity と grayscale が入れ違っている**。CSS filter には `grayscale()` 関数が存在するため、型に `grayscale` を追加するか、AC-1 の記述を `opacity` 読み替えにするか、実装者の判断が必要。

**(乖離3) shots.json スキーマ vs AC-8**: AC-8 は `{ timestamp_ms, confidence }[]` を期待しているが、`worker/src/video/scenes.py:56-63` の実際の出力は `{ detector, threshold, shots: [{start_ms, end_ms}], cut_points_ms: number[] }` 形式。切り出し点は `cut_points_ms[]` または `shots[].start_ms` から取得する必要がある。

### ファイル競合マップ (複数機能が同一ファイルを変更する箇所)

| ファイル | 競合する機能 | 競合箇所 |
|---|---|---|
| `types.ts` | F-C-01, F-A-02 | `ClipEffects` 型、`Track.isSolo` 追加 |
| `clip-sequence.tsx` | F-C-01, F-B-05 | `mediaStyle` オブジェクト (L136-142) |
| `main-composition.tsx` | F-A-02 | solo/mute フィルタ追加 |
| `use-timeline-state.ts` | F-A-02, F-F-04 | `INITIAL_TRACKS`、`handleSplitClip` 呼び出し |
| `constants.ts` | F-I-01 | `EXPORT_CONSTANTS.RESOLUTIONS` |
| `export-store.ts` | F-I-01 | `Resolution` 型 |
| `sidebar.tsx` | F-G-01, F-G-03 | `SidebarView` 型、`SIDEBAR_NAV_ITEMS` |
| `panel-presets.tsx` | F-D-03, F-D-04 | `DEFAULT_PRESETS`、バルク適用 UI |
| `analyze-api.ts` | F-G-01, F-G-03, F-F-04 | fetch 関数追加 |
| `inspector-panel.tsx` | F-C-01, F-D-04 | エフェクトスライダー、マルチ選択 |

### 並列実装グループ

**グループ A (独立、並列可能)**
- F-I-01: `constants.ts` + `export-store.ts` + `export-dialog.tsx` のみ
- F-D-03: `panel-presets.tsx` の `DEFAULT_PRESETS` 配列に定数追加のみ

**グループ B (clip-sequence.tsx を共有、順序が必要)**
- F-C-01 → F-B-05 (同一ファイル `mediaStyle` を連続編集)

**グループ C (types.ts + timeline 系、順序が必要)**
- F-A-02: `types.ts` に `isSolo?` 追加 → `main-composition.tsx` + `timeline.tsx` トラックヘッダー

**グループ D (analyze-api.ts 共有、fetch 関数を先に実装)**
- analyze-api.ts に fetch 関数追加 → F-G-01 → F-G-03 → F-F-04 (この順で依存あり)

**グループ E (inspector-panel.tsx 共有)**
- F-C-01 UI (スライダー) → F-D-04 マルチ選択 (順序推奨)

---

## §2 機能別調査

### F-C-01: ClipEffects CSS filter 配線

**現状コード**

- `frontend/src/features/editor/types.ts:18-25` — `ClipEffects` 型定義済み (`brightness, contrast, saturation, hue, blur, opacity`)
- `frontend/src/features/editor/domains/preview/compositions/clip-sequence.tsx:136-142` — `mediaStyle` オブジェクト。現在 `width`, `height`, `objectFit`, `transform` のみ。`filter` プロパティなし
- `frontend/src/features/editor/domains/panels/components/inspector-panel.tsx:1282-1340` — `fadeIn`/`fadeOut` スライダーは実装済みだが ClipEffects スライダーは存在しない
- `frontend/src/features/editor/domains/timeline/hooks/use-timeline-state.ts:288` — `handleClipUpdate` が `Partial<TimelineClip>` を受け取るため `effects` 更新は既に通る

**実装箇所**
1. `clip-sequence.tsx` の `mediaStyle` に CSS filter 文字列を追加 (レンダリング)
2. `inspector-panel.tsx` に各エフェクトの Slider UI を追加

**CSS filter 変換対応表**
- `brightness`: `brightness(${1 + v/100})`
- `contrast`: `contrast(${1 + v/100})`
- `saturation`: `saturate(${1 + v/100})`
- `hue`: `hue-rotate(${v}deg)`
- `blur`: `blur(${Math.max(0,v)}px)`
- `opacity` (型の実値): `opacity(${v/100})`
- `grayscale` (AC-1 の記述値): `grayscale(${v/100})`

**テスト**
- `frontend/src/features/editor/domains/preview/compositions/__tests__/clip-sequence.test.tsx` に既存テストあり。CSS filter 文字列生成の unit test を追加する場所は同ディレクトリか `domains/preview/utils/__tests__/`

---

### F-B-05: 映像フェードイン / フェードアウト

**現状コード**

- `frontend/src/features/editor/types.ts:48-49` — `fadeIn?: number` / `fadeOut?: number` (ミリ秒) 定義済み
- `frontend/src/features/editor/domains/preview/compositions/clip-sequence.tsx:2` — `interpolate` はインポート済み (テキストアニメーションに使用)
- `clip-sequence.tsx:136-142` — `mediaStyle` に `opacity` なし。`useCurrentFrame()` は clip rendering path で呼ばれていない
- `frontend/src/features/editor/domains/panels/components/inspector-panel.tsx:1282-1340` — fadeIn/fadeOut の Slider UI は **実装済み**。ただし描画側への反映なし
- `frontend/src/features/editor/domains/timeline/components/timeline-clip.tsx:134-155` — タイムライン上のフェードインジケーター三角は描画済み (UI は存在)

**実装箇所**
- `clip-sequence.tsx` 内でクリップ描画時に `useCurrentFrame()` を呼び、`fadeIn`/`fadeOut` に応じて `opacity` を `interpolate` で算出し `mediaStyle` に追加

**境界値注意**
- `fadeIn + fadeOut > clip.duration` の場合にクランプが必要 (AC-2 の要件)
- `offset` は秒単位、`clip.duration` も秒単位、`fadeIn`/`fadeOut` はミリ秒単位の混在に注意

---

### F-A-02: トラック単位 ロック / ソロ / ミュート

**現状コード**

- `frontend/src/features/editor/types.ts:55-62` — `Track` 型: `isMuted?: boolean`, `isLocked?: boolean` は存在。`isSolo?: boolean` は **なし**
- `frontend/src/features/editor/domains/timeline/hooks/use-timeline-state.ts:19-24` — `INITIAL_TRACKS` 配列 (50 トラック)。`isSolo` なし
- `use-timeline-state.ts:299` — `handleTrackUpdate(id, chg)`: `setTracks(prev => prev.map(t => (t.id === id ? { ...t, ...chg } : t)))` — `Partial<Track>` を受け入れるため `isSolo` も追加後すぐ使える
- `frontend/src/features/editor/domains/preview/compositions/main-composition.tsx:29-34` — flat `<Sequence>` マッピング。solo/mute フィルタリングロジックなし
- `frontend/src/features/editor/domains/timeline/components/timeline-clip.tsx:52` — `isLocked = clip.isLocked || track.isLocked` は実装済み
- `timeline-clip.tsx:99` — `opacity: track.isMuted ? 0.4 : undefined` は実装済み (タイムライン表示上の薄暗表示)

**専用 TrackHeader コンポーネントは存在しない**。M/S/L ボタンの追加先となるトラックヘッダー UI が未実装。`timeline.tsx` または `timeline-track.tsx` (存在確認要) に新規追加が必要。

**実装箇所**
1. `types.ts` に `isSolo?: boolean` 追加
2. `main-composition.tsx` に solo フィルタ派生計算追加
3. `timeline.tsx` または該当トラック行コンポーネントに M/S/L ボタン追加
4. `commitTimelineChange` を通じた Undo/Redo 対応 (handleTrackUpdate が既にある)

---

### F-B-03: トランジション デュレーション GUI 編集 (両端ドラッグ)

**現状コード**

- `frontend/src/features/editor/types.ts:41-44` — `TimelineClip.transition?: { type: TransitionType; duration: number }` 定義済み
- `frontend/src/features/editor/domains/timeline/components/timeline-clip.tsx:157-168` — トランジション表示インジケーター描画済み (視覚のみ)
- `frontend/src/features/editor/constants.ts:172-179` — `TRANSITION_TYPES` 定数定義済み

**ドラッグハンドル実装箇所の候補**
- `timeline-clip.tsx` 内のトランジションインジケーター部分 (L157-168) にドラッグ開始/移動/終了ハンドラを追加

**注意**: AC-4 は「描画ロジック (F-B-01 の `<TransitionSeries>`) には触れない」と明示。UI のみ変更。`handleClipUpdate` で `transition.duration` を更新する形。

---

### F-D-03: 字幕スタイルプリセット拡充 (20+ 種)

**現状コード**

- `frontend/src/features/editor/domains/panels/components/panel-presets.tsx:10` — `TextPreset = { id: string, label: string, overlay: Partial<TextOverlayStyle> }`
- `panel-presets.tsx:21-131` — `DEFAULT_PRESETS` 配列: 現在 7 件 (`title`, `caption`, `subtitle`, `credit`, `outlined`, `outlined-shadow`, `multi-stroke`)
- AC-5 は「20 種以上」、現在 7 種 → **13 件以上の追加が必要**
- AC-5 は「CSS 定数として `frontend/src/features/editor/domains/text/` 配下に配置」と指定

**注意**: `domains/text/` ディレクトリは現在 0_brief.md 調査時点での存在確認が必要 (未確認)。`domains/panels/` 配下の `panel-presets.tsx` 内か別ファイルかを確認すること。

**TextOverlayStyle の確認が必要なフィールド**: `types.ts` の `TextOverlayStyle` 型を確認し、利用可能なスタイルプロパティ全体を把握する必要がある (調査中に直接読まず)。

---

### F-D-04: 字幕の一括スタイル変更

**現状コード**

- `frontend/src/features/editor/domains/panels/components/inspector-panel.tsx` — 現在は単一クリップ選択のみ処理。マルチ選択時のバルク更新ロジックなし
- `frontend/src/features/editor/domains/timeline/hooks/use-timeline-state.ts` — 選択管理の確認が必要 (selectedClipIds または selectedClips)
- `use-timeline-state.ts:218` — `commitTimelineChange` で Undo/Redo 対応可能 (単一トランザクション)

**実装箇所**
1. マルチ選択された字幕クリップの検出ロジック
2. 一括適用ダイアログ (確認ダイアログ、AC-6)
3. `commitTimelineChange` を 1 回呼ぶ単一 Undo トランザクション

---

### F-G-01: 文字起こしパネル (transcript.json UI 接続)

**現状コード**

- `frontend/src/app/api/v1/analyze/[jobId]/result/[kind]/route.ts:14-23` — `ALLOWED_KINDS` に `transcript` 含まれる。API は実装済み
- `frontend/src/features/editor/domains/panels/services/analyze-api.ts:118-124` — `getAnalyzeHighlights` のみ実装。`getAnalyzeTranscript` なし
- `frontend/src/features/editor/domains/layout/components/sidebar.tsx:23-30` — `SidebarView` 型に `"transcript"` なし
- `sidebar.tsx:51-59` — `SIDEBAR_NAV_ITEMS` 7 件。`transcript` ビューなし
- `frontend/src/features/editor/domains/panels/components/panel-analysis.tsx` — 既存パネルの loading/error/success パターンのテンプレートとして使用可

**transcript.json スキーマ** (worker/src/domain/asr.py より確認):
```
{ language, duration_ms, model, segments: [{start_ms, end_ms, text, speaker_id}], words: [...] }
```

**実装箇所**
1. `analyze-api.ts` に `getAnalyzeTranscript` 関数追加
2. `sidebar.tsx` に `"transcript"` ビュー追加
3. `domains/panels/components/panel-transcript.tsx` 新規作成
4. プレイヘッドジャンプは `useEditorContext` または `project` ドメインの再生位置 setter を確認

---

### F-G-03: シーン Storyboard (shots.json 読み込み)

**現状コード**

- `frontend/src/app/api/v1/analyze/[jobId]/result/[kind]/route.ts:14-23` — `ALLOWED_KINDS` に `shots` 含まれる。API は実装済み
- `analyze-api.ts` — `getAnalyzeShots` なし
- `sidebar.tsx` — `"storyboard"` ビューなし
- `frontend/src/features/editor/shared/media-thumbnail.tsx` (存在推測) — AC-8 で再利用を指示

**shots.json スキーマ** (worker/src/video/scenes.py:56-63 より確認):
```
{ detector, threshold, shots: [{start_ms, end_ms}], cut_points_ms: number[] }
```
AC-8 の `{ timestamp_ms, confidence }[]` 記述は**誤り** — 実際は `shots[].start_ms` を使用する。

**実装箇所**
1. `analyze-api.ts` に `getAnalyzeShots` 関数追加
2. `sidebar.tsx` に `"storyboard"` ビュー追加
3. `domains/panels/components/panel-storyboard.tsx` 新規作成
4. 既存サムネイルコンポーネントの再利用 (パス確認が必要)

---

### F-F-04: 自動シーン分割 (shots.json で splitClip 連打)

**現状コード**

- `frontend/src/features/editor/domains/timeline/hooks/use-timeline-state.ts:400` — `handleSplitClip` 実装済み。AC-9 で「変更しない」と明示
- `shots.json` の `cut_points_ms[]` が分割点として使用可能
- `analyze-api.ts` — `getAnalyzeShots` 共有 (F-G-03 と同じ fetch 関数)
- `commitTimelineChange` — 単一 Undo 単位として全分割を 1 トランザクションに包む実装が必要

**実装箇所**
1. `analyze-api.ts` の `getAnalyzeShots` を F-G-03 と共有
2. タイムライン UI にボタン追加 (どのパネルに配置するかは要検討)
3. `cut_points_ms` をループし `handleSplitClip` を呼ぶロジック (requestIdleCallback 検討)
4. 1 Undo 単位化: `use-timeline-state.ts` の Undo/Redo 実装確認が必要

---

### F-I-01: エクスポート UI 整備 (4K プリセット追加)

**現状コード**

- `frontend/src/features/editor/constants.ts:27-31` — `EXPORT_CONSTANTS.RESOLUTIONS`: `720p` と `1080p` のみ
- `frontend/src/features/editor/domains/export/state/export-store.ts:3` — `Resolution = "720p" | "1080p"`
- `frontend/src/features/editor/domains/export/components/export-dialog.tsx:24-27` — `RESOLUTION_OPTIONS`: `720p` と `1080p` のみ
- `export-dialog.tsx:35-38` — H.265 コーデックは実装済み (触らない)

**バックエンド検証**: `backend/internal` に `1080p` / `resolution` の文字列なし (grep 確認済み) → Go 側で解像度のホワイトリスト検証なし。4K 追加は frontend のみで完結する。

**実装箇所**
1. `constants.ts` の `RESOLUTIONS` に `{ value: "4k", label: "4K (3840×2160)", width: 3840, height: 2160 }` 追加
2. `export-store.ts` の `Resolution` 型に `"4k"` 追加
3. `export-dialog.tsx` の `RESOLUTION_OPTIONS` に 4K エントリ追加

---

## §3 共通インフラ確認

### Worker 出力 JSON スキーマ

| ファイル | 実際のスキーマ (worker コード確認済み) |
|---|---|
| `transcript.json` | `{ language, duration_ms, model, segments: [{start_ms, end_ms, text, speaker_id}], words: [...] }` |
| `shots.json` | `{ detector, threshold, shots: [{start_ms, end_ms}], cut_points_ms: number[] }` |
| `silence.json` | `{ silences: [{start_ms, end_ms, db_threshold, min_duration_ms}] }` |

### Storage アクセスパターン

- MinIO パス: `analysis/{userId}/{projectId}/{jobId}/{kind}.json`
- API: `/api/v1/analyze/[jobId]/result/[kind]/route.ts` — Server Component からのみアクセス可
- Frontend fetch: `analyze-api.ts` の関数経由 (Client Component から fetch)

### Vitest 設定

- `frontend/src/features/editor/domains/preview/compositions/__tests__/clip-sequence.test.tsx` — Remotion モックパターン確認済み
  - `vi.mock("remotion", () => ({ useCurrentFrame: () => 0, interpolate: (frame, input, output) => output[0], ... }))`
- `frontend/src/__test-utils__/editor-factories.ts` — `makeClip`, `makeTrack`, `makeMedia`, `makeTextOverlay` ファクトリ利用可能

---

## §4 推奨着手順序

**Step 1 (独立、最小リスク)**
- F-I-01: 3 ファイルのみ変更、リスクゼロ
- F-D-03: 定数配列追加のみ

**Step 2 (型変更を先行)**
- F-A-02 の `types.ts` に `isSolo?: boolean` 追加 (型変更は波及大のため早期に)
- F-C-01 の `ClipEffects` / `grayscale` 判断 (乖離2 の解決が前提)

**Step 3 (レンダリング配線)**
- F-C-01: `clip-sequence.tsx` CSS filter 追加
- F-B-05: `clip-sequence.tsx` opacity interpolate 追加 (F-C-01 と同一ファイル連続編集)

**Step 4 (Timeline UI)**
- F-A-02: TrackHeader M/S/L ボタン + `main-composition.tsx` solo フィルタ
- F-B-03: transition duration ドラッグハンドル

**Step 5 (analyze-api.ts 共有 fetch 先行)**
- `analyze-api.ts` に `getAnalyzeTranscript` / `getAnalyzeShots` 追加
- F-G-01: transcript パネル
- F-G-03: storyboard パネル
- F-F-04: 自動シーン分割 (shots fetch は F-G-03 と共有)

**Step 6 (Inspector 変更)**
- F-C-01 の inspector UI スライダー追加
- F-D-04: マルチ選択バルク変更

---

## 補足 (調査範囲外の気付き)

- `use-timeline-state.ts:174` に `initialStoryboard: _initialStoryboard // FIXME: unused` のコメントあり。Storyboard 関連の未使用コードが既に存在する。
- `inspector-panel.tsx:48-49` に `CANVAS_W = 1920`, `CANVAS_H = 1080` がハードコードされている。4K 対応時に影響する可能性があるが、F-I-01 の受入条件には記載なし (at-planner に委ねる)。
- `domains/text/` ディレクトリの存在確認が未実施。AC-5 が指定する配置先として確認が必要。
