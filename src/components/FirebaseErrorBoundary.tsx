import React from 'react';
import { AlertTriangle, RotateCw } from 'lucide-react';

interface State {
  hasError: boolean;
  message: string;
}

export class FirebaseErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): State {
    return {
      hasError: true,
      message: error?.message || 'An unexpected application error occurred.',
    };
  }

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    let parsedDetail: string | null = null;
    try {
      const obj = JSON.parse(this.state.message) as { error?: string; operationType?: string; path?: string };
      if (obj && obj.error) {
        parsedDetail = `Firestore ${obj.operationType || 'operation'} on "${obj.path || 'unknown'}" failed: ${obj.error}`;
      }
    } catch {
      parsedDetail = null;
    }

    return (
      <div className="min-h-screen bg-[#F8FAFC] dark:bg-slate-950 flex items-center justify-center p-6">
        <div className="max-w-lg w-full bg-white dark:bg-slate-900 border border-red-200 dark:border-red-900 rounded-2xl p-6 space-y-4 shadow-sm">
          <div className="flex items-center gap-3 text-red-700 dark:text-red-400">
            <AlertTriangle className="w-6 h-6 shrink-0" />
            <h2 className="text-base font-bold">Synchronization or Runtime Error Caught</h2>
          </div>
          <p className="text-xs text-slate-600 dark:text-slate-300 break-words">
            {parsedDetail || this.state.message}
          </p>
          <button
            type="button"
            onClick={() => this.setState({ hasError: false, message: '' })}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#18243A] hover:bg-[#087CEB] rounded-lg"
          >
            <RotateCw className="w-3.5 h-3.5" />
            Recover Workspace
          </button>
        </div>
      </div>
    );
  }
}
