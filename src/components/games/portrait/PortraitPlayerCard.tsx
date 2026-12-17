import React from 'react';
import { Mic, WifiOff } from 'lucide-react';
import { AvatarWithFrame } from '../../AvatarWithFrame';

export interface PortraitBoardPlayer {
  uid: string;
  username: string;
  avatarUrl: string;
  frameId: string;
  level?: number;
  score: number;
  isBot?: boolean;
  botLabel?: string;
  isOffline?: boolean;
  forfeited?: boolean;
  color?: string;
}

interface PortraitPlayerCardProps {
  player: PortraitBoardPlayer;
  isTurn: boolean;
  /** 0..1 remaining turn progress for circular SVG countdown ring */
  turnProgress?: number;
  turnSecondsLeft?: number;
  accentColor?: string;
  isMe?: boolean;
  isSpeaking?: boolean;
  compact?: boolean;
  statLabel?: string;
  statValue?: string;
  extraBadge?: React.ReactNode;
}

export function PortraitPlayerCard({
  player,
  isTurn,
  turnProgress = 1,
  turnSecondsLeft,
  accentColor = '#F5C542',
  isMe = false,
  isSpeaking = false,
  compact = false,
  statLabel,
  statValue,
  extraBadge,
}: PortraitPlayerCardProps) {
  const avatarSize = compact ? 36 : 44;
  const ringDiameter = avatarSize + 10;
  const strokeWidth = 3;
  const radius = (ringDiameter - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const clampedProgress = Math.max(0, Math.min(1, turnProgress));
  const dashOffset = circumference * (1 - clampedProgress);
  const urgent = isTurn && typeof turnSecondsLeft === 'number' && turnSecondsLeft <= 5;
  const ringStroke = urgent ? '#F43F5E' : accentColor;

  return (
    <div
      className={`relative flex items-center gap-2 rounded-2xl border transition-all duration-200 overflow-visible ${
        compact ? 'px-2 py-1.5 min-w-0 flex-1' : 'px-2.5 py-2'
      } ${
        isTurn
          ? 'bg-gradient-to-br from-[#162742] to-[#0E1A2F] border-amber-400/75 shadow-[0_0_20px_rgba(245,197,66,0.28)]'
          : 'bg-[#0D1729]/90 border-white/[0.1] shadow-[0_4px_14px_rgba(0,0,0,0.4)]'
      }`}
      style={
        isTurn
          ? {
              borderColor: urgent ? 'rgba(244,63,94,0.85)' : `${accentColor}CC`,
              boxShadow: urgent
                ? '0 0 22px rgba(244,63,94,0.38)'
                : `0 0 22px ${accentColor}44`,
            }
          : undefined
      }
    >
      {/* Avatar + Equipped Frame + Circular Turn Countdown Ring (overflow-visible so frames never clip) */}
      <div
        className="relative shrink-0 flex items-center justify-center overflow-visible"
        style={{ width: ringDiameter, height: ringDiameter }}
      >
        {/* Glowing active turn aura */}
        {isTurn && (
          <div
            className="pointer-events-none absolute -inset-1 rounded-full animate-pulse opacity-65"
            style={{
              background: `radial-gradient(circle, ${ringStroke}55 0%, transparent 72%)`,
            }}
          />
        )}

        {/* Circular SVG turn countdown ring */}
        <svg
          width={ringDiameter}
          height={ringDiameter}
          className="pointer-events-none absolute inset-0 -rotate-90 z-10"
          aria-hidden="true"
        >
          <circle
            cx={ringDiameter / 2}
            cy={ringDiameter / 2}
            r={radius}
            fill="none"
            stroke="rgba(255,255,255,0.12)"
            strokeWidth={strokeWidth}
          />
          {isTurn && (
            <circle
              cx={ringDiameter / 2}
              cy={ringDiameter / 2}
              r={radius}
              fill="none"
              stroke={ringStroke}
              strokeWidth={strokeWidth}
              strokeLinecap="round"
              strokeDasharray={circumference}
              strokeDashoffset={dashOffset}
              style={{ transition: 'stroke-dashoffset 220ms linear, stroke 200ms ease' }}
            />
          )}
        </svg>

        {/* Live speaking ring */}
        {isSpeaking && (
          <div className="pointer-events-none absolute -inset-0.5 rounded-full ring-2 ring-emerald-400 shadow-[0_0_12px_rgba(52,211,153,0.75)] z-20" />
        )}

        <div className="relative z-[5] overflow-visible">
          <AvatarWithFrame
            avatar={player.avatarUrl}
            name={player.username}
            frame={player.frameId}
            size={avatarSize}
            reserveMargin={false}
            noRing
          />
        </div>

        {/* Turn seconds badge on active turn */}
        {isTurn && typeof turnSecondsLeft === 'number' && (
          <span
            className={`absolute -bottom-1.5 -right-1 z-30 min-w-[20px] h-[16px] px-1 rounded-md text-[9px] font-extrabold font-mono-num tabular-nums flex items-center justify-center border shadow ${
              urgent
                ? 'bg-rose-500 border-rose-200 text-white'
                : 'bg-[#091221] border-amber-300/80 text-amber-200'
            }`}
          >
            {turnSecondsLeft}s
          </span>
        )}

        {isSpeaking && !isTurn && (
          <span className="absolute -bottom-1 -right-1 z-30 w-4 h-4 rounded-full bg-emerald-500 border border-emerald-100 flex items-center justify-center shadow">
            <Mic className="w-2.5 h-2.5 text-slate-950" />
          </span>
        )}
      </div>

      {/* Info block */}
      <div className="min-w-0 flex-1 leading-tight">
        <div className="flex items-center gap-1 min-w-0">
          <span
            className={`font-extrabold text-white truncate ${
              compact ? 'text-[11px]' : 'text-xs'
            }`}
          >
            {player.username}
          </span>
          {isMe && (
            <span className="text-[9px] font-extrabold uppercase tracking-wider text-amber-300 shrink-0">
              You
            </span>
          )}
          {player.isOffline && (
            <WifiOff className="w-3 h-3 text-rose-400 shrink-0" />
          )}
        </div>

        <div className="flex items-center gap-1.5 mt-0.5 flex-wrap">
          <span className="text-[10px] font-bold text-slate-300/90 font-mono-num">
            Lv.{player.level || 1}
          </span>
          {player.isBot && (
            <span className="text-[9px] font-bold text-sky-300/90">
              · {player.botLabel || 'Practice'}
            </span>
          )}
          {extraBadge}
        </div>
      </div>

      {/* Right stat (Score / Home / Clock) */}
      {(statValue !== undefined || !compact) && (
        <div className="shrink-0 text-right pl-1">
          {statLabel && (
            <div className="text-[9px] font-bold uppercase tracking-wider text-slate-400">
              {statLabel}
            </div>
          )}
          <div
            className={`font-extrabold font-mono-num tabular-nums ${
              compact ? 'text-xs' : 'text-sm'
            }`}
            style={{ color: isTurn ? '#FDE68A' : '#E2E8F0' }}
          >
            {statValue ?? player.score}
          </div>
        </div>
      )}
    </div>
  );
}
