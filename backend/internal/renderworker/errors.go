package renderworker

import (
	"encoding/json"
	"fmt"
	"regexp"
	"strings"
)

// Error codes following the Go backend convention: ERR_{CLASS}_{DETAIL}
const (
	ErrPermanentBundle      = "ERR_PERMANENT_BUNDLE"
	ErrPermanentComposition = "ERR_PERMANENT_COMPOSITION"
	ErrPermanentManifest    = "ERR_PERMANENT_MANIFEST"
	ErrPermanentArtifact    = "ERR_PERMANENT_ARTIFACT"

	ErrTransientNetwork   = "ERR_TRANSIENT_NETWORK"
	ErrTransientRender    = "ERR_TRANSIENT_RENDER"
	ErrTransientContainer = "ERR_TRANSIENT_CONTAINER"

	ErrResourceDisk    = "ERR_RESOURCE_DISK"
	ErrResourceMemory  = "ERR_RESOURCE_MEMORY"
	ErrResourceTimeout = "ERR_RESOURCE_TIMEOUT"
)

// IsPermanent returns true if the error code indicates a non-retryable error.
func IsPermanent(code string) bool {
	return strings.HasPrefix(code, "ERR_PERMANENT_")
}

// ClassifiedError is a classified error from sandbox execution.
type ClassifiedError struct {
	Code    string
	Message string
}

type sandboxErrorOutput struct {
	Error   bool   `json:"error"`
	Message string `json:"message"`
}

// ClassifyContainerError determines the error code from exit code and stderr.
func ClassifyContainerError(exitCode int, stderr string) ClassifiedError {
	lower := strings.ToLower(stderr)

	// OOM kill (SIGKILL = exit 137)
	if exitCode == 137 || strings.Contains(lower, "out of memory") {
		return ClassifiedError{Code: ErrResourceMemory, Message: "Container killed: out of memory"}
	}

	// Try to parse structured error output
	var parsed sandboxErrorOutput
	if err := json.Unmarshal([]byte(strings.TrimSpace(stderr)), &parsed); err == nil && parsed.Error {
		msg := parsed.Message

		switch {
		case containsAny(msg, "bundle", "webpack", "Module not found", "SyntaxError"):
			return ClassifiedError{Code: ErrPermanentBundle, Message: msg}
		case containsAny(msg, "composition", "No composition"):
			return ClassifiedError{Code: ErrPermanentComposition, Message: msg}
		case containsAny(msg, "manifest", "render-config"):
			return ClassifiedError{Code: ErrPermanentManifest, Message: msg}
		case containsAny(msg, "ENOSPC", "no space"):
			return ClassifiedError{Code: ErrResourceDisk, Message: msg}
		default:
			return ClassifiedError{Code: ErrTransientRender, Message: msg}
		}
	}

	// Fallback
	truncated := stderr
	if len(truncated) > 2000 {
		truncated = truncated[:2000] + "..."
	}
	return ClassifiedError{
		Code:    ErrTransientRender,
		Message: fmt.Sprintf("Container exited with code %d: %s", exitCode, truncated),
	}
}

var (
	absPathRe  = regexp.MustCompile(`/(?:tmp|app|home|var|etc|input|output)/[\w./-]+`)
	urlRe      = regexp.MustCompile(`https?://[\w.-]+(?::\d+)?(?:/[\w./?&=%+-]*)?`)
	tokenRe    = regexp.MustCompile(`[A-Za-z0-9+/]{40,}`)
	secretKVRe = regexp.MustCompile(`(?i)(?:KEY|SECRET|TOKEN|PASSWORD|CREDENTIAL)[\s=:]+\S+`)
)

// SanitizeLogForUser masks internal paths, URLs, and potential secrets.
func SanitizeLogForUser(raw string) string {
	s := absPathRe.ReplaceAllString(raw, "[path]")
	s = urlRe.ReplaceAllString(s, "[url]")
	s = tokenRe.ReplaceAllString(s, "[redacted]")
	s = secretKVRe.ReplaceAllString(s, "[redacted]")
	return s
}

func containsAny(s string, substrs ...string) bool {
	lower := strings.ToLower(s)
	for _, sub := range substrs {
		if strings.Contains(lower, strings.ToLower(sub)) {
			return true
		}
	}
	return false
}
