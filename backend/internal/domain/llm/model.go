// Package llm defines domain types for LLM interactions.
package llm

// Role selects which LLM backend to use.
type Role string

const (
	RoleChat Role = "chat" // Conversation understanding (Gemma / Gemini)
	RoleCode Role = "code" // Code generation (Gemini)
)

// Message represents a single message in a chat completion request.
type Message struct {
	Role    string `json:"role"` // "system", "user", "assistant"
	Content string `json:"content"`
}

// ResponseType classifies the conversation understanding LLM output.
type ResponseType string

const (
	ResponseTypeChatReply          ResponseType = "chat_reply"
	ResponseTypeNeedsClarification ResponseType = "needs_clarification"
	ResponseTypeCodeRequest        ResponseType = "code_request"
)

// ChatResponse is the structured output from the conversation understanding LLM.
type ChatResponse struct {
	ResponseType  ResponseType  `json:"response_type"`
	Content       string        `json:"content"`
	Requirements  *Requirements `json:"requirements,omitempty"`
	RelevantFiles []string      `json:"relevant_files,omitempty"`
}

// Requirements describes what code changes are needed (only for code_request).
type Requirements struct {
	Summary string   `json:"summary"`
	Actions []Action `json:"actions"`
}

// Action is a single editing instruction extracted from user intent.
type Action struct {
	Type        string `json:"type"`
	Description string `json:"description"`
}

// CodeResponse is the structured output from the code generation LLM.
type CodeResponse struct {
	Files       []FileChange `json:"files"`
	Explanation string       `json:"explanation"`
}

// FileChange represents a single file operation in the generated code.
type FileChange struct {
	Path    string `json:"path"`
	Content string `json:"content"`
	Action  string `json:"action"` // "create", "update", "delete"
}

// StreamEvent represents a single chunk from a streaming LLM response.
type StreamEvent struct {
	Delta string
	Done  bool
}
