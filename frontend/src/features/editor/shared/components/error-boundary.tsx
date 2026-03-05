"use client";

import type * as React from "react";
import type { ReactNode } from "react";
import { AlertTriangleIcon, RefreshCwIcon } from "lucide-react";
import { Component } from "react";
import { Button } from "@/components/ui/button";
import { logEditorEvent } from "../utils/editor-logger";

type Props = {
  children: ReactNode
  fallback?: ReactNode
  onReset?: () => void
  componentName?: string
  projectId?: string | null
};

type State = {
  hasError: boolean
  error: Error | null
  errorInfo: React.ErrorInfo | null
};

export class ErrorBoundary extends Component<Props, State> {
  constructor(props: Props) {
    super(props);
    this.state = { hasError: false, error: null, errorInfo: null };
  }

  static getDerivedStateFromError(error: Error): Partial<State> {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, errorInfo: React.ErrorInfo) {
    this.setState({ errorInfo });
    logEditorEvent("error", "editor.error_boundary.triggered", {
      projectId: this.props.projectId,
      componentName: this.props.componentName ?? "ErrorBoundary",
      errorMessage: error.message,
      componentStack: errorInfo.componentStack,
    });
  }

  handleReset = () => {
    this.setState({ hasError: false, error: null, errorInfo: null });
    this.props.onReset?.();
  };

  render() {
    if (this.state.hasError) {
      if (this.props.fallback) {
        return this.props.fallback;
      }

      return (
        <div className="flex h-full flex-col items-center justify-center bg-(--surface-0) p-8 text-white">
          <div className="w-full max-w-md space-y-6 text-center">
            <div className="mx-auto flex size-16 items-center justify-center rounded-full bg-red-500/10">
              <AlertTriangleIcon className="size-8 text-red-500" />
            </div>

            <div className="space-y-2">
              <h2 className="text-xl font-semibold">Something went wrong</h2>
              <p className="text-sm text-(--text-tertiary)">
                An error occurred in the editor. Your work has been preserved.
              </p>
            </div>

            {process.env.NODE_ENV !== "production" && this.state.error && (
              <div className="max-h-40 overflow-auto rounded-lg bg-(--surface-1) p-4 text-left">
                <p className="font-mono text-xs break-all text-red-400">{this.state.error.message}</p>
                {this.state.errorInfo && (
                  <pre className="mt-2 text-xs whitespace-pre-wrap text-(--text-muted)">
                    {this.state.errorInfo.componentStack}
                  </pre>
                )}
              </div>
            )}

            <div className="flex justify-center gap-3">
              <Button variant="outline" onClick={() => window.location.reload()} className="gap-2">
                <RefreshCwIcon className="size-4" />
                Reload Page
              </Button>
              <Button onClick={this.handleReset}>Try Again</Button>
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}

// HOC for wrapping components with error boundary
export function withErrorBoundary<P extends object>(WrappedComponent: React.ComponentType<P>, fallback?: ReactNode) {
  const displayName = WrappedComponent.displayName || WrappedComponent.name || "Component";

  const ComponentWithErrorBoundary = (props: P) => (
    <ErrorBoundary fallback={fallback}>
      <WrappedComponent {...props} />
    </ErrorBoundary>
  );

  ComponentWithErrorBoundary.displayName = `withErrorBoundary(${displayName})`;

  return ComponentWithErrorBoundary;
}
