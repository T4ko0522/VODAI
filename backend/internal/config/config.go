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

	LLM LLMConfig

	Env                    string
	LogLevel               string
	APIPort                string
	Concurrency            int
	ShutdownTimeoutSeconds int
}

// LLMConfig holds configuration for LLM providers.
// Chat = conversation understanding (Gemma dev / Gemma prod on GPU server).
// Code = code generation (Gemini API).
// Both use OpenAI-compatible API format.
type LLMConfig struct {
	ChatEndpoint string
	ChatModel    string
	ChatAPIKey   string

	CodeEndpoint string
	CodeModel    string
	CodeAPIKey   string

	TimeoutSeconds int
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

	cfg.LLM = LLMConfig{
		ChatEndpoint:   getenvOrDefault("LLM_CHAT_ENDPOINT", "http://localhost:11434/v1"),
		ChatModel:      getenvOrDefault("LLM_CHAT_MODEL", "gemma3:4b"),
		ChatAPIKey:     strings.TrimSpace(os.Getenv("LLM_CHAT_API_KEY")),
		CodeEndpoint:   getenvOrDefault("LLM_CODE_ENDPOINT", "https://generativelanguage.googleapis.com/v1beta/openai"),
		CodeModel:      getenvOrDefault("LLM_CODE_MODEL", "gemini-3.1-flash-lite-preview"),
		CodeAPIKey:     strings.TrimSpace(os.Getenv("LLM_CODE_API_KEY")),
		TimeoutSeconds: getenvInt("LLM_TIMEOUT_SECONDS", 600),
	}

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

// LogSafe returns config as slog key-value pairs with secrets masked.
func (c Config) LogSafe() []any {
	return []any{
		"database_url", maskURL(c.DatabaseURL),
		"minio_endpoint", c.MinIOEndpoint,
		"minio_bucket", c.MinIOBucket,
		"go_service_tokens_count", len(c.GoServiceTokens),
		"env", c.Env,
		"log_level", c.LogLevel,
		"api_port", c.APIPort,
		"concurrency", c.Concurrency,
		"shutdown_timeout_seconds", c.ShutdownTimeoutSeconds,
		"llm_chat_endpoint", c.LLM.ChatEndpoint,
		"llm_chat_model", c.LLM.ChatModel,
		"llm_chat_api_key_set", c.LLM.ChatAPIKey != "",
		"llm_code_endpoint", c.LLM.CodeEndpoint,
		"llm_code_model", c.LLM.CodeModel,
		"llm_code_api_key_set", c.LLM.CodeAPIKey != "",
		"llm_timeout_seconds", c.LLM.TimeoutSeconds,
	}
}

func maskURL(raw string) string {
	re := regexp.MustCompile(`://([^:]+):([^@]+)@`)
	return re.ReplaceAllString(raw, "://$1:***@")
}
