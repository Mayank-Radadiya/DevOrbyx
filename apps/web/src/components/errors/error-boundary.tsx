"use client";

import React, { Component, type ReactNode } from "react";
import * as Sentry from "@sentry/nextjs";
import { ErrorState } from "./error-state";

interface ErrorBoundaryProps {
  children: ReactNode;
  fallback?:
    ReactNode | ((props: { error: Error; eventId?: string; reset: () => void }) => ReactNode);
  onError?: (error: Error, info: React.ErrorInfo) => void;
}

interface ErrorBoundaryState {
  hasError: boolean;
  error: Error | null;
  eventId?: string;
}

/**
 * Standard React Error Boundary component.
 * Catches client-side React rendering failures, logs them centrally to Sentry,
 * and renders a safe, accessible fallback UI using ErrorState.
 */
export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = {
      hasError: false,
      error: null,
    };
  }

  static getDerivedStateFromError(error: Error): Partial<ErrorBoundaryState> {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, errorInfo: React.ErrorInfo): void {
    let eventId: string | undefined;
    try {
      eventId = Sentry.captureException(error, {
        extra: { componentStack: errorInfo.componentStack },
      });
      if (eventId) {
        this.setState({ eventId });
      }
    } catch {
      // Fail safely if Sentry capture fails
    }

    if (this.props.onError) {
      this.props.onError(error, errorInfo);
    }
  }

  handleReset = (): void => {
    this.setState({ hasError: false, error: null, eventId: undefined });
  };

  render(): ReactNode {
    if (this.state.hasError && this.state.error) {
      if (typeof this.props.fallback === "function") {
        return this.props.fallback({
          error: this.state.error,
          eventId: this.state.eventId,
          reset: this.handleReset,
        });
      }

      if (this.props.fallback) {
        return this.props.fallback;
      }

      return (
        <ErrorState
          title="Component render error"
          description="An unexpected error occurred while rendering this component."
          eventId={this.state.eventId}
          onRetry={this.handleReset}
        />
      );
    }

    return this.props.children;
  }
}
