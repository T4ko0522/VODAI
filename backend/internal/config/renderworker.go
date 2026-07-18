package config

import (
	"fmt"
	"os"
	"strings"
)

// RenderWorkerConfig holds configuration specific to the render worker orchestrator.
type RenderWorkerConfig struct {
	DatabaseURL string

	MinIOEndpoint string
	// MinIOSandboxEndpoint は sandbox コンテナ内から到達可能な MinIO ホスト名。
	// 例: "vodai-minio:9000"。renderworker は MinIOEndpoint（ホスト側=localhost:9000）で
	// GetObject/PutObject を行い、sandbox 用の presigned URL は別クライアントで
	// この endpoint を使って署名する。両者で sandbox から localhost を見にいく問題を回避。
	MinIOSandboxEndpoint string
	MinIOAccessKey       string
	MinIOSecretKey       string
	MinIOBucket          string
	MinIOUseSSL          bool
	// MinIORegion は presigned URL 署名と GetObject に使う AWS リージョン名。
	// MinIO 側で MINIO_REGION を非デフォルトに設定している場合に署名スコープが
	// 一致しないと GetObject も presigned URL も失敗するため、env で上書きできるようにしている。
	// デフォルト "us-east-1" は frontend 側 (`src/app/api/v1/(lib)/minio.ts`) と揃えている。
	MinIORegion string

	Env      string
	LogLevel string

	// MetricsToken / MetricsPort guard and expose the Prometheus /metrics
	// endpoint, mirroring the API binary. Empty MetricsPort disables the
	// listener. See 20-observability §3.5.
	MetricsToken string
	MetricsPort  string

	WorkerID       string
	PollIntervalMs int

	// SandboxImage は sandbox コンテナのイメージ参照。タグ形式
	// ("vodai-render-sandbox:latest") に加えて digest 形式
	// ("repo@sha256:...") もそのまま Docker API に渡るため利用できる。
	// 再現性 (同一入力→同一出力) が必要な環境ではタグの中身が動かないよう
	// digest 指定を推奨する。
	SandboxImage       string
	SandboxTimeoutMs   int
	SandboxMemoryBytes int64
	SandboxNanoCPUs    int64
	SandboxPidsLimit   int64
	SandboxNetwork     string
	// SandboxMaxRunningPerUser は同一ユーザーが同時に実行できる render ジョブ数の
	// 上限。PickRenderJob が SQL 側で running/uploading をカウントし、上限に達した
	// ユーザーの queued ジョブを候補から除外する。
	SandboxMaxRunningPerUser int
}

// LoadRenderWorker loads render worker configuration from environment variables.
func LoadRenderWorker() (*RenderWorkerConfig, error) {
	cfg := &RenderWorkerConfig{
		DatabaseURL:          strings.TrimSpace(os.Getenv("DATABASE_URL")),
		MinIOEndpoint:        strings.TrimSpace(os.Getenv("MINIO_ENDPOINT")),
		MinIOSandboxEndpoint: getenvOrDefault("MINIO_SANDBOX_ENDPOINT", "vodai-minio:9000"),
		MinIOAccessKey:       strings.TrimSpace(os.Getenv("MINIO_ACCESS_KEY")),
		MinIOSecretKey:       strings.TrimSpace(os.Getenv("MINIO_SECRET_KEY")),
		MinIOBucket:          getenvOrDefault("MINIO_BUCKET", "vodai"),
		MinIOUseSSL:          os.Getenv("MINIO_USE_SSL") == "true",
		MinIORegion:          getenvOrDefault("MINIO_REGION", "us-east-1"),
		Env:                  getenvOrDefault("ENV", "development"),
		LogLevel:             getenvOrDefault("LOG_LEVEL", "info"),
		MetricsToken:         strings.TrimSpace(os.Getenv("METRICS_TOKEN")),
		MetricsPort:          strings.TrimSpace(os.Getenv("METRICS_PORT")),

		WorkerID:       getenvOrDefault("WORKER_ID", fmt.Sprintf("renderworker-%d", os.Getpid())),
		PollIntervalMs: getenvInt("POLL_INTERVAL_MS", 5000),

		SandboxImage:     getenvOrDefault("SANDBOX_IMAGE", "vodai-render-sandbox:latest"),
		SandboxTimeoutMs: getenvInt("SANDBOX_TIMEOUT_MS", 600000),
		// 4 GiB / 2 GHz 相当の値は 32-bit int の上限 (2 GiB) を超えるため
		// getenvInt64 で int64 に直接パースする。
		SandboxMemoryBytes: getenvInt64("SANDBOX_MEMORY", 4*1024*1024*1024),
		SandboxNanoCPUs:    getenvInt64("SANDBOX_CPUS", 2000000000),
		// Chromium は tab/renderer/gpu/utility/zygote 等で多数プロセスを起動し
		// FFmpeg のスレッドも加わる。256 では枯渇してレンダリング中にクラッシュ
		// するケースがあるため 1024 をデフォルトとする。
		SandboxPidsLimit: getenvInt64("SANDBOX_PIDS_LIMIT", 1024),
		SandboxNetwork:   getenvOrDefault("SANDBOX_NETWORK", "vodai-sandbox"),
		// render は 1 ジョブでサンドボックス 1 台 (メモリ 4GiB / CPU 2 コア相当) を
		// 占有する重い処理のため、既定は 2 に抑える。
		SandboxMaxRunningPerUser: getenvInt("SANDBOX_MAX_RUNNING_PER_USER", 2),
	}
	// 0 以下だとどのジョブも永遠に pick されなくなるため 1 に矯正する。
	if cfg.SandboxMaxRunningPerUser < 1 {
		cfg.SandboxMaxRunningPerUser = 1
	}

	missing := make([]string, 0, 5)
	if cfg.DatabaseURL == "" {
		missing = append(missing, "DATABASE_URL")
	}
	if cfg.MinIOEndpoint == "" {
		missing = append(missing, "MINIO_ENDPOINT")
	}
	if cfg.MinIOAccessKey == "" {
		missing = append(missing, "MINIO_ACCESS_KEY")
	}
	if cfg.MinIOSecretKey == "" {
		missing = append(missing, "MINIO_SECRET_KEY")
	}
	if len(missing) > 0 {
		return nil, fmt.Errorf("missing required env vars: %s", strings.Join(missing, ", "))
	}
	return cfg, nil
}

// LogSafe returns config as slog key-value pairs with secrets masked.
func (c *RenderWorkerConfig) LogSafe() []any {
	return []any{
		"database_url", maskURL(c.DatabaseURL),
		"minio_endpoint", c.MinIOEndpoint,
		"minio_sandbox_endpoint", c.MinIOSandboxEndpoint,
		"minio_bucket", c.MinIOBucket,
		"minio_region", c.MinIORegion,
		"worker_id", c.WorkerID,
		"poll_interval_ms", c.PollIntervalMs,
		"sandbox_image", c.SandboxImage,
		"sandbox_timeout_ms", c.SandboxTimeoutMs,
		"sandbox_memory_bytes", c.SandboxMemoryBytes,
		"sandbox_nano_cpus", c.SandboxNanoCPUs,
		"sandbox_pids_limit", c.SandboxPidsLimit,
		"sandbox_network", c.SandboxNetwork,
		"sandbox_max_running_per_user", c.SandboxMaxRunningPerUser,
	}
}
