import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Mock buildWorkspace before importing the hook
vi.mock("../../services/workspace-bundler", () => ({
  buildWorkspace: vi.fn(() => ({
    Component: null,
    error: null,
    collectedStyles: [],
    tailwindConfig: { enabled: false, themeCSS: "", cdnUrl: "" },
  })),
}));

// Track created worker instances to trigger onmessage from tests
const workerInstances: Array<{
  onmessage: ((event: MessageEvent) => void) | null
  onerror: ((event: ErrorEvent) => void) | null
  postMessage: ReturnType<typeof vi.fn>
  terminate: ReturnType<typeof vi.fn>
  lastPostData: unknown
}> = [];

vi.stubGlobal("Worker", class MockWorker {
  onmessage: ((event: MessageEvent) => void) | null = null;
  onerror: ((event: ErrorEvent) => void) | null = null;
  postMessage = vi.fn((data: unknown) => { this.lastPostData = data; });
  terminate = vi.fn();
  lastPostData: unknown = null;

  constructor() {
    workerInstances.push(this);
  }
});

// Access the mocked module for per-test overrides
const { buildWorkspace } = await import("../../services/workspace-bundler");
const mockedBuildWorkspace = vi.mocked(buildWorkspace);

// Import after mocks are set up
const { useEditorRuntime } = await import("../use-editor-runtime");

type WorkspaceFile = {
  path: string
  content: string
  language: string
  readOnly?: boolean
};

function makeFileMap(files: Array<{ path: string, content: string }>): Map<string, WorkspaceFile> {
  const map = new Map<string, WorkspaceFile>();
  for (const f of files) {
    map.set(f.path, { path: f.path, content: f.content, language: "typescript" });
  }
  return map;
}

/** Simulate the worker responding with a successful build check */
function respondWorkerOk(instance: (typeof workerInstances)[number]) {
  const posted = instance.lastPostData as { requestId: string } | null;
  if (!posted || !instance.onmessage)
    return;
  instance.onmessage(
    new MessageEvent("message", {
      data: { type: "build-check-result", requestId: posted.requestId, ok: true, error: null },
    }),
  );
}

describe("useEditorRuntime", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.useFakeTimers();
    workerInstances.length = 0;
    mockedBuildWorkspace.mockReturnValue({
      Component: null,
      error: null,
      collectedStyles: [],
      tailwindConfig: { enabled: false, themeCSS: "", cdnUrl: "" },
    });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("初期状態: isBuilding=false, buildError=null, userComponent=null", () => {
    const emptyFiles = new Map<string, WorkspaceFile>();
    const { result } = renderHook(() => useEditorRuntime(emptyFiles, null));

    expect(result.current.isBuilding).toBe(false);
    expect(result.current.buildError).toBeNull();
    expect(result.current.userComponent).toBeNull();
  });

  it("ファイルが存在すると isBuilding が true になる", () => {
    const files = makeFileMap([{ path: "src/index.tsx", content: "export default () => null" }]);
    const { result } = renderHook(() => useEditorRuntime(files, "proj-1"));

    expect(result.current.isBuilding).toBe(true);
  });

  it("ビルド成功時に Component と collectedStyles が設定される", async () => {
    const DummyComponent = () => null;
    DummyComponent.displayName = "DummyComponent";

    mockedBuildWorkspace.mockReturnValue({
      Component: DummyComponent,
      error: null,
      collectedStyles: [{ path: "src/style.css", css: ".a{}" }],
      tailwindConfig: { enabled: true, themeCSS: "body{}", cdnUrl: "https://cdn" },
    });

    const files = makeFileMap([{ path: "src/index.tsx", content: "export default () => null" }]);
    const { result } = renderHook(() => useEditorRuntime(files, "proj-1"));

    // Advance past debounce (500ms)
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2100);
    });

    // Worker was created and postMessage was called; simulate ok response
    expect(workerInstances).toHaveLength(1);
    await act(async () => {
      respondWorkerOk(workerInstances[0]!);
      // Flush microtasks so the promise chain resolves
      await vi.advanceTimersByTimeAsync(0);
    });

    expect(result.current.userComponent).toBe(DummyComponent);
    expect(result.current.buildError).toBeNull();
    expect(result.current.isBuilding).toBe(false);
    expect(result.current.collectedStyles).toEqual([{ path: "src/style.css", css: ".a{}" }]);
    expect(result.current.tailwindConfig).toEqual({ enabled: true, themeCSS: "body{}", cdnUrl: "https://cdn" });
  });

  it("ビルドエラー時に buildError が設定される", async () => {
    mockedBuildWorkspace.mockReturnValue({
      Component: null,
      error: "Syntax error at line 1",
      collectedStyles: [],
      tailwindConfig: { enabled: false, themeCSS: "", cdnUrl: "" },
    });

    const files = makeFileMap([{ path: "src/index.tsx", content: "bad code" }]);
    const { result } = renderHook(() => useEditorRuntime(files, "proj-1"));

    await act(async () => {
      await vi.advanceTimersByTimeAsync(2100);
    });

    expect(workerInstances).toHaveLength(1);
    await act(async () => {
      respondWorkerOk(workerInstances[0]!);
      await vi.advanceTimersByTimeAsync(0);
    });

    expect(result.current.buildError).toBe("Syntax error at line 1");
    expect(result.current.userComponent).toBeNull();
    expect(result.current.isBuilding).toBe(false);
  });

  it("空ファイルマップでは isBuilding が false のまま", () => {
    const emptyFiles = new Map<string, WorkspaceFile>();
    const { result } = renderHook(() => useEditorRuntime(emptyFiles, "proj-1"));

    expect(result.current.isBuilding).toBe(false);
    expect(result.current.buildError).toBeNull();
  });

  it("stopBuild でビルドをキャンセルできる", () => {
    const files = makeFileMap([{ path: "src/index.tsx", content: "code" }]);
    const { result } = renderHook(() => useEditorRuntime(files, "proj-1"));

    expect(result.current.isBuilding).toBe(true);

    act(() => {
      result.current.stopBuild();
    });

    expect(result.current.isBuilding).toBe(false);
    expect(result.current.buildError).toBe("Build cancelled by user.");
  });
});
