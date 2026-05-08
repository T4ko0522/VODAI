import type { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET } from "./route";

vi.mock("server-only", () => ({}));

const mocks = vi.hoisted(() => ({
  appResponse: vi.fn((body: unknown, init?: { status?: number } | null) => {
    const status = (init as { status?: number } | null)?.status ?? 200;
    return new Response(JSON.stringify(body), { status });
  }),
  verifyBearer: vi.fn(),
  setAuthTokens: vi.fn(),
  clearAllAuthCookies: vi.fn(),
  supabaseAdmin: vi.fn(),
  supabaseServer: vi.fn(),
  formatPlan: vi.fn((plan: string) => plan),
}));

vi.mock("@v1/(lib)/apiLogger", () => ({
  apiLogger: () => ({ AppResponse: mocks.appResponse }),
}));

vi.mock("@v1/(lib)/auth", () => ({
  verifyBearer: mocks.verifyBearer,
}));

vi.mock("@v1/(lib)/authCookie", () => ({
  AUTH_ACCESS_TOKEN_COOKIE: "vodai_at",
  AUTH_REFRESH_TOKEN_COOKIE: "vodai_rt",
  setAuthTokens: mocks.setAuthTokens,
  clearAllAuthCookies: mocks.clearAllAuthCookies,
}));

vi.mock("@v1/(schema)/ErrorResponseSchema", () => ({
  ErrResp: {
    parse: ({ code, message }: { code: number, message: string }) => [
      { code, status: code, message },
      { status: code },
    ],
  },
}));

vi.mock("@v1/profile/schema", async () => {
  const z = await import("zod");
  return {
    formatPlan: mocks.formatPlan,
    FormattedPlanSchema: z.z.enum(["Free", "Pro", "Enterprise"]),
  };
});

vi.mock("@/lib/supabase/server", () => ({
  supabaseAdmin: mocks.supabaseAdmin,
  supabaseServer: mocks.supabaseServer,
}));

const USER = { id: "user-1", email: "test@example.com" };
const PROFILE = { user_name: "tester", display_name: "Test User", avatar_url: null, plan: "free", updated_at: null };

function makeSessionReq(cookies: Record<string, string> = {}): NextRequest {
  return {
    headers: { get: () => null },
    cookies: {
      get: (name: string) => {
        const value = cookies[name];
        return value ? { value } : undefined;
      },
    },
  } as unknown as NextRequest;
}

function mockSupabaseProfile(profile = PROFILE) {
  mocks.supabaseAdmin.mockReturnValue({
    from: () => ({
      select: () => ({
        eq: () => ({
          single: () => Promise.resolve({ data: profile, error: null }),
        }),
      }),
    }),
  });
}

afterEach(() => {
  vi.clearAllMocks();
});

describe("GET /auth/session", () => {
  describe("トークンなし", () => {
    it("両トークンなし → 401", async () => {
      const res = await GET(makeSessionReq());
      expect(res.status).toBe(401);
    });
  });

  describe("access_token で認証成功", () => {
    beforeEach(() => {
      mocks.verifyBearer.mockResolvedValue({ user: USER });
      mockSupabaseProfile();
    });

    it("有効な access_token → 200 + ユーザー情報", async () => {
      const res = await GET(makeSessionReq({ vodai_at: "valid-at" }));
      expect(res.status).toBe(200);
      const body = await res.json() as { token: string, user: typeof USER, profile: typeof PROFILE | null };
      expect(body.token).toBe("valid-at");
      expect(body.user.id).toBe("user-1");
      expect(body.profile).not.toBeNull();
    });

    it("プロフィールが存在しない場合は profile: null", async () => {
      mocks.supabaseAdmin.mockReturnValue({
        from: () => ({
          select: () => ({
            eq: () => ({
              single: () => Promise.resolve({ data: null, error: null }),
            }),
          }),
        }),
      });

      const res = await GET(makeSessionReq({ vodai_at: "valid-at" }));
      expect(res.status).toBe(200);
      const body = await res.json() as { profile: null };
      expect(body.profile).toBeNull();
    });
  });

  describe("access_token 無効 → refresh_token フォールバック", () => {
    beforeEach(() => {
      mocks.verifyBearer.mockRejectedValue(new Error("Invalid JWT"));
    });

    it("access_token 無効 + refresh_token なし → 401 + Cookie クリア", async () => {
      const res = await GET(makeSessionReq({ vodai_at: "expired-at" }));
      expect(res.status).toBe(401);
      expect(mocks.clearAllAuthCookies).toHaveBeenCalled();
    });

    it("refresh 成功 → 200 + 新トークン + refreshed: true", async () => {
      const newSession = {
        access_token: "new-at",
        refresh_token: "new-rt",
      };
      mocks.supabaseServer.mockReturnValue({
        auth: {
          refreshSession: () => Promise.resolve({
            data: { session: newSession, user: USER },
            error: null,
          }),
        },
      });
      mockSupabaseProfile();

      const res = await GET(makeSessionReq({ vodai_at: "expired-at", vodai_rt: "valid-rt" }));
      expect(res.status).toBe(200);
      const body = await res.json() as { token: string, refreshed: boolean };
      expect(body.token).toBe("new-at");
      expect(body.refreshed).toBe(true);
      expect(mocks.setAuthTokens).toHaveBeenCalledWith(
        expect.any(Response),
        "new-at",
        "new-rt",
      );
    });

    it("refresh 失敗 → 401 + Cookie クリア", async () => {
      mocks.supabaseServer.mockReturnValue({
        auth: {
          refreshSession: () => Promise.resolve({
            data: { session: null, user: null },
            error: new Error("Refresh failed"),
          }),
        },
      });

      const res = await GET(makeSessionReq({ vodai_at: "expired-at", vodai_rt: "expired-rt" }));
      expect(res.status).toBe(401);
      expect(mocks.clearAllAuthCookies).toHaveBeenCalled();
    });
  });

  describe("refresh_token のみ", () => {
    it("access_token なし + refresh 成功 → 200", async () => {
      mocks.supabaseServer.mockReturnValue({
        auth: {
          refreshSession: () => Promise.resolve({
            data: {
              session: { access_token: "refreshed-at", refresh_token: "refreshed-rt" },
              user: USER,
            },
            error: null,
          }),
        },
      });
      mockSupabaseProfile();

      const res = await GET(makeSessionReq({ vodai_rt: "valid-rt" }));
      expect(res.status).toBe(200);
      const body = await res.json() as { refreshed: boolean };
      expect(body.refreshed).toBe(true);
    });
  });
});
