package renderworker

import (
	"testing"
)

func TestIsPermanent(t *testing.T) {
	t.Parallel()
	tests := []struct {
		code string
		want bool
	}{
		{ErrPermanentBundle, true},
		{ErrPermanentComposition, true},
		{ErrPermanentManifest, true},
		{ErrPermanentArtifact, true},
		{ErrTransientNetwork, false},
		{ErrTransientRender, false},
		{ErrTransientContainer, false},
		{ErrResourceDisk, false},
		{ErrResourceMemory, false},
		{ErrResourceTimeout, false},
	}
	for _, tt := range tests {
		if got := IsPermanent(tt.code); got != tt.want {
			t.Errorf("IsPermanent(%q) = %v, want %v", tt.code, got, tt.want)
		}
	}
}

func TestClassifyContainerError(t *testing.T) {
	t.Parallel()
	tests := []struct {
		name     string
		exitCode int
		stderr   string
		wantCode string
	}{
		{
			name:     "OOM kill exit 137",
			exitCode: 137,
			stderr:   "",
			wantCode: ErrResourceMemory,
		},
		{
			name:     "OOM in stderr",
			exitCode: 1,
			stderr:   "fatal: out of memory allocating buffer",
			wantCode: ErrResourceMemory,
		},
		{
			name:     "structured bundle error",
			exitCode: 1,
			stderr:   `{"error":true,"message":"webpack bundle failed: Module not found"}`,
			wantCode: ErrPermanentBundle,
		},
		{
			name:     "structured composition error",
			exitCode: 1,
			stderr:   `{"error":true,"message":"No composition with id MainComposition found"}`,
			wantCode: ErrPermanentComposition,
		},
		{
			name:     "structured manifest error",
			exitCode: 1,
			stderr:   `{"error":true,"message":"render-config.json not found at /input/render-config.json"}`,
			wantCode: ErrPermanentManifest,
		},
		{
			name:     "structured disk error",
			exitCode: 1,
			stderr:   `{"error":true,"message":"ENOSPC: no space left on device"}`,
			wantCode: ErrResourceDisk,
		},
		{
			name:     "structured generic error",
			exitCode: 1,
			stderr:   `{"error":true,"message":"Chromium crashed unexpectedly"}`,
			wantCode: ErrTransientRender,
		},
		{
			name:     "unstructured stderr",
			exitCode: 1,
			stderr:   "segfault at address 0x0",
			wantCode: ErrTransientRender,
		},
		{
			name:     "SyntaxError in structured output",
			exitCode: 1,
			stderr:   `{"error":true,"message":"SyntaxError: Unexpected token }"}`,
			wantCode: ErrPermanentBundle,
		},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()
			got := ClassifyContainerError(tt.exitCode, tt.stderr)
			if got.Code != tt.wantCode {
				t.Errorf("ClassifyContainerError(%d, %q).Code = %q, want %q", tt.exitCode, tt.stderr, got.Code, tt.wantCode)
			}
			if got.Message == "" {
				t.Error("ClassifyContainerError returned empty message")
			}
		})
	}
}

func TestSanitizeLogForUser(t *testing.T) {
	t.Parallel()
	tests := []struct {
		name       string
		input      string
		wantAbsent string // この文字列が結果に含まれないことを確認
	}{
		{
			name:       "masks absolute paths",
			input:      "Error reading /tmp/renderworker/abc/input/src/index.tsx",
			wantAbsent: "/tmp/renderworker",
		},
		{
			name:       "masks internal URLs",
			input:      "Failed to connect to http://minio:9000/bucket/key",
			wantAbsent: "http://minio:9000",
		},
		{
			name:       "masks long tokens",
			input:      "Authorization: Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9abcdefghij",
			wantAbsent: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9abcdefghij",
		},
		{
			name:       "masks secret key-value pairs",
			input:      "SECRET_KEY=my-super-secret-value",
			wantAbsent: "my-super-secret-value",
		},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()
			got := SanitizeLogForUser(tt.input)
			if contains(got, tt.wantAbsent) {
				t.Errorf("SanitizeLogForUser(%q) = %q, should not contain %q", tt.input, got, tt.wantAbsent)
			}
		})
	}
}

func contains(s, substr string) bool {
	return len(substr) > 0 && len(s) >= len(substr) && containsStr(s, substr)
}

func containsStr(s, substr string) bool {
	for i := 0; i <= len(s)-len(substr); i++ {
		if s[i:i+len(substr)] == substr {
			return true
		}
	}
	return false
}
