import { afterEach, describe, expect, it, vi } from "vitest";
import { makeReq } from "@/__test-utils__/api-helpers";

// ---------------------------------------------------------------------------
// Target (import after mocks)
// ---------------------------------------------------------------------------

import { POST } from "./route";

// ---------------------------------------------------------------------------
// Mocks
// ---------------------------------------------------------------------------

vi.mock("server-only", () => ({}));

const mocks = vi.hoisted(() => ({
  appResponse: vi.fn((body: unknown, init?: { status?: number } | null) => {
    const status = (init as { status?: number } | null)?.status ?? 200;
    return new Response(JSON.stringify(body), { status });
  }),
  clearAllAuthCookies: vi.fn(),
}));

vi.mock("@v1/(lib)/apiLogger", () => ({
  apiLogger: () => ({ AppResponse: mocks.appResponse }),
}));

vi.mock("@v1/(lib)/authCookie", () => ({
  AUTH_REFRESH_TOKEN_COOKIE: "vodai_rt",
  clearAllAuthCookies: mocks.clearAllAuthCookies,
}));

vi.mock("@/lib/supabase/server", () => ({
  supabaseServer: vi.fn(),
}));

// ---------------------------------------------------------------------------
// Setup
// ---------------------------------------------------------------------------

afterEach(() => {
  vi.clearAllMocks();
});

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("POST /auth/signout", () => {
  it("200 と { ok: true } を返す", async () => {
    const res = await POST(makeReq());
    expect(res.status).toBe(200);
    const body = await res.json() as { ok: boolean };
    expect(body.ok).toBe(true);
  });

  it("clearAllAuthCookies が呼ばれる", async () => {
    await POST(makeReq());
    expect(mocks.clearAllAuthCookies).toHaveBeenCalledOnce();
  });
});
