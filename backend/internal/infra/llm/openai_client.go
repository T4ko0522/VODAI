// Package llm provides an OpenAI-compatible LLM client.
// Works with Ollama, vLLM, TGI, and Gemini OpenAI-compatible endpoints.
package llm

import (
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"strings"
	"time"

	"github.com/T4ko0522/VODAI/backend/internal/config"
	domain "github.com/T4ko0522/VODAI/backend/internal/domain/llm"
	"github.com/T4ko0522/VODAI/backend/internal/domain/metering"
)

// llmMetrics is the seam used to count LLM requests as a Prometheus metric.
// *metrics.Metrics satisfies it; nil disables the counter.
type llmMetrics interface {
	IncLLMRequest(model, result string)
}

// usageRecorder is the seam used to write llm_tokens usage_events. The worker
// wires *metering.UsageWriter here; nil disables usage recording.
type usageRecorder interface {
	Record(ctx context.Context, ev metering.UsageEvent)
}

// OpenAIClient implements domain.Client using the OpenAI chat completions API format.
type OpenAIClient struct {
	httpClient       *http.Client // non-streaming (with timeout)
	streamHTTPClient *http.Client // streaming (no timeout; controlled by ctx)
	log              *slog.Logger
	endpoint         string // shared endpoint
	apiKey           string // shared API key
	chatModel        string
	codeModel        string

	metrics       llmMetrics
	usage         usageRecorder
	usagePlatform metering.Platform
}

// NewOpenAIClient creates a new OpenAI-compatible client from config.
func NewOpenAIClient(cfg config.LLMConfig, log *slog.Logger) (*OpenAIClient, error) {
	if cfg.Endpoint == "" {
		return nil, fmt.Errorf("LLM_ENDPOINT is required")
	}
	if cfg.APIKey == "" {
		return nil, fmt.Errorf("LLM_API_KEY is required")
	}
	if cfg.ChatModel == "" {
		return nil, fmt.Errorf("LLM_CHAT_MODEL is required")
	}
	if cfg.CodeModel == "" {
		return nil, fmt.Errorf("LLM_CODE_MODEL is required")
	}

	timeout := time.Duration(cfg.TimeoutSeconds) * time.Second
	return &OpenAIClient{
		httpClient:       &http.Client{Timeout: timeout},
		streamHTTPClient: &http.Client{}, // no timeout; streaming duration is controlled by ctx
		log:              log,
		endpoint:         strings.TrimRight(cfg.Endpoint, "/"),
		apiKey:           cfg.APIKey,
		chatModel:        cfg.ChatModel,
		codeModel:        cfg.CodeModel,
		usagePlatform:    metering.PlatformWorker,
	}, nil
}

// WithObservability installs the LLM request counter and usage_events writer.
// platform tags the recorded usage_events (worker vs api). A nil writer or
// metrics recorder is tolerated (the corresponding recording is skipped).
func (c *OpenAIClient) WithObservability(m llmMetrics, usage usageRecorder, platform metering.Platform) *OpenAIClient {
	c.metrics = m
	c.usage = usage
	if platform != "" {
		c.usagePlatform = platform
	}
	return c
}

// --- OpenAI API request/response types ---

type chatRequest struct {
	Model    string           `json:"model"`
	Messages []domain.Message `json:"messages"`
	Stream   bool             `json:"stream"`
}

type chatResponse struct {
	Choices []chatChoice `json:"choices"`
	Usage   *chatUsage   `json:"usage"`
}

// chatUsage mirrors the OpenAI-compatible usage block. Gemini's
// OpenAI-compatible endpoint returns the same shape.
type chatUsage struct {
	PromptTokens     int64 `json:"prompt_tokens"`
	CompletionTokens int64 `json:"completion_tokens"`
	TotalTokens      int64 `json:"total_tokens"`
}

type chatChoice struct {
	Message chatMessage `json:"message"`
}

type chatMessage struct {
	Content string `json:"content"`
}

type streamChunk struct {
	Choices []streamChoice `json:"choices"`
}

type streamChoice struct {
	Delta        streamDelta `json:"delta"`
	FinishReason *string     `json:"finish_reason"`
}

type streamDelta struct {
	Content string `json:"content"`
}

// Complete sends a non-streaming chat completion request.
func (c *OpenAIClient) Complete(ctx context.Context, role domain.Role, messages []domain.Message) (string, error) {
	mc := c.configFor(role)

	body, err := json.Marshal(chatRequest{
		Model:    mc.model,
		Messages: messages,
		Stream:   false,
	})
	if err != nil {
		return "", fmt.Errorf("marshal request: %w", err)
	}

	url := mc.endpoint + "/chat/completions"
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, url, bytes.NewReader(body))
	if err != nil {
		return "", fmt.Errorf("create request: %w", err)
	}
	req.Header.Set("Content-Type", "application/json")
	if mc.apiKey != "" {
		req.Header.Set("Authorization", "Bearer "+mc.apiKey)
	}

	start := time.Now()
	resp, err := c.httpClient.Do(req)
	if err != nil {
		c.recordLLMResult(mc.model, "error")
		return "", fmt.Errorf("send request to %s: %w", url, err)
	}
	defer resp.Body.Close()

	respBody, err := io.ReadAll(resp.Body)
	if err != nil {
		c.recordLLMResult(mc.model, "error")
		return "", fmt.Errorf("read response body: %w", err)
	}

	duration := time.Since(start)
	c.log.Info("llm complete",
		"role", role,
		"model", mc.model,
		"status", resp.StatusCode,
		"duration_ms", duration.Milliseconds(),
	)

	if resp.StatusCode != http.StatusOK {
		c.recordLLMResult(mc.model, "error")
		return "", fmt.Errorf("llm returned status %d: %s", resp.StatusCode, string(respBody))
	}

	var chatResp chatResponse
	if err := json.Unmarshal(respBody, &chatResp); err != nil {
		c.recordLLMResult(mc.model, "error")
		return "", fmt.Errorf("parse response: %w", err)
	}
	if len(chatResp.Choices) == 0 {
		c.recordLLMResult(mc.model, "error")
		return "", fmt.Errorf("llm returned empty choices")
	}

	c.recordLLMResult(mc.model, "success")
	c.recordLLMUsage(ctx, mc.model, role, chatResp.Usage)
	return chatResp.Choices[0].Message.Content, nil
}

// purposeForRole maps an LLM role to the usage_events meta.purpose value.
func purposeForRole(role domain.Role) string {
	if role == domain.RoleCode {
		return "codegen"
	}
	return "chat_understanding"
}

// recordLLMResult increments the request counter when metrics are wired.
func (c *OpenAIClient) recordLLMResult(model, result string) {
	if c.metrics != nil {
		c.metrics.IncLLMRequest(model, result)
	}
}

// recordLLMUsage writes an llm_tokens usage_event when a usage block is present
// and a writer is wired. Failures are absorbed by the best-effort writer.
func (c *OpenAIClient) recordLLMUsage(ctx context.Context, model string, role domain.Role, usage *chatUsage) {
	if c.usage == nil || usage == nil || usage.TotalTokens <= 0 {
		return
	}
	subject := metering.SubjectFromContext(ctx)
	if subject.UserID == "" {
		// usage_events.user_id is NOT NULL; without an attributable subject
		// the row cannot be persisted, so skip rather than enqueue a drop.
		return
	}
	meta, _ := json.Marshal(map[string]any{
		"model":         model,
		"purpose":       purposeForRole(role),
		"input_tokens":  usage.PromptTokens,
		"output_tokens": usage.CompletionTokens,
	})
	c.usage.Record(ctx, metering.UsageEvent{
		UserID:    subject.UserID,
		ProjectID: subject.ProjectID,
		Type:      metering.TypeLLMTokens,
		Amount:    usage.TotalTokens,
		Meta:      meta,
		Platform:  c.usagePlatform,
	})
}

// Stream sends a streaming chat completion request and returns a channel of events.
func (c *OpenAIClient) Stream(ctx context.Context, role domain.Role, messages []domain.Message) (<-chan domain.StreamEvent, error) {
	mc := c.configFor(role)

	body, err := json.Marshal(chatRequest{
		Model:    mc.model,
		Messages: messages,
		Stream:   true,
	})
	if err != nil {
		return nil, fmt.Errorf("marshal request: %w", err)
	}

	url := mc.endpoint + "/chat/completions"
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, url, bytes.NewReader(body))
	if err != nil {
		return nil, fmt.Errorf("create request: %w", err)
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Accept", "text/event-stream")
	if mc.apiKey != "" {
		req.Header.Set("Authorization", "Bearer "+mc.apiKey)
	}

	resp, err := c.streamHTTPClient.Do(req)
	if err != nil {
		return nil, fmt.Errorf("send stream request to %s: %w", url, err)
	}

	if resp.StatusCode != http.StatusOK {
		defer resp.Body.Close()
		respBody, _ := io.ReadAll(resp.Body)
		return nil, fmt.Errorf("llm returned status %d: %s", resp.StatusCode, string(respBody))
	}

	ch := make(chan domain.StreamEvent, 64)
	go c.readStream(ctx, resp.Body, ch, role, mc.model)
	return ch, nil
}

func (c *OpenAIClient) readStream(ctx context.Context, body io.ReadCloser, ch chan<- domain.StreamEvent, role domain.Role, model string) {
	defer close(ch)
	defer body.Close()

	start := time.Now()
	scanner := bufio.NewScanner(body)
	// LLM SSE の 1 行は数十 KB を超えることがある（特に code 生成で
	// JSON ペイロードが大きい場合）。bufio.Scanner のデフォルト 64KB
	// だと bufio.ErrTooLong でストリームが途中終了するため、1 MiB に拡張する。
	const maxLineSize = 1 << 20
	scanner.Buffer(make([]byte, 0, 64*1024), maxLineSize)

	for scanner.Scan() {
		if ctx.Err() != nil {
			return
		}

		line := scanner.Text()
		if line == "" || line == "data: [DONE]" {
			if line == "data: [DONE]" {
				ch <- domain.StreamEvent{Done: true}
				c.log.Info("llm stream complete",
					"role", role,
					"model", model,
					"duration_ms", time.Since(start).Milliseconds(),
				)
				return
			}
			continue
		}

		data, found := strings.CutPrefix(line, "data: ")
		if !found {
			continue
		}

		var chunk streamChunk
		if err := json.Unmarshal([]byte(data), &chunk); err != nil {
			c.log.Warn("parse stream chunk failed", "error", err, "data", data)
			continue
		}

		for _, choice := range chunk.Choices {
			if choice.Delta.Content != "" {
				ch <- domain.StreamEvent{Delta: choice.Delta.Content}
			}
			if choice.FinishReason != nil {
				ch <- domain.StreamEvent{Done: true}
				c.log.Info("llm stream complete",
					"role", role,
					"model", model,
					"duration_ms", time.Since(start).Milliseconds(),
				)
				return
			}
		}
	}

	if err := scanner.Err(); err != nil {
		c.log.Error("stream read error", "error", err, "role", role)
	}
	ch <- domain.StreamEvent{Done: true}
}

type resolvedConfig struct {
	endpoint string
	model    string
	apiKey   string
}

func (c *OpenAIClient) configFor(role domain.Role) resolvedConfig {
	model := c.chatModel
	if role == domain.RoleCode {
		model = c.codeModel
	}
	return resolvedConfig{
		endpoint: c.endpoint,
		model:    model,
		apiKey:   c.apiKey,
	}
}
