import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

export interface ErrorBoundaryProps {
  children: ReactNode;
  fallback?: ReactNode;
  title?: string;
}

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = {
    hasError: false,
    message: '',
  };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error?.message || 'Unexpected rendering error.',
    };
  }

  componentDidCatch(_error: Error, _info: ErrorInfo): void {
    // Error state is captured cleanly in getDerivedStateFromError for UI recovery.
  }

  private handleReset = () => {
    this.setState({ hasError: false, message: '' });
  };

  render(): ReactNode {
    if (!this.state.hasError) {
      return this.props.children;
    }

    if (this.props.fallback !== undefined) {
      return this.props.fallback;
    }

    return (
      <div
        role="alert"
        className="flex min-h-screen flex-col items-center justify-center bg-basalt px-6 text-center font-sans text-glacial"
      >
        <div className="mist-pane-strong w-full max-w-md rounded-sm border border-rust/40 p-6">
          <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-sm border border-rust/40 bg-rust/15 text-rust">
            <AlertTriangle className="h-5 w-5" strokeWidth={1.5} />
          </div>
          <h1 className="mt-4 font-display text-xl italic text-glacial">
            {this.props.title ?? 'FrostLedger Recovery Mode'}
          </h1>
          <p className="mt-2 text-xs leading-relaxed text-lichen">
            {this.state.message}
          </p>
          <div className="mt-5 flex items-center justify-center gap-3">
            <button
              type="button"
              onClick={this.handleReset}
              className="inline-flex items-center gap-1.5 rounded-sm border border-stream/50 bg-stream/20 px-3.5 py-2 text-xs font-medium text-glacial transition-colors hover:bg-stream/30"
            >
              <RotateCcw className="h-3.5 w-3.5" strokeWidth={1.5} />
              Retry Render
            </button>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="rounded-sm border border-lichen/25 px-3.5 py-2 text-xs text-lichen transition-colors hover:text-glacial"
            >
              Reload Page
            </button>
          </div>
        </div>
      </div>
    );
  }
}
