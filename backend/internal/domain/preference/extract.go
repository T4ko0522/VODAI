// Package preference defines chat-to-preference extraction primitives.
package preference

import (
	"encoding/json"
	"fmt"
	"strings"

	"github.com/T4ko0522/VODAI/backend/internal/domain/llm"
)

// ExtractedPreference は LLM が返す嗜好候補 1 件。
type ExtractedPreference struct {
	Key        string          `json:"key"`
	Title      string          `json:"title"`
	Content    string          `json:"content"`
	Value      json.RawMessage `json:"value"`
	Tags       []string        `json:"tags"`
	Confidence float64         `json:"confidence"`
}

// TranscriptMessage は LLM 投入用の 1 メッセージ。
type TranscriptMessage struct {
	Role    string
	Content string
}

var allowedCategories = map[string]struct{}{
	"subtitle": {},
	"color":    {},
	"tempo":    {},
	"audio":    {},
	"layout":   {},
	"general":  {},
}

const extractionSystemPrompt = `You extract durable video editing preferences from chat transcripts.
Output ONLY a JSON object. No markdown, no explanation, no code blocks.

Allowed key categories and examples:
- subtitle: subtitle.font_family, subtitle.font_size, subtitle.color, subtitle.position_y, subtitle.stroke, subtitle.animation, subtitle.style
- color: color.palette, color.tone
- tempo: tempo.cut_duration, tempo.transition, tempo.pace, tempo.silence_threshold, tempo.filler_removal
- audio: audio.bgm_volume, audio.sfx_preference
- layout: layout.aspect_ratio, layout.safe_area
- general: general.style, general.language

Rules:
- key must use dot notation and start with one of: subtitle, color, tempo, audio, layout, general
- confidence must be a number from 0.0 to 1.0
- Do not extract passwords, API keys, personal information, account identifiers, secrets, or contact details
- Extract only stable editing preferences that can improve future video editing suggestions
- If there are no preferences, return {"preferences":[]}
- Output format: {"preferences":[{"key":"subtitle.font_family","title":"テロップのフォントは Noto Sans JP を好む","content":"ユーザーはテロップに Noto Sans JP を使う傾向がある","value":{"value":"Noto Sans JP"},"tags":["テロップ","フォント"],"confidence":0.8}]}`

// BuildExtractionMessages は抽出用の system + user メッセージを組み立てる。
func BuildExtractionMessages(transcript []TranscriptMessage) []llm.Message {
	var b strings.Builder
	b.WriteString("以下のチャット履歴から、ユーザーの動画編集嗜好だけを抽出してください。\n")
	b.WriteString("履歴:\n")
	for _, m := range transcript {
		role := strings.TrimSpace(m.Role)
		if role == "" {
			role = "unknown"
		}
		fmt.Fprintf(&b, "%s: %s\n", role, sanitizeText(m.Content))
	}

	return []llm.Message{
		{Role: "system", Content: extractionSystemPrompt},
		{Role: "user", Content: strings.TrimSpace(b.String())},
	}
}

// ParseExtraction は LLM 生出力をパース・検証する。
func ParseExtraction(raw string) ([]ExtractedPreference, error) {
	payload, err := extractJSONObject(raw)
	if err != nil {
		return nil, err
	}

	var decoded struct {
		Preferences []ExtractedPreference `json:"preferences"`
	}
	if err := json.Unmarshal([]byte(payload), &decoded); err != nil {
		return nil, fmt.Errorf("parse preference extraction JSON: %w", err)
	}

	out := make([]ExtractedPreference, 0, len(decoded.Preferences))
	for _, item := range decoded.Preferences {
		normalized, ok := normalizePreference(item)
		if !ok {
			continue
		}
		out = append(out, normalized)
	}
	return out, nil
}

func extractJSONObject(raw string) (string, error) {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" {
		return "", fmt.Errorf("extract preference JSON: empty output")
	}

	if strings.HasPrefix(trimmed, "```") {
		lines := strings.Split(trimmed, "\n")
		if len(lines) < 3 {
			return "", fmt.Errorf("extract preference JSON: malformed code fence")
		}
		if strings.HasPrefix(strings.TrimSpace(lines[len(lines)-1]), "```") {
			return strings.TrimSpace(strings.Join(lines[1:len(lines)-1], "\n")), nil
		}
	}

	start := strings.Index(trimmed, "{")
	end := strings.LastIndex(trimmed, "}")
	if start < 0 || end < start {
		return "", fmt.Errorf("extract preference JSON: object not found")
	}
	return trimmed[start : end+1], nil
}

func normalizePreference(item ExtractedPreference) (ExtractedPreference, bool) {
	item.Key = strings.TrimSpace(item.Key)
	if item.Key == "" {
		return ExtractedPreference{}, false
	}
	if !isAllowedKey(item.Key) {
		return ExtractedPreference{}, false
	}

	item.Title = sanitizeText(item.Title)
	if item.Title == "" {
		return ExtractedPreference{}, false
	}
	item.Content = sanitizeText(item.Content)
	if len([]rune(item.Content)) > 1000 {
		return ExtractedPreference{}, false
	}
	if item.Confidence < 0 || item.Confidence > 1 {
		return ExtractedPreference{}, false
	}
	item.Tags = normalizeTags(item.Tags)
	return item, true
}

func isAllowedKey(key string) bool {
	category, _, ok := strings.Cut(key, ".")
	if !ok {
		return false
	}
	_, ok = allowedCategories[category]
	return ok
}

func normalizeTags(tags []string) []string {
	out := make([]string, 0, len(tags))
	seen := make(map[string]struct{}, len(tags))
	for _, tag := range tags {
		tag = sanitizeText(tag)
		if tag == "" {
			continue
		}
		if _, ok := seen[tag]; ok {
			continue
		}
		seen[tag] = struct{}{}
		out = append(out, tag)
		if len(out) == 50 {
			break
		}
	}
	return out
}

func sanitizeText(s string) string {
	s = strings.ReplaceAll(s, "\r", " ")
	s = strings.ReplaceAll(s, "\n", " ")
	return strings.Join(strings.Fields(s), " ")
}
