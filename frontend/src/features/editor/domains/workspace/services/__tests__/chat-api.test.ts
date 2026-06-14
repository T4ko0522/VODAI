import type { WorkspaceFile } from "../../state/workspace-store";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { revertChatCodeChanges, sendChatFeedback } from "../chat-api";

const fetchMock = vi.fn();
vi.stubGlobal("fetch", fetchMock);

function jsonResponse(body: unknown, init: ResponseInit = {}): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { "Content-Type": "application/json" },
    ...init,
  });
}

describe("sendChatFeedback", () => {
  beforeEach(() => {
    fetchMock.mockReset();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("assistant message 単位で採否 feedback を送信し、workspaceManifestKey は送らない", async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({
      decision: "accept",
      code_artifact_id: "artifact-1",
      updated_keys: ["style.color"],
    }));

    const result = await sendChatFeedback("asst-1", "accept", ["src/app.tsx"]);

    expect(fetchMock).toHaveBeenCalledWith(
      "/api/v1/chat/messages/asst-1/feedback",
      {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          decision: "accept",
          appliedPaths: ["src/app.tsx"],
        }),
      },
    );
    expect(result).toEqual({
      decision: "accept",
      code_artifact_id: "artifact-1",
      updated_keys: ["style.color"],
    });
  });

  it("workspaceManifestKey を渡すと body に含めて送る", async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({
      decision: "accept",
      code_artifact_id: "artifact-1",
      updated_keys: ["style.color"],
    }));

    await sendChatFeedback("asst-1", "accept", ["src/app.tsx"], "artifacts/u/p/a/manifest.json");

    expect(fetchMock).toHaveBeenCalledWith(
      "/api/v1/chat/messages/asst-1/feedback",
      expect.objectContaining({
        body: JSON.stringify({
          decision: "accept",
          appliedPaths: ["src/app.tsx"],
          workspaceManifestKey: "artifacts/u/p/a/manifest.json",
        }),
      }),
    );
  });

  it("エラーレスポンスでは message を優先して Error を投げる", async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({ message: "feedback failed" }, { status: 500 }));

    await expect(sendChatFeedback("asst-1", "reject")).rejects.toThrow("feedback failed");
  });
});

describe("revertChatCodeChanges", () => {
  it("snapshot と現在の workspace 差分から create/update/delete を呼び分ける", () => {
    const snapshot = new Map<string, WorkspaceFile>([
      ["src/app.tsx", { path: "src/app.tsx", content: "before", language: "typescript" }],
      ["src/missing.ts", { path: "src/missing.ts", content: "restore", language: "typescript" }],
      ["src/same.ts", { path: "src/same.ts", content: "same", language: "typescript" }],
    ]);
    const store = {
      files: new Map<string, WorkspaceFile>([
        ["src/app.tsx", { path: "src/app.tsx", content: "after", language: "typescript" }],
        ["src/same.ts", { path: "src/same.ts", content: "same", language: "typescript" }],
        ["src/new.ts", { path: "src/new.ts", content: "new", language: "typescript" }],
      ]),
      createFile: vi.fn(),
      updateFile: vi.fn(),
      deleteFile: vi.fn(),
    };

    revertChatCodeChanges(snapshot, store);

    expect(store.updateFile).toHaveBeenCalledWith("src/app.tsx", "before");
    expect(store.createFile).toHaveBeenCalledWith("src/missing.ts", "restore");
    expect(store.deleteFile).toHaveBeenCalledWith("src/new.ts");
    expect(store.updateFile).toHaveBeenCalledTimes(1);
    expect(store.createFile).toHaveBeenCalledTimes(1);
    expect(store.deleteFile).toHaveBeenCalledTimes(1);
  });
});
