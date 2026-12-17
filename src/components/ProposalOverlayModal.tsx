import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Heart, Loader2, Sparkles, Volume2, VolumeX, X } from 'lucide-react';
import type { MarriageProposalRecord, WeddingRingItem } from '../types/rivo';
import { RingCollectionArtwork } from './RingCollectionArtwork';

interface ProposalOverlayModalProps {
  proposal: MarriageProposalRecord;
  ring: WeddingRingItem;
  currentUid: string;
  onRespond: (decision: 'ACCEPT' | 'REJECT' | 'CANCEL') => Promise<void>;
  onClose: () => void;
  onAcceptedOpenCoupleHome?: () => void;
}

type ModalStage = 'PENDING' | 'ACCEPT_ZOOM' | 'ACCEPT_SPLIT' | 'REJECT_CRACK';

/**
 * Lightweight zero-dependency Web Audio synthesizer for:
 * - Soft romantic harp arpeggio on popup open
 * - Celebratory golden chime cascade on Accept
 * - Gentle wistful minor chord on Reject
 */
function playProposalAudio(mode: 'AMBIENT' | 'ACCEPT' | 'REJECT', muted: boolean) {
  if (muted || typeof window === 'undefined') return;
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;

    const playNote = (freq: number, start: number, duration: number, peakGain: number, type: OscillatorType = 'sine') => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, start);
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(peakGain, start + 0.04);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + duration + 0.05);
    };

    if (mode === 'AMBIENT') {
      // Soft romantic Fmaj7 harp arpeggio
      [349.23, 440.0, 523.25, 659.25, 880.0].forEach((f, idx) => {
        playNote(f, now + idx * 0.14, 1.35, 0.045, 'triangle');
      });
    } else if (mode === 'ACCEPT') {
      // Radiant golden couple celebration fanfare + bell shimmer
      [523.25, 659.25, 783.99, 1046.5, 1318.5, 1567.98].forEach((f, idx) => {
        playNote(f, now + idx * 0.09, 1.6, 0.06, 'triangle');
      });
      playNote(2093.0, now + 0.55, 1.8, 0.04, 'sine');
    } else if (mode === 'REJECT') {
      // Gentle wistful descending minor notes
      [440.0, 392.0, 329.63, 293.66].forEach((f, idx) => {
        playNote(f, now + idx * 0.22, 1.4, 0.04, 'sine');
      });
    }

    setTimeout(() => {
      ctx.close().catch(() => {});
    }, 3200);
  } catch {
    // Ignore autoplay restriction errors
  }
}

export const ProposalOverlayModal: React.FC<ProposalOverlayModalProps> = ({
  proposal,
  ring,
  currentUid,
  onRespond,
  onClose,
  onAcceptedOpenCoupleHome,
}) => {
  const [stage, setStage] = useState<ModalStage>('PENDING');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [muted, setMuted] = useState(false);
  const timersRef = useRef<number[]>([]);
  const isRecipient = proposal.receiverId === currentUid;

  const hearts = useMemo(
    () =>
      Array.from({ length: 14 }, (_, i) => ({
        id: i,
        left: `${6 + ((i * 19) % 88)}%`,
        delay: `${(i * 0.38) % 3.6}s`,
        duration: `${3.6 + (i % 4) * 0.65}s`,
        size: 11 + (i % 4) * 4,
      })),
    []
  );

  const petals = useMemo(
    () =>
      Array.from({ length: 22 }, (_, i) => ({
        id: i,
        left: `${3 + ((i * 17) % 94)}%`,
        delay: `${(i * 0.24) % 3.5}s`,
        duration: `${4.2 + (i % 4) * 0.9}s`,
        color:
          i % 3 === 0
            ? '#FB7185'
            : i % 3 === 1
              ? '#F43F5E'
              : '#FDE047',
      })),
    []
  );

  const fireworks = useMemo(
    () => [
      { id: 1, top: '16%', left: '18%', color: '#FDE047', delay: '0s' },
      { id: 2, top: '20%', left: '80%', color: '#FB7185', delay: '0.28s' },
      { id: 3, top: '34%', left: '12%', color: '#38BDF8', delay: '0.52s' },
      { id: 4, top: '32%', left: '86%', color: '#C084FC', delay: '0.75s' },
      { id: 5, top: '12%', left: '50%', color: '#F59E0B', delay: '0.4s' },
    ],
    []
  );

  useEffect(() => {
    playProposalAudio('AMBIENT', muted);
    return () => {
      timersRef.current.forEach((t) => window.clearTimeout(t));
      timersRef.current = [];
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleDecision = async (decision: 'ACCEPT' | 'REJECT' | 'CANCEL') => {
    if (submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      await onRespond(decision);
      if (decision === 'ACCEPT') {
        playProposalAudio('ACCEPT', muted);
        setStage('ACCEPT_ZOOM');
        const t1 = window.setTimeout(() => setStage('ACCEPT_SPLIT'), 680);
        const t2 = window.setTimeout(() => {
          onClose();
          onAcceptedOpenCoupleHome?.();
        }, 4200);
        timersRef.current.push(t1, t2);
      } else if (decision === 'REJECT') {
        playProposalAudio('REJECT', muted);
        setStage('REJECT_CRACK');
        const t1 = window.setTimeout(() => {
          onClose();
        }, 2800);
        timersRef.current.push(t1);
      } else {
        onClose();
      }
    } catch (err: any) {
      setError(err.message || 'Could not process proposal response.');
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[130] flex items-center justify-center p-4 overflow-hidden"
      style={{
        background:
          stage === 'REJECT_CRACK'
            ? 'radial-gradient(circle at 50% 35%, rgba(30,27,54,0.96) 0%, rgba(7,10,18,0.99) 75%)'
            : 'radial-gradient(circle at 50% 25%, rgba(44,18,68,0.94) 0%, rgba(11,14,30,0.97) 58%, rgba(5,7,14,0.99) 100%)',
        backdropFilter: 'blur(14px)',
      }}
    >
      {/* Subtle twinkling starfield */}
      <div className="pointer-events-none absolute inset-0 overflow-hidden">
        {Array.from({ length: 24 }, (_, idx) => (
          <span
            key={idx}
            className="rivo-twinkle-star absolute rounded-full bg-white"
            style={{
              width: idx % 3 === 0 ? 3 : 2,
              height: idx % 3 === 0 ? 3 : 2,
              top: `${(idx * 17) % 92}%`,
              left: `${(idx * 23) % 96}%`,
              animationDelay: `${(idx * 0.25) % 2.4}s`,
            }}
          />
        ))}
      </div>

      {/* Floating heart particles in Pending state */}
      {stage === 'PENDING' && (
        <div className="pointer-events-none absolute inset-0 overflow-hidden">
          {hearts.map((h) => (
            <Heart
              key={h.id}
              className="rivo-proposal-heart absolute bottom-8 text-rose-400/75 fill-rose-400/55"
              style={{
                left: h.left,
                width: h.size,
                height: h.size,
                animationDelay: h.delay,
                animationDuration: h.duration,
              }}
            />
          ))}
        </div>
      )}

      {/* Fireworks + Falling Rose Petals on ACCEPT */}
      {(stage === 'ACCEPT_ZOOM' || stage === 'ACCEPT_SPLIT') && (
        <div className="pointer-events-none absolute inset-0 overflow-hidden">
          {/* Golden light burst */}
          <div
            className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-[min(380px,95vw)] h-[min(380px,95vw)] rounded-full blur-3xl animate-pulse"
            style={{
              background:
                'radial-gradient(circle, rgba(253,224,71,0.45) 0%, rgba(251,113,133,0.22) 52%, transparent 75%)',
            }}
          />
          {fireworks.map((fw) => (
            <div
              key={fw.id}
              className="rivo-firework-burst absolute w-24 h-24 rounded-full"
              style={{
                top: fw.top,
                left: fw.left,
                animationDelay: fw.delay,
                background: `radial-gradient(circle, ${fw.color} 0%, ${fw.color}88 30%, transparent 72%)`,
                boxShadow: `0 0 36px ${fw.color}`,
              }}
            />
          ))}
          {petals.map((p) => (
            <span
              key={p.id}
              className="rivo-proposal-petal absolute top-0 rounded-tl-full rounded-br-full"
              style={{
                left: p.left,
                width: 11,
                height: 15,
                backgroundColor: p.color,
                animationDelay: p.delay,
                animationDuration: p.duration,
                boxShadow: `0 0 10px ${p.color}88`,
              }}
            />
          ))}
        </div>
      )}

      {/* Slow drifting rose petals on REJECT */}
      {stage === 'REJECT_CRACK' && (
        <div className="pointer-events-none absolute inset-0 overflow-hidden">
          {petals.slice(0, 12).map((p) => (
            <span
              key={p.id}
              className="rivo-proposal-petal absolute top-0 rounded-tl-full rounded-br-full opacity-55"
              style={{
                left: p.left,
                width: 9,
                height: 13,
                backgroundColor: '#FDA4AF',
                animationDelay: p.delay,
                animationDuration: '6.8s',
              }}
            />
          ))}
        </div>
      )}

      {/* Top right controls (Audio toggle + Close) */}
      <div className="absolute top-4 right-4 z-30 flex items-center gap-2">
        <button
          type="button"
          onClick={() => setMuted((prev) => !prev)}
          aria-label={muted ? 'Unmute romantic sound' : 'Mute romantic sound'}
          className="w-10 h-10 rounded-full bg-white/10 border border-white/15 flex items-center justify-center text-white/85 hover:bg-white/15"
        >
          {muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
        </button>
        {stage === 'PENDING' && (
          <button
            type="button"
            onClick={onClose}
            aria-label="Close proposal"
            className="w-10 h-10 rounded-full bg-white/10 border border-white/15 flex items-center justify-center text-white/85 hover:bg-white/15"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      {/* Main Centered Experience Card */}
      <div className="relative z-20 w-full max-w-md rounded-3xl border border-amber-300/25 bg-[#0C1222]/85 backdrop-blur-xl p-6 text-center shadow-[0_28px_80px_rgba(0,0,0,0.75)]">
        {/* === ACCEPT CELEBRATION === */}
        {(stage === 'ACCEPT_ZOOM' || stage === 'ACCEPT_SPLIT') && (
          <div className="py-5 space-y-5">
            <div className="inline-flex items-center gap-1.5 px-3.5 py-1 rounded-full bg-amber-400/15 border border-amber-300/35 text-[11px] font-extrabold uppercase tracking-[0.2em] text-amber-200">
              <Sparkles className="w-3.5 h-3.5" />
              Forever Begins Now
            </div>

            {/* Both Avatars + Splitting Dual Rings Animation */}
            <div className="relative h-36 flex items-center justify-center">
              {/* Left Partner Avatar */}
              <div className="absolute left-4 top-1/2 -translate-y-1/2 flex flex-col items-center">
                <div className="w-20 h-20 rounded-full p-[2.5px] bg-gradient-to-tr from-amber-300 via-rose-400 to-fuchsia-400 shadow-[0_0_24px_rgba(251,113,133,0.65)]">
                  {proposal.senderAvatar ? (
                    <img
                      src={proposal.senderAvatar}
                      alt={proposal.senderName}
                      referrerPolicy="no-referrer"
                      className="w-full h-full rounded-full object-cover bg-[#111A28]"
                    />
                  ) : (
                    <div className="w-full h-full rounded-full bg-[#152133] flex items-center justify-center text-xl font-bold text-white">
                      {proposal.senderName.slice(0, 1).toUpperCase()}
                    </div>
                  )}
                </div>
                <span className="mt-1.5 text-xs font-bold text-white truncate max-w-[92px]">
                  {proposal.senderName}
                </span>
              </div>

              {/* Right Partner Avatar */}
              <div className="absolute right-4 top-1/2 -translate-y-1/2 flex flex-col items-center">
                <div className="w-20 h-20 rounded-full p-[2.5px] bg-gradient-to-tr from-sky-300 via-amber-300 to-rose-400 shadow-[0_0_24px_rgba(253,224,71,0.65)]">
                  {proposal.receiverAvatar ? (
                    <img
                      src={proposal.receiverAvatar}
                      alt={proposal.receiverName}
                      referrerPolicy="no-referrer"
                      className="w-full h-full rounded-full object-cover bg-[#111A28]"
                    />
                  ) : (
                    <div className="w-full h-full rounded-full bg-[#152133] flex items-center justify-center text-xl font-bold text-white">
                      {proposal.receiverName.slice(0, 1).toUpperCase()}
                    </div>
                  )}
                </div>
                <span className="mt-1.5 text-xs font-bold text-white truncate max-w-[92px]">
                  {proposal.receiverName}
                </span>
              </div>

              {/* Stage 1: Ring zooms to center; Stage 2: Splits into TWO rings flying to both avatars */}
              {stage === 'ACCEPT_ZOOM' ? (
                <div className="relative z-20 scale-125 transition-transform duration-500">
                  <RingCollectionArtwork ring={ring} size="xl" />
                </div>
              ) : (
                <>
                  <div className="rivo-ring-fly-left absolute z-20">
                    <RingCollectionArtwork ring={ring} size="md" />
                  </div>
                  <div className="rivo-ring-fly-right absolute z-20">
                    <RingCollectionArtwork ring={ring} size="md" />
                  </div>
                  <div className="relative z-10 w-12 h-12 rounded-full bg-gradient-to-tr from-rose-500 to-amber-300 flex items-center justify-center shadow-[0_0_28px_rgba(251,113,133,0.9)] animate-pulse">
                    <Heart className="w-6 h-6 text-white fill-white" />
                  </div>
                </>
              )}
            </div>

            <div className="space-y-1.5">
              <h2 className="text-2xl font-extrabold font-display bg-gradient-to-r from-amber-200 via-rose-200 to-amber-300 bg-clip-text text-transparent">
                You are now a couple!
              </h2>
              <p className="text-xs text-[#C7D0DA]">
                {proposal.senderName} &amp; {proposal.receiverName} are united with the{' '}
                <span className="text-amber-200 font-semibold">{ring.name}</span>.
              </p>
            </div>

            <button
              type="button"
              onClick={() => {
                onClose();
                onAcceptedOpenCoupleHome?.();
              }}
              className="w-full py-3 rounded-2xl bg-gradient-to-r from-rose-500 via-pink-500 to-amber-400 text-white font-bold text-sm shadow-[0_10px_28px_rgba(244,63,94,0.45)] hover:brightness-110"
            >
              Enter Couple Home
            </button>
          </div>
        )}

        {/* === REJECT ANIMATION === */}
        {stage === 'REJECT_CRACK' && (
          <div className="py-7 space-y-5">
            <div className="relative w-32 h-32 mx-auto flex items-center justify-center">
              <div className="opacity-45 grayscale contrast-75 scale-95 transition-all duration-700">
                <RingCollectionArtwork ring={ring} size="xl" animate={false} />
              </div>
              {/* Soft crack of light across the dimmed ring */}
              <svg
                viewBox="0 0 100 100"
                className="rivo-light-crack pointer-events-none absolute inset-0 w-full h-full"
                fill="none"
              >
                <path
                  d="M58 10L48 36L56 50L44 68L52 90"
                  stroke="#E2E8F0"
                  strokeWidth="2.4"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  style={{ filter: 'drop-shadow(0 0 8px rgba(226,232,240,0.95))' }}
                />
              </svg>
            </div>
            <div className="space-y-1.5">
              <h3 className="text-lg font-bold font-display text-white">Proposal Gently Declined</h3>
              <p className="text-xs text-[#91A1B5] leading-relaxed">
                A polite notice has been sent to <span className="text-white font-semibold">{proposal.senderName}</span>, and the{' '}
                <span className="text-amber-200 font-semibold">{ring.name}</span> has been safely returned to their Ring Box.
              </p>
            </div>
          </div>
        )}

        {/* === PENDING PROPOSAL POPUP === */}
        {stage === 'PENDING' && (
          <div className="space-y-5">
            <div className="inline-flex items-center gap-1.5 px-3.5 py-1 rounded-full bg-rose-500/15 border border-rose-400/35 text-[11px] font-bold uppercase tracking-[0.18em] text-rose-200">
              <Heart className="w-3.5 h-3.5 fill-rose-400 text-rose-400" />
              {isRecipient ? 'Marriage Proposal' : 'Proposal Pending'}
            </div>

            {/* Floating Glowing Real Ring Showcase */}
            <div className="relative flex flex-col items-center justify-center py-2">
              <div
                className="pointer-events-none absolute w-40 h-40 rounded-full blur-2xl"
                style={{
                  background: `radial-gradient(circle, ${ring.accentColor}66 0%, rgba(251,113,133,0.2) 55%, transparent 75%)`,
                }}
              />
              <div className="rivo-proposal-float relative z-10">
                <RingCollectionArtwork ring={ring} size="xl" />
              </div>
              <div className="mt-2 flex items-center gap-2">
                <span className="text-sm font-extrabold text-amber-200 font-display">{ring.name}</span>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-amber-400/15 border border-amber-300/35 text-amber-200">
                  {ring.tier}
                </span>
              </div>
            </div>

            {/* Proposer -> Recipient Pair */}
            <div className="flex items-center justify-center gap-4">
              <div className="flex flex-col items-center">
                <div className="w-14 h-14 rounded-full p-[2px] bg-gradient-to-tr from-amber-300 to-rose-400">
                  {proposal.senderAvatar ? (
                    <img
                      src={proposal.senderAvatar}
                      alt={proposal.senderName}
                      referrerPolicy="no-referrer"
                      className="w-full h-full rounded-full object-cover bg-[#111A28]"
                    />
                  ) : (
                    <div className="w-full h-full rounded-full bg-[#152133] flex items-center justify-center text-base font-bold text-white">
                      {proposal.senderName.slice(0, 1).toUpperCase()}
                    </div>
                  )}
                </div>
                <span className="mt-1 text-xs font-bold text-white truncate max-w-[100px]">
                  {proposal.senderName}
                </span>
              </div>

              <div className="flex flex-col items-center gap-1">
                <Heart className="w-5 h-5 text-rose-400 fill-rose-400 animate-pulse" />
                <span className="text-[10px] font-mono-num text-amber-200/80">
                  {ring.priceCoins.toLocaleString()} coins
                </span>
              </div>

              <div className="flex flex-col items-center">
                <div className="w-14 h-14 rounded-full p-[2px] bg-gradient-to-tr from-sky-300 to-rose-400">
                  {proposal.receiverAvatar ? (
                    <img
                      src={proposal.receiverAvatar}
                      alt={proposal.receiverName}
                      referrerPolicy="no-referrer"
                      className="w-full h-full rounded-full object-cover bg-[#111A28]"
                    />
                  ) : (
                    <div className="w-full h-full rounded-full bg-[#152133] flex items-center justify-center text-base font-bold text-white">
                      {proposal.receiverName.slice(0, 1).toUpperCase()}
                    </div>
                  )}
                </div>
                <span className="mt-1 text-xs font-bold text-white truncate max-w-[100px]">
                  {proposal.receiverName}
                </span>
              </div>
            </div>

            {/* Personal Romantic Message */}
            <div className="rounded-2xl bg-white/[0.05] border border-white/10 px-4 py-3 text-left">
              <p className="text-[11px] uppercase tracking-wider text-rose-200/80 font-bold mb-1">
                From {proposal.senderName}
              </p>
              <p className="text-sm text-white/95 leading-relaxed italic">
                &ldquo;{proposal.message || 'Will you be my partner on RIVO and build our forever together?'}&rdquo;
              </p>
            </div>

            {error && (
              <div className="rounded-xl bg-rose-500/15 border border-rose-400/35 px-3 py-2 text-xs text-rose-200">
                {error}
              </div>
            )}

            {/* Action Buttons */}
            {isRecipient ? (
              <div className="grid grid-cols-2 gap-3 pt-1">
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => handleDecision('REJECT')}
                  className="py-3 rounded-2xl bg-white/[0.07] border border-white/15 text-sm font-bold text-[#C7D0DA] hover:bg-white/[0.12] disabled:opacity-50"
                >
                  Reject
                </button>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => handleDecision('ACCEPT')}
                  className="py-3 rounded-2xl bg-gradient-to-r from-rose-500 via-pink-500 to-amber-400 text-sm font-extrabold text-white shadow-[0_10px_28px_rgba(244,63,94,0.45)] hover:brightness-110 disabled:opacity-50 inline-flex items-center justify-center gap-1.5"
                >
                  {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
                  Accept
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-3 pt-1">
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => handleDecision('CANCEL')}
                  className="py-3 rounded-2xl bg-rose-500/15 border border-rose-400/30 text-sm font-bold text-rose-200 hover:bg-rose-500/25 disabled:opacity-50"
                >
                  Cancel Proposal
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  className="py-3 rounded-2xl bg-white/[0.08] border border-white/15 text-sm font-bold text-white hover:bg-white/[0.12]"
                >
                  Keep Waiting
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
