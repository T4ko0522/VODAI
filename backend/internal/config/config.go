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

	GoServiceTokens []string

	Env                    string
	LogLevel               string
	APIPort                string
	Concurrency            int
	ShutdownTimeoutSeconds int
}

func Load() (Config, error) {
	cfg := Config{
		DatabaseURL:    strings.TrimSpace(os.Getenv("DATABASE_URL")),
		MinIOEndpoint:  strings.TrimSpace(os.Getenv("MINIO_ENDPOINT")),
		MinIOAccessKey: strings.TrimSpace(os.Getenv("MINIO_ACCESS_KEY")),
		MinIOSecretKey: strings.TrimSpace(os.Getenv("MINIO_SECRET_KEY")),
		MinIOBucket:    strings.TrimSpace(os.Getenv("MINIO_BUCKET")),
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
	cfg.Concurrency = getenvInt("CONCURRENCY", 2)
	cfg.ShutdownTimeoutSeconds = getenvInt("SHUTDOWN_TIMEOUT_SECONDS", 10)

	if err := validateRequired(cfg); err != nil {
		return Config{}, err
	}
	return cfg, nil
}

func validateRequired(cfg Config) error {
	missing := make([]string, 0, 6)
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
	if len(cfg.GoServiceTokens) == 0 {
		missing = append(missing, "GO_SERVICE_TOKEN or GO_SERVICE_TOKENS")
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

func (c Config) LogSafe() map[string]any {
	return map[string]any{
		"database_url":             maskURL(c.DatabaseURL),
		"minio_endpoint":           c.MinIOEndpoint,
		"minio_bucket":             c.MinIOBucket,
		"go_service_tokens_count":  len(c.GoServiceTokens),
		"env":                      c.Env,
		"log_level":                c.LogLevel,
		"api_port":                 c.APIPort,
		"concurrency":              c.Concurrency,
		"shutdown_timeout_seconds": c.ShutdownTimeoutSeconds,
	}
}

func maskURL(raw string) string {
	re := regexp.MustCompile(`://([^:]+):([^@]+)@`)
	return re.ReplaceAllString(raw, "://$1:***@")
}
