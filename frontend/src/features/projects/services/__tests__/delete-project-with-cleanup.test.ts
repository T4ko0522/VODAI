import { afterEach, describe, expect, it, vi } from "vitest";
import { deleteProjectAndClearWorkspace } from "../delete-project-with-cleanup";

const { clearWorkspaceMock } = vi.hoisted(() => ({
  clearWorkspaceMock: vi.fn(async () => {}),
}));

vi.mock("@/features/editor/domains/workspace/services/workspace-persistence", () => ({
  clearWorkspace: clearWorkspaceMock,
}));

afterEach(() => {
  clearWorkspaceMock.mockReset();
});

describe("deleteProjectAndClearWorkspace", () => {
  it("API 削除成功後に IndexedDB の workspace キャッシュを削除する", async () => {
    const deleteFn = vi.fn(async (id: string) => ({ project: { id } }));

    await deleteProjectAndClearWorkspace("proj-1", deleteFn);

    expect(deleteFn).toHaveBeenCalledWith("proj-1");
    expect(clearWorkspaceMock).toHaveBeenCalledWith("proj-1");
  });

  it("API 削除が失敗した場合は IndexedDB を消さず例外を伝播する", async () => {
    const deleteFn = vi.fn(async () => {
      throw new Error("API error");
    });

    await expect(deleteProjectAndClearWorkspace("proj-2", deleteFn)).rejects.toThrow("API error");
    expect(clearWorkspaceMock).not.toHaveBeenCalled();
  });

  it("IndexedDB クリア失敗は best-effort で握りつぶし、サーバ削除は成功扱いにする", async () => {
    // サーバ削除済みで IDB だけ失敗した場合、例外を投げると呼び出し元
    // (ProjectsDashboard) が refetch / dialog close を行わず、削除済みの
    // プロジェクトが UI に残ったままになる。それを防ぐため握りつぶす。
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    const deleteFn = vi.fn(async (id: string) => ({ project: { id } }));
    clearWorkspaceMock.mockRejectedValueOnce(new Error("idb error"));

    await expect(deleteProjectAndClearWorkspace("proj-3", deleteFn)).resolves.toBeUndefined();
    expect(deleteFn).toHaveBeenCalledWith("proj-3");
    expect(clearWorkspaceMock).toHaveBeenCalledWith("proj-3");
    expect(warnSpy).toHaveBeenCalled();
    warnSpy.mockRestore();
  });
});
