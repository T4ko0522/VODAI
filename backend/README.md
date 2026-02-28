# Backend (Go Control Plane)

## Prerequisites

- Go 1.24.1+

## Setup

1. Copy `.env.example` values into your shell environment.
2. Run API:

```powershell
go run ./cmd/api
```

3. Run worker:

```powershell
go run ./cmd/worker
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
