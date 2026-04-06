package renderworker

import (
	"os"
	"path/filepath"
	"testing"
)

func TestInspectArtifact_Success(t *testing.T) {
	t.Parallel()

	dir := t.TempDir()
	mp4Path := filepath.Join(dir, "output.mp4")
	// 最小限の mp4 風データ（ftyp ヘッダー）
	fakeMP4 := make([]byte, 1024)
	copy(fakeMP4, []byte{0x00, 0x00, 0x00, 0x1c, 0x66, 0x74, 0x79, 0x70})
	if err := os.WriteFile(mp4Path, fakeMP4, 0o644); err != nil {
		t.Fatalf("write: %v", err)
	}

	result, err := InspectArtifact(dir, "output.mp4")
	if err != nil {
		t.Fatalf("InspectArtifact: %v", err)
	}
	if result.Bytes != 1024 {
		t.Errorf("Bytes = %d, want 1024", result.Bytes)
	}
	if result.OutputPath != mp4Path {
		t.Errorf("OutputPath = %q, want %q", result.OutputPath, mp4Path)
	}
}

func TestInspectArtifact_MissingFile(t *testing.T) {
	t.Parallel()

	dir := t.TempDir()
	_, err := InspectArtifact(dir, "output.mp4")
	if err == nil {
		t.Fatal("expected error for missing file, got nil")
	}
}

func TestInspectArtifact_EmptyFile(t *testing.T) {
	t.Parallel()

	dir := t.TempDir()
	if err := os.WriteFile(filepath.Join(dir, "output.mp4"), []byte{}, 0o644); err != nil {
		t.Fatalf("write: %v", err)
	}

	_, err := InspectArtifact(dir, "output.mp4")
	if err == nil {
		t.Fatal("expected error for empty file, got nil")
	}
}

func TestInspectArtifact_DisallowedExtension(t *testing.T) {
	t.Parallel()

	dir := t.TempDir()
	if err := os.WriteFile(filepath.Join(dir, "output.exe"), []byte("data"), 0o644); err != nil {
		t.Fatalf("write: %v", err)
	}

	_, err := InspectArtifact(dir, "output.exe")
	if err == nil {
		t.Fatal("expected error for disallowed extension, got nil")
	}
}

func TestInspectArtifact_TooManyFiles(t *testing.T) {
	t.Parallel()

	dir := t.TempDir()
	for i := range 10 {
		name := filepath.Join(dir, "file"+string(rune('a'+i))+".mp4")
		if err := os.WriteFile(name, []byte("data"), 0o644); err != nil {
			t.Fatalf("write: %v", err)
		}
	}

	_, err := InspectArtifact(dir, "filea.mp4")
	if err == nil {
		t.Fatal("expected error for too many files, got nil")
	}
}

func TestInspectArtifact_MissingDir(t *testing.T) {
	t.Parallel()

	_, err := InspectArtifact("/nonexistent/dir", "output.mp4")
	if err == nil {
		t.Fatal("expected error for missing directory, got nil")
	}
}
