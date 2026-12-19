import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Copy,
  Hand,
  Lock,
  Mic,
  MicOff,
  Play,
  RefreshCw,
  Smile,
  Sparkles,
  Unlock,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import type { PlayTogetherGameId, VoxelCharacterConfig } from '../../config/gamesConfig';
import { EMOTES_CATALOG, getEmoteById } from '../../config/emotesConfig';
import { EmoteImage } from '../EmoteSystem';
import {
  runGpuFrameTimeProbe,
  setGraphicsPreference,
  useGraphicsQuality,
} from '../../lib/graphicsSettings';
import type { GameMatchVoiceController, GameVoicePlayerRef } from '../../lib/useGameMatchVoice';
import {
  createLobbyEngine,
  type LobbyAvatarDescriptor,
  type LobbyEngineController,
} from '../../game3d/lobby/lobbyEngine';
import { GameVoiceControls } from './GameVoiceControls';
import { LobbyTouchControls } from './LobbyTouchControls';
import { LobbyAvatarQuickEditor } from './LobbyAvatarQuickEditor';

export interface GameLobby3DPlayer {
  uid: string;
  username: string;
  avatarUrl?: string;
  frameId?: string;
  level?: number;
  isReady: boolean;
  isHost: boolean;
  isBot?: boolean;
  botLabel?: string;
  config: VoxelCharacterConfig;
}

export interface GameLobby3DEmote {
  id: string;
  uid: string;
  username: string;
  emoteId: string;
}

export interface GameLobby3DProps {
  gameId: PlayTogetherGameId;
  roomCode: string;
  gameName: string;
  players: GameLobby3DPlayer[];
  localUid: string;
  minPlayers: number;
  maxPlayers: number;
  isHost: boolean;
  myReady: boolean;
  busy: boolean;
  copiedCode: boolean;
  latestEmote: GameLobby3DEmote | null;
  myCharacter: VoxelCharacterConfig;
  savingCharacter?: boolean;
  mode?: 'FREE' | 'PAID';
  isLocked?: boolean;
  voiceEnabled?: boolean;
  voice?: GameMatchVoiceController;
  onCopyCode: () => void;
  onStartMatch: () => void;
  onToggleReady: () => void;
  onInvite: () => void;
  onToggleLock?: () => void;
  onToggleVoice?: () => void;
  onSendEmote: (emoteId: string) => void;
  onSaveCharacter: (cfg: VoxelCharacterConfig) => Promise<void> | void;
}

/**
 * Lazy-loaded interactive 3D Game Lobby:
 * - Plain neutral floor & sky Three.js stage with stylized-realistic humanoid avatars
 * - Bottom-left virtual touch joystick + right-side camera drag
 * - HUD: Room code chip + Copy, Player count (1/N), big gold START button ("Need N more players to start"),
 *   INVITE button, Emote button (+ live avatar customizer & wave gesture)
 * - Respects Low/Medium/High presets, full exit disposal, crash loop guard, and WebGL context-loss recovery
 */
export default function GameLobby3D({
  gameId,
  roomCode,
  gameName,
  players,
  localUid,
  minPlayers,
  maxPlayers,
  isHost,
  myReady,
  busy,
  copiedCode,
  latestEmote,
  myCharacter,
  savingCharacter = false,
  mode = 'FREE',
  isLocked = false,
  voiceEnabled = true,
  voice,
  onCopyCode,
  onStartMatch,
  onToggleReady,
  onInvite,
  onToggleLock,
  onToggleVoice,
  onSendEmote,
  onSaveCharacter,
}: GameLobby3DProps) {
  const canvasHostRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<LobbyEngineController | null>(null);
  const lastHandledEmoteIdRef = useRef<string | null>(null);

  const { preference, effectiveQuality } = useGraphicsQuality();
  const [contextLost, setContextLost] = useState(false);
  const [retrySeed, setRetrySeed] = useState(0);
  const [emotePanelOpen, setEmotePanelOpen] = useState(false);
  const [customizerOpen, setCustomizerOpen] = useState(false);
  const [draftCharacter, setDraftCharacter] = useState<VoxelCharacterConfig>(myCharacter);

  // Sync draft when saved character changes externally
  useEffect(() => {
    setDraftCharacter(myCharacter);
  }, [myCharacter]);

  // Lazy 1-second GPU frame-time test in Auto mode (runs only when a 3D lobby opens)
  useEffect(() => {
    if (preference === 'auto') {
      void runGpuFrameTimeProbe(1000);
    }
  }, [preference]);

  // Live avatar list (uses live draft config for the local player while customizing)
  const descriptors: LobbyAvatarDescriptor[] = useMemo(
    () =>
      players.map((p) => ({
        uid: p.uid,
        username: p.username,
        isReady: p.isReady,
        isHost: p.isHost,
        isBot: p.isBot,
        botLabel: p.botLabel,
        config: p.uid === localUid && customizerOpen ? draftCharacter : p.config,
      })),
    [players, localUid, customizerOpen, draftCharacter]
  );

  const voicePlayers: GameVoicePlayerRef[] = useMemo(
    () =>
      players.map((p) => ({
        uid: p.uid,
        username: p.username,
        avatarUrl: p.avatarUrl || '',
        frameId: p.frameId,
        level: p.level,
        isBot: p.isBot,
        botLabel: p.botLabel,
        isHost: p.isHost,
      })),
    [players]
  );

  const descriptorsRef = useRef<LobbyAvatarDescriptor[]>(descriptors);
  descriptorsRef.current = descriptors;

  // Mount & cleanly dispose Three.js Lobby Engine (never rebuilt on roster/UI state changes)
  useEffect(() => {
    const container = canvasHostRef.current;
    if (!container || contextLost) return;

    let controller: LobbyEngineController | null = null;
    try {
      controller = createLobbyEngine({
        container,
        localUid,
        gameId,
        roomCode,
        maxPlayers,
        initialPlayers: descriptorsRef.current,
        quality: effectiveQuality,
        onContextLost: () => {
          setContextLost(true);
        },
      });
      engineRef.current = controller;
    } catch {
      setContextLost(true);
      return;
    }

    return () => {
      engineRef.current = null;
      controller?.dispose();
    };
  }, [localUid, gameId, roomCode, maxPlayers, effectiveQuality, contextLost, retrySeed]);

  // Sync players, ready badges, and live character edits without restarting WebGL
  useEffect(() => {
    engineRef.current?.syncPlayers(descriptors);
  }, [descriptors]);

  // Sync real speaking rings onto 3D characters
  useEffect(() => {
    engineRef.current?.setSpeakingUids(voice?.speakingUids || []);
  }, [voice?.speakingUids]);

  // Trigger wave gesture + floating emote bubble on avatar whenever a new lobby emote arrives
  useEffect(() => {
    if (!latestEmote || latestEmote.id === lastHandledEmoteIdRef.current) return;
    lastHandledEmoteIdRef.current = latestEmote.id;
    const emoteSpec = getEmoteById(latestEmote.emoteId);
    engineRef.current?.triggerWave(latestEmote.uid, emoteSpec?.name || 'Wave!');
  }, [latestEmote]);

  const handleMove = useCallback((x: number, y: number) => {
    engineRef.current?.setMoveInput(x, y);
  }, []);

  const handleCameraDrag = useCallback((dx: number, dy: number) => {
    engineRef.current?.dragCamera(dx, dy);
  }, []);

  const handleTriggerLocalWave = useCallback(() => {
    engineRef.current?.triggerWave(localUid, 'Wave!');
  }, [localUid]);

  const handleRetryContextLoss = () => {
    setGraphicsPreference('low');
    setContextLost(false);
    setRetrySeed((s) => s + 1);
  };

  const handlePickEmote = (emoteId: string) => {
    const emoteSpec = getEmoteById(emoteId);
    engineRef.current?.triggerWave(localUid, emoteSpec?.name || 'Wave!');
    setEmotePanelOpen(false);
    onSendEmote(emoteId);
  };

  const handleSaveAvatar = async () => {
    await onSaveCharacter(draftCharacter);
    engineRef.current?.triggerWave(localUid, 'Ready!');
    setCustomizerOpen(false);
  };

  const requiredPlayers = Math.max(2, minPlayers || 2);
  const missingPlayers = Math.max(0, requiredPlayers - players.length);
  const canStart = missingPlayers === 0 && !busy;

  return (
    <div className="relative w-full h-[64dvh] min-h-[430px] max-h-[660px] rounded-[22px] overflow-hidden border border-[#24364A] bg-[#CBD5E1] select-none">
      {/* Isolated WebGL Canvas Mount OR Context-Loss Recovery Card */}
      {contextLost ? (
        <div className="w-full h-full flex flex-col items-center justify-center gap-3 text-center p-6 bg-[#0B1220]">
          <div className="w-12 h-12 rounded-2xl bg-amber-500/15 border border-amber-400/35 flex items-center justify-center text-amber-300">
            <AlertTriangle className="w-6 h-6" />
          </div>
          <div className="space-y-1 max-w-xs">
            <h4 className="text-sm font-bold text-white">Graphics reset</h4>
            <p className="text-xs text-[#91A1B5]">
              Your device reset the 3D lobby graphics. Tap Retry to reload safely in Low quality.
            </p>
          </div>
          <button
            type="button"
            onClick={handleRetryContextLoss}
            className="min-h-[44px] px-5 rounded-xl bg-[#087FFF] hover:bg-[#38B6FF] text-white text-xs font-extrabold inline-flex items-center gap-2 cursor-pointer"
          >
            <RefreshCw className="w-4 h-4" />
            <span>Retry</span>
          </button>
        </div>
      ) : (
        <div ref={canvasHostRef} className="w-full h-full" />
      )}

      {/* Touch Joystick (Bottom-Left) + Camera Drag (Right Side) */}
      <LobbyTouchControls
        onMove={handleMove}
        onCameraDrag={handleCameraDrag}
        disabled={contextLost || customizerOpen}
      />

      {/* TOP-LEFT HUD: Room Code Chip with Copy Button + Player Count (1/N) */}
      <div className="absolute top-3 left-3 z-20 flex flex-wrap items-center gap-2 max-w-[68%]">
        <button
          type="button"
          onClick={onCopyCode}
          aria-label={`Copy room code ${roomCode}`}
          className="min-h-[44px] px-3 rounded-xl bg-[#0B1220]/90 hover:bg-[#131F36] border border-white/15 text-white text-xs font-extrabold inline-flex items-center gap-2 shadow-md cursor-pointer"
        >
          <span className="text-[10px] uppercase tracking-wider text-[#94A3B8]">CODE</span>
          <span className="font-mono-num tracking-wider text-[#38B6FF]">{roomCode}</span>
          {copiedCode ? (
            <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
          ) : (
            <Copy className="w-3.5 h-3.5 text-[#CBD5E1] shrink-0" />
          )}
        </button>

        <div
          aria-label={`Players ${players.length} of ${maxPlayers}`}
          className="min-h-[44px] px-3 rounded-xl bg-[#0B1220]/90 border border-white/15 text-white text-xs font-extrabold inline-flex items-center gap-1.5 shadow-md"
        >
          <Users className="w-3.5 h-3.5 text-[#F5C542] shrink-0" />
          <span className="font-mono-num tabular-nums">
            {players.length}/{maxPlayers}
          </span>
        </div>

        {isHost && onToggleLock && (
          <button
            type="button"
            disabled={busy}
            onClick={onToggleLock}
            aria-label={isLocked ? 'Unlock room' : 'Lock room'}
            className={`min-h-[44px] min-w-[44px] px-2.5 rounded-xl border text-xs font-bold inline-flex items-center justify-center gap-1 shadow-md cursor-pointer ${
              isLocked
                ? 'bg-rose-500/25 border-rose-400/60 text-rose-200'
                : 'bg-[#0B1220]/90 border-white/15 text-white'
            }`}
          >
            {isLocked ? <Lock className="w-3.5 h-3.5" /> : <Unlock className="w-3.5 h-3.5" />}
          </button>
        )}

        {isHost && onToggleVoice && (
          <button
            type="button"
            disabled={busy}
            onClick={onToggleVoice}
            aria-label={voiceEnabled ? 'Disable room voice' : 'Enable room voice'}
            className={`min-h-[44px] min-w-[44px] px-2.5 rounded-xl border text-xs font-bold inline-flex items-center justify-center gap-1 shadow-md cursor-pointer ${
              voiceEnabled
                ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-200'
                : 'bg-slate-800/90 border-slate-500 text-slate-300'
            }`}
          >
            {voiceEnabled ? <Mic className="w-3.5 h-3.5" /> : <MicOff className="w-3.5 h-3.5" />}
          </button>
        )}
      </div>

      {/* TOP-RIGHT HUD: Match Voice + Compact Wave & Avatar Customize Triggers */}
      <div className="absolute top-3 right-3 z-20 flex flex-wrap items-center justify-end gap-2 max-w-[60%]">
        {voice && (
          <GameVoiceControls
            voice={voice}
            players={voicePlayers}
            myUid={localUid}
            compact
          />
        )}
        <button
          type="button"
          onClick={handleTriggerLocalWave}
          aria-label="Wave gesture"
          className="h-8 min-w-[32px] px-2 rounded-lg bg-[#0B1220]/90 hover:bg-[#131F36] border border-white/15 text-[#F5C542] text-xs font-bold inline-flex items-center justify-center gap-1 shadow-md cursor-pointer"
        >
          <Hand className="w-4 h-4 shrink-0" />
          <span className="hidden sm:inline">Wave</span>
        </button>
        <button
          type="button"
          onClick={() => {
            setEmotePanelOpen(false);
            setCustomizerOpen((v) => !v);
          }}
          aria-label="Customize 3D avatar"
          className={`h-8 min-w-[32px] px-2 rounded-lg border text-xs font-bold inline-flex items-center justify-center gap-1 shadow-md cursor-pointer ${
            customizerOpen
              ? 'bg-[#087FFF] border-[#38B6FF] text-white'
              : 'bg-[#0B1220]/90 hover:bg-[#131F36] border-white/15 text-white'
          }`}
        >
          <Sparkles className="w-4 h-4 text-[#F5C542] shrink-0" />
          <span className="hidden sm:inline">Avatar</span>
        </button>
      </div>

      {/* Live Floating Emote Badge (when any lobby emote triggers) */}
      {latestEmote && !customizerOpen && (() => {
        const em = getEmoteById(latestEmote.emoteId);
        if (!em) return null;
        return (
          <div
            key={latestEmote.id}
            className="emote-seat-lifecycle absolute top-16 right-3 z-20 flex items-center gap-1.5 px-2.5 py-1 rounded-2xl bg-[#070A10]/90 border border-[#F5C542]/40 pointer-events-none"
          >
            <EmoteImage emote={em} size={34} animated />
            <span className="text-[11px] font-bold text-white pr-1">{latestEmote.username}</span>
          </div>
        );
      })()}

      {/* Compact Emote Picker Panel above bottom dock */}
      {emotePanelOpen && !customizerOpen && (
        <div
          className="absolute inset-x-3 bottom-[84px] z-30 rounded-2xl bg-[#0B1220]/95 border border-[#2C425E] p-2.5 shadow-2xl"
          onPointerDown={(e) => e.stopPropagation()}
        >
          <div className="flex items-center justify-between px-1 pb-2">
            <span className="text-[11px] font-extrabold text-white">Send Emote</span>
            <button
              type="button"
              onClick={() => setEmotePanelOpen(false)}
              aria-label="Close emote panel"
              className="w-8 h-8 rounded-lg bg-[#162336] text-[#CBD5E1] flex items-center justify-center cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="grid grid-cols-4 sm:grid-cols-7 gap-1.5 max-h-40 overflow-y-auto overscroll-contain">
            {EMOTES_CATALOG.map((em) => (
              <button
                key={em.id}
                type="button"
                onClick={() => handlePickEmote(em.id)}
                className="min-h-[44px] flex flex-col items-center justify-center gap-0.5 p-1 rounded-xl bg-[#131F36] hover:bg-[#1D2E4D] border border-white/10 active:scale-95 transition cursor-pointer"
              >
                <EmoteImage emote={em} size={30} />
                <span className="text-[9px] font-bold text-[#CBD5E1] truncate max-w-full">
                  {em.name}
                </span>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Live Inline Avatar Customizer Drawer */}
      {customizerOpen && (
        <LobbyAvatarQuickEditor
          draft={draftCharacter}
          saving={savingCharacter}
          onChange={setDraftCharacter}
          onWavePreview={handleTriggerLocalWave}
          onSave={() => void handleSaveAvatar()}
          onClose={() => {
            setDraftCharacter(myCharacter);
            setCustomizerOpen(false);
          }}
        />
      )}

      {/* BOTTOM HUD DOCK: Big Gold START button + INVITE + Emote Button */}
      {!customizerOpen && (
        <div
          className="absolute inset-x-0 bottom-0 z-20 px-3 pt-2.5 bg-gradient-to-t from-[#070A10]/92 via-[#070A10]/65 to-transparent"
          style={{ paddingBottom: 'calc(env(safe-area-inset-bottom) + 12px)' }}
        >
          <div className="flex items-center gap-2">
            {/* Emote Button */}
            <button
              type="button"
              onClick={() => setEmotePanelOpen((v) => !v)}
              aria-label="Open emotes"
              className={`shrink-0 min-w-[48px] min-h-[48px] px-3 rounded-xl border text-xs font-extrabold inline-flex items-center justify-center gap-1.5 shadow-md cursor-pointer ${
                emotePanelOpen
                  ? 'bg-[#087FFF] border-[#38B6FF] text-white'
                  : 'bg-[#0B1220]/95 hover:bg-[#162336] border-white/15 text-white'
              }`}
            >
              <Smile className="w-5 h-5 text-[#F5C542] shrink-0" />
              <span className="hidden sm:inline">Emote</span>
            </button>

            {/* Center Primary CTA: Big Gold START button for host, Ready button for guest */}
            {isHost ? (
              <button
                type="button"
                disabled={!canStart}
                onClick={onStartMatch}
                className={`flex-1 min-w-0 min-h-[50px] px-4 rounded-xl text-xs sm:text-sm font-extrabold inline-flex items-center justify-center gap-2 shadow-lg transition ${
                  canStart
                    ? 'bg-gradient-to-r from-[#F5C542] via-[#F59E0B] to-[#F5C542] hover:brightness-105 text-[#070A10] cursor-pointer active:scale-[0.98]'
                    : 'bg-[#1A2538]/95 border border-[#F5C542]/35 text-[#E2E8F0] cursor-not-allowed'
                }`}
              >
                <Play className="w-4 h-4 fill-current shrink-0" />
                <span className="break-words text-center leading-tight">
                  {missingPlayers > 0
                    ? `Need ${missingPlayers} more ${missingPlayers === 1 ? 'player' : 'players'} to start`
                    : `START ${gameName}`}
                </span>
              </button>
            ) : (
              <button
                type="button"
                disabled={busy}
                onClick={onToggleReady}
                className={`flex-1 min-w-0 min-h-[50px] px-4 rounded-xl text-xs sm:text-sm font-extrabold inline-flex items-center justify-center gap-2 shadow-lg cursor-pointer transition ${
                  myReady
                    ? 'bg-emerald-600/90 border border-emerald-300/60 text-white'
                    : 'bg-gradient-to-r from-[#F5C542] via-[#F59E0B] to-[#F5C542] text-[#070A10]'
                }`}
              >
                <Check className="w-4 h-4 shrink-0" />
                <span className="break-words text-center leading-tight">
                  {myReady ? 'Ready ✓ (Tap to Unready)' : 'Tap to Ready Up'}
                </span>
              </button>
            )}

            {/* INVITE Button */}
            <button
              type="button"
              onClick={onInvite}
              className="shrink-0 min-h-[48px] px-3.5 rounded-xl bg-[#087FFF] hover:bg-[#38B6FF] border border-[#38B6FF]/60 text-white text-xs font-extrabold inline-flex items-center justify-center gap-1.5 shadow-md cursor-pointer"
            >
              <UserPlus className="w-4 h-4 shrink-0" />
              <span>INVITE</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
