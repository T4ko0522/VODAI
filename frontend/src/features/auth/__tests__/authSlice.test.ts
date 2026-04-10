import type { User } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";
import authReducer, { clearAuth, hydrateAuth, setAuth, setAuthError, setProfile, setToken, setUser } from "../authSlice";

const mockUser = { id: "user-1", email: "test@example.com" } as User;

describe("authSlice", () => {
  it("初期状態は idle で null", () => {
    const state = authReducer(undefined, { type: "@@init" });
    expect(state.status).toBe("idle");
    expect(state.token).toBeNull();
    expect(state.user).toBeNull();
    expect(state.profile).toBeNull();
    expect(state.error).toBeNull();
  });

  it("setAuth で認証状態をセットする", () => {
    const state = authReducer(undefined, setAuth({
      token: "token-123",
      user: mockUser,
      profile: { user_name: "tester", display_name: "Tester", avatar_url: null },
    }));
    expect(state.status).toBe("authenticated");
    expect(state.token).toBe("token-123");
    expect(state.user).toEqual(mockUser);
    expect(state.profile?.user_name).toBe("tester");
    expect(state.error).toBeNull();
  });

  it("setAuth で profile 省略時は null", () => {
    const state = authReducer(undefined, setAuth({ token: "t", user: mockUser }));
    expect(state.profile).toBeNull();
  });

  it("setToken でトークンと status を更新する", () => {
    const state1 = authReducer(undefined, setToken("abc"));
    expect(state1.token).toBe("abc");
    expect(state1.status).toBe("authenticated");

    const state2 = authReducer(state1, setToken(null));
    expect(state2.token).toBeNull();
    expect(state2.status).toBe("unauthenticated");
  });

  it("setUser でユーザーを更新する", () => {
    const state = authReducer(undefined, setUser(mockUser));
    expect(state.user).toEqual(mockUser);
  });

  it("setProfile でプロフィールを更新する", () => {
    const profile = { user_name: "new", display_name: "New", avatar_url: null };
    const state = authReducer(undefined, setProfile(profile));
    expect(state.profile).toEqual(profile);
  });

  it("setAuthError でエラーを設定する", () => {
    const state = authReducer(undefined, setAuthError("Something went wrong"));
    expect(state.error).toBe("Something went wrong");
  });

  it("hydrateAuth で認証状態を復元する", () => {
    const state = authReducer(undefined, hydrateAuth({ token: "t", user: mockUser }));
    expect(state.status).toBe("authenticated");
    expect(state.token).toBe("t");
    expect(state.profile).toBeNull();
  });

  it("clearAuth で全状態をリセットする", () => {
    const authed = authReducer(undefined, setAuth({ token: "t", user: mockUser }));
    const cleared = authReducer(authed, clearAuth());
    expect(cleared.status).toBe("unauthenticated");
    expect(cleared.token).toBeNull();
    expect(cleared.user).toBeNull();
    expect(cleared.profile).toBeNull();
    expect(cleared.error).toBeNull();
  });
});
