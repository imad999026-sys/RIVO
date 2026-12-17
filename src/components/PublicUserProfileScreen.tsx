import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import { Camera, Heart, ShoppingBag, X } from 'lucide-react';
import { apiRequest, createIdempotencyKey, rivoSocket } from '../lib/api';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { useAuth } from '../context/AuthContext';
import { RIVO_ASSETS, RivoAvatar } from './RivoBrand';
import { ProfileMediaCropModal } from './ProfileMediaCropModal';
import { RingCollectionArtwork } from './RingCollectionArtwork';
import { RivoGiftStoreSheet, type GiftRecipientOption } from './RivoGiftStoreSheet';
import {
  UnifiedLightProfileView,
  type ProfileMomentPreview,
  type TagPickerFriendOption,
} from './UnifiedLightProfileView';
import { CoinIcon } from './CoinIcon';
import type { ActiveGiftVisual } from './GiftAnimationOverlay';
import type {
  MarriageHallOverview,
  ProposalEligibilityStatus,
  PublicUserProfilePayload,
  UserGender,
  WeddingRingItem,
} from '../types/rivo';

const COUNTRY_OPTIONS: { code: string; name: string; flag: string }[] = [
  { code: 'IN', name: 'India', flag: '🇮🇳' },
  { code: 'US', name: 'United States', flag: '🇺🇸' },
  { code: 'GB', name: 'United Kingdom', flag: '🇬🇧' },
  { code: 'AE', name: 'United Arab Emirates', flag: '🇦🇪' },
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

export function PublicUserProfileScreen({
  targetUid,
  onClose,
  onOpenUserProfile,
  onStartChat,
  onOpenWallet,
  onTriggerGiftVisual,
  onOpenCoupleProfile,
  onOpenMarriageHall,
  onOpenRoom,
  onOpenFamily,
  onOpenVipCenter,
}: {
  targetUid: string;
  onClose: () => void;
  onOpenUserProfile: (uid: string) => void;
  onStartChat: (peer: { uid: string; username: string }) => void;
  onOpenWallet: () => void;
  onTriggerGiftVisual: (visual: ActiveGiftVisual) => void;
  onOpenCoupleProfile?: (marriageId: string) => void;
  onOpenMarriageHall?: () => void;
  onOpenRoom?: (roomId: string) => void;
  onOpenFamily?: (familyId: string) => void;
  onOpenVipCenter?: () => void;
}) {
  const { rivoUser, wallet, refreshAccount } = useAuth();

  const [profile, setProfile] = useState<PublicUserProfilePayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  // Follow state
  const [isFollowing, setIsFollowing] = useState(false);
  const [followBusy, setFollowBusy] = useState(false);

  // Real moments from Firestore
  const [moments, setMoments] = useState<ProfileMomentPreview[]>([]);
  const [selectedMoment, setSelectedMoment] = useState<ProfileMomentPreview | null>(null);

  // Gift / Tags store sheet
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

  // Own profile Edit sheet + media cropper
  const [showEditProfile, setShowEditProfile] = useState(false);
  const [editUsername, setEditUsername] = useState('');
  const [editSignature, setEditSignature] = useState('');
  const [editGender, setEditGender] = useState<UserGender>('UNDISCLOSED');
  const [editCountryCode, setEditCountryCode] = useState('IN');
  const [editAllowMessages, setEditAllowMessages] = useState(true);
  const [editShowRelationships, setEditShowRelationships] = useState(true);
  const [editShowMoments, setEditShowMoments] = useState(true);
  const [editShowOnline, setEditShowOnline] = useState(true);
  const [savingProfile, setSavingProfile] = useState(false);
  const [mediaModalKind, setMediaModalKind] = useState<'avatar' | 'cover' | null>(null);

  // Report & Block modals
  const [showReportModal, setShowReportModal] = useState(false);
  const [reportReason, setReportReason] = useState('Harassment or Abusive Conduct');
  const [reportDetails, setReportDetails] = useState('');
  const [submittingReport, setSubmittingReport] = useState(false);
  const [blockingBusy, setBlockingBusy] = useState(false);

  // Marriage Proposal Modal
  const [showProposeModal, setShowProposeModal] = useState(false);
  const [proposalRingId, setProposalRingId] = useState('');
  const [proposalMessage, setProposalMessage] = useState('');
  const [proposalBusy, setProposalBusy] = useState(false);
  const [proposalErr, setProposalErr] = useState<string | null>(null);
  const [ringCatalog, setRingCatalog] = useState<WeddingRingItem[]>([]);
  const [ownedRingIds, setOwnedRingIds] = useState<string[]>([]);
  const [proposalEligibility, setProposalEligibility] = useState<ProposalEligibilityStatus | null>(null);
  const [showRingShopInPropose, setShowRingShopInPropose] = useState(false);
  const [buyingRingId, setBuyingRingId] = useState<string | null>(null);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    window.setTimeout(() => {
      setToast((curr) => (curr === msg ? null : curr));
    }, 3000);
  }, []);

  const loadPublicProfile = useCallback(async () => {
    if (!rivoUser?.uid) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const data = await apiRequest<PublicUserProfilePayload>(
        `/api/users/${encodeURIComponent(targetUid)}/public-profile`,
        { suppressDebugLogOn404: true }
      );
      setProfile(data);
    } catch (err: any) {
      if (err?.isNotFound || err?.status === 404 || err?.isEndpointMissing) {
        setProfile(null);
        setError(null);
      } else {
        setError(err?.message || 'Unable to load user profile.');
      }
    } finally {
      setLoading(false);
    }
  }, [rivoUser?.uid, targetUid]);

  useEffect(() => {
    if (!rivoUser?.uid) return;
    void loadPublicProfile();
  }, [rivoUser?.uid, loadPublicProfile]);

  // Real-time updates for gifts, marriage, and accepted relationship tags
  useEffect(() => {
    const unsub = rivoSocket.subscribe((msg) => {
      if (
        (msg.type === 'profile:gift_updated' && msg.receiverUid === targetUid) ||
        msg.type === 'marriage:updated' ||
        msg.type === 'couple:background_updated' ||
        msg.type === 'relationship_tag:responded'
      ) {
        void loadPublicProfile();
      }
    });
    return unsub;
  }, [targetUid, loadPublicProfile]);

  // Follow state
  useEffect(() => {
    if (!rivoUser || rivoUser.uid === targetUid) {
      setIsFollowing(false);
      return;
    }
    const followId = `fl_${rivoUser.uid}_${targetUid}`;
    getDoc(doc(db, 'follows', followId))
      .then((snap) => setIsFollowing(snap.exists()))
      .catch(() => {});
  }, [rivoUser, targetUid]);

  // Real Moments from Firestore
  useEffect(() => {
    if (!rivoUser || !profile) return;
    if (!profile.privacy.showMoments) {
      setMoments([]);
      return;
    }

    const qMoments = profile.isOwnProfile
      ? query(collection(db, 'moments'), where('authorId', '==', targetUid), limit(24))
      : query(
          collection(db, 'moments'),
          where('authorId', '==', targetUid),
          where('visibility', '==', 'PUBLIC'),
          limit(24)
        );

    const unsub = onSnapshot(
      qMoments,
      (snap) => {
        const items = snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<ProfileMomentPreview, 'id'>) }))
          .sort((a, b) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0));
        setMoments(items);
      },
      (err) => {
        try {
          handleFirestoreError(err, OperationType.LIST, 'moments');
        } catch {
          setMoments([]);
        }
      }
    );
    return () => unsub();
  }, [rivoUser, profile?.isOwnProfile, profile?.privacy.showMoments, targetUid]);

  // Load ring catalog & eligibility when opening Propose modal
  useEffect(() => {
    if (!showProposeModal) {
      setProposalErr(null);
      return;
    }
    Promise.all([
      apiRequest<MarriageHallOverview>('/api/marriage/hall'),
      apiRequest<{ eligibility: ProposalEligibilityStatus }>(
        `/api/marriage/eligibility/${encodeURIComponent(targetUid)}`
      ),
    ])
      .then(([hall, elig]) => {
        const catalog = hall.ringCatalog || [];
        const owned = hall.ownedRingIds || [];
        setRingCatalog(catalog);
        setOwnedRingIds(owned);
        setProposalEligibility(elig.eligibility || null);
        const firstOwned = catalog.find((r) => owned.includes(r.ringId));
        setProposalRingId(firstOwned ? firstOwned.ringId : '');
      })
      .catch(() => {});
  }, [showProposeModal, targetUid]);

  const handleShareProfile = useCallback(() => {
    if (!profile) return;
    const shareText = `${profile.user.username} on RIVO (ID:${profile.user.rivoId}) — ${window.location.origin}/?profile=${encodeURIComponent(profile.user.rivoId)}`;
    void navigator.clipboard?.writeText(shareText);
    showToast('Profile link copied');
  }, [profile, showToast]);

  const handleToggleFollow = useCallback(async () => {
    if (!rivoUser || !profile || profile.isOwnProfile || followBusy) return;
    setFollowBusy(true);
    const followId = `fl_${rivoUser.uid}_${profile.user.uid}`;
    try {
      if (isFollowing) {
        await deleteDoc(doc(db, 'follows', followId));
        setIsFollowing(false);
        showToast(`Unfollowed ${profile.user.username}`);
      } else {
        await setDoc(doc(db, 'follows', followId), {
          followerId: rivoUser.uid,
          followingId: profile.user.uid,
          createdAt: serverTimestamp(),
        });
        setIsFollowing(true);
        showToast(`Following ${profile.user.username}`);
      }
    } catch (err: any) {
      showToast(err?.message || 'Could not update follow status.');
    } finally {
      setFollowBusy(false);
    }
  }, [rivoUser, profile, followBusy, isFollowing, showToast]);

  const handleChatAction = useCallback(() => {
    if (!profile || profile.isOwnProfile) return;
    if (!profile.privacy.canMessage) {
      showToast(profile.privacy.canMessageReason || 'Direct messages are unavailable.');
      return;
    }
    onStartChat({ uid: profile.user.uid, username: profile.user.username });
  }, [profile, onStartChat, showToast]);

  const handleSaveSignature = useCallback(
    async (nextSignature: string) => {
      await apiRequest('/api/profile', {
        method: 'PATCH',
        body: { signature: nextSignature },
      });
      await Promise.all([loadPublicProfile(), refreshAccount()]);
      showToast('Signature updated');
    },
    [loadPublicProfile, refreshAccount, showToast]
  );

  const openEditProfileModal = useCallback(() => {
    if (!profile?.isOwnProfile || !rivoUser) return;
    setEditUsername(profile.user.username);
    setEditSignature(profile.user.signature || '');
    setEditGender(profile.user.gender || 'UNDISCLOSED');
    setEditCountryCode(profile.user.countryCode || 'IN');
    setEditAllowMessages(rivoUser.privacyAllowMessages ?? true);
    setEditShowRelationships(rivoUser.privacyShowRelationships ?? true);
    setEditShowMoments(rivoUser.privacyShowMoments ?? true);
    setEditShowOnline(rivoUser.privacyOnlineVisible ?? true);
    setShowEditProfile(true);
  }, [profile, rivoUser]);

  const handleSaveFullProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile?.isOwnProfile || !rivoUser) return;
    setSavingProfile(true);
    try {
      const country = COUNTRY_OPTIONS.find((c) => c.code === editCountryCode) || COUNTRY_OPTIONS[0];
      await apiRequest('/api/profile', {
        method: 'PATCH',
        body: {
          username: editUsername.trim(),
          signature: editSignature.trim(),
          gender: editGender,
          countryCode: country.code,
          countryName: country.name,
          privacyAllowMessages: editAllowMessages,
          privacyShowRelationships: editShowRelationships,
          privacyShowMoments: editShowMoments,
          privacyOnlineVisible: editShowOnline,
        },
      });
      await updateDoc(doc(db, 'users', rivoUser.uid, 'private', 'account'), {
        privacyAllowMessages: editAllowMessages,
        privacyOnlineVisible: editShowOnline,
        updatedAt: serverTimestamp(),
      }).catch(() => {});
      await Promise.all([loadPublicProfile(), refreshAccount()]);
      setShowEditProfile(false);
      showToast('Profile updated');
    } catch (err: any) {
      showToast(err?.message || 'Could not save profile changes.');
    } finally {
      setSavingProfile(false);
    }
  };

  const handleToggleBlock = useCallback(async () => {
    if (!profile || profile.isOwnProfile || blockingBusy) return;
    setBlockingBusy(true);
    try {
      if (profile.privacy.isBlockedByMe) {
        await apiRequest(`/api/users/${encodeURIComponent(profile.user.uid)}/block`, {
          method: 'DELETE',
        });
        showToast(`Unblocked ${profile.user.username}`);
      } else {
        await apiRequest(`/api/users/${encodeURIComponent(profile.user.uid)}/block`, {
          method: 'POST',
        });
        showToast(`Blocked ${profile.user.username}`);
      }
      await loadPublicProfile();
    } catch (err: any) {
      showToast(err?.message || 'Could not update block status.');
    } finally {
      setBlockingBusy(false);
    }
  }, [profile, blockingBusy, loadPublicProfile, showToast]);

  const handleSubmitReport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile) return;
    setSubmittingReport(true);
    try {
      await apiRequest('/api/reports', {
        method: 'POST',
        body: {
          targetType: 'USER',
          targetId: profile.user.uid,
          reason: reportReason,
          details: reportDetails.trim(),
        },
      });
      setShowReportModal(false);
      setReportDetails('');
      showToast('Report submitted');
    } catch (err: any) {
      showToast(err?.message || 'Failed to submit report.');
    } finally {
      setSubmittingReport(false);
    }
  };

  const handleQuickBuyRing = async (ring: WeddingRingItem) => {
    if (buyingRingId) return;
    setBuyingRingId(ring.ringId);
    setProposalErr(null);
    try {
      const idempotencyKey = createIdempotencyKey('ring_buy');
      const res = await apiRequest<{ ownedRingIds?: string[] }>('/api/marriage/rings/purchase', {
        method: 'POST',
        idempotencyKey,
        body: { ringId: ring.ringId, idempotencyKey },
      });
      const updatedOwned = res.ownedRingIds || Array.from(new Set([...ownedRingIds, ring.ringId]));
      setOwnedRingIds(updatedOwned);
      setProposalRingId(ring.ringId);
      setShowRingShopInPropose(false);
      showToast(`Purchased ${ring.name}`);
      void refreshAccount();
    } catch (err: any) {
      setProposalErr(err?.message || 'Could not purchase ring.');
    } finally {
      setBuyingRingId(null);
    }
  };

  const handleSubmitProposal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile) return;
    if (!proposalRingId) {
      setProposalErr('Please select or purchase a Wedding Ring first.');
      return;
    }
    setProposalBusy(true);
    setProposalErr(null);
    try {
      await apiRequest('/api/marriage/proposals', {
        method: 'POST',
        body: {
          targetUid: profile.user.uid,
          ringId: proposalRingId,
          message: proposalMessage.trim(),
        },
      });
      setShowProposeModal(false);
      setProposalMessage('');
      showToast(`Proposal sent to ${profile.user.username}`);
      await Promise.all([loadPublicProfile(), refreshAccount()]);
    } catch (err: any) {
      setProposalErr(err?.message || 'Unable to send proposal.');
    } finally {
      setProposalBusy(false);
    }
  };

  const friendOptionsForTagPicker = useMemo<TagPickerFriendOption[]>(() => {
    const map = new Map<string, TagPickerFriendOption>();
    (profile?.topGuards || []).forEach((g) => {
      if (g.uid && g.uid !== rivoUser?.uid) {
        map.set(g.uid, { uid: g.uid, username: g.username, avatarUrl: g.avatarUrl, rivoId: g.rivoId });
      }
    });
    (profile?.user?.savedRelationshipTags || []).forEach((t) => {
      if (t.partnerUid && t.partnerUid !== rivoUser?.uid && !map.has(t.partnerUid)) {
        map.set(t.partnerUid, {
          uid: t.partnerUid,
          username: t.partnerName,
          avatarUrl: t.partnerAvatar,
        });
      }
    });
    return Array.from(map.values());
  }, [profile?.topGuards, profile?.user?.savedRelationshipTags, rivoUser?.uid]);

  return (
    <div className="fixed inset-0 z-[75] bg-rivo-bg">
      <UnifiedLightProfileView
        profile={profile}
        loading={loading}
        error={error}
        isOwnProfile={Boolean(profile?.isOwnProfile)}
        embeddedInTab={false}
        moments={moments}
        isFollowing={isFollowing}
        followBusy={followBusy}
        walletBalance={wallet?.balance ?? 0}
        friendOptionsForTagPicker={friendOptionsForTagPicker}
        onRefresh={loadPublicProfile}
        onBack={onClose}
        onShareProfile={handleShareProfile}
        onOpenSettings={openEditProfileModal}
        onEditProfile={openEditProfileModal}
        onEditCover={() => setMediaModalKind('cover')}
        onEditAvatar={() => setMediaModalKind('avatar')}
        onSaveSignature={profile?.isOwnProfile ? handleSaveSignature : undefined}
        onSelectMoment={(m) => setSelectedMoment(m)}
        onOpenSendGift={(opts) => {
          const recUid = opts?.recipientUid || profile?.user.uid;
          const recName = opts?.recipientName || profile?.user.username || 'User';
          const recAvatar = opts?.recipientAvatar || profile?.user.avatarUrl || '';
          if (!recUid) return;
          setGiftSheetState({
            open: true,
            recipient: {
              uid: recUid,
              username: recName,
              avatarUrl: recAvatar,
              rivoId: recUid === profile?.user.uid ? profile?.user.rivoId : undefined,
            },
            initialTab: opts?.initialTab || 'Gift',
            initialTagId: opts?.initialTagId || null,
          });
        }}
        onStartChat={handleChatAction}
        onToggleFollow={handleToggleFollow}
        onOpenCoupleHome={() => {
          if (profile?.marriageSummary?.marriageId && onOpenCoupleProfile) {
            onOpenCoupleProfile(profile.marriageSummary.marriageId);
          } else if (onOpenMarriageHall) {
            onOpenMarriageHall();
          }
        }}
        onOpenUserProfile={onOpenUserProfile}
        onOpenRoom={onOpenRoom}
        onOpenFamily={onOpenFamily}
        onOpenVipCenter={onOpenVipCenter}
        onOpenWallet={onOpenWallet}
        onOpenPropose={() => setShowProposeModal(true)}
        onOpenReport={() => setShowReportModal(true)}
        onToggleBlock={handleToggleBlock}
        blockingBusy={blockingBusy}
        toastMessage={toast}
      />

      {/* Gift & Relationship Tags Panel (Send Gift OR Send Tag with Accept/Reject) */}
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
          onTriggerGiftVisual({
            id: payload.transactionId || `${payload.gift.id}_${Date.now()}`,
            gift: payload.gift,
            isCinematic:
              payload.animationTier === 'FULLSCREEN_CINEMATIC' ||
              payload.animationTier === 'SERVER_EPIC' ||
              payload.animationTier === 'CINEMATIC',
            animationTier: payload.animationTier,
            senderName: rivoUser?.username,
            receiverName: payload.recipientName,
            recipientMode: payload.recipientMode,
            quantity: payload.quantity,
          });
          showToast(
            payload.gift.relationshipTagId
              ? `Tag request sent to ${payload.recipientName}`
              : `Sent ${payload.quantity}× ${payload.gift.name}`
          );
          void Promise.all([refreshAccount(), loadPublicProfile()]);
        }}
      />

      {/* Dark-themed Edit Profile Sheet (Own Profile) */}
      {showEditProfile && profile?.isOwnProfile && (
        <div
          className="fixed inset-0 z-[90] bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center"
          onClick={() => setShowEditProfile(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md max-h-[90vh] bg-rivo-card border border-rivo-border rounded-t-[28px] sm:rounded-[28px] flex flex-col overflow-hidden shadow-2xl text-white"
          >
            <div className="flex items-center justify-between px-5 py-4 border-b border-rivo-border">
              <h3 className="text-base font-bold font-display">Edit Profile</h3>
              <button
                type="button"
                onClick={() => setShowEditProfile(false)}
                className="w-9 h-9 rounded-full bg-rivo-elevated hover:bg-rivo-border/60 flex items-center justify-center text-rivo-silver cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSaveFullProfile} className="flex-1 overflow-y-auto p-5 space-y-4">
              {/* Avatar & Cover quick actions */}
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
                  value={editUsername}
                  onChange={(e) => setEditUsername(e.target.value)}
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
                    {COUNTRY_OPTIONS.map((c) => (
                      <option key={c.code} value={c.code}>
                        {c.flag} {c.name}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <div className="pt-2 space-y-2 border-t border-rivo-border">
                {[
                  { label: 'Allow direct messages', val: editAllowMessages, set: setEditAllowMessages },
                  { label: 'Show BFF & relationships', val: editShowRelationships, set: setEditShowRelationships },
                  { label: 'Show Moments on profile', val: editShowMoments, set: setEditShowMoments },
                  { label: 'Show online status', val: editShowOnline, set: setEditShowOnline },
                ].map((item) => (
                  <label key={item.label} className="flex items-center justify-between py-1.5 cursor-pointer">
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
                disabled={savingProfile}
                className="w-full h-12 rounded-full rivo-electric-gradient text-white text-sm font-semibold cursor-pointer disabled:opacity-50"
              >
                {savingProfile ? 'Saving...' : 'Save Changes'}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Moment Preview Lightbox */}
      {selectedMoment && (
        <div
          className="fixed inset-0 z-[90] bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setSelectedMoment(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md bg-rivo-card border border-rivo-border rounded-3xl overflow-hidden shadow-2xl text-white"
          >
            <div className="flex items-center justify-between px-4 py-3 border-b border-rivo-border">
              <div className="flex items-center gap-2.5 min-w-0">
                <RivoAvatar
                  src={selectedMoment.authorAvatar || profile?.user.avatarUrl}
                  name={selectedMoment.authorName || profile?.user.username || 'User'}
                  size="sm"
                />
                <span className="text-sm font-semibold truncate">
                  {selectedMoment.authorName || profile?.user.username}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setSelectedMoment(null)}
                className="w-8 h-8 rounded-full bg-rivo-elevated flex items-center justify-center text-rivo-silver cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            {selectedMoment.mediaType === 'IMAGE' && selectedMoment.mediaUrl && (
              <img
                src={selectedMoment.mediaUrl}
                alt="Moment"
                referrerPolicy="no-referrer"
                className="w-full max-h-[55vh] object-cover bg-rivo-bg"
              />
            )}
            <div className="p-4 space-y-2">
              <p className="text-sm text-rivo-silver leading-relaxed">{selectedMoment.content}</p>
              <p className="text-xs text-rivo-muted tabular-nums">
                {selectedMoment.likesCount} Likes · {selectedMoment.commentsCount} Comments
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Report Modal */}
      {showReportModal && profile && (
        <div
          className="fixed inset-0 z-[90] bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center"
          onClick={() => setShowReportModal(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md bg-rivo-card border border-rivo-border rounded-t-[28px] sm:rounded-[28px] p-5 space-y-4 shadow-2xl text-white"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold font-display">Report {profile.user.username}</h3>
              <button
                type="button"
                onClick={() => setShowReportModal(false)}
                className="w-8 h-8 rounded-full bg-rivo-elevated flex items-center justify-center text-rivo-silver cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSubmitReport} className="space-y-3">
              <select
                value={reportReason}
                onChange={(e) => setReportReason(e.target.value)}
                className="w-full h-11 px-3 rounded-xl bg-rivo-bg border border-rivo-border text-sm text-white"
              >
                <option>Harassment or Abusive Conduct</option>
                <option>Spam or Scam</option>
                <option>Inappropriate Profile Content</option>
                <option>Impersonation</option>
              </select>
              <textarea
                rows={3}
                value={reportDetails}
                onChange={(e) => setReportDetails(e.target.value)}
                placeholder="Additional details (optional)..."
                className="w-full p-3 rounded-xl bg-rivo-bg border border-rivo-border text-sm text-white placeholder:text-rivo-muted resize-none"
              />
              <button
                type="submit"
                disabled={submittingReport}
                className="w-full h-11 rounded-full bg-rose-600 hover:bg-rose-500 text-white text-sm font-semibold cursor-pointer disabled:opacity-50"
              >
                {submittingReport ? 'Submitting...' : 'Submit Report'}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Propose CP Modal */}
      {showProposeModal && profile && (
        <div
          className="fixed inset-0 z-[90] bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center"
          onClick={() => setShowProposeModal(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md max-h-[88vh] bg-rivo-card border border-rivo-border rounded-t-[28px] sm:rounded-[28px] flex flex-col overflow-hidden shadow-2xl text-white"
          >
            <div className="flex items-center justify-between px-5 py-4 border-b border-rivo-border">
              <h3 className="text-base font-bold font-display flex items-center gap-2">
                <Heart className="w-4 h-4 text-pink-400 fill-pink-400" />
                <span>Propose to {profile.user.username}</span>
              </h3>
              <button
                type="button"
                onClick={() => setShowProposeModal(false)}
                className="w-8 h-8 rounded-full bg-rivo-elevated flex items-center justify-center text-rivo-silver cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSubmitProposal} className="flex-1 overflow-y-auto p-5 space-y-4">
              {proposalEligibility && !proposalEligibility.canPropose && (
                <div className="p-3 rounded-xl bg-rose-500/15 border border-rose-500/40 text-rose-200 text-xs">
                  {proposalEligibility.blockReason || 'Eligibility requirements not yet met.'}
                </div>
              )}
              {proposalErr && (
                <div className="p-3 rounded-xl bg-rose-500/15 border border-rose-500/40 text-rose-200 text-xs">
                  {proposalErr}
                </div>
              )}

              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-rivo-muted">
                  {showRingShopInPropose ? 'Ring Shop' : 'Your Owned Rings'}
                </span>
                <button
                  type="button"
                  onClick={() => setShowRingShopInPropose((v) => !v)}
                  className="text-xs font-semibold text-rivo-secondary inline-flex items-center gap-1 cursor-pointer"
                >
                  <ShoppingBag className="w-3.5 h-3.5" />
                  <span>{showRingShopInPropose ? 'Back to Owned' : 'Buy a Ring'}</span>
                </button>
              </div>

              {showRingShopInPropose ? (
                <div className="grid grid-cols-2 gap-2.5">
                  {ringCatalog.map((ring) => {
                    const owned = ownedRingIds.includes(ring.ringId);
                    return (
                      <div
                        key={ring.ringId}
                        className="rounded-2xl bg-rivo-bg border border-rivo-border p-3 flex flex-col items-center text-center gap-1.5"
                      >
                        <RingCollectionArtwork ring={ring} size="sm" animate={false} />
                        <p className="text-xs font-bold truncate w-full text-white">{ring.name}</p>
                        <p className="text-[11px] font-bold text-amber-300 inline-flex items-center gap-1 tabular-nums">
                          <CoinIcon size="xs" />
                          <span>{ring.priceCoins.toLocaleString()}</span>
                        </p>
                        <button
                          type="button"
                          disabled={owned || buyingRingId === ring.ringId}
                          onClick={() => void handleQuickBuyRing(ring)}
                          className="w-full py-1.5 rounded-full rivo-electric-gradient text-white text-[11px] font-semibold cursor-pointer disabled:opacity-50"
                        >
                          {owned ? 'Owned' : buyingRingId === ring.ringId ? 'Buying...' : 'Buy'}
                        </button>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-2.5">
                  {ringCatalog
                    .filter((r) => ownedRingIds.includes(r.ringId))
                    .map((ring) => (
                      <button
                        key={ring.ringId}
                        type="button"
                        onClick={() => setProposalRingId(ring.ringId)}
                        className={`rounded-2xl border p-3 flex flex-col items-center text-center gap-1.5 cursor-pointer ${
                          proposalRingId === ring.ringId
                            ? 'border-pink-400 bg-pink-500/15'
                            : 'border-rivo-border bg-rivo-bg'
                        }`}
                      >
                        <RingCollectionArtwork ring={ring} size="sm" animate={false} />
                        <p className="text-xs font-bold truncate w-full text-white">{ring.name}</p>
                      </button>
                    ))}
                  {ownedRingIds.length === 0 && (
                    <div className="col-span-2 py-6 text-center text-xs text-rivo-muted">
                      You don&apos;t own a Wedding Ring yet. Tap &ldquo;Buy a Ring&rdquo; above.
                    </div>
                  )}
                </div>
              )}

              <textarea
                rows={2}
                maxLength={140}
                value={proposalMessage}
                onChange={(e) => setProposalMessage(e.target.value)}
                placeholder="Write your proposal message..."
                className="w-full p-3 rounded-xl bg-rivo-bg border border-rivo-border text-sm text-white placeholder:text-rivo-muted resize-none"
              />

              <button
                type="submit"
                disabled={proposalBusy || !proposalRingId}
                className="w-full h-12 rounded-full bg-gradient-to-r from-pink-500 to-rose-500 text-white text-sm font-semibold cursor-pointer disabled:opacity-50"
              >
                {proposalBusy ? 'Sending...' : 'Send Proposal'}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Avatar / Cover Crop Modal */}
      {mediaModalKind && profile?.isOwnProfile && (
        <ProfileMediaCropModal
          kind={mediaModalKind}
          currentUrl={
            mediaModalKind === 'avatar'
              ? profile.user.avatarUrl
              : profile.user.coverImageUrl || RIVO_ASSETS.profileCoverDefault
          }
          onClose={() => setMediaModalKind(null)}
          onUpdated={async () => {
            setMediaModalKind(null);
            await Promise.all([loadPublicProfile(), refreshAccount()]);
            showToast(mediaModalKind === 'avatar' ? 'Avatar updated' : 'Cover photo updated');
          }}
        />
      )}
    </div>
  );
}
