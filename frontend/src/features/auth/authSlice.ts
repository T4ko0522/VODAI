import type { PayloadAction } from "@reduxjs/toolkit";
import type { User } from "@/types/api";
import { createSlice } from "@reduxjs/toolkit";

type AuthState = {
  token: string | null
  user: User | null
  status: "idle" | "authenticated" | "unauthenticated"
  error: string | null
};

const initialState: AuthState = {
  token: null,
  user: null,
  status: "idle",
  error: null,
};

const authSlice = createSlice({
  name: "auth",
  initialState,
  reducers: {
    setToken(state, action: PayloadAction<string | null>) {
      state.token = action.payload;
      state.status = action.payload ? "authenticated" : "unauthenticated";
    },
    setUser(state, action: PayloadAction<User | null>) {
      state.user = action.payload;
    },
    setAuthError(state, action: PayloadAction<string | null>) {
      state.error = action.payload;
    },
    clearAuth(state) {
      state.token = null;
      state.user = null;
      state.status = "unauthenticated";
      state.error = null;
    },
  },
});

export const { setToken, setUser, setAuthError, clearAuth } = authSlice.actions;
export default authSlice.reducer;
