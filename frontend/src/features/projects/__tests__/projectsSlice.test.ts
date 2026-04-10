import { describe, expect, it } from "vitest";
import projectsReducer, {
  openEditDialog,
  setActiveProjectId,
  setCreateError,
  setCreateForm,
  setCreateOpen,
  setEditError,
  setEditForm,
  setEditOpen,
  setProjectsOrder,
  setProjectsSearchInput,
  setProjectsStatus,
  setProjectToArchiveId,
  setProjectToDeleteId,
  setThumbnailError,
} from "../projectsSlice";

describe("projectsSlice", () => {
  it("初期状態", () => {
    const state = projectsReducer(undefined, { type: "@@init" });
    expect(state.status).toBe("active");
    expect(state.order).toBe("created_at_desc");
    expect(state.searchInput).toBe("");
    expect(state.createOpen).toBe(false);
    expect(state.editOpen).toBe(false);
  });

  it("setProjectsStatus", () => {
    const state = projectsReducer(undefined, setProjectsStatus("archived"));
    expect(state.status).toBe("archived");
  });

  it("setProjectsOrder", () => {
    const state = projectsReducer(undefined, setProjectsOrder("updated_at_desc"));
    expect(state.order).toBe("updated_at_desc");
  });

  it("setProjectsSearchInput", () => {
    const state = projectsReducer(undefined, setProjectsSearchInput("test"));
    expect(state.searchInput).toBe("test");
  });

  it("setCreateOpen true → false でフォームをリセットする", () => {
    let state = projectsReducer(undefined, setCreateOpen(true));
    state = projectsReducer(state, setCreateForm({ title: "New Project" }));
    state = projectsReducer(state, setCreateError("error"));
    expect(state.createOpen).toBe(true);
    expect(state.createForm.title).toBe("New Project");

    state = projectsReducer(state, setCreateOpen(false));
    expect(state.createOpen).toBe(false);
    expect(state.createForm.title).toBe("");
    expect(state.createError).toBeNull();
  });

  it("setCreateForm で部分更新する", () => {
    let state = projectsReducer(undefined, setCreateForm({ title: "Title" }));
    expect(state.createForm.title).toBe("Title");
    expect(state.createForm.description).toBe("");

    state = projectsReducer(state, setCreateForm({ description: "Desc" }));
    expect(state.createForm.title).toBe("Title");
    expect(state.createForm.description).toBe("Desc");
  });

  it("openEditDialog でダイアログ状態をセットする", () => {
    const state = projectsReducer(undefined, openEditDialog({
      projectId: "proj-1",
      title: "My Project",
      description: "Description",
    }));
    expect(state.editOpen).toBe(true);
    expect(state.activeProjectId).toBe("proj-1");
    expect(state.editForm.title).toBe("My Project");
    expect(state.editForm.description).toBe("Description");
    expect(state.editError).toBeNull();
  });

  it("openEditDialog で description が null の場合は空文字にする", () => {
    const state = projectsReducer(undefined, openEditDialog({
      projectId: "proj-1",
      title: "Title",
      description: null,
    }));
    expect(state.editForm.description).toBe("");
  });

  it("setEditOpen false でエラーとアクティブプロジェクトをリセットする", () => {
    let state = projectsReducer(undefined, openEditDialog({
      projectId: "proj-1",
      title: "Title",
      description: null,
    }));
    state = projectsReducer(state, setEditError("error"));
    state = projectsReducer(state, setEditOpen(false));
    expect(state.editOpen).toBe(false);
    expect(state.editError).toBeNull();
    expect(state.activeProjectId).toBeNull();
  });

  it("setEditForm で部分更新する", () => {
    const state = projectsReducer(undefined, setEditForm({ title: "Updated" }));
    expect(state.editForm.title).toBe("Updated");
  });

  it("setThumbnailError", () => {
    const state = projectsReducer(undefined, setThumbnailError("thumbnail error"));
    expect(state.thumbnailError).toBe("thumbnail error");
  });

  it("setActiveProjectId", () => {
    const state = projectsReducer(undefined, setActiveProjectId("proj-1"));
    expect(state.activeProjectId).toBe("proj-1");
  });

  it("setProjectToDeleteId", () => {
    const state = projectsReducer(undefined, setProjectToDeleteId("proj-1"));
    expect(state.projectToDeleteId).toBe("proj-1");
  });

  it("setProjectToArchiveId", () => {
    const state = projectsReducer(undefined, setProjectToArchiveId("proj-1"));
    expect(state.projectToArchiveId).toBe("proj-1");
  });
});
