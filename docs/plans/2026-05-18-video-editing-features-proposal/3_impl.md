# 実装スケッチ — 動画編集機能 提案レポート

> **注意**: このドキュメントは提案フェーズの実装スケッチであり、**ソースコードの変更を一切含まない**。
> 各機能を実際に実装する際に「最初に触るファイル」と「既存資産の再利用範囲」を整理したものである。
> コード変更なし・仮説含む記述には `(推測)` を付記する。

---

## §1 全体方針

### 1.1 提案フェーズの位置づけ

本ドキュメントは `2_plan.md` に記載された 53 機能について、実装フェーズ移行時の初動コストと既存資産の再利用可否を明確化するものである。
**コードは変更しない**。`Write` / `Edit` で `.ts` / `.tsx` / `.go` / `.py` 等のソースを書き換えることは禁止されている。

### 1.2 マイルストーン対応

| マイルストーン | 優先度 | 対象機能数 | 本ドキュメントでの扱い |
|:---|:---|---:|:---|
| M2 | P0 | 10 | §2 に詳細スケッチ（表形式）|
| M2 | P1 | 10 | §3 に 3〜5 行ノート |
| M3 | P0/P1 | 23 | 今回はスコープ外 |
| Backlog | — | 10 | 今回はスコープ外 |

### 1.3 重要な事前確認事項

調査の結果、**`1_explore.md` および `2_plan.md` での「未実装」評価と実コードが乖離している機能**が 1 件発見された。

- **F-I-01 (エクスポート UI)**: 計画書では「フロントエンドパネル状況不明」と記載されていたが、`frontend/src/features/editor/domains/export/` ディレクトリが存在し、ExportDialog・export-store (Zustand)・use-export ホック群・Next.js API ルートが実装済みである。P0 スケッチ内で詳述する（§2.9）。

---

## §2 M2/P0 機能スケッチ（10 機能）

各機能について以下の列を記載する。

- **機能 ID / 機能名** — `2_plan.md` の識別子
- **最初に触るファイル** — 実装着手時に最初に開くファイル（`path:line` 形式）
- **既存資産再利用** — 変更なしで使える既存コード
- **新規追加** — 純増するコード量の概算
- **想定 PR サイズ** — S (< 200 行) / M (200–500 行) / L (500 行超)
- **ブロッカー** — 先行実装が必要な依存
- **注意事項** — linter / 型 / アーキテクチャ上の制約

---

### F-A-02: トラック Mute / Solo

| 項目 | 内容 |
|:---|:---|
| **機能 ID** | F-A-02 |
| **機能名** | トラック Mute / Solo 切替 |
| **最初に触るファイル** | `frontend/src/features/editor/types.ts:55` |

**既存資産再利用**

- `Track.isMuted?: boolean` は `types.ts:59` に定義済み
- `Track.isLocked?: boolean` は `types.ts:60` に定義済み
- `timeline-clip.tsx:99` で `isMuted ? opacity: 0.4` の視覚フィードバックが実装済み
- `main-composition.tsx:29–33` でトラック別のクリップ描画ループが存在する

**新規追加**

1. `types.ts` に `isSolo?: boolean` フィールドを追加（1 行）
2. `use-timeline-state.ts` に `handleTrackUpdate` 経由の Solo トグルロジックを追加（Solo 有効時は他トラックを Mute 扱いにする派生ロジック）
3. `main-composition.tsx` にトラック Mute/Solo フィルタを追加（Solo が 1 件以上あれば Solo 以外を描画スキップ）
4. タイムライン UI のトラックヘッダーに M/S ボタンを追加

**想定 PR サイズ** M

**ブロッカー** なし

**注意事項**

- `Track.isSolo` は `INITIAL_TRACKS` 定数（`use-timeline-state.ts:17–24`）にも初期値を追加する必要がある
- Solo ロジックは派生 state — `state` に `isSolo` を持ちつつ描画時に計算する設計が望ましい（`useEffect` で別 state に写す実装は禁止: フロントエンドルール）
- Undo/Redo 対象: `commitTimelineChange`（`use-timeline-state.ts:70`）に通す

---

### F-B-03: トランジション時間ドラッグ編集

| 項目 | 内容 |
|:---|:---|
| **機能 ID** | F-B-03 |
| **機能名** | トランジション時間ドラッグ編集 |
| **最初に触るファイル** | `frontend/src/features/editor/domains/timeline/components/timeline-clip.tsx:158` |

**既存資産再利用**

- `timeline-clip.tsx:158–167` に `transitionType` インジケータの描画が存在する
- `TimelineClip.transitionDuration?: number` が `types.ts` に定義済み（`1_explore.md` 調査より）
- D&D ライブラリはタイムラインクリップのドラッグ移動で既に使用済み

**新規追加**

1. トランジション境界部分（クリップ右端）にドラッグハンドル DOM を追加（`timeline-clip.tsx`）
2. `onMouseDown` → `pointerMove` でクリップ幅を変更するロジック（ローカル状態で追跡 → `handleClipUpdate` コールバック）
3. `use-timeline-state.ts` に `transitionDuration` 更新パスを確認（`handleClipUpdate` で対応済み可能性あり (推測)）

**想定 PR サイズ** M

**ブロッカー** なし（F-B-05 とは独立）

**注意事項**

- ドラッグ中は `pointerEvents: none` を隣接クリップに付与して意図しない hover を防ぐ
- `transitionDuration` の最小値制約（0 秒未満禁止）を `handleClipUpdate` 側で保持する
- Undo/Redo: `commitTimelineChange` 経由が必要

---

### F-B-05: フェードイン / フェードアウト描画

| 項目 | 内容 |
|:---|:---|
| **機能 ID** | F-B-05 |
| **機能名** | Fade In / Fade Out 描画（Remotion Player 反映）|
| **最初に触るファイル** | `frontend/src/features/editor/domains/preview/compositions/clip-sequence.tsx:136` |

**既存資産再利用**

- `TimelineClip.fadeIn?: number` / `fadeOut?: number` は `types.ts:48–49` に定義済み
- `timeline-clip.tsx:134–155` でタイムライン上のフェード三角形 UI は描画済み
- `clip-sequence.tsx:2` で `interpolate` が remotion から import 済み（他用途）

**新規追加**

1. `clip-sequence.tsx` の `mediaStyle` オブジェクト（行 136–142）に `opacity` を追加
   ```
   opacity: interpolate(frame, [0, fadeInFrames, totalFrames - fadeOutFrames, totalFrames], [0, 1, 1, 0], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' })
   ```
   ただし `fadeIn === 0` のケースで `[0, 0, ...]` とならないようガード必要
2. `useCurrentFrame` / `fps` の取得（`clip-sequence.tsx` で既に使用済み (推測)）

**想定 PR サイズ** S

**ブロッカー** なし

**注意事項**

- フレーム数変換: `fadeIn` は秒単位 → `Math.round(clip.fadeIn * fps)` でフレームへ変換（`TimelineClip.offset` と同様の換算）
- `fadeIn + fadeOut > totalDuration` の場合にクリップする上限ガードが必要
- テキストオーバーレイクリップも同じ `mediaStyle` を参照するため、テキスト以外の条件分岐に注意

---

### F-C-01: クリップエフェクト (明度 / コントラスト / 彩度等)

| 項目 | 内容 |
|:---|:---|
| **機能 ID** | F-C-01 |
| **機能名** | クリップエフェクト（明度・コントラスト・彩度・ブラー・透明度）|
| **最初に触るファイル** | `frontend/src/features/editor/domains/preview/compositions/clip-sequence.tsx:136` |

**既存資産再利用**

- `ClipEffects` 型（`types.ts:18–25`）: `brightness / contrast / saturation / hue / blur / opacity` すべて定義済み
- `TimelineClip.effects?: ClipEffects` が `types.ts` に定義済み
- `clip-sequence.tsx:136–142` の `mediaStyle` オブジェクトに CSS プロパティを追加するだけ

**新規追加**

1. `clip-sequence.tsx` の `mediaStyle` に CSS `filter` プロパティを追加
   - `brightness(${effects.brightness ?? 1})` 形式で連結
2. インスペクタパネル（`inspector-panel.tsx`）にエフェクトスライダー UI を追加
3. `handleClipUpdate` 経由でエフェクト値を永続化（既存パスで対応可 (推測)）

**想定 PR サイズ** M

**ブロッカー** なし

**注意事項**

- CSS `filter` はハードウェアアクセラレーションを使うため Remotion のサーバーサイドレンダで再現可能（Chrome ヘッドレスが CSS filter をサポートするため）
- `opacity` は `mediaStyle.opacity` と `filter: opacity()` が二重適用しないよう注意（F-B-05 のフェードと競合する可能性）
- インスペクタパネルのスライダーは shadcn/ui `<Slider>` を流用する

---

### F-D-03: フレーム単位ジャンプ / ショートカット

| 項目 | 内容 |
|:---|:---|
| **機能 ID** | F-D-03 |
| **機能名** | フレーム単位ジャンプ / キーボードショートカット拡充 |
| **最初に触るファイル** | `frontend/src/features/editor/domains/layout/hooks/use-editor-shortcuts.ts` (推測、実ファイル名は要確認) |

**既存資産再利用**

- キーボードショートカットフックが `layout/` ドメインに既存（`CLAUDE.md` 記載の `layout/` 責務）
- Remotion `<Player>` の `ref` 経由で `seekTo(frame)` が呼び出し可能

**新規追加**

1. ショートカットフックに `,` / `.` キー（フレーム -1 / +1）、`Shift+,` / `Shift+.`（-10 / +10）を追加
2. `preview-player.tsx` の Player ref を Context 経由でショートカットフックに渡す（または `useImperativeHandle` 経由）

**想定 PR サイズ** S

**ブロッカー** なし

**注意事項**

- `<Player>` の `ref` 型は `@remotion/player` の `PlayerRef` を使う（型安全）
- フォーカスが Monaco エディタにある場合はショートカットを無効化する制御が必要（Monaco のキーバインドと競合）
- ショートカット追加は `use-editor-shortcuts.ts`（または相当ファイル）に集約し、`editor.tsx` に散らさない

---

### F-D-04: スナップ精度設定

| 項目 | 内容 |
|:---|:---|
| **機能 ID** | F-D-04 |
| **機能名** | スナップ精度設定（フレーム / 秒 / マーカー単位）|
| **最初に触るファイル** | `frontend/src/features/editor/domains/timeline/hooks/use-timeline-snap.ts` (推測) |

**既存資産再利用**

- スナップロジックは `timeline/` ドメインに実装済み（`2_plan.md` 記載）
- `constants.ts` にスナップ関連定数が定義されている可能性がある (推測)

**新規追加**

1. スナップ単位を `"frame" | "second" | "marker"` の union で型定義
2. スナップ設定 UI（タイムラインツールバーにプルダウン or ボタン群）
3. スナップロジック関数に `snapUnit` 引数を追加し、計算式を分岐

**想定 PR サイズ** S

**ブロッカー** なし（スナップロジックが存在することが前提 (推測)）

**注意事項**

- スナップ設定は UI state（最寄りの親で持つ）— グローバル store は不要
- `snapToFrames` / `snapToSeconds` の切り替えは乗算係数の変更のみで実現できる (推測)

---

### F-F-04: AI ハイライト候補表示

| 項目 | 内容 |
|:---|:---|
| **機能 ID** | F-F-04 |
| **機能名** | AI ハイライト候補表示（Worker 出力の活用）|
| **最初に触るファイル** | `frontend/src/features/editor/domains/panels/services/analyze-api.ts:118` |

**既存資産再利用**

- `analyze-api.ts:118–124`: `getAnalyzeHighlights(jobId)` が実装済み
- `frontend/src/app/api/v1/analyze/[jobId]/result/[kind]/route.ts:14–23`: `highlights` を含む全 8 種類を `ALLOWED_KINDS` に登録済み（サーバーサイドは完成）
- `highlights.json` スキーマ（開始/終了/スコア）はワーカー側で出力済み

**新規追加**

1. ハイライト候補リスト UI コンポーネント（分析パネル内）
2. ハイライト候補クリック → タイムラインのプレイヘッドを該当フレームへシーク
3. ハイライト候補クリック → タイムラインに新規クリップとして追加するオプション UI

**想定 PR サイズ** M

**ブロッカー** なし（サーバーサイド完成済み）

**注意事項**

- `highlights.json` の型定義をフロントエンドに追加する（`types.ts` または `analyze-api.ts` 内）
- 分析パネルの状態管理は現在コンポーネントローカル（`panel-analysis.tsx`）— ハイライト候補もローカル state で管理するのが既存パターンに合致
- `getAnalyzeHighlights` は既存実装そのまま再利用できる

---

### F-G-01: ASR 文字起こし表示

| 項目 | 内容 |
|:---|:---|
| **機能 ID** | F-G-01 |
| **機能名** | ASR 文字起こしパネル表示 |
| **最初に触るファイル** | `frontend/src/features/editor/domains/panels/services/analyze-api.ts` |

**既存資産再利用**

- `frontend/src/app/api/v1/analyze/[jobId]/result/[kind]/route.ts:14–23`: `transcript` は `ALLOWED_KINDS` 登録済み（サーバー完成）
- `getAnalyzeHighlights` と同一パターンで `getAnalyzeTranscript(jobId)` を追加するだけ
- 分析パネルの既存 UI 構造（タブ切り替え）を再利用

**新規追加**

1. `analyze-api.ts` に `getAnalyzeTranscript(jobId)` を追加（5 行程度）
2. 文字起こし表示コンポーネント（話者ラベル + タイムスタンプ + テキスト）
3. 行クリック → プレイヘッドシーク連動

**想定 PR サイズ** M

**ブロッカー** なし

**注意事項**

- `transcript.json` の型: `{ segments: { start: number; end: number; speaker: string; text: string }[] }` (推測、ワーカー出力スキーマを確認)
- 話者ラベルは色分け表示が UX 上効果的（shadcn `Badge` コンポーネント活用）
- 大量セグメント（1 時間動画 = 数百行）の場合は仮想スクロールが必要（初回は `overflow-y: auto` で許容、本格対応は P1 以降 (推測)）

---

### F-G-03: ショット境界自動検出 UI

| 項目 | 内容 |
|:---|:---|
| **機能 ID** | F-G-03 |
| **機能名** | ショット境界自動検出 UI（Worker shots.json 活用）|
| **最初に触るファイル** | `frontend/src/features/editor/domains/panels/services/analyze-api.ts` |

**既存資産再利用**

- `frontend/src/app/api/v1/analyze/[jobId]/result/[kind]/route.ts:14–23`: `shots` 登録済み
- F-G-01 と同一のフェッチパターン (`getAnalyzeShots`)
- タイムラインのマーカー表示 UI（存在する場合は再利用、なければ新規）

**新規追加**

1. `analyze-api.ts` に `getAnalyzeShots(jobId)` を追加
2. タイムラインルーラー上にショット境界マーカーを描画
3. ショット境界マーカークリック → プレイヘッドシーク + 自動クリップ分割オプション

**想定 PR サイズ** M

**ブロッカー** なし（F-G-01 と並行実装可能）

**注意事項**

- `shots.json` の型: `{ shots: { start: number; end: number; thumbnail?: string }[] }` (推測)
- タイムラインルーラーへのマーカー描画は `timeline/` ドメインの責務
- 自動クリップ分割は `handleSplitClip`（`use-timeline-state.ts`）を複数回呼び出す形で実装可能 (推測)

---

### F-I-01: エクスポート UI

| 項目 | 内容 |
|:---|:---|
| **機能 ID** | F-I-01 |
| **機能名** | エクスポート UI（解像度 / FPS / コーデック選択）|
| **最初に触るファイル** | `frontend/src/features/editor/domains/export/components/export-dialog.tsx` |

**重要: 既存実装の状況**

> **`1_explore.md` / `2_plan.md` の評価との乖離**: 計画書では「フロントエンドパネル状況不明」と記載されていたが、実コード調査により以下が**実装済み**であることが判明した。

- `frontend/src/features/editor/domains/export/components/export-dialog.tsx`: 解像度(720p/1080p)・FPS(24/30/60)・コーデック(h264/h265)選択 UI が実装済み
- `frontend/src/features/editor/domains/export/state/export-store.ts`: Zustand ストア（jobId / status 8 状態 / error / downloadUrl / settings）が実装済み
- `use-export-actions` / `use-export-polling` フックが実装済み
- `frontend/src/features/editor/domains/layout/components/editor.tsx:21–23`: ExportDialog / useExportActions / useExportPolling / useExportStore がすべて import 済み
- `editor.tsx:70`: `isExportDialogOpen` 状態が存在し、UI に接続済み

**残存タスク（実装が必要な可能性がある箇所）**

以下は実装済み部分と照合した上で確認が必要なギャップ:
1. エクスポート設定のプリセット保存 / 読み込み（嗜好メモリ連動）
2. ウォーターマーク設定（`2_plan.md` に記載がある場合）
3. エクスポート完了後のダウンロード URL の有効期限表示

**想定 PR サイズ** S〜M（残存タスクのみ）

**ブロッカー** なし

**注意事項**

- 実装前に `export-dialog.tsx` の現状を必ず Read して残存ギャップを確定させること
- 重複実装を避けるため、既存 store / フックを拡張する形を取る
- `export-store.ts` の `status` 型（8 状態）を既存の型から逸脱させない

---

## §3 M2/P1 機能ノート（10 機能）

各機能 3〜5 行で「最初に触るファイル」と「要点」を記録する。

---

### F-B-01: クリップ右クリックメニュー

**最初に触るファイル**: `frontend/src/features/editor/domains/timeline/components/timeline-clip.tsx`

`timeline-clip.tsx` に `onContextMenu` ハンドラを追加し、shadcn/ui `<DropdownMenu>` を絶対位置に表示する。メニュー項目はクリップの状態（ロック / グループ）に応じて切り替える。`handleClipUpdate` / `handleSplitClip` / `handleClipDelete` は既存で存在するため、UI のみの追加となる（規模 S）。

---

### F-D-01: マーカー / コメント機能

**最初に触るファイル**: `frontend/src/features/editor/types.ts`

`Marker` 型（`{ id: string; frame: number; label: string; color?: string }`）を新規追加し、タイムライン状態（`use-timeline-state.ts`）に `markers: Marker[]` フィールドを追加する。タイムラインルーラーへの描画は `timeline/` ドメインの責務。`commitTimelineChange` 経由で Undo/Redo 対応が必要（規模 M）。

---

### F-E-01: テキストプリセット拡充

**最初に触るファイル**: `frontend/src/features/editor/domains/panels/components/panel-presets.tsx:21`

`DEFAULT_PRESETS` 配列（現在 7 エントリ）に新規プリセットオブジェクトを追加するだけ。`TextPreset` 型（行 10）が既存のため、型拡張は不要。新規プリセットのデザイン値（フォントサイズ / 色 / 背景 / アニメーション）を決定することが実作業の大半を占める（規模 S）。

---

### F-E-02: テキストアニメーション拡充

**最初に触るファイル**: `frontend/src/features/editor/domains/preview/compositions/clip-sequence.tsx`

テキストオーバーレイの描画部分（行 144–188）にアニメーション variant を追加する。`interpolate` は既に import 済みのため、新規 variant は純粋な数式追加。Remotion の `useCurrentFrame` + `interpolate` で `translateY` / `scale` / `rotate` 等を組み合わせる（規模 S〜M）。

---

### F-F-01: シーン検出ベース自動カット

**最初に触るファイル**: `frontend/src/features/editor/domains/panels/services/analyze-api.ts`

F-G-03 と同じ `shots.json` フェッチを共用。ショット境界データを元に「一括でクリップを分割する」ボタンを分析パネルに追加し、`handleSplitClip` を複数回呼び出す。Worker 出力は既存（サーバーサイド完成済み）のため、フロントエンドのみの作業（規模 M）。

---

### F-F-02: 無音区間カット支援

**最初に触るファイル**: `frontend/src/features/editor/domains/panels/services/analyze-api.ts`

`analyze-api.ts` に `getAnalyzeSilence(jobId)` を追加（F-G-01 と同一パターン）。`silence.json`（`{ silences: { start: number; end: number }[] }` 推測）を取得し、無音区間リストを表示。各区間に「カット」ボタンを配置し `handleSplitClip` + `handleClipDelete` の組み合わせで削除する（規模 M）。

---

### F-F-03: 感情・テンポ自動ハイライト

**最初に触るファイル**: `frontend/src/features/editor/domains/panels/services/analyze-api.ts`

`getAnalyzeEmotion(jobId)` + `getAnalyzeEvents(jobId)` を追加。`emotion.json` と `events.json` の組み合わせでハイライト候補を再計算し、F-F-04 のハイライト UI に統合する。`emotion.json` のスキーマ（valence / arousal per segment 推測）を型として定義する（規模 M）。

---

### F-I-02: SNS リフレーム (アスペクト比切替)

**最初に触るファイル**: `frontend/src/features/editor/domains/panels/components/inspector-panel.tsx:48`

`inspector-panel.tsx:48–49` の `const CANVAS_W = 1920; const CANVAS_H = 1080;` がハードコードされており、これを `VideoConfig.aspectRatio`（`types.ts:77–80`）から動的に取得する形に変更することが起点。`ASPECT_RATIOS` 定数は `constants.ts:189–195` に存在する。`preview-player.tsx:26–28` の `compositionWidth` / `compositionHeight` props も連動させる必要がある（規模 M、§4.4 参照）。

---

### F-K-01: プロジェクト履歴・バージョン管理

**最初に触るファイル**: `frontend/src/app/api/v1/` (Next.js API ルート追加)

タイムライン状態の Snapshot を DB に保存する API エンドポイント新規追加が起点。`use-timeline-state.ts` の Undo/Redo スタック（`timeline-history.ts`）からスナップショットを取得し、バックエンド（Go）へ定期保存する設計が望ましい。フロントエンド単独で完結しないため、Go 側の API エンドポイント追加とセットになる（規模 L）。

---

### F-K-02: コラボ / コメント (リアルタイム)

**最初に触るファイル**: `backend/internal/` (Go 側 WebSocket エンドポイント設計)

フロントエンドの起点は `editor.tsx` への WebSocket クライアント追加。ただし Go 側に WebSocket エンドポイントを新設し、タイムライン差分をブロードキャストする仕組みが先行必要。Operational Transform または CRDT の選択が設計の核心であり、フロントエンドだけでは着手できない（規模 L、M3 以降推奨）。

---

## §4 構造的前提課題

実装フェーズで複数の P0/P1 機能に影響する構造的課題を整理する。これらは個別機能の PR 前に設計決定が必要。

### 4.1 TransitionSeries への移行問題

**現状**

`frontend/src/features/editor/domains/preview/compositions/main-composition.tsx:29–33` は、各クリップを独立した `<Sequence>` として平坦にマッピングしている。

```
sortedTracks.map(track =>
  clipsByTrackId[track.id].map(clip =>
    <ClipSequence key={clip.id} .../>
  )
)
```

**課題**

`@remotion/transitions` の `<TransitionSeries>` は子要素として `<TransitionSeries.Sequence>` を要求する特殊な構造であり、現在の `<Sequence>` の平坦マッピングとは互換性がない。

- `@remotion/transitions` は `constants.ts` でバンドラー externals に登録済みだが、`main-composition.tsx` / `clip-sequence.tsx` では使用されていない
- F-B-05（フェードイン/フェードアウト）は `interpolate` だけで実現できるが、F-B-03（トランジション時間編集）を Remotion ネイティブの `<TransitionSeries>` で実装する場合、`main-composition.tsx` の描画構造を再設計する必要がある

**決定が必要な選択肢**

| 選択肢 | 概要 | コスト |
|:---|:---|:---|
| A: カスタム CSS 実装 | `interpolate` + CSS filter で全トランジションを自前実装 | S（型は既存）|
| B: TransitionSeries 移行 | `main-composition.tsx` を TransitionSeries ベースに再構築 | L（互換性破壊変更）|
| C: 混在（トラックごとに選択）| 同一トラック内の連続クリップのみ TransitionSeries を適用 | M（複雑性増加）|

**推奨**: M2 では選択肢 A（カスタム CSS 実装）で着手し、TransitionSeries 移行は M3 以降に分離する。

---

### 4.2 Worker 出力スキーマの型定義

**現状**

Worker が出力する 8 種類の JSON（transcript / emotion / shots / silence / events / pattern / highlights / meta）のうち、フロントエンドに型定義があるのは `highlights` のみ（`analyze-api.ts` の推測型）。

**課題**

F-G-01（文字起こし）・F-G-03（ショット境界）・F-F-02（無音区間）・F-F-03（感情）を実装する際、それぞれの JSON スキーマを TypeScript 型として定義する必要がある。スキーマが Worker 側（Python）と乖離すると実行時エラーになる。

**決定が必要な事項**

1. Worker 出力スキーマの正本はどこか（Python 型定義 / Pydantic モデル / docs/design/ の仕様書）
2. フロントエンド型は `analyze-api.ts` に inline で定義するか、`types.ts` に集約するか
3. スキーマ変更時の通知フロー（Worker 変更 → フロント型更新の連動）

**推奨**: `worker/` の Pydantic モデルを正本とし、OpenAPI または JSON Schema で export してフロントエンドの型を自動生成する体制が理想。M2 では手動 inline 型で許容し、M3 で自動生成に移行する。

---

### 4.3 分析状態のグローバル管理

**現状**

分析パネル（`panel-analysis.tsx`）の状態はコンポーネントローカルであり、グローバル store は存在しない。

**課題**

F-G-01（文字起こし）・F-G-03（ショット境界）・F-F-04（ハイライト）が同時に分析データを参照する場合、それぞれがローカル state を持つと API が重複呼び出しされる。また、タイムライン側（マーカー表示）と分析パネル側（リスト表示）で同じ `shots.json` を共有したい場面が生じる。

**決定が必要な事項**

1. 分析データをグローバル Zustand ストア（`useAnalysisStore` 等）に移管するか
2. ローカル state のままで重複フェッチを `jobId` キーのキャッシュで防ぐか（React Query / SWR 導入）
3. 分析データはどのスコープでリセットするか（プロジェクト切替時）

**推奨**: M2 では `SWR` または `React Query` のキャッシュで重複防止し、グローバル store 化は M3 に持ち越す。既存パターン（ローカル state）を過度に壊さない。

---

### 4.4 Composition / Player の境界と動的アスペクト比

**現状**

- `preview-player.tsx:26–28`: `compositionWidth` / `compositionHeight` / `fps` を props として受け取る
- `inspector-panel.tsx:48–49`: `const CANVAS_W = 1920; const CANVAS_H = 1080;` がハードコード
- `VideoConfig.aspectRatio` は `types.ts:77–80` に存在するが、Player の width/height へのマッピングが明示されていない

**課題**

F-I-02（SNS リフレーム）を実装する際、アスペクト比変更が以下すべてに伝播する必要がある:

1. `VideoConfig.aspectRatio` → 解像度（px）への換算関数
2. `preview-player.tsx` の `compositionWidth` / `compositionHeight`
3. `inspector-panel.tsx` の `CANVAS_W` / `CANVAS_H`（ハードコード除去）
4. `main-composition.tsx` の描画サイズ（Remotion の `<Composition>` 定義）

**決定が必要な事項**

1. `aspectRatio` → `width × height` のマッピング表を `constants.ts` の `ASPECT_RATIOS`（行 189–195）に追加するか
2. `VideoConfig` を更新する store action（`useProjectStore` または `useTimelineState`）をどこに配置するか
3. アスペクト比変更時に既存クリップの `position` / `scale` をリセットするか保持するか

**推奨**: `ASPECT_RATIOS` に `{ label, value, width, height }` を追加し、`inspector-panel.tsx` の `CANVAS_W` / `CANVAS_H` をここから参照するよう変更する。Player への伝播は `EditorProvider` の Context 経由が適切。

---

## §5 Linter / 規約 準拠ノート

### 5.1 フロントエンド (ESLint)

`frontend/eslint.config.mjs` に準拠するために注意すべき点:

| 規約 | 関連機能 | 対処方法 |
|:---|:---|:---|
| `"use client"` は必要最小限 | F-D-03 (ショートカット) / F-A-02 (Mute/Solo) | 状態を持つコンポーネントにのみ付与。ショートカットフックは既存の `layout/` フックを拡張 |
| boolean props は `isXxx` / `canXxx` | F-A-02 (isSolo 追加) | `isSolo` は命名規則に適合（`is` prefix）|
| コールバックは `onXxx` | F-B-03 (ドラッグハンドル) | `onTransitionDrag` / `onTransitionDragEnd` 等で統一 |
| `useEffect` に派生 state を持ち込まない | F-A-02 (Solo フィルタリング) | Solo 有効時のトラックフィルタは描画時に計算（memo/useMemo 活用）|
| `key` に index を使わない | F-E-01 (プリセット拡充) | `DEFAULT_PRESETS` に `id` フィールドを追加して key に使用 |
| Server Component をデフォルト | 分析 API 呼び出し | `panel-analysis.tsx` は既に "use client" の Container — 変更不要 |
| shadcn/ui は直接改造しない | F-C-01 (インスペクタスライダー) | shadcn `<Slider>` をラップするコンポーネントを作成 |

### 5.2 バックエンド (golangci-lint)

Go 側の変更が発生する場合（F-K-01 バージョン管理 / F-K-02 コラボ）:

| 規約 | 適用場面 |
|:---|:---|
| `context.Context` を struct に保持しない | WebSocket ハンドラ設計時 (F-K-02) |
| `resp.Body` は `defer close` | 新規 HTTP クライアントを追加する場合 |
| `errors.Is` / `errors.As` 前提でラップ | 新規 API エンドポイントのエラーハンドリング |
| `//nolint` には理由コメント必須 | 特殊な型変換が必要な場合 |
| `time.Sleep` 依存テスト禁止 | F-K-01 のポーリングテスト |

### 5.3 ワーカー (ruff)

Worker 側のスキーマ変更（`4.2` 参照）が発生する場合:

- `ruff check src/ tests/` を実行してから PR を作成する
- Pydantic v2 の `model_validator` / `field_validator` を活用してスキーマの自己文書化を維持する

---

## §6 既存資産 vs 新規追加 の境界整理

### 6.1 変更不要（完成済み）

| ファイル / 機能 | 根拠 |
|:---|:---|
| `frontend/src/app/api/v1/analyze/[jobId]/result/[kind]/route.ts` | `ALLOWED_KINDS` に全 8 種類登録済み（行 14–23）|
| `frontend/src/features/editor/domains/export/` ディレクトリ全体 | ExportDialog / export-store / use-export hooks 実装済み |
| `frontend/src/features/editor/domains/panels/services/analyze-api.ts` の `getAnalyzeHighlights` | 実装済み（行 118–124）|
| `frontend/src/features/editor/types.ts` の `ClipEffects` / `TransitionType` / `fadeIn` / `fadeOut` | 型定義のみ完成、実装を待つ状態 |
| `frontend/src/features/editor/constants.ts` の `TRANSITION_TYPES` / `ASPECT_RATIOS` | 定数定義済み（行 172–179 / 189–195）|
| `frontend/src/features/editor/domains/timeline/components/timeline-clip.tsx` のフェード三角形 UI | タイムライン可視化済み（行 134–155）|

### 6.2 型定義あり・描画なし（「実装待ち」状態）

| 機能 | 型 | 未実装部分 |
|:---|:---|:---|
| フェードイン/フェードアウト (F-B-05) | `TimelineClip.fadeIn/fadeOut` 定義済み | `clip-sequence.tsx` に `opacity` interpolation なし |
| クリップエフェクト (F-C-01) | `ClipEffects` 型定義済み | `clip-sequence.tsx` の `mediaStyle` に CSS filter なし |
| トランジション (F-B-03/F-B-05 関連) | `TransitionType` 定義済み | `main-composition.tsx` に `<TransitionSeries>` なし |
| トラック Solo (F-A-02) | `isMuted/isLocked` 定義済み | `isSolo` フィールド自体が未存在 |

### 6.3 純粋に新規追加が必要

| 機能 | 新規追加が必要な理由 |
|:---|:---|
| ASR 文字起こし UI (F-G-01) | フェッチ関数 + 表示コンポーネントが存在しない |
| ショット境界 UI (F-G-03) | フェッチ関数 + タイムラインマーカーが存在しない |
| フレーム単位ジャンプ (F-D-03) | ショートカットキーの追加（既存フックへの拡張）|
| マーカー機能 (F-D-01) | `Marker` 型 + タイムライン状態 + 描画が存在しない |
| プロジェクト履歴 (F-K-01) | スナップショット API（Go 側）+ 履歴 UI が存在しない |
| コラボ (F-K-02) | WebSocket エンドポイント + クライアントが存在しない |

### 6.4 「設計あり・実装あり」と誤認されやすいもの

- **F-I-01 エクスポート**: `1_explore.md` / `2_plan.md` で「実装状況不明」と評価されていたが、**実装済み**。P0 対象から残存ギャップの確認タスクのみに縮小すべき。
- **StoryboardPanel**: `types.ts:64–75` に型が定義されているが、`use-timeline-state.ts:174` に `_initialStoryboard, // FIXME: unused` とありデッドコード状態。F 系機能との混同注意。

---

## §7 補足 — 実装着手前チェックリスト

M2/P0 実装を開始する前に確認すべき事項:

- [ ] F-I-01 の残存ギャップを `export-dialog.tsx` の現状 Read で確定させる
- [ ] Worker 出力スキーマ（`transcript.json` / `shots.json` / `silence.json` / `emotion.json`）の正本を確認し TypeScript 型を確定させる
- [ ] §4.1 の TransitionSeries 問題: M2 では「カスタム CSS 実装（選択肢 A）」で進めることを確定させる
- [ ] §4.3 の分析状態管理: SWR/React Query 導入の可否を確定させる（既存 fetch パターンとの整合）
- [ ] `use-timeline-state.ts` の `handleClipUpdate` が `effects` / `fadeIn` / `fadeOut` フィールドの更新を受け付けるか実コードで確認する
- [ ] `inspector-panel.tsx:48–49` のハードコードが F-I-02 以外の機能にも影響しないか確認する

---

*このドキュメントはコード変更を含まない提案フェーズのスケッチである。実装フェーズ移行後は、各 PR の実績に基づいて更新する。*
