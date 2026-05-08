package renderworker

import (
	"encoding/json"
	"fmt"
	"math"
	"os"
	"path/filepath"
	"regexp"
	"strings"
)

const (
	dataBegin = "/* TIMELINE_DATA_BEGIN */"
	dataEnd   = "/* TIMELINE_DATA_END */"
)

type timelinePayload struct {
	FPS   float64        `json:"fps"`
	Clips []timelineClip `json:"clips"`
}

type timelineClip struct {
	Start    float64 `json:"start"`
	Duration float64 `json:"duration"`
}

// parseTimelineMeta extracts fps and total duration from timeline-data.ts.
func parseTimelineMeta(inputDir string) (fps int, totalDurationSec float64) {
	tdPath := filepath.Join(inputDir, "src", "timeline-data.ts")
	content, err := os.ReadFile(tdPath)
	if err != nil {
		return 30, 10
	}

	s := string(content)
	beginIdx := strings.Index(s, dataBegin)
	endIdx := strings.Index(s, dataEnd)
	if beginIdx < 0 || endIdx < 0 || endIdx <= beginIdx {
		return 30, 10
	}

	inner := s[beginIdx+len(dataBegin) : endIdx]
	eqIdx := strings.Index(inner, "= ")
	if eqIdx < 0 {
		return 30, 10
	}

	jsonStr := strings.TrimSpace(inner[eqIdx+2:])
	// Remove trailing semicolon
	jsonStr = regexp.MustCompile(`;\s*$`).ReplaceAllString(jsonStr, "")

	var payload timelinePayload
	if err := json.Unmarshal([]byte(jsonStr), &payload); err != nil {
		return 30, 10
	}

	fpsVal := 30
	if payload.FPS > 0 {
		fpsVal = int(payload.FPS)
	}

	maxEnd := 0.0
	for _, c := range payload.Clips {
		end := c.Start + c.Duration
		if end > maxEnd {
			maxEnd = end
		}
	}
	if maxEnd <= 0 {
		maxEnd = 10
	}

	return fpsVal, maxEnd
}

// CreateRemotionEntry generates src/index.tsx for Remotion SSR.
//
// timeline-data.ts には編集時の fps と全クリップ範囲（duration）が埋め込まれて
// いる。レンダリングに使う fps は ユーザーがエクスポート時に選んだ値
// （引数 fps）を採用するため、parseTimelineMeta の fps は捨てて duration だけ
// 使う。fps が編集時と異なる値で出力される場合でも duration が秒単位なら
// totalFrames = duration * 出力 fps で正しい長さが得られる。
func CreateRemotionEntry(inputDir, compositionID string, width, height, fps int) error {
	_, totalDuration := parseTimelineMeta(inputDir)
	totalFrames := int(math.Max(math.Ceil(totalDuration*float64(fps)), 1))

	entry := fmt.Sprintf(`import { registerRoot } from "remotion";
import { Composition } from "remotion";
import { MainComposition } from "./Composition";

const RemotionRoot: React.FC = () => {
  return (
    <Composition
      id="%s"
      component={MainComposition}
      durationInFrames={%d}
      fps={%d}
      width={%d}
      height={%d}
    />
  );
};

registerRoot(RemotionRoot);
`, compositionID, totalFrames, fps, width, height)

	entryPath := filepath.Join(inputDir, "src", "index.tsx")
	return os.WriteFile(entryPath, []byte(entry), 0o644)
}

// RenderConfig is written to render-config.json for the sandbox to read.
type RenderConfig struct {
	CompositionID string `json:"compositionId"`
	FPS           int    `json:"fps"`
	Width         int    `json:"width"`
	Height        int    `json:"height"`
	Codec         string `json:"codec"`
}

// WriteRenderConfig writes render-config.json into inputDir.
func WriteRenderConfig(inputDir string, cfg RenderConfig) error {
	data, err := json.Marshal(cfg)
	if err != nil {
		return fmt.Errorf("marshal render config: %w", err)
	}
	return os.WriteFile(filepath.Join(inputDir, "render-config.json"), data, 0o644)
}
