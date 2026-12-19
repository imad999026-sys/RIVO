import React, { useState } from 'react';
import {
  Ban,
  Flag,
  Mic,
  MicOff,
  ShieldAlert,
  Users,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type { GameMatchVoiceController, GameVoicePlayerRef } from '../../lib/useGameMatchVoice';
import { RivoAvatar } from '../RivoBrand';

const REPORT_REASONS = [
  'Voice abuse / harassment',
  'Unsportsmanlike behavior',
  'Cheating or exploiting',
  'Spam or inappropriate username',
] as const;

export function GameVoiceControls({
  voice,
  players,
  myUid,
  compact = false,
}: {
  voice: GameMatchVoiceController;
  players: GameVoicePlayerRef[];
  myUid: string;
  compact?: boolean;
}) {
  const [playersSheetOpen, setPlayersSheetOpen] = useState(false);
  const [reportingPlayer, setReportingPlayer] = useState<GameVoicePlayerRef | null>(null);
  const [reportReason, setReportReason] = useState<string>(REPORT_REASONS[0]);
  const [reportBusy, setReportBusy] = useState(false);
  const [reportFeedback, setReportFeedback] = useState<string | null>(null);

  const btnSize = compact ? 'h-8 min-w-[32px] px-2' : 'h-10 min-w-[40px] px-2';

  const handleSubmitReport = async () => {
    if (!reportingPlayer || reportBusy) return;
    setReportBusy(true);
    setReportFeedback(null);
    try {
      await voice.reportPlayer(reportingPlayer.uid, reportingPlayer.username, reportReason);
      setReportFeedback(`Reported ${reportingPlayer.username}.`);
      setReportingPlayer(null);
    } catch {
      setReportFeedback('Could not submit report. Try again.');
    } finally {
      setReportBusy(false);
    }
  };

  const handleBlockPlayer = async (player: GameVoicePlayerRef) => {
    setReportFeedback(null);
    try {
      await voice.blockPlayer(player.uid);
      setReportFeedback(`Blocked ${player.username}. You will no longer hear or match with them.`);
    } catch {
      setReportFeedback('Could not block player. Try again.');
    }
  };

  const micBlocked = Boolean(voice.voiceDisabledReason);

  return (
    <>
      <div className="flex items-center gap-2 shrink-0">
        {/* MIC button (asks permission on first tap; shows "Voice is not configured" if unconfigured) */}
        <button
          type="button"
          onClick={() => void voice.toggleMic()}
          disabled={micBlocked}
          title={
            voice.voiceDisabledReason
              ? voice.voiceDisabledReason
              : !voice.isConfigured
                ? 'Voice is not configured'
                : voice.micOn
                  ? 'Mute mic'
                  : 'Turn mic on'
          }
          aria-label={voice.micOn ? 'Mute microphone' : 'Enable microphone'}
          className={`${btnSize} rounded-lg border inline-flex items-center justify-center gap-1 text-xs font-bold transition cursor-pointer active:scale-95 disabled:opacity-50 disabled:cursor-not-allowed ${
            micBlocked
              ? 'bg-slate-900/90 border-slate-700 text-slate-400'
              : !voice.isConfigured
                ? 'bg-slate-900/90 border-rose-400/50 text-rose-300'
                : voice.micOn
                  ? 'bg-emerald-500/20 border-emerald-400 text-emerald-200 shadow-[0_0_12px_rgba(16,185,129,0.35)]'
                  : 'bg-[#121D30] border-[#2C425E] text-[#CBD5E1] hover:text-white'
          }`}
        >
          {voice.micOn ? <Mic className="w-4 h-4 shrink-0" /> : <MicOff className="w-4 h-4 shrink-0" />}
          {!compact && <span className="hidden sm:inline">{micBlocked ? 'Off' : voice.micOn ? 'Mic On' : 'Mic'}</span>}
        </button>

        {/* SPEAKER button */}
        <button
          type="button"
          onClick={voice.toggleSpeaker}
          title={voice.speakerMuted ? 'Unmute match speaker' : 'Mute match speaker'}
          aria-label={voice.speakerMuted ? 'Unmute speaker' : 'Mute speaker'}
          className={`${btnSize} rounded-lg border inline-flex items-center justify-center gap-1 text-xs font-bold transition cursor-pointer active:scale-95 ${
            voice.speakerMuted
              ? 'bg-rose-500/20 border-rose-400/60 text-rose-200'
              : 'bg-[#121D30] border-[#2C425E] text-[#38B6FF] hover:text-white'
          }`}
        >
          {voice.speakerMuted ? (
            <VolumeX className="w-4 h-4 shrink-0" />
          ) : (
            <Volume2 className="w-4 h-4 shrink-0" />
          )}
          {!compact && <span className="hidden sm:inline">{voice.speakerMuted ? 'Muted' : 'Speaker'}</span>}
        </button>

        {/* TEAM ONLY toggle (board games with teams only) */}
        {voice.canUseTeamOnly && (
          <button
            type="button"
            onClick={voice.toggleTeamOnly}
            aria-label="Toggle team-only voice"
            className={`${btnSize} rounded-lg border inline-flex items-center justify-center gap-1 text-[11px] font-extrabold transition cursor-pointer active:scale-95 ${
              voice.teamOnly
                ? 'bg-[#F5C542]/20 border-[#F5C542] text-[#FFE07D]'
                : 'bg-[#121D30] border-[#2C425E] text-[#CBD5E1] hover:text-white'
            }`}
          >
            <span>{voice.teamOnly ? 'Team only' : 'All voice'}</span>
          </button>
        )}

        {/* PLAYERS sheet trigger */}
        <button
          type="button"
          onClick={() => {
            setReportFeedback(null);
            setPlayersSheetOpen(true);
          }}
          aria-label="Open players voice sheet"
          className={`${btnSize} rounded-lg bg-[#121D30] hover:bg-[#1B2B45] border border-[#2C425E] text-[#E8EEF5] inline-flex items-center justify-center gap-1 text-xs font-bold transition cursor-pointer active:scale-95`}
        >
          <Users className="w-4 h-4 text-[#38B6FF] shrink-0" />
          <span className="font-mono-num tabular-nums text-[11px]">{players.length}</span>
        </button>
      </div>

      {/* Inline non-blocking voice notice ("Voice is not configured" or permission notice) */}
      {voice.statusMessage && (
        <span className="px-2 py-1 rounded-lg bg-rose-500/20 border border-rose-400/50 text-[10px] font-bold text-rose-200 whitespace-nowrap">
          {voice.statusMessage}
        </span>
      )}

      {/* PLAYERS SHEET MODAL (8px grid aligned, safe-area padded, fits 640x360 / 780x360 / 915x412) */}
      {playersSheetOpen && (
        <div
          className="fixed inset-0 z-[120] bg-black/75 flex items-center justify-center p-2 sm:p-4"
          style={{
            paddingTop: 'calc(env(safe-area-inset-top) + 8px)',
            paddingBottom: 'calc(env(safe-area-inset-bottom) + 8px)',
            paddingLeft: 'calc(env(safe-area-inset-left) + 8px)',
            paddingRight: 'calc(env(safe-area-inset-right) + 8px)',
          }}
          onClick={() => {
            setPlayersSheetOpen(false);
            setReportingPlayer(null);
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md max-h-[88dvh] flex flex-col rounded-2xl bg-[#0D1524] border border-[#2C425E] shadow-2xl overflow-hidden"
          >
            {/* Header */}
            <div className="shrink-0 flex items-center justify-between gap-2 px-4 py-2 border-b border-[#1E2E44]">
              <div className="flex items-center gap-2 min-w-0">
                <Users className="w-4 h-4 text-[#38B6FF] shrink-0" />
                <h3 className="text-sm font-extrabold text-white truncate">
                  Players ({players.length})
                </h3>
                {voice.canUseTeamOnly && (
                  <button
                    type="button"
                    onClick={voice.toggleTeamOnly}
                    className={`h-8 px-2 rounded-lg border text-[11px] font-bold cursor-pointer ${
                      voice.teamOnly
                        ? 'bg-[#F5C542]/20 border-[#F5C542] text-[#FFE07D]'
                        : 'bg-[#121D30] border-[#2C425E] text-[#CBD5E1]'
                    }`}
                  >
                    {voice.teamOnly ? 'Team only' : 'All'}
                  </button>
                )}
              </div>
              <button
                type="button"
                onClick={() => {
                  setPlayersSheetOpen(false);
                  setReportingPlayer(null);
                }}
                aria-label="Close players sheet"
                className="w-8 h-8 rounded-lg bg-[#162336] text-[#CBD5E1] hover:text-white flex items-center justify-center cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Body */}
            <div className="flex-1 min-h-0 overflow-y-auto p-4 space-y-2">
              {voice.voiceDisabledReason ? (
                <div className="rounded-lg bg-amber-500/15 border border-amber-400/45 px-3 py-2 text-xs font-bold text-amber-200 flex items-center gap-2">
                  <ShieldAlert className="w-4 h-4 shrink-0" />
                  <span>{voice.voiceDisabledReason}</span>
                </div>
              ) : !voice.isConfigured ? (
                <div className="rounded-lg bg-rose-500/15 border border-rose-400/45 px-3 py-2 text-xs font-bold text-rose-200 flex items-center gap-2">
                  <ShieldAlert className="w-4 h-4 shrink-0" />
                  <span>Voice is not configured</span>
                </div>
              ) : (
                <p className="text-[11px] text-[#91A1B5]">
                  Live voice only — audio is never recorded. Mute, report, or block players anytime.
                </p>
              )}

              {reportFeedback && (
                <div className="rounded-lg bg-emerald-500/15 border border-emerald-400/40 px-3 py-2 text-xs font-bold text-emerald-200">
                  {reportFeedback}
                </div>
              )}

              {reportingPlayer && (
                <div className="rounded-xl bg-[#111A28] border border-rose-400/45 p-3 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs font-extrabold text-white">
                      Report {reportingPlayer.username}
                    </p>
                    <button
                      type="button"
                      onClick={() => setReportingPlayer(null)}
                      className="text-xs text-[#91A1B5] hover:text-white cursor-pointer"
                    >
                      Cancel
                    </button>
                  </div>
                  <div className="grid grid-cols-1 gap-1.5">
                    {REPORT_REASONS.map((r) => (
                      <button
                        key={r}
                        type="button"
                        onClick={() => setReportReason(r)}
                        className={`h-8 px-2 rounded-lg border text-left text-xs font-semibold cursor-pointer ${
                          reportReason === r
                            ? 'bg-rose-500/20 border-rose-400 text-rose-100'
                            : 'bg-[#0B1220] border-[#24364A] text-[#CBD5E1]'
                        }`}
                      >
                        {r}
                      </button>
                    ))}
                  </div>
                  <button
                    type="button"
                    disabled={reportBusy}
                    onClick={() => void handleSubmitReport()}
                    className="w-full h-10 rounded-lg bg-rose-500 hover:bg-rose-400 text-white text-xs font-extrabold cursor-pointer disabled:opacity-50"
                  >
                    {reportBusy ? 'Submitting...' : 'Submit Report'}
                  </button>
                </div>
              )}

              <div className="space-y-2">
                {players.map((p) => {
                  const isMe = p.uid === myUid;
                  const isSpeaking = voice.speakingUids.includes(p.uid);
                  const isPeerMuted = voice.mutedPeerUids.includes(p.uid);
                  return (
                    <div
                      key={p.uid}
                      className={`rounded-xl px-3 py-2 border flex items-center justify-between gap-2 transition ${
                        isSpeaking
                          ? 'bg-emerald-500/10 border-emerald-400 shadow-[0_0_12px_rgba(16,185,129,0.28)]'
                          : 'bg-[#0B1220] border-[#24364A]'
                      }`}
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <div
                          className={`rounded-full p-0.5 transition ${
                            isSpeaking
                              ? 'ring-2 ring-emerald-400 shadow-[0_0_10px_rgba(52,211,153,0.75)]'
                              : ''
                          }`}
                        >
                          <RivoAvatar
                            name={p.username}
                            src={p.avatarUrl}
                            frameId={p.frameId}
                            size="xs"
                          />
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <p className="text-xs font-bold text-white truncate">
                              {p.username}
                              {isMe ? ' (You)' : ''}
                            </p>
                            {p.teamId && (
                              <span className="px-1.5 py-0.5 rounded bg-[#F5C542]/15 border border-[#F5C542]/40 text-[9px] font-extrabold text-[#FFE07D] shrink-0">
                                Team {p.teamId}
                              </span>
                            )}
                          </div>
                          <p className="text-[10px] text-[#91A1B5]">
                            Lv.{p.level || 1}
                            {isSpeaking ? ' · Speaking' : isPeerMuted ? ' · Muted' : ''}
                          </p>
                        </div>
                      </div>

                      {!isMe && (
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => voice.toggleMutePeer(p.uid)}
                            aria-label={isPeerMuted ? `Unmute ${p.username}` : `Mute ${p.username}`}
                            className={`h-8 px-2 rounded-lg border text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer ${
                              isPeerMuted
                                ? 'bg-rose-500/20 border-rose-400/60 text-rose-200'
                                : 'bg-[#121D30] border-[#2C425E] text-[#CBD5E1] hover:text-white'
                            }`}
                          >
                            {isPeerMuted ? (
                              <VolumeX className="w-3.5 h-3.5" />
                            ) : (
                              <Volume2 className="w-3.5 h-3.5" />
                            )}
                            <span className="hidden sm:inline">{isPeerMuted ? 'Unmute' : 'Mute'}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setReportingPlayer(p);
                              setReportReason(REPORT_REASONS[0]);
                            }}
                            title={`Report ${p.username}`}
                            aria-label={`Report ${p.username}`}
                            className="w-8 h-8 rounded-lg bg-[#121D30] hover:bg-rose-500/20 border border-[#2C425E] hover:border-rose-400/50 text-[#91A1B5] hover:text-rose-200 flex items-center justify-center cursor-pointer"
                          >
                            <Flag className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleBlockPlayer(p)}
                            title={`Block ${p.username}`}
                            aria-label={`Block ${p.username}`}
                            className="w-8 h-8 rounded-lg bg-[#121D30] hover:bg-rose-600/25 border border-[#2C425E] hover:border-rose-400/60 text-[#91A1B5] hover:text-rose-200 flex items-center justify-center cursor-pointer"
                          >
                            <Ban className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
