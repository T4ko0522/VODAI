package renderworker

import (
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

// writeFile はテスト用のヘルパー。dir 直下に size バイトのファイルを作る。
func writeFile(t *testing.T, dir, name string, size int) string {
	t.Helper()
	path := filepath.Join(dir, name)
	if err := os.WriteFile(path, make([]byte, size), 0o644); err != nil {
		t.Fatalf("write %s: %v", name, err)
	}
	return path
}

func TestInspectArtifact(t *testing.T) {
	t.Parallel()

	tests := []struct {
		name     string
		setup    func(t *testing.T, dir string)
		expected string
		wantErr  string
	}{
		{
			name: "success",
			setup: func(t *testing.T, dir string) {
				t.Helper()
				writeFile(t, dir, "output.mp4", 1024)
			},
			expected: "output.mp4",
		},
		{
			name:     "missing expected file",
			setup:    func(t *testing.T, dir string) { t.Helper() },
			expected: "output.mp4",
			wantErr:  "not found",
		},
		{
			name: "empty file",
			setup: func(t *testing.T, dir string) {
				t.Helper()
				writeFile(t, dir, "output.mp4", 0)
			},
			expected: "output.mp4",
			wantErr:  "empty",
		},
		{
			name: "disallowed extension",
			setup: func(t *testing.T, dir string) {
				t.Helper()
				writeFile(t, dir, "output.exe", 16)
			},
			expected: "output.exe",
			wantErr:  "disallowed file extension",
		},
		{
			name: "unexpected extra file",
			setup: func(t *testing.T, dir string) {
				t.Helper()
				writeFile(t, dir, "output.mp4", 1024)
				writeFile(t, dir, "evil.sh", 16)
			},
			expected: "output.mp4",
			wantErr:  "unexpected file",
		},
		{
			name: "unexpected directory",
			setup: func(t *testing.T, dir string) {
				t.Helper()
				writeFile(t, dir, "output.mp4", 1024)
				if err := os.Mkdir(filepath.Join(dir, "nested"), 0o755); err != nil {
					t.Fatalf("mkdir: %v", err)
				}
			},
			expected: "output.mp4",
			wantErr:  "unexpected directory",
		},
		{
			name: "symlink rejected",
			setup: func(t *testing.T, dir string) {
				t.Helper()
				target := writeFile(t, dir, "output.mp4", 1024)
				// 期待名を symlink にすり替えたケース
				if err := os.Remove(target); err != nil {
					t.Fatalf("remove: %v", err)
				}
				outside := filepath.Join(t.TempDir(), "real.mp4")
				if err := os.WriteFile(outside, make([]byte, 8), 0o644); err != nil {
					t.Fatalf("write outside: %v", err)
				}
				if err := os.Symlink(outside, target); err != nil {
					t.Skipf("symlink not supported: %v", err)
				}
			},
			expected: "output.mp4",
			wantErr:  "symbolic link",
		},
		{
			name:     "path traversal in expected name",
			setup:    func(t *testing.T, dir string) { t.Helper() },
			expected: "../output.mp4",
			wantErr:  "invalid expected file name",
		},
		{
			name:     "absolute expected name",
			setup:    func(t *testing.T, dir string) { t.Helper() },
			expected: "/etc/passwd",
			wantErr:  "invalid expected file name",
		},
		{
			name:     "dot-dot expected name",
			setup:    func(t *testing.T, dir string) { t.Helper() },
			expected: "..",
			wantErr:  "invalid expected file name",
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()
			dir := t.TempDir()
			tt.setup(t, dir)

			result, err := InspectArtifact(dir, tt.expected)
			if tt.wantErr == "" {
				if err != nil {
					t.Fatalf("InspectArtifact: %v", err)
				}
				if result.OutputPath != filepath.Join(dir, tt.expected) {
					t.Errorf("OutputPath = %q, want %q", result.OutputPath, filepath.Join(dir, tt.expected))
				}
				return
			}
			if err == nil {
				t.Fatalf("expected error containing %q, got nil", tt.wantErr)
			}
			if !strings.Contains(err.Error(), tt.wantErr) {
				t.Errorf("error = %q, want it to contain %q", err.Error(), tt.wantErr)
			}
		})
	}
}

func TestInspectArtifact_MissingDir(t *testing.T) {
	t.Parallel()

	_, err := InspectArtifact("/nonexistent/dir", "output.mp4")
	if err == nil {
		t.Fatal("expected error for missing directory, got nil")
	}
}

// TestInspectArtifactLimits は 10GB の実ファイルを作らずにサイズ・個数上限を
// 検証するため、内部関数へ小さい limits を注入する。
func TestInspectArtifactLimits(t *testing.T) {
	t.Parallel()

	tests := []struct {
		name    string
		setup   func(t *testing.T, dir string)
		limits  inspectLimits
		wantErr string
	}{
		{
			name: "too many files",
			setup: func(t *testing.T, dir string) {
				t.Helper()
				for i := range 3 {
					writeFile(t, dir, fmt.Sprintf("f%d.mp4", i), 8)
				}
			},
			limits:  inspectLimits{MaxFileBytes: 1024, MaxTotalBytes: 1024, MaxFiles: 2},
			wantErr: "too many output files",
		},
		{
			name: "file too large",
			setup: func(t *testing.T, dir string) {
				t.Helper()
				writeFile(t, dir, "output.mp4", 64)
			},
			limits:  inspectLimits{MaxFileBytes: 32, MaxTotalBytes: 1024, MaxFiles: 5},
			wantErr: "output file too large",
		},
		{
			name: "total size over limit",
			setup: func(t *testing.T, dir string) {
				t.Helper()
				writeFile(t, dir, "output.mp4", 64)
			},
			limits:  inspectLimits{MaxFileBytes: 1024, MaxTotalBytes: 32, MaxFiles: 5},
			wantErr: "output directory too large",
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()
			dir := t.TempDir()
			tt.setup(t, dir)

			_, err := inspectArtifact(dir, "output.mp4", tt.limits)
			if err == nil {
				t.Fatalf("expected error containing %q, got nil", tt.wantErr)
			}
			if !strings.Contains(err.Error(), tt.wantErr) {
				t.Errorf("error = %q, want it to contain %q", err.Error(), tt.wantErr)
			}
		})
	}
}

func TestFileSHA256(t *testing.T) {
	t.Parallel()

	dir := t.TempDir()
	content := []byte("vodai render output")
	path := filepath.Join(dir, "output.mp4")
	if err := os.WriteFile(path, content, 0o644); err != nil {
		t.Fatalf("write: %v", err)
	}

	got, err := FileSHA256(path)
	if err != nil {
		t.Fatalf("FileSHA256: %v", err)
	}
	sum := sha256.Sum256(content)
	if want := hex.EncodeToString(sum[:]); got != want {
		t.Errorf("FileSHA256 = %q, want %q", got, want)
	}

	if _, err := FileSHA256(filepath.Join(dir, "missing.mp4")); err == nil {
		t.Error("expected error for missing file, got nil")
	}
}
