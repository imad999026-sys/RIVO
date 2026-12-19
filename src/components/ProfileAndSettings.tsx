import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  addDoc,
  collection,
  doc,
  getDoc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  AlertTriangle,
  ArrowLeft,
  Award,
  Ban,
  BarChart3,
  Bell,
  Camera,
  Check,
  ChevronRight,
  Copy,
  Crown,
  Eye,
  FileText,
  Gift,
  Globe,
  Heart,
  Home,
  Image as ImageIcon,
  LifeBuoy,
  LogOut,
  Palette,
  Settings,
  Share2,
  Shield,
  ShoppingBag,
  Sparkles,
  Trash2,
  Trophy,
  UserPlus,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { apiRequest, rivoSocket } from '../lib/api';
import { useShowChatBubblesSetting } from '../lib/chatBubbleCache';
import { ChatBubblesSection } from './ChatBubblesSection';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { useAuth } from '../context/AuthContext';
import { resolveUserLevelProgress } from '../config/levelConfig';
import { LevelCrownIcon } from './LevelBadge';
import { getEffectiveVipLevel, getSafeFrameId, getSafeNameColor, hasActiveVip } from '../config/economyConfig';
import {
  RIVO_ASSETS,
  RivoAvatar,
  RivoImage,
  RivoUsername,
} from './RivoBrand';
import { CoinIcon } from './CoinIcon';
import { RivoVipBadge, formatCharmCountShort, getCharmBatchInfo } from './RivoBadges';
import { ProfileMediaCropModal } from './ProfileMediaCropModal';
import { CreateGiftScreen } from './CreateGiftScreen';
import { HelpSupportSheet } from './HelpSupportSheet';
import { CollectibleBadgeGallery } from './CollectibleBadgeGallery';
import { MomentsSystem } from './MomentsSystem';
import { LegalAndSafetyModal, type LegalDocKind } from './LegalAndSafetyScreens';
import { DeveloperDebugLogCard } from './DeveloperDebugLog';
import {
  useGraphicsQuality,
  type GraphicsQualityPreference,
} from '../lib/graphicsSettings';
import { PWAInstallButton } from './PWAComponents';
import { RivoGiftStoreSheet, type GiftRecipientOption } from './RivoGiftStoreSheet';
import {
  UnifiedLightProfileView,
  type TagPickerFriendOption,
} from './UnifiedLightProfileView';
import {
  MeHubScreen,
  ParentalControlScreen,
  SecurityCenterScreen,
} from './MeHubSections';
import {
  countNewVisitors,
  dismissMeOffer,
  emitMeUnreadDot,
  isMeOfferDismissed,
  markVisitorsSeen,
} from '../lib/parentalControl';
import type { ActiveGiftVisual } from './GiftAnimationOverlay';
import {
  VIP_ENTRANCE_CONFIG,
  VipEntranceBanner,
  getVipEntranceConfig,
  useVipEntranceQueue,
} from './VipEntranceBanner';
import type {
  CollectibleBadgesMeResponse,
  GiftTransaction,
  ProfileVisitorRecord,
  PublicUserProfilePayload,
  UserGender,
  VipProgressionSummary,
} from '../types/rivo';

const PROFILE_COUNTRY_OPTIONS: { code: string; name: string; flag: string }[] = [
  { code: 'IN', name: 'India', flag: '🇮🇳' },
  { code: 'US', name: 'United States', flag: '🇺🇸' },
  { code: 'GB', name: 'United Kingdom', flag: '🇬🇧' },
  { code: 'AE', name: 'UAE', flag: '🇦🇪' },
  { code: 'SG', name: 'Singapore', flag: '🇸🇬' },
  { code: 'CA', name: 'Canada', flag: '🇨🇦' },
  { code: 'AU', name: 'Australia', flag: '🇦🇺' },
  { code: 'DE', name: 'Germany', flag: '🇩🇪' },
  { code: 'JP', name: 'Japan', flag: '🇯🇵' },
  { code: 'KR', name: 'South Korea', flag: '🇰🇷' },
  { code: 'ID', name: 'Indonesia', flag: '🇮🇩' },
  { code: 'SA', name: 'Saudi Arabia', flag: '🇸🇦' },
  { code: 'GLOBAL', name: 'Global', flag: '🌐' },
];

type ProfileView =
  | 'DASHBOARD'
  | 'FULL_PROFILE'
  | 'MOMENTS'
  | 'STATS'
  | 'VISITORS'
  | 'INVITE'
  | 'COLLECTIBLE_BADGES'
  | 'CONTRIBUTIONS'
  | 'CREATE_GIFT'
  | 'MY_GIFTS'
  | 'LANGUAGE'
  | 'PARENTAL'
  | 'SECURITY'
  | 'SETTINGS';

const COSMETIC_CATALOG: Record<string, { label: string; kind: 'frame' | 'bg' | 'entrance' }> = {
  default: { label: 'Obsidian Ring', kind: 'frame' },
  obsidian: { label: 'Obsidian Slate', kind: 'bg' },
  royal_horizon: { label: 'Royal Sapphire Horizon', kind: 'bg' },
  none: { label: 'Standard Arrival', kind: 'entrance' },
};

const LANGUAGE_OPTIONS: { code: string; label: string; native: string; region: string }[] = [
  { code: 'en-IN', label: 'English (India)', native: 'English', region: 'India · INR (₹)' },
  { code: 'hi-IN', label: 'Hindi', native: 'हिन्दी', region: 'India · INR (₹)' },
  { code: 'en-US', label: 'English (Global)', native: 'English (US)', region: 'International' },
  { code: 'ta-IN', label: 'Tamil', native: 'தமிழ்', region: 'India' },
  { code: 'te-IN', label: 'Telugu', native: 'తెలుగు', region: 'India' },
  { code: 'bn-IN', label: 'Bengali', native: 'বাংলা', region: 'India' },
  { code: 'mr-IN', label: 'Marathi', native: 'मराठी', region: 'India' },
  { code: 'ar-AE', label: 'Arabic', native: 'العربية', region: 'Middle East' },
];

interface UserMomentItem {
  id: string;
  authorId: string;
  authorName: string;
  authorAvatar?: string;
  content: string;
  mediaType: 'NONE' | 'IMAGE' | 'VIDEO' | 'VOICE';
  mediaUrl: string;
  isStory: boolean;
  likesCount: number;
  commentsCount: number;
  visibility: 'PUBLIC' | 'FRIENDS';
  createdAt?: { seconds?: number };
}

interface ContributionsPayload {
  totalGiftsSentCount: number;
  totalEligibleCoinsSpent: number;
  vipPoints: number;
  vipLevel: number;
  vipCoinRemainder: number;
  coinsToNextVipPoint: number;
  progression: VipProgressionSummary;
  transactions: GiftTransaction[];
}

export function ProfileAndSettings({
  showBackButton = false,
  onOpenWallet,
  onOpenVip,
  onOpenShop,
  onOpenPlayShow,
  onOpenRankings,
  onOpenOnlineFriends,
  onOpenAdmin,
  onOpenPublicProfile,
  onOpenCoupleHome,
  onOpenMarriageHall,
  onOpenRoom,
  onOpenFamily,
  onBackToHome,
  onTriggerGiftVisual,
}: {
  showBackButton?: boolean;
  onOpenWallet: () => void;
  onOpenVip: () => void;
  onOpenShop: () => void;
  onOpenPlayShow: () => void;
  onOpenRankings: () => void;
  onOpenOnlineFriends: () => void;
  onOpenAdmin: () => void;
  onOpenPublicProfile: (uid: string) => void;
  onOpenCoupleHome?: () => void;
  onOpenMarriageHall?: () => void;
  onOpenRoom?: (roomId: string) => void;
  onOpenFamily?: (familyId: string) => void;
  onBackToHome?: () => void;
  onTriggerGiftVisual?: (visual: ActiveGiftVisual | null) => void;
}) {
  const {
    rivoUser,
    wallet,
    adminRole,
    refreshAccount,
    signOutOtherDevices,
    logout,
    deleteAccount,
  } = useAuth();
  const [showChatBubbles, setShowChatBubbles] = useShowChatBubblesSetting();

  const [activeView, setActiveView] = useState<ProfileView>('DASHBOARD');
  const [mediaModalKind, setMediaModalKind] = useState<'avatar' | 'cover' | null>(null);

  // Dashboard live metrics & sub-view data
  const [publicSummary, setPublicSummary] = useState<PublicUserProfilePayload | null>(null);
  const [loadingSummary, setLoadingSummary] = useState<boolean>(true);
  const [myMoments, setMyMoments] = useState<UserMomentItem[]>([]);


  // Own profile light Edit Profile modal & Gift/Tag Store sheet
  const [showEditProfileModal, setShowEditProfileModal] = useState(false);
  const [editSignature, setEditSignature] = useState(rivoUser?.signature || rivoUser?.bio || '');
  const [editGender, setEditGender] = useState<UserGender>(rivoUser?.gender || 'UNDISCLOSED');
  const [editCountryCode, setEditCountryCode] = useState<string>(rivoUser?.countryCode || 'IN');
  const [savingQuickProfile, setSavingQuickProfile] = useState(false);
  const [giftSheetState, setGiftSheetState] = useState<{
    open: boolean;
    recipient: GiftRecipientOption | null;
    initialTab: 'Gift' | 'Tags';
    initialTagId: string | null;
  }>({
    open: false,
    recipient: null,
    initialTab: 'Gift',
    initialTagId: null,
  });

  const [visitors, setVisitors] = useState<ProfileVisitorRecord[]>([]);
  const [visitorsLoading, setVisitorsLoading] = useState(false);
  const [visitorsSeenRevision, setVisitorsSeenRevision] = useState(0);
  const [offerDismissed, setOfferDismissed] = useState<boolean>(() =>
    rivoUser?.uid ? isMeOfferDismissed(rivoUser.uid) : false
  );

  const [contributions, setContributions] = useState<ContributionsPayload | null>(null);
  const [contributionsLoading, setContributionsLoading] = useState(false);
  const [suggestionCategory, setSuggestionCategory] = useState<'FEATURE' | 'BUG' | 'EVENT' | 'OTHER'>('FEATURE');
  const [suggestionMessage, setSuggestionMessage] = useState('');
  const [submittingSuggestion, setSubmittingSuggestion] = useState(false);
  const [suggestionFeedback, setSuggestionFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [photoProtectionSaving, setPhotoProtectionSaving] = useState(false);

  const [collectibleBadges, setCollectibleBadges] =
    useState<CollectibleBadgesMeResponse | null>(null);
  const [collectibleBadgesLoading, setCollectibleBadgesLoading] = useState(false);

  // Invite copy state
  const [copiedInvite, setCopiedInvite] = useState(false);
  const [copiedRivoId, setCopiedRivoId] = useState(false);

  // Settings & Cosmetics state
  const [username, setUsername] = useState(rivoUser?.username || '');
  const [bio, setBio] = useState(rivoUser?.bio || '');
  const [frameId, setFrameId] = useState(rivoUser?.frameId || 'default');
  const {
    preference: graphicsPref,
    effectiveQuality: effectiveGraphics,
    caps: graphicsCaps,
    setPreference: setGraphicsPref,
  } = useGraphicsQuality();
  const [nameColor, setNameColor] = useState(rivoUser?.nameColor || '#FFFFFF');
  const [backgroundId, setBackgroundId] = useState(rivoUser?.backgroundId || 'obsidian');
  const [entranceEffectId, setEntranceEffectId] = useState(rivoUser?.entranceEffectId || 'none');
  const [language, setLanguage] = useState(rivoUser?.language || 'en-IN');
  const [privacyOnlineVisible, setPrivacyOnlineVisible] = useState(true);
  const [privacyAllowMessages, setPrivacyAllowMessages] = useState(true);
  const [privacyShowRelationships, setPrivacyShowRelationships] = useState(true);
  const [showCpInRooms, setShowCpInRooms] = useState(true);
  const [showTagsInRooms, setShowTagsInRooms] = useState(true);
  const [roomLinkPreference, setRoomLinkPreference] = useState<'CP' | 'TAG'>('CP');
  const [privacyShowMoments, setPrivacyShowMoments] = useState(true);
  const [privacyInvisibleVisitor, setPrivacyInvisibleVisitor] = useState(false);
  const [privacyPhotoProtection, setPrivacyPhotoProtection] = useState(false);
  const [privacyShowInGuardRankings, setPrivacyShowInGuardRankings] = useState(true);
  const [audioNoiseSuppression, setAudioNoiseSuppression] = useState(true);
  const [notifyGifts, setNotifyGifts] = useState(true);
  const [notifyMessages, setNotifyMessages] = useState(true);

  // Help & Support bottom-sheet + Play Store legal/safety & account deletion state
  const [showHelpSupport, setShowHelpSupport] = useState(false);
  const [legalDoc, setLegalDoc] = useState<LegalDocKind | null>(null);
  const [blockedUsers, setBlockedUsers] = useState<
    { uid: string; username: string; rivoId?: string }[]
  >([]);
  const [unblockingUid, setUnblockingUid] = useState<string | null>(null);
  const [showDeleteAccountModal, setShowDeleteAccountModal] = useState(false);
  const [deleteConfirmText, setDeleteConfirmText] = useState('');
  const [deletingAccount, setDeletingAccount] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  // VIP Effect Preview state (Profile > Settings)
  const [previewVipLevel, setPreviewVipLevel] = useState<number>(() =>
    Math.max(1, Math.min(15, rivoUser?.vipLevel || 10))
  );
  const [previewUsername, setPreviewUsername] = useState<string>(() => rivoUser?.username || 'sheikh');
  const [previewNotice, setPreviewNotice] = useState<string | null>(null);
  const {
    queue: previewEntranceQueue,
    enqueue: enqueuePreviewEntrance,
    enqueueMany: enqueueManyPreviewEntrances,
    handleComplete: handlePreviewEntranceComplete,
  } = useVipEntranceQueue();

  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const flashNotice = useCallback((msg: string) => {
    setError(null);
    setNotice(msg);
    window.setTimeout(() => {
      setNotice((curr) => (curr === msg ? null : curr));
    }, 3500);
  }, []);

  // Sync local settings state when rivoUser changes
  useEffect(() => {
    if (!rivoUser) return;
    setUsername(rivoUser.username);
    setBio(rivoUser.bio);
    setFrameId(rivoUser.frameId);
    setNameColor(rivoUser.nameColor);
    setBackgroundId(rivoUser.backgroundId);

    const unsub = rivoSocket.subscribe((msg) => {
      if (
        msg.type === 'marriage:updated' ||
        msg.type === 'couple:background_updated' ||
        msg.type === 'profile:gift_updated' ||
        msg.type === 'user:level_up' ||
        msg.type === 'relationship_tag:responded' ||
        msg.type === 'badge:lit'
      ) {
        apiRequest<PublicUserProfilePayload>(
          `/api/users/${encodeURIComponent(rivoUser.uid)}/public-profile`
        )
          .then((res) => setPublicSummary(res))
          .catch(() => {});
        apiRequest<CollectibleBadgesMeResponse>('/api/badges/me')
          .then((res) => setCollectibleBadges(res))
          .catch(() => {});
      }
    });
    const onOpenBadgeGallery = () => {
      setActiveView('COLLECTIBLE_BADGES');
    };
    window.addEventListener('rivo:open-badge-gallery', onOpenBadgeGallery);
    return () => {
      unsub();
      window.removeEventListener('rivo:open-badge-gallery', onOpenBadgeGallery);
    };
  }, [rivoUser]);

  // Keep remaining user preferences synced cleanly
  useEffect(() => {
    if (!rivoUser) return;
    setEntranceEffectId(rivoUser.entranceEffectId);
    setLanguage(rivoUser.language || 'en-IN');
    setPrivacyOnlineVisible(rivoUser.privacyOnlineVisible ?? true);
    setPrivacyAllowMessages(rivoUser.privacyAllowMessages ?? true);
    setPrivacyShowRelationships(rivoUser.privacyShowRelationships ?? true);
    setShowCpInRooms(rivoUser.showCpInRooms ?? true);
    setShowTagsInRooms(rivoUser.showTagsInRooms ?? true);
    setRoomLinkPreference(rivoUser.roomLinkPreference === 'TAG' ? 'TAG' : 'CP');
    setPrivacyShowMoments(rivoUser.privacyShowMoments ?? true);
    setPrivacyInvisibleVisitor(Boolean(rivoUser.privacyInvisibleVisitor));
    setPrivacyPhotoProtection(Boolean(rivoUser.privacyPhotoProtection));
    setPrivacyShowInGuardRankings(rivoUser.privacyShowInGuardRankings ?? true);

    getDoc(doc(db, 'users', rivoUser.uid, 'private', 'account'))
      .then((snap) => {
        if (snap.exists()) {
          const d = snap.data();
          setLanguage(String(d.language || rivoUser.language || 'en-IN'));
          setPrivacyOnlineVisible(
            Boolean(d.privacyOnlineVisible ?? rivoUser.privacyOnlineVisible ?? true)
          );
          setPrivacyAllowMessages(
            Boolean(d.privacyAllowMessages ?? rivoUser.privacyAllowMessages ?? true)
          );
          setAudioNoiseSuppression(Boolean(d.audioNoiseSuppression ?? true));
          setNotifyGifts(Boolean(d.notifyGifts ?? true));
          setNotifyMessages(Boolean(d.notifyMessages ?? true));
        }
      })
      .catch(() => {});
  }, [rivoUser]);

  const loadCollectibleBadges = useCallback(async () => {
    if (!rivoUser) return;
    setCollectibleBadgesLoading(true);
    try {
      const res = await apiRequest<CollectibleBadgesMeResponse>('/api/badges/me');
      setCollectibleBadges(res);
    } catch {
      // Non-blocking
    } finally {
      setCollectibleBadgesLoading(false);
    }
  }, [rivoUser]);

  // Fetch accurate server XP/level & visitor/badge counts for Dashboard
  const loadDashboardMeta = useCallback(async () => {
    if (!rivoUser) return;
    try {
      const [pubRes, visRes, badgesRes] = await Promise.all([
        apiRequest<PublicUserProfilePayload>(
          `/api/users/${encodeURIComponent(rivoUser.uid)}/public-profile`
        ).catch(() => null),
        apiRequest<{ visitors: ProfileVisitorRecord[] }>('/api/profile/visitors').catch(() => ({
          visitors: [],
        })),
        apiRequest<CollectibleBadgesMeResponse>('/api/badges/me').catch(() => null),
      ]);
      if (pubRes) setPublicSummary(pubRes);
      setVisitors(visRes.visitors || []);
      if (badgesRes) {
        setCollectibleBadges(badgesRes);
      }
    } catch {
      // Non-blocking enrichment
    } finally {
      setLoadingSummary(false);
    }
  }, [rivoUser]);

  useEffect(() => {
    void loadDashboardMeta();
  }, [loadDashboardMeta]);

  // Subscribe to user's own Moments in Firestore
  useEffect(() => {
    if (!rivoUser) return;
    const qMine = query(
      collection(db, 'moments'),
      where('authorId', '==', rivoUser.uid),
      limit(30)
    );
    const unsub = onSnapshot(
      qMine,
      (snap) => {
        const list = snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<UserMomentItem, 'id'>) }))
          .sort((a, b) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0));
        setMyMoments(list);
      },
      (err) => {
        try {
          handleFirestoreError(err, OperationType.LIST, 'moments');
        } catch {
          setMyMoments([]);
        }
      }
    );
    return () => unsub();
  }, [rivoUser]);

  // Load sub-view data on demand
  useEffect(() => {
    if (!rivoUser) return;
    if (activeView === 'VISITORS') {
      setVisitorsLoading(true);
      apiRequest<{ visitors: ProfileVisitorRecord[] }>('/api/profile/visitors')
        .then((res) => {
          const list = res.visitors || [];
          setVisitors(list);
          markVisitorsSeen(rivoUser.uid, list);
          setVisitorsSeenRevision((v) => v + 1);
          emitMeUnreadDot(false);
        })
        .catch(() => {})
        .finally(() => setVisitorsLoading(false));
    } else if (activeView === 'CONTRIBUTIONS' || activeView === 'STATS') {
      setContributionsLoading(true);
      apiRequest<ContributionsPayload>('/api/profile/contributions')
        .then((res) => setContributions(res))
        .catch(() => {})
        .finally(() => setContributionsLoading(false));
    } else if (activeView === 'COLLECTIBLE_BADGES') {
      void loadCollectibleBadges();
    } else if (activeView === 'SETTINGS') {
      apiRequest<{ blocked: { uid: string; username: string; rivoId?: string }[] }>(
        '/api/users/me/blocks'
      )
        .then((res) => setBlockedUsers(res.blocked || []))
        .catch(() => setBlockedUsers([]));
    }
  }, [activeView, rivoUser, loadCollectibleBadges]);

  // Keep Me tab red dot & offer dismissal synced per user
  useEffect(() => {
    if (!rivoUser?.uid) return;
    setOfferDismissed(isMeOfferDismissed(rivoUser.uid));
  }, [rivoUser?.uid]);

  const newVisitorsCount = useMemo(() => {
    if (!rivoUser?.uid) return 0;
    return countNewVisitors(rivoUser.uid, visitors);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rivoUser?.uid, visitors, visitorsSeenRevision]);

  useEffect(() => {
    emitMeUnreadDot(newVisitorsCount > 0);
  }, [newVisitorsCount]);

  if (!rivoUser) return null;

  const levelProgress = resolveUserLevelProgress(rivoUser);
  const currentUserLevel = levelProgress.level;
  const pointsInLevel = levelProgress.pointsInLevel;
  const pointsNeededForNext = levelProgress.pointsNeededForNext;
  const levelPct = levelProgress.progressPct;
  const charmInfo = getCharmBatchInfo(rivoUser.charmLevel, rivoUser.charmTier);
  const userHasActiveVip = hasActiveVip(rivoUser);
  const effectiveVipLevel = getEffectiveVipLevel(rivoUser);
  const effectiveAvatarFrameId = getSafeFrameId(rivoUser);
  const currentLangMeta =
    LANGUAGE_OPTIONS.find((l) => l.code === language) || LANGUAGE_OPTIONS[0];

  const ownedFrames = rivoUser.ownedCosmetics.filter(
    (c) => c === 'default' || c.startsWith('vip_frame_')
  );
  const ownedBgs = rivoUser.ownedCosmetics.filter(
    (c) => c === 'obsidian' || c === 'royal_horizon'
  );
  const ownedEntrances = rivoUser.ownedCosmetics.filter(
    (c) => c === 'none' || c.startsWith('vip_entrance_')
  );

  const inviteLink = `${window.location.origin}/?ref=${encodeURIComponent(rivoUser.rivoId)}`;

  const handleSaveLanguage = async (nextCode: string) => {
    setLanguage(nextCode);
    setSaving(true);
    setError(null);
    try {
      await Promise.all([
        apiRequest('/api/profile', {
          method: 'PATCH',
          body: { language: nextCode },
        }),
        updateDoc(doc(db, 'users', rivoUser.uid, 'private', 'account'), {
          language: nextCode,
          updatedAt: serverTimestamp(),
        }).catch(() => {}),
      ]);
      await refreshAccount();
      const found = LANGUAGE_OPTIONS.find((l) => l.code === nextCode);
      flashNotice(`Interface language updated to ${found?.label || nextCode}.`);
    } catch (err: any) {
      setError(err.message || 'Could not update language.');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveCosmetics = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      await apiRequest('/api/profile', {
        method: 'PATCH',
        body: { username, bio, frameId, nameColor, backgroundId, entranceEffectId },
      });
      await refreshAccount();
      flashNotice('Profile identity and owned cosmetics saved.');
    } catch (err: any) {
      setError(err.message || 'Could not save customization.');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      await Promise.all([
        updateDoc(doc(db, 'users', rivoUser.uid, 'private', 'account'), {
          language,
          privacyOnlineVisible,
          privacyAllowMessages,
          audioNoiseSuppression,
          notifyGifts,
          notifyMessages,
          updatedAt: serverTimestamp(),
        }).catch(() => {}),
        apiRequest('/api/profile', {
          method: 'PATCH',
          body: {
            language,
            privacyOnlineVisible,
            privacyAllowMessages,
            privacyShowRelationships,
            showCpInRooms,
            showTagsInRooms,
            roomLinkPreference,
            privacyShowMoments,
            privacyInvisibleVisitor,
            privacyPhotoProtection,
            privacyShowInGuardRankings,
          },
        }),
      ]);
      await refreshAccount();
      flashNotice('Privacy, audio, and notification preferences saved.');
    } catch (err: any) {
      setError(err.message || 'Could not update settings.');
    } finally {
      setSaving(false);
    }
  };

  const handleCopyInvite = () => {
    void navigator.clipboard?.writeText(
      `Join me on RIVO! Use my ID ${rivoUser.rivoId}: ${inviteLink}`
    );
    setCopiedInvite(true);
    flashNotice('Invite link copied to clipboard.');
    window.setTimeout(() => setCopiedInvite(false), 2000);
  };

  const handleCopyRivoId = () => {
    void navigator.clipboard?.writeText(rivoUser.rivoId);
    setCopiedRivoId(true);
    flashNotice(`Copied RIVO ID ${rivoUser.rivoId}`);
    window.setTimeout(() => setCopiedRivoId(false), 1800);
  };

  const renderSubHeader = (title: string, subtitle: string) => (
    <div className="flex items-center justify-between gap-3 pb-4 border-b border-[#24364A]">
      <div className="flex items-center gap-3 min-w-0">
        <button
          type="button"
          onClick={() => {
            setError(null);
            setActiveView('DASHBOARD');
          }}
          aria-label="Back to Profile Dashboard"
          className="min-h-[42px] min-w-[42px] rounded-xl bg-[#111A28] hover:bg-[#17253B] border border-[#24364A] flex items-center justify-center text-[#C7D0DA] hover:text-white transition-colors cursor-pointer shrink-0"
        >
          <ArrowLeft className="w-4 h-4" />
        </button>
        <div className="min-w-0">
          <h1 className="font-display text-xl sm:text-2xl font-bold text-white truncate">
            {title}
          </h1>
          <p className="text-xs text-[#91A1B5] truncate">{subtitle}</p>
        </div>
      </div>
    </div>
  );

  const friendOptionsForTagPicker = useMemo<TagPickerFriendOption[]>(() => {
    const map = new Map<string, TagPickerFriendOption>();
    (publicSummary?.topGuards || []).forEach((g) => {
      if (g.uid && g.uid !== rivoUser.uid) {
        map.set(g.uid, {
          uid: g.uid,
          username: g.username,
          avatarUrl: g.avatarUrl,
          rivoId: g.rivoId,
        });
      }
    });
    visitors.forEach((v) => {
      if (v.visitorUid && v.visitorUid !== rivoUser.uid && !map.has(v.visitorUid)) {
        map.set(v.visitorUid, {
          uid: v.visitorUid,
          username: v.visitorUsername,
          avatarUrl: v.visitorAvatarUrl,
          rivoId: v.visitorRivoId,
        });
      }
    });
    (publicSummary?.user?.savedRelationshipTags || rivoUser.savedRelationshipTags || []).forEach((t) => {
      if (t.partnerUid && t.partnerUid !== rivoUser.uid && !map.has(t.partnerUid)) {
        map.set(t.partnerUid, {
          uid: t.partnerUid,
          username: t.partnerName,
          avatarUrl: t.partnerAvatar,
        });
      }
    });
    return Array.from(map.values());
  }, [publicSummary?.topGuards, publicSummary?.user?.savedRelationshipTags, rivoUser.savedRelationshipTags, rivoUser.uid, visitors]);

  const handleShareOwnProfile = () => {
    const shareText = `${rivoUser.username} on RIVO (ID:${rivoUser.rivoId}) — ${window.location.origin}/?profile=${encodeURIComponent(rivoUser.rivoId)}`;
    void navigator.clipboard?.writeText(shareText);
    flashNotice('Profile link copied');
  };

  const handleSaveOwnSignature = async (nextSignature: string) => {
    await apiRequest('/api/profile', {
      method: 'PATCH',
      body: { signature: nextSignature },
    });
    await Promise.all([refreshAccount(), loadDashboardMeta()]);
    flashNotice('Signature updated');
  };

  const openQuickEditModal = () => {
    setUsername(publicSummary?.user?.username || rivoUser.username);
    setEditSignature(publicSummary?.user?.signature || rivoUser.signature || rivoUser.bio || '');
    setEditGender(publicSummary?.user?.gender || rivoUser.gender || 'UNDISCLOSED');
    setEditCountryCode(publicSummary?.user?.countryCode || rivoUser.countryCode || 'IN');
    setShowEditProfileModal(true);
  };

  const handleSaveQuickProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingQuickProfile(true);
    try {
      const country =
        PROFILE_COUNTRY_OPTIONS.find((c) => c.code === editCountryCode) ||
        PROFILE_COUNTRY_OPTIONS[0];
      await apiRequest('/api/profile', {
        method: 'PATCH',
        body: {
          username: username.trim(),
          signature: editSignature.trim(),
          gender: editGender,
          countryCode: country.code,
          countryName: country.name,
          privacyAllowMessages,
          privacyShowRelationships,
          privacyShowMoments,
          privacyOnlineVisible,
          privacyInvisibleVisitor,
          privacyPhotoProtection,
          privacyShowInGuardRankings,
        },
      });
      await updateDoc(doc(db, 'users', rivoUser.uid, 'private', 'account'), {
        privacyAllowMessages,
        privacyOnlineVisible,
        updatedAt: serverTimestamp(),
      }).catch(() => {});
      await Promise.all([refreshAccount(), loadDashboardMeta()]);
      setShowEditProfileModal(false);
      flashNotice('Profile updated');
    } catch (err: any) {
      setError(err?.message || 'Could not update profile.');
    } finally {
      setSavingQuickProfile(false);
    }
  };

  const handleTogglePhotoProtection = async () => {
    if (photoProtectionSaving) return;
    const nextVal = !privacyPhotoProtection;
    setPhotoProtectionSaving(true);
    setPrivacyPhotoProtection(nextVal);
    try {
      await apiRequest('/api/profile', {
        method: 'PATCH',
        body: { privacyPhotoProtection: nextVal },
      });
      await refreshAccount();
      flashNotice(
        nextVal
          ? 'Photo Protection is ON — your profile photos are protected.'
          : 'Photo Protection turned off.'
      );
    } catch (err: any) {
      setPrivacyPhotoProtection(!nextVal);
      setError(err?.message || 'Could not update Photo Protection.');
    } finally {
      setPhotoProtectionSaving(false);
    }
  };

  const handleClearCache = async (): Promise<string> => {
    let clearedCount = 0;
    try {
      if (typeof window !== 'undefined' && 'caches' in window) {
        const keys = await window.caches.keys();
        await Promise.all(keys.map((k) => window.caches.delete(k)));
        clearedCount += keys.length;
      }
      if (typeof window !== 'undefined' && window.localStorage) {
        const tempPrefixes = ['rivo_tag_bitmap_', 'rivo_img_cache_', 'rivo_frame_ratio_', 'rivo_preview_'];
        const toRemove: string[] = [];
        for (let i = 0; i < window.localStorage.length; i += 1) {
          const key = window.localStorage.key(i);
          if (key && tempPrefixes.some((p) => key.startsWith(p))) {
            toRemove.push(key);
          }
        }
        toRemove.forEach((k) => window.localStorage.removeItem(k));
        clearedCount += toRemove.length;
      }
      const msg =
        clearedCount > 0
          ? `Cleared ${clearedCount} temporary cache store${clearedCount === 1 ? '' : 's'}`
          : 'Temporary cache cleared';
      flashNotice(msg);
      return msg;
    } catch {
      const msg = 'Temporary cache cleared';
      flashNotice(msg);
      return msg;
    }
  };

  const handleCopyShortRivoId = (idText: string) => {
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      void navigator.clipboard.writeText(idText).catch(() => {});
    }
    flashNotice(`Copied @${idText}`);
  };

  const handleSubmitSuggestion = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submittingSuggestion || !suggestionMessage.trim()) return;
    setSubmittingSuggestion(true);
    setSuggestionFeedback(null);
    try {
      await apiRequest('/api/discover/contributions', {
        method: 'POST',
        body: {
          category: suggestionCategory,
          message: suggestionMessage.trim(),
        },
      });
      setSuggestionMessage('');
      setSuggestionFeedback({
        type: 'ok',
        text: 'Thank you! Your suggestion has been sent to the RIVO team.',
      });
    } catch (err: any) {
      setSuggestionFeedback({
        type: 'err',
        text: err?.message || 'Unable to submit suggestion right now.',
      });
    } finally {
      setSubmittingSuggestion(false);
    }
  };

  const isMeHub = activeView === 'DASHBOARD';
  const isFullProfile = activeView === 'FULL_PROFILE';
  const isBadgeGallery = activeView === 'COLLECTIBLE_BADGES';
  const charmPointsVal = Math.max(
    0,
    Math.floor(publicSummary?.user?.charmPoints ?? rivoUser.charmPoints ?? 0)
  );
  const resolvedCharmLevel = Math.max(
    1,
    Math.floor(publicSummary?.user?.charmLevel ?? rivoUser.charmLevel ?? 1)
  );
  const resolvedCharmTier =
    publicSummary?.user?.charmTier || rivoUser.charmTier || charmInfo.tier;
  const charmBatchMeta = getCharmBatchInfo(resolvedCharmLevel, resolvedCharmTier);
  const userAge =
    typeof (rivoUser as unknown as { age?: number | null }).age === 'number'
      ? (rivoUser as unknown as { age?: number | null }).age
      : null;

  return (
    <div
      className={
        isFullProfile || isBadgeGallery
          ? '-mx-4 sm:-mx-6 lg:-mx-8 -my-4 sm:-my-6 min-h-screen min-h-[100dvh] bg-rivo-bg text-white'
          : isMeHub
            ? '-mx-4 sm:-mx-6 lg:-mx-8 -mt-4 sm:-mt-6 px-3 sm:px-4 pt-3 pb-2 bg-rivo-bg text-white'
            : 'space-y-6 pb-24 lg:pb-12 max-w-4xl mx-auto'
      }
    >
      {!isFullProfile && !isBadgeGallery && (error || notice) && (
        <div
          className={`${isMeHub ? 'max-w-[430px] sm:max-w-xl mx-auto pb-3' : ''}`}
        >
          <div
            className={`p-3.5 rounded-xl border text-xs sm:text-sm ${
              error
                ? 'bg-red-500/10 border-red-500/35 text-red-200'
                : 'bg-rivo-primary/15 border-rivo-primary/40 text-rivo-silver'
            }`}
          >
            {error || notice}
          </div>
        </div>
      )}

      {/* ================================================================== */}
      {/* 0. ME HUB (DEFAULT ME TAB)                                         */}
      {/* ================================================================== */}
      {isMeHub && (
        <MeHubScreen
          loading={loadingSummary && !publicSummary}
          showBackButton={showBackButton}
          uid={rivoUser.uid}
          rivoId={publicSummary?.user?.rivoId || rivoUser.rivoId}
          username={publicSummary?.user?.username || rivoUser.username}
          nameColor={publicSummary?.user?.nameColor || rivoUser.nameColor}
          avatarUrl={publicSummary?.user?.avatarUrl || rivoUser.avatarUrl}
          coverImageUrl={publicSummary?.user?.coverImageUrl || rivoUser.coverImageUrl}
          frameId={effectiveAvatarFrameId}
          gender={publicSummary?.user?.gender || rivoUser.gender}
          age={userAge}
          charmPoints={charmPointsVal}
          charmLevel={resolvedCharmLevel}
          charmTier={charmBatchMeta.tier}
          vipLevel={effectiveVipLevel}
          hasActiveVip={hasActiveVip(rivoUser)}
          newVisitorsCount={newVisitorsCount}
          latestLitBadges={collectibleBadges?.latestLitBadges || []}
          photoProtectionEnabled={privacyPhotoProtection}
          photoProtectionSaving={photoProtectionSaving}
          isAdmin={Boolean(adminRole)}
          onBack={onBackToHome}
          onEditCover={() => setMediaModalKind('cover')}
          onEditAvatar={() => setMediaModalKind('avatar')}
          onCopyRivoId={handleCopyShortRivoId}
          onOpenFullProfile={() => setActiveView('FULL_PROFILE')}
          onOpenMyHome={() => {
            if (onOpenCoupleHome) onOpenCoupleHome();
            else if (onOpenMarriageHall) onOpenMarriageHall();
          }}
          onOpenVip={onOpenVip}
          onOpenShop={onOpenShop}
          onOpenWallet={onOpenWallet}
          onOpenFamily={() => {
            if (onOpenFamily) onOpenFamily('');
          }}
          onOpenMoments={() => setActiveView('MOMENTS')}
          onOpenStats={() => setActiveView('STATS')}
          onOpenVisitors={() => setActiveView('VISITORS')}
          onOpenInvite={() => setActiveView('INVITE')}
          onOpenBadge={() => setActiveView('COLLECTIBLE_BADGES')}
          onOpenContributions={() => setActiveView('CONTRIBUTIONS')}
          onOpenHelp={() => setShowHelpSupport(true)}
          onTogglePhotoProtection={() => void handleTogglePhotoProtection()}
          onSignOutOtherDevices={async () => {
            try {
              await signOutOtherDevices();
              flashNotice('Signed out of all other devices. Only this device remains active.');
            } catch (err: any) {
              setError(err?.message || 'Could not sign out of other devices right now.');
            }
          }}
          onOpenDeleteAccount={() => {
            setDeleteConfirmText('');
            setDeleteError(null);
            setShowDeleteAccountModal(true);
          }}
          onClearCache={handleClearCache}
          onOpenSettings={() => setActiveView('SETTINGS')}
          onOpenAdmin={onOpenAdmin}
          onOpenCreateGift={() => setActiveView('CREATE_GIFT')}
          onOpenMyGifts={() => setActiveView('MY_GIFTS')}
        />
      )}

      {/* ================================================================== */}
      {/* FULL PUBLIC PROFILE SCREEN (OPENED FROM ME HEADER CHEVRON)         */}
      {/* ================================================================== */}
      {isFullProfile && (
        <>
          <UnifiedLightProfileView
            profile={
              publicSummary
                ? {
                    ...publicSummary,
                    user: {
                      ...publicSummary.user,
                      userLevel: currentUserLevel,
                      levelPoints: levelProgress.totalPoints,
                      userLevelPoints: levelProgress.totalPoints,
                      levelCoinRemainder:
                        rivoUser.levelCoinRemainder ?? publicSummary.user.levelCoinRemainder ?? 0,
                      levelProgressPct: levelPct,
                      levelCurrentPoints: pointsInLevel,
                      levelCurrentExp: pointsInLevel,
                      levelNextThreshold: pointsNeededForNext,
                    },
                  }
                : null
            }
            loading={loadingSummary && !publicSummary}
            error={null}
            isOwnProfile
            embeddedInTab
            moments={myMoments}
            walletBalance={wallet?.balance ?? 0}
            isAdmin={Boolean(adminRole)}
            friendOptionsForTagPicker={friendOptionsForTagPicker}
            onRefresh={async () => {
              await Promise.all([refreshAccount(), loadDashboardMeta()]);
            }}
            onBack={() => setActiveView('DASHBOARD')}
            onShareProfile={handleShareOwnProfile}
            onOpenSettings={() => setActiveView('SETTINGS')}
            onEditProfile={openQuickEditModal}
            onEditCover={() => setMediaModalKind('cover')}
            onEditAvatar={() => setMediaModalKind('avatar')}
            onSaveSignature={handleSaveOwnSignature}
            onOpenMoments={() => setActiveView('MOMENTS')}
            onSelectMoment={() => setActiveView('MOMENTS')}
            onOpenSendGift={(opts) => {
              const recUid = opts?.recipientUid;
              if (!recUid) return;
              setGiftSheetState({
                open: true,
                recipient: {
                  uid: recUid,
                  username: opts?.recipientName || 'Friend',
                  avatarUrl: opts?.recipientAvatar || '',
                },
                initialTab: opts?.initialTab || 'Gift',
                initialTagId: opts?.initialTagId || null,
              });
            }}
            onOpenCoupleHome={() => {
              if (onOpenCoupleHome) onOpenCoupleHome();
              else if (onOpenMarriageHall) onOpenMarriageHall();
            }}
            onOpenUserProfile={onOpenPublicProfile}
            onOpenRoom={onOpenRoom}
            onOpenFamily={onOpenFamily}
            onOpenVipCenter={onOpenVip}
            onOpenWallet={onOpenWallet}
            onOpenShop={onOpenShop}
            onOpenVisitors={() => setActiveView('VISITORS')}
            onOpenAdmin={onOpenAdmin}
            toastMessage={notice || error}
          />

          {/* Dark-themed Edit Profile Sheet (Own Profile) */}
          {showEditProfileModal && (
            <div
              className="fixed inset-0 z-[90] bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center"
              onClick={() => setShowEditProfileModal(false)}
            >
              <div
                onClick={(e) => e.stopPropagation()}
                className="w-full max-w-md max-h-[90vh] bg-rivo-card border border-rivo-border rounded-t-[28px] sm:rounded-[28px] flex flex-col overflow-hidden shadow-2xl text-white"
              >
                <div className="flex items-center justify-between px-5 py-4 border-b border-rivo-border">
                  <h3 className="text-base font-bold font-display">Edit Profile</h3>
                  <button
                    type="button"
                    onClick={() => setShowEditProfileModal(false)}
                    className="w-9 h-9 rounded-full bg-rivo-elevated hover:bg-rivo-border/60 flex items-center justify-center text-rivo-silver cursor-pointer"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>
                <form
                  onSubmit={handleSaveQuickProfile}
                  className="flex-1 overflow-y-auto p-5 space-y-4"
                >
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      onClick={() => setMediaModalKind('avatar')}
                      className="flex-1 py-2.5 px-3 rounded-xl bg-rivo-bg border border-rivo-border hover:border-rivo-secondary/60 text-xs font-semibold text-white inline-flex items-center justify-center gap-2 cursor-pointer"
                    >
                      <Camera className="w-4 h-4 text-rivo-secondary" />
                      <span>Change Avatar</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setMediaModalKind('cover')}
                      className="flex-1 py-2.5 px-3 rounded-xl bg-rivo-bg border border-rivo-border hover:border-rivo-secondary/60 text-xs font-semibold text-white inline-flex items-center justify-center gap-2 cursor-pointer"
                    >
                      <Camera className="w-4 h-4 text-pink-400" />
                      <span>Change Cover</span>
                    </button>
                  </div>

                  <label className="block space-y-1">
                    <span className="text-xs font-semibold text-rivo-muted">Display Name</span>
                    <input
                      type="text"
                      required
                      maxLength={32}
                      value={username}
                      onChange={(e) => setUsername(e.target.value)}
                      className="w-full h-11 px-3.5 rounded-xl bg-rivo-bg border border-rivo-border text-sm text-white focus:outline-none focus:border-rivo-secondary"
                    />
                  </label>

                  <label className="block space-y-1">
                    <span className="text-xs font-semibold text-rivo-muted">Signature</span>
                    <textarea
                      rows={2}
                      maxLength={140}
                      value={editSignature}
                      onChange={(e) => setEditSignature(e.target.value)}
                      placeholder="Write a short bio or signature..."
                      className="w-full p-3.5 rounded-xl bg-rivo-bg border border-rivo-border text-sm text-white placeholder:text-rivo-muted focus:outline-none focus:border-rivo-secondary resize-none"
                    />
                  </label>

                  <div className="grid grid-cols-2 gap-3">
                    <label className="block space-y-1">
                      <span className="text-xs font-semibold text-rivo-muted">Gender</span>
                      <select
                        value={editGender}
                        onChange={(e) => setEditGender(e.target.value as UserGender)}
                        className="w-full h-11 px-3 rounded-xl bg-rivo-bg border border-rivo-border text-sm text-white"
                      >
                        <option value="UNDISCLOSED">Not shown</option>
                        <option value="MALE">Male</option>
                        <option value="FEMALE">Female</option>
                        <option value="NON_BINARY">Non-Binary</option>
                      </select>
                    </label>

                    <label className="block space-y-1">
                      <span className="text-xs font-semibold text-rivo-muted">Country</span>
                      <select
                        value={editCountryCode}
                        onChange={(e) => setEditCountryCode(e.target.value)}
                        className="w-full h-11 px-3 rounded-xl bg-rivo-bg border border-rivo-border text-sm text-white"
                      >
                        {PROFILE_COUNTRY_OPTIONS.map((c) => (
                          <option key={c.code} value={c.code}>
                            {c.flag} {c.name}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>

                  <div className="pt-2 space-y-2 border-t border-rivo-border">
                    {[
                      {
                        label: 'Allow direct messages',
                        val: privacyAllowMessages,
                        set: setPrivacyAllowMessages,
                      },
                      {
                        label: 'Show BFF & relationships',
                        val: privacyShowRelationships,
                        set: setPrivacyShowRelationships,
                      },
                      {
                        label: 'Show Moments on profile',
                        val: privacyShowMoments,
                        set: setPrivacyShowMoments,
                      },
                      {
                        label: 'Show online status',
                        val: privacyOnlineVisible,
                        set: setPrivacyOnlineVisible,
                      },
                      {
                        label: 'Invisible visitor (hide my visits)',
                        val: privacyInvisibleVisitor,
                        set: setPrivacyInvisibleVisitor,
                      },
                      {
                        label: 'Photo protection (protect profile photos)',
                        val: privacyPhotoProtection,
                        set: setPrivacyPhotoProtection,
                      },
                      {
                        label: 'Show my name in Guard rankings',
                        val: privacyShowInGuardRankings,
                        set: setPrivacyShowInGuardRankings,
                      },
                    ].map((item) => (
                      <label
                        key={item.label}
                        className="flex items-center justify-between py-1.5 cursor-pointer"
                      >
                        <span className="text-sm text-rivo-silver">{item.label}</span>
                        <input
                          type="checkbox"
                          checked={item.val}
                          onChange={(e) => item.set(e.target.checked)}
                          className="w-4 h-4 accent-rivo-primary"
                        />
                      </label>
                    ))}
                  </div>

                  <button
                    type="submit"
                    disabled={savingQuickProfile}
                    className="w-full h-12 rounded-full rivo-electric-gradient text-white text-sm font-semibold cursor-pointer disabled:opacity-50"
                  >
                    {savingQuickProfile ? 'Saving...' : 'Save Changes'}
                  </button>
                </form>
              </div>
            </div>
          )}

          {/* Gift & Relationship Tag Sheet (used from Own Profile BFF Tag Picker / Tag Detail) */}
          <RivoGiftStoreSheet
            open={giftSheetState.open}
            onClose={() => setGiftSheetState((prev) => ({ ...prev, open: false }))}
            walletBalance={wallet?.balance ?? 0}
            onOpenRecharge={() => {
              setGiftSheetState((prev) => ({ ...prev, open: false }));
              onOpenWallet();
            }}
            lockedRecipient={giftSheetState.recipient}
            initialTab={giftSheetState.initialTab}
            initialTagId={giftSheetState.initialTagId}
            onGiftSent={(payload) => {
              onTriggerGiftVisual?.({
                id: `${payload.gift.id}_${Date.now()}`,
                gift: payload.gift,
                isCinematic:
                  payload.animationTier === 'FULLSCREEN_CINEMATIC' ||
                  payload.animationTier === 'SERVER_EPIC',
                animationTier:
                  payload.animationTier === 'FULLSCREEN_CINEMATIC' ||
                  payload.animationTier === 'SERVER_EPIC'
                    ? 'CINEMATIC'
                    : payload.animationTier === 'LARGE_PARTICLES'
                      ? 'PREMIUM'
                      : 'NORMAL',
              });
              flashNotice(
                payload.gift.relationshipTagId
                  ? `Tag request sent to ${payload.recipientName}`
                  : `Sent ${payload.quantity}× ${payload.gift.name}`
              );
              void Promise.all([refreshAccount(), loadDashboardMeta()]);
            }}
          />
        </>
      )}

      {/* ================================================================== */}
      {/* 1. MOMENTS SUB-SCREEN                                              */}
      {/* ================================================================== */}
      {activeView === 'MOMENTS' && (
        <div className="space-y-5">
          {renderSubHeader('My Moments', 'Share photos or a short video with custom visibility')}
          <MomentsSystem rivoUser={rivoUser} mode="mine" />
        </div>
      )}

      {/* ================================================================== */}
      {/* 2. STATS SUB-SCREEN                                                */}
      {/* ================================================================== */}
      {activeView === 'STATS' && (
        <div className="space-y-5">
          {renderSubHeader('Account Stats', 'Live server-verified progression & activity metrics')}

          {/* Level Points Progress Bar */}
          <div className="rounded-2xl bg-[#111A28] border border-[#24364A] p-4 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <span className="font-display text-lg font-bold font-mono-num text-white">
                  Lv.{currentUserLevel}
                </span>
                <LevelCrownIcon level={currentUserLevel} size={16} />
              </div>
              <span className="text-xs font-semibold font-mono-num text-[#38B6FF] tabular-nums">
                {pointsInLevel.toLocaleString()} / {pointsNeededForNext.toLocaleString()} pts
              </span>
            </div>
            <div className="h-2.5 rounded-full bg-[#1C293E] overflow-hidden">
              <div
                className="h-full rounded-full rivo-electric-gradient transition-all"
                style={{ width: `${Math.max(0, Math.min(100, levelPct))}%` }}
              />
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono-num text-[#91A1B5]">
              <span>
                {levelProgress.pointsRemainingToNext.toLocaleString()} pts to Lv.{currentUserLevel + 1} ·{' '}
                {levelProgress.totalPoints.toLocaleString()} total pts
              </span>
              <span>
                100 gift coins = 1 pt · {Math.max(0, Math.floor(rivoUser.levelCoinRemainder || 0))}/100 carry-over
              </span>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3.5">
            {[
              {
                label: 'User Level',
                value: `Lv.${currentUserLevel}`,
                sub: `${pointsInLevel.toLocaleString()} / ${pointsNeededForNext.toLocaleString()} pts`,
              },
              {
                label: 'VIP Status',
                value: userHasActiveVip && effectiveVipLevel > 0 ? `VIP ${effectiveVipLevel}` : 'Standard',
                sub: `${rivoUser.vipPoints.toLocaleString()} VIP pts`,
              },
              {
                label: 'Charm Batch',
                value: `${charmInfo.tierLabel} · Level ${charmInfo.batch}`,
                sub: `${formatCharmCountShort(rivoUser.charmPoints)} Charm pts`,
              },
              {
                label: 'Gifts Sent',
                value: (contributions?.totalGiftsSentCount ?? 0).toLocaleString(),
                sub: `${(contributions?.totalEligibleCoinsSpent ?? 0).toLocaleString()} coins gifted`,
              },
              {
                label: 'Gifts Received',
                value: rivoUser.giftsReceivedCount.toLocaleString(),
                sub: `${publicSummary?.giftWall.uniqueGiftTypes ?? 0} collectibles`,
              },
              {
                label: 'Followers / Following',
                value: `${rivoUser.followersCount} / ${rivoUser.followingCount}`,
                sub: `${visitors.length} recent visitors`,
              },
            ].map((card) => (
              <div
                key={card.label}
                className="rounded-2xl bg-[#111A28] border border-[#24364A] p-4 space-y-1"
              >
                <p className="text-xs text-[#91A1B5]">{card.label}</p>
                <p className="font-display text-xl font-bold font-mono-num text-white">
                  {card.value}
                </p>
                <p className="text-[11px] font-mono-num text-[#38B6FF]">{card.sub}</p>
              </div>
            ))}
          </div>

          <div className="grid sm:grid-cols-2 gap-4">
            <button
              type="button"
              onClick={onOpenVip}
              className="rounded-2xl bg-gradient-to-br from-[#23103C] via-[#12192E] to-[#0B1220] border border-[#F5C451]/35 p-5 text-left flex items-center justify-between gap-3 cursor-pointer"
            >
              <div className="space-y-1">
                <p className="text-xs text-[#F5C451] font-semibold">VIP Progression</p>
                <p className="text-base font-bold text-white">Open VIP Center</p>
                <p className="text-xs text-[#C7D0DA]">
                  50 gift coins = 1 VIP pt · {rivoUser.vipCoinRemainder || 0}/50 remainder saved
                </p>
              </div>
              <ChevronRight className="w-5 h-5 text-[#F5C451] shrink-0" />
            </button>

            <button
              type="button"
              onClick={onOpenRankings}
              className="rounded-2xl bg-[#111A28] hover:bg-[#152236] border border-[#24364A] p-5 text-left flex items-center justify-between gap-3 cursor-pointer"
            >
              <div className="space-y-1">
                <p className="text-xs text-[#38B6FF] font-semibold">Global Leaderboards</p>
                <p className="text-base font-bold text-white inline-flex items-center gap-2">
                  <Trophy className="w-4 h-4 text-[#38B6FF]" />
                  <span>Top 50 Rankings</span>
                </p>
                <p className="text-xs text-[#91A1B5]">Charm, VIP, Rooms, Weekly & Monthly</p>
              </div>
              <ChevronRight className="w-5 h-5 text-[#91A1B5] shrink-0" />
            </button>
          </div>
        </div>
      )}

      {/* ================================================================== */}
      {/* 3. VISITORS SUB-SCREEN                                             */}
      {/* ================================================================== */}
      {activeView === 'VISITORS' && (
        <div className="space-y-5">
          {renderSubHeader('Profile Visitors', 'Verified members who viewed your Public Profile')}

          {visitorsLoading ? (
            <div className="rounded-2xl bg-[#111A28] border border-[#24364A] p-8 text-center text-xs text-[#91A1B5]">
              Loading recent visitors...
            </div>
          ) : visitors.length === 0 ? (
            <div className="rounded-2xl bg-[#111A28] border border-[#24364A] p-8 text-center space-y-2">
              <Eye className="w-7 h-7 text-[#91A1B5] mx-auto" />
              <p className="text-sm font-semibold text-white">No profile visitors yet</p>
              <p className="text-xs text-[#91A1B5]">
                When members view your Public Profile, they will appear here automatically.
              </p>
            </div>
          ) : (
            <div className="rounded-2xl bg-[#111A28] border border-[#24364A] divide-y divide-[#24364A]/70 overflow-hidden">
              {visitors.map((v) => (
                <button
                  key={`${v.visitorUid}_${v.visitedAt}`}
                  type="button"
                  onClick={() => onOpenPublicProfile(v.visitorUid)}
                  className="w-full px-4 sm:px-5 py-3.5 flex items-center justify-between gap-3 hover:bg-[#162336] transition-colors text-left cursor-pointer"
                >
                  <div className="flex items-center gap-3 min-w-0 overflow-visible">
                    <RivoAvatar
                      src={v.visitorAvatarUrl}
                      name={v.visitorUsername}
                      frameId={(v as unknown as { visitorFrameId?: string }).visitorFrameId}
                      vipLevel={v.visitorVipLevel || 0}
                      size="md"
                    />
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap overflow-visible">
                        <p className="text-sm font-semibold text-white truncate">
                          {v.visitorUsername}
                        </p>
                        {(v.visitorVipLevel || 0) > 0 && (
                          <RivoVipBadge level={v.visitorVipLevel} size="xs" />
                        )}
                      </div>
                      <p className="text-xs font-mono-num text-[#91A1B5]">
                        {v.visitorRivoId} · Visited {new Date(v.visitedAt).toLocaleString('en-IN')}
                      </p>
                    </div>
                  </div>
                  <ChevronRight className="w-4 h-4 text-[#91A1B5] shrink-0" />
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {/* ================================================================== */}
      {/* 4. INVITE FRIENDS SUB-SCREEN                                       */}
      {/* ================================================================== */}
      {activeView === 'INVITE' && (
        <div className="space-y-5">
          {renderSubHeader('Invite Friends', 'Grow your RIVO lounge circle & play together')}

          <div className="rounded-2xl bg-gradient-to-br from-[#122038] via-[#111A28] to-[#080D16] border border-[#087FFF]/40 p-6 space-y-5">
            <div className="space-y-1.5">
              <p className="text-xs font-semibold text-[#38B6FF]">Your Personal RIVO ID</p>
              <div className="flex items-center justify-between gap-3 rounded-xl bg-[#070A10] border border-[#24364A] px-4 py-3">
                <span className="font-mono-num text-lg font-bold text-white tracking-wider">
                  {rivoUser.rivoId}
                </span>
                <button
                  type="button"
                  onClick={handleCopyRivoId}
                  className="min-h-[36px] px-3.5 rounded-lg bg-[#087FFF]/15 hover:bg-[#087FFF]/25 border border-[#087FFF]/45 text-xs font-semibold text-[#38B6FF] inline-flex items-center gap-1.5 cursor-pointer"
                >
                  {copiedRivoId ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copiedRivoId ? 'Copied' : 'Copy ID'}</span>
                </button>
              </div>
            </div>

            <div className="space-y-1.5">
              <p className="text-xs font-semibold text-[#C7D0DA]">Shareable Invite Link</p>
              <div className="rounded-xl bg-[#070A10] border border-[#24364A] px-4 py-3 text-xs font-mono-num text-[#91A1B5] break-all">
                {inviteLink}
              </div>
            </div>

            <div className="grid sm:grid-cols-2 gap-3">
              <button
                type="button"
                onClick={handleCopyInvite}
                className="min-h-[46px] px-5 rounded-xl rivo-electric-gradient text-white text-sm font-semibold inline-flex items-center justify-center gap-2 cursor-pointer"
              >
                <Share2 className="w-4 h-4" />
                <span>{copiedInvite ? 'Invite Link Copied!' : 'Copy Invite Link'}</span>
              </button>
              <button
                type="button"
                onClick={onOpenOnlineFriends}
                className="min-h-[46px] px-5 rounded-xl bg-[#070A10] hover:bg-[#152236] border border-[#24364A] text-white text-sm font-semibold inline-flex items-center justify-center gap-2 cursor-pointer"
              >
                <Users className="w-4 h-4 text-[#38B6FF]" />
                <span>View Online Friends</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ================================================================== */}
      {/* 5. COLLECTIBLE BADGE GALLERY & TIMED ACHIEVEMENT TAGS              */}
      {/* ================================================================== */}
      {activeView === 'COLLECTIBLE_BADGES' && (
        <div className="space-y-4">
          <CollectibleBadgeGallery
            data={collectibleBadges}
            loading={collectibleBadgesLoading}
            onBack={() => setActiveView('DASHBOARD')}
            onRefresh={() => void loadCollectibleBadges()}
            onAckCelebrations={(eventIds) => {
              void apiRequest('/api/badges/ack-celebrations', {
                method: 'POST',
                body: { eventIds },
              })
                .then(() => refreshAccount())
                .catch(() => {});
            }}
          />

          {/* Separate Timed Profile Achievement Tags (3 & 6-Day tags remain independent from Collectible Badges) */}
          <section className="rounded-2xl bg-[#111A28] border border-[#24364A] p-4 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Award className="w-4 h-4 text-[#F5C451]" />
                <h3 className="text-sm font-bold text-white">Timed Profile Achievement Tags</h3>
              </div>
              <span className="text-[11px] text-[#91A1B5]">3 &amp; 6-Day Profile Tags</span>
            </div>
            {(() => {
              const nowMs = Date.now();
              const activeTags = (publicSummary?.batches || []).filter(
                (b) => !b.expiresAt || new Date(b.expiresAt).getTime() > nowMs
              );
              if (activeTags.length === 0) {
                return (
                  <p className="text-xs text-[#91A1B5]">
                    No active timed achievement tags right now. Unlock 3-day and 6-day profile tags through coin packs and special events.
                  </p>
                );
              }
              return (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {activeTags.map((tag) => {
                    const expMs = tag.expiresAt ? new Date(tag.expiresAt).getTime() : null;
                    const remHrs =
                      expMs && expMs > nowMs
                        ? Math.max(1, Math.ceil((expMs - nowMs) / 3_600_000))
                        : null;
                    return (
                      <div
                        key={tag.id}
                        className="rounded-xl bg-[#0B121E] border border-[#24364A] px-3 py-2.5 flex items-center justify-between gap-2"
                      >
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-white truncate">{tag.name}</p>
                          <p className="text-[10px] text-[#91A1B5]">
                            {remHrs !== null
                              ? remHrs >= 24
                                ? `${Math.ceil(remHrs / 24)}d remaining`
                                : `${remHrs}h remaining`
                              : 'Active on profile'}
                          </p>
                        </div>
                        <span className="text-[10px] font-bold uppercase text-[#F5C451] shrink-0">
                          Active
                        </span>
                      </div>
                    );
                  })}
                </div>
              );
            })()}
          </section>
        </div>
      )}

      {/* ================================================================== */}
      {/* 6. CONTRIBUTION · SUGGESTION BOX & GIFT CONTRIBUTIONS              */}
      {/* ================================================================== */}
      {activeView === 'CONTRIBUTIONS' && (
        <div className="space-y-5">
          {renderSubHeader(
            'Contribution',
            'Suggestion box & gift contribution history'
          )}

          {/* Suggestion Box */}
          <form
            onSubmit={(e) => void handleSubmitSuggestion(e)}
            className="rounded-2xl bg-[#111A28] border border-[#24364A] p-5 space-y-3.5"
          >
            <div>
              <h2 className="text-sm font-bold text-white">Suggestion Box</h2>
              <p className="text-xs text-[#91A1B5] mt-0.5">
                Share ideas, event themes, or feedback directly with the RIVO team.
              </p>
            </div>

            <div className="grid grid-cols-4 gap-1.5">
              {(
                [
                  ['FEATURE', 'Feature'],
                  ['EVENT', 'Event'],
                  ['BUG', 'Bug'],
                  ['OTHER', 'Other'],
                ] as const
              ).map(([cat, label]) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setSuggestionCategory(cat)}
                  className={`h-9 rounded-xl text-xs font-semibold border transition-colors cursor-pointer ${
                    suggestionCategory === cat
                      ? 'bg-[#087FFF]/20 border-[#38B6FF] text-white'
                      : 'bg-[#070A10] border-[#24364A] text-[#91A1B5] hover:text-white'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <textarea
              rows={3}
              maxLength={600}
              value={suggestionMessage}
              onChange={(e) => setSuggestionMessage(e.target.value)}
              placeholder="Write your suggestion for RIVO..."
              className="w-full rounded-xl bg-[#070A10] border border-[#24364A] px-3.5 py-2.5 text-sm text-white placeholder-[#6B7E95] focus:outline-none focus:border-[#087FFF] resize-none"
            />

            {suggestionFeedback && (
              <p
                className={`text-xs rounded-xl px-3 py-2 border ${
                  suggestionFeedback.type === 'ok'
                    ? 'bg-emerald-500/10 border-emerald-500/35 text-emerald-300'
                    : 'bg-red-500/10 border-red-500/35 text-red-300'
                }`}
              >
                {suggestionFeedback.text}
              </p>
            )}

            <button
              type="submit"
              disabled={submittingSuggestion || !suggestionMessage.trim()}
              className="h-11 px-5 rounded-xl bg-gradient-to-r from-[#FF6BAA] to-[#9B6BFF] text-white text-sm font-bold cursor-pointer disabled:opacity-50"
            >
              {submittingSuggestion ? 'Submitting...' : 'Submit Suggestion'}
            </button>
          </form>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="rounded-2xl bg-[#111A28] border border-[#24364A] p-4 space-y-1">
              <p className="text-[11px] text-[#91A1B5]">Total VIP Points</p>
              <p className="font-display text-xl font-bold font-mono-num text-[#F5C451]">
                {(contributions?.vipPoints ?? rivoUser.vipPoints).toLocaleString()}
              </p>
            </div>
            <div className="rounded-2xl bg-[#111A28] border border-[#24364A] p-4 space-y-1">
              <p className="text-[11px] text-[#91A1B5]">Eligible Coins Gifted</p>
              <p className="font-display text-xl font-bold font-mono-num text-white">
                {(contributions?.totalEligibleCoinsSpent ?? 0).toLocaleString()}
              </p>
            </div>
            <div className="rounded-2xl bg-[#111A28] border border-[#24364A] p-4 space-y-1">
              <p className="text-[11px] text-[#91A1B5]">Saved Remainder</p>
              <p className="font-display text-xl font-bold font-mono-num text-[#38B6FF]">
                {contributions?.vipCoinRemainder ?? rivoUser.vipCoinRemainder ?? 0} / 50
              </p>
            </div>
            <div className="rounded-2xl bg-[#111A28] border border-[#24364A] p-4 space-y-1">
              <p className="text-[11px] text-[#91A1B5]">Gifts Sent</p>
              <p className="font-display text-xl font-bold font-mono-num text-white">
                {(contributions?.totalGiftsSentCount ?? 0).toLocaleString()}
              </p>
            </div>
          </div>

          <div className="rounded-2xl bg-[#111A28] border border-[#24364A] p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-white">Contribution History</h2>
              <button
                type="button"
                onClick={onOpenVip}
                className="text-xs font-semibold text-[#38B6FF] hover:text-white cursor-pointer"
              >
                View VIP Center →
              </button>
            </div>

            {contributionsLoading ? (
              <p className="text-xs text-[#91A1B5] py-4">Loading gift contribution history...</p>
            ) : !contributions || contributions.transactions.length === 0 ? (
              <div className="py-6 text-center space-y-1.5">
                <Gift className="w-6 h-6 text-[#91A1B5] mx-auto" />
                <p className="text-xs text-[#91A1B5]">
                  No eligible gifts sent yet. Send a gift to any member in a voice room or on their profile to earn VIP points.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-[#24364A]/65 max-h-96 overflow-y-auto">
                {contributions.transactions.map((tx) => (
                  <div
                    key={tx.id}
                    className="py-3 flex items-center justify-between gap-3 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="text-white font-semibold truncate">
                        {tx.quantity}x {tx.giftName} →{' '}
                        <button
                          type="button"
                          onClick={() => onOpenPublicProfile(tx.receiverId)}
                          className="text-[#38B6FF] hover:underline cursor-pointer"
                        >
                          {tx.receiverName}
                        </button>
                      </p>
                      <p className="text-[#91A1B5] font-mono-num mt-0.5">
                        {tx.totalCoins.toLocaleString()} coins ·{' '}
                        {new Date(tx.createdAt).toLocaleString('en-IN')}
                      </p>
                    </div>
                    <div className="text-right shrink-0 font-mono-num">
                      {tx.status === 'REFUNDED' ? (
                        <span className="text-amber-300 font-semibold">REFUNDED</span>
                      ) : (
                        <span className="text-[#F5C451] font-semibold">
                          +{(tx.vipPointsAwarded ?? Math.floor(tx.totalCoins / 50)).toLocaleString()} VIP pt
                        </span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ================================================================== */}
      {/* 7. LANGUAGE SUB-SCREEN                                             */}
      {/* ================================================================== */}
      {activeView === 'LANGUAGE' && (
        <div className="space-y-5">
          {renderSubHeader('Language', 'Choose your preferred RIVO interface language')}

          <div className="rounded-2xl bg-[#111A28] border border-[#24364A] divide-y divide-[#24364A]/70 overflow-hidden">
            {LANGUAGE_OPTIONS.map((opt) => {
              const selected = language === opt.code;
              return (
                <button
                  key={opt.code}
                  type="button"
                  disabled={saving}
                  onClick={() => void handleSaveLanguage(opt.code)}
                  className={`w-full min-h-[60px] px-5 py-3.5 flex items-center justify-between gap-4 text-left transition-colors cursor-pointer ${
                    selected ? 'bg-[#087FFF]/15' : 'hover:bg-[#162336]'
                  }`}
                >
                  <div>
                    <p className="text-sm font-semibold text-white">
                      {opt.label}{' '}
                      <span className="text-[#91A1B5] font-normal">· {opt.native}</span>
                    </p>
                    <p className="text-xs text-[#91A1B5] mt-0.5">{opt.region}</p>
                  </div>
                  {selected && (
                    <span className="w-7 h-7 rounded-full bg-[#087FFF] text-white flex items-center justify-center shrink-0">
                      <Check className="w-4 h-4" />
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* ================================================================== */}
      {/* 7B. PARENTAL CONTROL MODE SUB-SCREEN                               */}
      {/* ================================================================== */}
      {activeView === 'PARENTAL' && (
        <ParentalControlScreen
          uid={rivoUser.uid}
          enabled={Boolean(rivoUser.parentalControlEnabled)}
          onBack={() => setActiveView('DASHBOARD')}
          onRefreshAccount={refreshAccount}
          onNotice={flashNotice}
        />
      )}

      {/* ================================================================== */}
      {/* 7C. SECURITY CENTER SUB-SCREEN                                     */}
      {/* ================================================================== */}
      {activeView === 'SECURITY' && (
        <SecurityCenterScreen
          email={rivoUser.email || ''}
          emailVerified={Boolean(rivoUser.emailVerified)}
          rivoId={rivoUser.rivoId}
          onBack={() => setActiveView('DASHBOARD')}
          onSignOut={logout}
          onRequestDeleteAccount={() => {
            setDeleteConfirmText('');
            setDeleteError(null);
            setShowDeleteAccountModal(true);
          }}
          onNotice={flashNotice}
        />
      )}

      {/* ================================================================== */}
      {/* SETTINGS, MEDIA & COSMETICS SUB-SCREEN                             */}
      {/* ================================================================== */}
      {activeView === 'SETTINGS' && (
        <div className="space-y-6">
          {renderSubHeader(
            'Profile Settings & Cosmetics',
            'Custom DP & Cover, owned VIP cosmetics, privacy, audio, and account security'
          )}

          {/* Custom DP & Cover Media Controls */}
          <div className="rounded-2xl bg-[#111A28] border border-[#24364A] p-5 space-y-4">
            <h2 className="text-sm font-semibold text-white flex items-center gap-2">
              <Camera className="w-4 h-4 text-[#38B6FF]" />
              <span>Profile Picture (DP) & Cover Photo</span>
            </h2>
            <div className="grid sm:grid-cols-2 gap-4">
              <div className="rounded-xl bg-[#070A10] border border-[#24364A] p-4 flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <RivoAvatar
                    src={rivoUser.avatarUrl}
                    name={rivoUser.username}
                    frameId={rivoUser.frameId}
                    size="md"
                  />
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-white">Profile Picture</p>
                    <p className="text-[11px] text-[#91A1B5]">Upload, crop, zoom or remove</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setMediaModalKind('avatar')}
                  className="min-h-[38px] px-3.5 rounded-xl rivo-electric-gradient text-white text-xs font-semibold shrink-0 cursor-pointer"
                >
                  Customize
                </button>
              </div>

              <div className="rounded-xl bg-[#070A10] border border-[#24364A] p-4 flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-16 h-11 rounded-lg overflow-hidden border border-[#24364A] shrink-0 bg-[#111A28]">
                    <RivoImage
                      src={rivoUser.coverImageUrl || RIVO_ASSETS.profileCoverDefault}
                      alt="Cover preview"
                      className="w-full h-full object-cover"
                    />
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-white">Cover Image</p>
                    <p className="text-[11px] text-[#91A1B5]">Widescreen profile banner</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setMediaModalKind('cover')}
                  className="min-h-[38px] px-3.5 rounded-xl bg-[#111A28] hover:bg-[#17253B] border border-[#38B6FF]/50 text-[#38B6FF] text-xs font-semibold shrink-0 cursor-pointer"
                >
                  Customize
                </button>
              </div>
            </div>
          </div>

          {/* VIP Effect Preview (Level 1–15 Slider + Play) */}
          {(() => {
            const activeCfg = getVipEntranceConfig(previewVipLevel);
            return (
              <div className="rounded-2xl bg-gradient-to-br from-[#131F35] via-[#0F1726] to-[#0B111E] border border-[#24364A] p-4 sm:p-5 space-y-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h2 className="text-sm sm:text-base font-bold text-white flex items-center gap-2">
                      <Crown className="w-4 h-4 text-[#F5C451] shrink-0" />
                      <span>VIP Effect Preview</span>
                    </h2>
                    <p className="text-xs text-[#91A1B5] mt-0.5">
                      Slide through VIP 1–15 and tap Play to test every room entrance animation.
                    </p>
                  </div>
                  <span className="font-mono-num text-xs font-bold text-[#F5C451] shrink-0">
                    VIP {previewVipLevel}
                  </span>
                </div>

                {/* Level 1–15 Slider */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-[11px] font-mono-num text-[#91A1B5]">
                    <span>VIP 1</span>
                    <span className="text-white font-semibold">
                      {activeCfg ? `${activeCfg.label} · ${(activeCfg.duration / 1000).toFixed(1)}s` : 'No Entrance Effect (VIP 1–2)'}
                    </span>
                    <span>VIP 15</span>
                  </div>
                  <input
                    type="range"
                    min={1}
                    max={15}
                    step={1}
                    value={previewVipLevel}
                    onChange={(e) => {
                      setPreviewVipLevel(Number(e.target.value));
                      setPreviewNotice(null);
                    }}
                    aria-label="VIP Entrance Level"
                    className="w-full accent-[#087FFF] cursor-pointer"
                  />
                  {/* Quick tier presets */}
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {[
                      { label: 'VIP 1–2', level: 2 },
                      { label: 'VIP 3–4', level: 4 },
                      { label: 'VIP 5–7', level: 6 },
                      { label: 'VIP 8–11', level: 10 },
                      { label: 'VIP 12–14', level: 13 },
                      { label: 'VIP 15', level: 15 },
                    ].map((preset) => {
                      const selected =
                        (preset.level === 2 && previewVipLevel <= 2) ||
                        (preset.level === 4 && previewVipLevel >= 3 && previewVipLevel <= 4) ||
                        (preset.level === 6 && previewVipLevel >= 5 && previewVipLevel <= 7) ||
                        (preset.level === 10 && previewVipLevel >= 8 && previewVipLevel <= 11) ||
                        (preset.level === 13 && previewVipLevel >= 12 && previewVipLevel <= 14) ||
                        (preset.level === 15 && previewVipLevel === 15);
                      return (
                        <button
                          key={preset.label}
                          type="button"
                          onClick={() => {
                            setPreviewVipLevel(preset.level);
                            setPreviewNotice(null);
                          }}
                          className={`min-h-[32px] px-2.5 rounded-lg text-[11px] font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                            selected
                              ? 'bg-[#087FFF] text-white'
                              : 'bg-[#070A10] border border-[#24364A] text-[#C7D0DA] hover:text-white'
                          }`}
                        >
                          {preset.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Username Input for Live Preview */}
                <div className="space-y-1.5">
                  <label
                    htmlFor="vip-preview-username"
                    className="block text-[11px] font-semibold text-[#91A1B5]"
                  >
                    Preview Username
                  </label>
                  <input
                    id="vip-preview-username"
                    type="text"
                    maxLength={28}
                    value={previewUsername}
                    onChange={(e) => setPreviewUsername(e.target.value)}
                    placeholder={rivoUser.username}
                    className="w-full min-h-[40px] rounded-xl bg-[#070A10] border border-[#24364A] px-3.5 text-sm text-white placeholder-[#6B7E95] focus:outline-none focus:border-[#087FFF]"
                  />
                </div>

                {/* Active Tier Details */}
                <div className="rounded-xl bg-[#070A10]/85 border border-[#24364A]/80 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="space-y-1 min-w-0">
                    <p className="text-xs font-semibold text-white">
                      {activeCfg ? activeCfg.description : 'VIP 1–2 members enter rooms quietly without a banner.'}
                    </p>
                    <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono-num text-[#91A1B5]">
                      {activeCfg ? (
                        <>
                          <span>Duration: {(activeCfg.duration / 1000).toFixed(1)}s</span>
                          <span>·</span>
                          <span>Particles: {activeCfg.particleCount}</span>
                          <span>·</span>
                          <span className="inline-flex items-center gap-1">
                            {activeCfg.colors.slice(0, 5).map((c) => (
                              <span
                                key={c}
                                className="w-2.5 h-2.5 rounded-full inline-block border border-white/25"
                                style={{ backgroundColor: c }}
                              />
                            ))}
                          </span>
                        </>
                      ) : (
                        <span>Upgrade to VIP 3+ to unlock animated room entrances.</span>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        if (!activeCfg) {
                          setPreviewNotice('VIP 1–2 has no room entrance effect. Move the slider to VIP 3–15 to preview.');
                          return;
                        }
                        setPreviewNotice(null);
                        const nameToShow = previewUsername.trim() || rivoUser.username;
                        enqueuePreviewEntrance({
                          id: `preview_${previewVipLevel}_${Date.now()}`,
                          username: nameToShow,
                          vipLevel: previewVipLevel,
                          nameColor: rivoUser.nameColor,
                        });
                      }}
                      className="min-h-[42px] px-5 rounded-xl rivo-electric-gradient text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 shadow-[0_4px_16px_rgba(8,127,255,0.4)] hover:brightness-110 active:scale-95 transition-all cursor-pointer whitespace-nowrap"
                    >
                      <Sparkles className="w-3.5 h-3.5" />
                      <span>Play</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setPreviewNotice(null);
                        const ts = Date.now();
                        const nameToShow = previewUsername.trim() || rivoUser.username;
                        enqueueManyPreviewEntrances([
                          {
                            id: `q1_${ts}`,
                            username: nameToShow,
                            vipLevel: 4,
                            nameColor: rivoUser.nameColor,
                          },
                          {
                            id: `q2_${ts}`,
                            username: nameToShow,
                            vipLevel: 10,
                            nameColor: rivoUser.nameColor,
                          },
                          {
                            id: `q3_${ts}`,
                            username: nameToShow,
                            vipLevel: 15,
                            nameColor: rivoUser.nameColor,
                          },
                        ]);
                      }}
                      className="min-h-[42px] px-3.5 rounded-xl bg-[#111A28] hover:bg-[#17253B] border border-[#24364A] text-xs font-semibold text-[#C7D0DA] hover:text-white cursor-pointer whitespace-nowrap"
                    >
                      Queue 3x
                    </button>
                  </div>
                </div>

                {previewNotice && (
                  <p className="text-xs text-amber-300">{previewNotice}</p>
                )}

                {previewEntranceQueue.length > 1 && (
                  <p className="text-[11px] font-mono-num text-[#38B6FF]">
                    Playing sequentially ({previewEntranceQueue.length} queued — zero overlap)
                  </p>
                )}

                {/* All 5 Tier Config Overview */}
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 pt-1">
                  {VIP_ENTRANCE_CONFIG.map((tier) => (
                    <button
                      key={tier.tierId}
                      type="button"
                      onClick={() => {
                        setPreviewVipLevel(tier.minLevel);
                        setPreviewNotice(null);
                        enqueuePreviewEntrance({
                          id: `tier_${tier.tierId}_${Date.now()}`,
                          username: rivoUser.username,
                          vipLevel: tier.minLevel,
                          nameColor: rivoUser.nameColor,
                        });
                      }}
                      className="rounded-xl bg-[#070A10]/70 hover:bg-[#111A28] border border-[#24364A] p-2.5 text-left transition-colors cursor-pointer"
                    >
                      <p className="text-[11px] font-bold text-white truncate">
                        VIP {tier.minLevel === tier.maxLevel ? tier.minLevel : `${tier.minLevel}–${tier.maxLevel}`}
                      </p>
                      <p className="text-[10px] text-[#91A1B5] truncate mt-0.5">{tier.label}</p>
                      <p className="text-[10px] font-mono-num text-[#38B6FF] mt-1">
                        {(tier.duration / 1000).toFixed(1)}s · {tier.particleCount}p
                      </p>
                    </button>
                  ))}
                </div>
              </div>
            );
          })()}

          {/* Owned Cosmetics & Identity */}
          <form
            onSubmit={handleSaveCosmetics}
            className="rounded-2xl bg-[#111A28] border border-[#24364A] p-5 sm:p-6 space-y-5"
          >
            <h2 className="text-sm font-semibold text-white flex items-center gap-2">
              <Palette className="w-4 h-4 text-[#38B6FF]" />
              <span>Identity & Owned Cosmetics</span>
            </h2>

            <div className="grid sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs text-[#C7D0DA] mb-1">Username</label>
                <input
                  type="text"
                  required
                  minLength={2}
                  maxLength={32}
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  className="w-full h-11 px-3.5 rounded-xl bg-[#070A10] border border-[#24364A] text-sm text-white"
                />
              </div>
              <div>
                <label className="block text-xs text-[#C7D0DA] mb-1">
                  VIP Nickname Colour
                </label>
                <select
                  value={nameColor}
                  onChange={(e) => setNameColor(e.target.value)}
                  className="w-full h-11 px-3 rounded-xl bg-[#070A10] border border-[#24364A] text-sm text-white"
                >
                  <option value="#FFFFFF">Classic Pure White</option>
                  <option value="vip_metallic_gold" disabled={rivoUser.vipLevel < 3}>
                    Metallic Gold Shine {rivoUser.vipLevel < 3 ? '(VIP 3+)' : '✦'}
                  </option>
                  <option value="vip_royal_sapphire" disabled={rivoUser.vipLevel < 3}>
                    Electric Sapphire Shine {rivoUser.vipLevel < 3 ? '(VIP 3+)' : '✦'}
                  </option>
                  <option value="vip_amethyst_glow" disabled={rivoUser.vipLevel < 5}>
                    Royal Amethyst Shine {rivoUser.vipLevel < 5 ? '(VIP 5+)' : '✦'}
                  </option>
                  <option value="vip_rose_platinum" disabled={rivoUser.vipLevel < 7}>
                    Rose Platinum Shine {rivoUser.vipLevel < 7 ? '(VIP 7+)' : '✦'}
                  </option>
                  <option value="vip_emerald_jade" disabled={rivoUser.vipLevel < 9}>
                    Imperial Emerald Shine {rivoUser.vipLevel < 9 ? '(VIP 9+)' : '✦'}
                  </option>
                </select>
                <div className="mt-1.5 flex items-center gap-2 text-xs text-[#91A1B5]">
                  <span>Preview:</span>
                  <RivoUsername
                    name={username || rivoUser.username}
                    nameColor={nameColor}
                    className="font-display font-bold text-sm"
                  />
                </div>
              </div>
            </div>

            <div>
              <label className="block text-xs text-[#C7D0DA] mb-1">Biography</label>
              <textarea
                rows={2}
                maxLength={240}
                value={bio}
                onChange={(e) => setBio(e.target.value)}
                className="w-full p-3.5 rounded-xl bg-[#070A10] border border-[#24364A] text-sm text-white resize-none"
              />
            </div>

            <div className="grid sm:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs text-[#C7D0DA] mb-1">Owned Avatar Frame</label>
                <select
                  value={frameId}
                  onChange={(e) => setFrameId(e.target.value)}
                  className="w-full h-11 px-3 rounded-xl bg-[#070A10] border border-[#24364A] text-xs text-white"
                >
                  {ownedFrames.map((f) => (
                    <option key={f} value={f}>
                      {COSMETIC_CATALOG[f]?.label || f.replaceAll('_', ' ').toUpperCase()}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs text-[#C7D0DA] mb-1">Owned Background</label>
                <select
                  value={backgroundId}
                  onChange={(e) => setBackgroundId(e.target.value)}
                  className="w-full h-11 px-3 rounded-xl bg-[#070A10] border border-[#24364A] text-xs text-white"
                >
                  {ownedBgs.map((b) => (
                    <option key={b} value={b}>
                      {COSMETIC_CATALOG[b]?.label || b}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs text-[#C7D0DA] mb-1">Owned Entrance Effect</label>
                <select
                  value={entranceEffectId}
                  onChange={(e) => setEntranceEffectId(e.target.value)}
                  className="w-full h-11 px-3 rounded-xl bg-[#070A10] border border-[#24364A] text-xs text-white"
                >
                  {ownedEntrances.map((en) => (
                    <option key={en} value={en}>
                      {COSMETIC_CATALOG[en]?.label || en.replaceAll('_', ' ').toUpperCase()}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <button
              type="submit"
              disabled={saving}
              className="min-h-[44px] px-6 rounded-xl rivo-electric-gradient text-white text-sm font-semibold cursor-pointer"
            >
              {saving ? 'Saving...' : 'Save Customization'}
            </button>
          </form>

          {/* My Items: Chat Bubble Skins */}
          <ChatBubblesSection
            initialView="MY_ITEMS"
            onNeedCoins={onOpenWallet}
            onNeedVipRenew={onOpenVip}
          />

          {/* Privacy, Audio & Notifications */}
          <div className="grid lg:grid-cols-12 gap-6">
            <form
              onSubmit={handleSaveSettings}
              className="lg:col-span-7 rounded-2xl bg-[#111A28] border border-[#24364A] p-5 sm:p-6 space-y-4"
            >
              <h2 className="text-sm font-semibold text-white flex items-center gap-2">
                <Bell className="w-4 h-4 text-[#38B6FF]" />
                <span>Privacy, Audio & Notifications</span>
              </h2>

              <div className="space-y-2.5 text-sm text-[#C7D0DA]">
                <label className="flex items-center justify-between py-2 border-b border-[#24364A]/60 cursor-pointer">
                  <span>Show online presence status</span>
                  <input
                    type="checkbox"
                    checked={privacyOnlineVisible}
                    onChange={(e) => setPrivacyOnlineVisible(e.target.checked)}
                  />
                </label>
                <label className="flex items-center justify-between py-2 border-b border-[#24364A]/60 cursor-pointer">
                  <span>Allow direct messages from community members</span>
                  <input
                    type="checkbox"
                    checked={privacyAllowMessages}
                    onChange={(e) => setPrivacyAllowMessages(e.target.checked)}
                  />
                </label>
                <label className="flex items-center justify-between py-2 border-b border-[#24364A]/60 cursor-pointer">
                  <span>Show active relationships on Public Profile</span>
                  <input
                    type="checkbox"
                    checked={privacyShowRelationships}
                    onChange={(e) => setPrivacyShowRelationships(e.target.checked)}
                  />
                </label>
                <label className="flex items-center justify-between py-2 border-b border-[#24364A]/60 cursor-pointer">
                  <span>Show CP link in rooms</span>
                  <input
                    type="checkbox"
                    checked={showCpInRooms}
                    onChange={(e) => setShowCpInRooms(e.target.checked)}
                  />
                </label>
                <label className="flex items-center justify-between py-2 border-b border-[#24364A]/60 cursor-pointer">
                  <span>Show relationship tags in rooms</span>
                  <input
                    type="checkbox"
                    checked={showTagsInRooms}
                    onChange={(e) => setShowTagsInRooms(e.target.checked)}
                  />
                </label>
                <div className="flex items-center justify-between py-2 border-b border-[#24364A]/60 gap-3">
                  <span>When both CP &amp; Tag exist in rooms</span>
                  <select
                    value={roomLinkPreference}
                    onChange={(e) =>
                      setRoomLinkPreference(e.target.value === 'TAG' ? 'TAG' : 'CP')
                    }
                    className="px-2.5 py-1 rounded-lg bg-[#070A10] border border-[#24364A] text-xs text-white focus:outline-none focus:border-[#087FFF]"
                  >
                    <option value="CP">Show CP (default)</option>
                    <option value="TAG">Show Relationship Tag</option>
                  </select>
                </div>
                <label className="flex items-center justify-between py-2 border-b border-[#24364A]/60 cursor-pointer">
                  <span>Show published moments on Public Profile</span>
                  <input
                    type="checkbox"
                    checked={privacyShowMoments}
                    onChange={(e) => setPrivacyShowMoments(e.target.checked)}
                  />
                </label>
                <label className="flex items-center justify-between py-2 border-b border-[#24364A]/60 cursor-pointer">
                  <span>Invisible visitor (browse profiles without appearing in Visitors)</span>
                  <input
                    type="checkbox"
                    checked={privacyInvisibleVisitor}
                    onChange={(e) => setPrivacyInvisibleVisitor(e.target.checked)}
                  />
                </label>
                <label className="flex items-center justify-between py-2 border-b border-[#24364A]/60 cursor-pointer">
                  <span>Photo protection (disable downloads &amp; screenshots of profile photos)</span>
                  <input
                    type="checkbox"
                    checked={privacyPhotoProtection}
                    onChange={(e) => setPrivacyPhotoProtection(e.target.checked)}
                  />
                </label>
                <label className="flex items-center justify-between py-2 border-b border-[#24364A]/60 cursor-pointer gap-3">
                  <div>
                    <span className="block">Show my name in Guard rankings</span>
                    <span className="block text-[11px] text-[#91A1B5]">
                      When off, you appear as &ldquo;Anonymous guard&rdquo; on Guard leaderboards
                    </span>
                  </div>
                  <input
                    type="checkbox"
                    checked={privacyShowInGuardRankings}
                    onChange={(e) => setPrivacyShowInGuardRankings(e.target.checked)}
                  />
                </label>
                <label className="flex items-center justify-between py-2 border-b border-[#24364A]/60 cursor-pointer">
                  <span>WebRTC echo cancellation & noise suppression</span>
                  <input
                    type="checkbox"
                    checked={audioNoiseSuppression}
                    onChange={(e) => setAudioNoiseSuppression(e.target.checked)}
                  />
                </label>
                <label className="flex items-center justify-between py-2 border-b border-[#24364A]/60 cursor-pointer">
                  <span>Gift & VIP milestone alerts</span>
                  <input
                    type="checkbox"
                    checked={notifyGifts}
                    onChange={(e) => setNotifyGifts(e.target.checked)}
                  />
                </label>
                <label className="flex items-center justify-between py-2 border-b border-[#24364A]/60 cursor-pointer">
                  <span>Show chat bubbles (in private &amp; group chat)</span>
                  <input
                    type="checkbox"
                    checked={showChatBubbles}
                    onChange={(e) => setShowChatBubbles(e.target.checked)}
                  />
                </label>
                <label className="flex items-center justify-between py-2 border-b border-[#24364A]/60 cursor-pointer">
                  <span>Direct message &amp; room invitation alerts</span>
                  <input
                    type="checkbox"
                    checked={notifyMessages}
                    onChange={(e) => setNotifyMessages(e.target.checked)}
                  />
                </label>
                <div className="pt-2.5 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <span className="block font-medium text-white">Graphics</span>
                      <span className="block text-[11px] text-[#91A1B5]">
                        Active: <strong className="text-[#38B6FF] uppercase">{effectiveGraphics}</strong>{' '}
                        (DPR &le;{graphicsCaps.maxDpr}x · Textures {graphicsCaps.maxTextureSize}px · Shadows{' '}
                        {graphicsCaps.shadows ? 'On' : 'Off'})
                      </span>
                    </div>
                  </div>
                  <div
                    role="radiogroup"
                    aria-label="Graphics quality"
                    className="grid grid-cols-5 gap-1.5"
                  >
                    {(
                      [
                        { id: 'auto', label: 'Auto' },
                        { id: 'low', label: 'Low' },
                        { id: 'medium', label: 'Medium' },
                        { id: 'high', label: 'High' },
                        { id: 'ultra', label: 'Ultra' },
                      ] as { id: GraphicsQualityPreference; label: string }[]
                    ).map((opt) => {
                      const active = graphicsPref === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          role="radio"
                          aria-checked={active}
                          onClick={() => setGraphicsPref(opt.id)}
                          className={`min-h-[44px] rounded-xl border text-xs font-bold transition cursor-pointer ${
                            active
                              ? 'bg-[#087FFF] border-[#38B6FF] text-white shadow'
                              : 'bg-[#0B1220] border-[#24364A] text-[#C7D0DA] hover:border-[#38B6FF]/50'
                          }`}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                  {graphicsPref === 'ultra' && effectiveGraphics !== 'ultra' && (
                    <p className="text-[11px] text-amber-300/90">
                      Device capability guard limited Active quality to {effectiveGraphics.toUpperCase()} for smooth framerate.
                    </p>
                  )}
                </div>
              </div>

              <button
                type="submit"
                disabled={saving}
                className="min-h-[44px] px-6 rounded-xl rivo-electric-gradient text-white text-sm font-semibold cursor-pointer"
              >
                {saving ? 'Updating...' : 'Save Preferences'}
              </button>
            </form>

            <div className="lg:col-span-5 space-y-4">
              {/* Quick Navigation: Language, Parental Control Mode, Security Center */}
              <div className="rounded-2xl bg-[#111A28] border border-[#24364A] divide-y divide-[#24364A]/65 overflow-hidden">
                <button
                  type="button"
                  onClick={() => setActiveView('LANGUAGE')}
                  className="w-full h-14 px-4 flex items-center justify-between gap-3 text-left hover:bg-[#152133] transition-colors cursor-pointer"
                >
                  <span className="flex items-center gap-3 text-sm font-semibold text-white">
                    <Globe className="w-4 h-4 text-sky-400" />
                    <span>Language</span>
                  </span>
                  <span className="flex items-center gap-2 text-xs text-[#91A1B5]">
                    <span>{currentLangMeta.native || currentLangMeta.label}</span>
                    <ChevronRight className="w-4 h-4" />
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => setActiveView('PARENTAL')}
                  className="w-full h-14 px-4 flex items-center justify-between gap-3 text-left hover:bg-[#152133] transition-colors cursor-pointer"
                >
                  <span className="flex items-center gap-3 text-sm font-semibold text-white">
                    <Shield className="w-4 h-4 text-cyan-400" />
                    <span>Parental Control Mode</span>
                  </span>
                  <span className="flex items-center gap-2 text-xs">
                    <span
                      className={
                        rivoUser.parentalControlEnabled
                          ? 'text-[#FF8A2B] font-semibold'
                          : 'text-[#91A1B5]'
                      }
                    >
                      {rivoUser.parentalControlEnabled ? 'ON' : 'Off'}
                    </span>
                    <ChevronRight className="w-4 h-4 text-[#91A1B5]" />
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => setActiveView('SECURITY')}
                  className="w-full h-14 px-4 flex items-center justify-between gap-3 text-left hover:bg-[#152133] transition-colors cursor-pointer"
                >
                  <span className="flex items-center gap-3 text-sm font-semibold text-white">
                    <Settings className="w-4 h-4 text-indigo-400" />
                    <span>Security Center</span>
                  </span>
                  <ChevronRight className="w-4 h-4 text-[#91A1B5]" />
                </button>
              </div>

              <div className="rounded-2xl bg-[#111A28] border border-[#24364A] p-5 space-y-3 text-xs text-[#91A1B5]">
                <h3 className="text-sm font-semibold text-white">Account &amp; Security</h3>
                <p>
                  Verified Email: <span className="text-white">{rivoUser.email}</span>
                </p>
                <p>
                  RIVO Unique ID:{' '}
                  <span className="font-mono-num text-[#38B6FF]">{rivoUser.rivoId}</span>
                </p>
                <p className="pt-2 border-t border-[#24364A]">
                  Personal identifiers and privacy preferences are isolated from public profiles. Coins, Charm, Level, and VIP balances are strictly verified server-side.
                </p>
              </div>

              {/* Install App (PWA / Android Home Screen) */}
              <div className="rounded-2xl bg-[#111A28] border border-[#24364A] p-5 space-y-3">
                <h3 className="text-sm font-semibold text-white">App &amp; Offline Support</h3>
                <p className="text-xs text-[#91A1B5]">
                  Install RIVO to your home screen for fullscreen voice rooms and quick launch.
                </p>
                <PWAInstallButton />
              </div>

              {/* Legal, Policies & Safety (Play Store Compliance) */}
              <div className="rounded-2xl bg-[#111A28] border border-[#24364A] p-5 space-y-2.5">
                <h3 className="text-sm font-semibold text-white flex items-center gap-2">
                  <FileText className="w-4 h-4 text-[#38B6FF]" />
                  <span>Legal &amp; Community Safety</span>
                </h3>
                <div className="divide-y divide-[#24364A]/60 text-xs">
                  {(
                    [
                      ['PRIVACY', 'Privacy Policy'],
                      ['TERMS', 'Terms of Service'],
                      ['GUIDELINES', 'Community Guidelines'],
                      ['AGE_SAFETY', '16+ Age & Content Safety Notice'],
                    ] as [LegalDocKind, string][]
                  ).map(([kind, label]) => (
                    <button
                      key={kind}
                      type="button"
                      onClick={() => setLegalDoc(kind)}
                      className="w-full py-2.5 flex items-center justify-between text-[#C7D0DA] hover:text-white cursor-pointer"
                    >
                      <span>{label}</span>
                      <ChevronRight className="w-4 h-4 text-[#91A1B5]" />
                    </button>
                  ))}
                </div>
              </div>

              {/* Blocked Users Management */}
              <div className="rounded-2xl bg-[#111A28] border border-[#24364A] p-5 space-y-3">
                <h3 className="text-sm font-semibold text-white flex items-center gap-2">
                  <Ban className="w-4 h-4 text-rose-400" />
                  <span>Blocked Users ({blockedUsers.length})</span>
                </h3>
                {blockedUsers.length === 0 ? (
                  <p className="text-xs text-[#91A1B5]">
                    You haven&apos;t blocked anyone. You can report or block any member from their profile.
                  </p>
                ) : (
                  <div className="space-y-2 max-h-40 overflow-y-auto">
                    {blockedUsers.map((bu) => (
                      <div
                        key={bu.uid}
                        className="flex items-center justify-between gap-2 rounded-xl bg-[#070A10] border border-[#24364A] px-3 py-2 text-xs"
                      >
                        <div className="min-w-0">
                          <p className="text-white font-semibold truncate">{bu.username}</p>
                          {bu.rivoId && (
                            <p className="text-[10px] font-mono-num text-[#91A1B5]">{bu.rivoId}</p>
                          )}
                        </div>
                        <button
                          type="button"
                          disabled={unblockingUid === bu.uid}
                          onClick={async () => {
                            setUnblockingUid(bu.uid);
                            try {
                              await apiRequest(`/api/users/${encodeURIComponent(bu.uid)}/block`, {
                                method: 'DELETE',
                              });
                              setBlockedUsers((prev) => prev.filter((x) => x.uid !== bu.uid));
                              flashNotice(`Unblocked ${bu.username}.`);
                            } catch (err: any) {
                              setError(err.message || 'Could not unblock user.');
                            } finally {
                              setUnblockingUid(null);
                            }
                          }}
                          className="px-2.5 py-1 rounded-lg bg-[#111A28] border border-[#24364A] text-[#38B6FF] hover:text-white font-semibold cursor-pointer shrink-0"
                        >
                          {unblockingUid === bu.uid ? '...' : 'Unblock'}
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Developer Tools · Debug Log (Admins Only) */}
              {adminRole && <DeveloperDebugLogCard />}

              {adminRole && (
                <button
                  type="button"
                  onClick={onOpenAdmin}
                  className="w-full min-h-[46px] rounded-xl bg-[#087FFF]/15 hover:bg-[#087FFF]/25 border border-[#087FFF]/50 text-[#38B6FF] text-sm font-semibold inline-flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Shield className="w-4 h-4" />
                  <span>Open Admin Console ({adminRole})</span>
                </button>
              )}

              <button
                type="button"
                onClick={logout}
                className="w-full min-h-[46px] rounded-xl bg-[#111A28] hover:bg-[#17253B] border border-[#24364A] text-[#C7D0DA] hover:text-white text-sm font-semibold inline-flex items-center justify-center gap-2 cursor-pointer"
              >
                <LogOut className="w-4 h-4" />
                <span>Sign Out of RIVO</span>
              </button>

              {/* Mandatory Google Play Account Deletion */}
              <div className="rounded-2xl bg-red-950/25 border border-red-500/35 p-4 space-y-2.5">
                <div className="flex items-center gap-2 text-red-300 text-xs font-bold">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <span>Danger Zone · Permanent Account Deletion</span>
                </div>
                <p className="text-[11px] text-red-200/80 leading-relaxed">
                  Permanently deletes your RIVO profile, coin wallet, uploaded images, room seats, and authentication account. This cannot be undone.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setDeleteConfirmText('');
                    setDeleteError(null);
                    setShowDeleteAccountModal(true);
                  }}
                  className="w-full min-h-[42px] rounded-xl bg-red-500/15 hover:bg-red-500/25 border border-red-500/45 text-red-200 text-xs font-bold inline-flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Trash2 className="w-4 h-4" />
                  <span>Delete My Account</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* CREATE A GIFT & MY GIFTS SUB-SCREENS */}
      {(activeView === 'CREATE_GIFT' || activeView === 'MY_GIFTS') && (
        <CreateGiftScreen
          initialTab={activeView === 'MY_GIFTS' ? 'MY_GIFTS' : 'CREATE'}
          onBack={() => setActiveView('DASHBOARD')}
        />
      )}

      {/* Custom DP & Cover Image Upload / Crop / Moderation Modal */}
      {mediaModalKind && (
        <ProfileMediaCropModal
          kind={mediaModalKind}
          currentUrl={
            mediaModalKind === 'avatar'
              ? rivoUser.avatarUrl || ''
              : rivoUser.coverImageUrl || RIVO_ASSETS.profileCoverDefault
          }
          hasCustomAsset={
            mediaModalKind === 'avatar'
              ? Boolean(
                  rivoUser.avatarAssetId || rivoUser.avatarUrl?.startsWith('/api/media/profile/')
                )
              : Boolean(
                  rivoUser.coverAssetId || rivoUser.coverImageUrl?.startsWith('/api/media/profile/')
                )
          }
          onClose={() => setMediaModalKind(null)}
          onUpdated={async () => {
            await Promise.all([refreshAccount(), loadDashboardMeta()]);
            flashNotice(
              mediaModalKind === 'avatar'
                ? 'Profile picture saved and synced across RIVO.'
                : 'Cover photo saved and synced to your Public Profile.'
            );
          }}
        />
      )}

      {/* Help & Support Bottom-Sheet */}
      <HelpSupportSheet open={showHelpSupport} onClose={() => setShowHelpSupport(false)} />

      {/* Legal & Safety Documents Modal */}
      <LegalAndSafetyModal docKind={legalDoc} onClose={() => setLegalDoc(null)} />

      {/* Permanent Account Deletion Confirmation Modal */}
      {showDeleteAccountModal && (
        <div
          className="fixed inset-0 z-[80] bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => !deletingAccount && setShowDeleteAccountModal(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-2xl bg-[#111A28] border border-red-500/45 p-6 space-y-4 shadow-2xl"
          >
            <div className="flex items-center gap-2.5 text-red-300">
              <AlertTriangle className="w-5 h-5 shrink-0" />
              <h3 className="font-display text-lg font-bold text-white">
                Permanently Delete Account
              </h3>
            </div>
            <p className="text-xs text-[#C7D0DA] leading-relaxed">
              This will permanently remove your RIVO ID (<span className="font-mono-num text-white">{rivoUser.rivoId}</span>), remaining coins, Charm, Level progress, badges, uploaded photos, and Firebase login. This action is irreversible.
            </p>
            {deleteError && (
              <div className="p-3 rounded-xl bg-red-500/15 border border-red-500/40 text-xs text-red-200">
                {deleteError}
              </div>
            )}
            <div>
              <label className="block text-xs text-[#C7D0DA] mb-1.5">
                Type <span className="font-mono-num font-bold text-red-300">DELETE</span> to confirm:
              </label>
              <input
                type="text"
                value={deleteConfirmText}
                onChange={(e) => setDeleteConfirmText(e.target.value)}
                placeholder="DELETE"
                className="w-full h-11 px-3.5 rounded-xl bg-[#070A10] border border-[#24364A] focus:border-red-500 focus:outline-none text-sm font-mono-num uppercase text-white"
              />
            </div>
            <div className="flex justify-end gap-2.5 pt-1">
              <button
                type="button"
                disabled={deletingAccount}
                onClick={() => setShowDeleteAccountModal(false)}
                className="min-h-[42px] px-4 rounded-xl bg-[#070A10] border border-[#24364A] text-xs font-semibold text-[#C7D0DA] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deletingAccount || deleteConfirmText.trim().toUpperCase() !== 'DELETE'}
                onClick={async () => {
                  setDeletingAccount(true);
                  setDeleteError(null);
                  try {
                    await deleteAccount();
                  } catch (err: any) {
                    setDeleteError(err.message || 'Could not delete account right now.');
                    setDeletingAccount(false);
                  }
                }}
                className="min-h-[42px] px-5 rounded-xl bg-red-600 hover:bg-red-500 disabled:opacity-45 text-xs font-bold text-white cursor-pointer"
              >
                {deletingAccount ? 'Deleting...' : 'Delete Permanently'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* VIP Entrance Effect Live Preview Banner (Settings > VIP Effect Preview) */}
      <VipEntranceBanner
        queue={previewEntranceQueue}
        onComplete={handlePreviewEntranceComplete}
      />
    </div>
  );
}
