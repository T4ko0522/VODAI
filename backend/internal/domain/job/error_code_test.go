package job

import "testing"

func TestClassifyErrorCode(t *testing.T) {
	tests := []struct {
		code string
		want ErrorClass
	}{
		{code: "ERR_TRANSIENT_TIMEOUT", want: ErrorClassTransient},
		{code: "ERR_PERMANENT_INVALID_INPUT", want: ErrorClassPermanent},
		{code: "ERR_RESOURCE_OOM", want: ErrorClassResource},
		{code: "ERR_UNKNOWN", want: ErrorClassUnknown},
	}

	for _, tc := range tests {
		got := ClassifyErrorCode(tc.code)
		if got != tc.want {
			t.Fatalf("code=%s: got=%s want=%s", tc.code, got, tc.want)
		}
	}
}

func TestWorkerErrorCodesObeyPrefixConvention(t *testing.T) {
	tests := []struct {
		name string
		code string
		want ErrorClass
	}{
		{name: "StaleLock", code: StaleLockErrorCode, want: ErrorClassResource},
		{name: "CodegenLLM", code: CodegenLLMErrorCode, want: ErrorClassTransient},
		{name: "ChatLLM", code: ChatLLMErrorCode, want: ErrorClassTransient},
		{name: "ChatPersist", code: ChatPersistErrorCode, want: ErrorClassTransient},
		{name: "ChatDB", code: ChatDBErrorCode, want: ErrorClassTransient},
		{name: "ChatInput", code: ChatInputErrorCode, want: ErrorClassPermanent},
	}

	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			got := ClassifyErrorCode(tc.code)
			if got != tc.want {
				t.Fatalf("code=%s: got=%s want=%s", tc.code, got, tc.want)
			}
		})
	}
}
