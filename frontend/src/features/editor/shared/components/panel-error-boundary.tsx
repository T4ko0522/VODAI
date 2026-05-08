"use client";

import type * as React from "react";

import type { ReactNode } from "react";
import { AlertTriangle, RefreshCw } from "lucide-react";
import { Component } from "react";
import { Button } from "@/components/ui/button";
import { logEditorEvent } from "../utils/editor-logger";

type Props = {
  children: ReactNode
  fallbackTitle?: string
  onReset?: () => void
  componentName?: string
  projectId?: string | null
};

type State = {
  hasError: boolean
  error: Error | null
};

export class PanelErrorBoundary extends Component<Props, State> {
  constructor(props: Props) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, errorInfo: React.ErrorInfo) {
    logEditorEvent("error", "editor.error_boundary.triggered", {
      projectId: this.props.projectId,
      componentName: this.props.componentName ?? this.props.fallbackTitle ?? "PanelErrorBoundary",
      errorMessage: error.message,
      componentStack: errorInfo.componentStack,
    });
  }

  handleReset = () => {
    this.setState({ hasError: false, error: null });
    this.props.onReset?.();
  };

  render() {
    if (this.state.hasError) {
      return (
        <div className="flex h-full flex-col items-center justify-center p-6 text-center">
          <div className="mb-4 flex size-12 items-center justify-center rounded-full bg-red-500/10">
            <AlertTriangle className="size-6 text-red-500" />
          </div>
          <h3 className="mb-2 text-sm font-medium text-(--text-secondary)">
            {this.props.fallbackTitle || "Something went wrong"}
          </h3>
          <p className="mb-4 max-w-[200px] text-xs text-(--text-muted)">
            {this.state.error?.message || "An unexpected error occurred in this panel."}
          </p>
          <Button type="button" variant="outline" size="sm" onClick={this.handleReset} className="gap-2 bg-transparent">
            <RefreshCw className="size-3" />
            Try Again
          </Button>
        </div>
      );
    }

    return this.props.children;
  }
}
