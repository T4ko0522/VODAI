# Refactor メモ

`frontend/src/` 全体を静的解析した結果。未使用要素・eslint-disable・FIXME/TODO をまとめたもの。

---

## 1. eslint-disable コメント

| ファイル | 行 | ルール | 理由 |
|---|---|---|---|
| `features/editor/context/editor-context.tsx` | 2 | `react-refresh/only-export-components` | Context と各種 hook を同一ファイルでエクスポートするため必須。構造が変わらない限り維持。 |
| `features/editor/utils/workspace-bundler.ts` | 380 | `no-new-func` | `new Function()` でモジュールバンドラを実装。代替手段なし。 |
| `features/profile/AvatarCropDialog.tsx` | 148 | `next/no-img-element` | `ReactCrop` が `ref`/`naturalWidth` を必要とするため `<img>` 使用。`<Image>` に変更不可。 |
| `features/projects/ThumbnailCropDialog.tsx` | 140 | `next/no-img-element` | 同上。 |
| `hooks/use-mobile.ts` | 15 | `react-hooks-extra/no-direct-set-state-in-use-effect` | メディアクエリの初期値をマウント時に 1 回だけ設定するため意図的。 |
| `hooks/useURL.ts` | 26 | `react-hooks/exhaustive-deps` | パス文字列を展開前に依存チェックが走る設計。意図的な省略。 |
| `features/editor/components/code-editor.tsx` | 140 | `next/no-img-element` | `BinaryPreview` で dataUrl をプレビュー表示するため `<img>` を直接使用。リモート画像ではないため `next/image` 不要。 |
| `features/editor/utils/workspace-bundler.ts` | 86 | `ts/no-use-before-define` | `STATIC_MODULES` 内の `staticFile` オーバーライドが `currentBuildFiles` を前方参照する必要があるため。宣言順の変更では解決不可。 |

**対応方針**: すべて理由があり適切に配置済み。変更不要。ただし将来的に `AvatarCropDialog` / `ThumbnailCropDialog` を `next/image` 互換ライブラリに移行できれば削除できる。

---

## 2. `_` プレフィックス付き未使用パラメータ（FIXME 付き）

これらは「将来使う予定で定義したが今は不要」または「インターフェース上の要件で受け取るが使わない」もの。FIXME が付いているものは積極的に整理の対象。

### 2-1. `features/editor/components/timeline-markers.tsx`

```
L34: onMarkerDoubleClick: _onMarkerDoubleClick, // FIXME: unused
```

- `TimelineMarkersProps` に `onMarkerDoubleClick` が定義されているが、内部では `handleDoubleClick`（インライン実装）を使っており呼ばれない。
- **対応案**: props から `onMarkerDoubleClick` を削除するか、内部の `handleDoubleClick` を外部コールバックに置き換えて一本化する。

### 2-2. `features/editor/components/timeline.tsx`

```
L279: const handleClickOutside = (_e: MouseEvent) => { // FIXME: unused
L526: onKeyDown={(_e) => { // FIXME: unused (existing key handling)
```

- `handleClickOutside` は `addEventListener` に渡されているが、引数 `_e` は使われていない（MouseEvent の中身が不要）。これ自体は問題なし（慣習的な書き方）。
- `onKeyDown` のコールバックに `_e` を受け取るが処理が空。既存の key handling で対応済みとのことで、ハンドラごと削除できる可能性がある。
- **対応案**: `onKeyDown` の空ハンドラを削除して冗長なイベントバインドを解消する。

### 2-3. `features/editor/hooks/use-timeline-keyboard.ts`

```
L30: zoomLevel: _zoomLevel, // FIXME: unused
L31: isPlaying: _isPlaying, // FIXME: unused
```

- `UseTimelineKeyboardOptions` に型定義はあるが、フック内で参照されていない。
- **対応案**: `UseTimelineKeyboardOptions` の型から `zoomLevel` / `isPlaying` を削除し、呼び出し元（`timeline.tsx`）から渡すのを止める。

### 2-4. `features/editor/hooks/use-timeline-state.ts`

```
L97: initialStoryboard: _initialStoryboard, // FIXME: unused
```

- `UseTimelineStateOptions` に `initialStoryboard` があるが、フック内で参照なし。
- **対応案**: 型定義とパラメータを削除。呼び出し元で渡していなければそのまま除去可能。

### 2-5. `features/editor/components/preview-player.tsx`

```
L62: onPlay: _onPlay,
L63: onTogglePlay: _onTogglePlay,
```

- `PreviewPlayerProps` に定義されているが内部未使用。
- `editor.tsx` L412 で `onPlay={() => setIsPlaying(true)}` として渡されているが受け取り側で無視されている。
- **対応案**: `PreviewPlayerProps` から削除し、`editor.tsx` の渡し側も削除する。

### 2-6. Step 26 Track.type 廃止に伴う未使用パラメータ

Track.type 廃止（汎用トラック化）により、一部の props/パラメータが不要になったが、インターフェース上は維持しているもの。

```
features/editor/components/timeline-context-menu.tsx L30: tracks: _tracks
features/editor/remotion/clip-sequence.tsx            L36: track: _track
features/editor/components/timeline.tsx               L100: onAddTextClip: _onAddTextClip
features/editor/stores/workspace-store.ts             L16: _reject (Promise callback)
```

- **timeline-context-menu.tsx**: `tracks` は Track.type 廃止後にメニュー内で参照不要になった。型定義上は props に残しているが使われていない。
- **clip-sequence.tsx**: `track` は以前 `track.type` でレンダリング分岐していたが、`media.type` ベースに移行したため不要。`ClipSequenceProps` の型互換のため維持。
- **timeline.tsx**: `onAddTextClip` は Track.type 廃止前にテキストトラックへの直接追加に使われていた。現在は `handleAddTextClip` を別経路で呼んでおり不要。
- **workspace-store.ts**: `reject` は `FileReader` の Promise コールバックで `reader.onerror` 時に `resolve(null)` で処理するため未使用。
- **対応案**: `tracks` / `track` / `onAddTextClip` は props 型定義から削除可能。`_reject` は Promise の標準シグネチャなので維持。

### 2-7. `features/editor/components/panel-files.tsx`

```
L110: id: _id,  (ExplorerRow)
L347: tracks: _tracks,
L348: clips: _clips,
L349: media: _media,
L350: mediaMap: _mediaMap,
L351: selectedClipIds: _selectedClipIds,
L353: onSelectClips: _onSelectClips,
```

- `PanelFilesInner` が受け取る props のほぼ全て（`tracks`, `clips`, `media`, `mediaMap`, `selectedClipIds`, `onSelectClips`）が未使用。Workspace ストアに移行したことで props 経由の渡しが不要になったと思われる。
- `ExplorerRow` の `id` (`_id`) も未使用。
- **対応案**:
  - `PanelFilesProps` から不要な props を削除し、`editor.tsx` の `<PanelFiles>` 呼び出しをシンプルにする。
  - `ExplorerRow` の `id` prop が本当に不要なら型定義から除去する。

---

## 3. TODO コメント（未実装）

| ファイル | 行 | 内容 |
|---|---|---|
| `features/editor/hooks/use-editor-ui-state.ts` | 70 | `// TODO: ここで LLM API を呼び、応答を assistant として追加する` |

- チャットメッセージ送信後に LLM API を呼ぶ処理が未実装。現在はユーザーメッセージを state に追加するだけで止まっている。
- **対応**: LLM 対話統合（`docs/go-implementation-order.md` の LLM 対話本体に相当）が完了したらここに実装を入れる。

---

## 4. RTK Query 標準パターン（整理不要）

以下は RTK Query の `providesTags` / `invalidatesTags` コールバックの標準シグネチャで、`_result` / `_error` は慣習的な省略表記。変更不要。

- `features/projects/projectsApi.ts` L67, L83, L93, L108, L118
- `features/users/usersApi.ts` L44, L62, L72（コメントアウト済みコードを含む）

---

## 5. 優先度サマリー

| 優先度 | 対応内容 | ファイル |
|---|---|---|
| **高** | `PanelFilesInner` の未使用 props を全削除 | `panel-files.tsx`, `editor.tsx` |
| **高** | `PreviewPlayer` の `onPlay` / `onTogglePlay` を削除 | `preview-player.tsx`, `editor.tsx` |
| **中** | `useTimelineKeyboard` から `zoomLevel` / `isPlaying` を削除 | `use-timeline-keyboard.ts`, `timeline.tsx` |
| **中** | `useTimelineState` から `initialStoryboard` を削除 | `use-timeline-state.ts` |
| **中** | `TimelineMarkers` の `onMarkerDoubleClick` を整理 | `timeline-markers.tsx` |
| **中** | `ClipSequenceProps` から `track` を削除 | `clip-sequence.tsx`, `main-composition.tsx` |
| **中** | `TimelineContextMenuProps` から `tracks` を削除 | `timeline-context-menu.tsx`, `timeline.tsx` |
| **中** | `Timeline` props から `onAddTextClip` を削除 | `timeline.tsx`, `editor.tsx` |
| **低** | `timeline.tsx` の空 `onKeyDown` ハンドラ除去 | `timeline.tsx` |
| **低** | LLM API TODO 実装 | `use-editor-ui-state.ts` |
