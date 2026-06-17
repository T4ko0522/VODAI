// Package config provides environment-based configuration loading for backend services.
package config

import (
	"fmt"
	"os"
	"regexp"
	"strconv"
	"strings"
)

type Config struct {
	DatabaseURL string

	MinIOEndpoint  string
	MinIOAccessKey string
	MinIOSecretKey string
	MinIOBucket    string
	MinIOUseSSL    bool
	// MinIORegion は presigned URL 署名と GetObject で使う AWS リージョン名。
	// 空のまま使うと minio-go が GetBucketLocation を HTTP で問い合わせるため明示する。
	// renderworker と同じ既定値 "us-east-1" を共有する。
	MinIORegion string

	Redis RedisConfig

	GoServiceTokens []string

	// SupabaseJWTSecret is the project's HS256 JWT secret used to verify
	// end-user access tokens forwarded directly from the frontend. Empty
	// means JWT verification is disabled (service-token-only mode).
	SupabaseJWTSecret string

	// MetricsToken guards the Prometheus /metrics endpoint. It is matched
	// against an Authorization: Bearer header or a ?token= query parameter.
	// When empty in a non-production env the endpoint is open (dev pull); in
	// production an empty token disables the endpoint (503) so internal
	// metrics are never exposed unauthenticated. See 20-observability §3.5.
	MetricsToken string

	// MetricsPort, when set, makes the worker binary serve its Prometheus
	// /metrics endpoint on that port (the API binary always serves /metrics
	// on API_PORT). Empty disables the worker metrics listener.
	MetricsPort string

	LLM LLMConfig

	CORSAllowedOrigins []string

	Env                    string
	LogLevel               string
	APIPort                string
	Concurrency            int
	ShutdownTimeoutSeconds int
}

// RedisConfig holds connection parameters for the Redis job queue.
type RedisConfig struct {
	Host     string
	Port     int
	Password string
	DB       int
}

// LLMConfig holds configuration for the Gemini LLM provider.
// Both Chat and Code use the same endpoint/API key with different models.
type LLMConfig struct {
	Endpoint       string // LLM_ENDPOINT (shared)
	APIKey         string // LLM_API_KEY (shared)
	ChatModel      string // LLM_CHAT_MODEL
	CodeModel      string // LLM_CODE_MODEL
	TimeoutSeconds int
}

func Load() (Config, error) {
	cfg := Config{
		DatabaseURL:    strings.TrimSpace(os.Getenv("DATABASE_URL")),
		MinIOEndpoint:  strings.TrimSpace(os.Getenv("MINIO_ENDPOINT")),
		MinIOAccessKey: strings.TrimSpace(os.Getenv("MINIO_ACCESS_KEY")),
		MinIOSecretKey: strings.TrimSpace(os.Getenv("MINIO_SECRET_KEY")),
		MinIOBucket:    strings.TrimSpace(os.Getenv("MINIO_BUCKET")),
		MinIOUseSSL:    os.Getenv("MINIO_USE_SSL") == "true",
		MinIORegion:    getenvOrDefault("MINIO_REGION", "us-east-1"),
		Env:            getenvOrDefault("ENV", "development"),
		LogLevel:       getenvOrDefault("LOG_LEVEL", "info"),
		APIPort:        getenvOrDefault("API_PORT", "8081"),
	}

	tokens := strings.TrimSpace(os.Getenv("GO_SERVICE_TOKENS"))
	if tokens == "" {
		single := strings.TrimSpace(os.Getenv("GO_SERVICE_TOKEN"))
		if single != "" {
			tokens = single
		}
	}
	cfg.GoServiceTokens = splitCSV(tokens)
	cfg.SupabaseJWTSecret = strings.TrimSpace(os.Getenv("SUPABASE_JWT_SECRET"))
	cfg.MetricsToken = strings.TrimSpace(os.Getenv("METRICS_TOKEN"))
	cfg.MetricsPort = strings.TrimSpace(os.Getenv("METRICS_PORT"))
	cfg.CORSAllowedOrigins = splitCSV(strings.TrimSpace(os.Getenv("CORS_ALLOWED_ORIGINS")))
	cfg.Concurrency = getenvInt("CONCURRENCY", 2)
	cfg.ShutdownTimeoutSeconds = getenvInt("SHUTDOWN_TIMEOUT_SECONDS", 10)

	cfg.Redis = RedisConfig{
		Host:     getenvOrDefault("REDIS_HOST", "localhost"),
		Port:     getenvInt("REDIS_PORT", 6379),
		Password: strings.TrimSpace(os.Getenv("REDIS_PASSWORD")),
		DB:       getenvInt("REDIS_DB", 0),
	}

	cfg.LLM = LLMConfig{
		Endpoint:       getenvOrDefault("LLM_ENDPOINT", "https://generativelanguage.googleapis.com/v1beta/openai"),
		APIKey:         strings.TrimSpace(os.Getenv("LLM_API_KEY")),
		ChatModel:      getenvOrDefault("LLM_CHAT_MODEL", "gemini-2.0-flash"),
		CodeModel:      getenvOrDefault("LLM_CODE_MODEL", "gemini-2.5-flash"),
		TimeoutSeconds: getenvInt("LLM_TIMEOUT_SECONDS", 600),
	}

	if err := validateRequired(cfg); err != nil {
		return Config{}, err
	}
	return cfg, nil
}

func validateRequired(cfg Config) error {
	missing := make([]string, 0, 8)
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
	if cfg.MinIOBucket == "" {
		missing = append(missing, "MINIO_BUCKET")
	}
	if cfg.Redis.Password == "" {
		missing = append(missing, "REDIS_PASSWORD")
	}
	if len(cfg.GoServiceTokens) == 0 {
		missing = append(missing, "GO_SERVICE_TOKEN or GO_SERVICE_TOKENS")
	}
	if cfg.LLM.APIKey == "" {
		missing = append(missing, "LLM_API_KEY")
	}
	if len(missing) > 0 {
		return fmt.Errorf("missing required env vars: %s", strings.Join(missing, ", "))
	}
	return nil
}

func getenvOrDefault(key, defaultValue string) string {
	v := strings.TrimSpace(os.Getenv(key))
	if v == "" {
		return defaultValue
	}
	return v
}

func getenvInt(key string, defaultValue int) int {
	v := strings.TrimSpace(os.Getenv(key))
	if v == "" {
		return defaultValue
	}
	i, err := strconv.Atoi(v)
	if err != nil {
		return defaultValue
	}
	return i
}

// getenvInt64 は 32-bit プラットフォーム上でも 4 GiB / NanoCPU 等の
// 大きな値を扱えるよう、int 経由ではなく直接 int64 にパースする。
func getenvInt64(key string, defaultValue int64) int64 {
	v := strings.TrimSpace(os.Getenv(key))
	if v == "" {
		return defaultValue
	}
	i, err := strconv.ParseInt(v, 10, 64)
	if err != nil {
		return defaultValue
	}
	return i
}

func splitCSV(raw string) []string {
	if raw == "" {
		return nil
	}
	chunks := strings.Split(raw, ",")
	out := make([]string, 0, len(chunks))
	for _, c := range chunks {
		c = strings.TrimSpace(c)
		if c != "" {
			out = append(out, c)
		}
	}
	return out
}

// LogSafe returns config as slog key-value pairs with secrets masked.
func (c Config) LogSafe() []any {
	return []any{
		"database_url", maskURL(c.DatabaseURL),
		"minio_endpoint", c.MinIOEndpoint,
		"minio_bucket", c.MinIOBucket,
		"minio_use_ssl", c.MinIOUseSSL,
		"minio_region", c.MinIORegion,
		"redis_host", c.Redis.Host,
		"redis_port", c.Redis.Port,
		"redis_db", c.Redis.DB,
		"go_service_tokens_count", len(c.GoServiceTokens),
		"supabase_jwt_secret_set", c.SupabaseJWTSecret != "",
		"metrics_token_set", c.MetricsToken != "",
		"env", c.Env,
		"log_level", c.LogLevel,
		"api_port", c.APIPort,
		"concurrency", c.Concurrency,
		"shutdown_timeout_seconds", c.ShutdownTimeoutSeconds,
		"llm_endpoint", c.LLM.Endpoint,
		"llm_api_key_set", c.LLM.APIKey != "",
		"llm_chat_model", c.LLM.ChatModel,
		"llm_code_model", c.LLM.CodeModel,
		"llm_timeout_seconds", c.LLM.TimeoutSeconds,
	}
}

func maskURL(raw string) string {
	re := regexp.MustCompile(`://([^:]+):([^@]+)@`)
	return re.ReplaceAllString(raw, "://$1:***@")
}
