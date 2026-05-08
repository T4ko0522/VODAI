import type { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { POST } from "./route";

vi.mock("server-only", () => ({}));

const mocks = vi.hoisted(() => ({
  appResponse: vi.fn((body: unknown, init?: { status?: number } | null) => {
    const status = (init as { status?: number } | null)?.status ?? 200;
    return new Response(JSON.stringify(body), { status });
  }),
  authenticateRequest: vi.fn(),
  getWorkspaceArtifact: vi.fn(),
  createWorkspaceArtifact: vi.fn(),
  getProjectById: vi.fn(),
  goFetch: vi.fn(),
}));

vi.mock("@v1/(lib)/apiLogger", () => ({
  apiLogger: () => ({ AppResponse: mocks.appResponse }),
  logger: { error: vi.fn(), info: vi.fn(), warn: vi.fn(), debug: vi.fn() },
}));

vi.mock("@v1/(lib)/storage", () => ({
  getToken: (request: NextRequest) => request.headers.get("authorization")?.replace(/^Bearer\s+/, "") ?? null,
  authenticateRequest: mocks.authenticateRequest,
}));

vi.mock("@v1/(lib)/go-bridge", () => ({
  goFetch: mocks.goFetch,
}));

vi.mock("@v1/(schema)/ErrorResponseSchema", () => ({
  ErrResp: {
    parse: ({ code, message }: { code: number, message: string }) => [
      { code, status: code, message },
      { status: code },
    ],
  },
}));

vi.mock("@v1/projects/[projectId]/workspace/data/workspaceRepo", () => ({
  getWorkspaceArtifact: mocks.getWorkspaceArtifact,
  createWorkspaceArtifact: mocks.createWorkspaceArtifact,
}));

vi.mock("@v1/projects/data/projectsRepo", () => ({
  getProjectById: mocks.getProjectById,
}));

const PROJECT_ID = "550e8400-e29b-41d4-a716-446655440000";
const ARTIFACT_ID = "660e8400-e29b-41d4-a716-446655440001";
const USER_ID = "770e8400-e29b-41d4-a716-446655440002";
const MANIFEST_KEY = `artifacts/${USER_ID}/${PROJECT_ID}/${ARTIFACT_ID}/manifest.json`;

const ARTIFACT = {
  id: ARTIFACT_ID,
  object_key_prefix: `artifacts/${USER_ID}/${PROJECT_ID}/${ARTIFACT_ID}/files/`,
  object_key_manifest: MANIFEST_KEY,
};

function makeReq(body?: unknown, auth = "Bearer valid-token"): NextRequest {
  return {
    headers: {
      get: (name: string) => {
        const lower = name.toLowerCase();
        if (lower === "authorization")
          return auth;
        if (lower === "x-request-id")
          return "req-1";
        return null;
      },
    },
    json: () => body !== undefined ? Promise.resolve(body) : Promise.reject(new SyntaxError("No body")),
  } as unknown as NextRequest;
}

function okGoResponse() {
  return new Response(JSON.stringify({ ok: true }), { status: 200 });
}

afterEach(() => {
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

describe("POST /storage/upload", () => {
  beforeEach(() => {
    vi.stubGlobal("crypto", {
      randomUUID: vi.fn()
        .mockReturnValueOnce("upload-entry-uuid")
        .mockReturnValue("artifact-uuid"),
    });
    mocks.authenticateRequest.mockResolvedValue(USER_ID);
    mocks.getProjectById.mockResolvedValue({ id: PROJECT_ID });
  });

  it("既存 artifact がある場合: Go の manifest upsert を呼んで object_key を返す", async () => {
    mocks.getWorkspaceArtifact.mockResolvedValueOnce(ARTIFACT);
    mocks.goFetch.mockResolvedValueOnce(okGoResponse());

    const res = await POST(makeReq({
      project_id: PROJECT_ID,
      sub_dir: "media",
      file_name: "hero.mp4",
      content_type: "video/mp4",
    }));

    expect(res.status).toBe(200);
    const body = await res.json() as Record<string, unknown>;
    expect(body.object_key).toBe(`${ARTIFACT.object_key_prefix}public/media/upload-entry-uuid-hero.mp4`);

    expect(mocks.goFetch).toHaveBeenCalledOnce();
    const [path, options] = mocks.goFetch.mock.calls[0] as [string, {
      method: string
      userId?: string
      body: { manifest_key: string, artifact_id: string, entry: Record<string, unknown> }
    }];
    expect(path).toBe("/storage/workspace/manifest/upsert");
    expect(options.method).toBe("POST");
    expect(options.userId).toBe(USER_ID);
    expect(options.body.manifest_key).toBe(MANIFEST_KEY);
    expect(options.body.artifact_id).toBe(ARTIFACT_ID);
    expect(options.body.entry).toEqual({
      path: "public/media/upload-entry-uuid-hero.mp4",
      object_key: `${ARTIFACT.object_key_prefix}public/media/upload-entry-uuid-hero.mp4`,
      language: "binary",
      bytes: 0,
      mime_type: "video/mp4",
      is_storage_ref: true,
    });
  });

  it("artifact がない場合は新規作成してから Go の manifest upsert を呼ぶ", async () => {
    mocks.getWorkspaceArtifact.mockResolvedValueOnce(null);
    mocks.createWorkspaceArtifact.mockResolvedValueOnce(ARTIFACT);
    mocks.goFetch.mockResolvedValueOnce(okGoResponse());

    const res = await POST(makeReq({
      project_id: PROJECT_ID,
      sub_dir: "audio",
      file_name: "voice.mp3",
      content_type: "audio/mpeg",
    }));

    expect(res.status).toBe(200);
    expect(mocks.createWorkspaceArtifact).toHaveBeenCalledOnce();
    expect(mocks.goFetch).toHaveBeenCalledOnce();
  });

  it("Go backend が失敗したら 502 を返す", async () => {
    mocks.getWorkspaceArtifact.mockResolvedValueOnce(ARTIFACT);
    mocks.goFetch.mockResolvedValueOnce(
      new Response(JSON.stringify({ error: "boom" }), { status: 500 }),
    );

    const res = await POST(makeReq({
      project_id: PROJECT_ID,
      sub_dir: "media",
      file_name: "hero.mp4",
      content_type: "video/mp4",
    }));

    expect(res.status).toBe(502);
  });

  it("プロジェクトが他ユーザー所有なら 404", async () => {
    mocks.getProjectById.mockResolvedValueOnce(null);

    const res = await POST(makeReq({
      project_id: PROJECT_ID,
      sub_dir: "media",
      file_name: "hero.mp4",
      content_type: "video/mp4",
    }));

    expect(res.status).toBe(404);
    expect(mocks.goFetch).not.toHaveBeenCalled();
  });
});
