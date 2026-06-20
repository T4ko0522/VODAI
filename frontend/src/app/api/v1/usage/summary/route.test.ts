import type { NextRequest } from "next/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { GET } from "./route";

vi.mock("server-only", () => ({}));

const mocks = vi.hoisted(() => ({
  appResponse: vi.fn((body: unknown, init?: { status?: number } | null) => {
    const status = (init as { status?: number } | null)?.status ?? 200;
    return new Response(JSON.stringify(body), { status });
  }),
  verifyBearer: vi.fn(),
  supabaseUser: vi.fn(),
}));

vi.mock("@v1/(lib)/apiLogger", () => ({
  apiLogger: () => ({ AppResponse: mocks.appResponse }),
  logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() },
}));

vi.mock("@v1/(lib)/auth", () => ({
  verifyBearer: mocks.verifyBearer,
}));

vi.mock("@v1/(schema)/ErrorResponseSchema", () => ({
  ErrResp: {
    parse: ({ code, message }: { code: number, message: string }) => [
      { code, status: code, message },
      { status: code },
    ],
  },
}));

vi.mock("@/lib/supabase/server", () => ({
  supabaseUser: mocks.supabaseUser,
}));

const USER = { id: "user-1", email: "test@example.com" };

type Row = { type: string, total: number | string };

function makeReq(
  options: { token?: string | null, days?: string } = {},
): NextRequest {
  const { token = "valid-at", days } = options;
  const params = new URLSearchParams();
  if (days !== undefined) {
    params.set("days", days);
  }
  return {
    headers: {
      get: (name: string) =>
        name.toLowerCase() === "authorization" && token ? `Bearer ${token}` : null,
    },
    cookies: { get: () => undefined },
    nextUrl: { searchParams: params },
  } as unknown as NextRequest;
}

/** RPC usage_summary(p_days) を解決する supabase client を組む。 */
function mockUsageRows(rows: Row[]) {
  mocks.supabaseUser.mockReturnValue({
    rpc: () => Promise.resolve({ data: rows, error: null }),
  });
}

function mockUsageError(message: string) {
  mocks.supabaseUser.mockReturnValue({
    rpc: () => Promise.resolve({ data: null, error: { message } }),
  });
}

afterEach(() => {
  vi.clearAllMocks();
});

describe("GET /api/v1/usage/summary", () => {
  it("トークンなし → 401", async () => {
    const res = await GET(makeReq({ token: null }));
    expect(res.status).toBe(401);
  });

  it("無効なトークン → 401", async () => {
    mocks.verifyBearer.mockRejectedValue(new Error("Invalid JWT"));
    const res = await GET(makeReq());
    expect(res.status).toBe(401);
  });

  it("days が範囲外 (0) → 400", async () => {
    mocks.verifyBearer.mockResolvedValue({ user: USER });
    const res = await GET(makeReq({ days: "0" }));
    expect(res.status).toBe(400);
  });

  it("days が範囲外 (366) → 400", async () => {
    mocks.verifyBearer.mockResolvedValue({ user: USER });
    const res = await GET(makeReq({ days: "366" }));
    expect(res.status).toBe(400);
  });

  it("RPC 集計済みの type 別合計を文字列でマッピングして返す", async () => {
    mocks.verifyBearer.mockResolvedValue({ user: USER });
    // RPC は GROUP BY 済みなので type ごとに 1 行 (total は text)。
    mockUsageRows([
      { type: "llm_tokens", total: "150" },
      { type: "render_seconds", total: 30 },
      { type: "storage_bytes", total: "1024" },
      { type: "egress_bytes", total: "2048" },
    ]);

    const res = await GET(makeReq({ days: "30" }));
    expect(res.status).toBe(200);
    const body = await res.json() as {
      window_days: number
      totals: Record<string, string>
      generated_at: string
    };
    expect(body.window_days).toBe(30);
    expect(body.totals.llm_tokens).toBe("150");
    expect(body.totals.render_seconds).toBe("30");
    expect(body.totals.storage_bytes).toBe("1024");
    expect(body.totals.egress_bytes).toBe("2048");
    expect(typeof body.generated_at).toBe("string");
  });

  it("bigint 級の合計を number 化せず文字列で保つ", async () => {
    mocks.verifyBearer.mockResolvedValue({ user: USER });
    const huge = "9007199254740993"; // Number.MAX_SAFE_INTEGER + 2
    mockUsageRows([{ type: "storage_bytes", total: huge }]);

    const res = await GET(makeReq());
    expect(res.status).toBe(200);
    const body = await res.json() as { totals: Record<string, string> };
    expect(body.totals.storage_bytes).toBe(huge);
  });

  it("0 件でも全 type \"0\" の DTO を返す (既定 30 日)", async () => {
    mocks.verifyBearer.mockResolvedValue({ user: USER });
    mockUsageRows([]);

    const res = await GET(makeReq());
    expect(res.status).toBe(200);
    const body = await res.json() as {
      window_days: number
      totals: Record<string, string>
    };
    expect(body.window_days).toBe(30);
    expect(body.totals).toEqual({
      llm_tokens: "0",
      render_seconds: "0",
      storage_bytes: "0",
      egress_bytes: "0",
    });
  });

  it("Supabase エラー → 502", async () => {
    mocks.verifyBearer.mockResolvedValue({ user: USER });
    mockUsageError("permission denied");

    const res = await GET(makeReq());
    expect(res.status).toBe(502);
  });
});
