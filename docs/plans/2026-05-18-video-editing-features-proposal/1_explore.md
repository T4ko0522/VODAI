# 探索結果 — VODAI 動画編集機能 現状棚卸し

調査日: 2026-05-18
調査者: at-explorer
対象ブランチ: master (HEAD: abb1731)

---

## 1. リポジトリ構造の概観 (動画編集関連)

```
vodai/
├── frontend/src/features/editor/
│   ├── app/                          # エントリポイント (dynamic import + Suspense)
│   ├── domains/
│   │   ├── layout/                   # EditorProvider, Header, Sidebar, Resize, Shortcuts
│   │   ├── timeline/                 # クリップ/トラック CRUD, D&D, Snap, Undo/Redo
│   │   ├── preview/                  # Remotion Player, MainComposition, ClipSequence
│   │   ├── workspace/               # Monaco コードエディタ, Sucrase バンドラ, API 永続化
│   │   ├── panels/                   # Media, Text/Presets, Inspector, Chat, Analysis, Audio, Error
│   │   └── project/                  # プロジェクト ID / タイトル, 再生状態
│   ├── services/                     # artifact-storage (MinIO アップロード)
│   ├── shared/                       # ErrorBoundary, アイコン, サムネイル, debounce
│   ├── constants.ts                  # エディタ全体定数 (CANVAS_W=1920, CANVAS_H=1080 等)
│   ├── types.ts                      # コアドメイン型定義
│   └── schemas.ts                    # Zod スキーマ (TextOverlayStyle 等)
├── backend/internal/
│   ├── usecase/chat/                 # チャット SSE, 理解実行, 期限切れ reaper
│   ├── usecase/codegen/              # AI コード生成 Executor
│   ├── usecase/dispatcher/           # Runner, Inflight Tracker
│   └── domain/job/                   # ジョブ型, エラーコード
└── worker/src/
    ├── pipeline/runner.py            # 8-phase ML パイプライン
    └── job_loop.py                   # Redis BRPOP ジョブループ
```

---

## 2. 実装済み機能リスト

### 2-A. タイムライン / クリップ操作

| 機能 | 実装場所 | 備考 |
|------|----------|------|
| マルチトラック (最大 50 トラック) | `timeline/hooks/use-timeline-state.ts:INITIAL_TRACKS=50` | 垂直スタック、`order` 昇順で Z 値決定 |
| クリップ追加 (動画 / 画像 / 音声) | `use-timeline-state.ts` `addClip` | OS D&D、メディアパネルから D&D |
| クリップ削除 / 複製 | `use-timeline-state.ts` `deleteClip` / `duplicateClip` | 実装済み |
| クリップ分割 (Split) | `use-timeline-state.ts` `splitClip` | 再生ヘッド位置で分割 |
| リップル削除 | `use-timeline-state.ts` `rippleDeleteClip` | 後続クリップを詰める |
| オーディオ切り離し (Detach Audio) | `use-timeline-state.ts` `detachAudio` | 独立した音声クリップ生成 |
| 上書き (Overwrite) | `use-timeline-state.ts` `overwriteClips` | 指定範囲を新クリップで置換 |
| クリップ移動 / リサイズ | `timeline/components/timeline-clip.tsx` | D&D 実装、スナップ対応 |
| スナップ (他クリップの端) | `timeline/hooks/use-snap.ts` | 実装済み |
| マルチ選択 (Marquee) | `timeline/components/` | 矩形ドラッグ選択 |
| Undo / Redo (差分ベース) | `timeline/utils/timeline-history.ts` | 最大 100 エントリ |
| テキストクリップ追加 | `use-timeline-state.ts` `addTextClip` | パネルから D&D |

### 2-B. プレビュー / レンダリング

| 機能 | 実装場所 | 備考 |
|------|----------|------|
| Remotion Player (インブラウザ) | `preview/components/preview-player.tsx` | `@remotion/player` 4.0.424 |
| 動画クリップ描画 | `preview/compositions/clip-sequence.tsx` → `<OffthreadVideo>` | `startFrom` / `playbackRate` 対応 |
| 画像クリップ描画 | `clip-sequence.tsx` → `<Img>` | 実装済み |
| 音声クリップ描画 | `clip-sequence.tsx` → `<Audio>` | `volume` 制御対応 |
| テキストオーバーレイ描画 | `clip-sequence.tsx` → `<TextOverlayRenderer>` | 後述の詳細参照 |
| クリップ速度変更 | `clip-sequence.tsx` `clip.speed` → `playbackRate` | 速度プリセット: 0.25/0.5/1/1.5/2/4 |
| フリーズフレーム | `clip-sequence.tsx` → `<Freeze>` (`clip.freezeAt`) | 実装済み |
| クリップ音量制御 | `clip-sequence.tsx` `clip.volume` | 実装済み |
| クリップスケール | `clip-sequence.tsx` `clip.scale` → CSS transform | 実装済み |
| マルチトラック合成 (絶対配置) | `preview/compositions/main-composition.tsx` | `<AbsoluteFill>` 積層 |
| キャンバス解像度 | `constants.ts` `CANVAS_W=1920` / `CANVAS_H=1080` | FPS はプロジェクト設定 |
| 自動保存 | `editor-auto-save.ts` + `workspace-store.ts` | スケジューラ + IndexedDB + MinIO |

### 2-C. テキスト / 字幕

| 機能 | 実装場所 | 備考 |
|------|----------|------|
| テキストオーバーレイ (位置 / サイズ) | `TextOverlayRenderer` + `schemas.ts` | Zod 検証済み |
| フォント選択 (Google Fonts) | `panel-text.tsx` | フォント名リスト UI |
| フォントサイズ / ウェイト | `inspector-panel.tsx` | UI 実装済み |
| テキストカラー / 背景色 | `inspector-panel.tsx` | カラーピッカー実装済み |
| テキストストローク | `schemas.ts` `textStrokeSchema` | 最大 2 本、色 + 太さ |
| ドロップシャドウ | `schemas.ts` `textDropShadowSchema` | 色 + blur + offset |
| テキストアニメーション (入場) | `schemas.ts` `animationConfigSchema` | none / fade-in / slide-up / slide-down / typewriter |
| テキストアニメーション (退場) | `schemas.ts` `animationConfigSchema` | none / fade-out / slide-up / slide-down |
| テキストプリセット (7 種) | `panel-presets.tsx` | title / caption / subtitle / credit / outlined / outlined-shadow / multi-stroke |
| インスペクタ シャドウプリセット | `inspector-panel.tsx` `SHADOW_PRESETS` | 複数種類 |

### 2-D. AI / LLM 連携

| 機能 | 実装場所 | 備考 |
|------|----------|------|
| チャット UI | `panels/components/editor-chat.tsx` | メッセージバブル, スナップショット復元ボタン |
| チャット SSE 受信 | `workspace/services/chat-api.ts` `streamChatMessage` | Redis Pub/Sub → Go → SSE |
| コード生成 (LLM → Remotion コード) | `backend/internal/usecase/codegen/` + `workspace-bundler.ts` | Gemini 経由 |
| Sucrase バンドラ (ブラウザ内) | `workspace/services/workspace-bundler.ts` | インブラウザ transpile |
| ファイル差分適用 | `workspace/services/chat-api.ts` `applyChatCodeChanges` | create / update / delete |
| コードエディタ (Monaco) | `workspace/components/code-editor.tsx` | 実装済み |

### 2-E. メディア管理

| 機能 | 実装場所 | 備考 |
|------|----------|------|
| メディアアップロード (MinIO) | `services/artifact-storage.ts` | 署名 URL 方式 |
| メディアパネル (動画 / 画像 / 音声) | `panels/components/panel-media.tsx` | 一覧表示, D&D 対応 |
| サムネイル生成 | `shared/components/thumbnail.tsx` | 実装済み |

### 2-F. 分析 / ハイライト

| 機能 | 実装場所 | 備考 |
|------|----------|------|
| 動画分析ジョブ起動 | `panels/components/panel-analysis.tsx` `createAnalyzeJob` | POST `/api/v1/analyze` |
| ハイライト取得・タイムライン表示 | `panel-analysis.tsx` + `use-timeline-state.ts` | 盛り上がり区間 (arousal/volume z-score) をタイムラインに可視化 (commit `14561d2`) |

---

## 3. 設計済みだが未実装の機能リスト

| 機能 | 型定義場所 | 未実装の証拠 |
|------|-----------|-------------|
| トランジション (cross-dissolve / fade-black / fade-white / wipe-left / wipe-right) | `types.ts` `TransitionType` | `clip-sequence.tsx` に描画コードなし。grep 結果 0 件 |
| クリップエフェクト (brightness / contrast / saturation / hue / blur / opacity) | `types.ts` `ClipEffects` | `clip-sequence.tsx` に `clip.effects` 参照なし |
| フェードイン / フェードアウト (クリップ単位) | `types.ts` `TimelineClip.fadeIn` / `fadeIn` フィールド | `clip-sequence.tsx` に描画コードなし |
| `StoryboardPanel` | `use-timeline-state.ts` `_initialStoryboard // FIXME: unused` | コメント明記 |
| 編集嗜好メモリ (Preference Memory) | `docs/design/preference-design.md` | `preference_profiles` テーブル作成済みのみ。Phase 9 未着手 |
| ワーカー解析結果のエディタ連携 (文字起こし / 感情 / シーン / 沈黙) | `worker/src/pipeline/runner.py` が全出力を MinIO 保存 | フロントエンド `analyze-api.ts` は `highlights.json` のみ取得。他 7 ファイルは未接続 |

### 3-A. `@remotion/*` パッケージの位置づけ

| パッケージ | バンドル場所 | 内部プレビューでの使用 |
|-----------|-------------|----------------------|
| `@remotion/transitions` | `workspace-bundler.ts` externals | **未使用** (LLM 生成コード向け import 解決のみ) |
| `@remotion/captions` | `workspace-bundler.ts` externals | **未使用** (同上) |
| `@remotion/motion-blur` | `workspace-bundler.ts` externals | **未使用** (同上) |
| `@remotion/three` | `workspace-bundler.ts` externals | **未使用** (同上) |

> 推測: LLM がこれらパッケージを `import` するコードを生成した場合に動作するよう登録されているが、内部の `ClipSequence` や `MainComposition` は一切これらを呼ばない。

---

## 4. Remotion / プリセット周りの整理

### 4-A. Remotion バージョンと構成

- バージョン: `remotion` 4.0.424、`@remotion/player` 4.0.424
- エンジン方針: "React コードで動画を表現" (`docs/design/product-design.md`)
- エクスポート: Go 側の RenderJob (`queued → running → done`) が SSR レンダリングを制御

### 4-B. 内部コンポジション構造

```
MainComposition (main-composition.tsx)
  └─ tracks (order 昇順)
       └─ ClipSequence (clip-sequence.tsx)  ← 1 クリップ = 1 <Sequence>
            ├─ <OffthreadVideo>  (video)
            ├─ <Img>             (image)
            ├─ <Audio>           (audio)
            └─ <TextOverlayRenderer>  (textOverlay)
```

### 4-C. テキストプリセット (panel-presets.tsx)

7 種のハードコード `TextPreset`:

| 名前 | 特徴 |
|------|------|
| title | 大文字, 中央, 白, アニメあり |
| caption | 小, 下部, 白 |
| subtitle | 中, 下部中央 |
| credit | 右下, 小, 透明度 |
| outlined | 白文字 + 黒ストローク |
| outlined-shadow | 赤文字 + 白ストローク + ドロップシャドウ |
| multi-stroke | 複数ストローク重ね |

ドラッグ方式: `application/vnd.vodai.text-preset` dataTransfer でタイムラインへ D&D。

### 4-D. Remotion コード生成 (LLM 向け)

- `preview/utils/timeline-to-remotion-codegen.ts` がタイムライン状態を Remotion JSX に変換。
- LLM への文脈提供に使用 (エクスポートおよびプロンプト構築)。
- 注意: 生成コードでのテキストストローク / シャドウは省略されている (簡略化実装)。

---

## 5. ワーカー解析結果の利用可能性

### 5-A. Worker パイプライン出力 (全 8 フェーズ)

| フェーズ | 出力ファイル | 内容 | フロントエンド接続 |
|---------|-------------|------|----------------|
| 1 | `transcript.json` | ASR 文字起こし (Voxtral) | **未接続** |
| 2 | `emotion.json` | 感情スコア (wav2vec2) | **未接続** |
| 3 | `shots.json` | シーン検出結果 | **未接続** |
| 4 | `silence.json` | 無音区間リスト | **未接続** |
| 5 | `events.json` | イベント (話者変化等) | **未接続** |
| 6 | `pattern.json` | 話者パターン | **未接続** |
| 7 | `highlights.json` | 盛り上がり区間 (arousal/volume) | **接続済み** (`analyze-api.ts` `getAnalyzeHighlights`) |
| 8 | `meta.json` | パイプライン完了メタ | **未接続** |

- 保存先: `MinIO analysis/{userId}/{projectId}/{jobId}/`
- フロントエンドが使えるのは `highlights.json` のみ。タイムライン上に z-score ベースのマーカー表示が実装済み。
- 文字起こし (`transcript.json`) を字幕生成や自動カット候補提示に活かす仕組みは**存在しない**。

### 5-B. Worker 処理対象

- ジョブタイプ: `"analyze"` のみ (`worker/src/job_loop.py`)
- Redis BRPOP で Go → Python へ配送
- Go 側のコード生成 (`codegen`) は Go 内 LLM 呼び出しで完結し、Python Worker は関与しない

---

## 6. 編集嗜好メモリの現状

| 項目 | 状態 |
|------|------|
| 設計書 | `docs/design/preference-design.md` — 詳細設計あり |
| DB テーブル | `preference_profiles` テーブル作成済み |
| weight アルゴリズム | 設計のみ |
| accept/reject 収集 | 設計のみ (チャット UI にスナップショット復元ボタンはあるが、嗜好学習への連携なし) |
| LLM プロンプト注入 | 設計のみ |
| 実装フェーズ | Phase 9 — 未着手 (`docs/implementation/implementation-order.md` 参照) |

---

## 7. ギャップに関わる前提情報

### 7-A. 型定義あり・描画なし (実装の空振り)

以下は `types.ts` / `schemas.ts` に定義されているが、`clip-sequence.tsx` に描画コードが存在しない。提案書で "型定義のみ" と明記が必要。

- `TransitionType`: `cross-dissolve` / `fade-black` / `fade-white` / `wipe-left` / `wipe-right`
- `ClipEffects`: `brightness` / `contrast` / `saturation` / `hue` / `blur` / `opacity`
- `TimelineClip.fadeIn` / `fadeOut` (秒数フィールド)

### 7-B. Remotion 制約

- **宣言的レンダリング**: フレーム番号から描画内容を計算する関数型モデル。Real-time プレビューは Remotion Player が担うが、ビデオフィルタ等は React/CSS または FFmpeg 後処理が必要。
- **ブラウザ内トランスパイル (Sucrase)**: TypeScript + JSX → JS の変換のみ。WebGL シェーダー等は別途統合が必要。
- **SSR エクスポート**: `@remotion/renderer` を Go 側で呼び出す。ブラウザ外でも同じコードが動く前提。
- **リアルタイム音声処理**: Remotion は音声の DSP (EQ, コンプ等) を提供しない。Web Audio API 統合が必要。

### 7-C. LLM コード生成の現状カバレッジ

- LLM が生成できるのは Remotion React コード全般。
- ただし、LLM が生成したコードは `@remotion/transitions` 等を `import` して使える (バンドラ側で解決される)。
- 一方で内部プレビューコンポーネントはこれらを使わないため、「LLM 生成コードで動くが、タイムラインで設定しても動かない」機能が混在する可能性がある。

### 7-D. エクスポート

- `docs/design/product-design.md` に RenderJob ステートマシン設計あり。
- フロントエンドから `/api/v1/render` 等のエンドポイント呼び出しは設計上存在するが、実際のエクスポート UI がエディタ内に実装されているかは `editor.tsx` / `header.tsx` の確認が必要。
  - 実装を見た限り `panel-analysis.tsx` は分析ジョブ起動 UI があるが、レンダー (書き出し) 専用の UI コンポーネントは `panels/` 内に見当たらない。エクスポート機能の実装状況は不明 (推測: 設計のみまたは部分実装)。

---

## 8. 関連 PR / コミット履歴

| コミット | 内容 |
|---------|------|
| `14561d2` | feat: タイムラインに盛り上がり区間を表示 (ハイライト可視化) |
| `d06c23c` | feat: エディタに分析パネル UI を追加 |
| `4a7a515` | refactor: waitForCodegenResult を削除し SSE 経路に統一 (T-03) |
| `75f5178` | feat: streamChatMessage (SSE クライアント) を新設 |
| `c002fbd` | feat: chat_reply / needs_clarification の LLM 返答本文を SSE done で UI に表示 |
| `ea66ad8` | refactor: polling fallback / feature flag を削除し SSE 必須化 |
| `aaa55c4` | feat: patchClipPropsBlock を新設しクリップ props のみ差し替え可能に |
| `0e83042` | feat: ヘッダー保存ボタンを廃止し自動保存に一本化 |
| `0777173` | feat: 自動保存スケジューラと React フックを新設 |
| `dbdca0f` | refactor: useDragDrop / useFileInput を共通フックに集約 |
| `15ca83e` | refactor: workspace→timeline 逆同期を明示的トリガーに変更 |
| `29d11e5` | docs: M2 設計書群を策定 (Phase 9 / 観測性 / セキュリティ 等) |
| PR #80 | refactor: dispatcher runner / inflight tracker 抽出, main.go 100 行に縮退 |

---

## 9. 注意点 / 既知の制約

1. **`TimelineClip.offset` は秒単位**、Remotion の `startFrom` はフレーム単位 (`offset * fps`)。コード生成時に変換ミスが起きやすい箇所。
2. **`Track.type` は廃止済み**。クリップ種別は `MediaItem.type` + `clip.textOverlay` で判定。
3. **`types.ts` の型変更は全ドメインに波及**する。新機能追加で型を変更する場合は影響範囲を事前確認。
4. **`use-timeline-state.ts` への handler 追加**は `timeline-history.ts` の Undo/Redo 対応も必要。
5. **`workspace-store.ts` の state 変更**は `saveWorkspaceToServer` / `workspace-api.ts` との整合性確認が必要。
6. **Remotion Player の inputProps 駆動**: `project_preview-rendering-redesign.md` でリアーキテクチャ済み。workspace の非同期化と逆同期は明示的トリガー方式。
7. **StoryboardPanel は未接続**: `_initialStoryboard // FIXME: unused` として use-timeline-state.ts に放置。ストーリーボード機能は実質未実装。

---

## 補足

- `frontend/src/features/editor/domains/panels/components/panel-audio.tsx` に `audioItems` の `useMemo` メモ化が最近追加された。音声パネルは実装済みだが詳細機能 (BGM フェード、音量エンベロープ等) は不明 (推測: 基本的なリスト表示と D&D のみ)。
- `inspector-panel.tsx` の `CANVAS_W = 1920` / `CANVAS_H = 1080` はハードコード。解像度変更機能はない (実装を見た限り)。
- Google Fonts 連携はパネル UI 側でフォント名を選択する形式。フォント参照カウント管理は `75776ff` で撤去済み。
- M2 設計書 (commit `29d11e5`) が最近策定されており、観測性 / セキュリティ / Phase 9 の詳細設計が追加されている。提案書作成前に `docs/design/` 配下の M2 設計書も参照推奨。
