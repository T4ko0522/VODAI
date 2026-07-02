import type { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { POST } from "./route";

vi.mock("server-only", () => ({}));

const mocks = vi.hoisted(() => ({
  appResponse: vi.fn((body: unknown, init?: { status?: number } | null) => {
    const status = (init as { status?: number } | null)?.status ?? 200;
    return new Response(JSON.stringify(body), { status });
  }),
  getToken: vi.fn(),
  authenticateRequest: vi.fn(),
  isAllowedObjectKey: vi.fn(),
  getMinioSignedUrl: vi.fn(),
}));

vi.mock("@v1/(lib)/apiLogger", () => ({
  apiLogger: () => ({ AppResponse: mocks.appResponse }),
}));

vi.mock("@v1/(lib)/storage", () => ({
  getToken: mocks.getToken,
  authenticateRequest: mocks.authenticateRequest,
  isAllowedObjectKey: mocks.isAllowedObjectKey,
}));

vi.mock("@v1/(lib)/minio", () => ({
  getMinioSignedUrl: mocks.getMinioSignedUrl,
}));

vi.mock("@v1/(schema)/ErrorResponseSchema", () => ({
  ErrResp: {
    parse: ({ code, message }: { code: number, message: string }) => [
      { code, status: code, message },
      { status: code },
    ],
  },
}));

const USER_ID = "770e8400-e29b-41d4-a716-446655440002";

function makeReq(body?: unknown): NextRequest {
  return {
    headers: {
      get: (name: string) => {
        if (name.toLowerCase() === "x-request-id")
          return "test-req-id";
        return null;
      },
    },
    cookies: { get: () => undefined },
    json: body !== undefined
      ? () => Promise.resolve(body)
      : () => Promise.reject(new Error("no body")),
  } as unknown as NextRequest;
}

function signedUrlFor(objectKey: string): string {
  return `https://minio.example.com/${encodeURIComponent(objectKey)}`;
}

afterEach(() => {
  vi.clearAllMocks();
});

describe("POST /storage/signed-urls", () => {
  describe("認証エラー", () => {
    it("トークンなし → 401", async () => {
      mocks.getToken.mockReturnValue(null);

      const res = await POST(makeReq({ object_keys: [`raw/${USER_ID}/a.mp4`] }));

      expect(res.status).toBe(401);
    });

    it("authenticateRequest 失敗 → 401", async () => {
      mocks.getToken.mockReturnValue("some-token");
      mocks.authenticateRequest.mockRejectedValueOnce(new Error("Invalid"));

      const res = await POST(makeReq({ object_keys: [`raw/${USER_ID}/a.mp4`] }));

      expect(res.status).toBe(401);
    });
  });

  describe("入力検証エラー", () => {
    beforeEach(() => {
      mocks.getToken.mockReturnValue("valid-token");
      mocks.authenticateRequest.mockResolvedValue(USER_ID);
    });

    it("JSON パース失敗 → 400", async () => {
      const res = await POST(makeReq());

      expect(res.status).toBe(400);
    });

    it("object_keys 欠落 → 400", async () => {
      const res = await POST(makeReq({}));

      expect(res.status).toBe(400);
    });

    it("object_keys 空配列 → 400", async () => {
      const res = await POST(makeReq({ object_keys: [] }));

      expect(res.status).toBe(400);
    });

    it("object_keys 129 件超 → 400", async () => {
      const objectKeys = Array.from({ length: 129 }, (_, i) => `raw/${USER_ID}/${i}.mp4`);

      const res = await POST(makeReq({ object_keys: objectKeys }));

      expect(res.status).toBe(400);
    });
  });

  describe("部分失敗", () => {
    beforeEach(() => {
      mocks.getToken.mockReturnValue("valid-token");
      mocks.authenticateRequest.mockResolvedValue(USER_ID);
    });

    it("1 件で isAllowedObjectKey=false ならその要素だけ url=null", async () => {
      const objectKeys = [
        `raw/${USER_ID}/ok-a.mp4`,
        `raw/${USER_ID}/blocked.mp4`,
        `raw/${USER_ID}/ok-b.mp4`,
      ] as const;
      mocks.isAllowedObjectKey.mockImplementation((objectKey: string) => !objectKey.includes("blocked"));
      mocks.getMinioSignedUrl.mockImplementation(async ({ objectKey }: { objectKey: string }) => signedUrlFor(objectKey));

      const res = await POST(makeReq({ object_keys: objectKeys }));

      expect(res.status).toBe(200);
      const body = await res.json() as { items: { object_key: string, url: string | null }[], expires_in: number };
      const [okA, blocked, okB] = objectKeys;
      expect(body.items).toEqual([
        { object_key: okA, url: signedUrlFor(okA) },
        { object_key: blocked, url: null },
        { object_key: okB, url: signedUrlFor(okB) },
      ]);
      expect(mocks.getMinioSignedUrl).toHaveBeenCalledTimes(2);
    });

    it("1 件で getMinioSignedUrl=null ならその要素だけ url=null", async () => {
      const objectKeys = [
        `raw/${USER_ID}/ok-a.mp4`,
        `raw/${USER_ID}/missing.mp4`,
        `raw/${USER_ID}/ok-b.mp4`,
      ] as const;
      mocks.isAllowedObjectKey.mockReturnValue(true);
      mocks.getMinioSignedUrl.mockImplementation(async ({ objectKey }: { objectKey: string }) => {
        if (objectKey.includes("missing"))
          return null;
        return signedUrlFor(objectKey);
      });

      const res = await POST(makeReq({ object_keys: objectKeys }));

      expect(res.status).toBe(200);
      const body = await res.json() as { items: { object_key: string, url: string | null }[], expires_in: number };
      const [okA, missing, okB] = objectKeys;
      expect(body.items).toEqual([
        { object_key: okA, url: signedUrlFor(okA) },
        { object_key: missing, url: null },
        { object_key: okB, url: signedUrlFor(okB) },
      ]);
    });
  });

  describe("正常系", () => {
    beforeEach(() => {
      mocks.getToken.mockReturnValue("valid-token");
      mocks.authenticateRequest.mockResolvedValue(USER_ID);
      mocks.isAllowedObjectKey.mockReturnValue(true);
    });

    it("3 件全部 OK → items に 3 件、順序保持", async () => {
      const objectKeys = [
        `raw/${USER_ID}/a.mp4`,
        `raw/${USER_ID}/b.png`,
        `raw/${USER_ID}/c.mp3`,
      ];
      mocks.getMinioSignedUrl.mockImplementation(async ({ objectKey }: { objectKey: string }) => signedUrlFor(objectKey));

      const res = await POST(makeReq({ object_keys: objectKeys, expires_in: 300 }));

      expect(res.status).toBe(200);
      const body = await res.json() as { items: { object_key: string, url: string | null }[], expires_in: number };
      expect(body.expires_in).toBe(300);
      expect(body.items).toEqual(objectKeys.map(objectKey => ({
        object_key: objectKey,
        url: signedUrlFor(objectKey),
      })));
      expect(mocks.getMinioSignedUrl).toHaveBeenCalledTimes(3);
      for (const objectKey of objectKeys) {
        expect(mocks.getMinioSignedUrl).toHaveBeenCalledWith({
          objectKey,
          method: "GET",
          expiresIn: 300,
        });
      }
    });
  });
});
