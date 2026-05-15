// Package job defines job domain models, transitions, and retry/error semantics.
package job

import "strings"

const (
	ErrorPrefixTransient = "ERR_TRANSIENT_"
	ErrorPrefixPermanent = "ERR_PERMANENT_"
	ErrorPrefixResource  = "ERR_RESOURCE_"
)

type ErrorClass string

const (
	ErrorClassTransient ErrorClass = "transient"
	ErrorClassPermanent ErrorClass = "permanent"
	ErrorClassResource  ErrorClass = "resource"
	ErrorClassUnknown   ErrorClass = "unknown"
)

// Worker error codes. Centralised here so that the cmd/worker binary, render
// workers, and any future consumers share a single source of truth. All codes
// follow the ERR_{CLASS}_{DETAIL} convention so ClassifyErrorCode can route
// them into the correct ErrorClass.
const (
	// Resource — runtime constraints (locks, OOM, disk, timeouts).
	StaleLockErrorCode = "ERR_RESOURCE_STALE_LOCK"

	// Transient — retryable; same input may succeed later.
	CodegenLLMErrorCode  = "ERR_TRANSIENT_CODEGEN_LLM"
	ChatLLMErrorCode     = "ERR_TRANSIENT_CHAT_LLM"
	ChatPersistErrorCode = "ERR_TRANSIENT_CHAT_PERSIST"
	ChatDBErrorCode      = "ERR_TRANSIENT_CHAT_DB"

	// Permanent — non-retryable; same input will always fail.
	ChatInputErrorCode = "ERR_PERMANENT_CHAT_INPUT"
)

func ClassifyErrorCode(code string) ErrorClass {
	switch {
	case strings.HasPrefix(code, ErrorPrefixTransient):
		return ErrorClassTransient
	case strings.HasPrefix(code, ErrorPrefixPermanent):
		return ErrorClassPermanent
	case strings.HasPrefix(code, ErrorPrefixResource):
		return ErrorClassResource
	default:
		return ErrorClassUnknown
	}
}
