import React from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';

interface AppErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
  reloading: boolean;
}

export class AppErrorBoundary extends React.Component<
  { children: React.ReactNode },
  AppErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = {
      hasError: false,
      errorMessage: '',
      reloading: false,
    };
  }

  static getDerivedStateFromError(error: Error): AppErrorBoundaryState {
    return {
      hasError: true,
      errorMessage: error?.message || 'An unexpected error occurred while rendering the interface.',
      reloading: false,
    };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#090D16] text-slate-100 flex items-center justify-center p-6">
          <div className="w-full max-w-md rounded-xl border border-red-500/40 bg-[#0F1623] p-6 space-y-4 shadow-2xl">
            <div className="flex items-start gap-3">
              <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-red-400" />
              <div className="space-y-1">
                <h1 className="font-display text-base font-bold text-slate-100">
                  Interface Error
                </h1>
                <p className="text-xs leading-relaxed text-slate-400">
                  {this.state.errorMessage}
                </p>
              </div>
            </div>
            <button
              type="button"
              disabled={this.state.reloading}
              onClick={() => {
                this.setState({ reloading: true });
                window.setTimeout(() => window.location.reload(), 180);
              }}
              className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-emerald-500 px-4 py-2.5 text-xs font-semibold text-slate-950 hover:bg-emerald-400 disabled:opacity-80 transition-colors"
            >
              <RefreshCw className={`h-4 w-4 ${this.state.reloading ? 'animate-spin' : ''}`} />
              <span>{this.state.reloading ? 'Reloading...' : 'Reload Application'}</span>
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
