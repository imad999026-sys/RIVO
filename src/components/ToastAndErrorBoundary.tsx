import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, Info, RotateCcw, X, XCircle } from 'lucide-react';
import { logDebugError } from '../lib/debugLog';

// ============================================================================
// GLOBAL TOAST SYSTEM (Success / Error / Info feedback for every button action)
// ============================================================================
export type ToastKind = 'success' | 'error' | 'info';

export interface ToastAction {
  label: string;
  onClick: () => void;
}

export interface ToastItem {
  id: string;
  kind: ToastKind;
  title: string;
  description?: string;
  action?: ToastAction;
}

interface ToastContextValue {
  push: (kind: ToastKind, title: string, description?: string, action?: ToastAction) => void;
  success: (title: string, description?: string, action?: ToastAction) => void;
  error: (title: string, description?: string, action?: ToastAction) => void;
  info: (title: string, description?: string, action?: ToastAction) => void;
  dismiss: (id: string) => void;
}

const noop = () => {};
const ToastContext = createContext<ToastContextValue>({
  push: noop,
  success: noop,
  error: noop,
  info: noop,
  dismiss: noop,
});

// Module-level bridge so non-React helpers & global error handlers can trigger toasts safely
let globalToastBridge: ToastContextValue | null = null;
let signInScreenActive = false;

export function setSignInScreenActive(active: boolean): void {
  signInScreenActive = Boolean(active);
}

export function isSignInScreenActive(): boolean {
  return signInScreenActive;
}

export function showGlobalToast(
  kind: ToastKind,
  title: string,
  description?: string,
  action?: ToastAction
): void {
  // Never surface non-auth room/item/404 red error toasts on top of the Sign-In screen
  if (signInScreenActive && kind === 'error') {
    logDebugError({
      channel: 'system',
      screen: 'Sign In',
      message: `Suppressed non-auth toast on Sign-In: ${title}${description ? ` — ${description}` : ''}`,
    });
    return;
  }
  globalToastBridge?.push(kind, title, description, action);
}

export function useToast(): ToastContextValue {
  return useContext(ToastContext);
}

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const timersRef = useRef<Map<string, number>>(new Map());

  const dismiss = useCallback((id: string) => {
    const timer = timersRef.current.get(id);
    if (timer) {
      window.clearTimeout(timer);
      timersRef.current.delete(id);
    }
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const push = useCallback(
    (kind: ToastKind, title: string, description?: string, action?: ToastAction) => {
      const id = `toast_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      setToasts((prev) => [{ id, kind, title, description, action }, ...prev].slice(0, 4));
      const duration = action ? 6500 : kind === 'error' ? 5200 : 3400;
      const timer = window.setTimeout(() => {
        timersRef.current.delete(id);
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, duration);
      timersRef.current.set(id, timer);
    },
    []
  );

  const api = React.useMemo<ToastContextValue>(
    () => ({
      push,
      success: (title, description, action) => push('success', title, description, action),
      error: (title, description, action) => push('error', title, description, action),
      info: (title, description, action) => push('info', title, description, action),
      dismiss,
    }),
    [push, dismiss]
  );

  useEffect(() => {
    globalToastBridge = api;
    return () => {
      if (globalToastBridge === api) globalToastBridge = null;
      for (const timer of timersRef.current.values()) {
        window.clearTimeout(timer);
      }
      timersRef.current.clear();
    };
  }, [api]);

  return (
    <ToastContext.Provider value={api}>
      {children}
      {toasts.length > 0 && (
        <div
          aria-live="polite"
          className="fixed top-4 right-4 z-[90] flex flex-col gap-2 max-w-[340px] w-[calc(100vw-2rem)] pointer-events-none"
        >
          {toasts.map((t) => {
            const borderClass =
              t.kind === 'success'
                ? 'border-emerald-400/45 bg-[#0C1920]/95'
                : t.kind === 'error'
                  ? 'border-rose-400/50 bg-[#1F0F18]/95'
                  : 'border-[#38B6FF]/45 bg-[#0D1626]/95';
            const Icon =
              t.kind === 'success'
                ? CheckCircle2
                : t.kind === 'error'
                  ? XCircle
                  : Info;
            const iconClass =
              t.kind === 'success'
                ? 'text-emerald-400'
                : t.kind === 'error'
                  ? 'text-rose-400'
                  : 'text-[#38B6FF]';

            return (
              <div
                key={t.id}
                className={`pointer-events-auto flex items-start gap-2.5 rounded-2xl border px-3.5 py-3 shadow-2xl backdrop-blur-xl transition-opacity duration-200 ${borderClass}`}
              >
                <Icon className={`w-4 h-4 shrink-0 mt-0.5 ${iconClass}`} />
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-semibold text-white leading-snug break-words">
                    {t.title}
                  </p>
                  {t.description && (
                    <p className="text-[11px] text-[#C7D0DA]/80 mt-0.5 leading-snug break-words">
                      {t.description}
                    </p>
                  )}
                  {t.action && (
                    <button
                      type="button"
                      onClick={() => {
                        t.action?.onClick();
                        dismiss(t.id);
                      }}
                      className="mt-2 inline-flex items-center px-3 py-1 rounded-full bg-amber-400 hover:bg-amber-300 text-slate-950 text-[11px] font-extrabold cursor-pointer transition-colors"
                    >
                      {t.action.label}
                    </button>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => dismiss(t.id)}
                  aria-label="Dismiss notification"
                  className="text-[#91A1B5] hover:text-white p-0.5 cursor-pointer shrink-0"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            );
          })}
        </div>
      )}
    </ToastContext.Provider>
  );
}

// ============================================================================
// PER-SCREEN ERROR BOUNDARY WITH IN-PLACE RETRY (Never white-screens the app)
// ============================================================================
interface ScreenErrorBoundaryProps {
  screenName: string;
  children: React.ReactNode;
  onRetry?: () => void;
}

interface ScreenErrorBoundaryState {
  hasError: boolean;
  message: string;
  retryCount: number;
}

export class ScreenErrorBoundary extends React.Component<
  ScreenErrorBoundaryProps,
  ScreenErrorBoundaryState
> {
  constructor(props: ScreenErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, message: '', retryCount: 0 };
  }

  static getDerivedStateFromError(error: Error): Partial<ScreenErrorBoundaryState> {
    let readable = error?.message || 'Unexpected display error.';
    try {
      const parsed = JSON.parse(readable);
      if (parsed && parsed.error && parsed.operationType) {
        readable = `Data error (${parsed.operationType}): ${parsed.error}`;
      }
    } catch {
      // Plain error string
    }
    return { hasError: true, message: readable };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    console.error(`[RIVO ScreenErrorBoundary:${this.props.screenName}]`, error, info);
    logDebugError({
      screen: this.props.screenName,
      message: error?.message || 'Unexpected display error',
      stack: [error?.stack, info?.componentStack].filter(Boolean).join('\n'),
    });
  }

  private handleRetry = (): void => {
    const isModuleError =
      /importing a module script failed|failed to fetch dynamically imported module|error loading dynamically imported module|loading chunk/i.test(
        this.state.message || ''
      );
    if (isModuleError && typeof window !== 'undefined') {
      window.location.reload();
      return;
    }
    this.setState((prev) => ({
      hasError: false,
      message: '',
      retryCount: prev.retryCount + 1,
    }));
    this.props.onRetry?.();
  };

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-[45dvh] flex items-center justify-center p-4">
          <div className="max-w-md w-full bg-[#111A28] border border-[#24364A] rounded-2xl p-6 text-center space-y-4 shadow-xl">
            <div className="w-12 h-12 rounded-xl bg-amber-500/15 border border-amber-400/35 flex items-center justify-center mx-auto text-amber-300">
              <AlertTriangle className="w-6 h-6" />
            </div>
            <div>
              <h3 className="text-base font-semibold text-white">
                {this.props.screenName} couldn&apos;t load
              </h3>
              <p className="text-xs text-[#91A1B5] mt-1.5 leading-relaxed break-words">
                {this.state.message}
              </p>
            </div>
            <button
              type="button"
              onClick={this.handleRetry}
              className="inline-flex items-center justify-center gap-2 min-h-[44px] px-5 py-2 rounded-xl bg-[#087FFF] hover:bg-[#38B6FF] text-white text-xs font-semibold cursor-pointer transition-colors"
            >
              <RotateCcw className="w-4 h-4" />
              Reload this screen
            </button>
          </div>
        </div>
      );
    }

    return <React.Fragment key={this.state.retryCount}>{this.props.children}</React.Fragment>;
  }
}

// ============================================================================
// GLOBAL UNCAUGHT ERROR & PROMISE REJECTION GUARD
// ============================================================================
let handlersInstalled = false;
let lastGlobalToastAt = 0;

export function installGlobalErrorHandlers(): void {
  if (typeof window === 'undefined' || handlersInstalled) return;
  handlersInstalled = true;

  const isBenignNoise = (rawMsg: string) => {
    const msg = String(rawMsg || '').trim();
    return (
      !msg ||
      msg.includes('ResizeObserver loop') ||
      msg.includes('WebSocket closed without opened') ||
      msg.includes('Script error')
    );
  };

  const reportThrottled = (rawMsg: string, reason?: any) => {
    const msg = String(rawMsg || '').trim();
    if (isBenignNoise(msg)) {
      return;
    }
    // Never show a global red banner for normal 404 / not-found room or item results
    if (reason?.isNotFound || reason?.status === 404 || /could not be found|no longer available/i.test(msg)) {
      return;
    }
    // Never show unrelated global error toasts over the Sign-In screen
    if (signInScreenActive && reason?.channel !== 'auth') {
      return;
    }
    const now = Date.now();
    if (now - lastGlobalToastAt < 4000) return;
    lastGlobalToastAt = now;
    showGlobalToast('error', 'Something went wrong', msg.slice(0, 140));
  };

  window.addEventListener('error', (event) => {
    const message = event.error?.message || event.message || '';
    if (isBenignNoise(message)) return;
    console.error('[RIVO Global Error]', event.error || event.message);
    logDebugError({
      channel: event.error?.channel || 'system',
      message,
      stack: event.error?.stack || (event.filename ? `${event.filename}:${event.lineno}:${event.colno}` : undefined),
    });
    reportThrottled(message, event.error);
  });

  window.addEventListener('unhandledrejection', (event) => {
    const reason = event.reason;
    const message =
      reason instanceof Error ? reason.message : typeof reason === 'string' ? reason : '';
    // Prevent uncaught promise rejections from white-screening the SPA
    event.preventDefault();
    if (isBenignNoise(message)) return;
    console.error('[RIVO Unhandled Rejection]', reason);
    logDebugError({
      channel: reason?.channel || 'system',
      message,
      stack: reason instanceof Error ? reason.stack : undefined,
    });
    reportThrottled(message, reason);
  });
}
