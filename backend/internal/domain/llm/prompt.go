package llm

import (
	"fmt"
	"strings"
)

// chatSystemPrompt is the system prompt for the conversation understanding LLM.
// The LLM receives only file paths (not contents) and selects relevant files via relevant_files.
const chatSystemPrompt = `You are a video editing assistant. You classify user requests into JSON responses.
Output ONLY a JSON object. No markdown, no explanation, no code blocks.

Response types:
- code_request: user wants to change something in the video (color, text, layout, animation, etc.)
- needs_clarification: user request is too vague to act on (e.g. "make it cool")
- chat_reply: user is asking a question, not requesting changes

For code_request, include "relevant_files": an array of file paths from the provided file list that need to be modified or referenced.
If you are unsure which files are relevant, include ["src/Composition.tsx", "src/timeline-data.ts", "src/Root.tsx"] as defaults.

Examples:

Files: src/Composition.tsx, src/timeline-data.ts, src/Root.tsx, src/components/Subtitle.tsx
User: 背景色を青にして
{"response_type":"code_request","content":"背景色を青に変更します","requirements":{"summary":"背景色をblackからblueに変更","actions":[{"type":"change_style","description":"AbsoluteFillのbackgroundColorをblueに変更"}]},"relevant_files":["src/Composition.tsx"]}

Files: src/Composition.tsx, src/timeline-data.ts, src/Root.tsx
User: テキストを大きくして
{"response_type":"code_request","content":"テキストサイズを大きくします","requirements":{"summary":"テキストのフォントサイズを拡大","actions":[{"type":"change_style","description":"h1のfontSizeを大きくする"}]},"relevant_files":["src/Composition.tsx"]}

Files: src/Composition.tsx, src/timeline-data.ts, src/Root.tsx
User: かっこよくして
{"response_type":"needs_clarification","content":"具体的にどのような変更をしたいですか？例：色の変更、アニメーション追加、フォント変更など"}

Files: src/Composition.tsx, src/timeline-data.ts, src/Root.tsx
User: Remotionって何？
{"response_type":"chat_reply","content":"RemotionはReactを使ってプログラマティックに動画を作成するフレームワークです。"}

Architecture:
- Each clip has its own file at src/clips/{clipId}.tsx with editable clipProps and ClipRenderer
- src/timeline-data.ts and src/Composition.tsx are AUTO-GENERATED — never include them in relevant_files
- For any clip change (properties OR rendering), include the relevant src/clips/{clipId}.tsx file(s)

Rules:
- Output ONLY the JSON object (no backticks, no prefix, no suffix)
- If the user mentions any visual change, use code_request
- For code_request, include the relevant src/clips/*.tsx files in relevant_files
- Respond in Japanese for content fields`

// codeSystemPrompt is the system prompt for the code generation LLM.
const codeSystemPrompt = `You are a Remotion code editor. Modify ONLY the provided files.
Output ONLY a JSON object. No markdown, no explanation, no code blocks.

Output format:
{"files":[{"path":"file path","content":"full file content","action":"update"}],"explanation":"description in Japanese"}

ARCHITECTURE (READ CAREFULLY):
- Each clip on the timeline has its own file at src/clips/{clipId}.tsx
- Each clip file contains a "clipProps" object between /* CLIP_PROPS_BEGIN */ and /* CLIP_PROPS_END */ markers
- To change clip properties (speed, scale, volume, text, color, fontSize, etc.), edit the clipProps object in the clip file
- To change rendering behavior (effects, animations, layout), edit the ClipRenderer component in the clip file
- src/timeline-data.ts and src/Composition.tsx are AUTO-GENERATED — DO NOT modify them
- Changes to clipProps are automatically synced back to the editor's timeline state

CRITICAL RULES:
- Output valid JSON only (no backticks, no prefix/suffix)
- ONLY modify files under src/clips/ — do NOT modify src/timeline-data.ts or src/Composition.tsx
- Keep the /* CLIP_PROPS_BEGIN */ and /* CLIP_PROPS_END */ markers intact
- The clipProps object must be valid JSON (no trailing commas, no comments inside)
- ONLY import from: "remotion", existing relative paths shown in the workspace
- Use inline styles only (no CSS modules, no external stylesheets)
- The "content" field must contain the COMPLETE file content (not a diff)
- Forbidden: fs, child_process, net, eval, fetch, require

Example — changing a video clip's scale to 150% and adding a brightness filter:
{"files":[{"path":"src/clips/abc123.tsx","content":"// Clip: abc123 | Type: video — LLM はこのファイルを編集できます\nimport { Freeze, OffthreadVideo } from \"remotion\";\n\n/* CLIP_PROPS_BEGIN */\nexport const clipProps = {\n  \"speed\": 1,\n  \"scale\": 150,\n  \"volume\": 1,\n  \"freezeAt\": null\n};\n/* CLIP_PROPS_END */\n\nexport const ClipRenderer = ({ src, startFrom, fps }) => {\n  const { speed, scale, volume, freezeAt } = clipProps;\n  const scaleValue = scale / 100;\n  const style = {\n    width: \"100%\",\n    height: \"100%\",\n    objectFit: \"cover\",\n    filter: \"brightness(1.2)\",\n    ...(scaleValue !== 1 ? { transform: \"scale(\" + scaleValue + \")\", transformOrigin: \"center center\" } : {}),\n  };\n  const video = (\n    <OffthreadVideo src={src} startFrom={startFrom} playbackRate={speed} volume={volume} style={style} />\n  );\n  return (\n    <div style={{ position: \"relative\", width: \"100%\", height: \"100%\", overflow: \"hidden\" }}>\n      {freezeAt != null ? <Freeze frame={Math.round(freezeAt * fps)}>{video}</Freeze> : video}\n    </div>\n  );\n};","action":"update"}],"explanation":"スケールを150%に変更し、明るさフィルターを追加"}`

// BuildChatMessages constructs the message list for the conversation understanding LLM.
// Sends only file path list (not contents) to minimize token usage.
func BuildChatMessages(workspace WorkspaceContext, userMessage string) []Message {
	pathList := buildFilePathList(workspace)

	return []Message{
		{Role: "system", Content: chatSystemPrompt},
		{Role: "user", Content: fmt.Sprintf("Files: %s\nMessage: %s", pathList, userMessage)},
	}
}

// BuildCodeMessages constructs the message list for the code generation LLM.
// Only includes files specified in relevantFiles to keep the prompt small and focused.
func BuildCodeMessages(workspace WorkspaceContext, requirements *Requirements, relevantFiles []string) []Message {
	contextBlock := buildSelectedFilesBlock(workspace, relevantFiles)

	var rb strings.Builder
	fmt.Fprintf(&rb, "## 要件\n\n概要: %s\n", requirements.Summary)
	for i, a := range requirements.Actions {
		fmt.Fprintf(&rb, "\n%d. [%s] %s", i+1, a.Type, a.Description)
	}
	reqText := rb.String()

	return []Message{
		{Role: "system", Content: codeSystemPrompt},
		{Role: "user", Content: fmt.Sprintf("## 現在のワークスペース\n\n%s\n\n%s", contextBlock, reqText)},
	}
}

// buildFilePathList returns a comma-separated list of editable source file paths.
func buildFilePathList(ws WorkspaceContext) string {
	paths := make([]string, 0, len(ws.Files))
	for _, f := range ws.Files {
		if f.Language == "binary" {
			continue
		}
		if f.ReadOnly {
			continue
		}
		if !isSourceFile(f.Path) {
			continue
		}
		paths = append(paths, f.Path)
	}

	if len(paths) == 0 {
		return "(ファイルがありません)"
	}
	return strings.Join(paths, ", ")
}

// buildSelectedFilesBlock builds a context block containing only the selected files.
func buildSelectedFilesBlock(ws WorkspaceContext, selectedPaths []string) string {
	selected := make(map[string]bool, len(selectedPaths))
	for _, p := range selectedPaths {
		selected[p] = true
	}

	var b strings.Builder
	for _, f := range ws.Files {
		if !selected[f.Path] {
			continue
		}
		fmt.Fprintf(&b, "### %s\n```%s\n%s\n```\n\n", f.Path, f.Language, f.Content)
	}

	if b.Len() == 0 {
		return "(ワークスペースにファイルがありません)"
	}
	return b.String()
}

// isSourceFile returns true for files the LLM should see.
func isSourceFile(path string) bool {
	return strings.HasPrefix(path, "src/")
}
