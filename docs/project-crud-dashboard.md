# プロジェクト CRUD API / ダッシュボード UI 実装に必要なこと

Phase 3.1 の「プロジェクト CRUD API」「ダッシュボード UI（プロジェクト一覧）」の実装に必要な要件を整理したメモ。

## 前提
- DB スキーマは `docs/database-design.md` の `projects` 定義に準拠する
- 認証は Supabase Auth を使用し、Next.js API で Bearer Token を検証する
- API は Next.js App Router の `frontend/src/app/api/v1` 配下で実装する
- UI は `frontend/src/app/(authed)` 配下のログイン後画面で実装する
- UI のデータ取得は Redux Toolkit + RTK Query を使用する

## プロジェクト CRUD API

### 対象テーブル
- `projects`

### フィールド
- `id` uuid
- `user_id` uuid
- `title` text
- `description` text
- `status` project_status (`active` | `archived`)
- `source_asset_id` uuid
- `thumbnail_object_key` text（MinIO のオブジェクトキー。サムネイル画像の格納先）
- `created_at` timestamptz
- `updated_at` timestamptz
- `deleted_at` timestamptz

### エンドポイント案
- `GET /api/v1/projects`
- `POST /api/v1/projects`
- `GET /api/v1/projects/{projectId}`
- `PATCH /api/v1/projects/{projectId}`
- `DELETE /api/v1/projects/{projectId}`

### 振る舞い
- 一覧取得は `status = active` かつ `deleted_at IS NULL` をデフォルトにする
- `status` は `archived` 切替を許可する（`archived` は論理削除扱いで、復元可能）
- `archived` への切替時は `deleted_at` を更新する
- `archived` からの復元は `status=active` かつ `deleted_at=NULL` で行う（30日以内のみ許可）
- `DELETE` は物理削除（完全削除）とする
- `source_asset_id` は `assets.user_id = auth.uid()` を満たす `assets.id` のみ許可する
- すべての操作で `user_id = auth.uid()` を強制する

### サムネイルの設定（自動・手動）
- **保存場所**: `projects.thumbnail_object_key` に MinIO のオブジェクトキーを保存する。表示時は API で署名付き URL を発行する。
- **手動設定**
  - `PATCH /api/v1/projects/{projectId}` の body で `thumbnail_object_key` を任意指定できる。指定したキーが `thumbnails/{userId}/{projectId}/` 配下であることを API で検証する。
  - `thumbnail_object_key` に `null` を送るとサムネイルをクリアできる（任意実装）。
  - 手動設定用に「サムネイル画像アップロード API」を用意し、アップロード成功時に返す `object_key` を `PATCH` で渡す運用でもよい。
- **自動設定の契機**
  1. **source_asset_id 設定時**: プロジェクト作成または `PATCH` で `source_asset_id` を設定したとき、その asset が動画の場合はサムネイル生成ジョブ（例: 先頭フレーム抽出または `render_jobs` で `kind = thumbnail` の出力）を投入する。ジョブ完了時に `render_outputs` に `kind = 'thumbnail'` が登録されたら、その `object_key` を `projects.thumbnail_object_key` に反映する。
  2. **レンダー出力の thumbnail 登録時**: 既存のレンダー完了処理で `render_outputs(kind = 'thumbnail')` が挿入されたとき、該当 `project_id` の `projects.thumbnail_object_key` を更新する（未設定の場合のみ、または常に上書きするかはポリシーで決める）。
- **優先ポリシー**: 手動で `thumbnail_object_key` が設定済みの場合は自動更新で上書きしない（手動が常に優先）。
- **未設定時**: `thumbnail_object_key` が NULL の場合は UI でプレースホルダー画像を表示する。
- **キー規約**: `thumbnails/{userId}/{projectId}/{thumbnailId}/preview.jpg` を基準とし、API ではこのプレフィックス配下のみ許可する。
- **実装の責務**: サムネイル画像の生成・アップロードは Worker（Python）または Backend（Go）で行い、自動での `thumbnail_object_key` 更新は Backend（Go）のジョブ完了処理または DB トリガーで行う。Next.js API は「参照・署名 URL 発行・PATCH による手動設定の受け付け」を行う。

### リクエスト・レスポンス
- `POST` 入力
- `title` 必須
- `description` 任意
- `source_asset_id` 任意

- `PATCH` 入力
- `title` 任意
- `description` 任意
- `status` 任意
- `source_asset_id` 任意
- `thumbnail_object_key` 任意（手動でサムネイルを設定・クリアする場合。指定時は当該プロジェクトで利用可能なオブジェクトキーであることを検証する）

- `GET` 一覧のクエリ
- `status` 任意。未指定時は `active` のみ。`archived` を含めて取得したい場合は `status=all` を使用する（`active` と `archived` を返す）。
- `q` 任意。`title ILIKE` で簡易検索
- `limit` 任意。デフォルト 20
- `cursor` 任意。`created_at` ベースのカーソル or `id` 併用
- `order` 任意。`created_at desc` をデフォルト

- `GET` 一覧レスポンス
- `items` project[]（各 project に `thumbnail_object_key` と `thumbnail_url` を含む。`thumbnail_url` は署名 URL を API で発行して返す）
- `nextCursor` string | null

- `GET` 単体レスポンス
- `project` project（`thumbnail_object_key` と `thumbnail_url` を含む）

### バリデーション
- `title` は空文字禁止、最大長を決める
- `description` は最大長を決める
- `status` は enum 準拠
- `source_asset_id` が指定された場合は `assets.user_id = auth.uid()` を満たすことを検証
- `thumbnail_object_key` が指定された場合は、`thumbnails/{userId}/{projectId}/` 配下のキーか検証する（不正なキーは 400）

### エラーハンドリング
- 認証失敗は 401
- 不正パラメータは 400
- 他人の `projectId` は 404
- 共通のエラースキーマを返す

### 実装の配置
- `frontend/src/app/api/v1/projects/route.ts`
- `frontend/src/app/api/v1/projects/[projectId]/route.ts`
- `frontend/src/app/api/v1/projects/schema.ts`
- `frontend/src/app/api/v1/(schema)/...` に共通レスポンス型を配置
- `frontend/src/app/api/v1/(lib)` の `auth` / `prisma` / `apiLogger` を流用

### 追加が必要になる可能性があるもの
- `projects` の一覧で `asset` 件数が欲しい場合は JOIN または VIEW を追加
- サムネイルは `thumbnail_object_key` を API で返し、表示用署名 URL は既存の署名 URL 発行 API を利用する
- `search` を `description` まで広げる場合は index を検討
- `archived` の復元を可能にするなら `PATCH` に `restore` を追加

## ダッシュボード UI（プロジェクト一覧）

### 画面の位置
- `frontend/src/app/(authed)/home` を「ダッシュボード」にする
- もしくは `frontend/src/app/(authed)/projects` を新設して一覧専用ページにする

### 必要 UI 要素
- 画面タイトルと説明
- 新規作成ボタン
- 検索入力
- ステータスフィルタ（active / archived）
- ソート切替（created_at / updated_at）
- プロジェクトカード or テーブル
- 空状態
- ローディング状態
- エラー状態

### カード/行に表示する情報
- **サムネイル画像**（`thumbnail_object_key` から取得した署名 URL、未設定時はプレースホルダー）
- `title`
- `description`（省略表示）
- `status`
- `updated_at`（最終更新）
- `created_at`（必要なら）

### 操作
- 新規作成
- 変更（タイトル、説明、ステータス）
- サムネイルの手動設定・変更（画像アップロードまたは既存キー指定のうえ `PATCH` で `thumbnail_object_key` を更新）
- アーカイブ
- 削除（完全削除）
- 詳細ページへの遷移（将来：編集画面）

### データ取得
- RTK Query で `projects` エンドポイントを定義
- `GET /api/v1/projects` を一覧取得に使用
- `POST /api/v1/projects` を新規作成に使用
- `PATCH /api/v1/projects/{projectId}` を更新に使用
- `DELETE /api/v1/projects/{projectId}` を削除に使用

### UI の補足
- 一覧は `limit` と `cursor` でページング
- フィルタ・検索はクエリに反映
- `status = archived` の表示は別タブに分ける
- エラーはトーストまたはインラインで表示

## 受け入れ条件（最小）
- ログイン済みユーザーがプロジェクト一覧を表示できる
- プロジェクトを作成できる
- プロジェクトを更新できる
- プロジェクトをアーカイブできる
- プロジェクトを削除できる（完全削除）
- 一覧が `deleted_at IS NULL` のみを返す
