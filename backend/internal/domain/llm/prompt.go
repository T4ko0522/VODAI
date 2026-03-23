package llm

import (
	"fmt"
	"strings"
)

// chatSystemPrompt is the system prompt for the conversation understanding LLM.
const chatSystemPrompt = `You are a video editing assistant. You classify user requests into JSON responses.
Output ONLY a JSON object. No markdown, no explanation, no code blocks.

Response types:
- code_request: user wants to change something in the video (color, text, layout, animation, etc.)
- needs_clarification: user request is too vague to act on (e.g. "make it cool")
- chat_reply: user is asking a question, not requesting changes

Examples:

User: 背景色を青にして
{"response_type":"code_request","content":"背景色を青に変更します","requirements":{"summary":"背景色をblackからblueに変更","actions":[{"type":"change_style","description":"AbsoluteFillのbackgroundColorをblueに変更"}]}}

User: テキストを大きくして
{"response_type":"code_request","content":"テキストサイズを大きくします","requirements":{"summary":"テキストのフォントサイズを拡大","actions":[{"type":"change_style","description":"h1のfontSizeを大きくする"}]}}

User: かっこよくして
{"response_type":"needs_clarification","content":"具体的にどのような変更をしたいですか？例：色の変更、アニメーション追加、フォント変更など"}

User: Remotionって何？
{"response_type":"chat_reply","content":"RemotionはReactを使ってプログラマティックに動画を作成するフレームワークです。"}

Rules:
- Output ONLY the JSON object (no backticks, no prefix, no suffix)
- If the user mentions any visual change, use code_request
- Respond in Japanese for content fields`

// codeSystemPrompt is the system prompt for the code generation LLM.
const codeSystemPrompt = `あなたはRemotionコード生成の専門家です。
要件に基づいてRemotion (React) のコードを生成・修正してください。

重要: 出力はJSONオブジェクトのみです。マークダウン、コードブロック、説明文は一切含めないでください。

出力形式:
{"files":[{"path":"ファイルパス","content":"ファイル内容","action":"create|update|delete"}],"explanation":"変更内容の説明"}

ルール:
- JSONオブジェクトだけを出力する（前後に何も付けない）
- バッククォートで囲まない
- Remotion の API を使用する（AbsoluteFill, Sequence, useCurrentFrame 等）
- 禁止: fs, child_process, net, eval, fetch, require 等の危険なAPI
- timeline-data.ts の TIMELINE_DATA_BEGIN/END マーカーを壊さない
- 既存のコード構造・命名を尊重する
- 日本語でexplanationを書く`

// BuildChatMessages constructs the message list for the conversation understanding LLM.
func BuildChatMessages(workspace WorkspaceContext, userMessage string) []Message {
	contextBlock := buildWorkspaceBlock(workspace)

	return []Message{
		{Role: "system", Content: chatSystemPrompt},
		{Role: "user", Content: fmt.Sprintf("## 現在のワークスペース\n\n%s\n\n## ユーザー指示\n\n%s", contextBlock, userMessage)},
	}
}

// BuildCodeMessages constructs the message list for the code generation LLM.
func BuildCodeMessages(workspace WorkspaceContext, requirements *Requirements) []Message {
	contextBlock := buildWorkspaceBlock(workspace)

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

// buildWorkspaceBlock formats workspace files into a prompt-friendly text block.
// Only includes editable source files; skips binaries and read-only config.
func buildWorkspaceBlock(ws WorkspaceContext) string {
	var b strings.Builder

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
