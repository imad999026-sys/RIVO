import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Award,
  Ban,
  Check,
  CheckCircle2,
  ChevronRight,
  Clock,
  Crown,
  Flag,
  Flame,
  Gift,
  HeartHandshake,
  Lock,
  LogOut,
  Megaphone,
  MessageSquare,
  Mic,
  Newspaper,
  Plus,
  Search,
  Send,
  Settings,
  Share2,
  Shield,
  ShieldCheck,
  Sparkles,
  Trophy,
  Upload,
  UserCheck,
  UserMinus,
  UserPlus,
  Users,
  VolumeX,
  X,
} from 'lucide-react';
import { apiRequest, createIdempotencyKey, rivoSocket } from '../lib/api';
import { prepareUploadImageDataUrl } from '../lib/imageUploadHelper';
import { useAuth } from '../context/AuthContext';
import {
  FAMILY_CONFIG,
  FAMILY_COUNTRY_TAGS,
  FAMILY_EMBLEM_PRESETS,
  FAMILY_TAG_TIERS,
  getFamilyLevelConfig,
  getFamilyTagTierConfig,
  resolveEffectiveFamilyTagTier,
  type FamilyJoinMode,
} from '../config/familyConfig';
import { resolveUserLevelProgress } from '../config/levelConfig';
import {
  EMOTE_COOLDOWN_MS,
  encodeEmoteMessage,
  getEmoteById,
  parseEmoteMessage,
} from '../config/emotesConfig';
import type {
  FamilyChatMessageRecord,
  FamilyDetailResponse,
  FamilyHubListItem,
  FamilyMemberDetailView,
  GiftItem,
} from '../types/rivo';
import { FamilyEmblemArt, FamilyProfileTag } from './FamilyEmblemArt';
import { AvatarWithFrame } from './AvatarWithFrame';
import { CoinIcon } from './CoinIcon';
import { ChatEmoteBubble, EmotePickerPanel, EmoteTriggerButton } from './EmoteSystem';
import { showGlobalToast } from './ToastAndErrorBoundary';
import { ChatBubbleMessage } from './ChatBubbleMessage';
import { useShowChatBubblesSetting } from '../lib/chatBubbleCache';

type FamilyPageTab = 'PROFILE' | 'TASKS' | 'MEMBERS' | 'NEWS' | 'MANAGE';

interface FamilyHubResponse {
  myFamily: FamilyHubListItem | null;
  families: FamilyHubListItem[];
  creationFeeCoins: number;
  minCreateUserLevel: number;
  pendingApplicationsCount: number;
  leaveCooldownUntilMs: number | null;
}

export interface FamilySystemHubProps {
  initialFamilyId?: string | null;
  onClearInitialFamilyId?: () => void;
  onOpenUserProfile: (uid: string) => void;
  onOpenWallet: () => void;
  onOpenRankings?: () => void;
  onOpenGames?: () => void;
  onJoinRoom?: (roomId: string) => void;
}

function formatCompactCount(n: number): string {
  const safe = Math.max(0, Math.floor(Number(n) || 0));
  if (safe >= 1_000_000) return `${(safe / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`;
  if (safe >= 10_000) return `${(safe / 1_000).toFixed(1).replace(/\.0$/, '')}K`;
  return safe.toLocaleString();
}

function formatCooldownRemaining(untilMs: number): string {
  const leftMs = Math.max(0, untilMs - Date.now());
  const totalMinutes = Math.ceil(leftMs / 60_000);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours > 0) return `${hours}h ${minutes}m`;
  return `${minutes}m`;
}

function formatRelativeTime(iso: string): string {
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return '';
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return 'Just now';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86_400) return `${Math.floor(diffSec / 3600)}h ago`;
  return `${Math.floor(diffSec / 86_400)}d ago`;
}

export function FamilySystemHub({
  initialFamilyId,
  onClearInitialFamilyId,
  onOpenUserProfile,
  onOpenWallet,
  onOpenRankings,
  onOpenGames,
  onJoinRoom,
}: FamilySystemHubProps) {
  const { rivoUser, wallet, refreshAccount } = useAuth();

  // Hub state
  const [hub, setHub] = useState<FamilyHubResponse | null>(null);
  const [hubLoading, setHubLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [hubError, setHubError] = useState<string | null>(null);

  // Selected Family Page + Group Chat state
  const [selectedFamilyId, setSelectedFamilyId] = useState<string | null>(null);
  const [detail, setDetail] = useState<FamilyDetailResponse | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [pageTab, setPageTab] = useState<FamilyPageTab>('PROFILE');
  const [newsSubTab, setNewsSubTab] = useState<'FAMILY' | 'WORLD'>('FAMILY');
  const [memberSearch, setMemberSearch] = useState('');
  const [chatOpen, setChatOpen] = useState(false);
  const [showChatBubbles] = useShowChatBubblesSetting();

  // Apply confirmation dialog
  const [applyTarget, setApplyTarget] = useState<{
    id: string;
    name: string;
    canDirectJoin: boolean;
    joinMode: FamilyJoinMode;
    requiredCharm: number;
  } | null>(null);
  const [applyNote, setApplyNote] = useState('');
  const [submittingJoin, setSubmittingJoin] = useState(false);

  // Create Family modal
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [createName, setCreateName] = useState('');
  const [createEmblemId, setCreateEmblemId] = useState<string>(FAMILY_EMBLEM_PRESETS[0].id);
  const [createCustomEmblemUrl, setCreateCustomEmblemUrl] = useState('');
  const [createSlogan, setCreateSlogan] = useState('');
  const [createIntro, setCreateIntro] = useState('');
  const [createJoinMode, setCreateJoinMode] = useState<FamilyJoinMode>('APPROVAL');
  const [createRequiredCharm, setCreateRequiredCharm] = useState('1000');
  const [createCountryTag, setCreateCountryTag] = useState('IN');
  const [creatingFamily, setCreatingFamily] = useState(false);

  // Donate modal
  const [showDonateModal, setShowDonateModal] = useState(false);
  const [donateAmount, setDonateAmount] = useState<number>(100);
  const [customDonateInput, setCustomDonateInput] = useState('');
  const [donating, setDonating] = useState(false);

  // Report modal
  const [showReportModal, setShowReportModal] = useState(false);
  const [reportReason, setReportReason] = useState('Harassment or abusive language');
  const [reportDetails, setReportDetails] = useState('');
  const [reporting, setReporting] = useState(false);

  // Leave / Disband confirmations
  const [showLeaveConfirm, setShowLeaveConfirm] = useState(false);
  const [leavingFamily, setLeavingFamily] = useState(false);
  const [disbandConfirmName, setDisbandConfirmName] = useState('');
  const [disbanding, setDisbanding] = useState(false);

  // Manage forms state
  const [editName, setEditName] = useState('');
  const [editEmblemId, setEditEmblemId] = useState<string>(FAMILY_EMBLEM_PRESETS[0].id);
  const [editEmblemUrl, setEditEmblemUrl] = useState('');
  const [editSlogan, setEditSlogan] = useState('');
  const [editIntro, setEditIntro] = useState('');
  const [editCountryTag, setEditCountryTag] = useState('GLOBAL');
  const [editSelectedTagTier, setEditSelectedTagTier] = useState<number>(1);
  const [editCustomTagLabel, setEditCustomTagLabel] = useState('');
  const [editAnnouncement, setEditAnnouncement] = useState('');
  const [editJoinMode, setEditJoinMode] = useState<FamilyJoinMode>('APPROVAL');
  const [editFreeJoin, setEditFreeJoin] = useState(false);
  const [editRequiredCharm, setEditRequiredCharm] = useState('0');
  const [transferTargetUid, setTransferTargetUid] = useState('');
  const [savingManage, setSavingManage] = useState(false);
  const [uploadingCreateEmblem, setUploadingCreateEmblem] = useState(false);
  const [uploadingEditEmblem, setUploadingEditEmblem] = useState(false);
  const createEmblemFileInputRef = useRef<HTMLInputElement | null>(null);
  const editEmblemFileInputRef = useRef<HTMLInputElement | null>(null);
  const [memberActionTarget, setMemberActionTarget] = useState<FamilyMemberDetailView | null>(null);

  // Family Group Chat state
  const [chatInput, setChatInput] = useState('');
  const [sendingChat, setSendingChat] = useState(false);
  const [showChatEmotes, setShowChatEmotes] = useState(false);
  const [lastEmoteAt, setLastEmoteAt] = useState(0);
  const [showGiftDrawer, setShowGiftDrawer] = useState(false);
  const [giftCatalog, setGiftCatalog] = useState<GiftItem[]>([]);
  const [selectedGiftId, setSelectedGiftId] = useState('');
  const [selectedGiftRecipientUid, setSelectedGiftRecipientUid] = useState('');
  const [selectedGiftQty, setSelectedGiftQty] = useState(1);
  const [sendingGift, setSendingGift] = useState(false);
  const [openingVoiceRoom, setOpeningVoiceRoom] = useState(false);
  const [claimingChestId, setClaimingChestId] = useState<string | null>(null);
  const chatScrollRef = useRef<HTMLDivElement | null>(null);

  const viewerLevel = useMemo(() => {
    if (!rivoUser) return 1;
    return resolveUserLevelProgress(rivoUser).level;
  }, [rivoUser]);

  // --------------------------------------------------------------------------
  // DATA FETCHERS
  // --------------------------------------------------------------------------
  const loadHub = useCallback(
    async (queryText: string = searchQuery) => {
      if (!rivoUser?.uid) return;
      setHubError(null);
      try {
        const qs = queryText.trim() ? `?q=${encodeURIComponent(queryText.trim())}` : '';
        const res = await apiRequest<FamilyHubResponse>(`/api/families${qs}`);
        setHub(res);
      } catch (err: any) {
        setHubError(err?.message || 'Unable to load RIVO Families.');
      } finally {
        setHubLoading(false);
      }
    },
    [rivoUser?.uid, searchQuery]
  );

  const loadFamilyDetail = useCallback(
    async (familyId: string, opts?: { silent?: boolean }) => {
      if (!rivoUser?.uid || !familyId) return;
      if (!opts?.silent) setDetailLoading(true);
      try {
        const res = await apiRequest<FamilyDetailResponse>(
          `/api/families/${encodeURIComponent(familyId)}`,
          { suppressDebugLogOn404: true }
        );
        setDetail(res);
        // Hydrate Manage tab inputs when switching to a new family
        setEditName(res.family.name);
        setEditEmblemId(res.family.emblemId || FAMILY_EMBLEM_PRESETS[0].id);
        setEditEmblemUrl(res.family.emblemImageUrl || '');
        setEditSlogan(res.family.slogan || '');
        setEditIntro(res.family.introduction || '');
        setEditCountryTag(res.family.countryTag || 'GLOBAL');
        setEditSelectedTagTier(
          resolveEffectiveFamilyTagTier(res.family.level || 1, res.family.selectedTagTier ?? res.family.tagTier)
        );
        setEditCustomTagLabel(res.family.customTagLabel || '');
        setEditAnnouncement(res.family.announcement || '');
        setEditJoinMode(res.family.joinMode);
        setEditFreeJoin(res.family.freeJoin);
        setEditRequiredCharm(String(res.family.requiredCharm || 0));
      } catch (err: any) {
        showGlobalToast('info', err?.message || 'This family is no longer available.');
        setSelectedFamilyId(null);
        setDetail(null);
        setChatOpen(false);
        void loadHub();
      } finally {
        if (!opts?.silent) setDetailLoading(false);
      }
    },
    [rivoUser?.uid, loadHub]
  );

  // Handle deep-link initialFamilyId (from profile tag or Ranking > Family)
  useEffect(() => {
    if (initialFamilyId) {
      setSelectedFamilyId(initialFamilyId);
      setPageTab('PROFILE');
      setChatOpen(false);
      onClearInitialFamilyId?.();
    }
  }, [initialFamilyId, onClearInitialFamilyId]);

  // Initial & debounced Hub search
  useEffect(() => {
    if (!rivoUser?.uid) return;
    const t = window.setTimeout(() => {
      void loadHub(searchQuery);
    }, 180);
    return () => window.clearTimeout(t);
  }, [rivoUser?.uid, searchQuery, loadHub]);

  // Load selected family detail
  useEffect(() => {
    if (!selectedFamilyId) {
      setDetail(null);
      return;
    }
    void loadFamilyDetail(selectedFamilyId);
  }, [selectedFamilyId, loadFamilyDetail]);

  // Real-time WebSocket updates for Family Chat, Applications, and Family state
  useEffect(() => {
    if (!rivoUser?.uid) return;
    const unsub = rivoSocket.subscribe((msg: any) => {
      if (msg?.type === 'family:chat_message' && msg.familyId && msg.message) {
        if (selectedFamilyId && msg.familyId === selectedFamilyId) {
          setDetail((prev) => {
            if (!prev || prev.family.id !== msg.familyId) return prev;
            if (prev.chatMessages.some((m) => m.id === msg.message.id)) return prev;
            return {
              ...prev,
              chatMessages: [...prev.chatMessages, msg.message as FamilyChatMessageRecord].slice(-120),
            };
          });
        }
      } else if (msg?.type === 'family:updated') {
        void loadHub();
        if (selectedFamilyId && (!msg.familyId || msg.familyId === selectedFamilyId)) {
          void loadFamilyDetail(selectedFamilyId, { silent: true });
        }
      } else if (msg?.type === 'family:application') {
        showGlobalToast(
          'info',
          `New application for ${msg.familyName || 'your family'} from ${msg.application?.username || 'a user'}.`
        );
        if (selectedFamilyId && msg.familyId === selectedFamilyId) {
          void loadFamilyDetail(selectedFamilyId, { silent: true });
        }
      } else if (msg?.type === 'family:application_reviewed') {
        const approved = msg.decision === 'APPROVE';
        showGlobalToast(
          approved ? 'success' : 'info',
          approved
            ? `Your application to ${msg.familyName} was approved!`
            : `Your application to ${msg.familyName} was declined.`
        );
        void loadHub();
        void refreshAccount();
        if (selectedFamilyId && msg.familyId === selectedFamilyId) {
          void loadFamilyDetail(selectedFamilyId, { silent: true });
        }
      }
    });
    return unsub;
  }, [rivoUser?.uid, selectedFamilyId, loadHub, loadFamilyDetail, refreshAccount]);

  // Scroll chat to bottom when opening or receiving messages
  useEffect(() => {
    if (chatOpen && chatScrollRef.current) {
      chatScrollRef.current.scrollTop = chatScrollRef.current.scrollHeight;
    }
  }, [chatOpen, detail?.chatMessages.length]);

  // Load approved gifts when opening Family Chat Gift Drawer
  useEffect(() => {
    if (!showGiftDrawer || giftCatalog.length > 0) return;
    apiRequest<{ gifts: GiftItem[] }>('/api/gifts')
      .then((res) => {
        const list = (res.gifts || []).filter((g) => g.isActive !== false);
        setGiftCatalog(list);
        if (list.length > 0 && !selectedGiftId) {
          setSelectedGiftId(list[0].id);
        }
      })
      .catch(() => {});
  }, [showGiftDrawer, giftCatalog.length, selectedGiftId]);

  // Default gift recipient to first other family member when opening Gift Drawer
  useEffect(() => {
    if (!showGiftDrawer || !detail || !rivoUser) return;
    const otherMembers = detail.members.filter((m) => m.uid !== rivoUser.uid);
    if (otherMembers.length > 0 && !otherMembers.some((m) => m.uid === selectedGiftRecipientUid)) {
      setSelectedGiftRecipientUid(otherMembers[0].uid);
    }
  }, [showGiftDrawer, detail, rivoUser, selectedGiftRecipientUid]);

  // --------------------------------------------------------------------------
  // HANDLERS
  // --------------------------------------------------------------------------
  const handleCreateFamily = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rivoUser || creatingFamily) return;
    setCreatingFamily(true);
    try {
      const res = await apiRequest<{ family: { id: string; name: string } }>('/api/families/create', {
        method: 'POST',
        idempotencyKey: createIdempotencyKey('family_create'),
        body: {
          name: createName.trim(),
          emblemId: createEmblemId,
          emblemImageUrl: createCustomEmblemUrl.trim() || null,
          slogan: createSlogan.trim(),
          introduction: createIntro.trim(),
          joinMode: createJoinMode,
          requiredCharm: createJoinMode === 'CHARM' ? Math.max(0, Number(createRequiredCharm) || 0) : 0,
          countryTag: createCountryTag,
        },
      });
      showGlobalToast('success', `${res.family.name} created! You are the Family Owner.`);
      setShowCreateModal(false);
      setCreateName('');
      setCreateCustomEmblemUrl('');
      setCreateSlogan('');
      setCreateIntro('');
      await Promise.all([refreshAccount(), loadHub()]);
      setSelectedFamilyId(res.family.id);
      setPageTab('PROFILE');
    } catch (err: any) {
      showGlobalToast('error', err?.message || 'Could not create family.');
    } finally {
      setCreatingFamily(false);
    }
  };

  const handleJoinOrApplyClick = (item: {
    id: string;
    name: string;
    canDirectJoin: boolean;
    joinMode: FamilyJoinMode;
    requiredCharm: number;
  }) => {
    if (item.canDirectJoin) {
      void submitJoinOrApply(item.id, '');
      return;
    }
    setApplyNote('');
    setApplyTarget(item);
  };

  const submitJoinOrApply = async (familyId: string, note: string) => {
    if (submittingJoin) return;
    setSubmittingJoin(true);
    try {
      const res = await apiRequest<{ status: 'JOINED' | 'APPLIED'; family: { id: string; name: string } }>(
        `/api/families/${encodeURIComponent(familyId)}/join`,
        {
          method: 'POST',
          body: { note: note.trim() },
        }
      );
      setApplyTarget(null);
      if (res.status === 'JOINED') {
        showGlobalToast('success', `Welcome to ${res.family.name}!`);
        await Promise.all([refreshAccount(), loadHub()]);
        setSelectedFamilyId(res.family.id);
        setPageTab('PROFILE');
      } else {
        showGlobalToast('success', `Application sent to ${res.family.name} admins.`);
        await loadHub();
        if (selectedFamilyId === familyId) {
          await loadFamilyDetail(familyId, { silent: true });
        }
      }
    } catch (err: any) {
      showGlobalToast('error', err?.message || 'Could not process request.');
    } finally {
      setSubmittingJoin(false);
    }
  };

  const handleDonate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detail || donating) return;
    const finalAmount = customDonateInput.trim()
      ? Math.floor(Number(customDonateInput))
      : donateAmount;
    if (!Number.isFinite(finalAmount) || finalAmount < 10) {
      showGlobalToast('error', 'Enter a valid amount of at least 10 RIVO Coins.');
      return;
    }
    setDonating(true);
    try {
      const res = await apiRequest<{ activenessGained: number }>(
        `/api/families/${encodeURIComponent(detail.family.id)}/donate`,
        {
          method: 'POST',
          idempotencyKey: createIdempotencyKey('family_donate'),
          body: { amountCoins: finalAmount },
        }
      );
      showGlobalToast(
        'success',
        `Donated ${finalAmount.toLocaleString()} RIVO Coins (+${res.activenessGained} activeness)!`
      );
      setShowDonateModal(false);
      setCustomDonateInput('');
      await Promise.all([
        refreshAccount(),
        loadFamilyDetail(detail.family.id, { silent: true }),
        loadHub(),
      ]);
    } catch (err: any) {
      showGlobalToast('error', err?.message || 'Donation failed.');
    } finally {
      setDonating(false);
    }
  };

  const handleClaimChest = async (chestId: string) => {
    if (!detail || claimingChestId) return;
    setClaimingChestId(chestId);
    try {
      const res = await apiRequest<{ rewardCoins: number }>(
        `/api/families/${encodeURIComponent(detail.family.id)}/chests/${encodeURIComponent(chestId)}/claim`,
        { method: 'POST' }
      );
      showGlobalToast('success', `Chest opened! +${res.rewardCoins} RIVO Coins added to your wallet.`);
      await Promise.all([refreshAccount(), loadFamilyDetail(detail.family.id, { silent: true })]);
    } catch (err: any) {
      showGlobalToast('error', err?.message || 'Unable to claim chest.');
    } finally {
      setClaimingChestId(null);
    }
  };

  const handleOpenFamilyVoiceRoom = async () => {
    if (!detail || openingVoiceRoom) return;
    setOpeningVoiceRoom(true);
    try {
      const res = await apiRequest<{ roomId: string }>(
        `/api/families/${encodeURIComponent(detail.family.id)}/voice-room`,
        { method: 'POST' }
      );
      if (res.roomId && onJoinRoom) {
        onJoinRoom(res.roomId);
      }
    } catch (err: any) {
      showGlobalToast('error', err?.message || 'Could not open family voice room.');
    } finally {
      setOpeningVoiceRoom(false);
    }
  };

  const handleTaskGo = async (
    action: 'CHAT_GIFT' | 'CHAT' | 'VOICE_ROOM' | 'GAMES' | 'DONATE' | 'INVITE'
  ) => {
    if (!detail) return;
    if (!detail.viewer.isMember) {
      showGlobalToast('info', 'Join this family to complete family tasks.');
      return;
    }
    if (action === 'CHAT') {
      setChatOpen(true);
      setShowGiftDrawer(false);
    } else if (action === 'CHAT_GIFT') {
      setChatOpen(true);
      setShowGiftDrawer(true);
    } else if (action === 'VOICE_ROOM') {
      await handleOpenFamilyVoiceRoom();
    } else if (action === 'GAMES') {
      onOpenGames?.();
    } else if (action === 'DONATE') {
      setShowDonateModal(true);
    } else if (action === 'INVITE') {
      const inviteText = `Join my RIVO Family "${detail.family.name}" (ID: ${detail.family.numericId}) on RIVO!`;
      try {
        if (navigator.clipboard?.writeText) {
          await navigator.clipboard.writeText(inviteText);
        }
      } catch {
        // Clipboard unavailable in restricted webview
      }
      try {
        await apiRequest(`/api/families/${encodeURIComponent(detail.family.id)}/tasks/invite-shared`, {
          method: 'POST',
        });
        showGlobalToast('success', 'Family invite copied! Daily Invite task updated.');
        await loadFamilyDetail(detail.family.id, { silent: true });
      } catch (err: any) {
        showGlobalToast('error', err?.message || 'Could not record invite task.');
      }
    }
  };

  const handleSendChat = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detail || !chatInput.trim() || sendingChat) return;
    const content = chatInput.trim();
    setChatInput('');
    setSendingChat(true);
    try {
      const res = await apiRequest<{ message: FamilyChatMessageRecord }>(
        `/api/families/${encodeURIComponent(detail.family.id)}/chat`,
        {
          method: 'POST',
          body: { content, kind: 'TEXT' },
        }
      );
      setDetail((prev) => {
        if (!prev || prev.chatMessages.some((m) => m.id === res.message.id)) return prev;
        return { ...prev, chatMessages: [...prev.chatMessages, res.message].slice(-120) };
      });
    } catch (err: any) {
      setChatInput(content);
      showGlobalToast('error', err?.message || 'Could not send message.');
    } finally {
      setSendingChat(false);
    }
  };

  const handleSendChatEmote = async (emoteId: string) => {
    if (!detail) return;
    const now = Date.now();
    if (now - lastEmoteAt < EMOTE_COOLDOWN_MS) return;
    const emote = getEmoteById(emoteId);
    if (!emote) return;
    setLastEmoteAt(now);
    setShowChatEmotes(false);
    try {
      let rollResult = null;
      if (emote.rollKind) {
        const roll = await apiRequest<{ result: any }>('/api/emotes/roll', {
          method: 'POST',
          body: { emoteId: emote.id },
        }).catch(() => ({ result: null }));
        rollResult = roll.result || null;
      }
      const res = await apiRequest<{ message: FamilyChatMessageRecord }>(
        `/api/families/${encodeURIComponent(detail.family.id)}/chat`,
        {
          method: 'POST',
          body: { content: encodeEmoteMessage(emote.id, rollResult), kind: 'EMOTE' },
        }
      );
      setDetail((prev) => {
        if (!prev || prev.chatMessages.some((m) => m.id === res.message.id)) return prev;
        return { ...prev, chatMessages: [...prev.chatMessages, res.message].slice(-120) };
      });
    } catch (err: any) {
      showGlobalToast('error', err?.message || 'Could not send emote.');
    }
  };

  const handleSendGroupGift = async () => {
    if (!detail || !selectedGiftId || !selectedGiftRecipientUid || sendingGift) return;
    setSendingGift(true);
    try {
      const res = await apiRequest<{ message: FamilyChatMessageRecord; giftName: string }>(
        `/api/families/${encodeURIComponent(detail.family.id)}/chat/gift`,
        {
          method: 'POST',
          idempotencyKey: createIdempotencyKey('family_gift'),
          body: {
            giftId: selectedGiftId,
            recipientUid: selectedGiftRecipientUid,
            quantity: selectedGiftQty,
          },
        }
      );
      showGlobalToast('success', `Sent ${selectedGiftQty}× ${res.giftName} in Family Chat!`);
      setShowGiftDrawer(false);
      await Promise.all([refreshAccount(), loadFamilyDetail(detail.family.id, { silent: true })]);
    } catch (err: any) {
      showGlobalToast('error', err?.message || 'Could not send gift.');
    } finally {
      setSendingGift(false);
    }
  };

  const handleReviewApplication = async (appId: string, decision: 'APPROVE' | 'REJECT') => {
    if (!detail) return;
    try {
      await apiRequest(
        `/api/families/${encodeURIComponent(detail.family.id)}/applications/${encodeURIComponent(appId)}`,
        {
          method: 'POST',
          body: { decision },
        }
      );
      showGlobalToast(
        'success',
        decision === 'APPROVE' ? 'Applicant approved and added to the family.' : 'Application rejected.'
      );
      await Promise.all([loadFamilyDetail(detail.family.id, { silent: true }), loadHub()]);
    } catch (err: any) {
      showGlobalToast('error', err?.message || 'Could not review application.');
    }
  };

  const handleUploadFamilyEmblemFile = async (
    file: File | undefined,
    mode: 'create' | 'edit'
  ) => {
    if (!file) return;
    if (mode === 'create') setUploadingCreateEmblem(true);
    else setUploadingEditEmblem(true);
    try {
      const imageDataUrl = await prepareUploadImageDataUrl(file, { maxDimension: 512 });
      const res = await apiRequest<{ url: string }>('/api/families/emblem/upload', {
        method: 'POST',
        body: { imageDataUrl },
      });
      if (mode === 'create') {
        setCreateCustomEmblemUrl(res.url);
      } else {
        setEditEmblemUrl(res.url);
      }
      showGlobalToast('success', 'Custom emblem uploaded and verified.');
    } catch (err: any) {
      showGlobalToast('error', err?.message || 'Could not upload emblem image.');
    } finally {
      if (mode === 'create') setUploadingCreateEmblem(false);
      else setUploadingEditEmblem(false);
    }
  };

  const handleSaveFamilyInfo = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detail || savingManage) return;
    setSavingManage(true);
    try {
      const body: Record<string, any> = {
        emblemId: editEmblemId,
        emblemImageUrl: editEmblemUrl.trim() || null,
        slogan: editSlogan.trim(),
        introduction: editIntro.trim(),
        countryTag: editCountryTag,
        selectedTagTier: editSelectedTagTier,
        customTagLabel: editCustomTagLabel.trim() || '',
      };
      if (detail.viewer.role === 'OWNER' && editName.trim() && editName.trim() !== detail.family.name) {
        body.name = editName.trim();
      }
      await apiRequest(`/api/families/${encodeURIComponent(detail.family.id)}/info`, {
        method: 'PATCH',
        body,
      });
      showGlobalToast('success', 'Family profile saved.');
      await Promise.all([loadFamilyDetail(detail.family.id, { silent: true }), loadHub()]);
    } catch (err: any) {
      showGlobalToast('error', err?.message || 'Could not update family profile.');
    } finally {
      setSavingManage(false);
    }
  };

  const handleSaveAnnouncement = async () => {
    if (!detail || savingManage) return;
    setSavingManage(true);
    try {
      await apiRequest(`/api/families/${encodeURIComponent(detail.family.id)}/announcement`, {
        method: 'PATCH',
        body: { announcement: editAnnouncement.trim() },
      });
      showGlobalToast('success', 'Pinned announcement updated.');
      await loadFamilyDetail(detail.family.id, { silent: true });
    } catch (err: any) {
      showGlobalToast('error', err?.message || 'Could not update announcement.');
    } finally {
      setSavingManage(false);
    }
  };

  const handleSaveAppSettings = async () => {
    if (!detail || savingManage) return;
    setSavingManage(true);
    try {
      await apiRequest(`/api/families/${encodeURIComponent(detail.family.id)}/settings`, {
        method: 'PATCH',
        body: {
          joinMode: editJoinMode,
          freeJoin: editFreeJoin,
          requiredCharm: Math.max(0, Number(editRequiredCharm) || 0),
        },
      });
      showGlobalToast('success', 'Application settings saved.');
      await Promise.all([loadFamilyDetail(detail.family.id, { silent: true }), loadHub()]);
    } catch (err: any) {
      showGlobalToast('error', err?.message || 'Could not save settings.');
    } finally {
      setSavingManage(false);
    }
  };

  const handleMemberRole = async (targetUid: string, role: 'ADMIN' | 'MEMBER') => {
    if (!detail) return;
    try {
      await apiRequest(
        `/api/families/${encodeURIComponent(detail.family.id)}/members/${encodeURIComponent(targetUid)}/role`,
        { method: 'POST', body: { role } }
      );
      showGlobalToast('success', role === 'ADMIN' ? 'Promoted to Admin.' : 'Changed role to Member.');
      setMemberActionTarget(null);
      await loadFamilyDetail(detail.family.id, { silent: true });
    } catch (err: any) {
      showGlobalToast('error', err?.message || 'Could not update role.');
    }
  };

  const handleMemberMute = async (targetUid: string, muted: boolean) => {
    if (!detail) return;
    try {
      await apiRequest(
        `/api/families/${encodeURIComponent(detail.family.id)}/members/${encodeURIComponent(targetUid)}/mute`,
        { method: 'POST', body: { muted, durationMinutes: 60 } }
      );
      showGlobalToast('success', muted ? 'Member muted for 60 minutes.' : 'Member unmuted.');
      setMemberActionTarget(null);
      await loadFamilyDetail(detail.family.id, { silent: true });
    } catch (err: any) {
      showGlobalToast('error', err?.message || 'Could not update mute state.');
    }
  };

  const handleMemberKickOrBan = async (targetUid: string, ban: boolean) => {
    if (!detail) return;
    try {
      await apiRequest(
        `/api/families/${encodeURIComponent(detail.family.id)}/members/${encodeURIComponent(targetUid)}/kick`,
        { method: 'POST', body: { ban } }
      );
      showGlobalToast('success', ban ? 'Member removed and banned.' : 'Member removed from family.');
      setMemberActionTarget(null);
      await Promise.all([loadFamilyDetail(detail.family.id, { silent: true }), loadHub()]);
    } catch (err: any) {
      showGlobalToast('error', err?.message || 'Could not remove member.');
    }
  };

  const handleUnban = async (targetUid: string) => {
    if (!detail) return;
    try {
      await apiRequest(
        `/api/families/${encodeURIComponent(detail.family.id)}/bans/${encodeURIComponent(targetUid)}/unban`,
        { method: 'POST' }
      );
      showGlobalToast('success', 'User unbanned.');
      await loadFamilyDetail(detail.family.id, { silent: true });
    } catch (err: any) {
      showGlobalToast('error', err?.message || 'Could not unban user.');
    }
  };

  const handleTransferOwnership = async () => {
    if (!detail || !transferTargetUid) return;
    try {
      await apiRequest(`/api/families/${encodeURIComponent(detail.family.id)}/transfer`, {
        method: 'POST',
        body: { newOwnerUid: transferTargetUid },
      });
      showGlobalToast('success', 'Family ownership transferred.');
      setTransferTargetUid('');
      await Promise.all([loadFamilyDetail(detail.family.id, { silent: true }), loadHub()]);
    } catch (err: any) {
      showGlobalToast('error', err?.message || 'Could not transfer ownership.');
    }
  };

  const handleLeaveFamily = async () => {
    if (!detail || leavingFamily) return;
    setLeavingFamily(true);
    try {
      await apiRequest(`/api/families/${encodeURIComponent(detail.family.id)}/leave`, {
        method: 'POST',
      });
      showGlobalToast('info', `You left ${detail.family.name}. 24-hour rejoin cooldown started.`);
      setShowLeaveConfirm(false);
      setSelectedFamilyId(null);
      setDetail(null);
      setChatOpen(false);
      await Promise.all([refreshAccount(), loadHub()]);
    } catch (err: any) {
      showGlobalToast('error', err?.message || 'Could not leave family.');
    } finally {
      setLeavingFamily(false);
    }
  };

  const handleDisbandFamily = async () => {
    if (!detail || disbanding) return;
    setDisbanding(true);
    try {
      await apiRequest(`/api/families/${encodeURIComponent(detail.family.id)}/disband`, {
        method: 'POST',
        body: { confirmName: disbandConfirmName.trim() },
      });
      showGlobalToast('info', `${detail.family.name} has been disbanded.`);
      setDisbandConfirmName('');
      setSelectedFamilyId(null);
      setDetail(null);
      setChatOpen(false);
      await Promise.all([refreshAccount(), loadHub()]);
    } catch (err: any) {
      showGlobalToast('error', err?.message || 'Could not disband family.');
    } finally {
      setDisbanding(false);
    }
  };

  const handleReportFamily = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detail || reporting) return;
    setReporting(true);
    try {
      await apiRequest(`/api/families/${encodeURIComponent(detail.family.id)}/report`, {
        method: 'POST',
        body: { reason: reportReason, details: reportDetails.trim() },
      });
      showGlobalToast('success', 'Family report submitted for safety review.');
      setShowReportModal(false);
      setReportDetails('');
    } catch (err: any) {
      showGlobalToast('error', err?.message || 'Could not submit report.');
    } finally {
      setReporting(false);
    }
  };

  const filteredMembers = useMemo(() => {
    if (!detail) return [];
    const q = memberSearch.trim().toLowerCase();
    if (!q) return detail.members;
    return detail.members.filter(
      (m) =>
        m.username.toLowerCase().includes(q) ||
        m.rivoId.toLowerCase().includes(q) ||
        m.role.toLowerCase().includes(q)
    );
  }, [detail, memberSearch]);

  const activeLevelConfig = detail ? getFamilyLevelConfig(detail.family.level) : null;
  const nextLevelConfig = detail ? getFamilyLevelConfig(detail.family.level + 1) : null;

  const canCreateLevel = viewerLevel >= FAMILY_CONFIG.minCreateUserLevel;
  const canCreateCoins = (wallet?.balance ?? 0) >= FAMILY_CONFIG.creationFeeCoins;
  const alreadyInFamily = Boolean(hub?.myFamily);
  const cooldownActive = Boolean(hub?.leaveCooldownUntilMs && hub.leaveCooldownUntilMs > Date.now());

  // ==========================================================================
  // VIEW A: FAMILY GROUP CHAT
  // ==========================================================================
  if (selectedFamilyId && detail && chatOpen) {
    const otherMembers = detail.members.filter((m) => m.uid !== rivoUser?.uid);
    const chosenGift = giftCatalog.find((g) => g.id === selectedGiftId) || giftCatalog[0] || null;
    const totalGiftCost = chosenGift ? chosenGift.price * selectedGiftQty : 0;

    return (
      <div className="rounded-2xl bg-[#0D1522] border border-[#24364A] overflow-hidden flex flex-col min-h-[72vh] max-h-[78vh]">
        {/* Chat Header */}
        <div className="px-3.5 py-3 bg-[#111A28] border-b border-[#24364A] flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => {
                setChatOpen(false);
                setShowGiftDrawer(false);
                setShowChatEmotes(false);
              }}
              aria-label="Back to Family Page"
              className="w-10 h-10 rounded-xl bg-[#070A10] border border-[#24364A] flex items-center justify-center text-white shrink-0 cursor-pointer hover:border-[#38B6FF]/60"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
            <FamilyEmblemArt
              emblemId={detail.family.emblemId}
              imageUrl={detail.family.emblemImageUrl}
              name={detail.family.name}
              size={36}
            />
            <div className="min-w-0">
              <p className="text-sm font-bold text-white truncate">{detail.family.name}</p>
              <p className="text-[11px] text-[#91A1B5] truncate">
                Family Group Chat · {detail.family.memberCount}/{detail.family.memberLimit}
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={openingVoiceRoom}
            onClick={() => void handleOpenFamilyVoiceRoom()}
            className="min-h-[40px] px-3 rounded-xl bg-[#087FFF]/18 hover:bg-[#087FFF]/30 border border-[#38B6FF]/45 text-[#38B6FF] text-xs font-bold inline-flex items-center gap-1.5 shrink-0 cursor-pointer disabled:opacity-50"
          >
            <Mic className="w-3.5 h-3.5" />
            <span className="hidden xs:inline">Voice Room</span>
            <span className="xs:hidden">Room</span>
          </button>
        </div>

        {/* Pinned Announcement Strip */}
        {detail.family.announcement && (
          <div className="px-3.5 py-2 bg-amber-500/10 border-b border-amber-400/25 flex items-start gap-2 text-xs text-amber-100">
            <Megaphone className="w-3.5 h-3.5 text-amber-300 shrink-0 mt-0.5" />
            <p className="line-clamp-2 leading-snug">{detail.family.announcement}</p>
          </div>
        )}

        {/* Inline Donate to the Family Card */}
        <div className="px-3.5 py-2.5 bg-[#111A28]/85 border-b border-[#24364A] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-[#F5C542]/15 border border-[#F5C542]/35 flex items-center justify-center shrink-0">
              <CoinIcon size="sm" />
            </div>
            <div className="min-w-0">
              <p className="text-xs font-bold text-white truncate">Donate to the family</p>
              <p className="text-[11px] text-[#91A1B5] truncate">
                Fund: <span className="text-[#F5C542] font-mono-num font-semibold">{detail.family.treasuryBalanceCoins.toLocaleString()}</span> · Boosts weekly activeness
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setShowDonateModal(true)}
            className="min-h-[36px] px-3.5 rounded-xl bg-[#F5C542] hover:brightness-105 text-[#11161F] text-xs font-extrabold shrink-0 cursor-pointer"
          >
            Donate
          </button>
        </div>

        {/* Messages Stream */}
        <div ref={chatScrollRef} className="flex-1 overflow-y-auto px-3.5 py-3 space-y-3">
          {detail.chatMessages.length === 0 ? (
            <div className="py-12 text-center text-xs text-[#91A1B5]">
              Welcome to the {detail.family.name} group chat. Say hello to earn daily family activeness!
            </div>
          ) : (
            detail.chatMessages.map((m) => {
              if (m.kind === 'SYSTEM') {
                return (
                  <div key={m.id} className="flex justify-center">
                    <span className="px-3 py-1 rounded-lg bg-[#111A28] border border-[#24364A]/80 text-[11px] text-[#91A1B5] text-center max-w-[92%]">
                      {m.content}
                    </span>
                  </div>
                );
              }

              if (m.kind === 'DONATION') {
                return (
                  <div
                    key={m.id}
                    className="rounded-xl bg-gradient-to-r from-amber-500/12 to-yellow-500/8 border border-[#F5C542]/35 px-3.5 py-2.5 flex items-center justify-between gap-2"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <CoinIcon size="sm" />
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-amber-200 truncate">{m.senderName}</p>
                        <p className="text-[11px] text-[#E6EEF8]">{m.content}</p>
                      </div>
                    </div>
                    {m.donationCoins ? (
                      <span className="text-xs font-mono-num font-bold text-[#F5C542] shrink-0">
                        +{m.donationCoins.toLocaleString()}
                      </span>
                    ) : null}
                  </div>
                );
              }

              if (m.kind === 'GIFT' && m.giftMeta) {
                return (
                  <div
                    key={m.id}
                    className="rounded-xl bg-gradient-to-r from-[#087FFF]/15 to-fuchsia-500/15 border border-[#38B6FF]/35 px-3.5 py-2.5 flex items-center gap-3"
                  >
                    {m.giftMeta.giftImageUrl ? (
                      <img
                        src={m.giftMeta.giftImageUrl}
                        alt={m.giftMeta.giftName}
                        className="w-10 h-10 object-contain shrink-0"
                      />
                    ) : (
                      <div className="w-10 h-10 rounded-xl bg-fuchsia-500/20 flex items-center justify-center shrink-0">
                        <Gift className="w-5 h-5 text-fuchsia-300" />
                      </div>
                    )}
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-bold text-white truncate">
                        {m.senderName} → {m.giftMeta.recipientName || 'Member'}
                      </p>
                      <p className="text-[11px] text-[#C7D0DA] truncate">
                        Sent {m.giftMeta.quantity}× {m.giftMeta.giftName}
                      </p>
                    </div>
                    <span className="inline-flex items-center gap-1 text-xs font-mono-num font-bold text-[#F5C542] shrink-0">
                      <CoinIcon size="xs" />
                      {m.giftMeta.totalCoins.toLocaleString()}
                    </span>
                  </div>
                );
              }

              const isMe = m.senderUid === rivoUser?.uid;
              const parsedEmote = parseEmoteMessage(m.content || '');

              return (
                <div
                  key={m.id}
                  className={`flex items-start gap-2.5 ${isMe ? 'flex-row-reverse' : ''}`}
                >
                  <button
                    type="button"
                    onClick={() => m.senderUid && onOpenUserProfile(m.senderUid)}
                    className="shrink-0 cursor-pointer"
                  >
                    <AvatarWithFrame
                      avatar={m.senderAvatar}
                      name={m.senderName}
                      size={34}
                      reserveMargin={false}
                    />
                  </button>
                  <div className={`min-w-0 max-w-[78%] space-y-1 ${isMe ? 'items-end flex flex-col' : ''}`}>
                    <div className={`flex items-center gap-1.5 text-[11px] ${isMe ? 'flex-row-reverse' : ''}`}>
                      <button
                        type="button"
                        onClick={() => m.senderUid && onOpenUserProfile(m.senderUid)}
                        className="font-semibold text-[#C7D0DA] hover:text-[#38B6FF] truncate max-w-[140px] cursor-pointer"
                      >
                        {m.senderName}
                      </button>
                      {m.senderRole === 'OWNER' && (
                        <span className="text-[10px] font-bold text-amber-300">Owner</span>
                      )}
                      {m.senderRole === 'ADMIN' && (
                        <span className="text-[10px] font-bold text-[#38B6FF]">Admin</span>
                      )}
                      <span className="text-[10px] text-[#6E8096]">{formatRelativeTime(m.createdAt)}</span>
                    </div>

                    {parsedEmote ? (
                      <ChatEmoteBubble emoteId={parsedEmote.emote.id} result={parsedEmote.result} />
                    ) : (
                      <ChatBubbleMessage
                        bubbleId={m.senderBubbleId || (isMe ? rivoUser?.chatBubbleId : null)}
                        enabled={showChatBubbles}
                        align={isMe ? 'right' : 'left'}
                        maxWidthClass="max-w-full"
                        plainClassName={`px-3 py-2 rounded-2xl text-sm break-words leading-snug ${
                          isMe
                            ? 'bg-[#087FFF] text-white rounded-tr-sm'
                            : 'bg-[#162336] text-[#E6EEF8] border border-[#24364A] rounded-tl-sm'
                        }`}
                      >
                        <span className="text-sm break-words [overflow-wrap:anywhere] leading-snug">
                          {m.content}
                        </span>
                      </ChatBubbleMessage>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Emote Picker Panel */}
        <EmotePickerPanel
          open={showChatEmotes}
          cooldownUntilMs={lastEmoteAt + EMOTE_COOLDOWN_MS}
          onSelectEmote={(emote) => void handleSendChatEmote(emote.id)}
          onClose={() => setShowChatEmotes(false)}
          title="Family Chat Emotes"
        />

        {/* Inline Gift Drawer */}
        {showGiftDrawer && (
          <div className="border-t border-[#24364A] bg-[#111A28] p-3.5 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Gift className="w-4 h-4 text-fuchsia-400" />
                <span className="text-xs font-bold text-white">Send Gift in Family Chat</span>
              </div>
              <button
                type="button"
                onClick={() => setShowGiftDrawer(false)}
                className="w-7 h-7 rounded-lg bg-[#070A10] flex items-center justify-center text-[#91A1B5] hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {otherMembers.length === 0 ? (
              <p className="text-xs text-[#91A1B5]">
                Invite at least one other member to your family before sending group gifts.
              </p>
            ) : (
              <>
                <div className="flex items-center gap-2">
                  <label className="text-[11px] text-[#91A1B5] shrink-0">To:</label>
                  <select
                    value={selectedGiftRecipientUid}
                    onChange={(e) => setSelectedGiftRecipientUid(e.target.value)}
                    className="flex-1 h-9 px-2.5 rounded-lg bg-[#070A10] border border-[#24364A] text-xs text-white min-w-0"
                  >
                    {otherMembers.map((m) => (
                      <option key={m.uid} value={m.uid}>
                        {m.username} ({m.role})
                      </option>
                    ))}
                  </select>
                  <select
                    value={selectedGiftQty}
                    onChange={(e) => setSelectedGiftQty(Number(e.target.value) || 1)}
                    className="w-16 h-9 px-2 rounded-lg bg-[#070A10] border border-[#24364A] text-xs font-mono-num text-white"
                  >
                    {[1, 5, 10].map((q) => (
                      <option key={q} value={q}>
                        ×{q}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex gap-2 overflow-x-auto no-scrollbar pb-1">
                  {giftCatalog.slice(0, 14).map((g) => {
                    const active = g.id === selectedGiftId;
                    return (
                      <button
                        key={g.id}
                        type="button"
                        onClick={() => setSelectedGiftId(g.id)}
                        className={`min-w-[82px] p-2 rounded-xl border text-center shrink-0 cursor-pointer transition ${
                          active
                            ? 'bg-[#087FFF]/20 border-[#38B6FF]'
                            : 'bg-[#070A10] border-[#24364A] hover:border-[#38B6FF]/45'
                        }`}
                      >
                        {g.imageUrl ? (
                          <img
                            src={g.imageUrl}
                            alt={g.name}
                            className="w-9 h-9 object-contain mx-auto"
                          />
                        ) : (
                          <Gift className="w-7 h-7 text-fuchsia-300 mx-auto my-1" />
                        )}
                        <p className="text-[10px] font-semibold text-white truncate mt-1">{g.name}</p>
                        <p className="text-[10px] font-mono-num text-[#F5C542]">
                          {g.price.toLocaleString()}
                        </p>
                      </button>
                    );
                  })}
                </div>

                <div className="flex items-center justify-between gap-2 pt-1">
                  <span className="text-xs text-[#91A1B5] inline-flex items-center gap-1">
                    Balance: <CoinIcon size="xs" />
                    <strong className="font-mono-num text-white">
                      {(wallet?.balance ?? 0).toLocaleString()}
                    </strong>
                  </span>
                  <button
                    type="button"
                    disabled={sendingGift || !chosenGift || (wallet?.balance ?? 0) < totalGiftCost}
                    onClick={() => void handleSendGroupGift()}
                    className="min-h-[38px] px-4 rounded-xl rivo-electric-gradient text-white text-xs font-bold disabled:opacity-45 cursor-pointer"
                  >
                    {sendingGift
                      ? 'Sending...'
                      : `Send Gift (${totalGiftCost.toLocaleString()})`}
                  </button>
                </div>
              </>
            )}
          </div>
        )}

        {/* Chat Input Bar */}
        {detail.viewer.isMuted ? (
          <div className="p-3.5 border-t border-[#24364A] bg-rose-500/10 text-center text-xs text-rose-200 flex items-center justify-center gap-2">
            <VolumeX className="w-4 h-4 text-rose-300 shrink-0" />
            <span>You are muted in this family chat by an admin.</span>
          </div>
        ) : (
          <form
            onSubmit={handleSendChat}
            className="p-3 border-t border-[#24364A] bg-[#111A28] flex items-center gap-2"
          >
            <EmoteTriggerButton
              cooldownUntilMs={lastEmoteAt + EMOTE_COOLDOWN_MS}
              active={showChatEmotes}
              onClick={() => {
                setShowGiftDrawer(false);
                setShowChatEmotes((p) => !p);
              }}
              size={40}
              title="Emotes"
            />
            <button
              type="button"
              onClick={() => {
                setShowChatEmotes(false);
                setShowGiftDrawer((p) => !p);
              }}
              aria-label="Send Gift"
              className={`w-10 h-10 rounded-xl border flex items-center justify-center shrink-0 cursor-pointer transition ${
                showGiftDrawer
                  ? 'bg-fuchsia-500/20 border-fuchsia-400 text-fuchsia-300'
                  : 'bg-[#070A10] border-[#24364A] text-[#C7D0DA] hover:text-white'
              }`}
            >
              <Gift className="w-4 h-4" />
            </button>
            <input
              type="text"
              maxLength={480}
              value={chatInput}
              onChange={(e) => setChatInput(e.target.value)}
              placeholder="Message your family..."
              className="flex-1 min-w-0 h-10 px-3 rounded-xl bg-[#070A10] border border-[#24364A] focus:border-[#087FFF] focus:outline-none text-sm text-white"
            />
            <button
              type="submit"
              disabled={sendingChat || !chatInput.trim()}
              aria-label="Send message"
              className="w-10 h-10 rounded-xl rivo-electric-gradient text-white flex items-center justify-center shrink-0 disabled:opacity-45 cursor-pointer"
            >
              <Send className="w-4 h-4" />
            </button>
          </form>
        )}

        {/* Donate Modal inside chat */}
        {showDonateModal && renderDonateModal()}
      </div>
    );
  }

  // Shared Donate Modal renderer
  function renderDonateModal() {
    if (!detail) return null;
    const activeAmount = customDonateInput.trim() ? Number(customDonateInput) || 0 : donateAmount;
    const balance = wallet?.balance ?? 0;
    return (
      <div
        className="fixed inset-0 z-[75] bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-4"
        onClick={() => setShowDonateModal(false)}
      >
        <form
          onSubmit={handleDonate}
          onClick={(e) => e.stopPropagation()}
          className="w-full max-w-md rounded-2xl bg-[#111A28] border border-[#24364A] p-5 space-y-4 text-white shadow-2xl"
        >
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <CoinIcon size="sm" />
              <h3 className="text-base font-bold">Donate to {detail.family.name}</h3>
            </div>
            <button
              type="button"
              onClick={() => setShowDonateModal(false)}
              className="w-8 h-8 rounded-lg bg-[#070A10] flex items-center justify-center text-[#91A1B5] hover:text-white cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <p className="text-xs text-[#91A1B5]">
            Donations build the Family Fund, raise weekly activeness, and count toward your Family Hero badge.
          </p>

          <div className="grid grid-cols-3 gap-2">
            {FAMILY_CONFIG.donationPresets.map((preset) => {
              const selected = !customDonateInput.trim() && donateAmount === preset;
              return (
                <button
                  key={preset}
                  type="button"
                  onClick={() => {
                    setCustomDonateInput('');
                    setDonateAmount(preset);
                  }}
                  className={`min-h-[44px] rounded-xl border text-xs font-mono-num font-bold inline-flex items-center justify-center gap-1 cursor-pointer transition ${
                    selected
                      ? 'bg-[#F5C542]/20 border-[#F5C542] text-[#F5C542]'
                      : 'bg-[#070A10] border-[#24364A] text-white hover:border-[#38B6FF]/50'
                  }`}
                >
                  <CoinIcon size="xs" />
                  <span>{preset.toLocaleString()}</span>
                </button>
              );
            })}
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-[#91A1B5] mb-1">
              Custom amount (RIVO Coins)
            </label>
            <input
              type="number"
              min={10}
              max={1_000_000}
              value={customDonateInput}
              onChange={(e) => setCustomDonateInput(e.target.value)}
              placeholder="Enter custom coins..."
              className="w-full h-11 px-3.5 rounded-xl bg-[#070A10] border border-[#24364A] text-sm font-mono-num text-white"
            />
          </div>

          <div className="flex items-center justify-between text-xs bg-[#070A10] border border-[#24364A] rounded-xl px-3.5 py-2.5">
            <span className="text-[#91A1B5]">Your Balance</span>
            <span className="font-mono-num font-bold text-[#F5C542] inline-flex items-center gap-1">
              <CoinIcon size="xs" />
              {balance.toLocaleString()}
            </span>
          </div>

          {balance < activeAmount && activeAmount > 0 && (
            <div className="flex items-center justify-between gap-2 text-xs text-amber-200 bg-amber-500/10 border border-amber-400/30 rounded-xl px-3 py-2">
              <span>Not enough RIVO Coins.</span>
              <button
                type="button"
                onClick={() => {
                  setShowDonateModal(false);
                  onOpenWallet();
                }}
                className="px-2.5 py-1 rounded-lg bg-[#087FFF] text-white font-bold cursor-pointer"
              >
                Recharge
              </button>
            </div>
          )}

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowDonateModal(false)}
              className="min-h-[42px] px-4 rounded-xl bg-[#070A10] border border-[#24364A] text-xs font-semibold text-[#91A1B5] cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={donating || activeAmount < 10 || balance < activeAmount}
              className="min-h-[42px] px-5 rounded-xl bg-[#F5C542] text-[#11161F] text-xs font-extrabold disabled:opacity-45 cursor-pointer"
            >
              {donating ? 'Donating...' : `Donate ${activeAmount.toLocaleString()}`}
            </button>
          </div>
        </form>
      </div>
    );
  }

  // ==========================================================================
  // VIEW B: FAMILY PAGE (Profile | Tasks | Members | News | Manage)
  // ==========================================================================
  if (selectedFamilyId) {
    const visibleTabs: { id: FamilyPageTab; label: string }[] = [
      { id: 'PROFILE', label: 'Profile' },
      { id: 'TASKS', label: 'Tasks' },
      { id: 'MEMBERS', label: 'Members' },
      { id: 'NEWS', label: 'News' },
      ...(detail?.viewer.canManage ? [{ id: 'MANAGE' as FamilyPageTab, label: 'Manage' }] : []),
    ];

    return (
      <div className="space-y-4">
        {/* Top bar */}
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => {
              setSelectedFamilyId(null);
              setDetail(null);
              setChatOpen(false);
            }}
            className="min-h-[40px] px-3 rounded-xl bg-[#111A28] border border-[#24364A] text-xs font-semibold text-[#C7D0DA] hover:text-white inline-flex items-center gap-1.5 cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4 text-[#38B6FF]" />
            <span>Families</span>
          </button>

          {detail && (
            <div className="flex items-center gap-2">
              {detail.viewer.isMember && (
                <>
                  <button
                    type="button"
                    onClick={() => setChatOpen(true)}
                    className="min-h-[40px] px-3 rounded-xl rivo-electric-gradient text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <MessageSquare className="w-3.5 h-3.5" />
                    <span>Family Chat</span>
                  </button>
                  <button
                    type="button"
                    disabled={openingVoiceRoom}
                    onClick={() => void handleOpenFamilyVoiceRoom()}
                    aria-label="Open Family Voice Room"
                    className="w-10 h-10 rounded-xl bg-[#111A28] border border-[#24364A] hover:border-[#38B6FF]/60 text-[#38B6FF] flex items-center justify-center cursor-pointer disabled:opacity-50"
                  >
                    <Mic className="w-4 h-4" />
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={() => setShowReportModal(true)}
                aria-label="Report Family"
                title="Report Family"
                className="w-10 h-10 rounded-xl bg-[#111A28] border border-[#24364A] hover:border-rose-400/50 text-[#91A1B5] hover:text-rose-300 flex items-center justify-center cursor-pointer"
              >
                <Flag className="w-4 h-4" />
              </button>
            </div>
          )}
        </div>

        {detailLoading || !detail ? (
          <div className="rounded-2xl bg-[#111A28] border border-[#24364A] p-8 text-center text-sm text-[#91A1B5]">
            Loading family details...
          </div>
        ) : (
          <>
            {/* Family Banner Header */}
            <section
              className={`rounded-2xl bg-gradient-to-br from-[#132033] via-[#0F1929] to-[#0B111C] border-2 p-4 sm:p-5 space-y-3.5 ${detail.family.bannerFrameClass}`}
            >
              <div className="flex items-start gap-3.5">
                <FamilyEmblemArt
                  emblemId={detail.family.emblemId}
                  imageUrl={detail.family.emblemImageUrl}
                  name={detail.family.name}
                  size={64}
                />
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-2 min-w-0">
                    <h2 className="text-lg sm:text-xl font-bold font-display text-white truncate">
                      {detail.family.name}
                    </h2>
                    <span
                      style={{
                        backgroundImage: getFamilyTagTierConfig(
                          resolveEffectiveFamilyTagTier(detail.family.level, detail.family.tagTier)
                        ).textGradient,
                        WebkitBackgroundClip: 'text',
                        backgroundClip: 'text',
                        color: 'transparent',
                      }}
                      className="text-xs font-extrabold font-mono-num shrink-0"
                    >
                      Lv.{detail.family.level}
                    </span>
                    <FamilyProfileTag
                      familyId={detail.family.id}
                      name={detail.family.name}
                      customTagLabel={detail.family.customTagLabel || detail.family.tag}
                      emblemId={detail.family.emblemId}
                      emblemImageUrl={detail.family.emblemImageUrl}
                      level={detail.family.level}
                      tagTier={detail.family.tagTier}
                      className="!h-7 !text-[12px]"
                    />
                  </div>

                  <p className="text-xs text-[#91A1B5] font-mono-num truncate">
                    ID: {detail.family.numericId} · {detail.family.memberCount}/{detail.family.memberLimit} members · {detail.family.countryTag}
                  </p>

                  {detail.family.slogan && (
                    <p className="text-xs text-[#C7D0DA] line-clamp-2">{detail.family.slogan}</p>
                  )}
                </div>
              </div>

              {/* Join / Apply CTA for non-members */}
              {!detail.viewer.isMember && (
                <div className="flex items-center justify-between gap-3 pt-2 border-t border-white/10">
                  <div className="text-[11px] text-[#91A1B5] min-w-0">
                    {detail.viewer.isBanned ? (
                      <span className="text-rose-300 font-semibold">You are banned from this family.</span>
                    ) : detail.viewer.hasPendingApplication ? (
                      <span className="text-amber-300 font-semibold">Application pending admin approval</span>
                    ) : detail.family.joinMode === 'CHARM' ? (
                      <span>Requires {detail.family.requiredCharm.toLocaleString()} Charm</span>
                    ) : detail.viewer.canDirectJoin ? (
                      <span>Open family — instant join</span>
                    ) : (
                      <span>Admin approval required</span>
                    )}
                  </div>
                  {!detail.viewer.isBanned && (
                    <button
                      type="button"
                      disabled={detail.viewer.hasPendingApplication || submittingJoin}
                      onClick={() =>
                        handleJoinOrApplyClick({
                          id: detail.family.id,
                          name: detail.family.name,
                          canDirectJoin: detail.viewer.canDirectJoin,
                          joinMode: detail.family.joinMode,
                          requiredCharm: detail.family.requiredCharm,
                        })
                      }
                      className="min-h-[40px] px-4 rounded-xl rivo-electric-gradient text-white text-xs font-bold shrink-0 disabled:opacity-45 cursor-pointer"
                    >
                      {detail.viewer.hasPendingApplication
                        ? 'Applied'
                        : detail.viewer.canDirectJoin
                          ? 'Join'
                          : 'Apply'}
                    </button>
                  )}
                </div>
              )}
            </section>

            {/* 5-Tab Navigation Bar: Profile | Tasks | Members | News | Manage */}
            <div
              role="tablist"
              aria-label="Family Sections"
              className="flex items-center gap-1 overflow-x-auto no-scrollbar border-b border-[#24364A]"
            >
              {visibleTabs.map((t) => {
                const active = pageTab === t.id;
                const pendingCount = t.id === 'MANAGE' ? detail.applications.length : 0;
                return (
                  <button
                    key={t.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setPageTab(t.id)}
                    className={`relative min-h-[44px] px-3.5 text-xs sm:text-sm font-bold whitespace-nowrap transition-colors shrink-0 cursor-pointer inline-flex items-center gap-1.5 ${
                      active ? 'text-white' : 'text-[#91A1B5] hover:text-[#C7D0DA]'
                    }`}
                  >
                    <span>{t.label}</span>
                    {pendingCount > 0 && (
                      <span className="min-w-[18px] h-[18px] px-1 rounded-full bg-rose-500 text-white text-[10px] font-mono-num font-black inline-flex items-center justify-center">
                        {pendingCount}
                      </span>
                    )}
                    {active && (
                      <span className="absolute bottom-0 inset-x-3 h-[3px] rounded-full bg-[#38B6FF]" />
                    )}
                  </button>
                );
              })}
            </div>

            {/* -------------------------------------------------------------- */}
            {/* TAB 1: PROFILE                                                 */}
            {/* -------------------------------------------------------------- */}
            {pageTab === 'PROFILE' && (
              <div className="space-y-4">
                {/* Activeness & Level Progress */}
                <div className="rounded-2xl bg-[#111A28] border border-[#24364A] p-4 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Flame className="w-4 h-4 text-amber-400" />
                      <h3 className="text-sm font-bold text-white">Activeness</h3>
                    </div>
                    <span className="text-xs font-mono-num font-bold text-amber-300 tabular-nums">
                      Weekly: {detail.family.weeklyActiveness.toLocaleString()}
                    </span>
                  </div>

                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs text-[#91A1B5]">
                      <span>
                        Lv.{detail.family.level} ({detail.family.bannerFrameName})
                      </span>
                      <span className="font-mono-num tabular-nums text-[#C7D0DA]">
                        {nextLevelConfig
                          ? `${detail.family.cumulativeActiveness.toLocaleString()} / ${nextLevelConfig.minCumulativeActiveness.toLocaleString()}`
                          : `${detail.family.cumulativeActiveness.toLocaleString()} (Max Lv.10)`}
                      </span>
                    </div>
                    <div className="h-2.5 rounded-full bg-[#070A10] border border-[#24364A] overflow-hidden">
                      <div
                        className="h-full rounded-full bg-gradient-to-r from-[#087FFF] to-[#38B6FF] transition-all duration-300"
                        style={{ width: `${Math.min(100, Math.max(4, detail.family.levelProgressPercent))}%` }}
                      />
                    </div>
                    <p className="text-[11px] text-[#91A1B5]">
                      {nextLevelConfig
                        ? `${detail.family.activenessToNextLevel.toLocaleString()} activeness to Lv.${nextLevelConfig.level} (${nextLevelConfig.memberLimit} members · ${nextLevelConfig.perkSummary})`
                        : activeLevelConfig?.perkSummary}
                    </p>
                  </div>

                  {/* 5-Tier Transparent Family Tag Milestones */}
                  <div className="pt-2 border-t border-[#24364A]/80 space-y-2">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="font-semibold text-[#C7D0DA]">Family Tag Tiers</span>
                      <span className="text-[#91A1B5] font-mono-num">
                        Current: {getFamilyTagTierConfig(detail.family.tagTier).name} (Tier {detail.family.tagTier}/5)
                      </span>
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-5 gap-1.5">
                      {FAMILY_TAG_TIERS.map((tier) => {
                        const unlocked = detail.family.level >= tier.minFamilyLevel;
                        const active = detail.family.tagTier === tier.tier;
                        return (
                          <div
                            key={tier.tier}
                            className={`rounded-xl px-2 py-2 border flex flex-col items-center gap-1 text-center ${
                              active
                                ? 'bg-[#087FFF]/12 border-[#38B6FF]/65'
                                : unlocked
                                  ? 'bg-[#070A10]/70 border-[#24364A]'
                                  : 'bg-[#070A10]/40 border-[#24364A]/50 opacity-65'
                            }`}
                          >
                            <FamilyProfileTag
                              familyId={detail.family.id}
                              name={detail.family.name}
                              customTagLabel={detail.family.customTagLabel || detail.family.tag}
                              emblemId={detail.family.emblemId}
                              emblemImageUrl={detail.family.emblemImageUrl}
                              level={Math.max(detail.family.level, tier.minFamilyLevel)}
                              tagTier={tier.tier}
                              className="!h-7 !text-[11px] pointer-events-none"
                            />
                            <span className="text-[10px] font-bold text-white leading-tight">
                              {tier.name}
                            </span>
                            <span
                              className={`text-[9px] font-mono-num leading-tight ${
                                unlocked ? 'text-emerald-400' : 'text-[#91A1B5]'
                              }`}
                            >
                              {unlocked ? (active ? 'Equipped' : `Lv.${tier.minFamilyLevel}+ ✓`) : `Unlocks Lv.${tier.minFamilyLevel}`}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>

                {/* Treasury */}
                <div className="rounded-2xl bg-[#111A28] border border-[#24364A] p-4 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <h3 className="text-sm font-bold text-white">Treasury · Family Fund</h3>
                      <p className="text-xs text-[#91A1B5]">
                        Weekly donors & collective family balance
                      </p>
                    </div>
                    {detail.viewer.isMember && (
                      <button
                        type="button"
                        onClick={() => setShowDonateModal(true)}
                        className="min-h-[38px] px-4 rounded-xl bg-[#F5C542] hover:brightness-105 text-[#11161F] text-xs font-extrabold shrink-0 cursor-pointer"
                      >
                        Donate
                      </button>
                    )}
                  </div>

                  <div className="grid grid-cols-2 gap-2.5">
                    <div className="rounded-xl bg-[#070A10] border border-[#24364A] p-3">
                      <p className="text-[11px] text-[#91A1B5]">Family Fund</p>
                      <p className="text-base font-bold font-mono-num text-[#F5C542] tabular-nums inline-flex items-center gap-1 mt-0.5">
                        <CoinIcon size="xs" />
                        {detail.family.treasuryBalanceCoins.toLocaleString()}
                      </p>
                    </div>
                    <div className="rounded-xl bg-[#070A10] border border-[#24364A] p-3">
                      <p className="text-[11px] text-[#91A1B5]">Total Donated</p>
                      <p className="text-base font-bold font-mono-num text-white tabular-nums inline-flex items-center gap-1 mt-0.5">
                        <CoinIcon size="xs" />
                        {detail.family.treasuryTotalDonatedCoins.toLocaleString()}
                      </p>
                    </div>
                  </div>

                  {detail.weeklyDonors.length > 0 && (
                    <div className="space-y-2 pt-1">
                      <p className="text-[11px] font-semibold text-[#91A1B5]">Weekly Donors</p>
                      <div className="space-y-1.5">
                        {detail.weeklyDonors.slice(0, 5).map((d, idx) => (
                          <button
                            key={d.uid}
                            type="button"
                            onClick={() => onOpenUserProfile(d.uid)}
                            className="w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl bg-[#070A10] hover:bg-[#162336] border border-[#24364A]/70 text-left cursor-pointer"
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              <span className="w-5 text-[11px] font-mono-num font-bold text-[#91A1B5]">
                                #{idx + 1}
                              </span>
                              <AvatarWithFrame avatar={d.avatarUrl} name={d.username} size={28} reserveMargin={false} />
                              <span className="text-xs font-semibold text-white truncate">{d.username}</span>
                            </div>
                            <span className="text-xs font-mono-num font-bold text-[#F5C542] tabular-nums shrink-0">
                              {d.amountCoins.toLocaleString()}
                            </span>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                {/* Pinned Announcement */}
                <div className="rounded-2xl bg-[#111A28] border border-[#24364A] p-4 space-y-2">
                  <div className="flex items-center gap-2">
                    <Megaphone className="w-4 h-4 text-amber-300" />
                    <h3 className="text-sm font-bold text-white">Pinned Announcement</h3>
                  </div>
                  <p className="text-xs sm:text-sm text-[#C7D0DA] leading-relaxed whitespace-pre-wrap break-words">
                    {detail.family.announcement || 'No announcement pinned yet.'}
                  </p>
                </div>

                {/* Introduction */}
                <div className="rounded-2xl bg-[#111A28] border border-[#24364A] p-4 space-y-2">
                  <h3 className="text-sm font-bold text-white">Introduction</h3>
                  <p className="text-xs sm:text-sm text-[#C7D0DA] leading-relaxed whitespace-pre-wrap break-words">
                    {detail.family.introduction || detail.family.slogan || 'Welcome to our RIVO Family.'}
                  </p>
                </div>

                {/* Top Contributors */}
                <div className="rounded-2xl bg-[#111A28] border border-[#24364A] p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <Award className="w-4 h-4 text-[#38B6FF]" />
                      <h3 className="text-sm font-bold text-white">Top Contributors</h3>
                    </div>
                    <span className="text-[11px] text-[#91A1B5]">Weekly contribution</span>
                  </div>
                  {detail.topContributors.length === 0 ? (
                    <p className="text-xs text-[#91A1B5]">No contributions recorded yet this week.</p>
                  ) : (
                    <div className="space-y-1.5">
                      {detail.topContributors.slice(0, 6).map((c, idx) => (
                        <button
                          key={c.uid}
                          type="button"
                          onClick={() => onOpenUserProfile(c.uid)}
                          className="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-[#070A10] hover:bg-[#162336] border border-[#24364A]/70 text-left cursor-pointer"
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <span className="w-5 text-xs font-mono-num font-bold text-[#38B6FF]">
                              {idx + 1}
                            </span>
                            <AvatarWithFrame avatar={c.avatarUrl} name={c.username} size={32} reserveMargin={false} />
                            <div className="min-w-0">
                              <p className="text-xs font-semibold text-white truncate">{c.username}</p>
                              <p className="text-[10px] text-[#91A1B5]">{c.role}</p>
                            </div>
                          </div>
                          <span className="text-xs font-mono-num font-bold text-white tabular-nums shrink-0">
                            {c.weeklyContribution.toLocaleString()} pts
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                {/* Member Footer Actions: Leave Family / Report */}
                {detail.viewer.isMember && (
                  <div className="rounded-2xl bg-[#111A28] border border-[#24364A] p-4 flex flex-wrap items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-white">
                        {detail.viewer.role === 'OWNER' ? 'Family Owner' : 'Family Membership'}
                      </p>
                      <p className="text-[11px] text-[#91A1B5]">
                        {detail.viewer.role === 'OWNER'
                          ? 'Transfer ownership in Manage before leaving.'
                          : 'Leaving starts a 24-hour cooldown before joining another family.'}
                      </p>
                    </div>
                    {detail.viewer.role !== 'OWNER' && (
                      <button
                        type="button"
                        onClick={() => setShowLeaveConfirm(true)}
                        className="min-h-[40px] px-4 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/40 text-rose-200 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <LogOut className="w-3.5 h-3.5" />
                        <span>Leave Family</span>
                      </button>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* -------------------------------------------------------------- */}
            {/* TAB 2: TASKS (Today's Activeness Bar + 4 Fixed Chests + 6 Tasks) */}
            {/* -------------------------------------------------------------- */}
            {pageTab === 'TASKS' && (
              <div className="space-y-4">
                <div className="rounded-2xl bg-[#111A28] border border-[#24364A] p-4 space-y-4">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <h3 className="text-sm font-bold text-white">Today&apos;s Family Activeness</h3>
                      <p className="text-[11px] text-[#91A1B5]">Resets daily at 00:00 IST · Fixed milestone coin rewards</p>
                    </div>
                    <span className="text-sm font-mono-num font-extrabold text-[#38B6FF] tabular-nums">
                      {detail.family.dailyActiveness.toLocaleString()} pts
                    </span>
                  </div>

                  {/* Progress Bar */}
                  <div className="h-2.5 rounded-full bg-[#070A10] border border-[#24364A] overflow-hidden">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-[#087FFF] to-[#F5C542] transition-all"
                      style={{
                        width: `${Math.min(
                          100,
                          Math.round(
                            (detail.family.dailyActiveness /
                              Math.max(1, detail.chests[detail.chests.length - 1]?.requiredActiveness || 1000)) *
                              100
                          )
                        )}%`,
                      }}
                    />
                  </div>

                  {/* 4 Deterministic Milestone Chests (15 / 30 / 55 / 100 coins) */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                    {detail.chests.map((c) => {
                      const canClaim = detail.viewer.isMember && c.unlocked && !c.claimedToday;
                      return (
                        <button
                          key={c.id}
                          type="button"
                          disabled={!canClaim || claimingChestId === c.id}
                          onClick={() => void handleClaimChest(c.id)}
                          className={`rounded-xl p-3 border text-center space-y-1 transition ${
                            c.claimedToday
                              ? 'bg-emerald-500/10 border-emerald-500/35 text-emerald-200'
                              : canClaim
                                ? 'bg-[#F5C542]/15 border-[#F5C542] text-white cursor-pointer hover:brightness-110'
                                : 'bg-[#070A10] border-[#24364A] text-[#91A1B5]'
                          }`}
                        >
                          <div className="flex items-center justify-center">
                            {c.claimedToday ? (
                              <CheckCircle2 className="w-5 h-5 text-emerald-400" />
                            ) : canClaim ? (
                              <Gift className="w-5 h-5 text-[#F5C542]" />
                            ) : (
                              <Lock className="w-4 h-4 text-[#6E8096]" />
                            )}
                          </div>
                          <p className="text-[11px] font-bold font-mono-num text-[#F5C542]">
                            +{c.rewardCoins} Coins
                          </p>
                          <p className="text-[10px] font-mono-num text-[#91A1B5]">
                            {c.requiredActiveness} pts
                          </p>
                          <p className="text-[10px] font-bold">
                            {c.claimedToday
                              ? 'Claimed'
                              : claimingChestId === c.id
                                ? 'Opening...'
                                : canClaim
                                  ? 'Claim'
                                  : 'Locked'}
                          </p>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* 6 Daily Family Tasks */}
                <div className="rounded-2xl bg-[#111A28] border border-[#24364A] divide-y divide-[#24364A]/70 overflow-hidden">
                  {detail.tasks.map((task) => (
                    <div
                      key={task.id}
                      className="p-3.5 sm:p-4 flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <p className="text-xs sm:text-sm font-bold text-white truncate">
                          {task.title}
                        </p>
                        <p className="text-[11px] text-[#91A1B5] line-clamp-2">{task.description}</p>
                        <p className="text-[11px] font-mono-num text-[#38B6FF]">
                          +{task.activenessPoints} Activeness · +{task.memberXp} XP
                        </p>
                      </div>

                      {task.completedToday ? (
                        <span className="min-h-[36px] px-3 rounded-xl bg-emerald-500/15 border border-emerald-500/35 text-emerald-300 text-xs font-bold inline-flex items-center gap-1 shrink-0">
                          <Check className="w-3.5 h-3.5" />
                          Done
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => void handleTaskGo(task.goAction)}
                          className="min-h-[38px] px-4 rounded-xl rivo-electric-gradient text-white text-xs font-bold shrink-0 cursor-pointer"
                        >
                          Go
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* -------------------------------------------------------------- */}
            {/* TAB 3: MEMBERS                                                 */}
            {/* -------------------------------------------------------------- */}
            {pageTab === 'MEMBERS' && (
              <div className="space-y-3">
                <div className="relative">
                  <Search className="w-4 h-4 text-[#91A1B5] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={memberSearch}
                    onChange={(e) => setMemberSearch(e.target.value)}
                    placeholder="Search family members..."
                    className="w-full h-11 pl-10 pr-3.5 rounded-xl bg-[#111A28] border border-[#24364A] focus:border-[#087FFF] focus:outline-none text-sm text-white"
                  />
                </div>

                <div className="rounded-2xl bg-[#111A28] border border-[#24364A] divide-y divide-[#24364A]/70 overflow-hidden">
                  {filteredMembers.map((member) => {
                    const isSelf = member.uid === rivoUser?.uid;
                    const canModerateThisMember =
                      !isSelf &&
                      ((detail.viewer.role === 'OWNER' && member.role !== 'OWNER') ||
                        (detail.viewer.role === 'ADMIN' && member.role === 'MEMBER'));

                    return (
                      <div
                        key={member.uid}
                        className="px-3.5 py-3 flex items-center justify-between gap-2.5"
                      >
                        <button
                          type="button"
                          onClick={() => onOpenUserProfile(member.uid)}
                          className="flex items-center gap-2.5 min-w-0 flex-1 text-left cursor-pointer group"
                        >
                          <div className="relative shrink-0">
                            <AvatarWithFrame
                              avatar={member.avatarUrl}
                              name={member.username}
                              frame={member.frameId || 'default'}
                              vipLevel={member.vipLevel}
                              size={42}
                              reserveMargin={false}
                            />
                            <span
                              aria-label={member.isOnline ? 'Online' : 'Offline'}
                              className={`w-3 h-3 rounded-full border-2 border-[#111A28] absolute bottom-0 right-0 ${
                                member.isOnline ? 'bg-emerald-400' : 'bg-[#4E6178]'
                              }`}
                            />
                          </div>

                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5 min-w-0">
                              <span className="text-xs sm:text-sm font-bold text-white group-hover:text-[#38B6FF] truncate">
                                {member.username}
                              </span>
                              <span
                                className={`text-[10px] font-bold px-1.5 py-0.5 rounded shrink-0 ${
                                  member.role === 'OWNER'
                                    ? 'bg-amber-500/20 text-amber-300'
                                    : member.role === 'ADMIN'
                                      ? 'bg-[#087FFF]/20 text-[#38B6FF]'
                                      : 'bg-white/5 text-[#91A1B5]'
                                }`}
                              >
                                {member.role === 'OWNER'
                                  ? 'Owner'
                                  : member.role === 'ADMIN'
                                    ? 'Admin'
                                    : 'Member'}
                              </span>
                              {member.isMuted && (
                                <VolumeX className="w-3.5 h-3.5 text-rose-400 shrink-0" />
                              )}
                            </div>
                            <p className="text-[11px] font-mono-num text-[#91A1B5] tabular-nums truncate">
                              Weekly: {member.weeklyContribution.toLocaleString()} · Lv.{member.userLevel}
                            </p>
                          </div>
                        </button>

                        {canModerateThisMember && (
                          <button
                            type="button"
                            onClick={() => setMemberActionTarget(member)}
                            className="min-h-[36px] px-3 rounded-xl bg-[#070A10] hover:bg-[#162336] border border-[#24364A] text-xs font-semibold text-[#C7D0DA] shrink-0 cursor-pointer"
                          >
                            Manage
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* -------------------------------------------------------------- */}
            {/* TAB 4: NEWS (Family News | World News)                         */}
            {/* -------------------------------------------------------------- */}
            {pageTab === 'NEWS' && (
              <div className="space-y-3">
                <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-[#111A28] border border-[#24364A]">
                  <button
                    type="button"
                    onClick={() => setNewsSubTab('FAMILY')}
                    className={`min-h-[38px] rounded-lg text-xs font-bold cursor-pointer ${
                      newsSubTab === 'FAMILY'
                        ? 'rivo-electric-gradient text-white'
                        : 'text-[#91A1B5] hover:text-white'
                    }`}
                  >
                    Family News
                  </button>
                  <button
                    type="button"
                    onClick={() => setNewsSubTab('WORLD')}
                    className={`min-h-[38px] rounded-lg text-xs font-bold cursor-pointer ${
                      newsSubTab === 'WORLD'
                        ? 'rivo-electric-gradient text-white'
                        : 'text-[#91A1B5] hover:text-white'
                    }`}
                  >
                    World News
                  </button>
                </div>

                {newsSubTab === 'FAMILY' ? (
                  <div className="rounded-2xl bg-[#111A28] border border-[#24364A] divide-y divide-[#24364A]/70">
                    {detail.familyNews.length === 0 ? (
                      <p className="p-6 text-center text-xs text-[#91A1B5]">
                        No family news events yet.
                      </p>
                    ) : (
                      detail.familyNews.map((item) => (
                        <div key={item.id} className="p-3.5 space-y-1">
                          <div className="flex items-center justify-between gap-2">
                            <p className="text-xs font-bold text-white truncate">{item.title}</p>
                            <span className="text-[10px] text-[#6E8096] shrink-0">
                              {formatRelativeTime(item.createdAt)}
                            </span>
                          </div>
                          <p className="text-xs text-[#C7D0DA] leading-snug">{item.body}</p>
                        </div>
                      ))
                    )}
                  </div>
                ) : (
                  <div className="rounded-2xl bg-[#111A28] border border-[#24364A] divide-y divide-[#24364A]/70">
                    {detail.worldNews.length === 0 ? (
                      <p className="p-6 text-center text-xs text-[#91A1B5]">
                        World family milestones and top weekly rankings will appear here.
                      </p>
                    ) : (
                      detail.worldNews.map((item) => (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => {
                            if (item.familyId && item.familyId !== detail.family.id) {
                              setSelectedFamilyId(item.familyId);
                              setPageTab('PROFILE');
                            }
                          }}
                          className="w-full p-3.5 text-left hover:bg-[#162336]/60 transition space-y-1 cursor-pointer"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <p className="text-xs font-bold text-amber-300 truncate">{item.title}</p>
                            <span className="text-[10px] text-[#6E8096] shrink-0">
                              {formatRelativeTime(item.createdAt)}
                            </span>
                          </div>
                          <p className="text-xs text-[#C7D0DA] leading-snug">{item.body}</p>
                        </button>
                      ))
                    )}
                  </div>
                )}
              </div>
            )}

            {/* -------------------------------------------------------------- */}
            {/* TAB 5: MANAGE (Owner & Admins only)                            */}
            {/* -------------------------------------------------------------- */}
            {pageTab === 'MANAGE' && detail.viewer.canManage && (
              <div className="space-y-4">
                {/* Application Queue */}
                <section className="rounded-2xl bg-[#111A28] border border-[#24364A] p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-bold text-white inline-flex items-center gap-2">
                      <UserPlus className="w-4 h-4 text-[#38B6FF]" />
                      <span>Pending Applications ({detail.applications.length})</span>
                    </h3>
                  </div>
                  {detail.applications.length === 0 ? (
                    <p className="text-xs text-[#91A1B5]">No pending join applications.</p>
                  ) : (
                    <div className="space-y-2">
                      {detail.applications.map((app) => (
                        <div
                          key={app.id}
                          className="rounded-xl bg-[#070A10] border border-[#24364A] p-3 flex flex-wrap items-center justify-between gap-2.5"
                        >
                          <button
                            type="button"
                            onClick={() => onOpenUserProfile(app.uid)}
                            className="flex items-center gap-2.5 min-w-0 flex-1 text-left cursor-pointer"
                          >
                            <AvatarWithFrame avatar={app.avatarUrl} name={app.username} size={36} reserveMargin={false} />
                            <div className="min-w-0">
                              <p className="text-xs font-bold text-white truncate">{app.username}</p>
                              <p className="text-[11px] font-mono-num text-[#91A1B5] truncate">
                                Lv.{app.userLevel} · {app.charmPoints.toLocaleString()} Charm
                              </p>
                              {app.note && (
                                <p className="text-[11px] text-[#C7D0DA] truncate mt-0.5">
                                  &ldquo;{app.note}&rdquo;
                                </p>
                              )}
                            </div>
                          </button>
                          <div className="flex items-center gap-2 shrink-0">
                            <button
                              type="button"
                              onClick={() => void handleReviewApplication(app.id, 'REJECT')}
                              className="min-h-[36px] px-3 rounded-lg bg-[#111A28] border border-[#24364A] text-xs font-semibold text-[#C7D0DA] hover:text-white cursor-pointer"
                            >
                              Reject
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleReviewApplication(app.id, 'APPROVE')}
                              className="min-h-[36px] px-3 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold cursor-pointer"
                            >
                              Approve
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </section>

                {/* Edit Family Info */}
                <form
                  onSubmit={handleSaveFamilyInfo}
                  className="rounded-2xl bg-[#111A28] border border-[#24364A] p-4 space-y-3"
                >
                  <h3 className="text-sm font-bold text-white">Edit Family Profile</h3>

                  <div className="space-y-1">
                    <label className="text-[11px] font-semibold text-[#91A1B5]">
                      Family Name {detail.viewer.role !== 'OWNER' ? '(Owner only)' : '(1 rename every 30 days)'}
                    </label>
                    <input
                      type="text"
                      minLength={3}
                      maxLength={16}
                      disabled={detail.viewer.role !== 'OWNER' || !detail.family.canRenameNow}
                      value={editName}
                      onChange={(e) => setEditName(e.target.value)}
                      className="w-full h-10 px-3 rounded-xl bg-[#070A10] border border-[#24364A] text-sm text-white disabled:opacity-50"
                    />
                    {detail.viewer.role === 'OWNER' && !detail.family.canRenameNow && detail.family.nextRenameAvailableAt && (
                      <p className="text-[11px] text-amber-300">
                        Next rename available on {new Date(detail.family.nextRenameAvailableAt).toLocaleDateString()}.
                      </p>
                    )}
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-[11px] font-semibold text-[#91A1B5]">Family Emblem (24 Presets)</label>
                    <div className="grid grid-cols-6 sm:grid-cols-8 gap-2 max-h-40 overflow-y-auto p-1">
                      {FAMILY_EMBLEM_PRESETS.map((preset) => (
                        <button
                          key={preset.id}
                          type="button"
                          onClick={() => {
                            setEditEmblemId(preset.id);
                            setEditEmblemUrl('');
                          }}
                          title={preset.name}
                          className={`p-1.5 rounded-xl border flex items-center justify-center cursor-pointer ${
                            editEmblemId === preset.id && !editEmblemUrl
                              ? 'bg-[#087FFF]/20 border-[#38B6FF]'
                              : 'bg-[#070A10] border-[#24364A]'
                          }`}
                        >
                          <FamilyEmblemArt emblemId={preset.id} size={34} />
                        </button>
                      ))}
                    </div>
                    <input
                      ref={editEmblemFileInputRef}
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        e.currentTarget.value = '';
                        void handleUploadFamilyEmblemFile(f, 'edit');
                      }}
                    />
                    <div className="flex flex-wrap items-center gap-2.5 pt-1">
                      {editEmblemUrl && (
                        <FamilyEmblemArt
                          emblemId={editEmblemId}
                          imageUrl={editEmblemUrl}
                          name={editName}
                          size={38}
                        />
                      )}
                      <button
                        type="button"
                        disabled={uploadingEditEmblem}
                        onClick={() => editEmblemFileInputRef.current?.click()}
                        className="min-h-[38px] px-3 rounded-xl bg-[#070A10] hover:bg-[#162336] border border-[#24364A] text-xs font-semibold text-[#C7D0DA] hover:text-white inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                      >
                        <Upload className="w-3.5 h-3.5 text-[#38B6FF]" />
                        <span>
                          {uploadingEditEmblem
                            ? 'Uploading...'
                            : editEmblemUrl
                              ? 'Replace Custom Emblem'
                              : 'Upload Custom Emblem (PNG / JPG / WebP)'}
                        </span>
                      </button>
                      {editEmblemUrl && (
                        <button
                          type="button"
                          onClick={() => setEditEmblemUrl('')}
                          className="min-h-[38px] px-3 rounded-xl bg-rose-500/10 border border-rose-500/35 text-xs font-semibold text-rose-200 cursor-pointer"
                        >
                          Remove
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="grid sm:grid-cols-2 gap-2.5">
                    <div>
                      <label className="text-[11px] font-semibold text-[#91A1B5]">Slogan</label>
                      <input
                        type="text"
                        maxLength={80}
                        value={editSlogan}
                        onChange={(e) => setEditSlogan(e.target.value)}
                        className="w-full h-10 px-3 rounded-xl bg-[#070A10] border border-[#24364A] text-xs text-white mt-1"
                      />
                    </div>
                    <div>
                      <label className="text-[11px] font-semibold text-[#91A1B5]">Country Tag</label>
                      <select
                        value={editCountryTag}
                        onChange={(e) => setEditCountryTag(e.target.value)}
                        className="w-full h-10 px-3 rounded-xl bg-[#070A10] border border-[#24364A] text-xs text-white mt-1"
                      >
                        {FAMILY_COUNTRY_TAGS.map((c) => (
                          <option key={c.code} value={c.code}>
                            {c.label} ({c.code})
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div>
                    <label className="text-[11px] font-semibold text-[#91A1B5]">Introduction</label>
                    <textarea
                      rows={3}
                      maxLength={360}
                      value={editIntro}
                      onChange={(e) => setEditIntro(e.target.value)}
                      className="w-full p-3 rounded-xl bg-[#070A10] border border-[#24364A] text-xs text-white resize-none mt-1"
                    />
                  </div>

                  <div className="space-y-2 pt-1">
                    <div className="grid sm:grid-cols-2 gap-2.5 items-end">
                      <div>
                        <label className="text-[11px] font-semibold text-[#91A1B5]">
                          Profile Tag Label (max {FAMILY_CONFIG.profileTagMaxLength} chars)
                        </label>
                        <input
                          type="text"
                          maxLength={FAMILY_CONFIG.profileTagMaxLength}
                          value={editCustomTagLabel}
                          onChange={(e) => setEditCustomTagLabel(e.target.value)}
                          placeholder={detail.family.name.slice(0, FAMILY_CONFIG.profileTagMaxLength)}
                          className="w-full h-10 px-3 rounded-xl bg-[#070A10] border border-[#24364A] text-xs text-white mt-1"
                        />
                      </div>
                      <div className="flex items-center gap-2 h-10 px-3 rounded-xl bg-[#070A10] border border-[#24364A]/80">
                        <span className="text-[11px] text-[#91A1B5] shrink-0">Preview:</span>
                        <FamilyProfileTag
                          familyId={detail.family.id}
                          name={detail.family.name}
                          customTagLabel={editCustomTagLabel.trim() || detail.family.name}
                          emblemId={editEmblemId}
                          emblemImageUrl={editEmblemUrl.trim() || null}
                          level={detail.family.level}
                          tagTier={editSelectedTagTier}
                          className="!h-8 !text-[12px] pointer-events-none"
                        />
                      </div>
                    </div>

                    <label className="block text-[11px] font-semibold text-[#91A1B5]">
                      Family Tag Tier (5 Tiers · Transparent)
                    </label>
                    <div className="grid grid-cols-2 sm:grid-cols-5 gap-1.5">
                      {FAMILY_TAG_TIERS.map((tier) => {
                        const unlocked = detail.family.level >= tier.minFamilyLevel;
                        const selected = editSelectedTagTier === tier.tier;
                        return (
                          <button
                            key={tier.tier}
                            type="button"
                            disabled={!unlocked}
                            onClick={() => setEditSelectedTagTier(tier.tier)}
                            className={`rounded-xl px-2 py-2 border text-center transition flex flex-col items-center gap-1 ${
                              selected
                                ? 'bg-[#087FFF]/20 border-[#38B6FF] cursor-pointer'
                                : unlocked
                                  ? 'bg-[#070A10] border-[#24364A] hover:border-[#38B6FF]/50 cursor-pointer'
                                  : 'bg-[#070A10]/40 border-[#24364A]/40 opacity-50 cursor-not-allowed'
                            }`}
                          >
                            <span
                              style={{
                                backgroundImage: tier.textGradient,
                                WebkitBackgroundClip: 'text',
                                backgroundClip: 'text',
                                color: 'transparent',
                              }}
                              className="text-xs font-extrabold"
                            >
                              {tier.name}
                            </span>
                            <span className="text-[9px] font-mono-num text-[#91A1B5]">
                              {unlocked ? `Lv.${tier.minFamilyLevel}+` : `Locked Lv.${tier.minFamilyLevel}`}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={savingManage}
                    className="min-h-[40px] px-4 rounded-xl rivo-electric-gradient text-white text-xs font-bold cursor-pointer disabled:opacity-45"
                  >
                    Save Profile Info
                  </button>
                </form>

                {/* Pinned Announcement Editor */}
                <section className="rounded-2xl bg-[#111A28] border border-[#24364A] p-4 space-y-3">
                  <h3 className="text-sm font-bold text-white">Pinned Announcement</h3>
                  <textarea
                    rows={2}
                    maxLength={240}
                    value={editAnnouncement}
                    onChange={(e) => setEditAnnouncement(e.target.value)}
                    placeholder="Write an announcement pinned to the Profile & Family Group Chat..."
                    className="w-full p-3 rounded-xl bg-[#070A10] border border-[#24364A] text-xs text-white resize-none"
                  />
                  <button
                    type="button"
                    disabled={savingManage}
                    onClick={() => void handleSaveAnnouncement()}
                    className="min-h-[40px] px-4 rounded-xl bg-[#087FFF] text-white text-xs font-bold cursor-pointer disabled:opacity-45"
                  >
                    Update Announcement
                  </button>
                </section>

                {/* Application Settings */}
                <section className="rounded-2xl bg-[#111A28] border border-[#24364A] p-4 space-y-3">
                  <h3 className="text-sm font-bold text-white">Application Settings</h3>
                  <div className="grid sm:grid-cols-2 gap-2.5">
                    <div>
                      <label className="text-[11px] font-semibold text-[#91A1B5]">Join Mode</label>
                      <select
                        value={editJoinMode}
                        onChange={(e) => setEditJoinMode(e.target.value as FamilyJoinMode)}
                        className="w-full h-10 px-3 rounded-xl bg-[#070A10] border border-[#24364A] text-xs text-white mt-1"
                      >
                        <option value="OPEN">Open (Direct Join)</option>
                        <option value="APPROVAL">Approval Needed</option>
                        <option value="CHARM">Required Charm</option>
                      </select>
                    </div>
                    {editJoinMode === 'CHARM' && (
                      <div>
                        <label className="text-[11px] font-semibold text-[#91A1B5]">Required Charm</label>
                        <input
                          type="number"
                          min={0}
                          value={editRequiredCharm}
                          onChange={(e) => setEditRequiredCharm(e.target.value)}
                          className="w-full h-10 px-3 rounded-xl bg-[#070A10] border border-[#24364A] text-xs font-mono-num text-white mt-1"
                        />
                      </div>
                    )}
                  </div>

                  <label className="flex items-center gap-2 text-xs text-[#C7D0DA] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={editFreeJoin}
                      onChange={(e) => setEditFreeJoin(e.target.checked)}
                    />
                    <span>Allow Free Join (skip manual approval when eligible)</span>
                  </label>

                  <button
                    type="button"
                    disabled={savingManage}
                    onClick={() => void handleSaveAppSettings()}
                    className="min-h-[40px] px-4 rounded-xl bg-[#087FFF] text-white text-xs font-bold cursor-pointer disabled:opacity-45"
                  >
                    Save Application Settings
                  </button>
                </section>

                {/* Roles Summary */}
                <section className="rounded-2xl bg-[#111A28] border border-[#24364A] p-4 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-bold text-white">Admins & Roles</h3>
                    <span className="text-xs font-mono-num text-[#38B6FF]">
                      {detail.members.filter((m) => m.role === 'ADMIN').length}/{detail.family.maxAdmins} Admins
                    </span>
                  </div>
                  <p className="text-xs text-[#91A1B5]">
                    Use the Members tab to promote/demote Admins (Owner only), mute, kick, or ban members.
                  </p>
                </section>

                {/* Banned Users */}
                {detail.bannedUsers.length > 0 && (
                  <section className="rounded-2xl bg-[#111A28] border border-[#24364A] p-4 space-y-2.5">
                    <h3 className="text-sm font-bold text-white">Banned Users ({detail.bannedUsers.length})</h3>
                    <div className="space-y-2">
                      {detail.bannedUsers.map((bu) => (
                        <div
                          key={bu.uid}
                          className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-[#070A10] border border-[#24364A]"
                        >
                          <div className="min-w-0">
                            <p className="text-xs font-bold text-white truncate">{bu.username}</p>
                            <p className="text-[10px] font-mono-num text-[#91A1B5]">{bu.rivoId}</p>
                          </div>
                          <button
                            type="button"
                            onClick={() => void handleUnban(bu.uid)}
                            className="min-h-[34px] px-3 rounded-lg bg-[#162336] text-xs font-semibold text-white cursor-pointer"
                          >
                            Unban
                          </button>
                        </div>
                      ))}
                    </div>
                  </section>
                )}

                {/* Owner-Only: Transfer Ownership & Disband */}
                {detail.viewer.role === 'OWNER' && (
                  <section className="rounded-2xl bg-[#111A28] border border-rose-500/35 p-4 space-y-4">
                    <div className="space-y-2">
                      <h3 className="text-sm font-bold text-white">Transfer Ownership</h3>
                      <div className="flex gap-2">
                        <select
                          value={transferTargetUid}
                          onChange={(e) => setTransferTargetUid(e.target.value)}
                          className="flex-1 min-w-0 h-10 px-3 rounded-xl bg-[#070A10] border border-[#24364A] text-xs text-white"
                        >
                          <option value="">Select new Owner...</option>
                          {detail.members
                            .filter((m) => m.uid !== rivoUser?.uid)
                            .map((m) => (
                              <option key={m.uid} value={m.uid}>
                                {m.username} ({m.role})
                              </option>
                            ))}
                        </select>
                        <button
                          type="button"
                          disabled={!transferTargetUid}
                          onClick={() => void handleTransferOwnership()}
                          className="min-h-[40px] px-3.5 rounded-xl bg-amber-500 text-[#11161F] text-xs font-extrabold disabled:opacity-40 cursor-pointer shrink-0"
                        >
                          Transfer
                        </button>
                      </div>
                    </div>

                    <div className="pt-3 border-t border-rose-500/25 space-y-2">
                      <h3 className="text-sm font-bold text-rose-300 flex items-center gap-1.5">
                        <AlertTriangle className="w-4 h-4" />
                        <span>Disband Family</span>
                      </h3>
                      <p className="text-xs text-[#C7D0DA]">
                        Disbanding permanently deletes this family and removes all members. Creation fee and treasury donations are not refunded. Type <strong className="text-white">{detail.family.name}</strong> to confirm.
                      </p>
                      <div className="flex gap-2">
                        <input
                          type="text"
                          value={disbandConfirmName}
                          onChange={(e) => setDisbandConfirmName(e.target.value)}
                          placeholder={detail.family.name}
                          className="flex-1 min-w-0 h-10 px-3 rounded-xl bg-[#070A10] border border-rose-500/40 text-xs text-white"
                        />
                        <button
                          type="button"
                          disabled={disbanding || disbandConfirmName.trim() !== detail.family.name}
                          onClick={() => void handleDisbandFamily()}
                          className="min-h-[40px] px-4 rounded-xl bg-rose-600 text-white text-xs font-bold disabled:opacity-40 cursor-pointer shrink-0"
                        >
                          {disbanding ? 'Disbanding...' : 'Disband'}
                        </button>
                      </div>
                    </div>
                  </section>
                )}

                {/* Management Audit Log */}
                <section className="rounded-2xl bg-[#111A28] border border-[#24364A] p-4 space-y-2.5">
                  <h3 className="text-sm font-bold text-white">Management Audit Log</h3>
                  {detail.auditLogs.length === 0 ? (
                    <p className="text-xs text-[#91A1B5]">No management actions logged yet.</p>
                  ) : (
                    <div className="space-y-1.5 max-h-56 overflow-y-auto">
                      {detail.auditLogs.slice(0, 30).map((log) => (
                        <div
                          key={log.id}
                          className="px-3 py-2 rounded-xl bg-[#070A10] border border-[#24364A]/70 text-xs space-y-0.5"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-semibold text-[#C7D0DA] truncate">{log.actorName}</span>
                            <span className="text-[10px] text-[#6E8096] shrink-0">
                              {formatRelativeTime(log.createdAt)}
                            </span>
                          </div>
                          <p className="text-[11px] text-[#91A1B5]">{log.summary}</p>
                        </div>
                      ))}
                    </div>
                  )}
                </section>
              </div>
            )}
          </>
        )}

        {/* Donate Modal */}
        {showDonateModal && renderDonateModal()}

        {/* Member Management Sheet */}
        {memberActionTarget && detail && (
          <div
            className="fixed inset-0 z-[75] bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-4"
            onClick={() => setMemberActionTarget(null)}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-sm rounded-2xl bg-[#111A28] border border-[#24364A] p-5 space-y-3 text-white shadow-2xl"
            >
              <div className="flex items-center justify-between">
                <div className="min-w-0">
                  <p className="text-sm font-bold truncate">{memberActionTarget.username}</p>
                  <p className="text-[11px] text-[#91A1B5]">{memberActionTarget.role}</p>
                </div>
                <button
                  type="button"
                  onClick={() => setMemberActionTarget(null)}
                  className="w-8 h-8 rounded-lg bg-[#070A10] flex items-center justify-center text-[#91A1B5] cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="space-y-2">
                {detail.viewer.role === 'OWNER' && (
                  <button
                    type="button"
                    onClick={() =>
                      void handleMemberRole(
                        memberActionTarget.uid,
                        memberActionTarget.role === 'ADMIN' ? 'MEMBER' : 'ADMIN'
                      )
                    }
                    className="w-full min-h-[44px] px-4 rounded-xl bg-[#070A10] hover:bg-[#162336] border border-[#24364A] text-xs font-bold text-[#38B6FF] text-left cursor-pointer"
                  >
                    {memberActionTarget.role === 'ADMIN' ? 'Demote to Member' : 'Promote to Admin'}
                  </button>
                )}

                <button
                  type="button"
                  onClick={() =>
                    void handleMemberMute(memberActionTarget.uid, !memberActionTarget.isMuted)
                  }
                  className="w-full min-h-[44px] px-4 rounded-xl bg-[#070A10] hover:bg-[#162336] border border-[#24364A] text-xs font-bold text-amber-300 text-left cursor-pointer"
                >
                  {memberActionTarget.isMuted ? 'Unmute in Family Chat' : 'Mute in Family Chat (60 min)'}
                </button>

                <button
                  type="button"
                  onClick={() => void handleMemberKickOrBan(memberActionTarget.uid, false)}
                  className="w-full min-h-[44px] px-4 rounded-xl bg-rose-500/12 hover:bg-rose-500/20 border border-rose-500/35 text-xs font-bold text-rose-200 text-left cursor-pointer"
                >
                  Remove from Family
                </button>

                <button
                  type="button"
                  onClick={() => void handleMemberKickOrBan(memberActionTarget.uid, true)}
                  className="w-full min-h-[44px] px-4 rounded-xl bg-rose-600/25 hover:bg-rose-600/35 border border-rose-500/50 text-xs font-bold text-rose-100 text-left cursor-pointer"
                >
                  Remove & Ban from Family
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Leave Confirmation Modal */}
        {showLeaveConfirm && detail && (
          <div
            className="fixed inset-0 z-[75] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
            onClick={() => setShowLeaveConfirm(false)}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-sm rounded-2xl bg-[#111A28] border border-[#24364A] p-5 space-y-4 text-white"
            >
              <h3 className="text-base font-bold">Leave {detail.family.name}?</h3>
              <p className="text-xs text-[#C7D0DA] leading-relaxed">
                You will lose access to the family group chat and profile family tag, and you must wait 24 hours before joining or creating another family.
              </p>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowLeaveConfirm(false)}
                  className="min-h-[40px] px-4 rounded-xl bg-[#070A10] border border-[#24364A] text-xs font-semibold text-[#91A1B5] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={leavingFamily}
                  onClick={() => void handleLeaveFamily()}
                  className="min-h-[40px] px-4 rounded-xl bg-rose-600 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                >
                  {leavingFamily ? 'Leaving...' : 'Leave Family'}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Report Family Modal */}
        {showReportModal && detail && (
          <div
            className="fixed inset-0 z-[75] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
            onClick={() => setShowReportModal(false)}
          >
            <form
              onSubmit={handleReportFamily}
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-md rounded-2xl bg-[#111A28] border border-[#24364A] p-5 space-y-4 text-white"
            >
              <h3 className="text-base font-bold flex items-center gap-2">
                <Flag className="w-4 h-4 text-rose-400" />
                <span>Report {detail.family.name}</span>
              </h3>
              <select
                value={reportReason}
                onChange={(e) => setReportReason(e.target.value)}
                className="w-full h-11 px-3 rounded-xl bg-[#070A10] border border-[#24364A] text-xs text-white"
              >
                <option>Harassment or abusive language</option>
                <option>Offensive family name, slogan, or emblem</option>
                <option>Scam or unauthorized coin solicitation</option>
                <option>Spam or policy violation</option>
              </select>
              <textarea
                rows={3}
                maxLength={320}
                value={reportDetails}
                onChange={(e) => setReportDetails(e.target.value)}
                placeholder="Share details for RIVO moderators..."
                className="w-full p-3 rounded-xl bg-[#070A10] border border-[#24364A] text-xs text-white resize-none"
              />
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowReportModal(false)}
                  className="min-h-[40px] px-4 rounded-xl bg-[#070A10] border border-[#24364A] text-xs font-semibold text-[#91A1B5] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={reporting}
                  className="min-h-[40px] px-4 rounded-xl bg-rose-600 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                >
                  {reporting ? 'Submitting...' : 'Submit Report'}
                </button>
              </div>
            </form>
          </div>
        )}

        {/* Apply Confirmation Dialog (also accessible from Family Page) */}
        {applyTarget && renderApplyDialog()}
      </div>
    );
  }

  // Shared Apply Confirmation Dialog
  function renderApplyDialog() {
    if (!applyTarget) return null;
    return (
      <div
        className="fixed inset-0 z-[80] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
        onClick={() => setApplyTarget(null)}
      >
        <div
          onClick={(e) => e.stopPropagation()}
          className="w-full max-w-sm rounded-2xl bg-[#111A28] border border-[#24364A] p-5 space-y-4 text-white shadow-2xl"
        >
          <h3 className="text-base font-bold">Apply to {applyTarget.name}</h3>
          <p className="text-xs sm:text-sm text-[#C7D0DA] leading-relaxed">
            You need to wait for the admin to approve the application
          </p>
          <input
            type="text"
            maxLength={120}
            value={applyNote}
            onChange={(e) => setApplyNote(e.target.value)}
            placeholder="Optional short intro for admins..."
            className="w-full h-10 px-3 rounded-xl bg-[#070A10] border border-[#24364A] text-xs text-white"
          />
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setApplyTarget(null)}
              className="min-h-[40px] px-4 rounded-xl bg-[#070A10] border border-[#24364A] text-xs font-semibold text-[#91A1B5] cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={submittingJoin}
              onClick={() => void submitJoinOrApply(applyTarget.id, applyNote)}
              className="min-h-[40px] px-4 rounded-xl rivo-electric-gradient text-white text-xs font-bold cursor-pointer disabled:opacity-50"
            >
              {submittingJoin ? 'Sending...' : 'Confirm'}
            </button>
          </div>
        </div>
      </div>
    );
  }

  // ==========================================================================
  // VIEW C: FAMILY HUB (Search + Family Ranking + Create + My Family + List)
  // ==========================================================================
  return (
    <div className="space-y-4">
      {/* Top Controls: Search + Family Ranking + Create */}
      <div className="space-y-2.5">
        <div className="flex items-center gap-2">
          <div className="relative flex-1 min-w-0">
            <Search className="w-4 h-4 text-[#91A1B5] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search families by name or ID..."
              className="w-full h-11 pl-10 pr-3 rounded-xl bg-[#111A28] border border-[#24364A] focus:border-[#087FFF] focus:outline-none text-sm text-white"
            />
          </div>

          <button
            type="button"
            onClick={() => setShowCreateModal(true)}
            className="min-h-[44px] px-3.5 rounded-xl rivo-electric-gradient text-white text-xs font-bold inline-flex items-center gap-1.5 shrink-0 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Create</span>
          </button>
        </div>

        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => onOpenRankings?.()}
            className="min-h-[40px] px-3.5 rounded-xl bg-[#111A28] hover:bg-[#162336] border border-[#24364A] text-xs font-bold text-amber-300 inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Trophy className="w-4 h-4 text-amber-400" />
            <span>Family Ranking</span>
            <ChevronRight className="w-3.5 h-3.5 text-[#91A1B5]" />
          </button>

          <span className="text-[11px] text-[#91A1B5] font-mono-num">
            Sorted by Weekly Activeness
          </span>
        </div>
      </div>

      {/* Rejoin Cooldown Notice */}
      {cooldownActive && hub?.leaveCooldownUntilMs && (
        <div className="rounded-xl bg-amber-500/10 border border-amber-400/35 px-3.5 py-2.5 flex items-center gap-2 text-xs text-amber-200">
          <Clock className="w-4 h-4 text-amber-300 shrink-0" />
          <span>
            24-hour family rejoin cooldown active ({formatCooldownRemaining(hub.leaveCooldownUntilMs)} remaining).
          </span>
        </div>
      )}

      {/* My Family Card pinned on top */}
      {hub?.myFamily && (
        <section className="rounded-2xl bg-gradient-to-r from-[#132238] to-[#111A28] border border-[#38B6FF]/45 p-4 space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-[#38B6FF]">
              My Family
            </span>
            <span className="text-[11px] font-mono-num text-amber-300 font-semibold">
              Weekly: {formatCompactCount(hub.myFamily.weeklyActiveness)}
            </span>
          </div>

          <div className="flex items-center gap-3">
            <FamilyEmblemArt
              emblemId={hub.myFamily.emblemId}
              imageUrl={hub.myFamily.emblemImageUrl}
              name={hub.myFamily.name}
              size={52}
            />
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5 min-w-0">
                <p className="text-sm sm:text-base font-bold text-white truncate">
                  {hub.myFamily.name}
                </p>
                <span
                  style={{
                    background: hub.myFamily.tagBg,
                    borderColor: hub.myFamily.tagBorder,
                    color: hub.myFamily.tagText,
                  }}
                  className="px-1.5 py-0.5 rounded border text-[10px] font-bold font-mono-num shrink-0"
                >
                  Lv.{hub.myFamily.level}
                </span>
              </div>
              <p className="text-[11px] font-mono-num text-[#91A1B5] truncate">
                ID: {hub.myFamily.numericId} · {hub.myFamily.memberCount}/{hub.myFamily.memberLimit}
              </p>
              {hub.myFamily.slogan && (
                <p className="text-xs text-[#C7D0DA] truncate mt-0.5">{hub.myFamily.slogan}</p>
              )}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => {
                setSelectedFamilyId(hub.myFamily!.id);
                setPageTab('PROFILE');
                setChatOpen(false);
              }}
              className="min-h-[40px] rounded-xl bg-[#070A10] hover:bg-[#162336] border border-[#24364A] text-xs font-bold text-white cursor-pointer"
            >
              Open Family
            </button>
            <button
              type="button"
              onClick={() => {
                setSelectedFamilyId(hub.myFamily!.id);
                setPageTab('PROFILE');
                setChatOpen(true);
              }}
              className="min-h-[40px] rounded-xl rivo-electric-gradient text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <MessageSquare className="w-3.5 h-3.5" />
              <span>Family Chat</span>
            </button>
          </div>
        </section>
      )}

      {/* Hub List */}
      {hubError && (
        <div className="rounded-xl bg-rose-500/10 border border-rose-500/35 p-3.5 text-xs text-rose-200">
          {hubError}
        </div>
      )}

      {hubLoading ? (
        <div className="space-y-2.5">
          {[0, 1, 2].map((i) => (
            <div
              key={i}
              className="h-24 rounded-2xl bg-[#111A28] border border-[#24364A]/70 animate-pulse"
            />
          ))}
        </div>
      ) : !hub || hub.families.length === 0 ? (
        <div className="rounded-2xl bg-[#111A28] border border-[#24364A] p-8 text-center space-y-2">
          <Shield className="w-8 h-8 text-[#38B6FF]/60 mx-auto" />
          <p className="text-sm font-bold text-white">No families found</p>
          <p className="text-xs text-[#91A1B5]">
            {searchQuery.trim()
              ? 'Try another family name or numeric ID.'
              : 'Create the first RIVO Family and build your crew!'}
          </p>
        </div>
      ) : (
        <div className="space-y-2.5">
          {hub.families.map((fam) => {
            const isFull = fam.memberCount >= fam.memberLimit;
            return (
              <div
                key={fam.id}
                className="rounded-2xl bg-[#111A28] border border-[#24364A] hover:border-[#38B6FF]/50 transition p-3.5 flex items-center gap-3"
              >
                <button
                  type="button"
                  onClick={() => {
                    setSelectedFamilyId(fam.id);
                    setPageTab('PROFILE');
                    setChatOpen(false);
                  }}
                  className="flex items-center gap-3 min-w-0 flex-1 text-left cursor-pointer"
                >
                  <FamilyEmblemArt
                    emblemId={fam.emblemId}
                    imageUrl={fam.emblemImageUrl}
                    name={fam.name}
                    size={50}
                  />
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className="text-sm font-bold text-white truncate">{fam.name}</span>
                      <span
                        style={{
                          background: fam.tagBg,
                          borderColor: fam.tagBorder,
                          color: fam.tagText,
                        }}
                        className="px-1.5 py-0.5 rounded border text-[10px] font-bold font-mono-num shrink-0"
                      >
                        Lv.{fam.level}
                      </span>
                    </div>
                    <p className="text-[11px] font-mono-num text-[#91A1B5] truncate">
                      ID: {fam.numericId} · {fam.memberCount}/{fam.memberLimit} · {formatCompactCount(fam.weeklyActiveness)} act
                    </p>
                    <p className="text-xs text-[#C7D0DA] truncate">
                      {fam.slogan || 'Active RIVO Family'}
                    </p>
                  </div>
                </button>

                <div className="shrink-0">
                  {fam.isMember ? (
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedFamilyId(fam.id);
                        setPageTab('PROFILE');
                        setChatOpen(false);
                      }}
                      className="min-h-[38px] px-3 rounded-xl bg-[#162336] border border-[#38B6FF]/45 text-xs font-bold text-[#38B6FF] cursor-pointer"
                    >
                      Open
                    </button>
                  ) : fam.hasPendingApplication ? (
                    <span className="min-h-[38px] px-3 rounded-xl bg-amber-500/15 border border-amber-400/35 text-xs font-bold text-amber-300 inline-flex items-center">
                      Applied
                    </span>
                  ) : alreadyInFamily || isFull || cooldownActive ? (
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedFamilyId(fam.id);
                        setPageTab('PROFILE');
                        setChatOpen(false);
                      }}
                      className="min-h-[38px] px-3 rounded-xl bg-[#070A10] border border-[#24364A] text-xs font-semibold text-[#91A1B5] cursor-pointer"
                    >
                      {isFull ? 'Full' : 'View'}
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={submittingJoin}
                      onClick={() =>
                        handleJoinOrApplyClick({
                          id: fam.id,
                          name: fam.name,
                          canDirectJoin: fam.canDirectJoin,
                          joinMode: fam.joinMode,
                          requiredCharm: fam.requiredCharm,
                        })
                      }
                      className="min-h-[38px] px-3.5 rounded-xl rivo-electric-gradient text-white text-xs font-bold cursor-pointer disabled:opacity-45"
                    >
                      {fam.canDirectJoin ? 'Join' : 'Apply'}
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Apply Confirmation Dialog */}
      {applyTarget && renderApplyDialog()}

      {/* Create Family Modal */}
      {showCreateModal && (
        <div
          className="fixed inset-0 z-[80] bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-3 sm:p-4"
          onClick={() => setShowCreateModal(false)}
        >
          <form
            onSubmit={handleCreateFamily}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg max-h-[88vh] overflow-y-auto rounded-2xl bg-[#111A28] border border-[#24364A] p-5 space-y-4 text-white shadow-2xl"
          >
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="text-base sm:text-lg font-bold">Create a Family</h3>
                <p className="text-[11px] text-[#91A1B5]">
                  Become the Family Owner and grow up to 300 members
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                className="w-9 h-9 rounded-xl bg-[#070A10] flex items-center justify-center text-[#91A1B5] hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Requirements Checklist */}
            <div className="rounded-xl bg-[#070A10] border border-[#24364A] p-3 space-y-2 text-xs">
              <div className="flex items-center justify-between">
                <span className="text-[#91A1B5]">User Level {FAMILY_CONFIG.minCreateUserLevel}+</span>
                <span className={canCreateLevel ? 'text-emerald-400 font-bold' : 'text-rose-300 font-bold'}>
                  Lv.{viewerLevel} {canCreateLevel ? '✓' : `(Need Lv.${FAMILY_CONFIG.minCreateUserLevel})`}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-[#91A1B5]">Not in a family</span>
                <span className={!alreadyInFamily ? 'text-emerald-400 font-bold' : 'text-rose-300 font-bold'}>
                  {!alreadyInFamily ? 'Ready ✓' : 'Leave current family first'}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-[#91A1B5]">Creation Fee</span>
                <span className="inline-flex items-center gap-1 font-mono-num font-bold text-[#F5C542]">
                  <CoinIcon size="xs" />
                  {FAMILY_CONFIG.creationFeeCoins.toLocaleString()} RIVO Coins
                </span>
              </div>
              <div className="flex items-center justify-between pt-1 border-t border-[#24364A]">
                <span className="text-[#91A1B5]">Your Balance</span>
                <div className="flex items-center gap-2">
                  <span className={`font-mono-num font-bold ${canCreateCoins ? 'text-white' : 'text-amber-300'}`}>
                    {(wallet?.balance ?? 0).toLocaleString()}
                  </span>
                  {!canCreateCoins && (
                    <button
                      type="button"
                      onClick={() => {
                        setShowCreateModal(false);
                        onOpenWallet();
                      }}
                      className="px-2 py-0.5 rounded bg-[#087FFF] text-white text-[10px] font-bold cursor-pointer"
                    >
                      Recharge
                    </button>
                  )}
                </div>
              </div>
            </div>

            {/* Name */}
            <div className="space-y-1">
              <label className="text-[11px] font-semibold text-[#91A1B5]">
                Family Name (3–16 characters, unique)
              </label>
              <input
                type="text"
                required
                minLength={FAMILY_CONFIG.nameMinLength}
                maxLength={FAMILY_CONFIG.nameMaxLength}
                value={createName}
                onChange={(e) => setCreateName(e.target.value)}
                placeholder="e.g. Royal Falcons"
                className="w-full h-11 px-3.5 rounded-xl bg-[#070A10] border border-[#24364A] text-sm text-white"
              />
            </div>

            {/* 24 Emblem Presets */}
            <div className="space-y-1.5">
              <label className="text-[11px] font-semibold text-[#91A1B5]">
                Choose Family Emblem (24 Presets)
              </label>
              <div className="grid grid-cols-6 sm:grid-cols-8 gap-2 max-h-40 overflow-y-auto p-1">
                {FAMILY_EMBLEM_PRESETS.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => {
                      setCreateEmblemId(preset.id);
                      setCreateCustomEmblemUrl('');
                    }}
                    title={preset.name}
                    className={`p-1.5 rounded-xl border flex items-center justify-center cursor-pointer transition ${
                      createEmblemId === preset.id && !createCustomEmblemUrl
                        ? 'bg-[#087FFF]/20 border-[#38B6FF]'
                        : 'bg-[#070A10] border-[#24364A]'
                    }`}
                  >
                    <FamilyEmblemArt emblemId={preset.id} size={34} />
                  </button>
                ))}
              </div>
              <input
                ref={createEmblemFileInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  e.currentTarget.value = '';
                  void handleUploadFamilyEmblemFile(f, 'create');
                }}
              />
              <div className="flex flex-wrap items-center gap-2.5 pt-1">
                {createCustomEmblemUrl && (
                  <FamilyEmblemArt
                    emblemId={createEmblemId}
                    imageUrl={createCustomEmblemUrl}
                    name={createName}
                    size={38}
                  />
                )}
                <button
                  type="button"
                  disabled={uploadingCreateEmblem}
                  onClick={() => createEmblemFileInputRef.current?.click()}
                  className="min-h-[38px] px-3 rounded-xl bg-[#070A10] hover:bg-[#162336] border border-[#24364A] text-xs font-semibold text-[#C7D0DA] hover:text-white inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  <Upload className="w-3.5 h-3.5 text-[#38B6FF]" />
                  <span>
                    {uploadingCreateEmblem
                      ? 'Uploading...'
                      : createCustomEmblemUrl
                        ? 'Replace Custom Emblem'
                        : 'Upload Custom Emblem (PNG / JPG / WebP)'}
                  </span>
                </button>
                {createCustomEmblemUrl && (
                  <button
                    type="button"
                    onClick={() => setCreateCustomEmblemUrl('')}
                    className="min-h-[38px] px-3 rounded-xl bg-rose-500/10 border border-rose-500/35 text-xs font-semibold text-rose-200 cursor-pointer"
                  >
                    Remove
                  </button>
                )}
              </div>
            </div>

            {/* Slogan & Intro */}
            <div className="space-y-1">
              <label className="text-[11px] font-semibold text-[#91A1B5]">Slogan (one line)</label>
              <input
                type="text"
                maxLength={80}
                value={createSlogan}
                onChange={(e) => setCreateSlogan(e.target.value)}
                placeholder="Voice nights, games & great vibes"
                className="w-full h-10 px-3.5 rounded-xl bg-[#070A10] border border-[#24364A] text-xs text-white"
              />
            </div>

            <div className="space-y-1">
              <label className="text-[11px] font-semibold text-[#91A1B5]">Introduction</label>
              <textarea
                rows={2}
                maxLength={360}
                value={createIntro}
                onChange={(e) => setCreateIntro(e.target.value)}
                placeholder="Tell new members about your family schedule and rules..."
                className="w-full p-3 rounded-xl bg-[#070A10] border border-[#24364A] text-xs text-white resize-none"
              />
            </div>

            {/* Join Mode & Country */}
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="text-[11px] font-semibold text-[#91A1B5]">Join Mode</label>
                <select
                  value={createJoinMode}
                  onChange={(e) => setCreateJoinMode(e.target.value as FamilyJoinMode)}
                  className="w-full h-10 px-3 rounded-xl bg-[#070A10] border border-[#24364A] text-xs text-white mt-1"
                >
                  <option value="OPEN">Open</option>
                  <option value="APPROVAL">Approval needed</option>
                  <option value="CHARM">Required charm</option>
                </select>
              </div>
              <div>
                <label className="text-[11px] font-semibold text-[#91A1B5]">Country Tag</label>
                <select
                  value={createCountryTag}
                  onChange={(e) => setCreateCountryTag(e.target.value)}
                  className="w-full h-10 px-3 rounded-xl bg-[#070A10] border border-[#24364A] text-xs text-white mt-1"
                >
                  {FAMILY_COUNTRY_TAGS.map((c) => (
                    <option key={c.code} value={c.code}>
                      {c.label} ({c.code})
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {createJoinMode === 'CHARM' && (
              <div>
                <label className="text-[11px] font-semibold text-[#91A1B5]">Required Charm</label>
                <input
                  type="number"
                  min={0}
                  value={createRequiredCharm}
                  onChange={(e) => setCreateRequiredCharm(e.target.value)}
                  className="w-full h-10 px-3 rounded-xl bg-[#070A10] border border-[#24364A] text-xs font-mono-num text-white mt-1"
                />
              </div>
            )}

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                className="min-h-[42px] px-4 rounded-xl bg-[#070A10] border border-[#24364A] text-xs font-semibold text-[#91A1B5] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={
                  creatingFamily ||
                  !canCreateLevel ||
                  !canCreateCoins ||
                  alreadyInFamily ||
                  cooldownActive ||
                  createName.trim().length < FAMILY_CONFIG.nameMinLength
                }
                className="min-h-[42px] px-5 rounded-xl rivo-electric-gradient text-white text-xs font-bold disabled:opacity-40 cursor-pointer inline-flex items-center gap-1.5"
              >
                <CoinIcon size="xs" />
                <span>
                  {creatingFamily
                    ? 'Creating...'
                    : `Create (${FAMILY_CONFIG.creationFeeCoins.toLocaleString()})`}
                </span>
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
