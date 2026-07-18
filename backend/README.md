# Backend (Go Control Plane)

ジョブ制御と状態遷移 (`queued → running → done`)、リトライ / 優先度 / DLQ、LLM 集約を担う層。frontend からは REST (service token 認証) で呼ばれ、worker へは Redis LPUSH / BRPOP でジョブを渡す。

## 必要要件

- Go (バージョンはルートの `mise.toml` でピン留め。`mise install` で導入)

## セットアップ / コマンド

プロジェクトルートの `just` レシピを使用する (`be-*` は略称エイリアス)。`.env` は `.env.example` をコピーして作成する。

```bash
just setup-backend  # go mod download
just backend-dev    # API + Worker を同時起動 (Ctrl+C で停止)
just backend-lint   # golangci-lint run
just backend-test   # go test ./...
```

## ディレクトリ構成

```
backend/
├── cmd/
│   ├── api/            # REST API サーバ (デフォルト 127.0.0.1:8081)
│   ├── worker/         # ジョブディスパッチャ (Redis へ LPUSH、結果回収)
│   └── renderworker/   # Remotion レンダジョブ (sandbox コンテナを起動)
├── internal/
│   ├── app/            # 組み立て (DI)
│   ├── auth/           # service token / JWT 検証
│   ├── config/         # 環境変数ロード
│   ├── domain/         # ドメインモデル
│   ├── usecase/        # ビジネスロジック
│   ├── infra/          # DB (postgres) / Redis / MinIO / LLM (OpenAI 互換) など
│   ├── observability/  # ログ・メトリクス
│   └── renderworker/   # レンダワーカー実装
├── sandbox/            # Remotion render sandbox (使い捨てコンテナ) のエントリポイント
└── scripts/            # dev.sh / dev.ps1 (API + Worker 同時起動)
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

API 契約の正本は [openapi/internal-control/v1/openapi.yaml](../openapi/internal-control/v1/openapi.yaml) を参照。

## コーディング規約

[.claude/rules/backend.md](../.claude/rules/backend.md) を参照 (`.golangci.yaml` 準拠、context / エラー処理 / リソースクローズの規約など)。
