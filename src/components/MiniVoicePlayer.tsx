import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Mic, MicOff, MoreHorizontal, PhoneOff, WifiOff, X } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useVoiceSession } from '../context/VoiceSessionContext';
import { RivoImage } from './RivoBrand';

const BUBBLE_SIZE = 56;
const EDGE_MARGIN = 12;
const TOP_SAFE_MARGIN = 64;
const BOTTOM_TAB_MARGIN = 90;
const POS_STORAGE_KEY = 'rivo_mini_room_bubble_pos_v2';

interface SavedBubblePos {
  side: 'left' | 'right';
  yRatio: number;
}

function loadSavedBubblePos(): SavedBubblePos {
  try {
    const raw = window.localStorage.getItem(POS_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<SavedBubblePos>;
      if (
        (parsed.side === 'left' || parsed.side === 'right') &&
        typeof parsed.yRatio === 'number' &&
        Number.isFinite(parsed.yRatio)
      ) {
        return {
          side: parsed.side,
          yRatio: Math.max(0.05, Math.min(0.92, parsed.yRatio)),
        };
      }
    }
  } catch {
    // ignore
  }
  return { side: 'right', yRatio: 0.72 };
}

function getBounds() {
  const vw = typeof window !== 'undefined' ? window.innerWidth : 390;
  const vh = typeof window !== 'undefined' ? window.innerHeight : 844;
  const bottomSafe = vw >= 1024 ? 28 : BOTTOM_TAB_MARGIN;
  const minX = EDGE_MARGIN;
  const maxX = Math.max(EDGE_MARGIN, vw - BUBBLE_SIZE - EDGE_MARGIN);
  const minY = TOP_SAFE_MARGIN;
  const maxY = Math.max(TOP_SAFE_MARGIN + 40, vh - BUBBLE_SIZE - bottomSafe);
  return { vw, vh, minX, maxX, minY, maxY };
}

function computeSnappedCoords(saved: SavedBubblePos): { x: number; y: number } {
  const { minX, maxX, minY, maxY } = getBounds();
  const x = saved.side === 'left' ? minX : maxX;
  const y = minY + saved.yRatio * Math.max(1, maxY - minY);
  return {
    x: Math.round(x),
    y: Math.round(Math.max(minY, Math.min(maxY, y))),
  };
}

/**
 * DRAGGABLE 56dp FLOATING MINI ROOM BUBBLE
 * - 56x56 round room cover photo with animated speaking pulse & red @mention dot
 * - Draggable anywhere, snaps to left/right edge on release, remembers position
 * - Tap returns to full room; long-press or expand opens Mute/Leave popover
 * - Drag near bottom reveals red "x" drop target to leave the room
 * - Automatically hidden inside active game matches
 */
export function MiniVoicePlayer({
  visible,
  onReturnToRoom,
}: {
  visible: boolean;
  onReturnToRoom: () => void;
}) {
  const { rivoUser } = useAuth();
  const {
    activeRoom,
    micActive,
    micMuted,
    audioConnStatus,
    voiceSpeakingUids,
    unreadMentionCount,
    toggleMicrophone,
    leaveRoom,
    restoreRoom,
  } = useVoiceSession();

  const [inActiveGameMatch, setInActiveGameMatch] = useState<boolean>(() =>
    Boolean((window as unknown as { __rivoGameMatchActive?: boolean }).__rivoGameMatchActive)
  );
  const [pos, setPos] = useState<{ x: number; y: number }>(() =>
    computeSnappedCoords(loadSavedBubblePos())
  );
  const [snappedSide, setSnappedSide] = useState<'left' | 'right'>(() => loadSavedBubblePos().side);
  const [isDragging, setIsDragging] = useState(false);
  const [overLeaveZone, setOverLeaveZone] = useState(false);
  const [showQuickPopover, setShowQuickPopover] = useState(false);
  const [isOffline, setIsOffline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? !navigator.onLine : false
  );

  const dragRef = useRef<{
    pointerId: number;
    startClientX: number;
    startClientY: number;
    startX: number;
    startY: number;
    moved: boolean;
    longPressFired: boolean;
    longPressTimer: number | null;
  } | null>(null);

  // Hide bubble automatically whenever an active game match is playing
  useEffect(() => {
    const onGameState = (e: Event) => {
      const detail = (e as CustomEvent<{ active?: boolean }>).detail;
      setInActiveGameMatch(Boolean(detail?.active));
    };
    window.addEventListener('rivo:game-match-active', onGameState);
    return () => window.removeEventListener('rivo:game-match-active', onGameState);
  }, []);

  // Track browser offline state for Reconnecting indicator
  useEffect(() => {
    const goOnline = () => setIsOffline(false);
    const goOffline = () => setIsOffline(true);
    window.addEventListener('online', goOnline);
    window.addEventListener('offline', goOffline);
    return () => {
      window.removeEventListener('online', goOnline);
      window.removeEventListener('offline', goOffline);
    };
  }, []);

  // Keep bubble clamped inside viewport on resize / rotation
  useEffect(() => {
    const handleResize = () => {
      setPos(computeSnappedCoords(loadSavedBubblePos()));
    };
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  // Close popover when bubble hides or room changes
  useEffect(() => {
    if (!visible || !activeRoom) {
      setShowQuickPopover(false);
    }
  }, [visible, activeRoom?.id]);

  const isClosed = Boolean(
    activeRoom?.roomType === 'ADVANCED' && activeRoom?.micsUnavailable
  );
  const mySeat =
    activeRoom?.seats.find((s) => s.occupantUid === rivoUser?.uid && !s.isOwnerAbsent) || null;
  const canUseMic = Boolean(mySeat && !isClosed);
  const anyoneSpeaking = Boolean(
    !isClosed &&
      (voiceSpeakingUids.size > 0 || activeRoom?.seats.some((s) => s.isSpeaking && !s.isMicMuted))
  );
  const isReconnecting = isOffline || audioConnStatus === 'RECONNECTING';

  const persistSnap = useCallback((x: number, y: number) => {
    const { vw, minX, maxX, minY, maxY } = getBounds();
    const centerX = x + BUBBLE_SIZE / 2;
    const side: 'left' | 'right' = centerX < vw / 2 ? 'left' : 'right';
    const clampedY = Math.max(minY, Math.min(maxY, y));
    const yRatio = (clampedY - minY) / Math.max(1, maxY - minY);
    setSnappedSide(side);
    setPos({ x: Math.round(side === 'left' ? minX : maxX), y: Math.round(clampedY) });
    try {
      window.localStorage.setItem(POS_STORAGE_KEY, JSON.stringify({ side, yRatio }));
    } catch {
      // ignore
    }
  }, []);

  const checkInLeaveZone = (x: number, y: number) => {
    const { vw, vh } = getBounds();
    const cx = x + BUBBLE_SIZE / 2;
    const cy = y + BUBBLE_SIZE / 2;
    return cy >= vh - 125 && Math.abs(cx - vw / 2) <= 95;
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('button[data-mini-control="true"]')) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const timer = window.setTimeout(() => {
      if (dragRef.current && !dragRef.current.moved) {
        dragRef.current.longPressFired = true;
        setShowQuickPopover((prev) => !prev);
      }
    }, 420);

    dragRef.current = {
      pointerId: e.pointerId,
      startClientX: e.clientX,
      startClientY: e.clientY,
      startX: pos.x,
      startY: pos.y,
      moved: false,
      longPressFired: false,
      longPressTimer: timer,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const st = dragRef.current;
    if (!st || st.pointerId !== e.pointerId) return;
    const dx = e.clientX - st.startClientX;
    const dy = e.clientY - st.startClientY;
    if (!st.moved && Math.hypot(dx, dy) > 8) {
      st.moved = true;
      if (st.longPressTimer) {
        window.clearTimeout(st.longPressTimer);
        st.longPressTimer = null;
      }
      setShowQuickPopover(false);
      setIsDragging(true);
    }
    if (st.moved) {
      const { vw, vh } = getBounds();
      const nextX = Math.max(4, Math.min(vw - BUBBLE_SIZE - 4, st.startX + dx));
      const nextY = Math.max(TOP_SAFE_MARGIN - 12, Math.min(vh - BUBBLE_SIZE - 12, st.startY + dy));
      setPos({ x: nextX, y: nextY });
      setOverLeaveZone(checkInLeaveZone(nextX, nextY));
    }
  };

  const handlePointerUpOrCancel = (e: React.PointerEvent<HTMLDivElement>) => {
    const st = dragRef.current;
    if (!st || st.pointerId !== e.pointerId) return;
    if (st.longPressTimer) {
      window.clearTimeout(st.longPressTimer);
      st.longPressTimer = null;
    }
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // ignore
    }
    dragRef.current = null;

    if (st.moved) {
      setIsDragging(false);
      const shouldLeave = checkInLeaveZone(pos.x, pos.y);
      setOverLeaveZone(false);
      if (shouldLeave) {
        setShowQuickPopover(false);
        void leaveRoom();
        return;
      }
      persistSnap(pos.x, pos.y);
      return;
    }

    if (!st.longPressFired) {
      // Clean short tap -> return directly to full room
      setShowQuickPopover(false);
      restoreRoom();
      onReturnToRoom();
    }
  };

  const shouldRender = Boolean(visible && activeRoom && !inActiveGameMatch);

  return (
    <AnimatePresence>
      {shouldRender && activeRoom && (
        <>
          {/* Drag-near-bottom Red "X" Drop Target to Leave Room */}
          <AnimatePresence>
            {isDragging && (
              <motion.div
                initial={{ y: 40, opacity: 0 }}
                animate={{ y: 0, opacity: 1 }}
                exit={{ y: 40, opacity: 0 }}
                className="fixed bottom-6 left-1/2 -translate-x-1/2 z-[65] pointer-events-none flex flex-col items-center gap-1.5"
              >
                <div
                  className={`w-14 h-14 rounded-full border-2 flex items-center justify-center shadow-2xl transition-transform duration-150 ${
                    overLeaveZone
                      ? 'bg-red-600 border-white text-white scale-115 shadow-[0_0_28px_rgba(239,68,68,0.85)]'
                      : 'bg-red-600/85 border-red-300/80 text-white scale-100'
                  }`}
                >
                  <X className="w-7 h-7 stroke-[2.5]" />
                </div>
                <span className="px-2.5 py-0.5 rounded-full bg-black/75 text-[10.5px] font-bold text-red-200 shadow">
                  {overLeaveZone ? 'Release to leave' : 'Drag here to leave'}
                </span>
              </motion.div>
            )}
          </AnimatePresence>

          {/* Draggable 56dp Round Floating Bubble */}
          <motion.div
            key={activeRoom.id}
            initial={{ scale: 0.6, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            exit={{ scale: 0.6, opacity: 0 }}
            transition={{ type: 'spring', stiffness: 360, damping: 28 }}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUpOrCancel}
            onPointerCancel={handlePointerUpOrCancel}
            style={{
              left: `${pos.x}px`,
              top: `${pos.y}px`,
              width: `${BUBBLE_SIZE}px`,
              height: `${BUBBLE_SIZE}px`,
              transition: isDragging
                ? 'none'
                : 'left 220ms cubic-bezier(0.22, 1, 0.36, 1), top 220ms cubic-bezier(0.22, 1, 0.36, 1)',
            }}
            role="button"
            tabIndex={0}
            aria-label={`Return to voice room ${activeRoom.title}`}
            className="fixed z-[62] touch-none select-none cursor-grab active:cursor-grabbing overflow-visible"
          >
            {/* Animated Speaking Ring Pulse */}
            {anyoneSpeaking && (
              <>
                <span
                  aria-hidden="true"
                  className="rivo-speaker-halo pointer-events-none absolute -inset-1.5 rounded-full border-2 border-[#FCE3A1]/90 shadow-[0_0_16px_rgba(252,227,161,0.65)]"
                />
                <span
                  aria-hidden="true"
                  className="rivo-speaker-halo-delayed pointer-events-none absolute -inset-1.5 rounded-full border border-[#38B6FF]/70"
                />
              </>
            )}

            {/* 56dp Round Cover Image */}
            <div
              className={`relative w-14 h-14 rounded-full overflow-hidden border-2 shadow-[0_10px_28px_rgba(0,0,0,0.7)] bg-[#140821] ${
                isReconnecting
                  ? 'border-amber-400'
                  : anyoneSpeaking
                    ? 'border-[#FCE3A1]'
                    : 'border-[#F5C451]/80'
              }`}
            >
              <RivoImage
                src={activeRoom.coverImage}
                alt={activeRoom.title}
                className="w-full h-full object-cover pointer-events-none"
                style={{
                  objectPosition: `${activeRoom.coverCropX ?? 50}% ${activeRoom.coverCropY ?? 50}%`,
                }}
              />
              {/* Subtle animated equalizer bars at bottom when someone speaks */}
              {anyoneSpeaking && (
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-x-0 bottom-0 h-4 bg-gradient-to-t from-black/80 to-transparent flex items-end justify-center gap-0.5 pb-1"
                >
                  <span className="w-0.5 h-2 rounded-full bg-[#FCE3A1] animate-pulse" />
                  <span className="w-0.5 h-3 rounded-full bg-[#38B6FF] animate-bounce" />
                  <span className="w-0.5 h-2 rounded-full bg-[#FCE3A1] animate-pulse" />
                </div>
              )}
            </div>

            {/* Small Red Dot for Unread @mentions While Minimized */}
            {unreadMentionCount > 0 && (
              <span
                aria-label={`${unreadMentionCount} new mentions`}
                className="pointer-events-none absolute -top-0.5 -right-0.5 w-3.5 h-3.5 rounded-full bg-rose-500 ring-2 ring-[#0D1322] shadow"
              />
            )}

            {/* Tiny Expand Button for Quick Controls (alternative to long-press) */}
            <button
              type="button"
              data-mini-control="true"
              onClick={(e) => {
                e.stopPropagation();
                setShowQuickPopover((v) => !v);
              }}
              aria-label="Quick voice room controls"
              className="absolute -bottom-1 -right-1 w-5 h-5 rounded-full bg-[#140821]/95 border border-[#F5C451]/70 text-[#FCE3A1] flex items-center justify-center shadow cursor-pointer"
            >
              <MoreHorizontal className="w-3 h-3" />
            </button>

            {/* Reconnecting Status Pill under the Bubble */}
            {isReconnecting && (
              <div className="pointer-events-none absolute left-1/2 -translate-x-1/2 top-[60px] whitespace-nowrap px-2 py-0.5 rounded-full bg-amber-500/95 text-[#1A0620] text-[9.5px] font-bold shadow flex items-center gap-1">
                <WifiOff className="w-2.5 h-2.5" />
                <span>Reconnecting...</span>
              </div>
            )}

            {/* Compact Long-Press / Expand Quick Popover (Mute & Leave) */}
            <AnimatePresence>
              {showQuickPopover && !isDragging && (
                <motion.div
                  initial={{ scale: 0.85, opacity: 0 }}
                  animate={{ scale: 1, opacity: 1 }}
                  exit={{ scale: 0.85, opacity: 0 }}
                  onClick={(e) => e.stopPropagation()}
                  className={`absolute top-1/2 -translate-y-1/2 flex items-center gap-1.5 px-2 py-1.5 rounded-full bg-[#130820]/95 border border-[#F5C451]/55 backdrop-blur-xl shadow-2xl ${
                    snappedSide === 'right' ? 'right-[64px]' : 'left-[64px]'
                  }`}
                >
                  <button
                    type="button"
                    data-mini-control="true"
                    disabled={!canUseMic}
                    onClick={() => void toggleMicrophone()}
                    title={
                      !canUseMic
                        ? 'Take a seat in room to use mic'
                        : micActive && !micMuted
                          ? 'Mute mic'
                          : 'Unmute mic'
                    }
                    aria-label={micActive && !micMuted ? 'Mute microphone' : 'Unmute microphone'}
                    className={`w-8 h-8 rounded-full border flex items-center justify-center cursor-pointer disabled:opacity-35 ${
                      micActive && !micMuted && !isClosed
                        ? 'bg-[#087FFF] border-[#38B6FF] text-white'
                        : 'bg-white/10 border-white/15 text-[#FCE3A1]'
                    }`}
                  >
                    {micActive && !micMuted && !isClosed ? (
                      <Mic className="w-4 h-4" />
                    ) : (
                      <MicOff className="w-4 h-4" />
                    )}
                  </button>
                  <button
                    type="button"
                    data-mini-control="true"
                    onClick={() => {
                      setShowQuickPopover(false);
                      void leaveRoom();
                    }}
                    title="Leave room"
                    aria-label="Leave room"
                    className="w-8 h-8 rounded-full bg-red-500/20 hover:bg-red-500/35 border border-red-400/50 text-red-300 flex items-center justify-center cursor-pointer"
                  >
                    <PhoneOff className="w-4 h-4" />
                  </button>
                </motion.div>
              )}
            </AnimatePresence>
          </motion.div>
        </>
      )}
    </AnimatePresence>
  );
}
