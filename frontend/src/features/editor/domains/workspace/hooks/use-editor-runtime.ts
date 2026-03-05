"use client";

import type * as React from "react";
import type { CollectedStyle, TailwindConfig } from "../services/workspace-bundler";
import type { WorkspaceFile } from "../state/workspace-store";

import { useCallback, useEffect, useReducer, useRef, useState } from "react";
import { installDependencies } from "../services/cdn-module-loader";
import { buildWorkspace } from "../services/workspace-bundler";

export type CdnFetchError = {
  name: string
  version: string
  error: string
};

type UseEditorRuntimeResult = {
  userComponent: React.ComponentType<Record<string, unknown>> | null
  buildError: string | null
  isBuilding: boolean
  isInstalling: boolean
  installFetchErrors: CdnFetchError[]
  collectedStyles: CollectedStyle[]
  tailwindConfig: TailwindConfig
  stopBuild: () => void
  handleInstallDeps: () => Promise<void>
};

type WorkerBuildCheckResult = {
  ok: boolean
  error: string | null
};

const EMPTY_TAILWIND_CONFIG: TailwindConfig = {
  enabled: false,
  themeCSS: "",
  cdnUrl: "",
};

const WORKER_BUILD_TIMEOUT_MS = 10_000;

function serializeWorkspaceFiles(files: Map<string, WorkspaceFile>): Array<{ path: string, content: string }> {
  const serialized: Array<{ path: string, content: string }> = [];
  for (const file of files.values()) {
    serialized.push({ path: file.path, content: file.content });
  }
  return serialized;
}

function runBuildCheckInWorker(
  files: Map<string, WorkspaceFile>,
  timeoutMs: number,
): { worker: Worker | null, result: Promise<WorkerBuildCheckResult> } {
  if (typeof Worker === "undefined") {
    return {
      worker: null,
      result: Promise.resolve({ ok: true, error: null }),
    };
  }

  const worker = new Worker(
    new URL("../workers/workspace-build-worker.ts", import.meta.url),
    { type: "module" },
  );
  const requestId = `${Date.now()}-${Math.random().toString(36).slice(2)}`;

  const result = new Promise<WorkerBuildCheckResult>((resolve) => {
    const timeoutId = setTimeout(() => {
      resolve({
        ok: false,
        error: `Build execution timed out after ${Math.floor(timeoutMs / 1000)}s in Web Worker.`,
      });
      worker.terminate();
    }, timeoutMs);

    worker.onmessage = (event: MessageEvent<{ type: string, requestId: string, ok: boolean, error: string | null }>) => {
      if (!event.data || event.data.type !== "build-check-result" || event.data.requestId !== requestId)
        return;
      clearTimeout(timeoutId);
      resolve({
        ok: event.data.ok,
        error: event.data.error,
      });
    };

    worker.onerror = () => {
      clearTimeout(timeoutId);
      resolve({
        ok: false,
        error: "Build worker crashed while executing workspace code.",
      });
      worker.terminate();
    };
  });

  worker.postMessage({
    type: "build-check",
    requestId,
    files: serializeWorkspaceFiles(files),
  });

  return { worker, result };
}

export function useEditorRuntime(
  workspaceFiles: Map<string, WorkspaceFile>,
  projectId: string | null,
): UseEditorRuntimeResult {
  const [userComponent, setUserComponent] = useState<React.ComponentType<Record<string, unknown>> | null>(null);
  const [buildError, setBuildError] = useState<string | null>(null);
  const [isBuilding, setIsBuilding] = useReducer((_prev: boolean, next: boolean) => next, false);
  const [isInstalling, setIsInstalling] = useState(false);
  const [installFetchErrors, setInstallFetchErrors] = useState<CdnFetchError[]>([]);
  const [collectedStyles, setCollectedStyles] = useState<CollectedStyle[]>([]);
  const [tailwindConfig, setTailwindConfig] = useState<TailwindConfig>(EMPTY_TAILWIND_CONFIG);
  const debounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const buildTicketRef = useRef(0);
  const lastCompletedBuildTicketRef = useRef(0);
  const activeBuildWorkerRef = useRef<Worker | null>(null);

  const updateIsBuilding = useCallback((next: boolean) => {
    setIsBuilding(next);
  }, []);

  const terminateActiveBuildWorker = useCallback(() => {
    if (activeBuildWorkerRef.current) {
      activeBuildWorkerRef.current.terminate();
      activeBuildWorkerRef.current = null;
    }
  }, []);

  const stopBuild = useCallback(() => {
    const cancelledTicket = buildTicketRef.current;
    buildTicketRef.current += 1;
    terminateActiveBuildWorker();
    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
    updateIsBuilding(false);
    if (lastCompletedBuildTicketRef.current !== cancelledTicket) {
      setBuildError("Build cancelled by user.");
    }
  }, [terminateActiveBuildWorker, updateIsBuilding]);

  useEffect(() => {
    if (workspaceFiles.size === 0) {
      updateIsBuilding(false);
      return;
    }

    const ticket = ++buildTicketRef.current;
    updateIsBuilding(true);

    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }

    const timeoutId = setTimeout(() => {
      debounceTimerRef.current = null;
      void (async () => {
        terminateActiveBuildWorker();
        const { worker, result: checkResultPromise } = runBuildCheckInWorker(
          workspaceFiles,
          WORKER_BUILD_TIMEOUT_MS,
        );
        if (worker) {
          activeBuildWorkerRef.current = worker;
        }

        const checkResult = await checkResultPromise;
        if (activeBuildWorkerRef.current === worker) {
          activeBuildWorkerRef.current = null;
        }
        worker?.terminate();

        if (ticket !== buildTicketRef.current) {
          return;
        }

        if (!checkResult.ok) {
          lastCompletedBuildTicketRef.current = ticket;
          setBuildError(checkResult.error ?? "Build failed in Web Worker.");
          updateIsBuilding(false);
          return;
        }

        const result = buildWorkspace(workspaceFiles, { projectId });
        if (ticket !== buildTicketRef.current) {
          return;
        }

        lastCompletedBuildTicketRef.current = ticket;
        setCollectedStyles(result.collectedStyles);
        setTailwindConfig(result.tailwindConfig);

        if (result.Component) {
          setUserComponent(() => result.Component);
          setBuildError(null);
          updateIsBuilding(false);
          return;
        }
        setBuildError(result.error);
        updateIsBuilding(false);
      })();
    }, 500);
    debounceTimerRef.current = timeoutId;

    return () => {
      clearTimeout(timeoutId);
      terminateActiveBuildWorker();
      if (debounceTimerRef.current === timeoutId) {
        debounceTimerRef.current = null;
      }
    };
  }, [workspaceFiles, projectId, terminateActiveBuildWorker, updateIsBuilding]);

  const handleInstallDeps = useCallback(async () => {
    const pkgFile = workspaceFiles.get("package.json");
    if (!pkgFile)
      return;

    setIsInstalling(true);
    setBuildError(null);
    setInstallFetchErrors([]);

    try {
      const result = await installDependencies(pkgFile.content, { projectId });
      setInstallFetchErrors(result.fetchErrors);
      const errors: string[] = [];

      if (result.fetchErrors.length > 0) {
        const warnings = result.fetchErrors
          .map(e => `${e.name}@${e.version}: ${e.error}`)
          .join("\n");
        errors.push(`[Install errors]\n${warnings}`);
      }

      const buildResult = buildWorkspace(workspaceFiles, { projectId });

      setCollectedStyles(buildResult.collectedStyles);
      setTailwindConfig(buildResult.tailwindConfig);

      if (buildResult.Component) {
        setUserComponent(() => buildResult.Component);
      }
      if (buildResult.error) {
        errors.push(buildResult.error);
      }

      setBuildError(errors.length > 0 ? errors.join("\n\n") : null);
    }
    finally {
      setIsInstalling(false);
    }
  }, [workspaceFiles, projectId]);

  return {
    userComponent,
    buildError,
    isBuilding,
    isInstalling,
    installFetchErrors,
    collectedStyles,
    tailwindConfig,
    stopBuild,
    handleInstallDeps,
  };
}
