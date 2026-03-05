import { transform } from "sucrase";

type WorkerFile = {
  path: string
  content: string
};

type BuildCheckRequest = {
  type: "build-check"
  requestId: string
  files: WorkerFile[]
};

type BuildCheckResponse = {
  type: "build-check-result"
  requestId: string
  ok: boolean
  error: string | null
};

const ENTRY_POINT = "src/index.tsx";
const SCRIPT_EXTENSIONS = [".tsx", ".ts", ".jsx", ".js"];
const ALL_EXTENSIONS = [...SCRIPT_EXTENSIONS, ".css"];

function normalizePath(path: string): string {
  return path
    .replace(/\\/g, "/")
    .replace(/^\.?\//, "")
    .replace(/\/+/g, "/")
    .replace(/\/$/, "")
    .trim();
}

function dirnamePath(path: string): string {
  const idx = path.lastIndexOf("/");
  return idx > 0 ? path.slice(0, idx) : "";
}

function joinPath(base: string, relative: string): string {
  const parts = (base ? `${base}/${relative}` : relative).split("/");
  const resolved: string[] = [];
  for (const part of parts) {
    if (part === "..") {
      resolved.pop();
    }
    else if (part !== "." && part !== "") {
      resolved.push(part);
    }
  }
  return resolved.join("/");
}

function resolveModulePath(specifier: string, importerPath: string, files: Map<string, WorkerFile>): string | null {
  if (!specifier.startsWith(".") && !specifier.startsWith("/")) {
    return specifier;
  }

  const importerDir = dirnamePath(normalizePath(importerPath));
  const resolved = normalizePath(joinPath(importerDir, specifier));

  if (files.has(resolved))
    return resolved;

  for (const ext of ALL_EXTENSIONS) {
    const withExt = `${resolved}${ext}`;
    if (files.has(withExt))
      return withExt;
  }

  for (const ext of SCRIPT_EXTENSIONS) {
    const indexPath = `${resolved}/index${ext}`;
    if (files.has(indexPath))
      return indexPath;
  }

  return null;
}

function createExternalStubModule(): Record<string, unknown> {
  let proxy: Record<string, unknown>;
  const fn = (() => proxy) as unknown as Record<string, unknown>;
  proxy = new Proxy(fn, {
    get: () => proxy,
    apply: () => proxy,
    construct: () => proxy,
  });
  return proxy;
}

function transpileModule(code: string, filePath: string): string {
  const result = transform(code, {
    transforms: ["typescript", "jsx", "imports"],
    jsxRuntime: "automatic",
    filePath,
  });
  return result.code;
}

function executeModuleGraph(files: Map<string, WorkerFile>, entryPoint: string): void {
  const moduleCache = new Map<string, Record<string, unknown>>();
  const externalCache = new Map<string, Record<string, unknown>>();

  function getExternal(specifier: string): Record<string, unknown> {
    const cached = externalCache.get(specifier);
    if (cached)
      return cached;
    const next = createExternalStubModule();
    externalCache.set(specifier, next);
    return next;
  }

  function localRequire(specifier: string, importerPath: string): Record<string, unknown> {
    const resolved = resolveModulePath(specifier, importerPath, files);
    if (!resolved) {
      throw new Error(`Module not found: "${specifier}" (imported from ${importerPath})`);
    }

    if (!resolved.startsWith(".") && !resolved.startsWith("/")) {
      return getExternal(resolved);
    }

    const cached = moduleCache.get(resolved);
    if (cached) {
      return cached;
    }

    const file = files.get(resolved);
    if (!file) {
      throw new Error(`File not found: "${resolved}" (imported from ${importerPath})`);
    }

    if (resolved.endsWith(".css")) {
      const emptyCssModule = { default: {}, __esModule: true };
      moduleCache.set(resolved, emptyCssModule);
      return emptyCssModule;
    }

    const moduleObj = { exports: {} as Record<string, unknown> };
    moduleCache.set(resolved, moduleObj.exports);

    const transpiledCode = transpileModule(file.content, resolved);
    const requireFn = (childSpecifier: string) => localRequire(childSpecifier, resolved);

    // eslint-disable-next-line no-new-func
    const factory = new Function(
      "require",
      "module",
      "exports",
      "__filename",
      transpiledCode,
    );

    factory(requireFn, moduleObj, moduleObj.exports, resolved);

    moduleCache.set(resolved, moduleObj.exports);
    return moduleObj.exports;
  }

  localRequire(`./${entryPoint}`, "");
}

function handleBuildCheck(files: WorkerFile[]): BuildCheckResponse["error"] {
  const fileMap = new Map<string, WorkerFile>();
  for (const file of files) {
    fileMap.set(normalizePath(file.path), {
      path: normalizePath(file.path),
      content: file.content,
    });
  }

  if (!fileMap.has(ENTRY_POINT)) {
    return `Entry point not found: ${ENTRY_POINT}`;
  }

  try {
    executeModuleGraph(fileMap, ENTRY_POINT);
    return null;
  }
  catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
}

type WorkerGlobalLike = {
  onmessage: ((event: MessageEvent<BuildCheckRequest>) => void) | null
  postMessage: (message: BuildCheckResponse) => void
};

const workerGlobal = globalThis as unknown as WorkerGlobalLike;

workerGlobal.onmessage = (event: MessageEvent<BuildCheckRequest>) => {
  const payload = event.data;
  if (!payload || payload.type !== "build-check")
    return;

  const error = handleBuildCheck(payload.files);
  const response: BuildCheckResponse = {
    type: "build-check-result",
    requestId: payload.requestId,
    ok: error === null,
    error,
  };
  workerGlobal.postMessage(response);
};
