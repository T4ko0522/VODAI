package llm_test

import (
	"strings"
	"testing"

	"github.com/T4ko0522/VODAI/backend/internal/domain/llm"
)

func TestBuildChatMessages(t *testing.T) {
	t.Parallel()

	ws := llm.WorkspaceContext{
		Files: []llm.WorkspaceFile{
			{Path: "src/Composition.tsx", Content: "export const Main = () => <div/>;", Language: "typescript"},
			{Path: "src/timeline-data.ts", Content: "export const timelineData = {};", Language: "typescript"},
			{Path: "package.json", Content: "{}", Language: "json", ReadOnly: true},
			{Path: "public/media/video.mp4", Content: "", Language: "binary"},
		},
	}

	msgs := llm.BuildChatMessages(ws, "字幕を追加して")

	if len(msgs) != 2 {
		t.Fatalf("expected 2 messages, got %d", len(msgs))
	}
	if msgs[0].Role != "system" {
		t.Errorf("expected system role, got %s", msgs[0].Role)
	}
	if msgs[1].Role != "user" {
		t.Errorf("expected user role, got %s", msgs[1].Role)
	}

	userContent := msgs[1].Content
	if !strings.Contains(userContent, "src/Composition.tsx") {
		t.Error("expected Composition.tsx in context")
	}
	if !strings.Contains(userContent, "src/timeline-data.ts") {
		t.Error("expected timeline-data.ts in context")
	}
	if strings.Contains(userContent, "package.json") {
		t.Error("read-only file should be excluded")
	}
	if strings.Contains(userContent, "video.mp4") {
		t.Error("binary file should be excluded")
	}
	if !strings.Contains(userContent, "字幕を追加して") {
		t.Error("expected user message in content")
	}
}

func TestBuildCodeMessages(t *testing.T) {
	t.Parallel()

	ws := llm.WorkspaceContext{
		Files: []llm.WorkspaceFile{
			{Path: "src/Composition.tsx", Content: "const Main = () => {};", Language: "typescript"},
		},
	}
	reqs := &llm.Requirements{
		Summary: "字幕追加",
		Actions: []llm.Action{
			{Type: "add_subtitle", Description: "冒頭3秒にテキスト追加"},
		},
	}

	msgs := llm.BuildCodeMessages(ws, reqs)

	if len(msgs) != 2 {
		t.Fatalf("expected 2 messages, got %d", len(msgs))
	}

	userContent := msgs[1].Content
	if !strings.Contains(userContent, "字幕追加") {
		t.Error("expected requirements summary")
	}
	if !strings.Contains(userContent, "add_subtitle") {
		t.Error("expected action type")
	}
	if !strings.Contains(userContent, "src/Composition.tsx") {
		t.Error("expected workspace file in context")
	}
}

func TestBuildChatMessagesEmptyWorkspace(t *testing.T) {
	t.Parallel()

	ws := llm.WorkspaceContext{Files: nil}
	msgs := llm.BuildChatMessages(ws, "テスト")

	if !strings.Contains(msgs[1].Content, "ファイルがありません") {
		t.Error("expected empty workspace message")
	}
}
