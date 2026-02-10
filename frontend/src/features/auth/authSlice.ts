import type { PayloadAction } from "@reduxjs/toolkit";
import type { User } from "@supabase/supabase-js";
import { createSlice } from "@reduxjs/toolkit";

type FormattedPlan = "Free" | "Pro" | "Enterprise";

type Profile = {
  user_name: string | null
  display_name: string | null
  avatar_url: string | null
  plan?: FormattedPlan | null
  updated_at?: string | null
};

type AuthState = {
  token: string | null
  user: User | null
  profile: Profile | null
  status: "idle" | "authenticated" | "unauthenticated"
  error: string | null
};

const initialState: AuthState = {
  token: null,
  user: null,
  profile: null,
  status: "idle",
  error: null,
};

const authSlice = createSlice({
  name: "auth",
  initialState,
  reducers: {
    setAuth(state, action: PayloadAction<{ token: string, user: User, profile?: Profile | null }>) {
      state.token = action.payload.token;
      state.user = action.payload.user;
      state.profile = action.payload.profile ?? null;
      state.status = "authenticated";
      state.error = null;
    },
    setToken(state, action: PayloadAction<string | null>) {
      state.token = action.payload;
      state.status = action.payload ? "authenticated" : "unauthenticated";
    },
    setUser(state, action: PayloadAction<User | null>) {
      state.user = action.payload;
    },
    setProfile(state, action: PayloadAction<Profile | null>) {
      state.profile = action.payload;
    },
    setAuthError(state, action: PayloadAction<string | null>) {
      state.error = action.payload;
    },
    hydrateAuth(state, action: PayloadAction<{ token: string, user: User, profile?: Profile | null }>) {
      state.token = action.payload.token;
      state.user = action.payload.user;
      state.profile = action.payload.profile ?? null;
      state.status = "authenticated";
      state.error = null;
    },
    clearAuth(state) {
      state.token = null;
      state.user = null;
      state.profile = null;
      state.status = "unauthenticated";
      state.error = null;
    },
  },
});

export const { setAuth, setToken, setUser, setProfile, setAuthError, hydrateAuth, clearAuth } = authSlice.actions;
export type { Profile };
export default authSlice.reducer;
