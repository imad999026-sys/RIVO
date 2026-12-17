import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Calendar,
  Clock,
  Crown,
  Gift,
  Heart,
  Lock,
  Mic,
  MicOff,
  Music,
  Send,
  Settings,
  Sparkles,
  Users,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { apiRequest, createIdempotencyKey, rivoSocket } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import {
  RivoAvatar,
  RivoImage,
  getGiftArtwork,
} from './RivoBrand';
import { CoinIcon } from './CoinIcon';
import { VipBadge } from './VipBadge';
import { RingCollectionArtwork } from './RingCollectionArtwork';
import type { ActiveGiftVisual } from './GiftAnimationOverlay';
import type {
  CoupleProfilePayload,
  GiftItem,
  ServerCoupleBannerPayload,
  VoiceRoom,
  WeddingGuestAccessMode,
  WeddingRecord,
} from '../types/rivo';

export function WeddingRoomScreen({
  weddingId,
  onClose,
  onOpenUserProfile,
  onOpenCoupleProfile,
  onOpenWallet,
  onTriggerGiftVisual,
  onCeremonyStarted,
}: {
  weddingId: string;
  onClose: () => void;
  onOpenUserProfile: (uid: string) => void;
  onOpenCoupleProfile: (marriageId: string) => void;
  onOpenWallet: () => void;
  onTriggerGiftVisual: (visual: ActiveGiftVisual) => void;
  onCeremonyStarted?: (banner: ServerCoupleBannerPayload) => void;
}) {
  const { rivoUser, wallet, refreshAccount } = useAuth();
  const [blessingBusy, setBlessingBusy] = useState(false);
  const [ceremonyBusy, setCeremonyBusy] = useState(false);

  const [wedding, setWedding] = useState<WeddingRecord | null>(null);
  const [couple, setCouple] = useState<CoupleProfilePayload | null>(null);
  const [room, setRoom] = useState<VoiceRoom | null>(null);
  const [loading, setLoading] = useState(true);
  const [accessError, setAccessError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  // Wedding Chat
  const [chatInput, setChatInput] = useState('');
  const [sendingChat, setSendingChat] = useState(false);

  // Wedding Gift Drawer
  const [showGiftDrawer, setShowGiftDrawer] = useState(false);
  const [gifts, setGifts] = useState<GiftItem[]>([]);
  const [giftReceiverUid, setGiftReceiverUid] = useState<string>('');
  const [giftQty, setGiftQty] = useState(1);
  const [sendingGiftId, setSendingGiftId] = useState<string | null>(null);
  const [giftError, setGiftError] = useState<string | null>(null);

  // Guest List & Couple Settings Modal
  const [showGuestsModal, setShowGuestsModal] = useState(false);
  const [showSettingsModal, setShowSettingsModal] = useState(false);
  const [settingsAccessMode, setSettingsAccessMode] = useState<WeddingGuestAccessMode>('PUBLIC');
  const [settingsAllowGifts, setSettingsAllowGifts] = useState(true);
  const [savingSettings, setSavingSettings] = useState(false);

  // Ambient Wedding Music (muted by default; gentle Web Audio harmonic chord progression)
  const [musicPlaying, setMusicPlaying] = useState(false);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const musicTimerRef = useRef<number | null>(null);
  const joinedRoomIdRef = useRef<string | null>(null);

  const showToastMsg = useCallback((msg: string) => {
    setToast(msg);
    window.setTimeout(() => {
      setToast((curr) => (curr === msg ? null : curr));
    }, 3400);
  }, []);

  const stopWeddingMusic = useCallback(() => {
    if (musicTimerRef.current !== null) {
      window.clearInterval(musicTimerRef.current);
      musicTimerRef.current = null;
    }
    if (audioCtxRef.current) {
      void audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    setMusicPlaying(false);
  }, []);

  const toggleWeddingMusic = useCallback(() => {
    if (musicPlaying) {
      stopWeddingMusic();
      return;
    }
    try {
      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
      const ctx: AudioContext = new AudioCtx();
      audioCtxRef.current = ctx;

      // Soft romantic wedding harp arpeggio progression (C major -> Am -> F -> G)
      const chords = [
        [261.63, 329.63, 392.0, 523.25],
        [220.0, 261.63, 329.63, 440.0],
        [174.61, 220.0, 261.63, 349.23],
        [196.0, 246.94, 293.66, 392.0],
      ];
      let step = 0;

      const playChord = () => {
        if (!audioCtxRef.current) return;
        const notes = chords[step % chords.length];
        step += 1;
        const now = ctx.currentTime;
        notes.forEach((freq, idx) => {
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = 'sine';
          osc.frequency.setValueAtTime(freq, now + idx * 0.16);
          gain.gain.setValueAtTime(0.0001, now + idx * 0.16);
          gain.gain.exponentialRampToValueAtTime(0.032, now + idx * 0.16 + 0.12);
          gain.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.16 + 2.4);
          osc.connect(gain);
          gain.connect(ctx.destination);
          osc.start(now + idx * 0.16);
          osc.stop(now + idx * 0.16 + 2.5);
        });
      };

      playChord();
      musicTimerRef.current = window.setInterval(playChord, 2800);
      setMusicPlaying(true);
    } catch {
      showToastMsg('Audio playback could not start in this browser.');
    }
  }, [musicPlaying, stopWeddingMusic, showToastMsg]);

  // Enter wedding room on mount
  const enterWedding = useCallback(async () => {
    setLoading(true);
    setAccessError(null);
    try {
      const res = await apiRequest<{
        wedding: WeddingRecord;
        couple: CoupleProfilePayload;
        room: VoiceRoom;
      }>(`/api/marriage/weddings/${encodeURIComponent(weddingId)}/enter`, {
        method: 'POST',
      });
      setWedding(res.wedding);
      setCouple(res.couple);
      setRoom(res.room);
      joinedRoomIdRef.current = res.room.id;
      setSettingsAccessMode(res.wedding.guestSettings.accessMode);
      setSettingsAllowGifts(res.wedding.guestSettings.allowGuestGifts);
      setGiftReceiverUid(
        res.wedding.partnerOneId === rivoUser?.uid
          ? res.wedding.partnerTwoId
          : res.wedding.partnerOneId
      );
      rivoSocket.send({ type: 'room:join', roomId: res.room.id });
    } catch (err: any) {
      setAccessError(err.message || 'Unable to enter this wedding ceremony room.');
    } finally {
      setLoading(false);
    }
  }, [weddingId, rivoUser?.uid]);

  useEffect(() => {
    void enterWedding();
    return () => {
      stopWeddingMusic();
      const rid = joinedRoomIdRef.current;
      if (rid) {
        rivoSocket.send({ type: 'room:leave', roomId: rid });
        void apiRequest(`/api/rooms/${encodeURIComponent(rid)}/leave`, { method: 'POST' }).catch(
          () => {}
        );
      }
    };
  }, [enterWedding, stopWeddingMusic]);

  // Subscribe to live room chat, seats, gifts & Love Point boosts
  useEffect(() => {
    const unsub = rivoSocket.subscribe((msg) => {
      if (msg.type === 'room:update' && msg.room && msg.room.id === joinedRoomIdRef.current) {
        setRoom(msg.room as VoiceRoom);
      } else if (
        msg.type === 'gift:received' &&
        msg.roomId === joinedRoomIdRef.current &&
        msg.gift
      ) {
        onTriggerGiftVisual({
          id: `wed_gift_${Date.now()}`,
          gift: msg.gift,
          isCinematic: Boolean(msg.isCinematic),
          animationTier: msg.animationTier || 'NORMAL',
        });
      } else if (
        (msg.type === 'marriage:updated' &&
          couple &&
          msg.marriageId === couple.marriage.marriageId) ||
        (msg.type === 'wedding:updated' && msg.weddingId === weddingId && couple)
      ) {
        void apiRequest<{ couple: CoupleProfilePayload }>(
          `/api/marriage/couples/${encodeURIComponent(couple.marriage.marriageId)}`
        )
          .then((res) => setCouple(res.couple))
          .catch(() => {});
      } else if (msg.type === 'wedding:ceremony' && msg.banner) {
        onCeremonyStarted?.(msg.banner as ServerCoupleBannerPayload);
      }
    });
    return unsub;
  }, [couple?.marriage.marriageId, onTriggerGiftVisual, weddingId, onCeremonyStarted]);

  const handleSendBlessing = async () => {
    if (blessingBusy || !wedding) return;
    setBlessingBusy(true);
    try {
      const res = await apiRequest<{
        ok: boolean;
        blessingPoints: number;
        blessingText: string;
      }>(`/api/marriage/weddings/${encodeURIComponent(wedding.weddingId)}/bless`, {
        method: 'POST',
        body: {},
      });
      setCouple((prev) =>
        prev
          ? {
              ...prev,
              marriage: { ...prev.marriage, blessingPoints: res.blessingPoints },
            }
          : prev
      );
      showToastMsg(`💐 Blessing sent! Total Blessings: ${res.blessingPoints.toLocaleString()}`);
    } catch (err: any) {
      showToastMsg(err?.message || 'Could not send blessing right now.');
    } finally {
      setBlessingBusy(false);
    }
  };

  const handleStartCeremony = async () => {
    if (ceremonyBusy || !wedding) return;
    setCeremonyBusy(true);
    try {
      const res = await apiRequest<{ ok: boolean; banner: ServerCoupleBannerPayload }>(
        '/api/marriage/ceremony/start',
        {
          method: 'POST',
          body: { weddingId: wedding.weddingId },
        }
      );
      if (res.banner) {
        onCeremonyStarted?.(res.banner);
      }
      showToastMsg('Royal Wedding Ceremony started & announced across RIVO!');
    } catch (err: any) {
      showToastMsg(err?.message || 'Could not start ceremony.');
    } finally {
      setCeremonyBusy(false);
    }
  };

  useEffect(() => {
    if (!showGiftDrawer) return;
    apiRequest<{ gifts: GiftItem[] }>('/api/gifts')
      .then((res) => setGifts(res.gifts || []))
      .catch(() => {});
  }, [showGiftDrawer]);

  const handleSendChat = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!room || !chatInput.trim() || sendingChat) return;
    setSendingChat(true);
    const content = chatInput.trim();
    setChatInput('');
    try {
      const res = await apiRequest<{ room: VoiceRoom }>(
        `/api/rooms/${encodeURIComponent(room.id)}/message`,
        {
          method: 'POST',
          body: { content },
        }
      );
      if (res.room) setRoom(res.room);
    } catch (err: any) {
      showToastMsg(err.message || 'Could not send message.');
    } finally {
      setSendingChat(false);
    }
  };

  const handleSeatAction = async (
    action: 'TAKE' | 'LEAVE' | 'TOGGLE_MIC',
    seatIndex?: number
  ) => {
    if (!room) return;
    try {
      const res = await apiRequest<{ room: VoiceRoom }>(
        `/api/rooms/${encodeURIComponent(room.id)}/seat`,
        {
          method: 'POST',
          body: { action, seatIndex },
        }
      );
      if (res.room) setRoom(res.room);
    } catch (err: any) {
      showToastMsg(err.message || 'Seat action failed.');
    }
  };

  const handleSendWeddingGift = async (gift: GiftItem) => {
    if (!room || !couple || !giftReceiverUid || sendingGiftId) return;
    const totalCost = gift.price * giftQty;
    if ((wallet?.balance ?? 0) < totalCost) {
      setGiftError(`Need ${totalCost.toLocaleString()} coins (available ${(wallet?.balance ?? 0).toLocaleString()}).`);
      return;
    }
    setSendingGiftId(gift.id);
    setGiftError(null);
    try {
      const idempotencyKey = createIdempotencyKey('wed_gift');
      const res = await apiRequest<{
        gift: GiftItem;
        animationTier?: 'NORMAL' | 'PREMIUM' | 'CINEMATIC';
        coupleGift?: { lovePointsEarned: number; blessingPointsEarned: number } | null;
      }>('/api/gifts/send', {
        method: 'POST',
        idempotencyKey,
        body: {
          giftId: gift.id,
          receiverUid: giftReceiverUid,
          roomId: room.id,
          quantity: giftQty,
          idempotencyKey,
        },
      });
      setShowGiftDrawer(false);
      onTriggerGiftVisual({
        id: `wg_${Date.now()}`,
        gift: res.gift || gift,
        isCinematic: res.animationTier === 'CINEMATIC',
        animationTier: res.animationTier || 'NORMAL',
      });
      await refreshAccount();
      const lp = res.coupleGift?.lovePointsEarned || 0;
      const bp = res.coupleGift?.blessingPointsEarned || 0;
      showToastMsg(
        `Sent ${giftQty}x ${gift.name}!${lp > 0 ? ` +${lp} Love` : ''}${bp > 0 ? ` · +${bp} Blessing` : ''}`
      );
    } catch (err: any) {
      setGiftError(err.message || 'Gift failed.');
    } finally {
      setSendingGiftId(null);
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!wedding || savingSettings) return;
    setSavingSettings(true);
    try {
      const res = await apiRequest<{ wedding: WeddingRecord }>(
        `/api/marriage/weddings/${encodeURIComponent(wedding.weddingId)}/settings`,
        {
          method: 'PATCH',
          body: {
            accessMode: settingsAccessMode,
            allowGuestGifts: settingsAllowGifts,
          },
        }
      );
      if (res.wedding) setWedding(res.wedding);
      setShowSettingsModal(false);
      showToastMsg('Wedding room guest settings saved.');
    } catch (err: any) {
      showToastMsg(err.message || 'Could not update wedding settings.');
    } finally {
      setSavingSettings(false);
    }
  };

  if (loading) {
    return (
      <div className="fixed inset-0 z-50 bg-[#12071E] flex flex-col items-center justify-center p-6 text-white">
        <RingCollectionArtwork ring={null} size="lg" animate />
        <p className="text-xs text-[#FCE3A1] mt-4">Entering Royal Wedding Hall...</p>
      </div>
    );
  }

  if (accessError || !wedding || !couple || !room) {
    return (
      <div className="fixed inset-0 z-50 bg-[#0D0614] flex flex-col items-center justify-center p-6 text-white">
        <div className="max-w-md w-full rounded-[28px] bg-[#190C28] border border-[#F472B6]/40 p-7 text-center space-y-4">
          <Lock className="w-10 h-10 text-[#F472B6] mx-auto" />
          <h2 className="font-display text-xl font-bold text-white">Wedding Room Access</h2>
          <p className="text-xs sm:text-sm text-[#E9D5FF]">
            {accessError || 'This wedding room could not be opened.'}
          </p>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[42px] px-5 rounded-xl bg-gradient-to-r from-[#EC4899] to-[#F59E0B] text-white text-xs font-bold cursor-pointer"
          >
            Back to Marriage Hall
          </button>
        </div>
      </div>
    );
  }

  const mySeat = room.seats.find((s) => s.occupantUid === rivoUser?.uid) || null;
  const guestSeats = room.seats.slice(2, 10);
  const isCoupleMember = couple.isViewerPartner;

  return (
    <div className="fixed inset-0 z-50 bg-[#12061D] text-white flex flex-col overflow-hidden">
      {/* Romantic Background Layer */}
      <div className="absolute inset-0 pointer-events-none">
        <RivoImage
          src={couple.backgroundUrl}
          alt="Wedding Stage"
          className="w-full h-full object-cover opacity-55"
        />
        <div className="absolute inset-0 bg-gradient-to-b from-[#1A082A]/85 via-[#240B36]/65 to-[#0D0516]/95" />
        {/* Subtle Gold & Pink Sparkle Orbs */}
        <div className="absolute top-14 left-10 w-2 h-2 rounded-full bg-[#F5C451] animate-pulse opacity-80" />
        <div className="absolute top-28 right-14 w-2.5 h-2.5 rounded-full bg-[#F472B6] animate-bounce opacity-75" />
        <div className="absolute top-44 left-1/4 w-1.5 h-1.5 rounded-full bg-[#FCE3A1] animate-ping opacity-60" />
        <div className="absolute top-36 right-1/3 w-2 h-2 rounded-full bg-[#FBCFE8] animate-pulse opacity-70" />
      </div>

      {toast && (
        <div className="fixed top-16 left-1/2 -translate-x-1/2 z-[80] px-4 py-2 rounded-xl bg-[#1E0C32]/95 border border-[#F5C451]/60 text-xs font-semibold text-[#FCE3A1] shadow-2xl">
          {toast}
        </div>
      )}

      {/* Top Wedding Header Bar */}
      <header className="relative z-20 px-4 py-3 border-b border-white/15 bg-black/35 backdrop-blur-md flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            onClick={onClose}
            aria-label="Leave Wedding Room"
            className="min-h-[40px] min-w-[40px] rounded-full bg-white/10 hover:bg-white/20 border border-white/15 flex items-center justify-center text-white cursor-pointer shrink-0"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <div className="min-w-0">
            <p className="font-display text-sm sm:text-base font-bold text-[#FCE3A1] truncate">
              {wedding.roomTitle}
            </p>
            <p className="text-[11px] text-[#FBCFE8] font-mono-num truncate">
              <Calendar className="w-3 h-3 inline mr-1" />
              {wedding.weddingDate} · <Clock className="w-3 h-3 inline mr-1" />
              {wedding.weddingTime}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={toggleWeddingMusic}
            title={musicPlaying ? 'Mute Wedding Music' : 'Play Romantic Wedding Music'}
            className={`min-h-[38px] px-2.5 rounded-full border text-xs font-semibold inline-flex items-center gap-1 cursor-pointer ${
              musicPlaying
                ? 'bg-[#F5C451]/20 border-[#F5C451] text-[#FCE3A1]'
                : 'bg-white/10 border-white/15 text-white/80'
            }`}
          >
            {musicPlaying ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
            <Music className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={() => setShowGuestsModal(true)}
            className="min-h-[38px] px-2.5 rounded-full bg-white/10 hover:bg-white/20 border border-white/15 text-xs font-mono-num text-white inline-flex items-center gap-1 cursor-pointer"
          >
            <Users className="w-3.5 h-3.5 text-[#F472B6]" />
            <span>{room.participants.length}</span>
          </button>

          {isCoupleMember && (
            <button
              type="button"
              onClick={() => setShowSettingsModal(true)}
              aria-label="Wedding Room Settings"
              className="min-h-[38px] min-w-[38px] rounded-full bg-white/10 hover:bg-white/20 border border-white/15 flex items-center justify-center text-[#FCE3A1] cursor-pointer"
            >
              <Settings className="w-4 h-4" />
            </button>
          )}
        </div>
      </header>

      {/* Main Scrollable Stage + Chat */}
      <div className="relative z-10 flex-1 overflow-y-auto px-4 py-4 max-w-4xl w-full mx-auto space-y-4">
        {/* Royal Couple Stage Archway */}
        <section className="rounded-[26px] bg-gradient-to-b from-[#3B125E]/70 via-[#220B38]/75 to-[#140722]/85 border border-[#F5C451]/45 p-4 sm:p-5 space-y-4 shadow-[0_0_50px_rgba(236,72,153,0.2)]">
          <div className="flex items-center justify-center gap-4 sm:gap-8">
            {/* Partner 1 */}
            <button
              type="button"
              onClick={() => onOpenUserProfile(couple.partnerOne.uid)}
              className="flex flex-col items-center gap-1.5 w-24 sm:w-28 cursor-pointer"
            >
              <div className="p-1 rounded-full bg-gradient-to-tr from-[#F5C451] via-[#F472B6] to-[#FFFFFF] shadow-[0_0_24px_rgba(245,196,81,0.5)]">
                <RivoAvatar
                  src={couple.partnerOne.avatarUrl}
                  name={couple.partnerOne.username}
                  size="lg"
                  noRing
                />
              </div>
              <p className="text-xs font-bold text-white truncate max-w-full">
                {couple.partnerOne.username}
              </p>
              <span className="text-[10px] text-[#FCE3A1]">Partner 1</span>
            </button>

            {/* Animated Center Ring */}
            <button
              type="button"
              onClick={() => onOpenCoupleProfile(couple.marriage.marriageId)}
              className="flex flex-col items-center gap-1.5 cursor-pointer group"
            >
              <RingCollectionArtwork ring={couple.ring} size="lg" animate />
              <span className="text-[10px] font-bold text-[#FCE3A1] group-hover:underline">
                {couple.ring.name}
              </span>
            </button>

            {/* Partner 2 */}
            <button
              type="button"
              onClick={() => onOpenUserProfile(couple.partnerTwo.uid)}
              className="flex flex-col items-center gap-1.5 w-24 sm:w-28 cursor-pointer"
            >
              <div className="p-1 rounded-full bg-gradient-to-tr from-[#F472B6] via-[#F5C451] to-[#FFFFFF] shadow-[0_0_24px_rgba(244,114,182,0.5)]">
                <RivoAvatar
                  src={couple.partnerTwo.avatarUrl}
                  name={couple.partnerTwo.username}
                  size="lg"
                  noRing
                />
              </div>
              <p className="text-xs font-bold text-white truncate max-w-full">
                {couple.partnerTwo.username}
              </p>
              <span className="text-[10px] text-[#FBCFE8]">Partner 2</span>
            </button>
          </div>

          {/* Live Love Level, Blessing Count & Ceremony Trigger */}
          <div className="flex flex-wrap items-center justify-center gap-3 text-xs font-mono-num pt-2 border-t border-white/15">
            <span className="inline-flex items-center gap-1.5 text-[#FBCFE8]">
              <Heart className="w-3.5 h-3.5 text-[#F472B6] fill-[#F472B6]" />
              Love Lv.{couple.loveProgress.level} · {couple.marriage.lovePoints.toLocaleString()} pts
            </span>
            <span className="inline-flex items-center gap-1.5 text-[#FCE3A1]">
              <Sparkles className="w-3.5 h-3.5 text-[#F5C451]" />
              Blessings: {couple.marriage.blessingPoints.toLocaleString()}
            </span>
            {isCoupleMember && (
              <button
                type="button"
                disabled={ceremonyBusy}
                onClick={() => void handleStartCeremony()}
                className="min-h-[32px] px-3 rounded-full bg-gradient-to-r from-[#F5C451] to-[#EC4899] text-[#140722] text-[11px] font-extrabold inline-flex items-center gap-1 shadow cursor-pointer disabled:opacity-50 whitespace-nowrap"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>{ceremonyBusy ? 'Starting...' : 'Ceremony'}</span>
              </button>
            )}
          </div>

          {/* 8 Guest Speaker Seats */}
          <div className="grid grid-cols-4 gap-2.5 pt-2">
            {guestSeats.map((seat) => {
              const occupied = Boolean(seat.occupantUid);
              return (
                <button
                  key={seat.seatIndex}
                  type="button"
                  onClick={() =>
                    occupied && seat.occupantUid
                      ? onOpenUserProfile(seat.occupantUid)
                      : void handleSeatAction('TAKE', seat.seatIndex)
                  }
                  className="flex flex-col items-center gap-1 cursor-pointer group"
                >
                  <div
                    className={`w-12 h-12 rounded-full flex items-center justify-center border-2 transition-all ${
                      occupied
                        ? 'border-[#F5C451] bg-[#2D1047] shadow-[0_0_14px_rgba(245,196,81,0.4)]'
                        : 'border-[#F5C451]/40 bg-black/45 hover:border-[#F472B6]'
                    }`}
                  >
                    {occupied && seat.occupantName ? (
                      <RivoAvatar
                        src={seat.occupantAvatar}
                        name={seat.occupantName}
                        size="full"
                        noRing
                      />
                    ) : (
                      <Crown className="w-4 h-4 text-[#F5C451]/70 group-hover:text-[#F472B6]" />
                    )}
                  </div>
                  <span className="text-[10px] text-[#E9D5FF] truncate max-w-[72px]">
                    {occupied ? seat.occupantName : `Guest ${seat.seatIndex - 1}`}
                  </span>
                </button>
              );
            })}
          </div>
        </section>

        {/* Live Wedding Chat Feed */}
        <section className="rounded-2xl bg-black/45 backdrop-blur-md border border-white/15 p-3.5 space-y-2 max-h-60 overflow-y-auto">
          {room.messages.slice(-30).map((m) => (
            <div key={m.id} className="text-xs leading-relaxed">
              {m.type === 'GIFT' || m.type === 'ANNOUNCEMENT' ? (
                <span className="text-[#FCE3A1] font-semibold">✨ {m.content}</span>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => m.senderUid && onOpenUserProfile(m.senderUid)}
                    className="font-bold text-[#FBCFE8] hover:underline cursor-pointer"
                  >
                    {m.senderName}:
                  </button>{' '}
                  <span className="text-white/90">{m.content}</span>
                </>
              )}
            </div>
          ))}
        </section>
      </div>

      {/* Bottom Controls Bar: Chat + Voice Mic + Send Wedding Gift */}
      <footer className="relative z-20 px-4 py-3 border-t border-white/15 bg-[#0E0518]/90 backdrop-blur-xl">
        <div className="max-w-4xl mx-auto flex items-center gap-2">
          <form onSubmit={handleSendChat} className="flex-1 flex items-center gap-2">
            <input
              type="text"
              maxLength={320}
              value={chatInput}
              onChange={(e) => setChatInput(e.target.value)}
              placeholder="Send your wedding blessings in chat..."
              className="flex-1 h-11 px-3.5 rounded-xl bg-white/10 border border-white/15 text-xs sm:text-sm text-white placeholder:text-white/50 focus:outline-none focus:border-[#F472B6]"
            />
            <button
              type="submit"
              disabled={sendingChat || !chatInput.trim()}
              className="min-h-[44px] min-w-[44px] rounded-xl bg-white/15 hover:bg-white/25 text-white flex items-center justify-center disabled:opacity-40 cursor-pointer"
            >
              <Send className="w-4 h-4" />
            </button>
          </form>

          {/* Voice Mic Toggle */}
          <button
            type="button"
            onClick={() =>
              mySeat
                ? void handleSeatAction('TOGGLE_MIC', mySeat.seatIndex)
                : void handleSeatAction('TAKE')
            }
            title={mySeat ? (mySeat.isMicMuted ? 'Unmute Mic' : 'Mute Mic') : 'Join Guest Mic'}
            className={`min-h-[44px] min-w-[44px] rounded-xl border flex items-center justify-center cursor-pointer ${
              mySeat && !mySeat.isMicMuted
                ? 'bg-emerald-500/25 border-emerald-400 text-emerald-200'
                : 'bg-white/10 border-white/15 text-white'
            }`}
          >
            {mySeat && !mySeat.isMicMuted ? (
              <Mic className="w-4 h-4" />
            ) : (
              <MicOff className="w-4 h-4" />
            )}
          </button>

          {/* Send Blessing (raises canonical Blessing count live) */}
          <button
            type="button"
            disabled={blessingBusy}
            onClick={() => void handleSendBlessing()}
            title="Send Blessing to the couple"
            className="min-h-[44px] px-3 rounded-xl bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/50 text-[#FCE3A1] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer shrink-0 disabled:opacity-50 whitespace-nowrap"
          >
            <Sparkles className="w-4 h-4 text-[#F5C451]" />
            <span>{blessingBusy ? '...' : 'Bless'}</span>
          </button>

          {/* Send Wedding Gift */}
          <button
            type="button"
            onClick={() => {
              setGiftError(null);
              setShowGiftDrawer(true);
            }}
            className="min-h-[44px] px-3.5 rounded-xl bg-gradient-to-r from-[#D946EF] via-[#EC4899] to-[#F59E0B] text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-lg cursor-pointer shrink-0 whitespace-nowrap"
          >
            <Gift className="w-4 h-4" />
            <span className="hidden sm:inline">Wedding Gift</span>
          </button>
        </div>
      </footer>

      {/* WEDDING GIFT DRAWER */}
      {showGiftDrawer && (
        <div
          className="fixed inset-0 z-[70] bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setShowGiftDrawer(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-lg rounded-t-[26px] sm:rounded-[26px] bg-[#160A24] border border-[#F5C451]/45 p-5 space-y-4 max-h-[82vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between">
              <div>
                <h3 className="font-display text-base font-bold text-[#FCE3A1]">
                  Send Wedding Blessing Gift
                </h3>
                <p className="text-[11px] text-[#E9D5FF]">
                  Increases the couple&apos;s Love Points &amp; Wedding Blessings live
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowGiftDrawer(false)}
                className="min-h-[36px] min-w-[36px] rounded-xl bg-white/10 text-white flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Recipient Toggle: Partner 1 or Partner 2 */}
            <div className="grid grid-cols-2 gap-2">
              {[couple.partnerOne, couple.partnerTwo]
                .filter((p) => p.uid !== rivoUser?.uid)
                .map((partner) => (
                  <button
                    key={partner.uid}
                    type="button"
                    onClick={() => setGiftReceiverUid(partner.uid)}
                    className={`p-2.5 rounded-xl border flex items-center gap-2.5 text-left cursor-pointer ${
                      giftReceiverUid === partner.uid
                        ? 'bg-[#F472B6]/20 border-[#F472B6]'
                        : 'bg-black/35 border-white/15'
                    }`}
                  >
                    <RivoAvatar src={partner.avatarUrl} name={partner.username} size="sm" />
                    <span className="text-xs font-bold text-white truncate">
                      {partner.username}
                    </span>
                  </button>
                ))}
            </div>

            <div className="flex items-center justify-between text-xs">
              <span className="inline-flex items-center gap-1.5 text-[#F5C542] font-mono-num tabular-nums font-bold">
                <CoinIcon size="xs" />
                <span>Balance: {(wallet?.balance ?? 0).toLocaleString()}</span>
              </span>
              <div className="flex items-center gap-1.5">
                {[1, 5, 10].map((q) => (
                  <button
                    key={q}
                    type="button"
                    onClick={() => setGiftQty(q)}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer ${
                      giftQty === q
                        ? 'bg-[#F5C451] text-[#1A0A28]'
                        : 'bg-white/10 text-white'
                    }`}
                  >
                    x{q}
                  </button>
                ))}
              </div>
            </div>

            {giftError && (
              <div className="p-3 rounded-xl bg-red-500/15 border border-red-500/40 text-xs text-red-200 flex items-center justify-between gap-2">
                <span>{giftError}</span>
                <button
                  type="button"
                  onClick={() => {
                    setShowGiftDrawer(false);
                    onOpenWallet();
                  }}
                  className="px-2.5 py-1 rounded-lg bg-[#087FFF] text-white font-bold cursor-pointer shrink-0"
                >
                  Recharge
                </button>
              </div>
            )}

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
              {gifts.map((g) => (
                <button
                  key={g.id}
                  type="button"
                  disabled={sendingGiftId === g.id}
                  onClick={() => void handleSendWeddingGift(g)}
                  className="p-3 rounded-2xl bg-black/40 hover:bg-[#2B1045] border border-white/15 hover:border-[#F5C451]/60 flex flex-col items-center text-center gap-1.5 cursor-pointer"
                >
                  <img
                    src={getGiftArtwork(g.iconKey, g.category)}
                    alt={g.name}
                    className="w-12 h-12 rounded-xl object-cover"
                  />
                  <p className="text-xs font-semibold text-white truncate w-full">{g.name}</p>
                  <span className="text-[11px] font-mono-num tabular-nums font-bold text-[#F5C542] inline-flex items-center gap-1">
                    <CoinIcon size="xs" />
                    <span>{(g.price * giftQty).toLocaleString()}</span>
                  </span>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* GUEST LIST MODAL */}
      {showGuestsModal && (
        <div
          className="fixed inset-0 z-[70] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setShowGuestsModal(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-2xl bg-[#160A24] border border-[#F5C451]/40 p-5 space-y-3 max-h-[75vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display text-base font-bold text-[#FCE3A1]">
                Wedding Guests ({room.participants.length})
              </h3>
              <button
                type="button"
                onClick={() => setShowGuestsModal(false)}
                className="min-h-[34px] min-w-[34px] rounded-xl bg-white/10 text-white flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-2">
              {room.participants.map((p) => (
                <button
                  key={p.uid}
                  type="button"
                  onClick={() => {
                    setShowGuestsModal(false);
                    onOpenUserProfile(p.uid);
                  }}
                  className="w-full p-2.5 rounded-xl bg-black/35 border border-white/10 flex items-center justify-between text-left cursor-pointer"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <RivoAvatar src={p.avatarUrl} name={p.username} size="sm" />
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <p className="text-xs font-bold text-white truncate">{p.username}</p>
                        {p.vipLevel > 0 && <VipBadge level={p.vipLevel} size={20} />}
                      </div>
                      <p className="text-[10px] font-mono-num text-[#C4B5D6]">
                        {p.rivoId}
                      </p>
                    </div>
                  </div>
                  <span className="text-[10px] font-semibold text-[#FCE3A1]">{p.role}</span>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* COUPLE ROOM SETTINGS MODAL */}
      {showSettingsModal && isCoupleMember && (
        <div
          className="fixed inset-0 z-[70] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setShowSettingsModal(false)}
        >
          <form
            onSubmit={handleSaveSettings}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-2xl bg-[#160A24] border border-[#F5C451]/45 p-5 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display text-base font-bold text-[#FCE3A1]">
                Wedding Room Settings
              </h3>
              <button
                type="button"
                onClick={() => setShowSettingsModal(false)}
                className="min-h-[34px] min-w-[34px] rounded-xl bg-white/10 text-white flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-2">
              <p className="text-xs font-semibold text-[#E9D5FF]">Guest Access Mode</p>
              <div className="grid grid-cols-2 gap-2">
                {(['PUBLIC', 'INVITE_ONLY'] as WeddingGuestAccessMode[]).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setSettingsAccessMode(m)}
                    className={`min-h-[40px] rounded-xl border text-xs font-bold cursor-pointer ${
                      settingsAccessMode === m
                        ? 'bg-[#EC4899]/25 border-[#F472B6] text-white'
                        : 'bg-black/40 border-white/15 text-[#C4B5D6]'
                    }`}
                  >
                    {m === 'PUBLIC' ? 'Public Guests' : 'Invite Only'}
                  </button>
                ))}
              </div>
            </div>
            <label className="flex items-center gap-2 text-xs text-[#E9D5FF] cursor-pointer">
              <input
                type="checkbox"
                checked={settingsAllowGifts}
                onChange={(e) => setSettingsAllowGifts(e.target.checked)}
              />
              <span>Allow Wedding Blessing Gifts from guests</span>
            </label>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowSettingsModal(false)}
                className="min-h-[40px] px-4 rounded-xl bg-black/40 border border-white/15 text-xs text-[#C4B5D6] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingSettings}
                className="min-h-[40px] px-4 rounded-xl bg-gradient-to-r from-[#EC4899] to-[#F59E0B] text-white text-xs font-bold cursor-pointer"
              >
                {savingSettings ? 'Saving...' : 'Save Settings'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
