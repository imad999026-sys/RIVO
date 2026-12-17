import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Crown, Lock, Mic, MicOff, Plus } from 'lucide-react';
import {
  computeSeatStageGeometry,
  type ComputedSeatPosition,
} from '../config/roomConfig';
import { isVipOnlyFrame } from '../config/economyConfig';
import { getSeatGridOverlay, subscribeSeatGridOverlay } from '../lib/debugLog';
import type { RoomEmoteEvent, RoomSeat, RoomSeatLink, VoiceRoom } from '../types/rivo';
import { AvatarWithFrame, RivoUsername } from './RivoBrand';
import { SeatEmoteOverlay } from './EmoteSystem';
import { SeatRelationshipLink } from './SeatRelationshipLink';

export interface VoiceRoomSeatStageProps {
  room: VoiceRoom;
  currentUid: string;
  micActive: boolean;
  micMuted: boolean;
  activeSeatLinks: RoomSeatLink[];
  ariaLabel?: string;
  voiceSpeakingUids: Set<string>;
  voiceSpeakingLevels: Record<string, number>;
  badgeMap: Map<string, { vipLevel?: number }>;
  activeSeatEmotes: Record<string, RoomEmoteEvent>;
  onSelectSeat: (seat: RoomSeat) => void;
  onOpenUserProfile: (uid: string) => void;
  onOpenSeatLink: (link: RoomSeatLink) => void;
  onSeatLinkImageMissing: (info: { link: RoomSeatLink; src: string }) => void;
}

export const VoiceRoomSeatStage: React.FC<VoiceRoomSeatStageProps> = ({
  room,
  currentUid,
  micActive,
  micMuted,
  activeSeatLinks,
  ariaLabel = 'Voice Room Seats',
  voiceSpeakingUids,
  voiceSpeakingLevels,
  badgeMap,
  activeSeatEmotes,
  onSelectSeat,
  onOpenUserProfile,
  onOpenSeatLink,
  onSeatLinkImageMissing,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [stageWidth, setStageWidth] = useState<number>(() => {
    if (typeof window !== 'undefined') {
      return Math.min(460, Math.max(320, window.innerWidth));
    }
    return 360;
  });
  const [showGridOverlay, setShowGridOverlay] = useState<boolean>(() => getSeatGridOverlay());

  useEffect(() => {
    setShowGridOverlay(getSeatGridOverlay());
    return subscribeSeatGridOverlay(() => {
      setShowGridOverlay(getSeatGridOverlay());
    });
  }, []);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const updateWidth = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0) {
        setStageWidth(rect.width);
      }
    };
    updateWidth();
    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver((entries) => {
        for (const entry of entries) {
          if (entry.contentRect.width > 0) {
            setStageWidth(entry.contentRect.width);
          }
        }
      });
      ro.observe(el);
      return () => ro.disconnect();
    }
    window.addEventListener('resize', updateWidth);
    return () => window.removeEventListener('resize', updateWidth);
  }, []);

  const extraSeatsActive = Boolean(room.extraSeatsEnabled && (room.seats?.length || 0) >= 16);

  const geometry = useMemo(
    () => computeSeatStageGeometry(stageWidth, extraSeatsActive),
    [stageWidth, extraSeatsActive]
  );

  const seatPosByIndex = useMemo(() => {
    const map = new Map<number, ComputedSeatPosition>();
    for (const pos of geometry.seats) {
      map.set(pos.seatIndex, pos);
    }
    return map;
  }, [geometry.seats]);

  const seatByIndex = useMemo(() => {
    const map = new Map<number, RoomSeat>();
    for (const s of room.seats || []) {
      map.set(s.seatIndex, s);
    }
    return map;
  }, [room.seats]);

  const ownerIsPresentInRoom = useMemo(() => {
    if (room.ownerPresent === false) return false;
    return room.participants.some((p) => p.uid === room.ownerUid);
  }, [room.ownerPresent, room.ownerUid, room.participants]);

  const visibleLinks = useMemo(() => {
    return (activeSeatLinks || [])
      .map((link) => {
        const posA = seatPosByIndex.get(link.seatIndexA);
        const posB = seatPosByIndex.get(link.seatIndexB);
        if (!posA || !posB || posA.row !== posB.row) return null;
        const leftPos = posA.centerX <= posB.centerX ? posA : posB;
        const rightPos = posA.centerX <= posB.centerX ? posB : posA;
        const leftEdge = leftPos.centerX + leftPos.radius;
        const rightEdge = rightPos.centerX - rightPos.radius;
        const spanWidth = Math.max(0, rightEdge - leftEdge);
        if (spanWidth < 8) return null;
        return {
          link,
          leftEdge,
          spanWidth,
          centerY: leftPos.centerY,
          variant: (leftPos.row === 'TOP' ? 'top' : leftPos.row === 'EXTRA' ? 'extra' : 'row') as
            | 'top'
            | 'row'
            | 'extra',
        };
      })
      .filter((item): item is NonNullable<typeof item> => Boolean(item));
  }, [activeSeatLinks, seatPosByIndex]);

  const s = geometry.scale;
  const ringStrokePx = Math.max(1.2, 1.5 * s);

  return (
    <section
      ref={containerRef}
      aria-label={ariaLabel}
      className="relative shrink-0 touch-none overscroll-none w-full max-w-[460px] mx-auto overflow-visible select-none transition-[height] duration-300 ease-out"
      style={{ height: `${geometry.stageHeight}px` }}
    >
      {/* Neighbor Relationship Links (exact avatar edge to avatar edge on same row) */}
      {visibleLinks.map(({ link, leftEdge, spanWidth, centerY, variant }) => (
        <div
          key={link.pairKey}
          className="pointer-events-none absolute -translate-y-1/2 z-20 overflow-visible"
          style={{
            left: `${leftEdge}px`,
            width: `${spanWidth}px`,
            top: `${centerY}px`,
          }}
        >
          <SeatRelationshipLink
            link={link}
            variant={variant}
            onClick={onOpenSeatLink}
            onImageMissing={onSeatLinkImageMissing}
          />
        </div>
      ))}

      {/* Exact-Coordinate Seat Circles & Single-Line Usernames */}
      {geometry.seats.map((pos) => {
        const rawSeat = seatByIndex.get(pos.seatIndex);
        const seat: RoomSeat = rawSeat || {
          seatIndex: pos.seatIndex,
          seatType: pos.seatIndex === 0 ? 'OWNER' : 'SPEAKER',
          occupantUid: null,
          occupantName: null,
          occupantAvatar: null,
          occupantVipLevel: 0,
          occupantFrameId: null,
          isLocked: false,
          isMicMuted: true,
          isMicLive: false,
          isSpeaking: false,
        };

        const isOwnerSeat = pos.seatIndex === 0;
        const isExtraSeat = pos.row === 'EXTRA';
        const seatOccupantUid = isOwnerSeat ? seat.occupantUid || room.ownerUid : seat.occupantUid;
        const seatOccupantName = isOwnerSeat
          ? seat.occupantName || room.ownerName
          : seat.occupantName;
        const seatOccupantAvatar = isOwnerSeat
          ? seat.occupantAvatar || room.ownerAvatar
          : seat.occupantAvatar;
        const isOwnerAbsent =
          isOwnerSeat &&
          (seat.isOwnerAbsent ||
            seat.ownerPresenceStatus === 'LEAVE' ||
            !ownerIsPresentInRoom);
        const isMine = Boolean(seatOccupantUid && seatOccupantUid === currentUid);
        const occupantPart = seatOccupantUid
          ? room.participants.find((p) => p.uid === seatOccupantUid)
          : undefined;
        const isAdminMuted = Boolean(occupantPart?.isMutedByAdmin);
        const isMicOpen = Boolean(
          seatOccupantUid &&
            !isOwnerAbsent &&
            !isAdminMuted &&
            !room.micsUnavailable &&
            (isMine ? micActive && !micMuted : seat.isMicLive && !seat.isMicMuted)
        );
        const realAudioLevel = seatOccupantUid ? voiceSpeakingLevels[seatOccupantUid] || 0 : 0;
        const isSpeakingNow = Boolean(
          !isOwnerAbsent &&
            isMicOpen &&
            seatOccupantUid &&
            (voiceSpeakingUids.has(seatOccupantUid) || realAudioLevel >= 12 || seat.isSpeaking)
        );

        const userBadges = seatOccupantUid ? badgeMap.get(seatOccupantUid) : undefined;
        const effectiveVip =
          userBadges?.vipLevel ??
          seat.occupantVipLevel ??
          (isOwnerSeat ? room.ownerVipLevel : 0) ??
          0;
        const seatEmote = seatOccupantUid ? activeSeatEmotes[seatOccupantUid] : undefined;
        const effectiveFrameId =
          effectiveVip > 0 || !isVipOnlyFrame(seat.occupantFrameId)
            ? seat.occupantFrameId
            : 'default';

        const avatarPx = Math.round(pos.diameter);
        const micBadgePx = Math.max(13, Math.round(pos.diameter * (isExtraSeat ? 0.36 : 0.28)));
        const micIconPx = Math.max(8, Math.round(micBadgePx * 0.58));
        const crownBadgePx = Math.max(16, Math.round(pos.diameter * 0.27));
        const plusIconPx = Math.max(14, Math.round(pos.diameter * 0.36));

        return (
          <React.Fragment key={pos.seatIndex}>
            {/* Seat Avatar / Empty Gold Ring anchored at exact (centerX, centerY) */}
            <div
              className="absolute -translate-x-1/2 -translate-y-1/2 z-10 isolate flex items-center justify-center overflow-visible"
              style={{
                left: `${pos.centerX}px`,
                top: `${pos.centerY}px`,
                width: `${avatarPx}px`,
                height: `${avatarPx}px`,
              }}
            >
              <button
                type="button"
                onClick={() => {
                  if (room.status === 'CLOSED') return;
                  if (isOwnerSeat) {
                    onSelectSeat({
                      ...seat,
                      occupantUid: seatOccupantUid,
                      occupantName: seatOccupantName,
                      occupantAvatar: seatOccupantAvatar,
                      isOwnerAbsent,
                      ownerPresenceStatus: isOwnerAbsent ? 'LEAVE' : 'ONLINE',
                    });
                    return;
                  }
                  onSelectSeat(seat);
                }}
                aria-label={
                  isOwnerSeat
                    ? `${seatOccupantName || 'Room Owner'} Seat 1`
                    : seatOccupantUid
                      ? `${seatOccupantName} on Seat ${pos.seatIndex + 1}`
                      : `Seat ${pos.seatIndex + 1}`
                }
                style={{ width: `${avatarPx}px`, height: `${avatarPx}px` }}
                className="relative p-0 border-0 bg-transparent cursor-pointer flex items-center justify-center overflow-visible"
              >
                {/* Animated Speaking Halo */}
                {isSpeakingNow && (
                  <>
                    <span
                      aria-hidden="true"
                      className="rivo-speaker-halo pointer-events-none absolute -inset-1.5 rounded-full border-2 border-[#FCE3A1]/90 shadow-[0_0_12px_rgba(252,227,161,0.55)]"
                    />
                    <span
                      aria-hidden="true"
                      className="rivo-speaker-halo-delayed pointer-events-none absolute -inset-1.5 rounded-full border border-[#F6C860]/70"
                    />
                  </>
                )}

                {/* Active Seat Emote Overlay */}
                {seatEmote && (
                  <div className="pointer-events-none absolute -top-6 left-1/2 -translate-x-1/2 z-40">
                    <SeatEmoteOverlay
                      key={seatEmote.id}
                      event={seatEmote}
                      size={isExtraSeat ? 60 : 84}
                    />
                  </div>
                )}

                {seatOccupantUid ? (
                  <div
                    style={{ width: `${avatarPx}px`, height: `${avatarPx}px` }}
                    className={`relative flex items-center justify-center overflow-visible ${
                      isOwnerAbsent ? 'opacity-50 grayscale-[35%]' : ''
                    }`}
                  >
                    <AvatarWithFrame
                      name={seatOccupantName || 'Speaker'}
                      src={seatOccupantAvatar}
                      frameId={effectiveFrameId}
                      vipLevel={effectiveVip}
                      size={avatarPx}
                      noRing
                      reserveMargin={false}
                      debugLogContext={`Room Seat #${pos.seatIndex + 1}`}
                    />
                    {(!effectiveFrameId || effectiveFrameId === 'default') && (
                      <span
                        aria-hidden="true"
                        className={`pointer-events-none absolute inset-0 rounded-full ${
                          isSpeakingNow
                            ? 'border-[#FCE3A1] shadow-[0_0_10px_rgba(252,227,161,0.5)]'
                            : 'border-[#F2D184]/80'
                        }`}
                        style={{ borderWidth: `${ringStrokePx}px`, borderStyle: 'solid' }}
                      />
                    )}
                  </div>
                ) : (
                  /* Empty seat: thin 1.5*s light-gold ring, transparent background, small "+" or Lock */
                  <div
                    style={{
                      width: `${avatarPx}px`,
                      height: `${avatarPx}px`,
                      borderWidth: `${ringStrokePx}px`,
                      borderStyle: 'solid',
                      borderColor: seat.isLocked
                        ? 'rgba(245, 206, 122, 0.48)'
                        : 'rgba(247, 219, 148, 0.85)',
                    }}
                    className="rounded-full bg-transparent flex items-center justify-center transition-colors hover:border-[#FFF4CC]"
                  >
                    {seat.isLocked ? (
                      <Lock
                        style={{ width: `${Math.round(plusIconPx * 0.82)}px`, height: `${Math.round(plusIconPx * 0.82)}px` }}
                        className="text-[#F5CE7A]/80 drop-shadow-[0_1px_3px_rgba(0,0,0,0.85)]"
                      />
                    ) : (
                      <Plus
                        style={{ width: `${plusIconPx}px`, height: `${plusIconPx}px` }}
                        className="text-[#FCE7AF] drop-shadow-[0_1px_3px_rgba(0,0,0,0.85)] stroke-[1.75]"
                      />
                    )}
                  </div>
                )}

                {/* Owner Seat Crown at Top-Left */}
                {isOwnerSeat && (
                  <span
                    aria-label="Room owner"
                    style={{ width: `${crownBadgePx}px`, height: `${crownBadgePx}px` }}
                    className="pointer-events-none absolute -top-1 -left-1 z-30 rounded-full bg-gradient-to-br from-[#FFF1B8] via-[#F5C451] to-[#B47815] border border-[#1A0620] flex items-center justify-center shadow-[0_2px_6px_rgba(0,0,0,0.65)]"
                  >
                    <Crown
                      style={{
                        width: `${Math.round(crownBadgePx * 0.58)}px`,
                        height: `${Math.round(crownBadgePx * 0.58)}px`,
                      }}
                      className="text-[#1A0620]"
                    />
                  </span>
                )}

                {/* Bottom-Right Mic / Mute Badge */}
                {seatOccupantUid && (
                  <span
                    title={isMicOpen ? 'Microphone Live' : 'Microphone Muted'}
                    style={{ width: `${micBadgePx}px`, height: `${micBadgePx}px` }}
                    className={`pointer-events-none absolute -bottom-0.5 -right-0.5 z-30 rounded-full border border-[#1A0620] flex items-center justify-center shadow ${
                      isMicOpen
                        ? 'bg-gradient-to-br from-[#FCE3A1] to-[#D4972C] text-[#1A0620]'
                        : 'bg-[#260A2B] text-[#C9A875]'
                    }`}
                  >
                    {isMicOpen ? (
                      <Mic style={{ width: `${micIconPx}px`, height: `${micIconPx}px` }} />
                    ) : (
                      <MicOff style={{ width: `${micIconPx}px`, height: `${micIconPx}px` }} />
                    )}
                  </span>
                )}
              </button>
            </div>

            {/* Under Avatar: ONLY Single-Line Username with Ellipsis (nothing else!) */}
            {seatOccupantUid && (
              <div
                className="absolute -translate-x-1/2 z-30 flex items-center justify-center overflow-hidden"
                style={{
                  left: `${pos.centerX}px`,
                  top: `${pos.nameTopY}px`,
                  width: `${pos.maxNameWidth}px`,
                }}
              >
                <button
                  type="button"
                  onClick={() => onOpenUserProfile(seatOccupantUid)}
                  style={{
                    fontSize: `${pos.nameFontPx}px`,
                    lineHeight: `${Math.round(pos.nameFontPx * 1.25)}px`,
                  }}
                  className="w-full font-medium truncate whitespace-nowrap text-center [text-shadow:0_1px_4px_rgba(0,0,0,0.95)] hover:text-[#FCE3A1] transition-colors cursor-pointer"
                >
                  <span
                    className={
                      isOwnerAbsent
                        ? 'text-white/60'
                        : effectiveVip > 0
                          ? 'text-[#FCE3A1] font-semibold'
                          : 'text-white'
                    }
                  >
                    <RivoUsername
                      name={seatOccupantName || 'Speaker'}
                      nameColor={effectiveVip > 0 ? seat.occupantNameColor : undefined}
                      vipLevel={effectiveVip}
                      vipActive={effectiveVip > 0}
                    />
                  </span>
                </button>
              </div>
            )}
          </React.Fragment>
        );
      })}

      {/* Developer Toggle: "Seat grid overlay" (OFF by default on every app start) */}
      {showGridOverlay && (
        <svg
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 z-50 overflow-visible"
          width={geometry.width}
          height={geometry.stageHeight}
          viewBox={`0 0 ${geometry.width} ${geometry.stageHeight}`}
        >
          {/* Vertical column center lines */}
          {[0.12, 0.36, 0.5, 0.64, 0.88].map((fx) => {
            const x = fx * geometry.width;
            return (
              <line
                key={`vx_${fx}`}
                x1={x}
                y1={0}
                x2={x}
                y2={geometry.stageHeight}
                stroke={fx === 0.5 ? 'rgba(56,189,248,0.55)' : 'rgba(52,211,153,0.45)'}
                strokeWidth="1"
                strokeDasharray="4 3"
              />
            );
          })}
          {/* Horizontal row center lines */}
          {[70, 190, 270, ...(extraSeatsActive ? [340] : [])].map((yDp) => {
            const y = yDp * geometry.scale;
            return (
              <line
                key={`hy_${yDp}`}
                x1={0}
                y1={y}
                x2={geometry.width}
                y2={y}
                stroke="rgba(250,204,21,0.5)"
                strokeWidth="1"
                strokeDasharray="4 3"
              />
            );
          })}
          {/* Target seat circles */}
          {geometry.seats.map((pos) => (
            <g key={`dbg_${pos.seatIndex}`}>
              <circle
                cx={pos.centerX}
                cy={pos.centerY}
                r={pos.radius}
                fill="none"
                stroke={pos.row === 'EXTRA' ? '#38BDF8' : '#22C55E'}
                strokeWidth="1.25"
                strokeDasharray="3 2"
              />
              <circle cx={pos.centerX} cy={pos.centerY} r="2" fill="#F43F5E" />
              <text
                x={pos.centerX}
                y={pos.centerY - pos.radius - 3}
                textAnchor="middle"
                fill="#A7F3D0"
                fontSize="9"
                fontFamily="monospace"
              >
                #{pos.seatIndex + 1} ({Math.round(pos.diameter)}px)
              </text>
            </g>
          ))}
          {/* Stage metrics badge */}
          <rect x={4} y={4} width={154} height={16} rx={4} fill="rgba(0,0,0,0.75)" />
          <text x={9} y={15} fill="#34D399" fontSize="9.5" fontFamily="monospace">
            W={Math.round(geometry.width)}px s={geometry.scale.toFixed(3)} H={geometry.stageHeight}px
          </text>
        </svg>
      )}
    </section>
  );
};
