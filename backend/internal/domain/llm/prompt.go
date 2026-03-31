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

Rules:
- Output ONLY the JSON object (no backticks, no prefix, no suffix)
- If the user mentions any visual change, use code_request
- For code_request, always include relevant_files (select from the provided file list)
- Respond in Japanese for content fields`

// codeSystemPrompt is the system prompt for the code generation LLM.
const codeSystemPrompt = `You are a Remotion code editor. Modify ONLY the provided files.
Output ONLY a JSON object. No markdown, no explanation, no code blocks.

Output format:
{"files":[{"path":"file path","content":"full file content","action":"update"}],"explanation":"description in Japanese"}

CRITICAL RULES:
- Output valid JSON only (no backticks, no prefix/suffix)
- ONLY import from: "remotion", "./timeline-data", existing relative paths shown in the workspace
- DO NOT invent new files or modules that are not in the workspace
- DO NOT add imports for files that do not exist (no ../style/*, no external packages)
- Use inline styles only (no CSS modules, no external stylesheets)
- Keep the existing code structure, just make the requested change
- The "content" field must contain the COMPLETE file content (not a diff)
- Forbidden: fs, child_process, net, eval, fetch, require

Example:
{"files":[{"path":"src/Composition.tsx","content":"import { AbsoluteFill } from 'remotion';\nexport const MainComposition = () => (\n  <AbsoluteFill style={{ backgroundColor: 'blue' }}>\n    <h1 style={{ color: 'white' }}>Hello</h1>\n  </AbsoluteFill>\n);","action":"update"}],"explanation":"背景色を青に変更"}`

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
