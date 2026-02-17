import type { PayloadAction } from "@reduxjs/toolkit";
import type { ProjectOrder, ProjectsListStatus } from "@/app/api/v1/projects/schema";
import type { RootState } from "@/store";
import { createSlice } from "@reduxjs/toolkit";

type ProjectFormState = {
  title: string
  description: string
};

type ProjectsUiState = {
  status: ProjectsListStatus
  order: ProjectOrder
  searchInput: string
  createOpen: boolean
  editOpen: boolean
  activeProjectId: string | null
  createForm: ProjectFormState
  editForm: ProjectFormState
  createError: string | null
  editError: string | null
  thumbnailError: string | null
  projectToDeleteId: string | null
  projectToArchiveId: string | null
};

const INITIAL_FORM: ProjectFormState = {
  title: "",
  description: "",
};

const initialState: ProjectsUiState = {
  status: "active",
  order: "created_at_desc",
  searchInput: "",
  createOpen: false,
  editOpen: false,
  activeProjectId: null,
  createForm: INITIAL_FORM,
  editForm: INITIAL_FORM,
  createError: null,
  editError: null,
  thumbnailError: null,
  projectToDeleteId: null,
  projectToArchiveId: null,
};

const projectsSlice = createSlice({
  name: "projects",
  initialState,
  reducers: {
    setProjectsStatus(state, action: PayloadAction<ProjectsListStatus>) {
      state.status = action.payload;
    },
    setProjectsOrder(state, action: PayloadAction<ProjectOrder>) {
      state.order = action.payload;
    },
    setProjectsSearchInput(state, action: PayloadAction<string>) {
      state.searchInput = action.payload;
    },
    setCreateOpen(state, action: PayloadAction<boolean>) {
      state.createOpen = action.payload;
      if (!action.payload) {
        state.createForm = INITIAL_FORM;
        state.createError = null;
      }
    },
    setCreateForm(state, action: PayloadAction<Partial<ProjectFormState>>) {
      state.createForm = { ...state.createForm, ...action.payload };
    },
    setCreateError(state, action: PayloadAction<string | null>) {
      state.createError = action.payload;
    },
    openEditDialog(
      state,
      action: PayloadAction<{ projectId: string, title: string, description: string | null }>,
    ) {
      state.editOpen = true;
      state.activeProjectId = action.payload.projectId;
      state.editForm = {
        title: action.payload.title,
        description: action.payload.description ?? "",
      };
      state.editError = null;
      state.thumbnailError = null;
    },
    setEditOpen(state, action: PayloadAction<boolean>) {
      state.editOpen = action.payload;
      if (!action.payload) {
        state.editError = null;
        state.thumbnailError = null;
        state.activeProjectId = null;
      }
    },
    setEditForm(state, action: PayloadAction<Partial<ProjectFormState>>) {
      state.editForm = { ...state.editForm, ...action.payload };
    },
    setEditError(state, action: PayloadAction<string | null>) {
      state.editError = action.payload;
    },
    setThumbnailError(state, action: PayloadAction<string | null>) {
      state.thumbnailError = action.payload;
    },
    setActiveProjectId(state, action: PayloadAction<string | null>) {
      state.activeProjectId = action.payload;
    },
    setProjectToDeleteId(state, action: PayloadAction<string | null>) {
      state.projectToDeleteId = action.payload;
    },
    setProjectToArchiveId(state, action: PayloadAction<string | null>) {
      state.projectToArchiveId = action.payload;
    },
  },
});

export const selectProjectsUi = (state: RootState) => state.projects;

export const {
  setProjectsStatus,
  setProjectsOrder,
  setProjectsSearchInput,
  setCreateOpen,
  setCreateForm,
  setCreateError,
  openEditDialog,
  setEditOpen,
  setEditForm,
  setEditError,
  setThumbnailError,
  setActiveProjectId,
  setProjectToDeleteId,
  setProjectToArchiveId,
} = projectsSlice.actions;

export default projectsSlice.reducer;
