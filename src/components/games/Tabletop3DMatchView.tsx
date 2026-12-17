import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Crown,
  Dices,
  RotateCcw,
  Shield,
  Sparkles,
  Swords,
  Target,
  Trophy,
} from 'lucide-react';
import type { PaidPrizePayoutEntry, PlayTogetherGameId } from '../../config/gamesConfig';
import {
  useGraphicsQuality,
  type GraphicsQualityTier,
} from '../../lib/graphicsSettings';
import { playGameCue, triggerHaptic } from '../../lib/sound';
import {
  mountLudoTabletop,
  type LudoTabletopController,
} from '../../game3d/tabletop/ludoTabletopScene';
import {
  mountCarromTabletop,
  type CarromTabletopController,
} from '../../game3d/tabletop/carromTabletopScene';
import {
  mountPoolTabletop,
  type PoolTabletopController,
} from '../../game3d/tabletop/poolTabletopScene';
import {
  mountChessTabletop,
  type ChessTabletopController,
} from '../../game3d/tabletop/chessTabletopScene';
import type { LudoColor, LudoStateView } from './LudoRoyaleBoard';
import type { ArcadeGameStateView } from './ArcadeGameArenas';
import { RivoAvatar } from '../RivoBrand';
import { CoinIcon } from '../CoinIcon';

export type TabletopGameId = 'ludo_royale' | 'carrom_adda' | 'pool_8ball' | 'chess_duel';

export interface TabletopPlayerCardInfo {
  uid: string;
  username: string;
  avatarUrl: string;
  frameId: string;
  level?: number;
  score: number;
  isBot?: boolean;
  botLabel?: string;
  teamId?: 'A' | 'B';
  color?: LudoColor;
}

export interface Tabletop3DMatchViewProps {
  gameType: TabletopGameId;
  mode: 'FREE' | 'PAID';
  players: TabletopPlayerCardInfo[];
  myUid: string;
  ludo?: LudoStateView;
  arcade?: ArcadeGameStateView;
  speakingUids: string[];
  busy: boolean;
  prizeCoins: number;
  payouts?: PaidPrizePayoutEntry[];
  xpAwarded?: number;
  winnerUid: string | null;
  onAction: (action: string, payload?: Record<string, unknown>) => Promise<void>;
  onPlayAgain: () => void;
  onExit: () => void;
}

const LUDO_DOT_COLORS: Record<LudoColor, string> = {
  red: '#EF4444',
  blue: '#3B82F6',
  green: '#22C55E',
  yellow: '#F5C542',
};

function TabletopPlayerCard({
  player,
  isMe,
  isActiveTurn,
  isSpeaking,
  turnProgress,
  turnSecondsLeft,
  tokenHomeCount,
  align,
}: {
  player: TabletopPlayerCardInfo;
  isMe: boolean;
  isActiveTurn: boolean;
  isSpeaking: boolean;
  turnProgress: number;
  turnSecondsLeft: number | null;
  tokenHomeCount?: number;
  align: 'left' | 'right';
}) {
  const radius = 18;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference * (1 - Math.max(0, Math.min(1, turnProgress)));
  const accentHex = player.color ? LUDO_DOT_COLORS[player.color] : '#F5C542';

  return (
    <div
      className={`pointer-events-auto w-[136px] sm:w-[152px] rounded-xl p-2 border transition select-none ${
        isSpeaking
          ? 'bg-[#0B1622]/92 border-emerald-400 shadow-[0_0_16px_rgba(16,185,129,0.45)]'
          : isActiveTurn
            ? 'bg-[#17120A]/92 border-[#F5C542] shadow-[0_0_16px_rgba(245,197,66,0.38)]'
            : 'bg-[#0B1220]/88 border-[#24364A]'
      }`}
    >
      <div className={`flex items-center gap-2 ${align === 'right' ? 'flex-row-reverse text-right' : ''}`}>
        {/* Avatar with glowing SVG turn countdown ring & live speaking ring */}
        <div className="relative w-10 h-10 shrink-0 flex items-center justify-center">
          <svg
            viewBox="0 0 42 42"
            className="absolute inset-0 w-10 h-10 -rotate-90 pointer-events-none"
          >
            <circle
              cx="21"
              cy="21"
              r={radius}
              fill="none"
              stroke="rgba(255,255,255,0.12)"
              strokeWidth="2.5"
            />
            {isActiveTurn && (
              <circle
                cx="21"
                cy="21"
                r={radius}
                fill="none"
                stroke={turnSecondsLeft !== null && turnSecondsLeft <= 5 ? '#FB7185' : accentHex}
                strokeWidth="2.8"
                strokeLinecap="round"
                strokeDasharray={circumference}
                strokeDashoffset={dashOffset}
              />
            )}
          </svg>
          <div
            className={`rounded-full transition ${
              isSpeaking
                ? 'ring-2 ring-emerald-400 shadow-[0_0_12px_rgba(52,211,153,0.85)]'
                : ''
            }`}
          >
            <RivoAvatar
              name={player.username}
              src={player.avatarUrl}
              frameId={player.frameId}
              size="xs"
            />
          </div>
          {isActiveTurn && turnSecondsLeft !== null && (
            <span className="absolute -bottom-1 right-0 px-1 rounded bg-[#0B1220] border border-[#F5C542]/60 text-[9px] font-mono-num font-black text-[#FFE07D] leading-tight">
              {turnSecondsLeft}s
            </span>
          )}
        </div>

        {/* Name, Level, Team/Practice, Score */}
        <div className="min-w-0 flex-1">
          <div className={`flex items-center gap-1 ${align === 'right' ? 'justify-end' : ''}`}>
            {player.color && (
              <span
                className="w-2 h-2 rounded-full shrink-0"
                style={{ backgroundColor: LUDO_DOT_COLORS[player.color] }}
              />
            )}
            <p className="text-[11px] font-extrabold text-white truncate leading-tight">
              {player.username}
              {isMe ? ' · You' : ''}
            </p>
          </div>
          <div
            className={`mt-0.5 flex items-center gap-1 text-[10px] text-[#9BB0C9] ${
              align === 'right' ? 'justify-end' : ''
            }`}
          >
            <span>Lv.{player.level || 1}</span>
            {player.isBot && (
              <span className="px-1 rounded bg-sky-500/20 text-[9px] font-bold text-sky-200">
                {player.botLabel || 'Practice'}
              </span>
            )}
            {player.teamId && (
              <span className="px-1 rounded bg-[#F5C542]/20 text-[9px] font-bold text-[#FFE07D]">
                T-{player.teamId}
              </span>
            )}
          </div>
          <div
            className={`mt-1 flex items-center gap-1.5 text-[10px] font-mono-num font-extrabold ${
              align === 'right' ? 'justify-end' : ''
            }`}
          >
            <span className="text-[#F5C542]">
              {typeof tokenHomeCount === 'number'
                ? `${tokenHomeCount}/4 Home`
                : `${player.score} pts`}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}

/**
 * Unified realistic 3D tabletop viewport & HUD for Ludo Royale, Carrom Adda,
 * 8 Ball Pool, and Chess Duel.
 * - No characters anywhere: real 3D room + table + physical pieces.
 * - Flanking player cards on left/right (8px grid) keeping the central 3D board unobstructed.
 * - Interactive direct tap/drag on the 3D board plane + slim bottom control row.
 */
export default function Tabletop3DMatchView({
  gameType,
  mode,
  players,
  myUid,
  ludo,
  arcade,
  speakingUids,
  busy,
  prizeCoins,
  payouts,
  xpAwarded,
  winnerUid,
  onAction,
  onPlayAgain,
  onExit,
}: Tabletop3DMatchViewProps) {
  const { effectiveQuality: quality, setPreference: setQuality } = useGraphicsQuality();
  const canvasHostRef = useRef<HTMLDivElement | null>(null);

  const ludoCtrlRef = useRef<LudoTabletopController | null>(null);
  const carromCtrlRef = useRef<CarromTabletopController | null>(null);
  const poolCtrlRef = useRef<PoolTabletopController | null>(null);
  const chessCtrlRef = useRef<ChessTabletopController | null>(null);

  const [contextLost, setContextLost] = useState(false);
  const [remountKey, setRemountKey] = useState(0);
  const [qualityNotice, setQualityNotice] = useState<string | null>(null);
  const [aimAngle, setAimAngle] = useState(0);
  const [shotPower, setShotPower] = useState(74);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const onActionRef = useRef(onAction);
  onActionRef.current = onAction;
  const busyRef = useRef(busy);
  busyRef.current = busy;

  // Derived turn & finish state
  const isFinished = Boolean(
    winnerUid ||
      ludo?.phase === 'FINISHED' ||
      arcade?.phase === 'FINISHED'
  );
  const activeTurnIndex =
    gameType === 'ludo_royale'
      ? ludo?.turnIndex ?? 0
      : arcade?.turnIndex ?? 0;
  const activePlayer = players[activeTurnIndex] || players[0];
  const isMyTurn = Boolean(!isFinished && activePlayer?.uid === myUid);

  // Live countdown ticker for Ludo / tabletop turns
  useEffect(() => {
    if (isFinished) return;
    const id = window.setInterval(() => setNowMs(Date.now()), 250);
    return () => window.clearInterval(id);
  }, [isFinished]);

  const turnDurationMs = ludo?.turnDurationMs || 18000;
  const turnElapsedMs = ludo?.turnStartedAtMs ? Math.max(0, nowMs - ludo.turnStartedAtMs) : 0;
  const turnSecondsLeft =
    !isFinished && ludo?.turnStartedAtMs
      ? Math.max(0, Math.ceil((turnDurationMs - turnElapsedMs) / 1000))
      : null;
  const turnProgress =
    !isFinished && ludo?.turnStartedAtMs
      ? Math.max(0, Math.min(1, 1 - turnElapsedMs / turnDurationMs))
      : 1;

  // Mount the matching Three.js tabletop scene lazily & dispose cleanly on exit
  useEffect(() => {
    const host = canvasHostRef.current;
    if (!host) return;
    setContextLost(false);

    const handleDowngrade = (nextTier: GraphicsQualityTier) => {
      setQuality(nextTier);
      setQualityNotice(`Graphics adjusted to ${nextTier.toUpperCase()} for smooth FPS`);
      window.setTimeout(() => setQualityNotice(null), 3500);
    };

    if (gameType === 'ludo_royale') {
      const ctrl = mountLudoTabletop({
        container: host,
        qualityTier: quality,
        onSelectToken: (tokenIndex) => {
          if (busyRef.current) return;
          triggerHaptic(15);
          void onActionRef.current('MOVE', { tokenIndex });
        },
        onTapDice: () => {
          if (busyRef.current) return;
          triggerHaptic(30);
          void onActionRef.current('ROLL');
        },
        onContextLost: () => setContextLost(true),
        onQualityDowngraded: handleDowngrade,
      });
      ludoCtrlRef.current = ctrl;
      return () => {
        ctrl.dispose();
        ludoCtrlRef.current = null;
      };
    }

    if (gameType === 'carrom_adda') {
      const ctrl = mountCarromTabletop({
        container: host,
        qualityTier: quality,
        onDragAimChange: (ang, pwr) => {
          setAimAngle(ang);
          setShotPower(pwr);
        },
        onDragStrikeRelease: (ang, pwr) => {
          if (busyRef.current) return;
          triggerHaptic(30);
          carromCtrlRef.current?.triggerShotAnimation(ang, pwr, 1);
          void onActionRef.current('STRIKE', { angle: ang, power: pwr, target: 'COIN' });
        },
        onContextLost: () => setContextLost(true),
        onQualityDowngraded: handleDowngrade,
      });
      carromCtrlRef.current = ctrl;
      return () => {
        ctrl.dispose();
        carromCtrlRef.current = null;
      };
    }

    if (gameType === 'pool_8ball') {
      const ctrl = mountPoolTabletop({
        container: host,
        qualityTier: quality,
        onDragAimChange: (ang, pwr) => {
          setAimAngle(ang);
          setShotPower(pwr);
        },
        onDragShootRelease: (ang, pwr) => {
          if (busyRef.current) return;
          triggerHaptic(30);
          poolCtrlRef.current?.triggerShotAnimation(ang, pwr);
          void onActionRef.current('SHOOT', { angle: ang, power: pwr, shotType: 'CLEAN' });
        },
        onContextLost: () => setContextLost(true),
        onQualityDowngraded: handleDowngrade,
      });
      poolCtrlRef.current = ctrl;
      return () => {
        ctrl.dispose();
        poolCtrlRef.current = null;
      };
    }

    const ctrl = mountChessTabletop({
      container: host,
      qualityTier: quality,
      onTapBoardMove: () => {
        if (busyRef.current) return;
        triggerHaptic(15);
        void onActionRef.current('CHESS_MOVE', { tactic: 'DEVELOP' });
      },
      onContextLost: () => setContextLost(true),
      onQualityDowngraded: handleDowngrade,
    });
    chessCtrlRef.current = ctrl;
    return () => {
      ctrl.dispose();
      chessCtrlRef.current = null;
    };
  }, [gameType, remountKey]);

  // Propagate runtime quality changes without remounting the WebGL context
  useEffect(() => {
    ludoCtrlRef.current?.setQualityTier(quality);
    carromCtrlRef.current?.setQualityTier(quality);
    poolCtrlRef.current?.setQualityTier(quality);
    chessCtrlRef.current?.setQualityTier(quality);
  }, [quality]);

  // Sync Ludo state into 3D scene
  useEffect(() => {
    if (gameType === 'ludo_royale' && ludo && ludoCtrlRef.current) {
      ludoCtrlRef.current.syncState(ludo, myUid, isMyTurn);
    }
  }, [gameType, ludo, myUid, isMyTurn]);

  // Sync Carrom / Pool aim & Chess move count into 3D scenes
  useEffect(() => {
    if (gameType === 'carrom_adda') {
      carromCtrlRef.current?.syncAim(aimAngle, shotPower, isMyTurn && !busy);
    } else if (gameType === 'pool_8ball') {
      poolCtrlRef.current?.syncAim(aimAngle, shotPower, isMyTurn && !busy);
    } else if (gameType === 'chess_duel') {
      const movesCount = Number(arcade?.data?.movesCount || 0);
      chessCtrlRef.current?.syncMoveCount(movesCount, isMyTurn && !busy);
    }
  }, [gameType, aimAngle, shotPower, isMyTurn, busy, arcade?.data?.movesCount]);

  // Animate opponent's Carrom/Pool shot when server round increments
  const lastArcadeRoundRef = useRef<number>(arcade?.round ?? 1);
  useEffect(() => {
    if (!arcade) return;
    if (arcade.round > lastArcadeRoundRef.current) {
      lastArcadeRoundRef.current = arcade.round;
      if (gameType === 'carrom_adda') {
        carromCtrlRef.current?.triggerShotAnimation(
          (arcade.round * 17) % 36 - 18,
          70,
          1
        );
      } else if (gameType === 'pool_8ball') {
        poolCtrlRef.current?.triggerShotAnimation(
          (arcade.round * 23) % 40 - 20,
          76
        );
      }
    }
  }, [gameType, arcade?.round]);

  // Split players cleanly into left & right flanks (2p: 1 left / 1 right; 3-4p: 2 left / 1-2 right)
  const { leftPlayers, rightPlayers } = useMemo(() => {
    const left: TabletopPlayerCardInfo[] = [];
    const right: TabletopPlayerCardInfo[] = [];
    players.forEach((p, idx) => {
      if (idx % 2 === 0) left.push(p);
      else right.push(p);
    });
    return { leftPlayers: left, rightPlayers: right };
  }, [players]);

  const winnerPlayer = players.find((p) => p.uid === (winnerUid || ludo?.winnerUid || arcade?.winnerUid));
  const iWon = Boolean(winnerPlayer && winnerPlayer.uid === myUid);

  const fireCarromShot = async (target: 'COIN' | 'QUEEN') => {
    if (busy || !isMyTurn) return;
    triggerHaptic(30);
    carromCtrlRef.current?.triggerShotAnimation(aimAngle, shotPower, target === 'QUEEN' ? 2 : 1);
    await onAction('STRIKE', { angle: aimAngle, power: shotPower, target });
  };

  const firePoolShot = async (shotType: 'CLEAN' | 'BANK') => {
    if (busy || !isMyTurn) return;
    triggerHaptic(30);
    poolCtrlRef.current?.triggerShotAnimation(aimAngle, shotPower);
    await onAction('SHOOT', { angle: aimAngle, power: shotPower, shotType });
  };

  const fireChessMove = async (tactic: 'DEVELOP' | 'FORK' | 'CHECK') => {
    if (busy || !isMyTurn) return;
    triggerHaptic(15);
    await onAction('CHESS_MOVE', { tactic });
  };

  const getLudoHomeCount = (uid: string): number | undefined => {
    if (gameType !== 'ludo_royale' || !ludo) return undefined;
    const tokens = ludo.tokensByUid[uid];
    if (!tokens) return 0;
    return tokens.filter((pos) => pos >= 56).length;
  };

  return (
    <div className="relative w-full h-full overflow-hidden bg-[#0A090B]">
      {/* Isolated Full-Bleed Three.js Tabletop Canvas */}
      <div
        ref={canvasHostRef}
        className="absolute inset-0 w-full h-full touch-none"
      />

      {/* WebGL Context Lost Recovery Card */}
      {contextLost && (
        <div className="absolute inset-0 z-30 bg-[#0A0D14]/92 flex items-center justify-center p-4">
          <div className="max-w-xs w-full rounded-2xl bg-[#111A28] border border-[#2C425E] p-4 text-center space-y-3">
            <p className="text-sm font-extrabold text-white">3D Table Paused</p>
            <p className="text-xs text-[#9BB0C9]">
              Your device reset the graphics context. Tap below to restore the table.
            </p>
            <button
              type="button"
              onClick={() => setRemountKey((k) => k + 1)}
              className="w-full h-10 rounded-xl bg-[#F5C542] text-[#0B1018] text-xs font-extrabold inline-flex items-center justify-center gap-2 cursor-pointer"
            >
              <RotateCcw className="w-4 h-4" />
              <span>Restore 3D Table</span>
            </button>
          </div>
        </div>
      )}

      {/* Adaptive Quality Notice */}
      {qualityNotice && (
        <div className="pointer-events-none absolute top-2 left-1/2 -translate-x-1/2 z-20 px-3 py-1 rounded-lg bg-[#0B1220]/90 border border-[#F5C542]/45 text-[10px] font-bold text-[#FFE07D] whitespace-nowrap">
          {qualityNotice}
        </div>
      )}

      {/* Flanking Left & Right Player Cards (8px grid, central table stays 100% clear & clickable) */}
      <div className="pointer-events-none absolute inset-x-2 top-2 bottom-14 z-10 flex items-stretch justify-between gap-2">
        <div className="flex flex-col justify-between gap-2">
          {leftPlayers.map((p) => (
            <TabletopPlayerCard
              key={p.uid}
              player={p}
              isMe={p.uid === myUid}
              isActiveTurn={!isFinished && activePlayer?.uid === p.uid}
              isSpeaking={speakingUids.includes(p.uid)}
              turnProgress={turnProgress}
              turnSecondsLeft={turnSecondsLeft}
              tokenHomeCount={getLudoHomeCount(p.uid)}
              align="left"
            />
          ))}
        </div>

        <div className="flex flex-col justify-between gap-2 items-end">
          {rightPlayers.map((p) => (
            <TabletopPlayerCard
              key={p.uid}
              player={p}
              isMe={p.uid === myUid}
              isActiveTurn={!isFinished && activePlayer?.uid === p.uid}
              isSpeaking={speakingUids.includes(p.uid)}
              turnProgress={turnProgress}
              turnSecondsLeft={turnSecondsLeft}
              tokenHomeCount={getLudoHomeCount(p.uid)}
              align="right"
            />
          ))}
        </div>
      </div>

      {/* Slim Bottom Control Row (h-12, 8px grid, centered below the 3D table) */}
      {!isFinished && (
        <div className="pointer-events-none absolute inset-x-2 bottom-2 z-20 flex justify-center">
          <div className="pointer-events-auto h-12 max-w-[540px] w-full px-2 rounded-xl bg-[#0B1220]/92 border border-[#2C425E] shadow-xl flex items-center justify-between gap-2">
            {/* LUDO CONTROLS */}
            {gameType === 'ludo_royale' && ludo && (
              <>
                <div className="min-w-0 flex-1 px-1">
                  <p className="text-[11px] font-extrabold text-white truncate">
                    {isMyTurn
                      ? ludo.phase === 'ROLL'
                        ? 'Your Turn — Roll the Ivory Dice'
                        : `Rolled ${ludo.diceValue}! Tap a glowing token`
                      : `${activePlayer?.username || 'Player'}'s turn`}
                  </p>
                  <p className="text-[10px] text-[#9BB0C9] truncate">{ludo.lastAction}</p>
                </div>

                {isMyTurn && ludo.phase === 'ROLL' ? (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => {
                      playGameCue('dice');
                      triggerHaptic(30);
                      void onAction('ROLL');
                    }}
                    className="h-9 px-4 rounded-lg bg-gradient-to-r from-[#F5C542] to-[#F59E0B] text-[#0B1018] text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer active:scale-95 disabled:opacity-50 shrink-0"
                  >
                    <Dices className="w-4 h-4" />
                    <span>Roll Dice</span>
                  </button>
                ) : isMyTurn && ludo.phase === 'MOVE' ? (
                  <div className="flex items-center gap-1.5 shrink-0">
                    {ludo.movableTokenIndices.map((idx) => (
                      <button
                        key={idx}
                        type="button"
                        disabled={busy}
                        onClick={() => {
                          triggerHaptic(15);
                          void onAction('MOVE', { tokenIndex: idx });
                        }}
                        className="h-9 px-2.5 rounded-lg bg-[#087FFF] hover:bg-[#38B6FF] text-white text-xs font-extrabold cursor-pointer active:scale-95 disabled:opacity-50"
                      >
                        Token #{idx + 1}
                      </button>
                    ))}
                  </div>
                ) : (
                  <span className="px-2.5 h-8 rounded-lg bg-[#121D30] border border-[#24364A] text-[11px] font-bold text-[#9BB0C9] inline-flex items-center shrink-0">
                    {ludo.diceValue ? `Dice: ${ludo.diceValue}` : 'Waiting'}
                  </span>
                )}
              </>
            )}

            {/* CARROM CONTROLS */}
            {gameType === 'carrom_adda' && (
              <>
                <div className="flex items-center gap-2 flex-1 min-w-0">
                  <label className="flex items-center gap-1.5 text-[10px] font-bold text-[#CBD5E1] shrink-0">
                    <span>Aim</span>
                    <input
                      type="range"
                      min={-55}
                      max={55}
                      value={aimAngle}
                      disabled={!isMyTurn || busy}
                      onChange={(e) => setAimAngle(Number(e.target.value))}
                      className="w-16 sm:w-24 accent-[#F5C542]"
                    />
                  </label>
                  <label className="flex items-center gap-1.5 text-[10px] font-bold text-[#CBD5E1] shrink-0">
                    <span>Pwr {shotPower}%</span>
                    <input
                      type="range"
                      min={25}
                      max={100}
                      value={shotPower}
                      disabled={!isMyTurn || busy}
                      onChange={(e) => setShotPower(Number(e.target.value))}
                      className="w-16 sm:w-24 accent-[#38B6FF]"
                    />
                  </label>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    disabled={!isMyTurn || busy}
                    onClick={() => void fireCarromShot('COIN')}
                    className="h-9 px-3 rounded-lg bg-gradient-to-r from-[#F5C542] to-[#F59E0B] text-[#0B1018] text-xs font-extrabold inline-flex items-center gap-1 cursor-pointer active:scale-95 disabled:opacity-45"
                  >
                    <Target className="w-3.5 h-3.5" />
                    <span>Strike</span>
                  </button>
                  <button
                    type="button"
                    disabled={!isMyTurn || busy}
                    onClick={() => void fireCarromShot('QUEEN')}
                    className="h-9 px-2.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-extrabold inline-flex items-center gap-1 cursor-pointer active:scale-95 disabled:opacity-45"
                  >
                    <Crown className="w-3.5 h-3.5" />
                    <span>Queen</span>
                  </button>
                </div>
              </>
            )}

            {/* 8 BALL POOL CONTROLS */}
            {gameType === 'pool_8ball' && (
              <>
                <div className="flex items-center gap-2 flex-1 min-w-0">
                  <label className="flex items-center gap-1.5 text-[10px] font-bold text-[#CBD5E1] shrink-0">
                    <span>Aim</span>
                    <input
                      type="range"
                      min={-180}
                      max={180}
                      value={aimAngle}
                      disabled={!isMyTurn || busy}
                      onChange={(e) => setAimAngle(Number(e.target.value))}
                      className="w-16 sm:w-24 accent-emerald-400"
                    />
                  </label>
                  <label className="flex items-center gap-1.5 text-[10px] font-bold text-[#CBD5E1] shrink-0">
                    <span>Cue {shotPower}%</span>
                    <input
                      type="range"
                      min={25}
                      max={100}
                      value={shotPower}
                      disabled={!isMyTurn || busy}
                      onChange={(e) => setShotPower(Number(e.target.value))}
                      className="w-16 sm:w-24 accent-[#F5C542]"
                    />
                  </label>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    disabled={!isMyTurn || busy}
                    onClick={() => void firePoolShot('CLEAN')}
                    className="h-9 px-3 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-[#05180E] text-xs font-extrabold inline-flex items-center gap-1 cursor-pointer active:scale-95 disabled:opacity-45"
                  >
                    <Target className="w-3.5 h-3.5" />
                    <span>Shoot</span>
                  </button>
                  <button
                    type="button"
                    disabled={!isMyTurn || busy}
                    onClick={() => void firePoolShot('BANK')}
                    className="h-9 px-2.5 rounded-lg bg-[#087FFF] hover:bg-[#38B6FF] text-white text-xs font-extrabold cursor-pointer active:scale-95 disabled:opacity-45"
                  >
                    Bank
                  </button>
                </div>
              </>
            )}

            {/* CHESS DUEL CONTROLS */}
            {gameType === 'chess_duel' && (
              <>
                <div className="min-w-0 flex-1 px-1">
                  <p className="text-[11px] font-extrabold text-white truncate">
                    {isMyTurn
                      ? 'Your Move — Choose Tactic or Tap Board'
                      : `${activePlayer?.username || 'Opponent'} is thinking...`}
                  </p>
                  <p className="text-[10px] text-[#9BB0C9] truncate">
                    Move #{Number(arcade?.data?.movesCount || 0)} · {arcade?.lastAction || 'Classical Staunton Duel'}
                  </p>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    disabled={!isMyTurn || busy}
                    onClick={() => void fireChessMove('DEVELOP')}
                    className="h-9 px-2.5 rounded-lg bg-[#1B2B45] hover:bg-[#253B5E] border border-[#38B6FF]/40 text-white text-xs font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-45"
                  >
                    <Shield className="w-3.5 h-3.5 text-[#38B6FF]" />
                    <span>Develop</span>
                  </button>
                  <button
                    type="button"
                    disabled={!isMyTurn || busy}
                    onClick={() => void fireChessMove('FORK')}
                    className="h-9 px-2.5 rounded-lg bg-[#087FFF] hover:bg-[#38B6FF] text-white text-xs font-extrabold inline-flex items-center gap-1 cursor-pointer disabled:opacity-45"
                  >
                    <Swords className="w-3.5 h-3.5" />
                    <span>Fork</span>
                  </button>
                  <button
                    type="button"
                    disabled={!isMyTurn || busy}
                    onClick={() => void fireChessMove('CHECK')}
                    className="h-9 px-2.5 rounded-lg bg-gradient-to-r from-[#F5C542] to-[#F59E0B] text-[#0B1018] text-xs font-extrabold inline-flex items-center gap-1 cursor-pointer disabled:opacity-45"
                  >
                    <Crown className="w-3.5 h-3.5" />
                    <span>Check</span>
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* Compact Landscape Match Complete Overlay (fits 640x360 cleanly) */}
      {isFinished && (
        <div className="absolute inset-0 z-30 bg-black/75 flex items-center justify-center p-2 sm:p-4">
          <div className="w-full max-w-md rounded-2xl bg-[#0D1524] border border-[#F5C542]/50 p-4 shadow-2xl space-y-3">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-10 h-10 rounded-xl bg-[#F5C542]/20 border border-[#F5C542]/50 flex items-center justify-center shrink-0">
                  <Trophy className="w-5 h-5 text-[#F5C542]" />
                </div>
                <div className="min-w-0">
                  <p className="text-sm font-extrabold text-white truncate">
                    {iWon
                      ? 'Victory! You Won the Table'
                      : `${winnerPlayer?.username || 'Opponent'} Won the Match`}
                  </p>
                  <p className="text-[11px] text-[#9BB0C9]">
                    {mode === 'PAID'
                      ? `Paid Prize Pool · ${prizeCoins.toLocaleString()} RIVO Coins`
                      : `Practice Match · +${xpAwarded || 20} XP & Daily Task Progress (No Coin Prize)`}
                  </p>
                </div>
              </div>
              {winnerPlayer && (
                <RivoAvatar
                  name={winnerPlayer.username}
                  src={winnerPlayer.avatarUrl}
                  frameId={winnerPlayer.frameId}
                  size="sm"
                />
              )}
            </div>

            {/* Paid Position Split Breakdown */}
            {mode === 'PAID' && payouts && payouts.length > 0 && (
              <div className="rounded-xl bg-[#080E1A] border border-[#24364A] p-2 space-y-1">
                {payouts.map((entry) => (
                  <div
                    key={`${entry.uid}-${entry.position}`}
                    className="flex items-center justify-between text-xs px-1"
                  >
                    <span className="font-bold text-[#E2E8F0]">
                      #{entry.position} {entry.username} ({entry.sharePct}%)
                    </span>
                    <span className="inline-flex items-center gap-1 font-mono-num font-black text-[#F5C542]">
                      <CoinIcon size="xs" />
                      <span>+{entry.coins.toLocaleString()}</span>
                    </span>
                  </div>
                ))}
              </div>
            )}

            {mode === 'FREE' && (
              <div className="rounded-xl bg-[#080E1A] border border-[#24364A] px-3 py-2 flex items-center gap-2 text-xs text-sky-200">
                <Sparkles className="w-4 h-4 text-[#38B6FF] shrink-0" />
                <span>Practice match complete — no coins taken or awarded. XP and daily tasks updated.</span>
              </div>
            )}

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onPlayAgain}
                className="flex-1 h-10 rounded-xl bg-gradient-to-r from-[#F5C542] to-[#F59E0B] text-[#0B1018] text-xs font-extrabold cursor-pointer active:scale-[0.98]"
              >
                Play Again
              </button>
              <button
                type="button"
                onClick={onExit}
                className="flex-1 h-10 rounded-xl bg-[#162336] hover:bg-[#1F314A] border border-[#2C425E] text-xs font-bold text-white cursor-pointer"
              >
                Back to Hub
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
