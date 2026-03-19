# Editor 保存・読み込みアーキテクチャ

> このドキュメントは、VODAI エディタにおけるワークスペースの保存・読み込み処理の全体像をまとめたものです。

---

## 目次

1. [全体概要](#1-全体概要)
2. [3層永続化モデル](#2-3層永続化モデル)
3. [データフロー全体図](#3-データフロー全体図)
4. [初回ロード（ハイドレーション）](#4-初回ロードハイドレーション)
5. [オートセーブ（IndexedDB）](#5-オートセーブindexeddb)
6. [リモート保存（Ctrl+S）](#6-リモート保存ctrls)
7. [メディアアップロードとストレージ参照](#7-メディアアップロードとストレージ参照)
8. [Remotion 同期とコード生成](#8-remotion-同期とコード生成)
9. [状態遷移図](#9-状態遷移図)
10. [マルチタブ競合制御](#10-マルチタブ競合制御)
11. [ファイル一覧と責務](#11-ファイル一覧と責務)
12. [データ型・スキーマ](#12-データ型スキーマ)
13. [エラーハンドリングとフォールバック](#13-エラーハンドリングとフォールバック)
14. [パフォーマンス最適化](#14-パフォーマンス最適化)

---

## 1. 全体概要

VODAI エディタの保存・読み込みは **3層の永続化** で構成されています。

```mermaid
graph TB
    subgraph ブラウザ
        ZS[Zustand Store<br/>ワークスペース状態]
        IDB[(IndexedDB<br/>ローカルオートセーブ)]
    end

    subgraph サーバー
        API[Next.js API Routes<br/>/api/v1/projects/.../workspace]
        DB[(Supabase Postgres<br/>artifact メタデータ)]
        MINIO[(MinIO<br/>ファイル実体 + manifest)]
    end

    ZS -->|1000ms debounce| IDB
    ZS -->|Ctrl+S 手動保存| API
    API --> DB
    API --> MINIO
    API -->|ハイドレーション| ZS
    IDB -->|フォールバック| ZS
```

| 層 | 保存先 | トリガー | 用途 |
|---|---|---|---|
| **L1: メモリ** | Zustand Store | リアルタイム | UI 描画・編集操作 |
| **L2: ローカル** | IndexedDB | 自動（1秒 debounce） | オフライン保護・高速復元 |
| **L3: リモート** | MinIO + Postgres | 手動（Ctrl+S） | 永続保存・デバイス間共有 |

---

## 2. 3層永続化モデル

```mermaid
graph LR
    subgraph L1 メモリ
        Store[Zustand Store]
    end

    subgraph L2 ローカル
        IDB[(IndexedDB)]
    end

    subgraph L3 リモート
        Manifest[manifest.json<br/>MinIO]
        Files[ファイル実体<br/>MinIO]
        Meta[artifact レコード<br/>Postgres]
    end

    Store -- "auto-save<br/>1000ms debounce" --> IDB
    Store -- "Ctrl+S<br/>手動" --> Manifest
    Store -- "Ctrl+S<br/>手動" --> Files
    Manifest --> Meta

    IDB -- "hydration<br/>フォールバック" --> Store
    Manifest -- "hydration<br/>優先" --> Store
    Files -- "signed URL" --> Store
```

### 各層の役割

**L1: Zustand Store（メモリ）**
- `workspace-store.ts` が管理
- ファイルツリー、アクティブファイル、ハイドレーション状態を保持
- 全ての編集操作がここを経由する

**L2: IndexedDB（ローカル）**
- `workspace-persistence.ts` が管理
- `idb-keyval` ライブラリ使用
- スキーマバージョン管理あり（マイグレーション対応）
- ブラウザを閉じても残る

**L3: MinIO + Postgres（リモート）**
- `workspace-api.ts`（クライアント）→ `workspace/save|load/route.ts`（API）
- MinIO: ファイル実体 + `manifest.json`
- Postgres: `code_artifacts` テーブルにメタデータ

---

## 3. データフロー全体図

```mermaid
sequenceDiagram
    actor User as ユーザー
    participant UI as Editor UI
    participant Store as Zustand Store
    participant AS as Auto-Save
    participant IDB as IndexedDB
    participant API as Next.js API
    participant DB as Postgres
    participant S3 as MinIO

    Note over UI, S3: ── 初回ロード（ハイドレーション） ──

    UI->>Store: hydrateWorkspace(projectId)
    Store->>API: GET /workspace/load
    API->>DB: artifact レコード取得
    API->>S3: manifest.json 取得
    API->>S3: 各ファイル並列取得
    API-->>Store: files[] + savedAt
    Store->>Store: public media の metadata を再取得
    Store->>Store: setCleanSnapshot()
    Store->>IDB: IndexedDB にも保存
    Store-->>UI: hydrationState = "ready"

    Note over UI, S3: ── 編集操作 ──

    User->>UI: ファイル編集
    UI->>Store: updateFile(path, content)
    Store->>AS: subscribe 通知
    AS->>AS: debounce 1000ms
    AS->>IDB: saveWorkspace()

    Note over UI, S3: ── 手動保存（Ctrl+S） ──

    User->>UI: Ctrl+S
    UI->>Store: saveWorkspaceToServer()
    Store->>API: POST /workspace/save
    API->>S3: ファイル並列アップロード
    API->>S3: manifest.json 保存
    API->>DB: bytes 更新
    API-->>Store: { savedAt }
    Store->>Store: setCleanSnapshot()
    Store-->>UI: remoteSaveState = "success"
```

---

## 4. 初回ロード（ハイドレーション）

### フロー詳細

```mermaid
flowchart TD
    Start([editor.tsx マウント]) --> Lock{マルチタブ<br/>ロック取得}
    Lock -->|成功| IsScratch{スクラッチ<br/>プロジェクト?}
    Lock -->|失敗| Conflict[hasMultiTabConflict = true<br/>保存は無効化]
    Conflict --> IsScratch

    IsScratch -->|No| RemoteLoad[API からロード<br/>GET /workspace/load]
    IsScratch -->|Yes| IDBLoad

    RemoteLoad -->|成功| SetClean[クリーンスナップショット設定]
    RemoteLoad -->|失敗/404| IDBLoad[IndexedDB からロード]

    SetClean --> SaveIDB[IndexedDB にも保存<br/>オフライン対応]
    SaveIDB --> Ready([hydrationState = ready])

    IDBLoad -->|データあり| Ready
    IDBLoad -->|データなし| Template[テンプレートから初期化<br/>DEFAULT_TEMPLATE_FILES]
    Template --> Ready
```

### API レスポンス構造（GET /workspace/load）

```
サーバー側処理:
  1. 認証確認（Bearer / Cookie）
  2. プロジェクト所有確認
  3. artifact レコード取得 → 404 なら `Workspace not found` を返す
  4. manifest.json を MinIO から取得
  5. 各ファイルを並列取得:
     - is_storage_ref → 署名付き URL 生成
     - is_raw_binary → 署名付き URL を返す（生成失敗時はエラー）
     - テキスト → content として返す
  6. { artifact_id, saved_at, files[] } を返す
```

### クリーンスナップショット

`clean-snapshot.ts` は、リモートからロードした時点のファイル状態を保持します。

```mermaid
graph LR
    Remote[リモートからロード] --> Clean[クリーンスナップショット]
    Save[保存成功] --> Clean
    Clean --> Gutter[ガター diff 表示]
    Clean --> SCM[ソース管理パネル]
```

- **ガター diff**: Monaco エディタの行番号横に変更マーカーを表示
- **ソース管理パネル**: クリーン状態との差分を自動計算
- Zustand 外で管理（レンダリングに影響しない imperative アクセス）

---

## 5. オートセーブ（IndexedDB）

```mermaid
sequenceDiagram
    participant Store as Zustand Store
    participant Sub as Subscribe Listener
    participant Timer as Debounce Timer
    participant IDB as IndexedDB

    Store->>Sub: files/directories 変化通知
    Sub->>Timer: clearTimeout(前のタイマー)
    Sub->>Sub: pendingSaveSnapshot に記録
    Sub->>Timer: setTimeout(1000ms)

    Note over Timer: 1000ms 経過...

    Timer->>IDB: saveWorkspace(projectId, files, dirs, activePath)

    Note over Sub, IDB: ── ブラウザ終了時 ──

    Sub->>Sub: beforeunload / visibilitychange イベント
    Sub->>IDB: flushPendingSave() 即座に保存
```

### IndexedDB スキーマ

```typescript
type PersistedWorkspace = {
  schemaVersion: 1
  files: Array<{
    path: string
    content: string
    language: string
    readOnly?: boolean
    dataUrl?: string           // バイナリの場合
    mimeType?: string          // バイナリの場合
    storageObjectKey?: string  // MinIO 参照キー
  }>
  directories: string[]
  activeFilePath: string | null
  savedAt: number  // Unix timestamp
}
```

- キー: `workspace:{projectId}`
- マイグレーション対応: `MIGRATIONS` マップで将来のスキーマ変更に対応

---

## 6. リモート保存（Ctrl+S）

### 保存フロー

```mermaid
flowchart TD
    Start([Ctrl+S / 保存ボタン]) --> Check1{スクラッチ<br/>プロジェクト?}
    Check1 -->|Yes| Skip([保存スキップ])
    Check1 -->|No| Check2{マルチタブ<br/>競合?}
    Check2 -->|Yes| Skip
    Check2 -->|No| Saving[remoteSaveState = saving]

    Saving --> Serialize[ファイルシリアライズ<br/>serializeWorkspaceFiles]

    Serialize --> Filter{public/ ファイル?}
    Filter -->|storageObjectKey あり| RefOnly[参照のみ送信<br/>バイナリ再送信なし]
    Filter -->|storageObjectKey なし| Exclude[保存対象外]
    Filter -->|public/ 以外| SendAll[content/dataUrl 送信]

    RefOnly --> POST[POST /workspace/save]
    SendAll --> POST

    POST --> ServerProcess[サーバー処理]
    ServerProcess --> Success{成功?}
    Success -->|Yes| UpdateClean[クリーンスナップショット更新]
    UpdateClean --> Done([remoteSaveState = success<br/>lastRemoteSavedAt 更新])
    Success -->|No| Error([remoteSaveState = error<br/>remoteSaveError 設定])
```

### サーバー側処理（POST /workspace/save）

```mermaid
flowchart TD
    Req([POST リクエスト受信]) --> Auth[認証確認]
    Auth --> Validate[リクエストボディ検証<br/>SaveWorkspaceRequestSchema]
    Validate --> PathCheck[ファイルパス安全確認<br/>isSafeFilePath]
    PathCheck --> SizeCheck[合計サイズチェック<br/>上限 10MB]
    SizeCheck --> Artifact[artifact レコード<br/>upsert]

    Artifact --> Upload[ファイル並列アップロード]

    Upload --> TypeCheck{ファイル種別}
    TypeCheck -->|storage_object_key| RefSkip[スキップ<br/>参照のみ manifest に記録]
    TypeCheck -->|data_url| Binary[base64 デコード<br/>→ 生バイナリで MinIO 保存]
    TypeCheck -->|テキスト| Text[JSON.stringify<br/>→ MinIO 保存]

    RefSkip --> Manifest
    Binary --> Manifest
    Text --> Manifest

    Manifest[manifest.json 生成・保存] --> UpdateDB[DB bytes 更新]
    UpdateDB --> Resp([レスポンス:<br/>artifact_id, file_count, bytes, saved_at])
```

### manifest.json 構造

```json
{
  "version": 1,
  "artifact_id": "uuid",
  "saved_at": "2026-03-18T00:00:00.000Z",
  "files": [
    {
      "path": "src/Composition.tsx",
      "object_key": "artifacts/{userId}/{projectId}/{artifactId}/files/src/Composition.tsx",
      "language": "typescript",
      "bytes": 1234
    },
    {
      "path": "public/media/video.mp4",
      "object_key": "artifacts/.../files/public/media/abc-video.mp4",
      "language": "binary",
      "bytes": 5242880,
      "mime_type": "video/mp4",
      "is_raw_binary": true,
      "is_storage_ref": true
    }
  ]
}
```

---

## 7. メディアアップロードとストレージ参照

### メディア追加の完全フロー

```mermaid
sequenceDiagram
    actor User as ユーザー
    participant Panel as panel-media.tsx
    participant Sync as useMediaWorkspaceSync
    participant WS as Workspace Store
    participant Upload as artifact-storage.ts
    participant API as /api/v1/storage/upload
    participant S3 as MinIO

    User->>Panel: ファイル D&D / インポート
    Panel->>Sync: onImport(file)
    Sync->>Sync: blobUrl = URL.createObjectURL(file)
    Sync->>WS: createBinaryFile(public/media/file, blobUrl, mimeType)
    Note over Sync: 即座にプレビュー可能（blob URL）

    Panel->>Upload: uploadAndReplaceUrl(file, blobUrl, "media")
    Upload->>API: POST /storage/upload
    API->>S3: 署名付き PUT URL 生成
    API->>S3: manifest.json に storage ref を追記
    API-->>Upload: { objectKey, put_url, get_url: null }
    Upload->>S3: PUT put_url にファイル直接アップロード
    Upload->>Upload: URL.revokeObjectURL(blobUrl)
    Upload->>WS: createBinaryFile(path, signedUrl, mimeType)
    Upload->>WS: storageObjectKey 設定

    Note over WS: 以降の保存では objectKey 参照のみ送信
```

### storageObjectKey の最適化

```mermaid
graph TB
    subgraph 初回アップロード
        File[メディアファイル] -->|PUT| S3[MinIO]
        S3 --> Key[objectKey 取得]
        Key --> Store[Workspace Store に保存]
    end

    subgraph 保存時
        Store --> Check{objectKey<br/>あり?}
        Check -->|Yes| RefOnly[参照のみ送信<br/>バイナリ再送信なし ✓]
        Check -->|No| SendBinary[data_url 送信<br/>サーバーで MinIO 保存]
    end

    subgraph ロード時
        Manifest[manifest.json] --> IsRef{is_storage_ref?}
        IsRef -->|Yes| SignedURL[署名付き URL 生成<br/>24h 有効]
        IsRef -->|No| ReadFile[MinIO からファイル読み込み]
    end
```

### 署名 URL の有効期限

| 種別 | 有効期限 | 用途 |
|---|---|---|
| PUT URL（アップロード） | 15分 | クライアント→MinIO 直接アップロード |
| GET URL（読み取り） | load 時に再発行 | メディアプレビュー・Remotion 再生 |

---

## 8. Remotion 同期とコード生成

### 双方向同期の全体像

```mermaid
graph LR
    subgraph タイムライン操作
        TL[Timeline State<br/>clips/tracks/media]
    end

    subgraph コード生成
        CodeSync[use-timeline-to-code-sync]
        TDFile[src/timeline-data.ts]
        CompFile[src/Composition.tsx]
    end

    subgraph ワークスペース
        WS[Workspace Store<br/>files]
    end

    subgraph Remotion 復元
        RSSync[use-workspace-remotion-sync]
    end

    TL -->|変化検知| CodeSync
    CodeSync -->|生成| TDFile
    CodeSync -->|生成| CompFile
    TDFile --> WS
    CompFile --> WS

    WS -->|変化検知| RSSync
    RSSync -->|パース| TL

    style CodeSync fill:#4a9,color:#fff
    style RSSync fill:#49a,color:#fff
```

### 無限ループ防止メカニズム

```mermaid
sequenceDiagram
    participant TL as Timeline State
    participant CSync as Code Sync
    participant WS as Workspace Store
    participant RSync as Remotion Sync

    TL->>CSync: clips 変化
    CSync->>CSync: signature = computeDataSignature()
    CSync->>CSync: signature === prevSignature?

    alt 同一シグネチャ
        CSync-->>CSync: スキップ（ループ防止）
    else 新しいシグネチャ
        CSync->>WS: writeFileOrCreate(timeline-data.ts)
        WS->>RSync: files 変化検知
        RSync->>RSync: signature = computeDataSignature()
        RSync->>RSync: signature === prevSignature?
        RSync-->>RSync: 同一 → スキップ ✓
    end
```

`computeDataSignature()` は `objectKey` または `URL` + クリップ情報から JSON 文字列を生成し、前回と比較することで無限ループを防ぎます。

---

## 9. 状態遷移図

### ハイドレーション状態

```mermaid
stateDiagram-v2
    [*] --> idle : 初期状態

    idle --> loading : hydrateWorkspace() 呼び出し

    loading --> ready : リモートロード成功
    loading --> ready : IndexedDB ロード成功
    loading --> ready : テンプレート初期化
    loading --> error : 全フォールバック失敗

    error --> loading : リトライ
```

### リモート保存状態

```mermaid
stateDiagram-v2
    [*] --> idle : 初期状態

    idle --> saving : saveWorkspaceToServer()

    saving --> success : API 成功
    saving --> error : API 失敗

    success --> saving : 再保存
    error --> saving : リトライ

    note right of success : lastRemoteSavedAt 更新
    note right of error : remoteSaveError 設定
```

### メディアアップロード状態

```mermaid
stateDiagram-v2
    [*] --> pending : ファイル選択

    pending --> uploading : アップロード開始

    uploading --> ready : 成功（署名URL取得）
    uploading --> error : 失敗

    note right of pending : blob URL でプレビュー可能
    note right of ready : storageObjectKey 設定済み
```

---

## 10. マルチタブ競合制御

```mermaid
sequenceDiagram
    participant TabA as Tab A
    participant Lock as workspace-lock<br/>(localStorage + heartbeat)
    participant TabB as Tab B

    TabA->>Lock: switchWorkspaceLock(projectId)
    Lock-->>TabA: lockAcquired = true

    Note over TabA: 通常の編集・保存が可能

    TabB->>Lock: switchWorkspaceLock(projectId)
    Lock-->>TabB: lockAcquired = false

    Note over TabB: hasMultiTabConflict = true<br/>保存は無効化<br/>ダイアログ表示 → 再読み込み促進
```

- ロックは `localStorage` に保存した lock payload を heartbeat 更新して管理
- `storage` イベントで他タブのロック変化を監視し、競合状態を再評価する
- ロックを持たないタブは **保存不可**（IndexedDB オートセーブも API 保存も無効）
- UI にダイアログが表示され、ユーザーに再読み込みを促す

---

## 11. ファイル一覧と責務

### クライアント側

| ファイル | 責務 |
|---|---|
| `workspace/state/workspace-store.ts` | Zustand 中央状態管理。全ミューテーションの窓口 |
| `workspace/state/clean-snapshot.ts` | リモート保存版の状態を保持。ガター diff の基準 |
| `workspace/services/workspace-persistence.ts` | IndexedDB 読み書き。スキーママイグレーション |
| `workspace/services/workspace-api.ts` | サーバー API との通信。ファイルシリアライズ |
| `workspace/state/workspace-autosave.ts` | Zustand subscribe → 1000ms debounce → IndexedDB。beforeunload / visibilitychange で flush |
| `workspace/hooks/use-workspace-remotion-sync.ts` | ワークスペースファイル → タイムライン状態復元 |
| `layout/utils/restored-media.ts` | `public/media` / `public/audio` / `public/fonts` 復元。動画・音声は metadata を再取得して duration / resolution を補完 |
| `preview/utils/timeline-data-codegen.ts` | タイムライン状態 → `src/timeline-data.ts` コード生成 |
| `services/artifact-storage.ts` | メディアファイルの MinIO アップロード |
| `layout/components/editor.tsx` | エディタ全体のオーケストレーション |
| `project/hooks/use-editor-playback.ts` | プレビュー再生状態管理。`requestAnimationFrame` で `currentTime` を更新し、playhead / timecode を同期 |
| `layout/components/header.tsx` | リモート保存状態・保存ボタンの UI 表示 |
| `layout/components/status-bar.tsx` | アップロード中 / 保存中 / ビルド中などの進捗表示 |
| `panels/hooks/use-media-workspace-sync.ts` | メディアインポート → ワークスペース同期 |

### サーバー側（API Routes）

| ファイル | 責務 |
|---|---|
| `api/v1/projects/[projectId]/workspace/save/route.ts` | POST: ファイル保存。MinIO アップロード + manifest 生成 |
| `api/v1/projects/[projectId]/workspace/load/route.ts` | GET: ファイル読み込み。manifest パース + ファイル取得 |
| `api/v1/projects/[projectId]/workspace/schema.ts` | Zod スキーマ。入出力バリデーション |
| `api/v1/storage/upload/route.ts` | POST: メディア用署名付き PUT URL 発行 + manifest に storage ref を追記 |

---

## 12. データ型・スキーマ

### WorkspaceFile（Zustand Store 内）

```typescript
type WorkspaceFile = {
  path: string              // ファイルパス（例: "src/Composition.tsx"）
  content: string           // テキスト内容 or バイナリの場合は空文字
  language: string          // 言語識別子（typescript, css, binary 等）
  readOnly?: boolean        // 読み取り専用フラグ
  dataUrl?: string          // blob URL or 署名付き URL（バイナリ）
  mimeType?: string         // MIME タイプ（バイナリ）
  storageObjectKey?: string // MinIO オブジェクトキー
}
```

### API リクエスト（保存）

```typescript
// SaveWorkspaceRequestSchema
{
  files: Array<{
    path: string                // 最大512文字
    content: string             // テキスト: 最大500KB
    language: string
    data_url?: string           // バイナリ: 最大2MB（base64）
    mime_type?: string
    storage_object_key?: string // 既存ストレージ参照（最大1024文字）
  }>  // 1〜200ファイル、合計10MB上限
}
```

### API レスポンス（読み込み）

```typescript
{
  artifact_id: string
  saved_at: string  // ISO 8601
  files: Array<{
    path: string
    content: string           // テキストファイル
    language: string
    data_url?: string         // バイナリ: 署名付き URL
    mime_type?: string
    storage_object_key?: string
  }>
}
```

### MinIO オブジェクトキー命名規則

```
artifacts/{userId}/{projectId}/{artifactId}/files/{filePath}
artifacts/{userId}/{projectId}/{artifactId}/manifest.json

例:
artifacts/abc123/proj456/art789/files/src/Composition.tsx
artifacts/abc123/proj456/art789/files/public/media/xyz-video.mp4
artifacts/abc123/proj456/art789/manifest.json
```

---

## 13. エラーハンドリングとフォールバック

### ハイドレーション時のフォールバック

```mermaid
flowchart TD
    Start([ハイドレーション開始]) --> Remote[リモート API からロード]
    Remote -->|成功| Done([ready])
    Remote -->|失敗| IDB[IndexedDB からロード]
    IDB -->|データあり| Done
    IDB -->|データなし| Template[テンプレートから初期化]
    Template --> Done

    style Done fill:#4a9,color:#fff
```

### 保存失敗時

| 失敗箇所 | 挙動 |
|---|---|
| API 保存失敗 | `remoteSaveState = "error"`, UI に赤表示。IndexedDB には保存済み |
| IndexedDB 保存失敗 | console.warn のみ。メモリ上の状態は維持 |
| 署名 URL 期限切れ | 次回ロード時にサーバーが新しい署名 URL を発行 |
| マルチタブ競合 | 保存無効化。UI にダイアログ表示 |

---

## 14. パフォーマンス最適化

### storageObjectKey による転送量削減

```mermaid
graph TB
    subgraph 最適化なし
        A1[5MB 動画] -->|毎回 base64 送信| A2[POST /workspace/save<br/>6.7MB]
    end

    subgraph storageObjectKey あり
        B1[5MB 動画] -->|初回のみ PUT| B2[MinIO]
        B3[objectKey 参照] -->|毎回の保存| B4[POST /workspace/save<br/>数 KB]
    end
```

### その他の最適化

| 手法 | 詳細 |
|---|---|
| **Debounce** | IndexedDB オートセーブは 1000ms debounce |
| **並列アップロード** | サーバー側でファイル保存を `Promise.all` で並列実行 |
| **シグネチャ比較** | Remotion 同期で `computeDataSignature()` による無限ループ防止 |
| **署名 URL 再利用** | `storageObjectKey` をクライアントに保持し、保存時のバイナリ再アップロードを回避 |
| **beforeunload フラッシュ** | ブラウザ終了時に pending な保存を即座に実行 |
| **public/ フィルタリング** | `storageObjectKey` がない public/ ファイルは保存対象外（不完全なアップロードを除外） |
