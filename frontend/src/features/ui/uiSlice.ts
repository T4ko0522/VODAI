import { createSlice } from "@reduxjs/toolkit";

type UiState = {
  isAddUserDialogOpen: boolean
  isEditUserDialogOpen: boolean
};

const initialState: UiState = {
  isAddUserDialogOpen: false,
  isEditUserDialogOpen: false,
};

const uiSlice = createSlice({
  name: "ui",
  initialState,
  reducers: {
    openAddUserDialog(state) {
      state.isAddUserDialogOpen = true;
    },
    closeAddUserDialog(state) {
      state.isAddUserDialogOpen = false;
    },
    openEditUserDialog(state) {
      state.isEditUserDialogOpen = true;
    },
    closeEditUserDialog(state) {
      state.isEditUserDialogOpen = false;
    },
  },
});

export const {
  openAddUserDialog,
  closeAddUserDialog,
  openEditUserDialog,
  closeEditUserDialog,
} = uiSlice.actions;

export default uiSlice.reducer;
