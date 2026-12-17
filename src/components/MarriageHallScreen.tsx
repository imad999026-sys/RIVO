import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Calendar,
  Check,
  Clock,
  Crown,
  Gem,
  Gift,
  Heart,
  HeartHandshake,
  Home,
  Lock,
  Search,
  ShoppingBag,
  Sparkles,
  Users,
  X,
} from 'lucide-react';
import { apiRequest, createIdempotencyKey, rivoSocket } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { getEffectiveVipLevel, hasActiveVip } from '../config/economyConfig';
import {
  RivoAvatar,
  RivoImage,
} from './RivoBrand';
import { CoinIcon } from './CoinIcon';
import { VipBadge } from './VipBadge';
import { ProposalOverlayModal } from './ProposalOverlayModal';
import { RingCollectionArtwork } from './RingCollectionArtwork';
import type {
  MarriageHallOverview,
  MarriageProposalRecord,
  ProposalEligibilityStatus,
  RivoUserRecord,
  ServerCoupleBannerPayload,
  VoiceRoom,
  WeddingCardSummary,
  WeddingGuestAccessMode,
  WeddingRingItem,
} from '../types/rivo';

type ActiveActionModal = null | 'PROPOSE' | 'WEDDING' | 'DIVORCE' | 'RING_SHOP';

export function MarriageHallScreen({
  onOpenUserProfile,
  onOpenCoupleProfile,
  onOpenCoupleHome,
  onEnterWeddingRoom,
  onOpenWallet,
  onCeremonyStarted,
}: {
  onOpenUserProfile: (uid: string) => void;
  onOpenCoupleProfile: (marriageId: string) => void;
  onOpenCoupleHome: () => void;
  onEnterWeddingRoom: (weddingId: string) => void;
  onOpenWallet: () => void;
  onCeremonyStarted?: (banner: ServerCoupleBannerPayload) => void;
}) {
  const { rivoUser, wallet, refreshAccount } = useAuth();

  const [overview, setOverview] = useState<MarriageHallOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [actionModal, setActionModal] = useState<ActiveActionModal>(null);
  const [activeProposalOverlay, setActiveProposalOverlay] =
    useState<MarriageProposalRecord | null>(null);
  const [ceremonyBusy, setCeremonyBusy] = useState(false);
  const [equippingRingId, setEquippingRingId] = useState<string | null>(null);

  // Proposal state
  const [searchQ, setSearchQ] = useState('');
  const [candidates, setCandidates] = useState<Omit<RivoUserRecord, 'email'>[]>([]);
  const [selectedCandidate, setSelectedCandidate] = useState<Omit<RivoUserRecord, 'email'> | null>(
    null
  );
  const [eligibility, setEligibility] = useState<ProposalEligibilityStatus | null>(null);
  const [eligibilityLoading, setEligibilityLoading] = useState(false);
  const [proposalRingId, setProposalRingId] = useState('');
  const [proposalMessage, setProposalMessage] = useState('');
  const [proposalPreviewStep, setProposalPreviewStep] = useState(false);
  const [proposalBusy, setProposalBusy] = useState(false);
  const [proposalCelebration, setProposalCelebration] = useState<{
    targetName: string;
    ringName: string;
    ring: WeddingRingItem | null;
  } | null>(null);
  const [showProposeRingShop, setShowProposeRingShop] = useState(false);
  const [buyingRingId, setBuyingRingId] = useState<string | null>(null);

  // Wedding Setup state
  const todayIso = new Date().toISOString().slice(0, 10);
  const [weddingDate, setWeddingDate] = useState(todayIso);
  const [weddingTime, setWeddingTime] = useState('20:00');
  const [roomMode, setRoomMode] = useState<'CREATE_NEW' | 'EXISTING'>('CREATE_NEW');
  const [ownRooms, setOwnRooms] = useState<VoiceRoom[]>([]);
  const [existingRoomId, setExistingRoomId] = useState('');
  const [roomTitle, setRoomTitle] = useState('');
  const [weddingRingId, setWeddingRingId] = useState('');
  const [weddingBgId, setWeddingBgId] = useState('bg_royal_wedding');
  const [accessMode, setAccessMode] = useState<WeddingGuestAccessMode>('PUBLIC');
  const [allowGuestGifts, setAllowGuestGifts] = useState(true);
  const [invitationNote, setInvitationNote] = useState('');
  const [weddingBusy, setWeddingBusy] = useState(false);

  // Divorce state
  const [divorceReason, setDivorceReason] = useState('');
  const [confirmUnilateral, setConfirmUnilateral] = useState(false);
  const [confirmMutual, setConfirmMutual] = useState(false);
  const [divorceBusy, setDivorceBusy] = useState(false);

  const flashNotice = useCallback((msg: string) => {
    setError(null);
    setNotice(msg);
    window.setTimeout(() => {
      setNotice((curr) => (curr === msg ? null : curr));
    }, 4200);
  }, []);

  const loadHall = useCallback(async () => {
    try {
      const data = await apiRequest<MarriageHallOverview>('/api/marriage/hall');
      setOverview(data);
      const owned = data.ownedRingIds || [];
      if (owned.length > 0) {
        setProposalRingId((prev) => (prev && owned.includes(prev) ? prev : owned[0]));
      } else {
        setProposalRingId('');
      }
      if (data.myMarriage) {
        setWeddingRingId(data.myMarriage.marriage.selectedRingId || owned[0] || '');
        setWeddingBgId(data.myMarriage.marriage.backgroundId || 'bg_royal_wedding');
        setRoomTitle(
          `${data.myMarriage.partnerOne.username} & ${data.myMarriage.partnerTwo.username} Royal Wedding`
        );
      }
    } catch (err: any) {
      setError(err.message || 'Could not load Marriage Hall.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadHall();
  }, [loadHall]);

  useEffect(() => {
    const unsub = rivoSocket.subscribe((msg) => {
      if (
        msg.type === 'marriage:updated' ||
        msg.type === 'wedding:updated' ||
        msg.type === 'couple:background_updated'
      ) {
        void loadHall();
        void refreshAccount();
      }
    });
    return unsub;
  }, [loadHall, refreshAccount]);

  // Load candidate users when Propose modal is open
  useEffect(() => {
    if (actionModal !== 'PROPOSE' || !rivoUser) return;
    apiRequest<{ users: Omit<RivoUserRecord, 'email'>[] }>(
      `/api/users?q=${encodeURIComponent(searchQ)}`
    )
      .then((res) => setCandidates((res.users || []).filter((u) => u.uid !== rivoUser.uid)))
      .catch(() => {});
  }, [actionModal, searchQ, rivoUser]);

  // Check real backend gift eligibility whenever candidate changes
  useEffect(() => {
    if (!selectedCandidate) {
      setEligibility(null);
      return;
    }
    setEligibilityLoading(true);
    apiRequest<{ eligibility: ProposalEligibilityStatus }>(
      `/api/marriage/eligibility/${encodeURIComponent(selectedCandidate.uid)}`
    )
      .then((res) => setEligibility(res.eligibility))
      .catch(() => setEligibility(null))
      .finally(() => setEligibilityLoading(false));
  }, [selectedCandidate]);

  // Load user's existing rooms when Wedding modal opens
  useEffect(() => {
    if (actionModal !== 'WEDDING' || !rivoUser) return;
    apiRequest<{ rooms: VoiceRoom[] }>('/api/rooms')
      .then((res) => {
        const mine = (res.rooms || []).filter(
          (r) =>
            r.status === 'OPEN' &&
            !r.isWeddingRoom &&
            (r.ownerUid === rivoUser.uid ||
              r.ownerUid === overview?.myMarriage?.partnerOne.uid ||
              r.ownerUid === overview?.myMarriage?.partnerTwo.uid)
        );
        setOwnRooms(mine);
        if (mine.length > 0 && !existingRoomId) {
          setExistingRoomId(mine[0].id);
        }
      })
      .catch(() => {});
  }, [actionModal, rivoUser, overview?.myMarriage?.partnerOne.uid, overview?.myMarriage?.partnerTwo.uid, existingRoomId]);

  const handleSendProposal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedCandidate || !eligibility?.canPropose || !proposalRingId || proposalBusy) return;
    if (!proposalPreviewStep) {
      setProposalPreviewStep(true);
      return;
    }
    setProposalBusy(true);
    setError(null);
    try {
      await apiRequest('/api/marriage/proposals', {
        method: 'POST',
        body: {
          targetUid: selectedCandidate.uid,
          ringId: proposalRingId,
          message: proposalMessage.trim() || undefined,
        },
      });
      const ringObj =
        overview?.ringCatalog.find((r) => r.ringId === proposalRingId) || null;
      setProposalCelebration({
        targetName: selectedCandidate.username,
        ringName: ringObj?.name || 'Wedding Ring',
        ring: ringObj,
      });
      setProposalMessage('');
      setProposalPreviewStep(false);
      setSelectedCandidate(null);
      setActionModal(null);
      await loadHall();
      window.setTimeout(() => setProposalCelebration(null), 4000);
    } catch (err: any) {
      setProposalPreviewStep(false);
      setError(err.message || 'Could not send proposal.');
    } finally {
      setProposalBusy(false);
    }
  };

  const handleQuickPurchaseRing = async (ring: WeddingRingItem) => {
    if (buyingRingId) return;
    setBuyingRingId(ring.ringId);
    setError(null);
    try {
      const idempotencyKey = createIdempotencyKey('hall_ring_buy');
      await apiRequest('/api/marriage/rings/purchase', {
        method: 'POST',
        idempotencyKey,
        body: { ringId: ring.ringId, idempotencyKey },
      });
      await Promise.all([loadHall(), refreshAccount()]);
      setProposalRingId(ring.ringId);
      setShowProposeRingShop(false);
      flashNotice(`Purchased ${ring.name}! Selected for your proposal.`);
    } catch (err: any) {
      setError(err.message || 'Could not purchase wedding ring.');
    } finally {
      setBuyingRingId(null);
    }
  };

  const handleRespondProposal = async (
    proposalId: string,
    decision: 'ACCEPT' | 'REJECT' | 'CANCEL'
  ) => {
    setError(null);
    try {
      await apiRequest(`/api/marriage/proposals/${encodeURIComponent(proposalId)}/respond`, {
        method: 'POST',
        body: { decision },
      });
      await Promise.all([loadHall(), refreshAccount()]);
      if (decision === 'ACCEPT') {
        flashNotice('You are now a couple! Opening your Couple Home...');
      } else if (decision === 'REJECT') {
        flashNotice('Proposal declined. The ring was returned to the proposer.');
      } else {
        flashNotice('Proposal cancelled.');
      }
    } catch (err: any) {
      setError(err.message || 'Could not update proposal.');
      throw err;
    }
  };

  const handleScheduleWedding = async (e: React.FormEvent) => {
    e.preventDefault();
    if (weddingBusy) return;
    setWeddingBusy(true);
    setError(null);
    try {
      const res = await apiRequest<{ wedding: { weddingId: string } }>(
        '/api/marriage/weddings/schedule',
        {
          method: 'POST',
          body: {
            weddingDate,
            weddingTime,
            roomMode,
            existingRoomId: roomMode === 'EXISTING' ? existingRoomId : null,
            roomTitle: roomTitle.trim() || undefined,
            selectedRingId: weddingRingId,
            backgroundId: weddingBgId,
            accessMode,
            allowGuestGifts,
            invitationNote: invitationNote.trim() || undefined,
          },
        }
      );
      setActionModal(null);
      await Promise.all([loadHall(), refreshAccount()]);
      flashNotice('Your Royal Wedding is confirmed and listed in Marriage Hall!');
      if (res.wedding?.weddingId) {
        onEnterWeddingRoom(res.wedding.weddingId);
      }
    } catch (err: any) {
      setError(err.message || 'Could not confirm wedding schedule.');
    } finally {
      setWeddingBusy(false);
    }
  };

  const handleRequestMutualDivorce = async () => {
    if (divorceBusy) return;
    setDivorceBusy(true);
    setError(null);
    try {
      await apiRequest('/api/marriage/divorce/mutual', {
        method: 'POST',
        body: { reason: divorceReason.trim() || undefined },
      });
      setConfirmMutual(false);
      setDivorceReason('');
      setActionModal(null);
      await loadHall();
      flashNotice('Free Mutual Divorce request sent to your partner for approval.');
    } catch (err: any) {
      setError(err.message || 'Could not send mutual divorce request.');
    } finally {
      setDivorceBusy(false);
    }
  };

  const handleRespondMutualDivorce = async (divorceId: string, decision: 'ACCEPT' | 'REJECT') => {
    setDivorceBusy(true);
    setError(null);
    try {
      await apiRequest(`/api/marriage/divorce/${encodeURIComponent(divorceId)}/respond`, {
        method: 'POST',
        body: { decision },
      });
      setActionModal(null);
      await Promise.all([loadHall(), refreshAccount()]);
      flashNotice(
        decision === 'ACCEPT'
          ? 'Mutual divorce completed (0 coins charged). Past history preserved.'
          : 'Mutual divorce request declined. Your marriage remains active.'
      );
    } catch (err: any) {
      setError(err.message || 'Could not respond to divorce request.');
    } finally {
      setDivorceBusy(false);
    }
  };

  const handleUnilateralDivorce = async () => {
    if (divorceBusy) return;
    setDivorceBusy(true);
    setError(null);
    try {
      const idempotencyKey = createIdempotencyKey('unilateral_div');
      await apiRequest('/api/marriage/divorce/unilateral', {
        method: 'POST',
        idempotencyKey,
        body: {
          idempotencyKey,
          reason: divorceReason.trim() || undefined,
        },
      });
      setConfirmUnilateral(false);
      setDivorceReason('');
      setActionModal(null);
      await Promise.all([loadHall(), refreshAccount()]);
      flashNotice('Unilateral divorce completed. Historical marriage records remain preserved.');
    } catch (err: any) {
      setError(err.message || 'Unilateral divorce failed.');
    } finally {
      setDivorceBusy(false);
    }
  };

  const handleStartCeremony = async () => {
    if (ceremonyBusy) return;
    if (!myMarriage) {
      setError('Propose and become a Couple first to start a Wedding Ceremony.');
      return;
    }
    setCeremonyBusy(true);
    setError(null);
    try {
      const res = await apiRequest<{ ok: boolean; banner: ServerCoupleBannerPayload }>(
        '/api/marriage/ceremony/start',
        {
          method: 'POST',
          body: { weddingId: myMarriage.wedding?.weddingId || null },
        }
      );
      if (res.banner) {
        onCeremonyStarted?.(res.banner);
      }
      flashNotice('Wedding Ceremony started & server-wide banner broadcast!');
    } catch (err: any) {
      setError(err?.message || 'Could not start Wedding Ceremony.');
    } finally {
      setCeremonyBusy(false);
    }
  };

  const handleEquipRing = async (ringId: string) => {
    if (equippingRingId || !myMarriage) return;
    setEquippingRingId(ringId);
    setError(null);
    try {
      await apiRequest('/api/marriage/rings/equip', {
        method: 'POST',
        body: { ringId },
      });
      await loadHall();
      flashNotice('Active couple ring updated in your Ring Box.');
    } catch (err: any) {
      setError(err?.message || 'Could not equip ring.');
    } finally {
      setEquippingRingId(null);
    }
  };

  const myMarriage = overview?.myMarriage || null;
  const incomingProposals = overview?.incomingProposals || [];
  const outgoingProposals = overview?.outgoingProposals || [];
  const pendingDivorces = overview?.pendingDivorceRequests || [];
  const todaysWeddings = overview?.todaysWeddings || [];
  const upcomingWeddings = overview?.upcomingWeddings || [];
  const config = overview?.config;
  const ringCatalog = overview?.ringCatalog || [];
  const ownedRingIds = overview?.ownedRingIds || [];
  const unlockedRings = ringCatalog.filter((r) => ownedRingIds.includes(r.ringId));
  const selectedBgPreview =
    config?.defaultBackgrounds.find((b) => b.id === weddingBgId) ||
    config?.defaultBackgrounds[0];
  const selectedRingPreview =
    ringCatalog.find((r) => r.ringId === weddingRingId) || ringCatalog[0];

  const renderWeddingCard = (card: WeddingCardSummary) => (
    <div
      key={card.wedding.weddingId}
      onClick={() =>
        card.canEnter
          ? onEnterWeddingRoom(card.wedding.weddingId)
          : onOpenCoupleProfile(card.marriageId)
      }
      className="group relative rounded-[24px] overflow-hidden border border-[#F5C451]/30 hover:border-[#F5C451]/70 transition-all shadow-xl cursor-pointer bg-[#140B1F]"
    >
      <div className="absolute inset-0">
        <RivoImage
          src={card.backgroundUrl}
          alt={card.wedding.roomTitle}
          className="w-full h-full object-cover opacity-50 group-hover:scale-105 transition-transform duration-500"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-[#0D0614] via-[#13081F]/80 to-[#1A0A28]/55" />
      </div>

      <div className="relative z-10 p-5 space-y-4">
        {/* Top Metadata Row */}
        <div className="flex items-center justify-between gap-2 text-xs">
          <span className="inline-flex items-center gap-1.5 font-semibold text-[#FCE3A1]">
            <Calendar className="w-3.5 h-3.5 text-[#F5C451]" />
            <span>{card.wedding.weddingDate}</span>
            <span className="text-white/40">·</span>
            <Clock className="w-3.5 h-3.5 text-[#F472B6]" />
            <span className="font-mono-num">{card.wedding.weddingTime}</span>
          </span>
          <span
            className={`text-[11px] font-semibold tracking-wide ${
              card.isLiveNow ? 'text-emerald-300' : 'text-[#FBCFE8]'
            }`}
          >
            {card.isLiveNow ? 'LIVE CEREMONY' : 'SCHEDULED'}
            {card.wedding.guestSettings.accessMode === 'INVITE_ONLY' ? ' · INVITE ONLY' : ''}
          </span>
        </div>

        {/* Couple Avatars flanking Selected Wedding Ring */}
        <div className="flex items-center justify-center gap-3 sm:gap-5 py-2">
          <div className="flex flex-col items-center gap-1.5 min-w-0 w-24">
            <div className="p-0.5 rounded-full bg-gradient-to-tr from-[#F5C451] via-[#F472B6] to-[#C084FC] shadow-lg">
              <RivoAvatar
                src={card.partnerOne.avatarUrl}
                name={card.partnerOne.username}
                size="lg"
                noRing
              />
            </div>
            <p className="text-xs font-semibold text-white truncate max-w-full">
              {card.partnerOne.username}
            </p>
          </div>

          <div className="flex flex-col items-center gap-1 shrink-0">
            <RingCollectionArtwork ring={card.ring} size="sm" />
            <span className="text-[10px] font-medium text-[#FCE3A1] max-w-[96px] truncate">
              {card.ring.name}
            </span>
          </div>

          <div className="flex flex-col items-center gap-1.5 min-w-0 w-24">
            <div className="p-0.5 rounded-full bg-gradient-to-tr from-[#F472B6] via-[#F5C451] to-[#C084FC] shadow-lg">
              <RivoAvatar
                src={card.partnerTwo.avatarUrl}
                name={card.partnerTwo.username}
                size="lg"
                noRing
              />
            </div>
            <p className="text-xs font-semibold text-white truncate max-w-full">
              {card.partnerTwo.username}
            </p>
          </div>
        </div>

        {/* Bottom Stats & Wedding Room Entry */}
        <div className="pt-3 border-t border-white/15 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 text-[11px] font-mono-num text-[#E2D4F0]">
            <span className="inline-flex items-center gap-1">
              <Heart className="w-3.5 h-3.5 text-[#F472B6] fill-[#F472B6]" />
              Lv.{card.loveLevel} ({card.lovePoints.toLocaleString()})
            </span>
            <span className="inline-flex items-center gap-1">
              <Users className="w-3.5 h-3.5 text-[#F5C451]" />
              {card.guestCount} guests
            </span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onOpenCoupleProfile(card.marriageId);
              }}
              className="min-h-[36px] px-3 rounded-xl bg-white/10 hover:bg-white/20 border border-white/15 text-[11px] font-semibold text-white cursor-pointer"
            >
              Couple
            </button>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onEnterWeddingRoom(card.wedding.weddingId);
              }}
              className="min-h-[36px] px-4 rounded-xl bg-gradient-to-r from-[#D946EF] via-[#EC4899] to-[#F59E0B] text-white text-xs font-bold shadow-lg cursor-pointer whitespace-nowrap"
            >
              {card.wedding.guestSettings.accessMode === 'INVITE_ONLY' && !card.canEnter
                ? 'Invite Only'
                : 'Join'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );

  return (
    <div className="space-y-6">
      {/* Proposal Celebration Overlay */}
      {proposalCelebration && (
        <div className="fixed inset-0 z-[70] bg-black/75 backdrop-blur-md flex items-center justify-center p-4">
          <div className="max-w-sm w-full rounded-[28px] bg-gradient-to-b from-[#34124D] via-[#1C0A2C] to-[#0E0718] border border-[#F5C451]/60 p-7 text-center space-y-4 shadow-[0_0_60px_rgba(244,114,182,0.45)]">
            <div className="flex justify-center">
              <RingCollectionArtwork ring={proposalCelebration.ring} size="xl" animate />
            </div>
            <h3 className="font-display text-2xl font-bold text-[#FCE3A1]">
              Proposal Sent!
            </h3>
            <p className="text-sm text-[#F3E8FF]">
              Your marriage proposal with <span className="font-semibold text-white">{proposalCelebration.ringName}</span> has been delivered to{' '}
              <span className="font-semibold text-[#FBCFE8]">{proposalCelebration.targetName}</span>.
            </p>
            <button
              type="button"
              onClick={() => setProposalCelebration(null)}
              className="w-full min-h-[44px] rounded-xl bg-gradient-to-r from-[#EC4899] to-[#F59E0B] text-white text-sm font-bold cursor-pointer"
            >
              Continue
            </button>
          </div>
        </div>
      )}

      {/* Wedding Hall Hero Banner */}
      <section className="relative rounded-[28px] overflow-hidden border border-[#F5C451]/35 bg-[#160A24] shadow-2xl">
        <div className="absolute inset-0">
          <RivoImage
            src="/assets/images/wedding_hall_royal_stage_1795690802342.jpg"
            alt="RIVO Wedding Hall"
            className="w-full h-full object-cover opacity-50"
          />
          <div className="absolute inset-0 bg-gradient-to-r from-[#12071F]/95 via-[#1C0B2E]/80 to-[#12071F]/70" />
        </div>

        <div className="relative z-10 p-5 sm:p-7 space-y-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="space-y-1 max-w-xl">
              <p className="text-xs font-semibold tracking-[0.2em] uppercase text-[#F5C451] flex items-center gap-1.5">
                <Crown className="w-3.5 h-3.5" />
                <span>RIVO Couple &amp; Ceremony Hub</span>
              </p>
              <h2 className="font-display text-2xl sm:text-3xl font-bold text-white">
                Wedding Hall
              </h2>
              <p className="text-xs sm:text-sm text-[#E9D5FF]/85">
                Propose with a royal ring, host a Wedding Room, celebrate with blessings, and grow your CP Level together.
              </p>
            </div>
          </div>

          {/* 4 PRIMARY ACTIONS: PROPOSE | WEDDING ROOMS | RING SHOP | CEREMONY */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 sm:gap-3">
            <button
              type="button"
              onClick={() => {
                setError(null);
                setActionModal('PROPOSE');
              }}
              className="group relative rounded-2xl bg-gradient-to-br from-[#581C87]/80 via-[#3B0764]/85 to-[#1F0836]/90 hover:from-[#6B21A8] hover:to-[#3B0764] border border-[#F472B6]/45 hover:border-[#F472B6] p-3.5 text-left transition-all active:scale-[0.98] cursor-pointer shadow-lg"
            >
              <div className="flex items-center justify-between gap-2 mb-2">
                <span className="w-9 h-9 rounded-xl bg-[#F472B6]/20 border border-[#F472B6]/50 flex items-center justify-center text-[#FBCFE8]">
                  <Heart className="w-4 h-4 fill-[#F472B6]/50" />
                </span>
                {incomingProposals.length > 0 && (
                  <span className="px-2 py-0.5 rounded-full bg-[#EC4899] text-white text-[10px] font-bold font-mono-num">
                    {incomingProposals.length}
                  </span>
                )}
              </div>
              <p className="font-display text-sm font-bold text-white">Propose</p>
              <p className="text-[11px] text-[#F5D0FE] mt-0.5 line-clamp-1">
                {incomingProposals.length > 0
                  ? `${incomingProposals.length} awaiting reply`
                  : 'Choose user & ring'}
              </p>
            </button>

            <button
              type="button"
              onClick={() => {
                setError(null);
                setActionModal('WEDDING');
              }}
              className="group relative rounded-2xl bg-gradient-to-br from-[#78350F]/75 via-[#4C1D95]/80 to-[#1E0B36]/90 hover:from-[#92400E]/85 hover:to-[#4C1D95] border border-[#F5C451]/50 hover:border-[#F5C451] p-3.5 text-left transition-all active:scale-[0.98] cursor-pointer shadow-lg"
            >
              <div className="flex items-center justify-between gap-2 mb-2">
                <span className="w-9 h-9 rounded-xl bg-[#F5C451]/20 border border-[#F5C451]/55 flex items-center justify-center text-[#FCE3A1]">
                  <Calendar className="w-4 h-4" />
                </span>
                {myMarriage?.marriage.status === 'PENDING_WEDDING' && (
                  <span className="px-1.5 py-0.5 rounded-full bg-[#F5C451] text-[#1A0A28] text-[9px] font-bold">
                    HOST
                  </span>
                )}
              </div>
              <p className="font-display text-sm font-bold text-white">Wedding Rooms</p>
              <p className="text-[11px] text-[#FEF3C7] mt-0.5 line-clamp-1">
                {myMarriage?.wedding ? 'Manage / Enter room' : 'Host a ceremony room'}
              </p>
            </button>

            <button
              type="button"
              onClick={() => {
                setError(null);
                setActionModal('RING_SHOP');
              }}
              className="group relative rounded-2xl bg-gradient-to-br from-[#1E3A8A]/75 via-[#312E81]/80 to-[#171232]/90 hover:border-[#38BDF8] border border-[#38BDF8]/40 p-3.5 text-left transition-all active:scale-[0.98] cursor-pointer shadow-lg"
            >
              <div className="flex items-center justify-between gap-2 mb-2">
                <span className="w-9 h-9 rounded-xl bg-[#38BDF8]/20 border border-[#38BDF8]/45 flex items-center justify-center text-[#BAE6FD]">
                  <ShoppingBag className="w-4 h-4" />
                </span>
                <span className="text-[10px] font-mono-num font-bold text-[#BAE6FD]">
                  {unlockedRings.length}/{ringCatalog.length}
                </span>
              </div>
              <p className="font-display text-sm font-bold text-white">Ring Shop</p>
              <p className="text-[11px] text-[#E0F2FE] mt-0.5 line-clamp-1">
                Collect royal rings
              </p>
            </button>

            <button
              type="button"
              disabled={ceremonyBusy}
              onClick={() => void handleStartCeremony()}
              className="group relative rounded-2xl bg-gradient-to-br from-[#9D174D]/80 via-[#7E22CE]/80 to-[#2A0E3F]/90 hover:border-[#F5C451] border border-[#F5C451]/45 p-3.5 text-left transition-all active:scale-[0.98] cursor-pointer shadow-lg disabled:opacity-60"
            >
              <div className="flex items-center justify-between gap-2 mb-2">
                <span className="w-9 h-9 rounded-xl bg-amber-400/20 border border-amber-300/55 flex items-center justify-center text-[#FCE3A1]">
                  <Sparkles className="w-4 h-4" />
                </span>
              </div>
              <p className="font-display text-sm font-bold text-white">
                {ceremonyBusy ? 'Starting...' : 'Ceremony'}
              </p>
              <p className="text-[11px] text-[#FBCFE8] mt-0.5 line-clamp-1">
                Cinematic &amp; banner
              </p>
            </button>
          </div>
        </div>
      </section>

      {/* MY MARRIAGE CARD (CP Card, Days Together, Ring Box, Couple Home) */}
      {myMarriage && (() => {
        const createdMs = new Date(myMarriage.marriage.createdAt).getTime();
        const daysTogether = Number.isFinite(createdMs)
          ? Math.max(1, Math.floor((Date.now() - createdMs) / 86_400_000) + 1)
          : 1;
        return (
          <section className="rounded-[24px] bg-gradient-to-br from-[#24103B] via-[#150C26] to-[#0E1322] border border-[#F5C451]/40 p-4 sm:p-5 space-y-4 shadow-xl">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Heart className="w-4 h-4 text-[#F472B6] fill-[#F472B6]" />
                <h3 className="font-display text-base font-bold text-white">My Marriage</h3>
              </div>
              <span className="text-xs font-mono-num font-bold text-[#FCE3A1]">
                {daysTogether} {daysTogether === 1 ? 'Day' : 'Days'} Together
              </span>
            </div>

            {/* CP Card Row */}
            <div className="rounded-2xl bg-black/35 border border-white/10 p-3.5 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <RivoAvatar
                  src={myMarriage.partnerOne.avatarUrl}
                  name={myMarriage.partnerOne.username}
                  size="md"
                />
                <RingCollectionArtwork ring={myMarriage.ring} size="xs" />
                <RivoAvatar
                  src={myMarriage.partnerTwo.avatarUrl}
                  name={myMarriage.partnerTwo.username}
                  size="md"
                />
                <div className="min-w-0 ml-1">
                  <p className="text-xs sm:text-sm font-bold text-white truncate">
                    {myMarriage.partnerOne.username} &amp; {myMarriage.partnerTwo.username}
                  </p>
                  <p className="text-[11px] font-mono-num text-[#E9D5FF]">
                    Love Lv.{myMarriage.loveProgress.level} · {myMarriage.marriage.blessingPoints.toLocaleString()} Blessings
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={onOpenCoupleHome}
                className="min-h-[38px] px-3.5 rounded-xl bg-gradient-to-r from-[#EC4899] via-[#D946EF] to-[#F59E0B] text-white text-xs font-bold inline-flex items-center gap-1.5 shrink-0 cursor-pointer whitespace-nowrap"
              >
                <Home className="w-3.5 h-3.5" />
                <span>Couple Home</span>
              </button>
            </div>

            {/* Ring Box Quick Switcher */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-[#FCE3A1] inline-flex items-center gap-1.5">
                  <Gem className="w-3.5 h-3.5 text-[#F5C451]" />
                  <span>Ring Box ({unlockedRings.length} Owned)</span>
                </span>
                <button
                  type="button"
                  onClick={() => setActionModal('RING_SHOP')}
                  className="text-[11px] font-semibold text-[#38BDF8] hover:text-white cursor-pointer"
                >
                  Open Ring Shop
                </button>
              </div>
              <div className="flex gap-2 overflow-x-auto pb-1 no-scrollbar">
                {unlockedRings.map((ring) => {
                  const equipped = myMarriage.ring.ringId === ring.ringId;
                  return (
                    <button
                      key={ring.ringId}
                      type="button"
                      disabled={equipped || equippingRingId === ring.ringId}
                      onClick={() => void handleEquipRing(ring.ringId)}
                      className={`shrink-0 rounded-xl px-2.5 py-2 border flex items-center gap-2 transition cursor-pointer ${
                        equipped
                          ? 'bg-[#F5C451]/15 border-[#F5C451] text-white'
                          : 'bg-black/35 border-white/10 hover:border-white/30 text-[#C7D0DA]'
                      }`}
                    >
                      <RingCollectionArtwork ring={ring} size="xs" animate={false} />
                      <div className="text-left">
                        <p className="text-[11px] font-bold text-white max-w-[96px] truncate">
                          {ring.name}
                        </p>
                        <p className="text-[10px] text-[#FCE3A1]">
                          {equipped
                            ? 'Equipped'
                            : equippingRingId === ring.ringId
                              ? 'Equipping...'
                              : 'Tap to wear'}
                        </p>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Quick links: Wedding Room / Couple Profile / Divorce */}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-white/10">
              <div className="flex flex-wrap items-center gap-2">
                {myMarriage.wedding && (
                  <button
                    type="button"
                    onClick={() => onEnterWeddingRoom(myMarriage.wedding!.weddingId)}
                    className="min-h-[36px] px-3 rounded-xl bg-white/10 hover:bg-white/20 border border-[#F5C451]/40 text-xs font-semibold text-[#FCE3A1] cursor-pointer whitespace-nowrap"
                  >
                    Enter Wedding Room
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => onOpenCoupleProfile(myMarriage.marriage.marriageId)}
                  className="min-h-[36px] px-3 rounded-xl bg-white/10 hover:bg-white/20 border border-white/15 text-xs font-semibold text-white cursor-pointer whitespace-nowrap"
                >
                  CP Card
                </button>
              </div>
              <button
                type="button"
                onClick={() => {
                  setError(null);
                  setConfirmMutual(false);
                  setConfirmUnilateral(false);
                  setActionModal('DIVORCE');
                }}
                className="min-h-[36px] px-2.5 rounded-xl text-[11px] font-semibold text-rose-300/80 hover:text-rose-200 hover:bg-rose-500/10 inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
              >
                <HeartHandshake className="w-3.5 h-3.5" />
                <span>
                  Divorce{pendingDivorces.length > 0 ? ` (${pendingDivorces.length})` : ''}
                </span>
              </button>
            </div>
          </section>
        );
      })()}

      {(error || notice) && (
        <div
          className={`p-3.5 rounded-xl border text-xs sm:text-sm ${
            error
              ? 'bg-red-500/10 border-red-500/35 text-red-200'
              : 'bg-emerald-500/15 border-emerald-500/35 text-emerald-200'
          }`}
        >
          {error || notice}
        </div>
      )}

      {/* Pending Incoming Proposals Alert Banner */}
      {incomingProposals.length > 0 && (
        <section className="rounded-2xl bg-gradient-to-r from-[#3B0764]/80 via-[#25103B] to-[#111A28] border border-[#F472B6]/50 p-4 sm:p-5 space-y-3">
          <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#FBCFE8]">
            <Sparkles className="w-4 h-4 text-[#F5C451]" />
            <span>Incoming Marriage Proposal</span>
          </div>
          {incomingProposals.map((p) => {
            const ring = ringCatalog.find((r) => r.ringId === p.ringId);
            return (
              <div
                key={p.proposalId}
                className="flex flex-wrap items-center justify-between gap-4 rounded-xl bg-black/35 border border-white/10 p-3.5"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <button
                    type="button"
                    onClick={() => onOpenUserProfile(p.senderId)}
                    className="cursor-pointer shrink-0"
                  >
                    <RivoAvatar src={p.senderAvatar} name={p.senderName} size="md" />
                  </button>
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-white truncate">
                      {p.senderName}{' '}
                      <span className="text-xs font-mono-num text-[#F5C451]">
                        ({p.eligibleGiftValue.toLocaleString()} coins gifted)
                      </span>
                    </p>
                    <p className="text-xs text-[#E9D5FF] line-clamp-2 mt-0.5">“{p.message}”</p>
                    {ring && (
                      <p className="text-[11px] text-[#FCE3A1] mt-1">Ring: {ring.name}</p>
                    )}
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => setActiveProposalOverlay(p)}
                    className="min-h-[40px] px-4 rounded-xl bg-gradient-to-r from-[#EC4899] via-fuchsia-500 to-[#F59E0B] text-white text-xs font-extrabold shadow-lg cursor-pointer"
                  >
                    Open Proposal
                  </button>
                </div>
              </div>
            );
          })}
        </section>
      )}

      {activeProposalOverlay && rivoUser && (
        <ProposalOverlayModal
          proposal={activeProposalOverlay}
          ring={
            ringCatalog.find((r) => r.ringId === activeProposalOverlay.ringId) ||
            ringCatalog[0]
          }
          currentUid={rivoUser.uid}
          onRespond={async (decision) => {
            await handleRespondProposal(activeProposalOverlay.proposalId, decision);
          }}
          onClose={() => setActiveProposalOverlay(null)}
          onAcceptedOpenCoupleHome={() => {
            setActiveProposalOverlay(null);
            onOpenCoupleHome();
          }}
        />
      )}

      {/* Pending Mutual Divorce Alert Banner */}
      {pendingDivorces.some((d) => d.partnerId === rivoUser?.uid) && (
        <section className="rounded-2xl bg-red-950/40 border border-red-500/40 p-4 sm:p-5 space-y-3">
          {pendingDivorces
            .filter((d) => d.partnerId === rivoUser?.uid)
            .map((d) => (
              <div
                key={d.divorceId}
                className="flex flex-wrap items-center justify-between gap-4"
              >
                <div className="space-y-0.5">
                  <p className="text-sm font-bold text-red-200">
                    Mutual Divorce Request from {d.requesterName} (FREE — 0 Coins)
                  </p>
                  <p className="text-xs text-red-200/80">“{d.reason}”</p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={divorceBusy}
                    onClick={() => void handleRespondMutualDivorce(d.divorceId, 'ACCEPT')}
                    className="min-h-[40px] px-4 rounded-xl bg-red-600 hover:bg-red-500 text-white text-xs font-bold cursor-pointer"
                  >
                    Accept Divorce (Free)
                  </button>
                  <button
                    type="button"
                    disabled={divorceBusy}
                    onClick={() => void handleRespondMutualDivorce(d.divorceId, 'REJECT')}
                    className="min-h-[40px] px-4 rounded-xl bg-[#111A28] border border-[#24364A] text-xs font-semibold text-white cursor-pointer"
                  >
                    Decline
                  </button>
                </div>
              </div>
            ))}
        </section>
      )}

      {/* TODAY'S WEDDINGS */}
      <section className="space-y-3.5">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="font-display text-lg font-bold text-white flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-[#F5C451]" />
              <span>Today&apos;s Weddings</span>
            </h3>
            <p className="text-xs text-[#91A1B5]">
              Live royal ceremonies happening right now on RIVO
            </p>
          </div>
          <span className="text-xs font-mono-num text-[#F5C451]">
            {todaysWeddings.length} today
          </span>
        </div>

        {loading ? (
          <div className="grid md:grid-cols-2 gap-4">
            {[1, 2].map((n) => (
              <div
                key={n}
                className="h-52 rounded-[24px] bg-[#111A28] border border-[#24364A] animate-pulse"
              />
            ))}
          </div>
        ) : todaysWeddings.length === 0 ? (
          <div className="rounded-2xl bg-[#111A28] border border-[#24364A] p-7 text-center space-y-2">
            <Crown className="w-7 h-7 text-[#F5C451] mx-auto opacity-80" />
            <p className="text-sm font-semibold text-white">No ceremonies live today yet</p>
            <p className="text-xs text-[#91A1B5]">
              Propose to your partner and schedule a ceremony for today to appear on the Royal Stage.
            </p>
          </div>
        ) : (
          <div className="grid md:grid-cols-2 gap-4">{todaysWeddings.map(renderWeddingCard)}</div>
        )}
      </section>

      {/* UPCOMING WEDDINGS */}
      <section className="space-y-3.5">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="font-display text-lg font-bold text-white flex items-center gap-2">
              <Calendar className="w-4 h-4 text-[#F472B6]" />
              <span>Upcoming Weddings</span>
            </h3>
            <p className="text-xs text-[#91A1B5]">
              Scheduled ceremonies open for couple previews and invited guests
            </p>
          </div>
          <span className="text-xs font-mono-num text-[#FBCFE8]">
            {upcomingWeddings.length} scheduled
          </span>
        </div>

        {upcomingWeddings.length === 0 ? (
          <div className="rounded-2xl bg-[#111A28] border border-[#24364A] p-6 text-center text-xs text-[#91A1B5]">
            No upcoming future weddings scheduled yet.
          </div>
        ) : (
          <div className="grid md:grid-cols-2 gap-4">{upcomingWeddings.map(renderWeddingCard)}</div>
        )}
      </section>

      {/* ==================================================================== */}
      {/* MODAL 1: PROPOSE                                                     */}
      {/* ==================================================================== */}
      {actionModal === 'PROPOSE' && (
        <div
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setActionModal(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg rounded-[26px] bg-[#111A28] border border-[#F472B6]/40 p-5 sm:p-6 space-y-4 max-h-[88vh] overflow-y-auto shadow-2xl"
          >
            <div className="flex items-center justify-between gap-3">
              <div>
                <h3 className="font-display text-lg font-bold text-white">
                  {proposalPreviewStep ? 'Preview Marriage Proposal' : 'Marriage Proposal'}
                </h3>
                <p className="text-xs text-[#91A1B5]">
                  Requires an owned Wedding Ring from Ring Shop + {(config?.minGiftCoinsToPropose ?? 1000).toLocaleString()} Guard points sent by you to this user
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setProposalPreviewStep(false);
                  setActionModal(null);
                }}
                className="min-h-[38px] min-w-[38px] rounded-xl bg-[#070A10] border border-[#24364A] text-[#C7D0DA] flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {myMarriage ? (
              <div className="rounded-2xl bg-[#1B1030] border border-[#F5C451]/35 p-4 space-y-2 text-center">
                <p className="text-sm font-bold text-[#FCE3A1]">
                  You already have an active {myMarriage.marriage.status === 'ACTIVE' ? 'marriage' : 'engagement'}
                </p>
                <p className="text-xs text-[#E9D5FF]">
                  Partner: {myMarriage.partnerOne.uid === rivoUser?.uid ? myMarriage.partnerTwo.username : myMarriage.partnerOne.username}
                </p>
              </div>
            ) : outgoingProposals.length > 0 ? (
              <div className="space-y-3">
                <p className="text-xs font-semibold text-[#FBCFE8]">Pending Sent Proposal</p>
                {outgoingProposals.map((p) => (
                  <div
                    key={p.proposalId}
                    className="rounded-2xl bg-[#070A10] border border-[#F472B6]/35 p-4 flex items-center justify-between gap-3"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <RivoAvatar src={p.receiverAvatar} name={p.receiverName} size="md" />
                      <div className="min-w-0">
                        <p className="text-sm font-bold text-white truncate">{p.receiverName}</p>
                        <p className="text-xs text-[#91A1B5] truncate">Waiting for acceptance...</p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleRespondProposal(p.proposalId, 'CANCEL')}
                      className="min-h-[36px] px-3 rounded-xl bg-red-500/15 border border-red-500/35 text-xs font-semibold text-red-200 cursor-pointer"
                    >
                      Cancel
                    </button>
                  </div>
                ))}
              </div>
            ) : proposalPreviewStep && selectedCandidate ? (
              <form onSubmit={handleSendProposal} className="space-y-4">
                {(() => {
                  const chosenRing = unlockedRings.find((r) => r.ringId === proposalRingId) || null;
                  return (
                    <div className="rounded-2xl bg-gradient-to-b from-[#231036] to-[#0D0B1D] border border-pink-400/45 p-5 text-center space-y-4">
                      <p className="text-[10px] font-extrabold uppercase tracking-[0.18em] text-pink-200">
                        Proposal Preview
                      </p>
                      <div className="flex items-center justify-center gap-4">
                        <div className="flex flex-col items-center gap-1">
                          <RivoAvatar
                            src={rivoUser?.avatarUrl}
                            name={rivoUser?.username || 'You'}
                            size="md"
                          />
                          <span className="text-xs font-bold text-white max-w-[90px] truncate">
                            {rivoUser?.username}
                          </span>
                        </div>
                        {chosenRing && (
                          <div className="flex flex-col items-center gap-1">
                            <RingCollectionArtwork ring={chosenRing} size="sm" />
                            <span className="text-[10px] font-bold text-[#FDE68A]">
                              {chosenRing.name}
                            </span>
                          </div>
                        )}
                        <div className="flex flex-col items-center gap-1">
                          <RivoAvatar
                            src={selectedCandidate.avatarUrl}
                            name={selectedCandidate.username}
                            size="md"
                          />
                          <span className="text-xs font-bold text-white max-w-[90px] truncate">
                            {selectedCandidate.username}
                          </span>
                        </div>
                      </div>
                      <div className="rounded-xl bg-black/40 border border-pink-400/25 px-4 py-3">
                        <p className="text-xs italic text-white leading-relaxed">
                          “{proposalMessage.trim() || 'Will you marry me on RIVO?'}”
                        </p>
                      </div>
                      <p className="text-[11px] text-[#91A1B5]">
                        Your ring displays on both profiles only after {selectedCandidate.username} accepts.
                      </p>
                    </div>
                  );
                })()}
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setProposalPreviewStep(false)}
                    className="min-h-[42px] px-4 rounded-xl bg-[#070A10] border border-[#24364A] text-xs font-semibold text-[#C7D0DA] cursor-pointer"
                  >
                    Back to Edit
                  </button>
                  <button
                    type="submit"
                    disabled={proposalBusy}
                    className="min-h-[42px] px-5 rounded-xl bg-gradient-to-r from-[#EC4899] via-[#D946EF] to-[#F59E0B] text-white text-xs font-bold disabled:opacity-45 cursor-pointer"
                  >
                    {proposalBusy ? 'Sending...' : 'Confirm & Send Proposal'}
                  </button>
                </div>
              </form>
            ) : (
              <form onSubmit={handleSendProposal} className="space-y-4">
                <div className="relative">
                  <Search className="w-4 h-4 text-[#91A1B5] absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="search"
                    value={searchQ}
                    onChange={(e) => setSearchQ(e.target.value)}
                    placeholder="Search RIVO member by username or RIVO ID..."
                    className="w-full h-11 pl-10 pr-3.5 rounded-xl bg-[#070A10] border border-[#24364A] text-sm text-white focus:outline-none focus:border-[#F472B6]"
                  />
                </div>

                <div className="space-y-1.5 max-h-44 overflow-y-auto">
                  {candidates.length === 0 ? (
                    <p className="text-xs text-[#91A1B5] py-4 text-center">
                      No matching RIVO members found.
                    </p>
                  ) : (
                    candidates.slice(0, 15).map((u) => {
                      const active = selectedCandidate?.uid === u.uid;
                      return (
                        <button
                          key={u.uid}
                          type="button"
                          onClick={() => setSelectedCandidate(u)}
                          className={`w-full p-2.5 rounded-xl border flex items-center justify-between gap-3 text-left cursor-pointer ${
                            active
                              ? 'bg-[#F472B6]/15 border-[#F472B6]'
                              : 'bg-[#070A10] border-[#24364A] hover:border-[#F472B6]/45'
                          }`}
                        >
                          <div className="flex items-center gap-3 min-w-0 overflow-visible">
                            <RivoAvatar
                              src={u.avatarUrl}
                              name={u.username}
                              frameId={u.frameId}
                              vipLevel={hasActiveVip(u) ? getEffectiveVipLevel(u) : 0}
                              size="sm"
                              debugLogContext="Proposal Search"
                            />
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5 min-w-0">
                                <p className="text-xs font-semibold text-white truncate">
                                  {u.username}
                                </p>
                                {hasActiveVip(u) && getEffectiveVipLevel(u) > 0 && (
                                  <VipBadge level={getEffectiveVipLevel(u)} size={20} />
                                )}
                              </div>
                              <p className="text-[11px] font-mono-num text-[#91A1B5]">
                                {u.rivoId}
                              </p>
                            </div>
                          </div>
                          {active && <Check className="w-4 h-4 text-[#F472B6] shrink-0" />}
                        </button>
                      );
                    })
                  )}
                </div>

                {/* Real Backend Guard + Owned Ring Eligibility Meter */}
                {selectedCandidate && (
                  <div className="rounded-2xl bg-[#070A10] border border-[#24364A] p-4 space-y-2.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-white">
                        Your Personal Guard (Min 1,000 Required)
                      </span>
                      {eligibility && (
                        <span className="font-mono-num text-[#F5C451] font-bold">
                          {(eligibility.guardPoints ?? eligibility.eligibleGiftCoins).toLocaleString()} /{' '}
                          {(eligibility.requiredGuardPoints ?? eligibility.requiredGiftCoins).toLocaleString()} Guard
                        </span>
                      )}
                    </div>

                    {eligibilityLoading ? (
                      <div className="h-2 rounded-full bg-[#111A28] animate-pulse" />
                    ) : eligibility ? (
                      <>
                        <div className="h-2 rounded-full bg-[#111A28] overflow-hidden">
                          <div
                            className={`h-full rounded-full transition-all ${
                              eligibility.isEligible
                                ? 'bg-gradient-to-r from-emerald-400 to-[#F5C451]'
                                : 'bg-gradient-to-r from-[#EC4899] to-[#A855F7]'
                            }`}
                            style={{ width: `${eligibility.progressPct}%` }}
                          />
                        </div>
                        {eligibility.canPropose && unlockedRings.length > 0 ? (
                          <p className="text-xs text-emerald-300 font-medium">
                            Eligible to propose! Select your owned Wedding Ring and preview your vow.
                          </p>
                        ) : (
                          <div className="flex items-center justify-between gap-3">
                            <p className="text-xs text-amber-300">
                              {eligibility.blockReason ||
                                (unlockedRings.length === 0
                                  ? 'Purchase a Wedding Ring from the Ring Shop first.'
                                  : 'Requirements not met yet.')}
                            </p>
                            {!eligibility.isEligible && (
                              <button
                                type="button"
                                onClick={() => {
                                  setActionModal(null);
                                  onOpenUserProfile(selectedCandidate.uid);
                                }}
                                className="min-h-[34px] px-3 rounded-lg bg-[#087FFF] text-white text-[11px] font-semibold inline-flex items-center gap-1 shrink-0 cursor-pointer"
                              >
                                <Gift className="w-3.5 h-3.5" />
                                <span>Send Gift</span>
                              </button>
                            )}
                          </div>
                        )}
                      </>
                    ) : null}
                  </div>
                )}

                {/* Owned Ring Picker + Inline 32-Ring Shop */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs font-semibold text-[#C7D0DA]">
                      {showProposeRingShop
                        ? `Ring Shop (${ringCatalog.length} Rings)`
                        : `Select Owned Wedding Ring (${unlockedRings.length} Owned)`}
                    </p>
                    <button
                      type="button"
                      onClick={() => setShowProposeRingShop((v) => !v)}
                      className="text-[11px] font-bold text-[#F5C451] hover:underline cursor-pointer"
                    >
                      {showProposeRingShop
                        ? 'Back to Owned'
                        : `Browse ${ringCatalog.length}-Ring Shop`}
                    </button>
                  </div>
                  {showProposeRingShop ? (
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 max-h-60 overflow-y-auto pr-1">
                      {ringCatalog.map((ring) => {
                        const owned = ownedRingIds.includes(ring.ringId);
                        const buying = buyingRingId === ring.ringId;
                        return (
                          <div
                            key={ring.ringId}
                            className={`p-2 rounded-xl border flex flex-col items-center text-center gap-1 ${
                              owned
                                ? 'bg-emerald-500/10 border-emerald-400/40'
                                : 'bg-[#070A10] border-[#24364A]'
                            }`}
                          >
                            <div className="w-11 h-11 flex items-center justify-center">
                              <RingCollectionArtwork ring={ring} size="fluid" />
                            </div>
                            <span className="text-[10px] font-bold text-white line-clamp-1">
                              {ring.name}
                            </span>
                            <span className="text-[9px] font-mono-num text-[#F5C451]">
                              {ring.priceCoins.toLocaleString()} coins
                            </span>
                            <button
                              type="button"
                              disabled={buying}
                              onClick={() => {
                                if (owned) {
                                  setProposalRingId(ring.ringId);
                                  setShowProposeRingShop(false);
                                } else {
                                  void handleQuickPurchaseRing(ring);
                                }
                              }}
                              className={`w-full py-1 rounded-lg text-[10px] font-bold cursor-pointer ${
                                owned
                                  ? 'bg-emerald-500/25 text-emerald-200'
                                  : 'bg-gradient-to-r from-[#EC4899] to-[#F59E0B] text-white'
                              }`}
                            >
                              {owned ? 'Select' : buying ? 'Buying...' : 'Buy Ring'}
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  ) : unlockedRings.length === 0 ? (
                    <div className="rounded-xl bg-[#070A10] border border-amber-400/35 p-3.5 text-xs text-amber-200 space-y-2">
                      <p className="font-semibold">Purchase a Wedding Ring First</p>
                      <p className="text-[11px] text-[#91A1B5]">
                        Choose from {ringCatalog.length} luxury rings in the Ring Shop before proposing.
                      </p>
                      <button
                        type="button"
                        onClick={() => setShowProposeRingShop(true)}
                        className="min-h-[34px] px-3 rounded-lg bg-gradient-to-r from-[#EC4899] to-[#F59E0B] text-white text-[11px] font-bold cursor-pointer"
                      >
                        Open {ringCatalog.length}-Ring Shop
                      </button>
                    </div>
                  ) : (
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                      {unlockedRings.map((ring) => {
                        const active = proposalRingId === ring.ringId;
                        return (
                          <button
                            key={ring.ringId}
                            type="button"
                            onClick={() => setProposalRingId(ring.ringId)}
                            className={`p-2.5 rounded-xl border flex flex-col items-center text-center gap-1.5 cursor-pointer ${
                              active
                                ? 'bg-[#F5C451]/15 border-[#F5C451]'
                                : 'bg-[#070A10] border-[#24364A]'
                            }`}
                          >
                            <div className="w-12 h-12 flex items-center justify-center">
                              <RingCollectionArtwork ring={ring} size="fluid" />
                            </div>
                            <span className="text-[11px] font-semibold text-white line-clamp-1">
                              {ring.name}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>

                <div className="space-y-1">
                  <div className="flex items-center justify-between text-[11px] text-[#91A1B5]">
                    <span>Personal Proposal Message</span>
                    <span className="font-mono-num">{proposalMessage.length}/240</span>
                  </div>
                  <textarea
                    rows={2}
                    maxLength={240}
                    value={proposalMessage}
                    onChange={(e) => setProposalMessage(e.target.value)}
                    placeholder="Write your personal proposal message (optional)..."
                    className="w-full p-3 rounded-xl bg-[#070A10] border border-[#24364A] text-xs text-white resize-none focus:outline-none focus:border-[#F472B6]"
                  />
                </div>

                <div className="flex justify-end gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      setProposalPreviewStep(false);
                      setActionModal(null);
                    }}
                    className="min-h-[42px] px-4 rounded-xl bg-[#070A10] border border-[#24364A] text-xs font-semibold text-[#C7D0DA] cursor-pointer"
                  >
                    Close
                  </button>
                  <button
                    type="submit"
                    disabled={!eligibility?.canPropose || !proposalRingId || proposalBusy}
                    className="min-h-[42px] px-5 rounded-xl bg-gradient-to-r from-[#EC4899] via-[#D946EF] to-[#F59E0B] text-white text-xs font-bold disabled:opacity-45 cursor-pointer"
                  >
                    Preview Proposal
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}

      {/* ==================================================================== */}
      {/* MODAL 2: WEDDING SETUP & INVITATION PREVIEW                          */}
      {/* ==================================================================== */}
      {actionModal === 'WEDDING' && (
        <div
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setActionModal(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-xl rounded-[26px] bg-[#111A28] border border-[#F5C451]/45 p-5 sm:p-6 space-y-4 max-h-[90vh] overflow-y-auto shadow-2xl"
          >
            <div className="flex items-center justify-between gap-3">
              <div>
                <h3 className="font-display text-lg font-bold text-[#FCE3A1]">
                  Royal Wedding Setup
                </h3>
                <p className="text-xs text-[#91A1B5]">
                  Schedule your date, ring, romantic background, and dedicated Wedding Room
                </p>
              </div>
              <button
                type="button"
                onClick={() => setActionModal(null)}
                className="min-h-[38px] min-w-[38px] rounded-xl bg-[#070A10] border border-[#24364A] text-[#C7D0DA] flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {!myMarriage ? (
              <div className="rounded-2xl bg-[#070A10] border border-[#24364A] p-6 text-center space-y-3">
                <Crown className="w-8 h-8 text-[#F5C451] mx-auto" />
                <p className="text-sm font-bold text-white">No Accepted Proposal Yet</p>
                <p className="text-xs text-[#91A1B5]">
                  Send a marriage proposal and have your partner accept it first to unlock Wedding Setup.
                </p>
                <button
                  type="button"
                  onClick={() => setActionModal('PROPOSE')}
                  className="min-h-[40px] px-4 rounded-xl bg-gradient-to-r from-[#EC4899] to-[#F59E0B] text-white text-xs font-bold cursor-pointer"
                >
                  Open Propose
                </button>
              </div>
            ) : myMarriage.wedding &&
              (myMarriage.wedding.status === 'SCHEDULED' ||
                myMarriage.wedding.status === 'LIVE') ? (
              <div className="space-y-4">
                <div className="rounded-2xl bg-gradient-to-br from-[#2B1045] to-[#12091E] border border-[#F5C451]/45 p-5 text-center space-y-3">
                  <p className="text-xs font-semibold uppercase tracking-widest text-[#F5C451]">
                    Wedding Confirmed
                  </p>
                  <p className="font-display text-xl font-bold text-white">
                    {myMarriage.wedding.roomTitle}
                  </p>
                  <p className="text-xs font-mono-num text-[#FCE3A1]">
                    {myMarriage.wedding.weddingDate} at {myMarriage.wedding.weddingTime} ·{' '}
                    {myMarriage.wedding.guestSettings.accessMode === 'INVITE_ONLY'
                      ? 'Invite Only'
                      : 'Public Guests'}
                  </p>
                  <div className="flex flex-wrap justify-center gap-2 pt-2">
                    <button
                      type="button"
                      onClick={() => {
                        setActionModal(null);
                        onEnterWeddingRoom(myMarriage.wedding!.weddingId);
                      }}
                      className="min-h-[44px] px-5 rounded-xl bg-gradient-to-r from-[#D946EF] via-[#EC4899] to-[#F59E0B] text-white text-xs font-bold cursor-pointer"
                    >
                      Enter Wedding Room Now
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setActionModal(null);
                        onOpenCoupleHome();
                      }}
                      className="min-h-[44px] px-4 rounded-xl bg-white/10 border border-white/20 text-white text-xs font-semibold cursor-pointer"
                    >
                      Open Couple Home
                    </button>
                  </div>
                </div>
              </div>
            ) : (
              <form onSubmit={handleScheduleWedding} className="space-y-4">
                {/* Live Invitation Preview Card */}
                <div className="relative rounded-2xl overflow-hidden border border-[#F5C451]/45 p-4 text-center space-y-2">
                  {selectedBgPreview && (
                    <img
                      src={selectedBgPreview.imageUrl}
                      alt="Wedding preview"
                      className="absolute inset-0 w-full h-full object-cover opacity-45"
                    />
                  )}
                  <div className="absolute inset-0 bg-gradient-to-t from-[#0D0614]/95 via-[#180A26]/70 to-[#180A26]/55" />
                  <div className="relative z-10 space-y-2">
                    <p className="text-[10px] font-bold uppercase tracking-[0.22em] text-[#F5C451]">
                      Wedding Invitation Preview
                    </p>
                    <div className="flex items-center justify-center gap-3">
                      <RivoAvatar
                        src={myMarriage.partnerOne.avatarUrl}
                        name={myMarriage.partnerOne.username}
                        size="md"
                      />
                      {selectedRingPreview && (
                        <RingCollectionArtwork ring={selectedRingPreview} size="sm" />
                      )}
                      <RivoAvatar
                        src={myMarriage.partnerTwo.avatarUrl}
                        name={myMarriage.partnerTwo.username}
                        size="md"
                      />
                    </div>
                    <p className="text-sm font-bold text-white">
                      {myMarriage.partnerOne.username} &amp; {myMarriage.partnerTwo.username}
                    </p>
                    <p className="text-[11px] font-mono-num text-[#FCE3A1]">
                      {weddingDate} · {weddingTime} · {accessMode === 'INVITE_ONLY' ? 'Invite Only' : 'Open to All Guests'}
                    </p>
                  </div>
                </div>

                {/* Date & Time */}
                <div className="grid grid-cols-2 gap-3">
                  <label className="space-y-1 text-xs text-[#C7D0DA]">
                    <span>Wedding Date</span>
                    <input
                      type="date"
                      required
                      min={todayIso}
                      value={weddingDate}
                      onChange={(e) => setWeddingDate(e.target.value)}
                      className="w-full h-11 px-3 rounded-xl bg-[#070A10] border border-[#24364A] text-sm text-white"
                    />
                  </label>
                  <label className="space-y-1 text-xs text-[#C7D0DA]">
                    <span>Wedding Time</span>
                    <input
                      type="time"
                      required
                      value={weddingTime}
                      onChange={(e) => setWeddingTime(e.target.value)}
                      className="w-full h-11 px-3 rounded-xl bg-[#070A10] border border-[#24364A] text-sm text-white"
                    />
                  </label>
                </div>

                {/* Room Mode */}
                <div className="space-y-2">
                  <p className="text-xs font-semibold text-[#C7D0DA]">Wedding Room</p>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setRoomMode('CREATE_NEW')}
                      className={`min-h-[42px] px-3 rounded-xl border text-xs font-semibold cursor-pointer ${
                        roomMode === 'CREATE_NEW'
                          ? 'bg-[#F5C451]/15 border-[#F5C451] text-[#FCE3A1]'
                          : 'bg-[#070A10] border-[#24364A] text-[#91A1B5]'
                      }`}
                    >
                      Auto-Create Wedding Room
                    </button>
                    <button
                      type="button"
                      disabled={ownRooms.length === 0}
                      onClick={() => setRoomMode('EXISTING')}
                      className={`min-h-[42px] px-3 rounded-xl border text-xs font-semibold disabled:opacity-40 cursor-pointer ${
                        roomMode === 'EXISTING'
                          ? 'bg-[#F5C451]/15 border-[#F5C451] text-[#FCE3A1]'
                          : 'bg-[#070A10] border-[#24364A] text-[#91A1B5]'
                      }`}
                    >
                      Use Existing Room ({ownRooms.length})
                    </button>
                  </div>
                  {roomMode === 'CREATE_NEW' ? (
                    <input
                      type="text"
                      maxLength={64}
                      value={roomTitle}
                      onChange={(e) => setRoomTitle(e.target.value)}
                      placeholder="Wedding Room Title"
                      className="w-full h-10 px-3.5 rounded-xl bg-[#070A10] border border-[#24364A] text-xs text-white"
                    />
                  ) : (
                    <select
                      value={existingRoomId}
                      onChange={(e) => setExistingRoomId(e.target.value)}
                      className="w-full h-10 px-3 rounded-xl bg-[#070A10] border border-[#24364A] text-xs text-white"
                    >
                      {ownRooms.map((r) => (
                        <option key={r.id} value={r.id}>
                          {r.title} (#{r.roomCode})
                        </option>
                      ))}
                    </select>
                  )}
                </div>

                {/* Wedding Ring & Background */}
                <div className="space-y-2">
                  <p className="text-xs font-semibold text-[#C7D0DA]">Wedding Background Theme</p>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    {(config?.defaultBackgrounds || [])
                      .filter((b) => b.enabled)
                      .map((bg) => (
                        <button
                          key={bg.id}
                          type="button"
                          onClick={() => setWeddingBgId(bg.id)}
                          className={`relative h-16 rounded-xl overflow-hidden border text-left cursor-pointer ${
                            weddingBgId === bg.id
                              ? 'border-[#F5C451] ring-2 ring-[#F5C451]/50'
                              : 'border-[#24364A]'
                          }`}
                        >
                          <img
                            src={bg.imageUrl}
                            alt={bg.name}
                            className="w-full h-full object-cover"
                          />
                          <div className="absolute inset-0 bg-black/45 flex items-end p-1.5">
                            <span className="text-[10px] font-semibold text-white truncate">
                              {bg.name}
                            </span>
                          </div>
                        </button>
                      ))}
                  </div>
                </div>

                {/* Guest Access Settings */}
                <div className="grid sm:grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <p className="text-xs font-semibold text-[#C7D0DA]">Guest Access</p>
                    <div className="grid grid-cols-2 gap-2">
                      {(['PUBLIC', 'INVITE_ONLY'] as WeddingGuestAccessMode[]).map((m) => (
                        <button
                          key={m}
                          type="button"
                          onClick={() => setAccessMode(m)}
                          className={`min-h-[38px] rounded-xl border text-xs font-semibold cursor-pointer ${
                            accessMode === m
                              ? 'bg-[#EC4899]/20 border-[#F472B6] text-white'
                              : 'bg-[#070A10] border-[#24364A] text-[#91A1B5]'
                          }`}
                        >
                          {m === 'PUBLIC' ? 'Public' : 'Invite Only'}
                        </button>
                      ))}
                    </div>
                  </div>
                  <label className="flex items-center gap-2.5 text-xs text-[#C7D0DA] pt-5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={allowGuestGifts}
                      onChange={(e) => setAllowGuestGifts(e.target.checked)}
                    />
                    <span>Allow guests to send Wedding Blessing Gifts</span>
                  </label>
                </div>

                <textarea
                  rows={2}
                  maxLength={220}
                  value={invitationNote}
                  onChange={(e) => setInvitationNote(e.target.value)}
                  placeholder="Optional wedding invitation note for your guests..."
                  className="w-full p-3 rounded-xl bg-[#070A10] border border-[#24364A] text-xs text-white resize-none"
                />

                <div className="flex justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setActionModal(null)}
                    className="min-h-[42px] px-4 rounded-xl bg-[#070A10] border border-[#24364A] text-xs font-semibold text-[#C7D0DA] cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={weddingBusy}
                    className="min-h-[42px] px-5 rounded-xl bg-gradient-to-r from-[#D946EF] via-[#EC4899] to-[#F59E0B] text-white text-xs font-bold cursor-pointer"
                  >
                    {weddingBusy ? 'Confirming...' : 'Confirm Royal Wedding'}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}

      {/* ==================================================================== */}
      {/* MODAL 3: DIVORCE (OPTION A: MUTUAL FREE | OPTION B: UNILATERAL PAID) */}
      {/* ==================================================================== */}
      {actionModal === 'DIVORCE' && (
        <div
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setActionModal(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg rounded-[26px] bg-[#111A28] border border-red-500/35 p-5 sm:p-6 space-y-4 max-h-[88vh] overflow-y-auto shadow-2xl"
          >
            <div className="flex items-center justify-between gap-3">
              <div>
                <h3 className="font-display text-lg font-bold text-white">Divorce Options</h3>
                <p className="text-xs text-[#91A1B5]">
                  Past marriage records, gifts, and Love Point history remain archived after divorce.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setActionModal(null)}
                className="min-h-[38px] min-w-[38px] rounded-xl bg-[#070A10] border border-[#24364A] text-[#C7D0DA] flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {!myMarriage ? (
              <div className="rounded-2xl bg-[#070A10] border border-[#24364A] p-6 text-center space-y-2">
                <p className="text-sm font-semibold text-white">You are currently unmarried</p>
                <p className="text-xs text-[#91A1B5]">
                  {overview?.pastMarriagesCount
                    ? `You have ${overview.pastMarriagesCount} archived past marriage record(s) and are free to propose to a new eligible partner.`
                    : 'Only active couples can initiate a mutual or unilateral divorce.'}
                </p>
              </div>
            ) : (
              <div className="space-y-4">
                <textarea
                  rows={2}
                  maxLength={180}
                  value={divorceReason}
                  onChange={(e) => setDivorceReason(e.target.value)}
                  placeholder="Optional note or reason..."
                  className="w-full p-3 rounded-xl bg-[#070A10] border border-[#24364A] text-xs text-white resize-none"
                />

                {/* OPTION A: MUTUAL DIVORCE (FREE) */}
                <div className="rounded-2xl bg-[#070A10] border border-[#24364A] p-4 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <h4 className="text-sm font-bold text-white">Option A — Mutual Divorce</h4>
                    <span className="text-xs font-bold text-emerald-300">FREE · 0 Coins</span>
                  </div>
                  <p className="text-xs text-[#91A1B5]">
                    Sends a divorce request to your partner. Marriage ends with zero coin charge only if your partner accepts.
                  </p>
                  {myMarriage.pendingDivorce ? (
                    <div className="rounded-xl bg-amber-500/10 border border-amber-500/35 p-3 text-xs text-amber-200 flex items-center justify-between gap-2">
                      <span>
                        Pending mutual divorce requested by {myMarriage.pendingDivorce.requesterName}.
                      </span>
                      {myMarriage.pendingDivorce.partnerId === rivoUser?.uid && (
                        <div className="flex gap-1.5">
                          <button
                            type="button"
                            disabled={divorceBusy}
                            onClick={() =>
                              void handleRespondMutualDivorce(
                                myMarriage.pendingDivorce!.divorceId,
                                'ACCEPT'
                              )
                            }
                            className="px-2.5 py-1.5 rounded-lg bg-red-600 text-white font-bold cursor-pointer"
                          >
                            Accept
                          </button>
                          <button
                            type="button"
                            disabled={divorceBusy}
                            onClick={() =>
                              void handleRespondMutualDivorce(
                                myMarriage.pendingDivorce!.divorceId,
                                'REJECT'
                              )
                            }
                            className="px-2.5 py-1.5 rounded-lg bg-[#111A28] border border-[#24364A] text-white cursor-pointer"
                          >
                            Decline
                          </button>
                        </div>
                      )}
                    </div>
                  ) : confirmMutual ? (
                    <div className="flex items-center justify-between gap-2 pt-1">
                      <span className="text-xs text-amber-200">Send free mutual divorce request?</span>
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={() => setConfirmMutual(false)}
                          className="min-h-[36px] px-3 rounded-lg bg-[#111A28] border border-[#24364A] text-xs text-[#C7D0DA] cursor-pointer"
                        >
                          Back
                        </button>
                        <button
                          type="button"
                          disabled={divorceBusy}
                          onClick={() => void handleRequestMutualDivorce()}
                          className="min-h-[36px] px-3.5 rounded-lg bg-emerald-600 text-white text-xs font-bold cursor-pointer"
                        >
                          {divorceBusy ? 'Sending...' : 'Confirm Send'}
                        </button>
                      </div>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmMutual(true)}
                      className="w-full min-h-[42px] rounded-xl bg-[#111A28] hover:bg-[#162336] border border-emerald-500/40 text-emerald-300 text-xs font-bold cursor-pointer"
                    >
                      Send Mutual Divorce Request (Free)
                    </button>
                  )}
                </div>

                {/* OPTION B: UNILATERAL DIVORCE (PAID) */}
                <div className="rounded-2xl bg-red-950/25 border border-red-500/40 p-4 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <h4 className="text-sm font-bold text-red-200 flex items-center gap-1.5">
                      <AlertTriangle className="w-4 h-4 text-red-400" />
                      <span>Option B — Unilateral Divorce</span>
                    </h4>
                    <span className="inline-flex items-center gap-1 text-xs font-bold font-mono-num tabular-nums text-[#F5C542]">
                      <CoinIcon size="xs" />
                      <span>{(config?.unilateralDivorceFeeCoins ?? 1000).toLocaleString()} Coins</span>
                    </span>
                  </div>
                  <p className="text-xs text-red-200/85">
                    Partner approval is NOT required. Immediately deducts{' '}
                    <span className="font-bold text-white">
                      {(config?.unilateralDivorceFeeCoins ?? 1000).toLocaleString()} RIVO coins
                    </span>{' '}
                    from your wallet and ends the marriage for both partners.
                  </p>
                  <div className="flex items-center justify-between text-xs text-[#C7D0DA]">
                    <span>Your Wallet Balance:</span>
                    <span className="font-mono-num tabular-nums font-bold text-[#F5C542] inline-flex items-center gap-1">
                      <CoinIcon size="xs" />
                      <span>{(wallet?.balance ?? 0).toLocaleString()} coins</span>
                    </span>
                  </div>

                  {(wallet?.balance ?? 0) < (config?.unilateralDivorceFeeCoins ?? 1000) ? (
                    <div className="flex items-center justify-between gap-2 pt-1">
                      <span className="text-xs text-amber-300 flex items-center gap-1">
                        <Lock className="w-3.5 h-3.5" />
                        Insufficient coin balance
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setActionModal(null);
                          onOpenWallet();
                        }}
                        className="min-h-[36px] px-3 rounded-lg rivo-electric-gradient text-white text-xs font-bold cursor-pointer"
                      >
                        Buy Coins
                      </button>
                    </div>
                  ) : confirmUnilateral ? (
                    <div className="flex items-center justify-between gap-2 pt-1">
                      <span className="text-xs font-semibold text-red-200">
                        Deduct {(config?.unilateralDivorceFeeCoins ?? 1000).toLocaleString()} coins &amp; divorce now?
                      </span>
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={() => setConfirmUnilateral(false)}
                          className="min-h-[36px] px-3 rounded-lg bg-[#111A28] border border-[#24364A] text-xs text-[#C7D0DA] cursor-pointer"
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          disabled={divorceBusy}
                          onClick={() => void handleUnilateralDivorce()}
                          className="min-h-[36px] px-3.5 rounded-lg bg-red-600 hover:bg-red-500 text-white text-xs font-bold cursor-pointer"
                        >
                          {divorceBusy ? 'Processing...' : 'Confirm Divorce'}
                        </button>
                      </div>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmUnilateral(true)}
                      className="w-full min-h-[42px] rounded-xl bg-red-600/20 hover:bg-red-600/35 border border-red-500/50 text-red-200 text-xs font-bold cursor-pointer"
                    >
                      Proceed with Unilateral Divorce ({(config?.unilateralDivorceFeeCoins ?? 1000).toLocaleString()} Coins)
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ================================================================== */}
      {/* MODAL 4: RING SHOP SHORTCUT MODAL                                  */}
      {/* ================================================================== */}
      {actionModal === 'RING_SHOP' && (
        <div
          className="fixed inset-0 z-[72] bg-black/80 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setActionModal(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-lg rounded-t-[28px] sm:rounded-[28px] bg-[#160A24] border border-[#F5C451]/45 p-5 space-y-4 max-h-[85vh] overflow-y-auto shadow-2xl"
          >
            <div className="flex items-center justify-between gap-3">
              <div>
                <h3 className="font-display text-lg font-bold text-[#FCE3A1]">
                  Wedding Ring Shop
                </h3>
                <p className="text-xs text-[#E9D5FF]">
                  Balance: {(wallet?.balance ?? 0).toLocaleString()} RIVO Coins ·{' '}
                  {unlockedRings.length}/{ringCatalog.length} owned
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setActionModal(null);
                    onOpenWallet();
                  }}
                  className="min-h-[34px] px-3 rounded-xl bg-amber-500/20 border border-amber-400/45 text-[11px] font-bold text-[#FCE3A1] cursor-pointer whitespace-nowrap"
                >
                  Recharge
                </button>
                <button
                  type="button"
                  onClick={() => setActionModal(null)}
                  aria-label="Close Ring Shop"
                  className="w-9 h-9 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center text-white cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              {ringCatalog.map((ring) => {
                const owned = ownedRingIds.includes(ring.ringId);
                const equipped = myMarriage?.ring.ringId === ring.ringId;
                const busy = buyingRingId === ring.ringId || equippingRingId === ring.ringId;
                return (
                  <div
                    key={ring.ringId}
                    className={`rounded-2xl p-3 border flex flex-col items-center text-center gap-2 ${
                      owned
                        ? 'bg-[#26123E]/70 border-[#F5C451]/45'
                        : 'bg-black/35 border-white/10'
                    }`}
                  >
                    <RingCollectionArtwork ring={ring} size="sm" animate={false} />
                    <div className="min-w-0 w-full">
                      <p className="text-xs font-bold text-white truncate">{ring.name}</p>
                      <p className="text-[10px] text-[#C7D0DA] line-clamp-1">
                        {ring.description || 'Royal RIVO Ring'}
                      </p>
                    </div>
                    {owned ? (
                      myMarriage ? (
                        <button
                          type="button"
                          disabled={equipped || busy}
                          onClick={() => void handleEquipRing(ring.ringId)}
                          className={`w-full min-h-[34px] rounded-xl text-[11px] font-bold cursor-pointer ${
                            equipped
                              ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/40'
                              : 'bg-white/15 hover:bg-white/25 text-white'
                          }`}
                        >
                          {equipped ? 'Equipped' : busy ? 'Equipping...' : 'Wear Ring'}
                        </button>
                      ) : (
                        <span className="w-full min-h-[34px] rounded-xl bg-emerald-500/15 border border-emerald-400/35 text-emerald-300 text-[11px] font-bold inline-flex items-center justify-center gap-1">
                          <Check className="w-3.5 h-3.5" />
                          Owned
                        </span>
                      )
                    ) : (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleQuickPurchaseRing(ring)}
                        className="w-full min-h-[34px] rounded-xl bg-gradient-to-r from-[#EC4899] to-[#F59E0B] text-white text-[11px] font-bold inline-flex items-center justify-center gap-1 cursor-pointer disabled:opacity-50"
                      >
                        <CoinIcon size="xs" />
                        <span>{busy ? 'Buying...' : ring.priceCoins.toLocaleString()}</span>
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
