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
