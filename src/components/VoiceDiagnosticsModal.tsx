import React, { useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Mic,
  MicOff,
  Radio,
  RefreshCw,
  Volume2,
  X,
} from 'lucide-react';
import { useVoiceSession } from '../context/VoiceSessionContext';

interface VoiceDiagnosticsModalProps {
  open: boolean;
  onClose: () => void;
}

export function VoiceDiagnosticsModal({ open, onClose }: VoiceDiagnosticsModalProps) {
  const {
    voiceDiagnostics,
    testVoiceSpeaker,
    refreshVoiceStatus,
    unlockVoiceAudio,
  } = useVoiceSession();
  const [testingSpeaker, setTestingSpeaker] = useState(false);
  const [speakerTestMsg, setSpeakerTestMsg] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  useEffect(() => {
    if (open) {
      setSpeakerTestMsg(null);
      void refreshVoiceStatus();
    }
  }, [open, refreshVoiceStatus]);

  if (!open) return null;

  const d = voiceDiagnostics;

  const handleTestSpeaker = async () => {
    setTestingSpeaker(true);
    setSpeakerTestMsg(null);
    const res = await testVoiceSpeaker();
    setTestingSpeaker(false);
    setSpeakerTestMsg(
      res.ok ? 'Played speaker test chime (C5 → E5).' : res.error || 'Speaker test failed.'
    );
  };

  const handleRefresh = async () => {
    setRefreshing(true);
    await refreshVoiceStatus();
    setRefreshing(false);
  };

  const stateBadgeClass =
    d.connectionState === 'connected'
      ? 'bg-emerald-500/15 border-emerald-400/40 text-emerald-300'
      : d.connectionState === 'reconnecting' || d.connectionState === 'connecting'
        ? 'bg-amber-500/15 border-amber-400/40 text-amber-200'
        : 'bg-rose-500/15 border-rose-400/40 text-rose-200';

  return (
    <div
      className="fixed inset-0 z-[90] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg max-h-[86dvh] rounded-3xl bg-[#0F172A] border border-slate-700/80 shadow-2xl flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-800 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-sky-500/15 border border-sky-400/30 text-sky-300 flex items-center justify-center">
              <Activity className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-white">Voice Diagnostics</h3>
              <p className="text-[11px] text-slate-400">
                Real-time provider telemetry, mic status &amp; audio levels
              </p>
            </div>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => void handleRefresh()}
              aria-label="Refresh voice diagnostics"
              className="h-8 px-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-[11px] font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close voice diagnostics"
              className="w-8 h-8 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 flex items-center justify-center cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {!d.configured && (
            <div className="p-3.5 rounded-2xl bg-rose-500/15 border border-rose-400/40 flex items-start gap-2.5 text-xs text-rose-100">
              <AlertTriangle className="w-4 h-4 text-rose-300 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <p className="font-bold">Voice is not configured</p>
                {d.missingEnv && d.missingEnv.length > 0 ? (
                  <p className="text-rose-200/85">
                    Provider <span className="font-mono font-semibold">{d.provider}</span> credentials
                    are missing on the server. Add{' '}
                    <span className="font-mono font-semibold">{d.missingEnv.join(', ')}</span> in
                    server environment variables.
                  </p>
                ) : (
                  <p className="text-rose-200/85">
                    {d.lastError ||
                      `Provider ${d.provider} credentials are missing in server environment variables.`}
                  </p>
                )}
              </div>
            </div>
          )}

          {/* Core Status Grid */}
          <div className="grid grid-cols-2 gap-2.5 text-xs">
            <div className="p-3 rounded-2xl bg-slate-900/90 border border-slate-800 space-y-1">
              <p className="text-[10px] uppercase tracking-wider text-slate-400 font-semibold">
                Provider
              </p>
              <p className="text-sm font-bold text-white uppercase font-mono">{d.provider}</p>
              <p className="text-[11px] text-slate-400">
                {d.configured ? 'Configured' : 'Not configured'} ·{' '}
                {d.isSpeakerMuted ? 'Speaker muted' : `Speaker ${d.speakerVolume}%`}
              </p>
            </div>

            <div className="p-3 rounded-2xl bg-slate-900/90 border border-slate-800 space-y-1">
              <p className="text-[10px] uppercase tracking-wider text-slate-400 font-semibold">
                Connection State
              </p>
              <span
                className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md border text-[11px] font-bold uppercase ${stateBadgeClass}`}
              >
                <Radio className="w-3 h-3" />
                {d.connectionState.replace('_', ' ')}
              </span>
              <p className="text-[11px] text-slate-400 font-mono truncate">
                Channel: {d.channelId || 'None'}
              </p>
              {d.tokenExpiresAtMs && (
                <p className="text-[10px] text-slate-400 font-mono">
                  Token: {Math.max(0, Math.round((d.tokenExpiresAtMs - Date.now()) / 60000))}m left
                </p>
              )}
            </div>

            <div className="p-3 rounded-2xl bg-slate-900/90 border border-slate-800 space-y-1">
              <p className="text-[10px] uppercase tracking-wider text-slate-400 font-semibold">
                Mic Permission
              </p>
              <p className="text-sm font-bold text-white capitalize">{d.micPermission}</p>
              <p className="text-[11px] text-slate-400">
                Role: <span className="font-mono text-slate-200 uppercase">{d.role}</span>
              </p>
            </div>

            <div className="p-3 rounded-2xl bg-slate-900/90 border border-slate-800 space-y-1.5">
              <p className="text-[10px] uppercase tracking-wider text-slate-400 font-semibold">
                Publishing
              </p>
              <div className="flex items-center gap-1.5">
                {d.isPublishing && !d.isMicMuted ? (
                  <Mic className="w-4 h-4 text-emerald-400" />
                ) : (
                  <MicOff className="w-4 h-4 text-slate-400" />
                )}
                <p className="text-sm font-bold text-white">
                  {d.isPublishing ? (d.isMicMuted ? 'Yes (Muted)' : 'Yes (Live)') : 'No'}
                </p>
              </div>
              <div className="space-y-1">
                <p className="text-[11px] text-slate-400 font-mono">
                  Mic volume: {d.localAudioLevel}%
                </p>
                <div className="h-1.5 rounded-full bg-slate-800 overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all duration-150 ${
                      d.isPublishing && !d.isMicMuted ? 'bg-emerald-400' : 'bg-slate-600'
                    }`}
                    style={{ width: `${Math.max(0, Math.min(100, d.localAudioLevel))}%` }}
                  />
                </div>
              </div>
            </div>
          </div>

          {/* Remote Users & Live Audio Levels */}
          <div className="p-3.5 rounded-2xl bg-slate-900/90 border border-slate-800 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div>
                <p className="text-xs font-bold text-white">
                  Remote Users ({d.subscribedUsers.length}) · Speaker {d.isSpeakerMuted ? 'Muted' : `${d.remoteSpeakerLevel}%`}
                </p>
                <p className="text-[10px] text-slate-400 font-mono">
                  Output gain: {d.isSpeakerMuted ? '0%' : `${d.speakerVolume}%`}
                </p>
              </div>
              {d.autoplayBlocked && (
                <button
                  type="button"
                  onClick={() => void unlockVoiceAudio()}
                  className="px-2.5 py-1 rounded-lg bg-pink-500/20 border border-pink-400/40 text-[11px] font-bold text-pink-200 cursor-pointer"
                >
                  Unlock Audio
                </button>
              )}
            </div>

            {d.subscribedUsers.length === 0 ? (
              <p className="text-xs text-slate-400">
                No remote speakers subscribed right now. Join a room with seated speakers to view
                live volume levels.
              </p>
            ) : (
              <div className="space-y-2">
                {d.subscribedUsers.map((u) => (
                  <div
                    key={u.uid}
                    className="p-2.5 rounded-xl bg-slate-950/70 border border-slate-800/80 space-y-1.5"
                  >
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-semibold text-white truncate flex items-center gap-1.5">
                        <span className="truncate">{u.username}</span>
                        {u.speaking && (
                          <span className="px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 text-[9px] font-bold uppercase shrink-0">
                            Speaking
                          </span>
                        )}
                      </span>
                      <span className="font-mono text-[11px] text-slate-300 shrink-0">
                        {u.muted ? 'Muted' : `${u.level}%`}
                      </span>
                    </div>
                    <div className="h-1.5 rounded-full bg-slate-800 overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all duration-150 ${
                          u.speaking ? 'bg-emerald-400' : 'bg-sky-400/70'
                        }`}
                        style={{ width: `${Math.max(0, Math.min(100, u.level))}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Last Error */}
          <div className="p-3.5 rounded-2xl bg-slate-900/90 border border-slate-800 space-y-1">
            <p className="text-[10px] uppercase tracking-wider text-slate-400 font-semibold">
              Last Error
            </p>
            <p className="text-xs font-mono text-slate-200 break-words">
              {d.lastError || 'None'}
            </p>
          </div>

          {/* Test Speaker Action */}
          <div className="flex flex-col gap-2">
            <button
              type="button"
              disabled={testingSpeaker}
              onClick={() => void handleTestSpeaker()}
              className="w-full py-2.5 rounded-2xl bg-gradient-to-r from-[#087FFF] to-[#38B6FF] hover:brightness-110 text-white text-xs font-bold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-55"
            >
              <Volume2 className="w-4 h-4" />
              {testingSpeaker ? 'Playing test tone...' : 'Test speaker'}
            </button>
            {speakerTestMsg && (
              <p className="text-center text-[11px] text-sky-300 font-medium">{speakerTestMsg}</p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
