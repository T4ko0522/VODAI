package llm_test

import (
	"context"
	"encoding/json"
	"fmt"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/T4ko0522/VODAI/backend/internal/config"
	domain "github.com/T4ko0522/VODAI/backend/internal/domain/llm"
	infrallm "github.com/T4ko0522/VODAI/backend/internal/infra/llm"
)

func TestComplete(t *testing.T) {
	t.Parallel()

	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodPost {
			t.Errorf("expected POST, got %s", r.Method)
		}
		if r.URL.Path != "/chat/completions" {
			t.Errorf("expected /chat/completions, got %s", r.URL.Path)
		}
		if r.Header.Get("Authorization") != "Bearer test-key" {
			t.Errorf("expected Bearer test-key, got %s", r.Header.Get("Authorization"))
		}

		var req struct {
			Model    string           `json:"model"`
			Messages []domain.Message `json:"messages"`
			Stream   bool             `json:"stream"`
		}
		if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
			t.Fatalf("decode request: %v", err)
		}
		if req.Model != "gemma:7b" {
			t.Errorf("expected model gemma:7b, got %s", req.Model)
		}
		if req.Stream {
			t.Error("expected stream=false")
		}

		w.Header().Set("Content-Type", "application/json")
		resp := map[string]any{
			"choices": []map[string]any{
				{"message": map[string]any{"content": "hello from llm"}},
			},
		}
		_ = json.NewEncoder(w).Encode(resp)
	}))
	defer server.Close()

	client, err := infrallm.NewOpenAIClient(config.LLMConfig{
		ChatEndpoint:   server.URL,
		ChatModel:      "gemma:7b",
		ChatAPIKey:     "test-key",
		CodeEndpoint:   server.URL,
		CodeModel:      "gemini-3.1-flash-lite-preview",
		CodeAPIKey:     "test-key",
		TimeoutSeconds: 10,
	}, slog.Default())
	if err != nil {
		t.Fatalf("new client: %v", err)
	}

	result, err := client.Complete(context.Background(), domain.RoleChat, []domain.Message{
		{Role: "user", Content: "hello"},
	})
	if err != nil {
		t.Fatalf("complete: %v", err)
	}
	if result != "hello from llm" {
		t.Errorf("expected 'hello from llm', got %q", result)
	}
}

func TestCompleteErrorStatus(t *testing.T) {
	t.Parallel()

	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(http.StatusInternalServerError)
		_, _ = w.Write([]byte(`{"error":"model not found"}`))
	}))
	defer server.Close()

	client, err := infrallm.NewOpenAIClient(config.LLMConfig{
		ChatEndpoint:   server.URL,
		ChatModel:      "gemma:7b",
		CodeEndpoint:   server.URL,
		CodeModel:      "gemini-3.1-flash-lite-preview",
		TimeoutSeconds: 10,
	}, slog.Default())
	if err != nil {
		t.Fatalf("new client: %v", err)
	}

	_, err = client.Complete(context.Background(), domain.RoleChat, []domain.Message{
		{Role: "user", Content: "test"},
	})
	if err == nil {
		t.Fatal("expected error for 500 status")
	}
	if !strings.Contains(err.Error(), "500") {
		t.Errorf("expected status 500 in error, got: %v", err)
	}
}

func TestStream(t *testing.T) {
	t.Parallel()

	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var req struct {
			Model  string `json:"model"`
			Stream bool   `json:"stream"`
		}
		_ = json.NewDecoder(r.Body).Decode(&req)
		if req.Model != "gemini-3.1-flash-lite-preview" {
			t.Errorf("expected model gemini-3.1-flash-lite-preview, got %s", req.Model)
		}
		if !req.Stream {
			t.Error("expected stream=true")
		}

		w.Header().Set("Content-Type", "text/event-stream")
		flusher, ok := w.(http.Flusher)
		if !ok {
			t.Fatal("expected flusher")
		}

		chunks := []string{
			`{"choices":[{"delta":{"content":"hello"},"finish_reason":null}]}`,
			`{"choices":[{"delta":{"content":" world"},"finish_reason":null}]}`,
			`{"choices":[{"delta":{"content":""},"finish_reason":"stop"}]}`,
		}
		for _, chunk := range chunks {
			fmt.Fprintf(w, "data: %s\n\n", chunk)
			flusher.Flush()
		}
	}))
	defer server.Close()

	client, err := infrallm.NewOpenAIClient(config.LLMConfig{
		ChatEndpoint:   server.URL,
		ChatModel:      "gemma:7b",
		CodeEndpoint:   server.URL,
		CodeModel:      "gemini-3.1-flash-lite-preview",
		TimeoutSeconds: 10,
	}, slog.Default())
	if err != nil {
		t.Fatalf("new client: %v", err)
	}

	ch, err := client.Stream(context.Background(), domain.RoleCode, []domain.Message{
		{Role: "user", Content: "generate code"},
	})
	if err != nil {
		t.Fatalf("stream: %v", err)
	}

	var collected strings.Builder
	for event := range ch {
		if event.Done {
			break
		}
		collected.WriteString(event.Delta)
	}

	if collected.String() != "hello world" {
		t.Errorf("expected 'hello world', got %q", collected.String())
	}
}

func TestNewOpenAIClientValidation(t *testing.T) {
	t.Parallel()

	tests := []struct {
		name string
		cfg  config.LLMConfig
	}{
		{
			name: "missing chat endpoint",
			cfg:  config.LLMConfig{ChatModel: "x", CodeEndpoint: "http://x", CodeModel: "y"},
		},
		{
			name: "missing chat model",
			cfg:  config.LLMConfig{ChatEndpoint: "http://x", CodeEndpoint: "http://x", CodeModel: "y"},
		},
		{
			name: "missing code endpoint",
			cfg:  config.LLMConfig{ChatEndpoint: "http://x", ChatModel: "x", CodeModel: "y"},
		},
		{
			name: "missing code model",
			cfg:  config.LLMConfig{ChatEndpoint: "http://x", ChatModel: "x", CodeEndpoint: "http://x"},
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()
			_, err := infrallm.NewOpenAIClient(tt.cfg, slog.Default())
			if err == nil {
				t.Fatal("expected validation error")
			}
		})
	}
}
