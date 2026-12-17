import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  ArrowLeft,
  Bug,
  Check,
  CheckCircle2,
  Copy,
  CreditCard,
  Database,
  Globe,
  HardDrive,
  Mic,
  Radio,
  RefreshCw,
  Server,
  Shield,
  ShieldAlert,
  Trash2,
  XCircle,
} from 'lucide-react';
import { APP_BUILD_VERSION, APP_RUNTIME_CONFIG } from '../config/appRuntimeConfig';
import {
  FIREBASE_RUNTIME_STATUS,
  runDiagnosticsTestRead,
  type DiagnosticsTestReadResult,
} from '../lib/firebase';
import { apiRequest, resolveApiUrl, rivoSocket } from '../lib/api';
import {
  clearDebugErrors,
  formatDebugLogText,
  getDebugErrors,
  logDebugError,
  subscribeDebugErrors,
  type DebugLogEntry,
} from '../lib/debugLog';
import { useAuth } from '../context/AuthContext';
import { useVoiceSession } from '../context/VoiceSessionContext';

interface SubsystemCheck {
  ok: boolean;
  detail: string;
  lastError: string | null;
  provider?: string;
  mode?: string;
  transport?: string;
  connectedClients?: number;
}

interface ServerDiagResponse {
  appVersion: string;
  environment: string;
  runtime: string;
  checkedAt: string;
  checks: {
    api: SubsystemCheck;
    database: SubsystemCheck;
    storage: SubsystemCheck;
    voice: SubsystemCheck;
    payments: SubsystemCheck;
    realtime: SubsystemCheck;
  };
}

interface ApiHealthResult {
  ok: boolean;
  status: number;
  latencyMs: number;
  message: string;
  lastError: string | null;
}

function StatusCard({
  title,
  icon,
  ok,
  statusText,
  detail,
  lastError,
}: {
  title: string;
  icon: React.ReactNode;
  ok: boolean | null;
  statusText: string;
  detail: string;
  lastError: string | null;
}) {
  const badgeClasses =
    ok === true
      ? 'bg-emerald-500/15 border-emerald-400/40 text-emerald-300'
      : ok === false
        ? 'bg-rose-500/15 border-rose-400/40 text-rose-300'
        : 'bg-slate-700/40 border-slate-600 text-slate-300';

  return (
    <div className="rounded-xl bg-[#070A10] border border-[#24364A] p-3.5 space-y-2">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <span className="shrink-0">{icon}</span>
          <p className="text-xs font-bold text-white truncate">{title}</p>
        </div>
        <span
          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[10px] font-bold uppercase shrink-0 ${badgeClasses}`}
        >
          {ok === true ? (
            <CheckCircle2 className="w-3 h-3" />
          ) : ok === false ? (
            <XCircle className="w-3 h-3" />
          ) : null}
          <span>{statusText}</span>
        </span>
      </div>
      <p className="text-[11px] text-[#C7D0DA] break-words">{detail}</p>
      <div className="pt-1 border-t border-[#1A2738] text-[10px] font-mono break-words">
        <span className="text-[#91A1B5]">Last error: </span>
        <span className={lastError ? 'text-rose-300' : 'text-emerald-300/80'}>
          {lastError || 'None'}
        </span>
      </div>
    </div>
  );
}

export function DiagnosticsPage({ onExit }: { onExit: () => void }) {
  const { firebaseUser, authReady, rivoUser, adminRole } = useAuth();
  const { voiceDiagnostics, refreshVoiceStatus } = useVoiceSession();

  const [testRead, setTestRead] = useState<DiagnosticsTestReadResult | null>(null);
  const [apiHealth, setApiHealth] = useState<ApiHealthResult | null>(null);
  const [serverDiag, setServerDiag] = useState<ServerDiagResponse | null>(null);
  const [serverDiagError, setServerDiagError] = useState<string | null>(null);
  const [running, setRunning] = useState(false);
  const [cacheNames, setCacheNames] = useState<string[]>([]);
  const [swStatus, setSwStatus] = useState<string>('Checking...');
  const [clearingCaches, setClearingCaches] = useState(false);
  const [debugEntries, setDebugEntries] = useState<DebugLogEntry[]>(() => getDebugErrors());
  const [copiedLog, setCopiedLog] = useState(false);
  const [wsSnapshot, setWsSnapshot] = useState(() => rivoSocket.getConnectionStatus());

  const currentOrigin = typeof window !== 'undefined' ? window.location.origin : '';
  const currentHost = typeof window !== 'undefined' ? window.location.hostname : '';
  const authDomain = FIREBASE_RUNTIME_STATUS.authDomain || '(not set)';

  const isLocalHost = currentHost === 'localhost' || currentHost === '127.0.0.1';
  const matchesAuthDomain =
    Boolean(currentHost) &&
    (currentHost === authDomain || currentHost.endsWith('.firebaseapp.com') || isLocalHost);

  useEffect(() => {
    setDebugEntries(getDebugErrors());
    const unsub = subscribeDebugErrors(() => {
      setDebugEntries(getDebugErrors());
    });
    const timer = window.setInterval(() => {
      setWsSnapshot(rivoSocket.getConnectionStatus());
    }, 2500);
    return () => {
      unsub();
      window.clearInterval(timer);
    };
  }, []);

  const inspectServiceWorker = useCallback(async () => {
    if (typeof window === 'undefined') return;
    try {
      if ('serviceWorker' in navigator) {
        const regs = await navigator.serviceWorker.getRegistrations();
        if (regs.length === 0) {
          setSwStatus('No service worker registered');
        } else {
          const states = regs.map((r) => {
            if (r.waiting) return 'waiting (update ready)';
            if (r.installing) return 'installing';
            if (r.active) return `active (${r.active.state})`;
            return 'registered';
          });
          setSwStatus(states.join(', '));
        }
      } else {
        setSwStatus('Unsupported in this browser');
      }
      if ('caches' in window) {
        const keys = await window.caches.keys();
        setCacheNames(keys);
      }
    } catch {
      setSwStatus('Unavailable');
    }
  }, []);

  const runChecks = useCallback(async () => {
    setRunning(true);
    setServerDiagError(null);
    setWsSnapshot(rivoSocket.getConnectionStatus());
    try {
      const [fsRes] = await Promise.all([
        runDiagnosticsTestRead(firebaseUser?.uid || null),
        refreshVoiceStatus().catch(() => {}),
      ]);
      setTestRead(fsRes);

      const started = Date.now();
      const healthUrl = resolveApiUrl('/api/health');
      try {
        const res = await fetch(healthUrl, { cache: 'no-store' });
        const ct = String(res.headers.get('content-type') || '').toLowerCase();
        const isJson = ct.includes('application/json');
        const body = isJson ? await res.json().catch(() => ({})) : null;
        if (res.ok && isJson) {
          setApiHealth({
            ok: true,
            status: res.status,
            latencyMs: Date.now() - started,
            message: `OK (${body?.runtime || 'api'}) · ${Date.now() - started}ms`,
            lastError: null,
          });
        } else {
          const detail = ct.includes('text/html')
            ? 'Returned HTML instead of JSON (static host without /api backend or VITE_API_BASE_URL)'
            : `HTTP ${res.status}`;
          logDebugError({
            channel: 'api',
            screen: 'Diagnostics',
            method: 'GET',
            url: healthUrl,
            status: res.status,
            message: detail,
          });
          setApiHealth({
            ok: false,
            status: res.status,
            latencyMs: Date.now() - started,
            message: detail,
            lastError: detail,
          });
        }
      } catch (err: any) {
        const msg = err?.message || 'Network error reaching /api/health';
        logDebugError({
          channel: 'api',
          screen: 'Diagnostics',
          method: 'GET',
          url: healthUrl,
          status: 0,
          message: msg,
        });
        setApiHealth({
          ok: false,
          status: 0,
          latencyMs: Date.now() - started,
          message: msg,
          lastError: msg,
        });
      }

      try {
        const diagRes = await apiRequest<ServerDiagResponse>('/api/admin/diag', { retries: 0 });
        setServerDiag(diagRes);
      } catch (err: any) {
        setServerDiag(null);
        setServerDiagError(err?.message || 'Unable to load /api/admin/diag');
      }
    } finally {
      setRunning(false);
    }
  }, [firebaseUser?.uid, refreshVoiceStatus]);

  useEffect(() => {
    if (!adminRole) return;
    void inspectServiceWorker();
    void runChecks();
  }, [adminRole, inspectServiceWorker, runChecks]);

  const handlePurgeCaches = async () => {
    setClearingCaches(true);
    try {
      if ('caches' in window) {
        const keys = await window.caches.keys();
        await Promise.all(keys.map((k) => window.caches.delete(k)));
      }
      if ('serviceWorker' in navigator) {
        const regs = await navigator.serviceWorker.getRegistrations();
        await Promise.all(regs.map((r) => r.update().catch(() => {})));
      }
      logDebugError({
        channel: 'sw',
        screen: 'Diagnostics',
        message: 'Admin purged browser caches from /diag',
      });
      await inspectServiceWorker();
    } finally {
      setClearingCaches(false);
    }
  };

  const handleCopyDebugLog = async () => {
    const text = formatDebugLogText();
    try {
      await navigator.clipboard.writeText(text);
      setCopiedLog(true);
      window.setTimeout(() => setCopiedLog(false), 2200);
    } catch {
      try {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
        setCopiedLog(true);
        window.setTimeout(() => setCopiedLog(false), 2200);
      } catch {
        // ignore
      }
    }
  };

  if (!adminRole) {
    return (
      <div className="min-h-[100dvh] bg-[#070A10] text-white flex items-center justify-center p-6">
        <div className="max-w-sm w-full rounded-3xl bg-[#111A28] border border-[#24364A] p-6 text-center space-y-4">
          <div className="w-12 h-12 mx-auto rounded-2xl bg-rose-500/15 border border-rose-400/35 flex items-center justify-center text-rose-300">
            <ShieldAlert className="w-6 h-6" />
          </div>
          <h1 className="text-lg font-bold">Admin Access Required</h1>
          <p className="text-xs text-[#91A1B5]">
            This hidden diagnostics route is restricted to verified RIVO administrators.
          </p>
          <button
            type="button"
            onClick={onExit}
            className="w-full min-h-[44px] rounded-xl bg-[#087FFF] hover:bg-[#38B6FF] text-white text-sm font-semibold cursor-pointer"
          >
            Return to RIVO
          </button>
        </div>
      </div>
    );
  }

  const providers =
    firebaseUser?.providerData?.map((p) => p.providerId).filter(Boolean).join(', ') || 'none';

  const dbOk =
    testRead === null && !serverDiag
      ? null
      : Boolean((testRead?.ok ?? true) && (serverDiag?.checks.database.ok ?? true));
  const dbDetail = [
    testRead ? `Client Firestore: ${testRead.message}` : null,
    serverDiag ? `Server: ${serverDiag.checks.database.detail}` : null,
  ]
    .filter(Boolean)
    .join(' · ') || 'Checking database...';
  const dbLastError =
    (testRead && !testRead.ok ? testRead.message : null) ||
    serverDiag?.checks.database.lastError ||
    serverDiagError;

  const storageOk = serverDiag ? serverDiag.checks.storage.ok : serverDiagError ? false : null;
  const storageDetail = serverDiag?.checks.storage.detail || 'Checking storage...';
  const storageLastError = serverDiag?.checks.storage.lastError || serverDiagError;

  const voiceOk = serverDiag
    ? serverDiag.checks.voice.ok
    : voiceDiagnostics.configured
      ? true
      : serverDiagError
        ? false
        : null;
  const voiceDetail = serverDiag
    ? `${serverDiag.checks.voice.detail} · Client: ${voiceDiagnostics.connectionState}`
    : `Provider: ${voiceDiagnostics.provider} · Client: ${voiceDiagnostics.connectionState}`;
  const voiceLastError =
    serverDiag?.checks.voice.lastError ||
    voiceDiagnostics.lastError ||
    serverDiagError;

  const paymentsOk = serverDiag ? serverDiag.checks.payments.ok : serverDiagError ? false : null;
  const paymentsDetail = serverDiag?.checks.payments.detail || 'Checking payments mode...';
  const paymentsLastError = serverDiag?.checks.payments.lastError || serverDiagError;

  const realtimeServerOk = serverDiag?.checks.realtime.ok ?? null;
  const realtimeOk =
    realtimeServerOk === null
      ? wsSnapshot.connected
      : Boolean(realtimeServerOk && wsSnapshot.connected);
  const realtimeDetail = [
    serverDiag ? `Server: ${serverDiag.checks.realtime.detail}` : null,
    `Client WS: ${wsSnapshot.state}${wsSnapshot.url ? ` (${wsSnapshot.url})` : ''}`,
  ]
    .filter(Boolean)
    .join(' · ');
  const realtimeLastError =
    serverDiag?.checks.realtime.lastError ||
    wsSnapshot.lastError ||
    (!wsSnapshot.connected ? 'Browser realtime WebSocket is not connected' : null);

  return (
    <div className="min-h-[100dvh] bg-[#070A10] text-white p-3 sm:p-6 overflow-x-hidden">
      <div className="max-w-3xl mx-auto space-y-4">
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={onExit}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#111A28] border border-[#24364A] text-xs font-semibold text-[#C7D0DA] hover:text-white cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Back</span>
          </button>
          <button
            type="button"
            disabled={running}
            onClick={() => {
              void runChecks();
              void inspectServiceWorker();
            }}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#087FFF] hover:bg-[#38B6FF] disabled:opacity-50 text-xs font-semibold text-white cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${running ? 'animate-spin' : ''}`} />
            <span>{running ? 'Checking...' : 'Re-run checks'}</span>
          </button>
        </div>

        <div className="rounded-2xl bg-[#111A28] border border-[#24364A] p-4 sm:p-5 space-y-4">
          <div className="flex items-center gap-2.5">
            <Activity className="w-5 h-5 text-[#38B6FF] shrink-0" />
            <div className="min-w-0">
              <h1 className="text-base font-bold text-white">RIVO System Diagnostics</h1>
              <p className="text-[11px] text-[#91A1B5]">
                Hidden admin-only health console (/diag)
              </p>
            </div>
          </div>

          {/* App Version & Environment */}
          <div className="grid grid-cols-2 gap-2.5 text-xs">
            <div className="rounded-xl bg-[#070A10] border border-[#24364A] p-3 space-y-0.5">
              <p className="text-[10px] uppercase tracking-wider text-[#91A1B5]">App Version</p>
              <p className="font-mono font-semibold text-white truncate">{APP_BUILD_VERSION}</p>
            </div>
            <div className="rounded-xl bg-[#070A10] border border-[#24364A] p-3 space-y-0.5">
              <p className="text-[10px] uppercase tracking-wider text-[#91A1B5]">Environment</p>
              <p className="font-mono font-semibold text-[#38B6FF] truncate">
                {APP_RUNTIME_CONFIG.environmentName}
                {serverDiag?.runtime ? ` · ${serverDiag.runtime}` : ''}
              </p>
            </div>
          </div>

          {/* 6 Core Health Cards (Green / Red + Last Error) */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <StatusCard
              title="API Health"
              icon={<Server className="w-4 h-4 text-[#38B6FF]" />}
              ok={apiHealth ? apiHealth.ok : null}
              statusText={apiHealth ? (apiHealth.ok ? 'Green · OK' : 'Red · Error') : 'Checking'}
              detail={apiHealth ? apiHealth.message : 'Probing /api/health...'}
              lastError={apiHealth?.lastError || serverDiagError}
            />
            <StatusCard
              title="Database"
              icon={<Database className="w-4 h-4 text-amber-300" />}
              ok={dbOk}
              statusText={dbOk === true ? 'Green · OK' : dbOk === false ? 'Red · Error' : 'Checking'}
              detail={dbDetail}
              lastError={dbLastError}
            />
            <StatusCard
              title="Storage"
              icon={<HardDrive className="w-4 h-4 text-violet-300" />}
              ok={storageOk}
              statusText={
                storageOk === true ? 'Green · OK' : storageOk === false ? 'Red · Error' : 'Checking'
              }
              detail={storageDetail}
              lastError={storageLastError}
            />
            <StatusCard
              title="Voice (Agora)"
              icon={<Mic className="w-4 h-4 text-emerald-300" />}
              ok={voiceOk}
              statusText={
                voiceOk === true ? 'Green · OK' : voiceOk === false ? 'Red · Setup' : 'Checking'
              }
              detail={voiceDetail}
              lastError={voiceLastError}
            />
            <StatusCard
              title="Payments Mode"
              icon={<CreditCard className="w-4 h-4 text-[#F5C451]" />}
              ok={paymentsOk}
              statusText={
                paymentsOk === true
                  ? `Green · ${serverDiag?.checks.payments.mode || 'OK'}`
                  : paymentsOk === false
                    ? `Red · ${serverDiag?.checks.payments.mode || 'Setup'}`
                    : 'Checking'
              }
              detail={paymentsDetail}
              lastError={paymentsLastError}
            />
            <StatusCard
              title="Realtime Channel"
              icon={<Radio className="w-4 h-4 text-pink-300" />}
              ok={realtimeOk}
              statusText={realtimeOk ? 'Green · Live' : 'Red · Offline'}
              detail={realtimeDetail}
              lastError={realtimeLastError}
            />
          </div>

          {/* Failed Requests & Debug Log with Copy Button */}
          <div className="rounded-xl bg-[#070A10] border border-[#24364A] p-4 space-y-3 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 font-semibold text-white">
                <Bug className="w-4 h-4 text-amber-400" />
                <span>Failed Requests &amp; Debug Log ({debugEntries.length}/50)</span>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => void handleCopyDebugLog()}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#087FFF]/20 hover:bg-[#087FFF]/30 border border-[#087FFF]/40 text-[11px] font-semibold text-[#7CC7FF] cursor-pointer"
                >
                  {copiedLog ? <Check className="w-3.5 h-3.5 text-emerald-300" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copiedLog ? 'Copied' : 'Copy log'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => clearDebugErrors()}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#111A28] hover:border-rose-400/40 border border-[#24364A] text-[11px] text-[#C7D0DA] hover:text-rose-200 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Clear</span>
                </button>
              </div>
            </div>

            {debugEntries.length === 0 ? (
              <p className="text-[11px] text-emerald-300/80">
                No failed requests or errors recorded in this session.
              </p>
            ) : (
              <div className="max-h-60 overflow-y-auto space-y-2 pr-1">
                {debugEntries.map((entry) => (
                  <div
                    key={entry.id}
                    className="rounded-lg bg-[#111A28] border border-[#24364A] p-2.5 space-y-1 text-[11px]"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-1.5 font-mono text-[10px]">
                      <span className="text-[#91A1B5]">
                        {entry.time} · {entry.screen}
                      </span>
                      {entry.status !== null && entry.status !== undefined && (
                        <span className="px-1.5 py-0.5 rounded bg-rose-500/20 text-rose-300 font-bold">
                          HTTP {entry.status}
                        </span>
                      )}
                    </div>
                    {entry.url && (
                      <p className="font-mono text-[10px] text-[#7CC7FF] break-all">
                        {entry.method ? `${entry.method} ` : ''}
                        {entry.url}
                      </p>
                    )}
                    <p className="text-white break-words">{entry.message}</p>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Auth Provider & Authorized Domain */}
          <div className="rounded-xl bg-[#070A10] border border-[#24364A] p-4 space-y-2 text-xs">
            <div className="flex items-center gap-2 font-semibold text-white">
              <Shield className="w-4 h-4 text-emerald-400" />
              <span>Auth &amp; Authorized Domain</span>
            </div>
            <div className="grid sm:grid-cols-2 gap-x-4 gap-y-1.5 text-[11px]">
              <div className="text-[#91A1B5]">
                Firebase SDK:{' '}
                <span className={FIREBASE_RUNTIME_STATUS.ok ? 'text-emerald-300 font-semibold' : 'text-rose-300 font-semibold'}>
                  {FIREBASE_RUNTIME_STATUS.ok ? 'Initialized' : 'Missing Config'}
                </span>
              </div>
              <div className="text-[#91A1B5]">
                Role: <span className="text-[#38B6FF] font-semibold">{adminRole}</span> ({providers})
              </div>
              <div className="text-[#91A1B5] sm:col-span-2 break-all">
                Account: <span className="text-white font-mono">{rivoUser?.rivoId || firebaseUser?.uid}</span> · Origin:{' '}
                <span className="text-white font-mono">{currentOrigin}</span>
              </div>
              <div className="text-[#91A1B5] sm:col-span-2 flex items-start gap-1.5">
                <Globe className="w-3.5 h-3.5 text-[#38B6FF] shrink-0 mt-0.5" />
                <span>
                  Domain Check:{' '}
                  {matchesAuthDomain ? (
                    <span className="text-emerald-300 font-semibold">Matches Firebase authDomain ({authDomain})</span>
                  ) : (
                    <span className="text-amber-300 font-semibold">
                      Ensure &quot;{currentHost}&quot; is added under Firebase Console → Authentication → Settings → Authorized domains
                    </span>
                  )}
                </span>
              </div>
            </div>
          </div>

          {/* Service Worker & Cache */}
          <div className="rounded-xl bg-[#070A10] border border-[#24364A] p-4 space-y-2 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold text-white">Service Worker &amp; Caches</span>
              <button
                type="button"
                disabled={clearingCaches}
                onClick={() => void handlePurgeCaches()}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#111A28] border border-[#24364A] hover:border-rose-400/40 text-[11px] text-[#C7D0DA] hover:text-rose-200 cursor-pointer"
              >
                <Trash2 className="w-3 h-3" />
                <span>{clearingCaches ? 'Clearing...' : 'Clear caches'}</span>
              </button>
            </div>
            <p className="text-[11px] text-[#91A1B5]">
              SW: <span className="text-white font-mono">{swStatus}</span> · Caches:{' '}
              <span className="text-white font-mono break-all">
                {cacheNames.length > 0 ? cacheNames.join(', ') : 'none'}
              </span>
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
