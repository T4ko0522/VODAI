import { describe, expect, it, vi } from "vitest";
import { isScratchProjectId, SCRATCH_PROJECT_ID, toEditorProjectId, toWorkspacePersistenceProjectId } from "../project-id";

describe("isScratchProjectId", () => {
  it("SCRATCH_PROJECT_ID で true を返す", () => {
    expect(isScratchProjectId(SCRATCH_PROJECT_ID)).toBe(true);
  });

  it("通常の projectId で false を返す", () => {
    expect(isScratchProjectId("proj-123")).toBe(false);
  });

  it("null で false を返す", () => {
    expect(isScratchProjectId(null)).toBe(false);
  });

  it("undefined で false を返す", () => {
    expect(isScratchProjectId(undefined)).toBe(false);
  });
});

describe("toEditorProjectId", () => {
  it("値があればそのまま返す", () => {
    expect(toEditorProjectId("proj-123")).toBe("proj-123");
  });

  it("null の場合は SCRATCH_PROJECT_ID を返す", () => {
    expect(toEditorProjectId(null)).toBe(SCRATCH_PROJECT_ID);
  });

  it("undefined の場合は SCRATCH_PROJECT_ID を返す", () => {
    expect(toEditorProjectId(undefined)).toBe(SCRATCH_PROJECT_ID);
  });
});

describe("toWorkspacePersistenceProjectId", () => {
  it("通常の projectId はそのまま返す", () => {
    expect(toWorkspacePersistenceProjectId("proj-123")).toBe("proj-123");
  });

  it("scratch projectId でセッション ID 付きの ID を返す", () => {
    const mockGetItem = vi.fn().mockReturnValue("existing-session");
    vi.stubGlobal("sessionStorage", { getItem: mockGetItem, setItem: vi.fn() });

    const result = toWorkspacePersistenceProjectId(SCRATCH_PROJECT_ID);
    expect(result).toBe(`${SCRATCH_PROJECT_ID}:existing-session`);

    vi.unstubAllGlobals();
  });

  it("セッション ID がない場合は新しい ID を生成する", () => {
    const mockGetItem = vi.fn().mockReturnValue(null);
    const mockSetItem = vi.fn();
    vi.stubGlobal("sessionStorage", { getItem: mockGetItem, setItem: mockSetItem });

    const result = toWorkspacePersistenceProjectId(SCRATCH_PROJECT_ID);
    expect(result).toMatch(new RegExp(`^${SCRATCH_PROJECT_ID}:`));
    expect(mockSetItem).toHaveBeenCalledOnce();

    vi.unstubAllGlobals();
  });
});
