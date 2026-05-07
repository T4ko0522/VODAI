package job

import (
	"encoding/json"
	"time"
)

type Type string

const (
	TypeRender            Type = "render"
	TypeAnalyze           Type = "analyze"
	TypePlan              Type = "plan"
	TypeCodegen           Type = "codegen"
	TypeChatUnderstanding Type = "chat_understanding"
)

type Job struct {
	ID          string          `json:"id"`
	UserID      string          `json:"user_id"`
	ProjectID   string          `json:"project_id"`
	Type        Type            `json:"type"`
	Status      Status          `json:"status"`
	Priority    int             `json:"priority"`
	Attempt     int             `json:"attempt"`
	MaxAttempts int             `json:"max_attempts"`
	Input       json.RawMessage `json:"input"`

	LockedBy *string    `json:"locked_by"`
	LockedAt *time.Time `json:"locked_at"`

	StartedAt  *time.Time `json:"started_at"`
	FinishedAt *time.Time `json:"finished_at"`

	Error     *string `json:"error"`
	ErrorCode *string `json:"error_code"`

	NextRunAt time.Time `json:"next_run_at"`
	CreatedAt time.Time `json:"created_at"`
	UpdatedAt time.Time `json:"updated_at"`
}
