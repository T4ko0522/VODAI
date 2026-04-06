package renderworker

// RenderJobInput is the expected JSON structure inside render_jobs.input for type='render'.
type RenderJobInput struct {
	ArtifactID          string `json:"artifact_id"`
	ArtifactManifestKey string `json:"artifact_manifest_key"`
	CompositionID       string `json:"composition_id"`
	FPS                 int    `json:"fps"`
	Width               int    `json:"width"`
	Height              int    `json:"height"`
	Codec               string `json:"codec"`
	OutputKey           string `json:"output_key"`
}
