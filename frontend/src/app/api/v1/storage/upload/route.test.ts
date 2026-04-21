import type { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { POST } from "./route";

vi.mock("server-only", () => ({}));

const mocks = vi.hoisted(() => ({
  appResponse: vi.fn((body: unknown, init?: { status?: number } | null) => {
    const status = (init as { status?: number } | null)?.status ?? 200;
    return new Response(JSON.stringify(body), { status });
  }),
  readTextFromMinio: vi.fn(),
  uploadToMinio: vi.fn().mockResolvedValue(undefined),
  authenticateRequest: vi.fn(),
  getWorkspaceArtifact: vi.fn(),
  createWorkspaceArtifact: vi.fn(),
}));

vi.mock("@v1/(lib)/apiLogger", () => ({
  apiLogger: () => ({ AppResponse: mocks.appResponse }),
}));

vi.mock("@v1/(lib)/minio", () => ({
  readTextFromMinio: mocks.readTextFromMinio,
  uploadToMinio: mocks.uploadToMinio,
}));

vi.mock("@v1/(lib)/storage", () => ({
  getToken: (request: NextRequest) => request.headers.get("authorization")?.replace(/^Bearer\s+/, "") ?? null,
  authenticateRequest: mocks.authenticateRequest,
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

afterEach(() => {
  vi.clearAllMocks();
  vi.unstubAllGlobals();
  mocks.uploadToMinio.mockResolvedValue(undefined);
});

describe("POST /storage/upload", () => {
  beforeEach(() => {
    vi.stubGlobal("crypto", {
      randomUUID: vi.fn()
        .mockReturnValueOnce("upload-entry-uuid")
        .mockReturnValue("artifact-uuid"),
    });
    mocks.authenticateRequest.mockResolvedValue(USER_ID);
  });

  it("manifest がない場合は storage ref の manifest を新規作成する", async () => {
    mocks.getWorkspaceArtifact.mockResolvedValueOnce(ARTIFACT);
    mocks.readTextFromMinio.mockResolvedValueOnce(null);

    const res = await POST(makeReq({
      project_id: PROJECT_ID,
      sub_dir: "media",
      file_name: "hero.mp4",
      content_type: "video/mp4",
    }));

    expect(res.status).toBe(200);
    const body = await res.json() as Record<string, unknown>;
    expect(body.object_key).toBe(`${ARTIFACT.object_key_prefix}public/media/upload-entry-uuid-hero.mp4`);
    expect(body).not.toHaveProperty("put_url");
    expect(body).not.toHaveProperty("get_url");
    expect(mocks.uploadToMinio).toHaveBeenCalledOnce();
    const call = mocks.uploadToMinio.mock.calls[0] as [{ objectKey: string, body: Uint8Array, contentType: string }];
    expect(call[0].objectKey).toBe(MANIFEST_KEY);
    expect(call[0].contentType).toBe("application/json; charset=utf-8");

    const manifest = JSON.parse(new TextDecoder().decode(call[0].body)) as {
      artifact_id: string
      files: Array<{ path: string, object_key: string, language: string, mime_type?: string, is_storage_ref?: boolean }>
    };
    expect(manifest.artifact_id).toBe(ARTIFACT_ID);
    expect(manifest.files).toEqual([
      {
        path: "public/media/upload-entry-uuid-hero.mp4",
        object_key: `${ARTIFACT.object_key_prefix}public/media/upload-entry-uuid-hero.mp4`,
        language: "binary",
        bytes: 0,
        mime_type: "video/mp4",
        is_storage_ref: true,
      },
    ]);
  });

  it("既存 manifest がある場合は既存 entries を保持して追加する", async () => {
    mocks.getWorkspaceArtifact.mockResolvedValueOnce(ARTIFACT);
    mocks.readTextFromMinio.mockResolvedValueOnce(JSON.stringify({
      version: 1,
      artifact_id: ARTIFACT_ID,
      saved_at: "2026-03-18T00:00:00.000Z",
      files: [
        {
          path: "src/Composition.tsx",
          object_key: `${ARTIFACT.object_key_prefix}src/Composition.tsx`,
          language: "typescript",
          bytes: 100,
        },
      ],
    }));

    await POST(makeReq({
      project_id: PROJECT_ID,
      sub_dir: "audio",
      file_name: "voice.mp3",
      content_type: "audio/mpeg",
    }));

    const call = mocks.uploadToMinio.mock.calls[0] as [{ body: Uint8Array }];
    const manifest = JSON.parse(new TextDecoder().decode(call[0].body)) as {
      files: Array<{ path: string }>
    };
    expect(manifest.files.map(file => file.path)).toEqual([
      "public/audio/upload-entry-uuid-voice.mp3",
      "src/Composition.tsx",
    ]);
  });

  it("manifest が壊れている場合は 500 を返す", async () => {
    mocks.getWorkspaceArtifact.mockResolvedValueOnce(ARTIFACT);
    mocks.readTextFromMinio.mockResolvedValueOnce("not-json");

    const res = await POST(makeReq({
      project_id: PROJECT_ID,
      sub_dir: "media",
      file_name: "hero.mp4",
      content_type: "video/mp4",
    }));

    expect(res.status).toBe(500);
    expect(mocks.uploadToMinio).not.toHaveBeenCalled();
  });
});
