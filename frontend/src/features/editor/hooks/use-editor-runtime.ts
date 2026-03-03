"use client";

import type * as React from "react";
import type { WorkspaceFile } from "../stores/workspace-store";
import type { CollectedStyle, TailwindConfig } from "../utils/workspace-bundler";

import { useCallback, useEffect, useState } from "react";
import { installDependencies } from "../utils/cdn-module-loader";
import { buildWorkspace } from "../utils/workspace-bundler";

export type CdnFetchError = {
  name: string
  version: string
  error: string
};

type UseEditorRuntimeResult = {
  userComponent: React.ComponentType<Record<string, unknown>> | null
  buildError: string | null
  isInstalling: boolean
  installFetchErrors: CdnFetchError[]
  collectedStyles: CollectedStyle[]
  tailwindConfig: TailwindConfig
  handleInstallDeps: () => Promise<void>
};

const EMPTY_TAILWIND_CONFIG: TailwindConfig = {
  enabled: false,
  themeCSS: "",
  cdnUrl: "",
};

export function useEditorRuntime(workspaceFiles: Map<string, WorkspaceFile>): UseEditorRuntimeResult {
  const [userComponent, setUserComponent] = useState<React.ComponentType<Record<string, unknown>> | null>(null);
  const [buildError, setBuildError] = useState<string | null>(null);
  const [isInstalling, setIsInstalling] = useState(false);
  const [installFetchErrors, setInstallFetchErrors] = useState<CdnFetchError[]>([]);
  const [collectedStyles, setCollectedStyles] = useState<CollectedStyle[]>([]);
  const [tailwindConfig, setTailwindConfig] = useState<TailwindConfig>(EMPTY_TAILWIND_CONFIG);

  useEffect(() => {
    if (workspaceFiles.size === 0)
      return;

    let cancelled = false;
    const timeoutId = setTimeout(() => {
      const result = buildWorkspace(workspaceFiles);
      if (cancelled)
        return;

      setCollectedStyles(result.collectedStyles);
      setTailwindConfig(result.tailwindConfig);

      if (result.Component) {
        setUserComponent(() => result.Component);
        setBuildError(null);
        return;
      }
      setBuildError(result.error);
    }, 500);

    return () => {
      cancelled = true;
      clearTimeout(timeoutId);
    };
  }, [workspaceFiles]);

  const handleInstallDeps = useCallback(async () => {
    const pkgFile = workspaceFiles.get("package.json");
    if (!pkgFile)
      return;

    setIsInstalling(true);
    setBuildError(null);
    setInstallFetchErrors([]);

    try {
      const result = await installDependencies(pkgFile.content);
      setInstallFetchErrors(result.fetchErrors);
      const errors: string[] = [];

      if (result.fetchErrors.length > 0) {
        const warnings = result.fetchErrors
          .map(e => `${e.name}@${e.version}: ${e.error}`)
          .join("\n");
        errors.push(`[Install errors]\n${warnings}`);
      }

      const buildResult = buildWorkspace(workspaceFiles);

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
  }, [workspaceFiles]);

  return {
    userComponent,
    buildError,
    isInstalling,
    installFetchErrors,
    collectedStyles,
    tailwindConfig,
    handleInstallDeps,
  };
}
