import type { PayloadAction } from "@reduxjs/toolkit";
import { createSlice } from "@reduxjs/toolkit";

type FormattedPlan = "Free" | "Pro" | "Enterprise";

type Profile = {
  user_name: string | null
  display_name: string | null
  avatar_url: string | null
  plan?: FormattedPlan | null
  updated_at?: string | null
};

/**
 * クライアント側で扱うユーザー DTO。Supabase の User 型ではなく、
 * バックエンドが返す AuthUserDTO のサブセットを Redux で保持する。
 */
/**
 * 既存 UI が `user_metadata.name` などを文字列として直接参照しているため、
 * Supabase の UserMetadata と同じく既知のキーをオプショナルで宣言しつつ、
 * 不明なキーには `unknown` を許容する。
 */
type AuthUserMetadata = {
  user_name?: string
  username?: string
  name?: string
  display_name?: string
  avatar_url?: string
} & Record<string, unknown>;

type AuthUser = {
  id: string
  email: string | null
  email_confirmed_at?: string | null
  user_metadata?: AuthUserMetadata
};

type AuthState = {
  token: string | null
  user: AuthUser | null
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
    setAuth(state, action: PayloadAction<{ token: string, user: AuthUser, profile?: Profile | null }>) {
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
    setUser(state, action: PayloadAction<AuthUser | null>) {
      state.user = action.payload;
    },
    setProfile(state, action: PayloadAction<Profile | null>) {
      state.profile = action.payload;
    },
    setAuthError(state, action: PayloadAction<string | null>) {
      state.error = action.payload;
    },
    hydrateAuth(state, action: PayloadAction<{ token: string, user: AuthUser, profile?: Profile | null }>) {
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
export type { AuthUser, Profile };
export default authSlice.reducer;
