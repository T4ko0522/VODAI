"use client";

import type * as React from "react";
import type { WorkspaceFile } from "../stores/workspace-store";
import type { BuildResult } from "../utils/workspace-bundler";

import { useCallback, useEffect, useRef, useState } from "react";
import { installDependencies } from "../utils/cdn-module-loader";
import { buildWorkspace } from "../utils/workspace-bundler";

type UseEditorRuntimeResult = {
  userComponent: React.ComponentType<Record<string, unknown>> | null
  buildError: string | null
  isInstalling: boolean
  handleInstallDeps: () => Promise<void>
};

export function useEditorRuntime(workspaceFiles: Map<string, WorkspaceFile>): UseEditorRuntimeResult {
  const [userComponent, setUserComponent] = useState<React.ComponentType<Record<string, unknown>> | null>(null);
  const [buildError, setBuildError] = useState<string | null>(null);
  const [isInstalling, setIsInstalling] = useState(false);
  const cleanupRef = useRef<BuildResult["cleanup"] | null>(null);

  const applyBuildResult = useCallback((result: BuildResult) => {
    cleanupRef.current = result.cleanup;
    if (result.Component) {
      setUserComponent(() => result.Component);
      setBuildError(null);
      return;
    }
    setBuildError(result.error);
  }, []);

  useEffect(() => {
    if (workspaceFiles.size === 0)
      return;

    let cancelled = false;
    const timeoutId = setTimeout(() => {
      cleanupRef.current?.();
      const result = buildWorkspace(workspaceFiles);
      if (cancelled)
        return;
      applyBuildResult(result);
    }, 500);

    return () => {
      cancelled = true;
      clearTimeout(timeoutId);
    };
  }, [applyBuildResult, workspaceFiles]);

  useEffect(() => {
    return () => {
      cleanupRef.current?.();
    };
  }, []);

  const handleInstallDeps = useCallback(async () => {
    const pkgFile = workspaceFiles.get("package.json");
    if (!pkgFile)
      return;

    setIsInstalling(true);
    setBuildError(null);

    try {
      const result = await installDependencies(pkgFile.content);
      if (result.fetchErrors.length > 0) {
        const warnings = result.fetchErrors
          .map(e => `${e.name}@${e.version}: ${e.error}`)
          .join("\n");
        setBuildError(`[Install errors]\n${warnings}`);
      }

      cleanupRef.current?.();
      const buildResult = buildWorkspace(workspaceFiles);
      cleanupRef.current = buildResult.cleanup;

      if (buildResult.Component) {
        setUserComponent(() => buildResult.Component);
        if (!buildResult.error) {
          setBuildError(prev => prev ?? null);
        }
      }
      else if (buildResult.error) {
        setBuildError(prev =>
          prev ? `${prev}\n\n${buildResult.error}` : buildResult.error,
        );
      }
    }
    finally {
      setIsInstalling(false);
    }
  }, [workspaceFiles]);

  return {
    userComponent,
    buildError,
    isInstalling,
    handleInstallDeps,
  };
}
