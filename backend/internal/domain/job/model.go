package job

import (
	"encoding/json"
	"time"
)

type Type string

const (
	TypeRender     Type = "render"
	TypeTranscribe Type = "transcribe"
	TypePlan       Type = "plan"
	TypeCodegen    Type = "codegen"
)

type Job struct {
	ID          string
	UserID      string
	ProjectID   string
	Type        Type
	Status      Status
	Priority    int
	Attempt     int
	MaxAttempts int
	Input       json.RawMessage

	LockedBy *string
	LockedAt *time.Time

	StartedAt  *time.Time
	FinishedAt *time.Time

	Error     *string
	ErrorCode *string

	NextRunAt time.Time
	CreatedAt time.Time
	UpdatedAt time.Time
}
