import React from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';
import { logDebugError } from '../lib/debugLog';

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): State {
    let readable = error?.message || 'An unexpected interface error occurred.';
    try {
      const parsed = JSON.parse(readable);
      if (parsed && parsed.error && parsed.operationType) {
        readable = `Data access error (${parsed.operationType}): ${parsed.error}`;
      }
    } catch {
      // Standard error string
    }
    return { hasError: true, message: readable };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    console.error('RIVO ErrorBoundary caught error:', error, info);
    logDebugError({
      screen: 'App Root',
      message: error?.message || 'Unexpected root error',
      stack: [error?.stack, info?.componentStack].filter(Boolean).join('\n'),
    });
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-[100dvh] bg-[#070A10] text-white flex items-center justify-center p-6">
          <div className="max-w-md w-full bg-[#111A28] border border-[#24364A] rounded-2xl p-6 text-center space-y-4">
            <div className="w-12 h-12 rounded-xl bg-[#087FFF]/15 border border-[#087FFF]/30 flex items-center justify-center mx-auto text-[#38B6FF]">
              <AlertTriangle className="w-6 h-6" />
            </div>
            <h2 className="text-xl font-semibold">Something interrupted this view</h2>
            <p className="text-sm text-[#91A1B5] leading-relaxed break-words">
              {this.state.message}
            </p>
            <button
              type="button"
              onClick={() => {
                this.setState({ hasError: false, message: '' });
                window.location.reload();
              }}
              className="inline-flex items-center justify-center gap-2 min-h-[44px] px-5 py-2.5 rounded-xl bg-[#087FFF] hover:bg-[#38B6FF] text-white text-sm font-semibold whitespace-nowrap cursor-pointer"
            >
              <RotateCcw className="w-4 h-4" />
              Reload this screen
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
