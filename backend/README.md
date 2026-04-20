# Backend (Go Control Plane)

## Prerequisites

- Go 1.24.1+

## Setup

プロジェクトルートの `just` レシピを使用する。`.env` は `.env.example` をコピーして作成する。

```bash
just backend-dev    # API + Worker を同時起動 (Ctrl+C で停止)
just backend-lint   # golangci-lint
just backend-test   # go test ./...
```

## Health endpoints

- `GET /health/live`
- `GET /health/ready`

## Job control endpoints

All endpoints require `Authorization: Bearer <GO_SERVICE_TOKEN>`.

- `POST /jobs/render`
- `POST /jobs/plan`
- `POST /jobs/codegen`
- `GET /jobs/{jobId}`
- `POST /jobs/{jobId}/cancel`
- `POST /jobs/{jobId}/retry`
