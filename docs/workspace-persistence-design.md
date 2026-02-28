# Workspace 永続化設計書

## 概要

VODAI エディタのワークスペース（コード・設定・メディア）を永続化する設計。
**IndexedDB (ローカル一時キャッシュ) + MinIO (メディア永続化) + DB (メタデータ・コードバンドル永続化)** のハイブリッド方式を採用する。

---

## 1. 設計方針

### 1.1 基本原則

| 保存先 | 用途 | 特性 | 正本性 |
|--------|------|------|--------|
| **IndexedDB** | 編集中の一時キャッシュ | ローカル・高速・オフライン対応 | ❌ 一時的 |
| **MinIO** | メディアファイル (動画/画像/音声) | 大容量・S3互換・署名URL | ✅ 永続 |
| **Postgres (DB)** | メタデータ + コードバンドル | トランザクション・検索・共有 | ✅ 永続 |

### 1.2 データフロー

```
[編集中]
  ユーザー操作 → Zustand State → (1秒 debounce) → IndexedDB (auto-save)

[保存時]
  「保存」ボタン →
    - コードバンドル → DB (code_artifacts.workspace_bundle)
    - メディアファイル → MinIO (projects/{projectId}/media/{mediaId})
    - メディアメタ → DB (assets)

[読み込み時]
  プロジェクト開く →
    - DB から workspace_bundle + assets メタデータ取得
    - MinIO から署名URL 取得
    - IndexedDB に復元 (次回高速化)

[リロード時]
  IndexedDB に cache あり → 即座に復元
  IndexedDB に cache なし → DB から取得
```

---

## 2. アーキテクチャ詳細

### 2.1 IndexedDB (ローカルキャッシュ)

#### 目的
- **編集中の高速 auto-save** (1秒 debounce)
- **オフライン編集対応**
- **リロード時の高速復元**

#### 実装
- **ライブラリ**: `idb-keyval`
- **Key**: `workspace:{projectId}`
- **Value**: `PersistedWorkspace`
  ```typescript
  type PersistedWorkspace = {
    schemaVersion: number  // マイグレーション用
    files: Array<{
      path: string
      content: string
      language: string
      readOnly?: boolean
    }>
    directories: string[]
    activeFilePath: string | null
    savedAt: number        // Date.now()
  }
  ```

#### ライフサイクル
1. **hydration**: `editor.tsx` マウント時に `hydrateWorkspace(projectId)` 呼び出し
2. **auto-save**: Zustand subscribe → 1000ms debounce → `saveWorkspace()`
3. **cleanup**: プロジェクト削除時 or `resetWorkspace()` で `clearWorkspace()`

#### 制約
- **一時的**: ブラウザがストレージ不足時に削除する可能性あり
- **非共有**: 他デバイス・他ブラウザと同期しない
- **正本ではない**: DB が正、IndexedDB はキャッシュ

---

### 2.2 MinIO (メディア永久保存)

#### 目的
- **大容量ファイルの永続化** (動画・画像・音声)
- **ブラウザストレージ制限の回避**
- **署名URL による直接アクセス**

#### 構成
- **バケット**: `vodai-assets`
- **Key パターン**: `projects/{projectId}/media/{mediaId}.{ext}`
- **アクセス**: 署名URL (有効期限: 1時間)

#### フロー

**アップロード**
```typescript
// 1. クライアント側で署名URL 取得
const { uploadUrl, mediaId } = await fetch('/api/v1/projects/{projectId}/media/upload', {
  method: 'POST',
  body: JSON.stringify({ fileName: 'video.mp4', contentType: 'video/mp4' })
}).then(r => r.json());

// 2. 署名URL に直接 PUT
await fetch(uploadUrl, {
  method: 'PUT',
  body: file,
  headers: { 'Content-Type': 'video/mp4' }
});

// 3. DB にメタデータ保存
await fetch('/api/v1/projects/{projectId}/assets', {
  method: 'POST',
  body: JSON.stringify({ mediaId, fileName: 'video.mp4', ... })
});
```

**ダウンロード**
```typescript
// 1. DB から asset 取得
const asset = await fetch('/api/v1/projects/{projectId}/assets/{assetId}').then(r => r.json());

// 2. 署名URL 取得
const { downloadUrl } = await fetch(`/api/v1/projects/{projectId}/media/${asset.mediaId}/download`).then(r => r.json());

// 3. <video src={downloadUrl} /> で直接再生
```

#### クリーンアップ
- **プロジェクト削除時**: DB の `assets` 削除 → バックグラウンドジョブで MinIO オブジェクト削除
- **未使用メディア GC**: 定期スキャンで `assets` に参照されていないオブジェクトを削除

---

### 2.3 Postgres (メタデータ・コードバンドル)

#### 目的
- **プロジェクトメタデータ**: タイトル、作成日、更新日
- **コードバンドル**: `workspace.json` の永続化
- **メディアメタデータ**: ファイル名、duration、解像度、MinIO key
- **複数デバイス対応**: DB が正本 → どこからでも同じ状態を取得

#### スキーマ拡張

**`code_artifacts` テーブル**
```sql
ALTER TABLE code_artifacts
ADD COLUMN workspace_bundle JSONB;

-- workspace_bundle の構造
-- {
--   "files": [{ "path": "src/Composition.tsx", "content": "...", "language": "typescript" }],
--   "directories": ["src", "src/styles"],
--   "activeFilePath": "src/Composition.tsx"
-- }
```

**`assets` テーブル** (既存)
```sql
CREATE TABLE assets (
  id UUID PRIMARY KEY,
  project_id UUID REFERENCES projects(id) ON DELETE CASCADE,
  media_id TEXT NOT NULL,  -- MinIO key の一部
  file_name TEXT NOT NULL,
  content_type TEXT NOT NULL,
  file_size BIGINT,
  duration NUMERIC,        -- 動画・音声の長さ (秒)
  resolution JSONB,        -- { "width": 1920, "height": 1080 }
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);
```

#### API エンドポイント

**コードバンドル保存**
```
POST /api/v1/projects/{projectId}/workspace
Request:
{
  "files": [...],
  "directories": [...],
  "activeFilePath": "..."
}

Response:
{ "success": true, "updatedAt": "2026-02-28T12:00:00Z" }
```

**コードバンドル取得**
```
GET /api/v1/projects/{projectId}/workspace

Response:
{
  "files": [...],
  "directories": [...],
  "activeFilePath": "...",
  "updatedAt": "2026-02-28T12:00:00Z"
}
```

**メディア署名URL 取得**
```
POST /api/v1/projects/{projectId}/media/upload
Request:
{ "fileName": "video.mp4", "contentType": "video/mp4" }

Response:
{
  "uploadUrl": "https://minio.example.com/...",
  "mediaId": "550e8400-e29b-41d4-a716-446655440000",
  "expiresAt": "2026-02-28T13:00:00Z"
}
```

```
GET /api/v1/projects/{projectId}/media/{mediaId}/download

Response:
{
  "downloadUrl": "https://minio.example.com/...",
  "expiresAt": "2026-02-28T13:00:00Z"
}
```

---

## 3. 実装フェーズ

### Phase 1: IndexedDB ローカル永続化 (✅ 完了)

**実装内容**
- `workspace-persistence.ts` — `loadWorkspace` / `saveWorkspace` / `clearWorkspace`
- `workspace-store.ts` — `hydrateWorkspace` / `resetWorkspace` + auto-save subscription
- `editor.tsx` — マウント時 hydration トリガー
- `panel-explorer.tsx` — hydration 状態スピナー

**動作**
- ファイル編集 → 1秒後に IndexedDB 保存
- リロード → IndexedDB から復元
- オフライン編集可能

**制約**
- 他デバイス非対応
- ブラウザが削除する可能性あり

---

### Phase 2: DB 永続化 + 「保存」ボタン (🔜 次)

**実装内容**
1. **DB マイグレーション**
   ```sql
   ALTER TABLE code_artifacts ADD COLUMN workspace_bundle JSONB;
   ```

2. **API エンドポイント**
   - `POST /api/v1/projects/{projectId}/workspace` — 保存
   - `GET /api/v1/projects/{projectId}/workspace` — 取得

3. **UI 追加**
   ```tsx
   // components/header.tsx
   <Button onClick={handleSave} disabled={isSaving}>
     {isSaving ? <Loader2 className="animate-spin" /> : <Save />}
     保存
   </Button>
   ```

4. **保存ロジック**
   ```typescript
   const handleSave = async () => {
     const { files, directories, activeFilePath } = useWorkspaceStore.getState();
     setIsSaving(true);
     try {
       await fetch(`/api/v1/projects/${projectId}/workspace`, {
         method: 'POST',
         body: JSON.stringify({ files: Array.from(files.values()), directories: Array.from(directories), activeFilePath })
       });
       toast.success("保存しました");
     } catch (err) {
       toast.error("保存に失敗しました");
     } finally {
       setIsSaving(false);
     }
   };
   ```

5. **読み込みロジック**
   ```typescript
   // hydrateWorkspace を拡張
   const persisted = await loadWorkspace(projectId);  // IndexedDB
   if (!persisted) {
     // IndexedDB になければ DB から取得
     const res = await fetch(`/api/v1/projects/${projectId}/workspace`);
     const data = await res.json();
     // IndexedDB にキャッシュ
     await saveWorkspace(projectId, new Map(data.files.map(f => [f.path, f])), new Set(data.directories), data.activeFilePath);
   }
   ```

**動作**
- IndexedDB (auto-save) + DB (手動保存) の二段構え
- 他デバイスで開く → DB から取得
- オフライン編集 → 保存ボタンでエラー (ネットワーク必要)

---

### Phase 3: MinIO メディア永続化 (🔜 Phase 2 と並行可)

**実装内容**
1. **署名URL API**
   - `POST /api/v1/projects/{projectId}/media/upload` — アップロード署名URL 発行
   - `GET /api/v1/projects/{projectId}/media/{mediaId}/download` — ダウンロード署名URL 発行

2. **アップロードフロー**
   ```typescript
   // panel-media.tsx の handleImport を拡張
   const handleImport = async (file: File) => {
     // 1. 署名URL 取得
     const { uploadUrl, mediaId } = await fetch(`/api/v1/projects/${projectId}/media/upload`, {
       method: 'POST',
       body: JSON.stringify({ fileName: file.name, contentType: file.type })
     }).then(r => r.json());

     // 2. MinIO に直接アップロード
     await fetch(uploadUrl, { method: 'PUT', body: file, headers: { 'Content-Type': file.type } });

     // 3. DB にメタデータ保存
     await fetch(`/api/v1/projects/${projectId}/assets`, {
       method: 'POST',
       body: JSON.stringify({ mediaId, fileName: file.name, contentType: file.type, fileSize: file.size })
     });

     // 4. タイムラインに追加
     const downloadUrl = await getDownloadUrl(mediaId);
     setMedia(prev => [...prev, { id: mediaId, url: downloadUrl, ... }]);
   };
   ```

3. **ダウンロードフロー**
   ```typescript
   // プロジェクト開く時に署名URL 取得
   const assets = await fetch(`/api/v1/projects/${projectId}/assets`).then(r => r.json());
   const mediaWithUrls = await Promise.all(
     assets.map(async asset => {
       const { downloadUrl } = await fetch(`/api/v1/projects/${projectId}/media/${asset.mediaId}/download`).then(r => r.json());
       return { ...asset, url: downloadUrl };
     })
   );
   setMedia(mediaWithUrls);
   ```

**動作**
- メディアアップロード → MinIO + DB に保存
- タイムラインで再生 → 署名URL で直接アクセス
- 署名URL は 1時間有効 → 期限切れ時に再取得

---

### Phase 4: 競合検知 + マージ UI (🔜 将来)

**実装内容**
1. **楽観的ロック**
   ```sql
   ALTER TABLE code_artifacts ADD COLUMN version INT DEFAULT 1;
   ```

2. **保存時にバージョンチェック**
   ```typescript
   // API 側
   const current = await prisma.codeArtifact.findUnique({ where: { projectId } });
   if (current.version !== requestVersion) {
     return { error: "CONFLICT", serverVersion: current.version };
   }
   await prisma.codeArtifact.update({
     where: { projectId, version: requestVersion },
     data: { workspaceBundle, version: { increment: 1 } }
   });
   ```

3. **競合 UI**
   ```tsx
   if (error?.code === "CONFLICT") {
     return (
       <Dialog>
         <DialogTitle>編集競合が発生しました</DialogTitle>
         <DialogContent>
           <div>あなたの変更</div>
           <div>サーバーの変更</div>
           <Button onClick={handleMerge}>マージ</Button>
           <Button onClick={handleOverwrite}>上書き</Button>
         </DialogContent>
       </Dialog>
     );
   }
   ```

**動作**
- 複数ユーザーが同時編集 → 後勝ちで競合検知
- マージ or 上書き選択

---

## 4. データ整合性の保証

### 4.1 IndexedDB と DB の整合性

| ケース | 挙動 |
|--------|------|
| IndexedDB あり、DB なし | IndexedDB を使用 (新規プロジェクト or オフライン編集) |
| IndexedDB なし、DB あり | DB から取得 → IndexedDB にキャッシュ |
| IndexedDB あり、DB あり | **DB を正とする** → IndexedDB は破棄 |
| IndexedDB と DB が不一致 | `updatedAt` を比較 → 新しい方を採用 |

### 4.2 MinIO と DB の整合性

| ケース | 対処 |
|--------|------|
| MinIO にあり、DB になし | 孤立オブジェクト → GC で削除 |
| MinIO になし、DB にあり | 参照エラー → UI でエラー表示 + 再アップロード促す |
| プロジェクト削除 | DB 削除 (CASCADE) → バックグラウンドジョブで MinIO 削除 |

### 4.3 クリーンアップ戦略

**即座に削除**
- プロジェクト削除 → `assets` テーブルの `ON DELETE CASCADE` で関連レコード削除

**遅延削除 (バックグラウンドジョブ)**
```typescript
// worker/src/jobs/cleanup-minio.ts
async function cleanupOrphanedMedia() {
  const orphans = await prisma.asset.findMany({
    where: { projectId: null }  // CASCADE で NULL になる
  });
  for (const asset of orphans) {
    await minioClient.removeObject('vodai-assets', `projects/${asset.projectId}/media/${asset.mediaId}`);
    await prisma.asset.delete({ where: { id: asset.id } });
  }
}
```

**未使用メディア GC** (月次実行)
```sql
-- DB に参照されていない MinIO オブジェクトを特定
SELECT minio_key FROM minio_objects
WHERE minio_key NOT IN (
  SELECT CONCAT('projects/', project_id, '/media/', media_id) FROM assets
);
```

---

## 5. パフォーマンス最適化

### 5.1 IndexedDB

- **圧縮**: 大きな workspace は gzip 圧縮して保存
  ```typescript
  import pako from 'pako';
  const compressed = pako.gzip(JSON.stringify(data));
  await set(key, compressed);
  ```

- **部分更新**: ファイル単位で差分保存（将来的に）

### 5.2 MinIO

- **CDN 配信**: CloudFront / Cloudflare R2 を MinIO の前段に配置
- **並列アップロード**: 複数ファイルを `Promise.all()` で並列処理
- **マルチパートアップロード**: 大容量動画は 5MB ずつ分割

### 5.3 DB

- **JSONB インデックス**: `workspace_bundle` の検索用
  ```sql
  CREATE INDEX idx_workspace_bundle_files ON code_artifacts USING GIN (workspace_bundle);
  ```

- **接続プール**: Prisma の接続数を調整

---

## 6. セキュリティ

### 6.1 署名URL

- **有効期限**: 1時間 (デフォルト)
- **権限チェック**: API で `projectId` の所有権を検証してから署名URL 発行
- **ワンタイム URL**: アップロード署名URL は 1回のみ有効

### 6.2 IndexedDB

- **XSS 対策**: ユーザーコードを eval しない（既に対処済み: sucrase でトランスパイル）
- **ブラウザ隔離**: 同一オリジンのみアクセス可能

### 6.3 DB

- **RLS (Row Level Security)**: Supabase の RLS で `user_id` による行フィルタ
- **SQL インジェクション**: Prisma の型安全クエリで防止

---

## 7. 監視・ログ

### 7.1 メトリクス

- `vodai_workspace_save_total{status="success|error"}` — 保存成功/失敗
- `vodai_workspace_load_total{source="indexeddb|db"}` — 読み込み元
- `vodai_minio_upload_duration_seconds` — アップロード時間
- `vodai_minio_orphan_objects_total` — 孤立オブジェクト数

### 7.2 ログ

```json
{
  "event": "workspace.save",
  "project_id": "uuid",
  "user_id": "uuid",
  "file_count": 5,
  "size_bytes": 12345,
  "duration_ms": 123,
  "status": "success"
}
```

---

## 8. マイグレーション戦略

### 既存ユーザー対応

**Phase 1 → Phase 2 移行**
```typescript
// 初回ログイン時に IndexedDB → DB 同期
const migrateToDb = async (projectId: string) => {
  const cached = await loadWorkspace(projectId);
  if (cached) {
    await fetch(`/api/v1/projects/${projectId}/workspace`, {
      method: 'POST',
      body: JSON.stringify(cached)
    });
    // IndexedDB は残す (キャッシュとして)
  }
};
```

### スキーマバージョン管理

```typescript
// workspace-persistence.ts
const SCHEMA_VERSION = 2;  // 変更時にインクリメント

export async function loadWorkspace(projectId: string) {
  const data = await get(storageKey(projectId));
  if (data.schemaVersion !== SCHEMA_VERSION) {
    // マイグレーション
    const migrated = migrateSchema(data);
    await saveWorkspace(projectId, migrated);
    return migrated;
  }
  return data;
}
```

---

## 9. 今後の拡張

### リアルタイム共同編集 (将来)

- **WebSocket**: 編集イベントをブロードキャスト
- **CRDT**: Yjs / Automerge で競合解決
- **Cursor 共有**: 他ユーザーのカーソル位置を表示

### バージョン履歴 (将来)

```sql
CREATE TABLE workspace_versions (
  id UUID PRIMARY KEY,
  project_id UUID REFERENCES projects(id),
  workspace_bundle JSONB,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  created_by UUID REFERENCES users(id)
);
```

### オフライン同期 (将来)

- **Service Worker**: バックグラウンド同期
- **Conflict Resolution**: IndexedDB と DB の 3-way merge

---

## 10. 参考リンク

- [IndexedDB API (MDN)](https://developer.mozilla.org/en-US/docs/Web/API/IndexedDB_API)
- [idb-keyval (GitHub)](https://github.com/jakearchibald/idb-keyval)
- [MinIO JavaScript Client (Docs)](https://min.io/docs/minio/linux/developers/javascript/minio-javascript.html)
- [Prisma JSONB (Docs)](https://www.prisma.io/docs/orm/prisma-client/special-fields-and-types/working-with-json-fields)
- [S3 Presigned URLs (AWS)](https://docs.aws.amazon.com/AmazonS3/latest/userguide/PresignedUrlUploadObject.html)

---

## Appendix: 実装チェックリスト

### Phase 1 (✅ 完了)
- [x] `idb-keyval` 依存追加
- [x] `workspace-persistence.ts` 作成
- [x] `workspace-store.ts` 拡張 (hydration + auto-save)
- [x] `editor.tsx` hydration トリガー
- [x] `panel-explorer.tsx` スピナー表示
- [x] テスト作成 (20/20 pass)

### Phase 2 (🔜 次)
- [ ] DB マイグレーション (`workspace_bundle` 追加)
- [ ] `POST /api/v1/projects/{projectId}/workspace` 実装
- [ ] `GET /api/v1/projects/{projectId}/workspace` 実装
- [ ] UI「保存」ボタン追加
- [ ] `hydrateWorkspace` を DB フォールバック対応
- [ ] 保存成功 toast 表示
- [ ] テスト追加 (API + hydration)

### Phase 3 (🔜 Phase 2 と並行可)
- [ ] `POST /api/v1/projects/{projectId}/media/upload` 実装
- [ ] `GET /api/v1/projects/{projectId}/media/{mediaId}/download` 実装
- [ ] MinIO クライアント設定
- [ ] `panel-media.tsx` アップロードフロー変更
- [ ] 署名URL 期限切れ時の再取得ロジック
- [ ] テスト追加 (署名URL 発行/期限切れ)

### Phase 4 (🔜 将来)
- [ ] `code_artifacts.version` カラム追加
- [ ] 楽観的ロック実装
- [ ] 競合検知 UI
- [ ] マージ UI (Monaco Diff Editor)
- [ ] テスト追加 (競合シナリオ)
