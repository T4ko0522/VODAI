package renderworker

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestCreateRemotionEntry(t *testing.T) {
	t.Parallel()

	tmpDir := t.TempDir()
	srcDir := filepath.Join(tmpDir, "src")
	if err := os.MkdirAll(srcDir, 0o755); err != nil {
		t.Fatalf("mkdir: %v", err)
	}

	// timeline-data.ts を配置（2 クリップ、fps=30、合計 15 秒）
	tdContent := `// Auto-generated
/* TIMELINE_DATA_BEGIN */
export const timelineData = {"fps":30,"clips":[{"start":0,"duration":10},{"start":5,"duration":10}]};
/* TIMELINE_DATA_END */
`
	if err := os.WriteFile(filepath.Join(srcDir, "timeline-data.ts"), []byte(tdContent), 0o644); err != nil {
		t.Fatalf("write timeline-data.ts: %v", err)
	}

	err := CreateRemotionEntry(tmpDir, "MainComposition", 1920, 1080, 30)
	if err != nil {
		t.Fatalf("CreateRemotionEntry: %v", err)
	}

	content, err := os.ReadFile(filepath.Join(srcDir, "index.tsx"))
	if err != nil {
		t.Fatalf("read index.tsx: %v", err)
	}

	s := string(content)

	checks := []string{
		`registerRoot`,
		`id="MainComposition"`,
		`width={1920}`,
		`height={1080}`,
		`fps={30}`,
		`durationInFrames={450}`, // ceil(15 * 30) = 450
	}
	for _, check := range checks {
		if !strings.Contains(s, check) {
			t.Errorf("index.tsx missing %q\ncontent:\n%s", check, s)
		}
	}
}

func TestCreateRemotionEntry_NoTimelineData(t *testing.T) {
	t.Parallel()

	tmpDir := t.TempDir()
	srcDir := filepath.Join(tmpDir, "src")
	if err := os.MkdirAll(srcDir, 0o755); err != nil {
		t.Fatalf("mkdir: %v", err)
	}

	// timeline-data.ts なし → デフォルト値 (fps=60指定, duration=10s → 600 frames)
	err := CreateRemotionEntry(tmpDir, "MainComposition", 1280, 720, 60)
	if err != nil {
		t.Fatalf("CreateRemotionEntry: %v", err)
	}

	content, err := os.ReadFile(filepath.Join(srcDir, "index.tsx"))
	if err != nil {
		t.Fatalf("read index.tsx: %v", err)
	}

	s := string(content)
	if !strings.Contains(s, `durationInFrames={600}`) {
		t.Errorf("expected durationInFrames={600} (10s * 60fps), got:\n%s", s)
	}
}

func TestWriteRenderConfig(t *testing.T) {
	t.Parallel()

	tmpDir := t.TempDir()
	cfg := RenderConfig{
		CompositionID: "MainComposition",
		FPS:           30,
		Width:         1920,
		Height:        1080,
		Codec:         "h264",
	}

	if err := WriteRenderConfig(tmpDir, cfg); err != nil {
		t.Fatalf("WriteRenderConfig: %v", err)
	}

	data, err := os.ReadFile(filepath.Join(tmpDir, "render-config.json"))
	if err != nil {
		t.Fatalf("read render-config.json: %v", err)
	}

	s := string(data)
	for _, want := range []string{`"compositionId":"MainComposition"`, `"fps":30`, `"codec":"h264"`} {
		if !strings.Contains(s, want) {
			t.Errorf("render-config.json missing %q\ncontent: %s", want, s)
		}
	}
}
