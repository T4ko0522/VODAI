# OpenAPI ディレクトリ構造ガイド（VODAI）

`frontend` / `backend` / `worker` で API 契約を破綻させないために、OpenAPI の正本はリポジトリ直下の `openapi/` に集約する。

## 1. だいたいのディレクトリ構造

```text
VODAI/
├─ openapi/
│  ├─ README.md
│  ├─ public/
│  │  └─ v1/
│  │     ├─ openapi.yaml
│  │     ├─ paths/
│  │     │  ├─ auth.yaml
│  │     │  ├─ projects.yaml
│  │     │  ├─ profile.yaml
│  │     │  └─ storage.yaml
│  │     └─ components/
│  │        ├─ schemas/
│  │        │  ├─ common.yaml
│  │        │  ├─ auth.yaml
│  │        │  ├─ projects.yaml
│  │        │  ├─ profile.yaml
│  │        │  └─ storage.yaml
│  │        ├─ parameters/
│  │        ├─ responses/
│  │        └─ security/
│  ├─ internal-control/
│  │  └─ v1/
│  │     ├─ openapi.yaml
│  │     ├─ paths/
│  │     │  └─ jobs.yaml
│  │     └─ components/
│  │        ├─ schemas/
│  │        │  ├─ jobs.yaml
│  │        │  └─ errors.yaml
│  │        └─ security/
│  └─ internal-worker/
│     └─ v1/
│        ├─ openapi.yaml
│        ├─ paths/
│        │  └─ pipeline.yaml
│        └─ components/
│           ├─ schemas/
│           │  ├─ runner.yaml
│           │  ├─ artifacts.yaml
│           │  └─ errors.yaml
│           └─ security/
├─ frontend/
│  └─ scripts/
│     └─ generate-openapi.ts
├─ backend/
│  └─ ...（OpenAPI は openapi/ を参照）
└─ worker/
   └─ ...（OpenAPI は openapi/ を参照）
```

## 2. ファイル責務

- `openapi/public/v1/openapi.yaml`
  - 外部公開 API（主に Next.js `/api/v1`）の契約。
- `openapi/internal-control/v1/openapi.yaml`
  - Next.js ↔ Go のジョブ制御 API 契約。
- `openapi/internal-worker/v1/openapi.yaml`
  - Go ↔ Worker の内部 API 契約（Worker を HTTP 化する場合）。

## 3. 生成元（推奨）

- `frontend`:
  - `zod` スキーマを正本にし、`@asteasolutions/zod-to-openapi` で `openapi/public/v1` を生成。
- `backend`:
  - Go のハンドラ実装に沿って `swaggo/swag` 等で OpenAPI を生成するか、`openapi/internal-control/v1` を手動正本として管理。
- `worker`:
  - HTTP API を持つ場合は `FastAPI` + `Pydantic` で OpenAPI 自動生成。
  - HTTP API を持たない場合は OpenAPI ではなく `JSON Schema` を正本にし、必要時に OpenAPI へ昇格。

## 4. 運用ルール

- OpenAPI の正本は `openapi/` のみ。
- 各サービスは OpenAPI から型・クライアント・スタブを生成して利用する。
- 互換性破壊は `v2` を切る（`.../v2/openapi.yaml`）。
- PR では以下を必須にする。
  - OpenAPI lint
  - breaking change チェック
  - 生成物更新（型/クライアント/スタブ）

