import { describe, expect, it, vi } from "vitest";
import { deleteProjectAndClearWorkspace } from "../delete-project-with-cleanup";

const storageMocks = vi.hoisted(() => ({
  deleteAutoThumbnail: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("../auto-thumbnail-storage", () => storageMocks);

describe("deleteProjectAndClearWorkspace", () => {
  it("API 削除成功時は正常終了する", async () => {
    const deleteFn = vi.fn(async (id: string) => ({ project: { id } }));

    await deleteProjectAndClearWorkspace("proj-1", deleteFn);

    expect(deleteFn).toHaveBeenCalledWith("proj-1");
    expect(storageMocks.deleteAutoThumbnail).toHaveBeenCalledWith("proj-1");
  });

  it("API 削除が失敗した場合は例外を伝播する", async () => {
    const deleteFn = vi.fn(async () => {
      throw new Error("API error");
    });

    await expect(deleteProjectAndClearWorkspace("proj-2", deleteFn)).rejects.toThrow("API error");
  });
});
