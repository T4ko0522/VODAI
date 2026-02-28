package job

import "fmt"

type Status string

const (
	StatusQueued          Status = "queued"
	StatusRunning         Status = "running"
	StatusUploading       Status = "uploading"
	StatusDone            Status = "done"
	StatusFailed          Status = "failed"
	StatusCancelRequested Status = "cancel_requested"
	StatusCancelled       Status = "cancelled"
	StatusDLQ             Status = "dlq"
)

var allowedTransitions = map[Status]map[Status]struct{}{
	StatusQueued: {
		StatusRunning:         {},
		StatusCancelRequested: {},
	},
	StatusRunning: {
		StatusUploading:       {},
		StatusFailed:          {},
		StatusDLQ:             {},
		StatusCancelRequested: {},
	},
	StatusUploading: {
		StatusDone:   {},
		StatusFailed: {},
		StatusDLQ:    {},
	},
	StatusCancelRequested: {
		StatusCancelled: {},
		StatusFailed:    {},
	},
	StatusFailed: {
		StatusQueued: {},
		StatusDLQ:    {},
	},
	StatusDLQ: {
		StatusQueued: {},
	},
	StatusDone:      {},
	StatusCancelled: {},
}

func CanTransition(from, to Status) bool {
	nexts, ok := allowedTransitions[from]
	if !ok {
		return false
	}
	_, ok = nexts[to]
	return ok
}

func ValidateTransition(from, to Status) error {
	if CanTransition(from, to) {
		return nil
	}
	return fmt.Errorf("invalid status transition: %s -> %s", from, to)
}
