package llm_test

import (
	"testing"

	"github.com/T4ko0522/VODAI/backend/internal/domain/llm"
)

func TestValidateChatResponse(t *testing.T) {
	t.Parallel()

	tests := []struct {
		name    string
		input   string
		wantErr bool
	}{
		{
			name:    "valid chat_reply",
			input:   `{"response_type":"chat_reply","content":"字幕を追加しますね"}`,
			wantErr: false,
		},
		{
			name:    "valid needs_clarification",
			input:   `{"response_type":"needs_clarification","content":"どの部分に字幕を追加しますか？"}`,
			wantErr: false,
		},
		{
			name:    "valid code_request",
			input:   `{"response_type":"code_request","content":"","requirements":{"summary":"字幕追加","actions":[{"type":"add_subtitle","description":"冒頭に字幕"}]}}`,
			wantErr: false,
		},
		{
			name:    "valid code_request with relevant_files",
			input:   `{"response_type":"code_request","content":"","requirements":{"summary":"字幕追加","actions":[{"type":"add_subtitle","description":"冒頭に字幕"}]},"relevant_files":["src/Composition.tsx","src/timeline-data.ts"]}`,
			wantErr: false,
		},
		{
			name:    "code_request with empty relevant_files",
			input:   `{"response_type":"code_request","content":"","requirements":{"summary":"字幕追加","actions":[{"type":"add_subtitle","description":"冒頭に字幕"}]},"relevant_files":[]}`,
			wantErr: false,
		},
		{
			name:    "relevant_files with path traversal",
			input:   `{"response_type":"code_request","content":"","requirements":{"summary":"字幕追加","actions":[{"type":"add_subtitle","description":"冒頭に字幕"}]},"relevant_files":["src/../etc/passwd"]}`,
			wantErr: true,
		},
		{
			name:    "relevant_files outside src/",
			input:   `{"response_type":"code_request","content":"","requirements":{"summary":"字幕追加","actions":[{"type":"add_subtitle","description":"冒頭に字幕"}]},"relevant_files":["public/index.html"]}`,
			wantErr: true,
		},
		{
			name:    "code_request missing requirements",
			input:   `{"response_type":"code_request","content":"ok"}`,
			wantErr: true,
		},
		{
			name:    "unknown response_type",
			input:   `{"response_type":"unknown","content":"test"}`,
			wantErr: true,
		},
		{
			name:    "empty content for chat_reply",
			input:   `{"response_type":"chat_reply","content":""}`,
			wantErr: true,
		},
		{
			name:    "invalid json",
			input:   `{broken`,
			wantErr: true,
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()
			resp, err := llm.ValidateChatResponse(tt.input)
			if tt.wantErr {
				if err == nil {
					t.Fatalf("expected error, got nil (resp=%+v)", resp)
				}
				return
			}
			if err != nil {
				t.Fatalf("unexpected error: %v", err)
			}
			if resp == nil {
				t.Fatal("expected non-nil response")
			}
		})
	}
}

func TestValidateCodeResponse(t *testing.T) {
	t.Parallel()

	tests := []struct {
		name    string
		input   string
		wantErr bool
	}{
		{
			name:    "valid single file",
			input:   `{"files":[{"path":"src/Composition.tsx","content":"export default () => <div/>","action":"create"}],"explanation":"作成"}`,
			wantErr: false,
		},
		{
			name:    "valid delete",
			input:   `{"files":[{"path":"src/Old.tsx","content":"","action":"delete"}],"explanation":"削除"}`,
			wantErr: false,
		},
		{
			name:    "empty files",
			input:   `{"files":[],"explanation":"nothing"}`,
			wantErr: true,
		},
		{
			name:    "invalid action",
			input:   `{"files":[{"path":"a.tsx","content":"x","action":"rename"}],"explanation":"x"}`,
			wantErr: true,
		},
		{
			name:    "banned import fs",
			input:   `{"files":[{"path":"a.tsx","content":"import fs from 'fs'","action":"create"}],"explanation":"x"}`,
			wantErr: true,
		},
		{
			name:    "banned import child_process",
			input:   `{"files":[{"path":"a.tsx","content":"import { exec } from 'child_process'","action":"create"}],"explanation":"x"}`,
			wantErr: true,
		},
		{
			name:    "banned require",
			input:   `{"files":[{"path":"a.tsx","content":"const net = require('net')","action":"create"}],"explanation":"x"}`,
			wantErr: true,
		},
		{
			name:    "banned eval call",
			input:   `{"files":[{"path":"a.tsx","content":"eval(code)","action":"create"}],"explanation":"x"}`,
			wantErr: true,
		},
		{
			name:    "banned fetch call",
			input:   `{"files":[{"path":"a.tsx","content":"await fetch(url)","action":"create"}],"explanation":"x"}`,
			wantErr: true,
		},
		{
			name:    "safe import allowed",
			input:   `{"files":[{"path":"a.tsx","content":"import { AbsoluteFill } from 'remotion'","action":"create"}],"explanation":"ok"}`,
			wantErr: false,
		},
		{
			name:    "empty path",
			input:   `{"files":[{"path":"","content":"x","action":"create"}],"explanation":"x"}`,
			wantErr: true,
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()
			resp, err := llm.ValidateCodeResponse(tt.input)
			if tt.wantErr {
				if err == nil {
					t.Fatalf("expected error, got nil (resp=%+v)", resp)
				}
				return
			}
			if err != nil {
				t.Fatalf("unexpected error: %v", err)
			}
			if resp == nil {
				t.Fatal("expected non-nil response")
			}
		})
	}
}
