package renderworker

import "fmt"

// RenderJobInput is the expected JSON structure inside render_jobs.input for type='render'.
//
// OutputKey は Frontend から渡されない（jobId 採番が Go 側責務のため）。
// 互換のため JSON に存在すれば受けるが、空ならジョブコンテキストから合成する。
type RenderJobInput struct {
	ArtifactID          string `json:"artifact_id"`
	ArtifactManifestKey string `json:"artifact_manifest_key"`
	CompositionID       string `json:"composition_id"`
	FPS                 int    `json:"fps"`
	Width               int    `json:"width"`
	Height              int    `json:"height"`
	Codec               string `json:"codec"`
	OutputKey           string `json:"output_key,omitempty"`
}

// ResolveOutputKey は output_key を返す。Frontend から渡された値があれば
// それを使い、なければ userId/projectId/jobId から合成する。
func (i RenderJobInput) ResolveOutputKey(userID, projectID, jobID string) string {
	if i.OutputKey != "" {
		return i.OutputKey
	}
	return fmt.Sprintf("renders/%s/%s/%s/output.mp4", userID, projectID, jobID)
}
