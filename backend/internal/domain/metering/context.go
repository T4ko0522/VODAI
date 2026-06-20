package metering

import "context"

type subjectKey struct{}

// Subject identifies the user/project a usage event should be attributed to.
// It is threaded through context from the executor (which knows the job's
// user_id/project_id) down to the LLM client (which knows the token counts),
// so the client can record a complete usage_events row without taking user
// identity as a parameter.
type Subject struct {
	UserID    string
	ProjectID string
}

// WithSubject returns a context carrying the usage attribution subject.
func WithSubject(ctx context.Context, s Subject) context.Context {
	return context.WithValue(ctx, subjectKey{}, s)
}

// SubjectFromContext returns the subject stored by WithSubject, or the zero
// value when absent.
func SubjectFromContext(ctx context.Context) Subject {
	if s, ok := ctx.Value(subjectKey{}).(Subject); ok {
		return s
	}
	return Subject{}
}
