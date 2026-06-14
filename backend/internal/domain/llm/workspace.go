package llm

// WorkspaceContext represents the current editor state sent from the frontend.
type WorkspaceContext struct {
	Files []WorkspaceFile `json:"files"`
}

// WorkspaceFile is a single file in the editor workspace.
type WorkspaceFile struct {
	Path     string `json:"path"`
	Content  string `json:"content"`
	Language string `json:"language"`
	ReadOnly bool   `json:"read_only,omitempty"`
}

// ChatRequest is the payload sent by the frontend to start a chat interaction.
// Preferences is populated server-side by the worker (never by the frontend).
type ChatRequest struct {
	UserMessage string              `json:"user_message"`
	Workspace   WorkspaceContext    `json:"workspace"`
	ProjectID   string              `json:"project_id"`
	UserID      string              `json:"user_id"`
	Preferences []PreferenceContext `json:"preferences,omitempty"`
}

// PreferenceContext is one stored editing preference injected into the chat
// understanding prompt, ordered by decayed weight (highest first).
type PreferenceContext struct {
	Title           string  `json:"title"`
	Content         string  `json:"content"`
	EffectiveWeight float64 `json:"effective_weight"`
}
