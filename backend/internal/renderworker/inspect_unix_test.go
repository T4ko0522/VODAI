//go:build unix

package renderworker

import (
	"os"
	"path/filepath"
	"strings"
	"syscall"
	"testing"
)

// hardlink / FIFO の検査は Nlink・mkfifo が使える unix 系でのみ検証する
// (renderworker の実行環境は Linux コンテナ)。

func TestInspectArtifact_HardlinkRejected(t *testing.T) {
	t.Parallel()

	dir := t.TempDir()
	target := filepath.Join(dir, "output.mp4")
	if err := os.WriteFile(target, make([]byte, 1024), 0o644); err != nil {
		t.Fatalf("write: %v", err)
	}
	// 出力ディレクトリ外に同一 inode を指す hardlink を張る → Nlink=2
	if err := os.Link(target, filepath.Join(t.TempDir(), "alias.mp4")); err != nil {
		t.Skipf("hardlink not supported: %v", err)
	}

	_, err := InspectArtifact(dir, "output.mp4")
	if err == nil {
		t.Fatal("expected error for hard-linked file, got nil")
	}
	if !strings.Contains(err.Error(), "hard-linked") {
		t.Errorf("error = %q, want it to contain %q", err.Error(), "hard-linked")
	}
}

func TestInspectArtifact_SpecialFileRejected(t *testing.T) {
	t.Parallel()

	dir := t.TempDir()
	fifo := filepath.Join(dir, "output.mp4")
	if err := syscall.Mkfifo(fifo, 0o644); err != nil {
		t.Skipf("mkfifo not supported: %v", err)
	}

	_, err := InspectArtifact(dir, "output.mp4")
	if err == nil {
		t.Fatal("expected error for non-regular file, got nil")
	}
	if !strings.Contains(err.Error(), "non-regular") {
		t.Errorf("error = %q, want it to contain %q", err.Error(), "non-regular")
	}
}
