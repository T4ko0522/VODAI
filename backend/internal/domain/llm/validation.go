package llm

import (
	"encoding/json"
	"fmt"
	"regexp"
	"strings"
)

// bannedImports lists patterns that must not appear in generated Remotion code.
var bannedImports = []string{
	"fs",
	"child_process",
	"net",
	"dgram",
	"cluster",
	"worker_threads",
}

// bannedAPIPatterns lists dangerous API calls that must not appear in generated code.
// 適用前にコメント (// ... と /* ... */) を {@link stripComments} で除去するため、
// パターン側はコメント検出を行わず単純な単語境界マッチに統一する。
var bannedAPIPatterns = []*regexp.Regexp{
	regexp.MustCompile(`\beval\s*\(`),
	regexp.MustCompile(`\bnew\s+Function\s*\(`),
	regexp.MustCompile(`\bfetch\s*\(`),
	regexp.MustCompile(`\bXMLHttpRequest\b`),
	regexp.MustCompile(`\bimportScripts\s*\(`),
}

// blockCommentPattern は /* ... */ のブロックコメント全体を貪欲に
// マッチさせる（複数行対応のため (?s) で . が改行にもマッチ）。
var blockCommentPattern = regexp.MustCompile(`(?s)/\*.*?\*/`)

// lineCommentPattern は //... 改行直前までをマッチさせる。改行は残す。
var lineCommentPattern = regexp.MustCompile(`//[^\n]*`)

// stripComments はコード文字列から JS/TS のコメントを取り除く。
// 文字列リテラル内の / も削除されうるが、
//   - 文字列内に "eval(" 等が裸で書かれることは禁止 API の意図上問題ない
//   - 静的検出の目的では多少の偽陽性より偽陰性のほうが危険
//
// であるため、シンプルな実装で許容する。
func stripComments(s string) string {
	s = blockCommentPattern.ReplaceAllString(s, "")
	s = lineCommentPattern.ReplaceAllString(s, "")
	return s
}

var importPattern = regexp.MustCompile(`(?:import\s+.*from\s+['"]([^'"]+)['"]|require\s*\(\s*['"]([^'"]+)['"]\s*\))`)

// extractJSON attempts to find a JSON object in the raw string.
// LLMs sometimes wrap JSON in markdown code blocks like ```json ... ```.
func extractJSON(raw string) string {
	trimmed := strings.TrimSpace(raw)

	// Already valid JSON start
	if strings.HasPrefix(trimmed, "{") {
		return trimmed
	}

	// Extract from markdown code block: ```json\n{...}\n``` or ```\n{...}\n```
	start := strings.Index(trimmed, "{")
	if start == -1 {
		return trimmed
	}

	// Find the last closing brace
	end := strings.LastIndex(trimmed, "}")
	if end == -1 || end < start {
		return trimmed
	}

	return trimmed[start : end+1]
}

// ValidateCodeResponse checks that a raw JSON string is a valid CodeResponse
// and that generated code does not contain banned imports or APIs.
func ValidateCodeResponse(raw string) (*CodeResponse, error) {
	cleaned := extractJSON(raw)
	var resp CodeResponse
	if err := json.Unmarshal([]byte(cleaned), &resp); err != nil {
		return nil, fmt.Errorf("parse code response: %w", err)
	}

	if len(resp.Files) == 0 {
		return nil, fmt.Errorf("code response contains no files")
	}

	for i, f := range resp.Files {
		if f.Path == "" {
			return nil, fmt.Errorf("file[%d]: path is empty", i)
		}
		if f.Action != "create" && f.Action != "update" && f.Action != "delete" {
			return nil, fmt.Errorf("file[%d]: invalid action %q", i, f.Action)
		}
		if f.Action == "delete" {
			continue
		}
		if err := validateFileContent(f.Path, f.Content); err != nil {
			return nil, fmt.Errorf("file[%d] %q: %w", i, f.Path, err)
		}
	}

	return &resp, nil
}

// ValidateChatResponse checks that a raw JSON string is a valid ChatResponse.
func ValidateChatResponse(raw string) (*ChatResponse, error) {
	cleaned := extractJSON(raw)
	var resp ChatResponse
	if err := json.Unmarshal([]byte(cleaned), &resp); err != nil {
		return nil, fmt.Errorf("parse chat response: %w", err)
	}

	switch resp.ResponseType {
	case ResponseTypeChatReply, ResponseTypeNeedsClarification:
		if resp.Content == "" {
			return nil, fmt.Errorf("content is empty for response_type %q", resp.ResponseType)
		}
	case ResponseTypeCodeRequest:
		if resp.Requirements == nil {
			return nil, fmt.Errorf("requirements is required for code_request")
		}
		if resp.Requirements.Summary == "" {
			return nil, fmt.Errorf("requirements.summary is empty")
		}
		for i, path := range resp.RelevantFiles {
			if strings.Contains(path, "..") {
				return nil, fmt.Errorf("relevant_files[%d]: path traversal detected %q", i, path)
			}
			if !strings.HasPrefix(path, "src/") {
				return nil, fmt.Errorf("relevant_files[%d]: must start with src/ but got %q", i, path)
			}
		}
	default:
		return nil, fmt.Errorf("unknown response_type %q", resp.ResponseType)
	}

	return &resp, nil
}

func validateFileContent(path, content string) error {
	matches := importPattern.FindAllStringSubmatch(content, -1)
	for _, m := range matches {
		mod := m[1]
		if mod == "" {
			mod = m[2]
		}
		for _, banned := range bannedImports {
			if mod == banned || strings.HasPrefix(mod, banned+"/") {
				return fmt.Errorf("banned import %q", mod)
			}
		}
	}

	stripped := stripComments(content)
	for _, pattern := range bannedAPIPatterns {
		if pattern.MatchString(stripped) {
			return fmt.Errorf("banned API call detected by %s in %s", pattern.String(), path)
		}
	}

	return nil
}
