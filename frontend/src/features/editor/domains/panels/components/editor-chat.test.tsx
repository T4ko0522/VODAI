// @vitest-environment jsdom
import type { ChatMessage } from "./editor-chat";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { EditorChat } from "./editor-chat";

afterEach(() => {
  cleanup();
});

function makeProposalMessage(status: "pending" | "accepted" | "rejected" = "pending"): ChatMessage {
  return {
    id: "assistant-1",
    role: "assistant",
    content: "コード変更案を作成しました。",
    proposal: {
      explanation: "タイトルを更新します",
      status,
      files: [
        {
          path: "src/App.tsx",
          action: "update",
          content: "export function App() {\n  return <h1>New</h1>;\n}",
          addedLines: 1,
          removedLines: 1,
        },
        {
          path: "src/new.ts",
          action: "create",
          content: "export const value = 1;\n",
          addedLines: 2,
          removedLines: 0,
        },
        {
          path: "src/old.ts",
          action: "delete",
          content: "",
          addedLines: 0,
          removedLines: 3,
        },
      ],
    },
  };
}

describe("EditorChat proposal", () => {
  it("提案 diff サマリをファイルごとに表示する", () => {
    render(
      <EditorChat
        messages={[makeProposalMessage()]}
        onSendMessage={vi.fn()}
      />,
    );

    expect(screen.getByText("src/App.tsx")).toBeTruthy();
    expect(screen.getByText("modified")).toBeTruthy();
    expect(screen.getByText("+1 / -1")).toBeTruthy();
    expect(screen.getByText("src/new.ts")).toBeTruthy();
    expect(screen.getByText("added")).toBeTruthy();
    expect(screen.getByText("+2 / -0")).toBeTruthy();
    expect(screen.getByText("src/old.ts")).toBeTruthy();
    expect(screen.getByText("deleted")).toBeTruthy();
    expect(screen.getByText("+0 / -3")).toBeTruthy();
  });

  it("適用・破棄ボタンのコールバックを呼ぶ", async () => {
    const user = userEvent.setup();
    const onAcceptProposal = vi.fn();
    const onRejectProposal = vi.fn();
    render(
      <EditorChat
        messages={[makeProposalMessage()]}
        onSendMessage={vi.fn()}
        onAcceptProposal={onAcceptProposal}
        onRejectProposal={onRejectProposal}
      />,
    );

    await user.click(screen.getByRole("button", { name: "提案を適用" }));
    expect(onAcceptProposal).toHaveBeenCalledWith("assistant-1");

    await user.click(screen.getByRole("button", { name: "提案を破棄" }));
    expect(onRejectProposal).toHaveBeenCalledWith("assistant-1");
  });

  it("決定済み提案はボタンではなく状態を表示する", () => {
    render(
      <EditorChat
        messages={[makeProposalMessage("accepted")]}
        onSendMessage={vi.fn()}
        onAcceptProposal={vi.fn()}
        onRejectProposal={vi.fn()}
      />,
    );

    expect(screen.getByText("適用済み")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "提案を適用" })).toBeNull();
    expect(screen.queryByRole("button", { name: "提案を破棄" })).toBeNull();
  });
});
