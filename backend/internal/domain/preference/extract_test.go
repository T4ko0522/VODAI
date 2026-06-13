package preference

import (
	"strings"
	"testing"
)

func TestBuildExtractionMessages(t *testing.T) {
	t.Parallel()

	messages := BuildExtractionMessages([]TranscriptMessage{
		{Role: "user", Content: "テロップは白で"},
		{Role: "assistant", Content: "白にします"},
	})

	if len(messages) != 2 {
		t.Fatalf("messages length: got %d, want 2", len(messages))
	}
	if messages[0].Role != "system" {
		t.Errorf("system role: got %s", messages[0].Role)
	}
	if messages[1].Role != "user" {
		t.Errorf("user role: got %s", messages[1].Role)
	}
	for _, want := range []string{"subtitle", "color", "tempo", "audio", "layout", "general"} {
		if !strings.Contains(messages[0].Content, want) {
			t.Errorf("system prompt must contain category %q", want)
		}
	}
	for _, want := range []string{"password", "API keys", "personal information"} {
		if !strings.Contains(messages[0].Content, want) {
			t.Errorf("system prompt must contain sensitive guard %q", want)
		}
	}
}

func TestParseExtractionValidJSON(t *testing.T) {
	t.Parallel()

	got, err := ParseExtraction(`{"preferences":[{"key":"subtitle.font_family","title":" Noto Sans JP を好む ","content":"テロップに\nNoto Sans JP","value":{"value":"Noto Sans JP"},"tags":["テロップ"],"confidence":0.8}]}`)
	if err != nil {
		t.Fatalf("ParseExtraction returned error: %v", err)
	}
	if len(got) != 1 {
		t.Fatalf("preferences length: got %d, want 1", len(got))
	}
	if got[0].Title != "Noto Sans JP を好む" {
		t.Errorf("title: got %q", got[0].Title)
	}
	if got[0].Content != "テロップに Noto Sans JP" {
		t.Errorf("content: got %q", got[0].Content)
	}
}

func TestParseExtractionCodeFence(t *testing.T) {
	t.Parallel()

	raw := "```json\n" + `{"preferences":[{"key":"color.tone","title":"暗い色調を好む","content":"暗めの配色を希望している","value":{"value":"dark"},"tags":["配色"],"confidence":1.0}]}` + "\n```"
	got, err := ParseExtraction(raw)
	if err != nil {
		t.Fatalf("ParseExtraction returned error: %v", err)
	}
	if len(got) != 1 {
		t.Fatalf("preferences length: got %d, want 1", len(got))
	}
	if got[0].Key != "color.tone" {
		t.Errorf("key: got %q", got[0].Key)
	}
}

func TestParseExtractionSkipsInvalidItems(t *testing.T) {
	t.Parallel()

	longContent := strings.Repeat("あ", 1001)
	raw := `{"preferences":[` +
		`{"key":"","title":"空 key","content":"x","confidence":0.5},` +
		`{"key":"secret.token","title":"禁止 prefix","content":"x","confidence":0.5},` +
		`{"key":"tempo.pace","title":"confidence 不正","content":"x","confidence":1.5},` +
		`{"key":"audio.bgm_volume","title":"長すぎる","content":"` + longContent + `","confidence":0.5},` +
		`{"key":"layout.aspect_ratio","title":"横長を好む","content":"16:9 がよい","confidence":0.7}` +
		`]}`

	got, err := ParseExtraction(raw)
	if err != nil {
		t.Fatalf("ParseExtraction returned error: %v", err)
	}
	if len(got) != 1 {
		t.Fatalf("preferences length: got %d, want 1", len(got))
	}
	if got[0].Key != "layout.aspect_ratio" {
		t.Errorf("key: got %q", got[0].Key)
	}
}

func TestParseExtractionBrokenJSON(t *testing.T) {
	t.Parallel()

	if _, err := ParseExtraction(`{"preferences":[`); err == nil {
		t.Fatal("ParseExtraction must fail for broken JSON")
	}
}

func TestParseExtractionEmptyPreferences(t *testing.T) {
	t.Parallel()

	got, err := ParseExtraction(`{"preferences":[]}`)
	if err != nil {
		t.Fatalf("ParseExtraction returned error: %v", err)
	}
	if len(got) != 0 {
		t.Fatalf("preferences length: got %d, want 0", len(got))
	}
}

func TestParseExtractionNormalizesTags(t *testing.T) {
	t.Parallel()

	got, err := ParseExtraction(`{"preferences":[{"key":"general.style","title":"映画風を好む","content":" cinematic ","tags":[" 映画 ","","映画","テンポ\n速め"],"confidence":0.6}]}`)
	if err != nil {
		t.Fatalf("ParseExtraction returned error: %v", err)
	}
	if len(got) != 1 {
		t.Fatalf("preferences length: got %d, want 1", len(got))
	}
	want := []string{"映画", "テンポ 速め"}
	if len(got[0].Tags) != len(want) {
		t.Fatalf("tags length: got %d, want %d", len(got[0].Tags), len(want))
	}
	for i := range want {
		if got[0].Tags[i] != want[i] {
			t.Errorf("tag %d: got %q, want %q", i, got[0].Tags[i], want[i])
		}
	}
}
