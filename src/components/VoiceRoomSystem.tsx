import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence } from 'motion/react';
import { collection, onSnapshot, query, where } from 'firebase/firestore';
import {
  ArrowLeft,
  Crown,
  Gamepad2,
  Gift,
  Globe,
  Heart,
  HeartHandshake,
  Image as ImageIcon,
  Info,
  LayoutGrid,
  Lock,
  LogOut,
  Megaphone,
  Mic,
  MicOff,
  MoreHorizontal,
  Plus,
  Radio,
  ScrollText,
  Search,
  Send,
  Shield,
  ShieldCheck,
  SlidersHorizontal,
  Smile,
  Sparkles,
  Tag,
  TrendingUp,
  Trophy,
  Unlock,
  User,
  UserPlus,
  Users,
  Volume2,
  VolumeX,
  X,
  Youtube,
} from 'lucide-react';
import { apiRequest, createIdempotencyKey } from '../lib/api';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { useAuth } from '../context/AuthContext';
import { getChatBubbleSkin } from '../config/chatBubbles';
import { ChatBubbleMessage } from './ChatBubbleMessage';
import { useVoiceSession } from '../context/VoiceSessionContext';
import { hasActiveVip, isVipOnlyFrame } from '../config/economyConfig';
import {
  getEffectiveCumulativeRoomPointsForLevel,
} from '../config/levelConfig';
import {
  MAX_ROOM_TAGS,
  ROOM_SEAT_CONFIG,
  ROOM_TAGS,
  getRelationshipLinkPalette,
} from '../config/roomConfig';
import { EMOTE_COOLDOWN_MS, parseEmoteMessage } from '../config/emotesConfig';
import { getBffLevelEffectSpec } from '../config/bffConfig';
import {
  AvatarWithFrame,
  RIVO_ASSETS,
  RivoAvatar,
  RivoImage,
  RivoUsername,
  getGiftArtwork,
} from './RivoBrand';
import { CoinIcon } from './CoinIcon';
import { RivoCharmBadge, RivoRoomLevelBadge, RivoVipBadge } from './RivoBadges';
import { LuxuryRoomBackdrop } from './LuxuryRoomBackdrop';
import { RoomBackgroundModal } from './RoomBackgroundModal';
import { VoiceRoomMemberSheet } from './VoiceRoomMemberSheet';
import { RoomInviteSheet } from './RoomInviteSheet';
import { VoiceRoomDetailsView } from './VoiceRoomDetailsView';
import { AdvancedRoomLevelView } from './AdvancedRoomLevelView';
import { RivoGiftStoreSheet } from './RivoGiftStoreSheet';
import { RoomEntranceBanner } from './RoomEntranceBanner';
import { RoomVideoStage } from './RoomVideoStage';
import { BffTagVisualEffects } from './BffTagVisualEffects';
import { RelationshipTagIconSvg } from './RelationshipTagIconSvg';
import {
  ChatEmoteBubble,
  EmotePickerPanel,
  EmoteTriggerButton,
  SeatEmoteOverlay,
} from './EmoteSystem';
import { VirtualList } from './VirtualList';
import { SeatRelationshipLink } from './SeatRelationshipLink';
import { VoiceRoomSeatStage } from './VoiceRoomSeatStage';
import { ChatGiftThumb } from './ChatGiftThumb';
import { RoomSettingsDrawer } from './RoomSettingsDrawer';
import { VoiceDiagnosticsModal } from './VoiceDiagnosticsModal';
import { logDebugError } from '../lib/debugLog';
import type {
  ActiveRelationshipTag,
  RelationshipType,
  RoomEmoteEvent,
  RoomLevelThresholdConfig,
  RoomMode,
  RoomRole,
  RoomSeat,
  RoomSeatLink,
  RoomType,
  VoiceRoom,
  VoiceRoomCategory,
} from '../types/rivo';
import type { ActiveGiftVisual } from './GiftAnimationOverlay';

const VOICE_ROOM_CATEGORIES: VoiceRoomCategory[] = [
  'Lounge',
  'Music',
  'Friends',
  'Video',
  'Gaming',
  'Dating',
];

const RELATIONSHIP_LABELS: Record<RelationshipType, string> = {
  BFF: 'BFF',
  BRO_SIS: 'Bro-Sis',
  BESTIES: 'Besties',
  BRO: 'Bro',
  CONFIDANT: 'Confidant',
  PARTNER: 'Partner',
};

type RoomSubView = 'STAGE' | 'DETAILS' | 'LEVELS';

export function VoiceRoomSystem({
  initialRoomId,
  onClearInitialRoom,
  onTriggerGiftVisual,
  onOpenWallet,
  onOpenGames,
  onOpenUserProfile,
}: {
  initialRoomId: string | null;
  onClearInitialRoom: () => void;
  onTriggerGiftVisual: (visual: ActiveGiftVisual) => void;
  onOpenWallet: () => void;
  onOpenGames?: () => void;
  onOpenUserProfile: (uid: string) => void;
}) {
  const { rivoUser, wallet, adminRole, refreshAccount } = useAuth();
  const {
    activeRoom,
    setActiveRoom,
    isMinimized,
    minimizeRoom,
    joinRoom,
    attachCreatedRoom,
    leaveRoom,
    micActive,
    micMuted,
    speakerMuted,
    speakerVolume,
    setSpeakerVolume,
    serverClockOffsetMs,
    audioConnStatus,
    audioTransportLabel,
    audioStatusMsg,
    sessionError,
    clearSessionError,
    audioDevices,
    selectedInputDeviceId,
    setSelectedInputDeviceId,
    refreshAudioDevices,
    startLiveMicrophone,
    stopLocalMicOnly,
    toggleMicrophone,
    toggleSpeaker,
    entranceQueue,
    shiftEntranceEvent,
    activeSeatEmotes,
    floatingUnseatedEmotes,
    triggerLocalSeatEmote,
    voiceConfigured,
    voiceConnectionState,
    voiceSpeakingLevels,
    voiceSpeakingUids,
    autoplayBlocked,
    unlockVoiceAudio,
    micPromptNotice,
    clearMicPromptNotice,
  } = useVoiceSession();
  const [rooms, setRooms] = useState<VoiceRoom[]>([]);
  const [myAdvancedRoom, setMyAdvancedRoom] = useState<VoiceRoom | null>(null);
  const [followedUids, setFollowedUids] = useState<string[]>([]);
  const [levelConfig, setLevelConfig] = useState<RoomLevelThresholdConfig[]>([]);
  const [loading, setLoading] = useState(true);
  const [lobbyFilter, setLobbyFilter] = useState<'ALL' | 'RECENT' | 'FOLLOWING'>('ALL');
  const [category, setCategory] = useState<string>('ALL');
  const [selectedTagFilter, setSelectedTagFilter] = useState<string>('ALL');
  const [searchLobby, setSearchLobby] = useState('');
  const [subView, setSubView] = useState<RoomSubView>('STAGE');
  const [confirmRoomModeTarget, setConfirmRoomModeTarget] = useState<RoomMode | null>(null);
  const [showVolumePopover, setShowVolumePopover] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Create room modal (Voice Room or Video Watch Together Room + up to 3 tags)
  const [showCreate, setShowCreate] = useState(false);
  const [createModalMode, setCreateModalMode] = useState<'CHOOSE' | 'NORMAL' | 'ADVANCED'>('CHOOSE');
  const [newRoomType, setNewRoomType] = useState<RoomType>('NORMAL');
  const [newRoomMode, setNewRoomMode] = useState<RoomMode>('VOICE');
  const [newTags, setNewTags] = useState<string[]>([]);
  const [newTitle, setNewTitle] = useState('');
  const [newTopic, setNewTopic] = useState('');
  const [newCategory, setNewCategory] = useState<VoiceRoom['category']>('Lounge');
  const [newRegion, setNewRegion] = useState('India · Global');
  const [newPrivate, setNewPrivate] = useState(false);
  const [newPassword, setNewPassword] = useState('');
  const [creatingRoom, setCreatingRoom] = useState(false);
  const [savingSettings, setSavingSettings] = useState(false);

  // Edit tags modal inside active room
  const [showEditTagsModal, setShowEditTagsModal] = useState(false);
  const [editTagsDraft, setEditTagsDraft] = useState<string[]>([]);

  // Password join modal
  const [passwordRoom, setPasswordRoom] = useState<VoiceRoom | null>(null);
  const [joinPassword, setJoinPassword] = useState('');

  // Room panels & menus
  const [showMemberSheet, setShowMemberSheet] = useState(false);
  const [memberSheetInitialTab, setMemberSheetInitialTab] = useState<'ONLINE' | 'MEMBERS' | 'CONTRIBUTION'>('ONLINE');
  const [showInviteSheet, setShowInviteSheet] = useState(false);
  const [showSettingsMenu, setShowSettingsMenu] = useState(false);
  const [showMoreFeatures, setShowMoreFeatures] = useState(false);
  const [showEmotePanel, setShowEmotePanel] = useState(false);
  const [lastEmoteSentAt, setLastEmoteSentAt] = useState(0);
  const [showDeviceModal, setShowDeviceModal] = useState(false);
  const [showBackgroundModal, setShowBackgroundModal] = useState(false);
  const [selectedSeatForAction, setSelectedSeatForAction] = useState<RoomSeat | null>(null);
  const [inviteTargetSeatIndex, setInviteTargetSeatIndex] = useState<number | null>(null);

  // Room chat & announcements
  const [chatInput, setChatInput] = useState('');
  const [editingAnnouncement, setEditingAnnouncement] = useState(false);
  const [announcementDraft, setAnnouncementDraft] = useState('');
  const chatScrollRef = useRef<HTMLDivElement | null>(null);

  const [showVoiceDiagnostics, setShowVoiceDiagnostics] = useState(false);

  // Gifts & Relationships
  const [showGiftModal, setShowGiftModal] = useState(false);
  const [giftRecipientUid, setGiftRecipientUid] = useState<string>('');
  const [relationships, setRelationships] = useState<ActiveRelationshipTag[]>([]);
  const lastSeatDiagSigRef = useRef<string>('');

  const [selectedTagLink, setSelectedTagLink] = useState<RoomSeatLink | null>(null);
  const loggedMissingLinkImagesRef = useRef<Set<string>>(new Set());

  // Notice when extra lower seats are turned off and the current user was moved to listeners
  useEffect(() => {
    const onDisplaced = (evt: Event) => {
      const detail = (evt as CustomEvent<{ roomId?: string; message?: string }>).detail;
      if (detail?.roomId && activeRoom?.id && detail.roomId !== activeRoom.id) return;
      setNotice(
        detail?.message || 'Extra seats were disabled — you have been moved to listeners.'
      );
    };
    window.addEventListener('rivo:extra-seats-displaced', onDisplaced);
    return () => window.removeEventListener('rivo:extra-seats-displaced', onDisplaced);
  }, [activeRoom?.id]);

  // Record every neighbor pair CP/Tag link evaluation + reason in Developer Debug log when seats change
  useEffect(() => {
    if (!activeRoom || isMinimized) return;
    const diags = activeRoom.seatLinkDiagnostics || [];
    if (diags.length === 0) return;
    const sig =
      activeRoom.id +
      '|' +
      diags.map((d) => `${d.pairKey}:${d.uidA || '-'}:${d.uidB || '-'}:${d.result}:${d.reason}`).join(',');
    if (sig === lastSeatDiagSigRef.current) return;
    lastSeatDiagSigRef.current = sig;
    const summaryLines = diags.map(
      (d) =>
        `Seat ${d.seatA}-${d.seatB} (${d.uidA || 'empty'} / ${d.uidB || 'empty'}): ${d.result} [${d.reason}]${d.detail ? ` — ${d.detail}` : ''}`
    );
    logDebugError({
      screen: `Voice Room (${activeRoom.roomCode}) · Seat Links`,
      message: `Neighbor CP/Tag evaluation (${diags.filter((d) => d.result === 'LINK_SHOWN').length} active)`,
      stack: summaryLines.join('\n'),
    });
  }, [activeRoom?.id, activeRoom?.seatLinkDiagnostics, isMinimized]);

  useEffect(() => {
    if (sessionError) {
      if (/voice is not configured/i.test(sessionError)) {
        // Represented exclusively by the single compact voice status chip in the top bar
        clearSessionError();
        return;
      }
      if (/no longer available|not found|closed/i.test(sessionError)) {
        setNotice('This room is no longer available.');
      } else {
        setError(sessionError);
      }
      clearSessionError();
    }
  }, [sessionError, clearSessionError]);

  // Listen to Firestore follows so Following Rooms matches real followed hosts + followed rooms
  useEffect(() => {
    if (!rivoUser) return;
    const qFollows = query(collection(db, 'follows'), where('followerId', '==', rivoUser.uid));
    const unsub = onSnapshot(
      qFollows,
      (snap) => {
        const uids = snap.docs
          .map((d) => String(d.data().followingId || ''))
          .filter(Boolean);
        setFollowedUids(uids);
      },
      () => {
        setFollowedUids([]);
      }
    );
    return () => unsub();
  }, [rivoUser]);

  const loadRooms = useCallback(async () => {
    if (!rivoUser?.uid) {
      setLoading(false);
      return;
    }
    try {
      const params = new URLSearchParams();
      if (lobbyFilter !== 'ALL') params.set('filter', lobbyFilter);
      if (category !== 'ALL') params.set('category', category);
      if (selectedTagFilter !== 'ALL') params.set('tag', selectedTagFilter);
      if (lobbyFilter === 'FOLLOWING' && followedUids.length > 0) {
        params.set('followedUids', followedUids.join(','));
      }
      if (searchLobby.trim()) params.set('q', searchLobby.trim());
      const [roomData, levelData] = await Promise.all([
        apiRequest<{ rooms: VoiceRoom[]; myAdvancedRoom?: VoiceRoom | null }>(
          `/api/rooms?${params.toString()}`
        ),
        apiRequest<{ levels: RoomLevelThresholdConfig[] }>('/api/room-levels').catch(() => ({
          levels: [],
        })),
      ]);
      setRooms(roomData.rooms || []);
      setMyAdvancedRoom(roomData.myAdvancedRoom ?? null);
      if (levelData.levels.length > 0) setLevelConfig(levelData.levels);
    } catch (err: any) {
      if (err?.isNotFound || err?.status === 404) {
        setRooms([]);
      } else {
        setError(err.message);
      }
    } finally {
      setLoading(false);
    }
  }, [rivoUser?.uid, category, selectedTagFilter, lobbyFilter, followedUids, searchLobby]);

  useEffect(() => {
    if (!rivoUser?.uid) return;
    void loadRooms();
  }, [rivoUser?.uid, loadRooms]);

  // Listen to active relationships for adjacent-seat bridge badges
  useEffect(() => {
    if (!rivoUser) return;
    const qRel = query(collection(db, 'relationships'), where('isPrivate', '==', false));
    const unsub = onSnapshot(
      qRel,
      (snap) => {
        const active: ActiveRelationshipTag[] = [];
        for (const d of snap.docs) {
          const data = d.data();
          if (data.status === 'ACTIVE') {
            active.push({
              id: d.id,
              fromUserId: String(data.fromUserId),
              toUserId: String(data.toUserId),
              type: data.type as RelationshipType,
              bondPoints: Number(data.bondPoints || 0),
              isPrivate: Boolean(data.isPrivate),
            });
          }
        }
        setRelationships(active);
      },
      (err) => {
        try {
          handleFirestoreError(err, OperationType.LIST, 'relationships');
        } catch {
          // Graceful fallback
        }
      }
    );
    return () => unsub();
  }, [rivoUser]);

  const joinRoomById = useCallback(
    async (roomId: string, password?: string) => {
      if (!rivoUser?.uid) return;
      setError(null);
      setNotice(null);
      try {
        await joinRoom(roomId, password);
        setSubView('STAGE');
        setPasswordRoom(null);
        setJoinPassword('');
      } catch (err: any) {
        if (err?.isNotFound || err?.status === 404 || /no longer available|not found|closed/i.test(String(err?.message || ''))) {
          setNotice('This room is no longer available.');
        } else {
          setError(err.message);
        }
      }
    },
    [rivoUser?.uid, joinRoom]
  );

  useEffect(() => {
    if (initialRoomId && rivoUser?.uid) {
      void joinRoomById(initialRoomId);
      onClearInitialRoom();
    }
  }, [initialRoomId, rivoUser?.uid, joinRoomById, onClearInitialRoom]);

  // Auto-scroll chat when new messages arrive
  useEffect(() => {
    if (chatScrollRef.current) {
      chatScrollRef.current.scrollTop = chatScrollRef.current.scrollHeight;
    }
  }, [activeRoom?.messages.length]);

  // Verified server-authoritative mutual Guard heartbeat (10 pts / 10 min, 30 pts/day cap)
  useEffect(() => {
    if (!activeRoom?.id || activeRoom.status !== 'OPEN' || !rivoUser?.uid) return;
    let cancelled = false;
    const roomId = activeRoom.id;

    const sendHeartbeat = () => {
      if (cancelled) return;
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      void apiRequest('/api/bff/guard/heartbeat', {
        method: 'POST',
        body: { roomId },
      }).catch(() => {});
    };

    sendHeartbeat();
    const timer = window.setInterval(sendHeartbeat, 30_000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [activeRoom?.id, activeRoom?.status, rivoUser?.uid]);

  const handleLeaveRoom = async () => {
    if (!activeRoom) return;
    await leaveRoom();
    setSubView('STAGE');
    setShowMemberSheet(false);
    setShowSettingsMenu(false);
    setShowMoreFeatures(false);
    setShowEmotePanel(false);
    setShowVolumePopover(false);
    setConfirmRoomModeTarget(null);
    void loadRooms();
  };

  const [showMinimizeOrLeaveModal, setShowMinimizeOrLeaveModal] = useState(false);

  const handleMinimizeRoom = () => {
    setShowMinimizeOrLeaveModal(false);
    setShowMemberSheet(false);
    setShowSettingsMenu(false);
    setShowMoreFeatures(false);
    setShowEmotePanel(false);
    setShowVolumePopover(false);
    minimizeRoom();
  };

  const handleRequestRoomBack = () => {
    try {
      const seen = window.localStorage.getItem('rivo_room_back_prompt_seen_v1') === '1';
      if (!seen) {
        setShowMinimizeOrLeaveModal(true);
        return;
      }
    } catch {
      // ignore
    }
    handleMinimizeRoom();
  };

  // Intercept Android / browser hardware back button while inside full-screen room
  useEffect(() => {
    if (!activeRoom || isMinimized) return;
    let pushed = false;
    try {
      window.history.pushState({ rivoVoiceRoomId: activeRoom.id }, '');
      pushed = true;
    } catch {
      // ignore
    }
    const onPopState = () => {
      setShowMinimizeOrLeaveModal(true);
    };
    window.addEventListener('popstate', onPopState);
    return () => {
      window.removeEventListener('popstate', onPopState);
      if (pushed && window.history.state?.rivoVoiceRoomId === activeRoom.id) {
        try {
          window.history.replaceState(null, '');
        } catch {
          // ignore
        }
      }
    };
  }, [activeRoom?.id, isMinimized]);

  const toggleCreateTag = (tag: string) => {
    setNewTags((prev) => {
      if (prev.includes(tag)) return prev.filter((t) => t !== tag);
      if (prev.length >= MAX_ROOM_TAGS) return prev;
      return [...prev, tag];
    });
  };

  const toggleEditTag = (tag: string) => {
    setEditTagsDraft((prev) => {
      if (prev.includes(tag)) return prev.filter((t) => t !== tag);
      if (prev.length >= MAX_ROOM_TAGS) return prev;
      return [...prev, tag];
    });
  };

  const handleSaveRoomTags = async () => {
    if (!activeRoom || savingSettings) return;
    setSavingSettings(true);
    setError(null);
    try {
      const res = await apiRequest<{ room: VoiceRoom }>(`/api/rooms/${activeRoom.id}/settings`, {
        method: 'POST',
        body: { tags: editTagsDraft },
      });
      setActiveRoom(res.room);
      setShowEditTagsModal(false);
      setNotice('Room tags updated.');
      void loadRooms();
    } catch (err: any) {
      setError(err.message || 'Could not update room tags.');
    } finally {
      setSavingSettings(false);
    }
  };

  const handleCreateRoom = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreatingRoom(true);
    setError(null);
    try {
      const res = await apiRequest<{ room: VoiceRoom }>('/api/rooms', {
        method: 'POST',
        body: {
          roomType: newRoomType,
          roomMode: newRoomMode,
          tags: newTags,
          title: newTitle.trim(),
          topic: newRoomType === 'ADVANCED' ? newTopic.trim() : '',
          category: newCategory,
          region: newRegion,
          isPrivate: newRoomType === 'ADVANCED' ? newPrivate : false,
          password: newRoomType === 'ADVANCED' ? newPassword : '',
        },
      });
      setShowCreate(false);
      setNewTitle('');
      setNewTopic('');
      setNewPassword('');
      setNewTags([]);
      setNewRoomMode('VOICE');
      attachCreatedRoom(res.room);
      setSubView('STAGE');
      void loadRooms();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setCreatingRoom(false);
    }
  };

  const handleTogglePartnerSeat = async (enabled: boolean) => {
    if (!activeRoom || savingSettings) return;
    setSavingSettings(true);
    setError(null);
    try {
      const res = await apiRequest<{ room: VoiceRoom }>(`/api/rooms/${activeRoom.id}/settings`, {
        method: 'POST',
        body: { partnerSeatEnabled: enabled },
      });
      setActiveRoom(res.room);
      setNotice(
        enabled
          ? 'Partner Seat turned ON.'
          : 'Partner Seat turned OFF.'
      );
    } catch (err: any) {
      setError(err.message || 'Could not update Partner Seat setting.');
    } finally {
      setSavingSettings(false);
    }
  };

  const handleToggleExtraSeats = async (enabled: boolean) => {
    if (!activeRoom || savingSettings) return;
    setSavingSettings(true);
    setError(null);
    try {
      const res = await apiRequest<{ room: VoiceRoom; displacedUids?: string[] }>(
        `/api/rooms/${activeRoom.id}/settings`,
        {
          method: 'POST',
          body: { extraSeatsEnabled: enabled },
        }
      );
      setActiveRoom(res.room);
      setNotice(
        enabled
          ? `${rivoUser?.username || 'Host'} turned the extra seats on`
          : `${rivoUser?.username || 'Host'} turned the extra seats off`
      );
    } catch (err: any) {
      setError(err.message || 'Could not update Extra seats setting.');
    } finally {
      setSavingSettings(false);
    }
  };

  const handleSwitchRoomMode = async (mode: RoomMode) => {
    if (!activeRoom || savingSettings) return;
    if ((activeRoom.roomMode || 'VOICE') === mode) {
      setConfirmRoomModeTarget(null);
      return;
    }
    setSavingSettings(true);
    setError(null);
    try {
      const res = await apiRequest<{ room: VoiceRoom }>(`/api/rooms/${activeRoom.id}/settings`, {
        method: 'PATCH',
        body: { roomMode: mode },
      });
      setActiveRoom(res.room);
      setConfirmRoomModeTarget(null);
      setShowSettingsMenu(false);
      setNotice(
        mode === 'VIDEO'
          ? 'Owner switched the room to Video room.'
          : 'Owner switched the room to Normal room.'
      );
    } catch (err: any) {
      setError(err.message || 'Could not switch room type.');
    } finally {
      setSavingSettings(false);
    }
  };

  const handleSendRoomEmote = async (emoteId: string) => {
    if (!activeRoom) return;
    const now = Date.now();
    if (now - lastEmoteSentAt < EMOTE_COOLDOWN_MS) return;
    setLastEmoteSentAt(now);
    setShowEmotePanel(false);
    setError(null);
    try {
      const res = await apiRequest<{ event?: RoomEmoteEvent; emote?: RoomEmoteEvent }>(
        `/api/rooms/${encodeURIComponent(activeRoom.id)}/emote`,
        {
          method: 'POST',
          body: { emoteId },
        }
      );
      const evt = res.event || res.emote;
      if (evt) {
        triggerLocalSeatEmote(evt);
      }
    } catch (err: any) {
      setError(err.message || 'Could not send emote.');
    }
  };

  const handleToggleFanFromHeader = async () => {
    if (!activeRoom) return;
    try {
      const res = await apiRequest<{ room: VoiceRoom }>(`/api/rooms/${activeRoom.id}/fan`, {
        method: 'POST',
      });
      setActiveRoom(res.room);
    } catch (err: any) {
      setError(err.message);
    }
  };

  const performSeatAction = async (
    action: string,
    payload: { seatIndex?: number; targetUid?: string } = {}
  ) => {
    if (!activeRoom) return;
    setError(null);
    try {
      const res = await apiRequest<{ room: VoiceRoom }>(`/api/rooms/${activeRoom.id}/seat`, {
        method: 'POST',
        body: { action, ...payload },
      });
      setActiveRoom(res.room);
      setSelectedSeatForAction(null);
      if (action === 'TAKE') {
        void startLiveMicrophone(undefined, res.room);
      } else if (action === 'LEAVE_SEAT') {
        void stopLocalMicOnly();
      }
    } catch (err: any) {
      setError(err.message);
    }
  };

  const handleAssignRole = async (targetUid: string, role: 'CO_OWNER' | 'ADMIN' | 'MEMBER') => {
    if (!activeRoom) return;
    setError(null);
    try {
      const res = await apiRequest<{ room: VoiceRoom }>(`/api/rooms/${activeRoom.id}/role`, {
        method: 'POST',
        body: { targetUid, role },
      });
      setActiveRoom(res.room);
      setNotice(`Role updated to ${role.replace('_', '-')}.`);
    } catch (err: any) {
      setError(err.message);
    }
  };

  const handleSendChat = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeRoom || !chatInput.trim()) return;
    const text = chatInput.trim();
    setChatInput('');
    try {
      await apiRequest(`/api/rooms/${activeRoom.id}/chat`, {
        method: 'POST',
        body: { content: text },
      });
    } catch (err: any) {
      setError(err.message);
    }
  };

  const handleUpdateAnnouncement = async (text: string) => {
    if (!activeRoom) return;
    try {
      const res = await apiRequest<{ room: VoiceRoom }>(`/api/rooms/${activeRoom.id}/announcement`, {
        method: 'POST',
        body: { announcement: text },
      });
      setActiveRoom(res.room);
      setEditingAnnouncement(false);
      setNotice('Room announcement updated.');
    } catch (err: any) {
      setError(err.message);
    }
  };

  const currentUserRole: RoomRole = useMemo(() => {
    if (!activeRoom || !rivoUser) return 'MEMBER';
    if (activeRoom.ownerUid === rivoUser.uid) return 'OWNER';
    const perm = activeRoom.permanentMembers.find((m) => m.uid === rivoUser.uid);
    if (perm) return perm.role;
    const part = activeRoom.participants.find((p) => p.uid === rivoUser.uid);
    return part?.role || 'MEMBER';
  }, [activeRoom, rivoUser]);

  const getRoleForUid = useCallback(
    (uid: string | null): RoomRole => {
      if (!activeRoom || !uid) return 'MEMBER';
      if (uid === activeRoom.ownerUid) return 'OWNER';
      const perm = activeRoom.permanentMembers.find((m) => m.uid === uid);
      if (perm) return perm.role;
      const part = activeRoom.participants.find((p) => p.uid === uid);
      return part?.role || 'MEMBER';
    },
    [activeRoom]
  );

  const displayedRooms = useMemo(() => rooms, [rooms]);

  // Check relationship tag or CP bond between two adjacent seated users
  const findAdjacentRelationship = (uidA: string | null, uidB: string | null) => {
    if (!uidA || !uidB) return null;
    return (
      relationships.find(
        (rel) =>
          (rel.fromUserId === uidA && rel.toUserId === uidB) ||
          (rel.fromUserId === uidB && rel.toUserId === uidA)
      ) || null
    );
  };

  const findNeighborBond = (
    uidA: string | null,
    uidB: string | null
  ): { kind: 'CP' | 'TAG' | 'REL'; label: string; tagId?: string } | null => {
    if (!uidA || !uidB || uidA === uidB) return null;
    // 1. Check saved relationship tags involving current user
    if (rivoUser?.savedRelationshipTags && rivoUser.savedRelationshipTags.length > 0) {
      const matchedTag = rivoUser.savedRelationshipTags.find(
        (t) =>
          (rivoUser.uid === uidA && t.partnerUid === uidB) ||
          (rivoUser.uid === uidB && t.partnerUid === uidA)
      );
      if (matchedTag) {
        return { kind: 'TAG', label: matchedTag.tagLabel, tagId: matchedTag.tagId };
      }
    }
    // 3. Check public active relationships collection
    const rel = findAdjacentRelationship(uidA, uidB);
    if (rel) {
      return {
        kind: rel.type === 'PARTNER' ? 'CP' : 'REL',
        label: RELATIONSHIP_LABELS[rel.type] || 'Bond',
      };
    }
    return null;
  };

  // ============================================================================
  // ACTIVE ROOM SUBVIEWS: DETAILS PAGE & ADVANCED LEVEL PROGRESSION PAGE
  // ============================================================================
  if (activeRoom && rivoUser && !isMinimized && subView === 'DETAILS') {
    return (
      <VoiceRoomDetailsView
        room={activeRoom}
        currentUid={rivoUser.uid}
        currentUserRole={currentUserRole}
        onBack={() => setSubView('STAGE')}
        onOpenLevelProgress={() => {
          setSubView('LEVELS');
        }}
        onOpenMembers={() => setShowMemberSheet(true)}
        onToggleFan={async () => {
          const res = await apiRequest<{ room: VoiceRoom }>(`/api/rooms/${activeRoom.id}/fan`, {
            method: 'POST',
          });
          setActiveRoom(res.room);
        }}
        onJoinPermanentMembership={async () => {
          const res = await apiRequest<{ room: VoiceRoom }>(
            `/api/rooms/${activeRoom.id}/membership`,
            { method: 'POST' }
          );
          setActiveRoom(res.room);
          setNotice('Joined permanent room membership.');
        }}
        onSaveAnnouncement={handleUpdateAnnouncement}
        onTogglePartnerSeat={handleTogglePartnerSeat}
        onToggleExtraSeats={handleToggleExtraSeats}
        levelConfig={levelConfig}
        onOpenUserProfile={onOpenUserProfile}
      />
    );
  }

  if (activeRoom && rivoUser && !isMinimized && subView === 'LEVELS') {
    return (
      <>
        <AdvancedRoomLevelView
          room={activeRoom}
          levelConfig={levelConfig}
          onBack={() => setSubView('STAGE')}
          onOpenGiftModal={() => {
            setSubView('STAGE');
            setShowGiftModal(true);
          }}
        />
      </>
    );
  }

  // ============================================================================
  // ACTIVE VOICE ROOM INTERIOR — DEEP PURPLE, BURGUNDY & GOLD LUXURY LOUNGE
  // ============================================================================
  if (activeRoom && rivoUser && !isMinimized) {
    const isAdvanced = activeRoom.roomType === 'ADVANCED';
    const isLeadership =
      currentUserRole === 'OWNER' || currentUserRole === 'CO_OWNER' || currentUserRole === 'ADMIN';
    const canManageRoomSettings = isLeadership;
    const isCpRoom = Boolean(
      activeRoom.isWeddingRoom || activeRoom.marriageId || activeRoom.weddingId
    );
    const partnerSeatEnabled = Boolean(activeRoom.partnerSeatEnabled);
    const mySeat = activeRoom.seats.find((s) => s.occupantUid === rivoUser.uid);
    // Exact 10 speaker seats arranged as 2 upper focal seats + 8 lower seats in 2 balanced rows of 4.
    // Partner Seat is strictly OFF by default; when Owner turns it ON in Room Settings, Seat 2 becomes the Partner Seat.
    const topLeftSeat = activeRoom.seats[0];
    const topRightSeat = activeRoom.seats[1];
    const lowerGridSeats = activeRoom.seats.slice(2, 10);
    const extraLowerSeats =
      activeRoom.extraSeatsEnabled && activeRoom.seats.length > 10
        ? activeRoom.seats.slice(10, 16)
        : [];
    const currentRoomPts = activeRoom.roomLevelPoints ?? activeRoom.roomXp ?? 0;
    const extraSeatsUnlocked =
      isAdvanced && (activeRoom.roomLevel || 0) >= ROOM_SEAT_CONFIG.extraSeatsUnlockLevel;
    const lv8Threshold = getEffectiveCumulativeRoomPointsForLevel(
      ROOM_SEAT_CONFIG.extraSeatsUnlockLevel,
      levelConfig
    );
    const lv8ProgressPct = extraSeatsUnlocked
      ? 100
      : lv8Threshold > 0
        ? Math.min(99, Math.max(0, Math.round((currentRoomPts / lv8Threshold) * 100)))
        : Math.min(
            99,
            Math.max(
              0,
              Math.round(
                ((activeRoom.roomLevel || 0) / ROOM_SEAT_CONFIG.extraSeatsUnlockLevel) * 100
              )
            )
          );
    const ownerPartnerRel = partnerSeatEnabled
      ? findAdjacentRelationship(
          topLeftSeat?.occupantUid || null,
          topRightSeat?.occupantUid || null
        )
      : null;
    const displayRoomId = activeRoom.permanentRoomId || activeRoom.roomCode;
    const roomTypeLabel =
      activeRoom.roomMode === 'VIDEO' ? 'Video' : isAdvanced ? 'Advanced' : 'Normal';

    // Top 3 room contributors (merged giftContributions + contributions fallback)
    const contributorMap = new Map<
      string,
      { uid: string; username: string; avatarUrl: string; amount: number }
    >();
    const avatarLookup = new Map<string, { username: string; avatarUrl: string }>();
    avatarLookup.set(activeRoom.ownerUid, {
      username: activeRoom.ownerName,
      avatarUrl: activeRoom.ownerAvatar,
    });
    for (const m of activeRoom.permanentMembers || []) {
      avatarLookup.set(m.uid, { username: m.username, avatarUrl: m.avatarUrl });
    }
    for (const p of activeRoom.participants || []) {
      avatarLookup.set(p.uid, { username: p.username, avatarUrl: p.avatarUrl });
    }
    for (const [uid, rec] of Object.entries(activeRoom.giftContributions || {})) {
      if (!rec || rec.coins <= 0) continue;
      const meta = avatarLookup.get(uid);
      contributorMap.set(uid, {
        uid,
        username: meta?.username || rec.username || 'Supporter',
        avatarUrl: meta?.avatarUrl || rec.avatarUrl || '',
        amount: rec.coins,
      });
    }
    for (const [uid, amt] of Object.entries(activeRoom.contributions || {})) {
      if (!amt || amt <= 0 || contributorMap.has(uid)) continue;
      const meta = avatarLookup.get(uid);
      contributorMap.set(uid, {
        uid,
        username: meta?.username || 'Supporter',
        avatarUrl: meta?.avatarUrl || '',
        amount: amt,
      });
    }
    const topContributors = Array.from(contributorMap.values())
      .sort((a, b) => b.amount - a.amount)
      .slice(0, 3);

    const formatCompactCoins = (val: number): string => {
      if (val >= 1_000_000) return `${(val / 1_000_000).toFixed(val >= 10_000_000 ? 0 : 1).replace(/\.0$/, '')}M`;
      if (val >= 1_000) return `${(val / 1_000).toFixed(val >= 10_000 ? 0 : 1).replace(/\.0$/, '')}K`;
      return `${val}`;
    };

    // Build fast lookup for actual VIP and Charm badges per seated speaker
    const badgeMap = new Map<
      string,
      { vipLevel: number; charmLevel: number; charmTier: 'STAR' | 'CROWN' | 'LEGEND' | 'LEGENDARY' }
    >();
    for (const m of activeRoom.permanentMembers) {
      badgeMap.set(m.uid, {
        vipLevel: m.vipLevel || 0,
        charmLevel: m.charmLevel || 1,
        charmTier: m.charmTier || 'STAR',
      });
    }
    for (const p of activeRoom.participants) {
      badgeMap.set(p.uid, {
        vipLevel: p.vipLevel || 0,
        charmLevel: p.charmLevel || 1,
        charmTier: p.charmTier || 'STAR',
      });
    }

    // Active speaking seats (strictly speaking right now — animation stops when silent or owner absent!)
    const liveSpeakingSeats = activeRoom.seats.filter(
      (s) =>
        s.occupantUid &&
        !s.isOwnerAbsent &&
        s.isSpeaking &&
        s.isMicLive &&
        !s.isMicMuted &&
        !activeRoom.micsUnavailable
    );
    const topLeftSpeaking = Boolean(
      topLeftSeat?.occupantUid &&
        !topLeftSeat.isOwnerAbsent &&
        topLeftSeat.isSpeaking &&
        topLeftSeat.isMicLive &&
        !topLeftSeat.isMicMuted &&
        !activeRoom.micsUnavailable
    );
    const topRightSpeaking = Boolean(
      topRightSeat?.occupantUid &&
        topRightSeat.isSpeaking &&
        topRightSeat.isMicLive &&
        !topRightSeat.isMicMuted &&
        !activeRoom.micsUnavailable
    );
    const topPairBothSeated = Boolean(
      topLeftSeat?.occupantUid && !topLeftSeat.isOwnerAbsent && topRightSeat?.occupantUid
    );
    const topPairSpeaking = topLeftSpeaking || topRightSpeaking;

    const isOwnerViewer = rivoUser.uid === activeRoom.ownerUid;

    const isFan = activeRoom.fanUids.includes(rivoUser.uid);

    // Strict server-authoritative neighbor link map — ONLY real links between two occupied horizontal neighbor seats.
    // Never injects sample data or links on empty seats.
    const allowedNeighborPairKeys = new Set<string>([
      '0-1',
      '2-3',
      '3-4',
      '4-5',
      '6-7',
      '7-8',
      '8-9',
      ...(activeRoom.extraSeatsEnabled ? ['10-11', '11-12', '12-13', '13-14', '14-15'] : []),
    ]);
    const getLiveSeatOccupantUid = (seatIdx: number): string | null => {
      const s = activeRoom.seats[seatIdx];
      if (!s) return null;
      if (
        seatIdx === 0 &&
        (s.isOwnerAbsent ||
          s.ownerPresenceStatus === 'LEAVE' ||
          activeRoom.ownerPresent === false)
      ) {
        return null;
      }
      return s.occupantUid || null;
    };
    const activeSeatLinkMap = new Map<string, RoomSeatLink>();
    for (const link of activeRoom.seatLinks || []) {
      if (!allowedNeighborPairKeys.has(link.pairKey)) continue;
      const liveUidA = getLiveSeatOccupantUid(link.seatIndexA);
      const liveUidB = getLiveSeatOccupantUid(link.seatIndexB);
      if (!liveUidA || !liveUidB || liveUidA === liveUidB) continue;
      activeSeatLinkMap.set(link.pairKey, link);
    }

    const handleOpenSeatLink = (link: RoomSeatLink) => {
      if (link.kind === 'CP') {
        window.dispatchEvent(
          new CustomEvent('rivo:open-couple-home', {
            detail: { marriageId: link.marriageId || null },
          })
        );
        return;
      }
      setSelectedTagLink(link);
    };

    const handleSeatLinkImageMissing = ({
      link,
      src,
    }: {
      link: RoomSeatLink;
      src: string;
    }) => {
      const key = `${activeRoom.id}|${link.pairKey}|${src}`;
      if (loggedMissingLinkImagesRef.current.has(key)) return;
      loggedMissingLinkImagesRef.current.add(key);
      logDebugError({
        screen: `Voice Room (${activeRoom.roomCode}) · Seat Links`,
        url: src,
        message: `Seat ${link.seatIndexA + 1}-${link.seatIndexB + 1} (${link.uidA} / ${link.uidB}): IMAGE_MISSING — rendered glass fallback icon for ${link.kind === 'CP' ? 'CP heart' : link.label}`,
      });
    };

    const renderCircularSeat = (seat: RoomSeat) => {
      const isOwnerSeat = seat.seatIndex === 0;
      const isOwnerAbsent = Boolean(
        isOwnerSeat &&
          (seat.isOwnerAbsent ||
            seat.ownerPresenceStatus === 'LEAVE' ||
            activeRoom.ownerPresent === false)
      );
      const seatOccupantUid = isOwnerSeat
        ? seat.occupantUid || activeRoom.ownerUid
        : seat.occupantUid;
      const seatOccupantName = isOwnerSeat
        ? seat.occupantName || activeRoom.ownerName
        : seat.occupantName;
      const seatOccupantAvatar = isOwnerSeat
        ? seat.occupantAvatar ?? activeRoom.ownerAvatar
        : seat.occupantAvatar;
      const isMine = seatOccupantUid === rivoUser.uid;
      const occupantPart = seatOccupantUid
        ? activeRoom.participants.find((p) => p.uid === seatOccupantUid)
        : undefined;
      const isAdminMuted = Boolean(occupantPart?.isMutedByAdmin);
      const isMicOpen = Boolean(
        !isOwnerAbsent &&
          !isAdminMuted &&
          !activeRoom.micsUnavailable &&
          (isMine
            ? micActive && !micMuted
            : seat.isMicLive && !seat.isMicMuted)
      );
      const realAudioLevel = seatOccupantUid ? voiceSpeakingLevels[seatOccupantUid] || 0 : 0;
      const isSpeakingNow = Boolean(
        !isOwnerAbsent &&
          isMicOpen &&
          seatOccupantUid &&
          (voiceSpeakingUids.has(seatOccupantUid) || realAudioLevel >= 12 || seat.isSpeaking)
      );
      const avatarPx = ROOM_SEAT_CONFIG.seatAvatarSize; // Uniform 56px across ALL seats
      const userBadges = seatOccupantUid ? badgeMap.get(seatOccupantUid) : undefined;
      const effectiveVip =
        userBadges?.vipLevel ??
        seat.occupantVipLevel ??
        (isOwnerSeat ? activeRoom.ownerVipLevel : 0) ??
        0;
      const seatEmote = seatOccupantUid ? activeSeatEmotes[seatOccupantUid] : undefined;
      const effectiveFrameId =
        effectiveVip > 0 || !isVipOnlyFrame(seat.occupantFrameId)
          ? seat.occupantFrameId
          : 'default';

      return (
        <div
          key={seat.seatIndex}
          className="flex flex-col items-center select-none w-full min-w-0 overflow-visible"
        >
          {/* Uniform 56px circular seat avatar / thin gold "+" empty ring */}
          <div
            style={{ width: `${avatarPx}px`, height: `${avatarPx}px` }}
            className="relative z-10 isolate flex items-center justify-center shrink-0 overflow-visible"
          >
            <button
              type="button"
              onClick={() => {
                if (activeRoom.status === 'CLOSED') return;
                if (isOwnerSeat) {
                  setSelectedSeatForAction({
                    ...seat,
                    occupantUid: seatOccupantUid,
                    occupantName: seatOccupantName,
                    occupantAvatar: seatOccupantAvatar,
                    isOwnerAbsent,
                    ownerPresenceStatus: isOwnerAbsent ? 'LEAVE' : 'ONLINE',
                  });
                  return;
                }
                setSelectedSeatForAction(seat);
              }}
              aria-label={
                isOwnerSeat
                  ? `${seatOccupantName || 'Room Owner'} Seat 1`
                  : seatOccupantUid
                    ? `${seatOccupantName} on Seat ${seat.seatIndex + 1}`
                    : `Seat ${seat.seatIndex + 1}`
              }
              style={{ width: `${avatarPx}px`, height: `${avatarPx}px` }}
              className="relative p-0 border-0 bg-transparent cursor-pointer flex items-center justify-center overflow-visible"
            >
              {/* Dual Staggered Golden Pulse Halos ONLY While Actively Speaking */}
              {isSpeakingNow && (
                <>
                  <span
                    aria-hidden="true"
                    className="rivo-speaker-halo pointer-events-none absolute -inset-1.5 rounded-full border-2 border-[#FCE3A1]/90 shadow-[0_0_12px_rgba(252,227,161,0.5)]"
                  />
                  <span
                    aria-hidden="true"
                    className="rivo-speaker-halo-delayed pointer-events-none absolute -inset-1.5 rounded-full border border-[#F6C860]/70"
                  />
                </>
              )}

              {/* Live 3-Second Transparent Animated Seat Emote Overlay */}
              {seatEmote && (
                <div className="pointer-events-none absolute -top-6 left-1/2 -translate-x-1/2 z-40">
                  <SeatEmoteOverlay key={seatEmote.id} event={seatEmote} size={86} />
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
                    debugLogContext={`Room Seat #${seat.seatIndex + 1}`}
                  />
                  {(!effectiveFrameId || effectiveFrameId === 'default') && (
                    <span
                      aria-hidden="true"
                      className={`pointer-events-none absolute inset-0 rounded-full border ${
                        isSpeakingNow
                          ? 'border-[#FCE3A1] shadow-[0_0_10px_rgba(252,227,161,0.5)]'
                          : 'border-[#E6B85C]/75'
                      }`}
                    />
                  )}
                </div>
              ) : (
                /* Empty seat: thin gold ring with "+" (or Lock if locked by host) */
                <div
                  style={{ width: `${avatarPx}px`, height: `${avatarPx}px` }}
                  className={`rounded-full flex items-center justify-center bg-black/15 border transition-colors ${
                    seat.isLocked
                      ? 'border-[#F5C451]/45 text-[#F5C451]/75'
                      : 'border-[#F5C451]/80 text-[#FCE7AF] hover:border-[#FFF2C9]'
                  }`}
                >
                  {seat.isLocked ? (
                    <Lock className="w-4 h-4 text-[#F5C451]/80" />
                  ) : (
                    <Plus className="w-5 h-5 text-[#FCE7AF] drop-shadow-[0_1px_4px_rgba(0,0,0,0.85)] stroke-[1.9]" />
                  )}
                </div>
              )}

              {/* Small Crown Icon ONLY at Avatar's Top-Left Edge for the Room Owner (Seat 1) */}
              {isOwnerSeat && (
                <span
                  aria-label="Room owner"
                  className="pointer-events-none absolute -top-1 -left-1 z-30 w-4.5 h-4.5 rounded-full bg-gradient-to-br from-[#FFF1B8] via-[#F5C451] to-[#B47815] border border-[#1A0620] flex items-center justify-center shadow-[0_2px_6px_rgba(0,0,0,0.65)]"
                >
                  <Crown className="w-2.5 h-2.5 text-[#1A0620]" />
                </span>
              )}

              {/* Bottom-Right Microphone Mute / Live Icon */}
              {seatOccupantUid && (
                <span
                  title={isMicOpen ? 'Microphone Live' : 'Microphone Muted'}
                  className={`pointer-events-none absolute -bottom-0.5 -right-0.5 z-30 w-4 h-4 rounded-full border border-[#1A0620] flex items-center justify-center shadow ${
                    isMicOpen
                      ? 'bg-gradient-to-br from-[#FCE3A1] to-[#D4972C] text-[#1A0620]'
                      : 'bg-[#260A2B] text-[#C9A875]'
                  }`}
                >
                  {isMicOpen ? (
                    <Mic className="w-2.5 h-2.5" />
                  ) : (
                    <MicOff className="w-2.5 h-2.5" />
                  )}
                </span>
              )}
            </button>
          </div>

          {/* Under Avatar: ONLY Username (empty spacer for unoccupied seats) */}
          <div className="relative z-30 w-full px-1 mt-1 h-[16px] flex items-center justify-center overflow-hidden">
            {seatOccupantUid ? (
              <button
                type="button"
                onClick={() => onOpenUserProfile(seatOccupantUid)}
                className="w-full text-[11px] leading-[15px] font-medium truncate text-center [text-shadow:0_1px_4px_rgba(0,0,0,0.95)] hover:text-[#FCE3A1] transition-colors cursor-pointer"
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
            ) : (
              <span aria-hidden="true" className="block h-[15px]" />
            )}
          </div>
        </div>
      );
    };

    const avatarCenterY = ROOM_SEAT_CONFIG.seatAvatarSize / 2; // 28px exact center of 56px avatar

    const renderCenteredPairRow = (
      leftSeat: RoomSeat | undefined,
      rightSeat: RoomSeat | undefined,
      pairKey: string,
      variant: 'top' | 'extra'
    ) => {
      const pairLink = activeSeatLinkMap.get(pairKey) || null;
      return (
        <div className="relative grid grid-cols-4 items-start w-full overflow-visible">
          <div aria-hidden="true" />
          <div className="relative flex justify-center min-w-0 overflow-visible">
            {leftSeat && renderCircularSeat(leftSeat)}
          </div>
          <div className="relative flex justify-center min-w-0 overflow-visible">
            {rightSeat && renderCircularSeat(rightSeat)}
          </div>
          <div aria-hidden="true" />

          {pairLink && (
            <div
              className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 z-20 overflow-visible"
              style={{
                top: `${avatarCenterY}px`,
                left: '50%',
                width: 'calc(25% - 48px)',
              }}
            >
              <SeatRelationshipLink
                link={pairLink}
                variant={variant}
                onClick={handleOpenSeatLink}
                onImageMissing={handleSeatLinkImageMissing}
              />
            </div>
          )}
        </div>
      );
    };

    const renderSeatRowOf4 = (rowSeats: RoomSeat[], isExtra = false) => {
      return (
        <div className="relative grid grid-cols-4 items-start w-full overflow-visible">
          {rowSeats.map((seat) => (
            <div
              key={seat.seatIndex}
              className="relative flex justify-center min-w-0 overflow-visible"
            >
              {renderCircularSeat(seat)}
            </div>
          ))}

          {rowSeats.slice(0, -1).map((seat, idx) => {
            const nextSeat = rowSeats[idx + 1];
            const rightLink = nextSeat
              ? activeSeatLinkMap.get(`${seat.seatIndex}-${nextSeat.seatIndex}`) || null
              : null;
            if (!rightLink) return null;
            return (
              <div
                key={rightLink.pairKey}
                className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 z-20 overflow-visible"
                style={{
                  top: `${avatarCenterY}px`,
                  left: `${(idx + 1) * 25}%`,
                  width: 'calc(25% - 48px)',
                }}
              >
                <SeatRelationshipLink
                  link={rightLink}
                  variant={isExtra ? 'extra' : 'row'}
                  onClick={handleOpenSeatLink}
                  onImageMissing={handleSeatLinkImageMissing}
                />
              </div>
            );
          })}
        </div>
      );
    };

    const renderUnifiedSeatsStage = (ariaLabel: string) => {
      return (
        <VoiceRoomSeatStage
          room={activeRoom}
          currentUid={rivoUser.uid}
          micActive={micActive}
          micMuted={micMuted}
          activeSeatLinks={Array.from(activeSeatLinkMap.values())}
          ariaLabel={ariaLabel}
          voiceSpeakingUids={voiceSpeakingUids}
          voiceSpeakingLevels={voiceSpeakingLevels}
          badgeMap={badgeMap}
          activeSeatEmotes={activeSeatEmotes}
          onSelectSeat={(seat) => setSelectedSeatForAction(seat)}
          onOpenUserProfile={onOpenUserProfile}
          onOpenSeatLink={handleOpenSeatLink}
          onSeatLinkImageMissing={handleSeatLinkImageMissing}
        />
      );
    };

    return (
      <div className="fixed inset-0 lg:left-64 z-[45] h-[100dvh] flex flex-col overflow-hidden overscroll-none bg-[#1A0621]">
        {/* Full-Bleed Voice Room Interior Background — UNCHANGED Wallpapers/Themes */}
        <LuxuryRoomBackdrop background={activeRoom.background} />

        {/* Dual Soft Dark Gradient Scrims (Top 18% & Bottom 45%) so text stays crisp on any wallpaper */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 h-[18%] z-[1] bg-gradient-to-b from-black/65 via-black/30 to-transparent"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 bottom-0 h-[45%] z-[1] bg-gradient-to-t from-black/82 via-black/44 to-transparent"
        />

        {/* ROOM TOP BAR (z-30: always above seat frames z-10/z-20) */}
        <header className="relative z-30 px-2 sm:px-5 pt-[max(0.5rem,env(safe-area-inset-top))] pb-1.5 space-y-1 shrink-0">
          <div className="flex items-center justify-between gap-1.5 sm:gap-2">
            {/* Left: Back, Room Info, Follow Heart */}
            <div className="flex items-center gap-1.5 min-w-0 flex-1">
              <button
                type="button"
                onClick={handleRequestRoomBack}
                aria-label="Minimize or leave room"
                title="Minimize room (keep voice active)"
                className="min-h-[34px] min-w-[28px] rounded-full text-white/95 hover:text-white active:scale-95 flex items-center justify-center shrink-0 cursor-pointer [filter:drop-shadow(0_1px_3px_rgba(0,0,0,0.85))]"
              >
                <ArrowLeft className="w-5 h-5" />
              </button>

              {/* Room Info: Avatar + Hex Level Badge + Room Name & ID */}
              <button
                type="button"
                onClick={() => setSubView('LEVELS')}
                className="relative w-9 h-9 shrink-0 cursor-pointer"
                title={`Room Lv.${Math.max(1, activeRoom.roomLevel || 1)}`}
              >
                <div className="w-9 h-9 rounded-full overflow-hidden border-[1.5px] border-[#F5DC9B]/75 shadow-[0_2px_10px_rgba(0,0,0,0.5)]">
                  <RivoImage
                    src={activeRoom.coverImage || RIVO_ASSETS.loungeCover}
                    alt={activeRoom.title}
                    className="w-full h-full object-cover"
                    fallbackTitle={activeRoom.title}
                  />
                </div>
                <span
                  aria-label={`Room Level ${Math.max(1, activeRoom.roomLevel || 1)}`}
                  className="pointer-events-none absolute -bottom-1 -right-1 w-[18px] h-[18px] flex items-center justify-center"
                >
                  <svg viewBox="0 0 24 24" className="w-full h-full drop-shadow-[0_1px_3px_rgba(0,0,0,0.85)]">
                    <polygon
                      points="12,1.5 21,6.75 21,17.25 12,22.5 3,17.25 3,6.75"
                      fill="url(#rivoHexRoomLvl)"
                      stroke="#FFF2C2"
                      strokeWidth="1.6"
                    />
                    <defs>
                      <linearGradient id="rivoHexRoomLvl" x1="0" y1="0" x2="1" y2="1">
                        <stop offset="0%" stopColor="#38BDF8" />
                        <stop offset="55%" stopColor="#8B5CF6" />
                        <stop offset="100%" stopColor="#F5C451" />
                      </linearGradient>
                    </defs>
                  </svg>
                  <span className="absolute inset-0 flex items-center justify-center text-[8.5px] font-extrabold font-mono-num text-white leading-none [text-shadow:0_1px_2px_rgba(0,0,0,0.9)]">
                    {Math.max(1, activeRoom.roomLevel || 1)}
                  </span>
                </span>
              </button>

              <div className="min-w-0 flex-1 text-left">
                <div className="flex items-center gap-1 min-w-0">
                  <button
                    type="button"
                    onClick={() => setSubView('DETAILS')}
                    className="font-display text-[13px] sm:text-sm font-bold text-white truncate hover:text-[#FCE3A1] transition-colors cursor-pointer [text-shadow:0_1px_4px_rgba(0,0,0,0.95)]"
                  >
                    {activeRoom.title}
                  </button>
                  {activeRoom.hasPassword && (
                    <Lock className="w-3 h-3 text-[#FCE3A1] shrink-0 drop-shadow" />
                  )}
                </div>

                <div className="flex items-center gap-1.5 text-[10px] text-white/85 font-mono-num [text-shadow:0_1px_3px_rgba(0,0,0,0.95)] min-w-0">
                  <span className="truncate">ID: {displayRoomId}</span>
                  {/* Single compact voice status chip (green connected, amber connecting, red not configured -> opens Voice diagnostics) */}
                  {(() => {
                    const isConnected = voiceConnectionState === 'connected';
                    const isConnecting =
                      voiceConnectionState === 'connecting' ||
                      voiceConnectionState === 'reconnecting';
                    const isNotConfigured = voiceConnectionState === 'not_configured';
                    const chipClasses = isConnected
                      ? 'bg-emerald-500/20 border-emerald-400/45 text-emerald-200'
                      : isConnecting
                        ? 'bg-amber-500/20 border-amber-400/45 text-amber-200'
                        : 'bg-rose-500/20 border-rose-400/45 text-rose-200';
                    const dotClasses = isConnected
                      ? 'bg-emerald-400'
                      : isConnecting
                        ? 'bg-amber-400 animate-pulse'
                        : 'bg-rose-400';
                    const label = isConnected
                      ? 'Connected'
                      : isConnecting
                        ? 'Connecting'
                        : isNotConfigured
                          ? 'Not configured'
                          : 'Offline';
                    return (
                      <button
                        type="button"
                        onClick={() => {
                          if (isNotConfigured || !isConnected) {
                            setShowVoiceDiagnostics(true);
                          }
                        }}
                        aria-label={`Voice status: ${label}`}
                        title={
                          isNotConfigured
                            ? 'Voice is not configured — tap to open Voice diagnostics'
                            : `Voice ${label}`
                        }
                        className={`inline-flex items-center gap-1 px-1.5 py-[1px] rounded-full border text-[9px] font-sans font-semibold leading-tight shrink-0 transition ${chipClasses} ${
                          isNotConfigured || !isConnected
                            ? 'cursor-pointer hover:brightness-110'
                            : 'cursor-default'
                        }`}
                      >
                        <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${dotClasses}`} />
                        <span>{label}</span>
                      </button>
                    );
                  })()}
                </div>
              </div>

              {/* Follow Heart Button */}
              <button
                type="button"
                onClick={() => void handleToggleFanFromHeader()}
                aria-label={isFan ? 'Unfollow room' : 'Follow room'}
                title={isFan ? `Following (${activeRoom.fanUids.length})` : 'Follow room'}
                className={`w-7 h-7 rounded-full flex items-center justify-center shrink-0 cursor-pointer transition-transform active:scale-90 shadow-[0_2px_8px_rgba(6,182,212,0.4)] ${
                  isFan
                    ? 'bg-gradient-to-br from-[#22D3EE] to-[#0891B2] text-white ring-1 ring-white/50'
                    : 'bg-gradient-to-br from-[#38E8FF] to-[#06B6D4] text-white hover:brightness-110'
                }`}
              >
                <Heart className={`w-3.5 h-3.5 ${isFan ? 'fill-white text-white' : 'text-white'}`} />
              </button>
            </div>

            {/* Right: Contribution Trophy, Online Count, Three-Dot "..." Menu (opens Room Settings) */}
            <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => {
                  setMemberSheetInitialTab('CONTRIBUTION');
                  setShowMemberSheet(true);
                }}
                aria-label="Contribution ranking"
                title="Contribution Ranking"
                className="w-7 h-7 rounded-full bg-black/35 hover:bg-black/50 text-[#FCE3A1] flex items-center justify-center cursor-pointer shrink-0"
              >
                <Trophy className="w-3.5 h-3.5" />
              </button>

              <button
                type="button"
                onClick={() => {
                  setMemberSheetInitialTab('ONLINE');
                  setShowMemberSheet(true);
                }}
                aria-label="Online users"
                title="View online users"
                className="min-h-[28px] px-2 rounded-full bg-black/35 hover:bg-black/50 text-[11px] font-semibold text-white inline-flex items-center gap-1 cursor-pointer [text-shadow:0_1px_2px_rgba(0,0,0,0.85)]"
              >
                <Users className="w-3 h-3 text-white/85" />
                <span className="font-mono-num">{activeRoom.participants.length}</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setShowMoreFeatures(false);
                  setShowSettingsMenu(true);
                }}
                aria-label="Room Settings"
                title="Room Settings"
                className="min-h-[30px] min-w-[28px] rounded-full text-white/95 hover:text-white hover:bg-black/25 flex items-center justify-center cursor-pointer [filter:drop-shadow(0_1px_3px_rgba(0,0,0,0.85))]"
              >
                <MoreHorizontal className="w-5 h-5" />
              </button>
            </div>
          </div>

          {/* Non-blocking Audio Unlock / Mic Permission Prompt Only (NO big red voice error banners) */}
          {(autoplayBlocked || micPromptNotice) && (
            <div className="flex flex-wrap items-center gap-2 pt-0.5">
              {autoplayBlocked && (
                <button
                  type="button"
                  onClick={() => void unlockVoiceAudio()}
                  className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-gradient-to-r from-[#FF6BAA] to-[#9B6BFF] text-white text-[11px] font-bold shadow-md cursor-pointer animate-pulse"
                >
                  <Volume2 className="w-3.5 h-3.5" />
                  Tap to enable sound
                </button>
              )}
              {micPromptNotice && (
                <div className="inline-flex items-center gap-2 px-2.5 py-1 rounded-xl bg-black/60 border border-[#F5C451]/40 text-[#FFF4D6] text-[11px]">
                  <span>{micPromptNotice}</span>
                  <button
                    type="button"
                    onClick={clearMicPromptNotice}
                    aria-label="Dismiss microphone notice"
                    className="text-[#FCE3A1] hover:text-white cursor-pointer"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </div>
              )}
            </div>
          )}
        </header>

        {/* STAGE + ANNOUNCEMENT + CHAT BODY (FIXED SEAT STAGE, ONLY CHAT SCROLLS) */}
        {(() => {
          const isVideoMode = activeRoom.roomMode === 'VIDEO';
          const canAddVideo = isLeadership || Boolean(activeRoom.allowEveryoneAddVideo);
          const topPairLink = activeSeatLinkMap.get('0-1') || null;
          const row1Seats = lowerGridSeats.slice(0, 4);
          const row2Seats = lowerGridSeats.slice(4, 8);

          const renderChatRow = (m: VoiceRoom['messages'][number]) => {
            const parsedEmote = parseEmoteMessage(m.content);
            const emoteId =
              m.type === 'EMOTE' ? m.emoteId || parsedEmote?.emote.id : parsedEmote?.emote.id;

            // Announcement line: plain text with a small speaker icon directly over wallpaper
            if (m.type === 'ANNOUNCEMENT') {
              return (
                <div className="flex items-start gap-1.5 text-[12px] leading-snug text-[#F9DF9B] [text-shadow:0_1px_4px_rgba(0,0,0,0.95)]">
                  <Volume2 className="w-3.5 h-3.5 text-[#F6D482] shrink-0 mt-0.5 drop-shadow" />
                  <span className="break-words">{m.content}</span>
                </div>
              );
            }

            // System message: plain text in warm gold directly over wallpaper
            if (m.type === 'SYSTEM') {
              return (
                <p className="text-[12px] leading-snug text-[#F8D98E] [text-shadow:0_1px_4px_rgba(0,0,0,0.95)] break-words">
                  {m.content}
                </p>
              );
            }

            // Gift messages: keep their gold-bordered card
            if (m.type === 'GIFT') {
              const gm = m.giftMeta;
              return (
                <div className="flex items-center gap-2.5 rounded-2xl bg-gradient-to-r from-[#2D1438]/90 via-[#231032]/90 to-[#2E1A0B]/88 border border-[#F5C451]/75 px-3 py-2 shadow-[0_4px_16px_rgba(245,196,81,0.2)] max-w-full">
                  <ChatGiftThumb
                    giftId={gm?.giftId}
                    giftName={gm?.giftName || 'Gift'}
                    giftImageUrl={gm?.giftImageUrl}
                    giftIconKey={gm?.giftIconKey}
                    sizeClass="w-10 h-10"
                  />
                  <div className="min-w-0 flex-1 leading-snug">
                    <p className="text-[11px] sm:text-xs font-bold text-[#FFF6DC] truncate">
                      <span className="text-[#FCE3A1]">{gm?.senderName || m.senderName}</span>{' '}
                      {gm
                        ? `Sent ${gm.receiverName} ${gm.giftName} x${gm.quantity}`
                        : m.content}
                    </p>
                    {gm && (
                      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 mt-1 text-[10px] font-mono-num tabular-nums font-semibold">
                        <span className="inline-flex items-center gap-1 text-white/85 whitespace-nowrap">
                          <CoinIcon size="xs" className="shrink-0" />
                          <span>Price {gm.totalCoins.toLocaleString()}</span>
                        </span>
                        {(gm.rivoCoinsAwarded ?? 0) > 0 && (
                          <span className="inline-flex items-center gap-1 text-[#F5C542] whitespace-nowrap">
                            <span>Reward +{gm.rivoCoinsAwarded.toLocaleString()}</span>
                          </span>
                        )}
                        <span className="inline-flex items-center text-pink-300 whitespace-nowrap">
                          <span>Charm +{(gm.charmAwarded ?? 0).toLocaleString()}</span>
                        </span>
                      </div>
                    )}
                  </div>
                </div>
              );
            }

            if (emoteId) {
              return (
                <div className="inline-flex items-center gap-1.5 text-[12px] [text-shadow:0_1px_4px_rgba(0,0,0,0.95)]">
                  <button
                    type="button"
                    onClick={() => m.senderUid && onOpenUserProfile(m.senderUid)}
                    className="font-semibold text-white hover:text-[#FCE3A1] cursor-pointer"
                  >
                    <RivoUsername
                      name={m.senderName}
                      nameColor={m.senderVipLevel > 0 ? m.senderNameColor : undefined}
                      vipLevel={m.senderVipLevel}
                      vipActive={m.senderVipLevel > 0}
                    />
                  </button>
                  <ChatEmoteBubble
                    emoteId={emoteId}
                    result={parsedEmote?.result}
                    compact
                  />
                </div>
              );
            }

            // Regular user message: render 9-slice chat bubble skin if sender equipped one
            const equippedSkin = getChatBubbleSkin(m.senderBubbleId);
            if (equippedSkin) {
              return (
                <div className="flex flex-col items-start gap-0.5 max-w-full">
                  <div className="inline-flex items-center gap-1 text-[11.5px] leading-tight [text-shadow:0_1px_4px_rgba(0,0,0,0.96)] pl-1">
                    {m.senderVipLevel > 0 && (
                      <span className="inline-flex items-center self-center">
                        <RivoVipBadge level={m.senderVipLevel} size="xs" />
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={() => m.senderUid && onOpenUserProfile(m.senderUid)}
                      className={`font-semibold transition-colors cursor-pointer ${
                        m.senderVipLevel > 0
                          ? 'text-[#FCE3A1] hover:text-white'
                          : 'text-[#C9E9FF] hover:text-white'
                      }`}
                    >
                      <RivoUsername
                        name={m.senderName}
                        nameColor={m.senderVipLevel > 0 ? m.senderNameColor : undefined}
                        vipLevel={m.senderVipLevel}
                        vipActive={m.senderVipLevel > 0}
                      />
                    </button>
                  </div>
                  <ChatBubbleMessage
                    bubbleId={equippedSkin.id}
                    align="left"
                    compact
                    maxWidthClass="max-w-[78%]"
                    plainClassName="rounded-2xl rounded-tl-sm bg-black/55 border border-white/15 text-white/95 px-3 py-1.5 text-[12.5px]"
                  >
                    <span className="text-[12.5px] font-medium leading-snug break-words [overflow-wrap:anywhere]">
                      {m.content}
                    </span>
                  </ChatBubbleMessage>
                </div>
              );
            }

            // Regular user message (no skin): plain line "name: text" directly over wallpaper with soft text shadow
            return (
              <div className="inline-flex flex-wrap items-baseline gap-1 text-[12.5px] leading-snug text-white/95 [text-shadow:0_1px_4px_rgba(0,0,0,0.96)]">
                {m.senderVipLevel > 0 && (
                  <span className="inline-flex items-center self-center">
                    <RivoVipBadge level={m.senderVipLevel} size="xs" />
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => m.senderUid && onOpenUserProfile(m.senderUid)}
                  className={`font-semibold transition-colors cursor-pointer ${
                    m.senderVipLevel > 0
                      ? 'text-[#FCE3A1] hover:text-white'
                      : 'text-[#C9E9FF] hover:text-white'
                  }`}
                >
                  <RivoUsername
                    name={m.senderName}
                    nameColor={m.senderVipLevel > 0 ? m.senderNameColor : undefined}
                    vipLevel={m.senderVipLevel}
                    vipActive={m.senderVipLevel > 0}
                  />
                </button>
                <span className="text-white/75">:</span>
                <span className="break-words [overflow-wrap:anywhere] text-white/95">{m.content}</span>
              </div>
            );
          };

          // VIDEO ROOM LAYOUT (Fixed video + exact-dp seat stage + zero-gap announcement & scrollable chat)
          if (isVideoMode && !(activeRoom.status === 'OPEN' && isAdvanced && activeRoom.micsUnavailable)) {
            return (
              <div className="relative z-10 flex-1 min-h-0 flex flex-col overflow-visible overscroll-none pt-0.5 pb-1 gap-1 max-w-3xl w-full mx-auto">
                {activeRoom.status === 'CLOSED' && (
                  <div className="shrink-0 mx-2 sm:mx-5 rounded-xl bg-red-950/75 border border-red-400/45 px-3 py-1.5 text-center backdrop-blur-md">
                    <p className="font-display text-xs font-bold text-red-200">ROOM CLOSED</p>
                  </div>
                )}

                {((error && !/voice is not configured/i.test(error)) || notice) && (
                  <div className="shrink-0 mx-2 sm:mx-5 px-3 py-1 rounded-xl border text-[11px] backdrop-blur-md truncate bg-black/50 border-[#F5DC9B]/35 text-[#FCE3A1]">
                    {(error && !/voice is not configured/i.test(error) ? error : null) || notice}
                  </div>
                )}

                <div className="shrink-0 px-2 sm:px-5 touch-none overscroll-none">
                  <RoomVideoStage
                    room={activeRoom}
                    canAddVideo={canAddVideo}
                    canManageQueue={isLeadership}
                    speakerMuted={speakerMuted}
                    speakerVolume={speakerVolume}
                    serverClockOffsetMs={serverClockOffsetMs}
                    onRoomUpdated={setActiveRoom}
                  />
                </div>

                {/* Exact-Coordinate Seat Stage (+ Extra Row when enabled) */}
                {renderUnifiedSeatsStage('Video Room Seats')}

                {/* Plain Announcement Line + ONLY Scrollable Plain-Line Chat (NO Card Box) */}
                <div className="flex-1 min-h-0 flex flex-col gap-1 overflow-hidden px-2 sm:px-5">
                  <div className="shrink-0 px-1 py-0.5 flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <Volume2 className="w-3.5 h-3.5 text-[#F6D482] shrink-0 drop-shadow" />
                      <p className="text-[11.5px] text-[#F9DF9B] truncate [text-shadow:0_1px_4px_rgba(0,0,0,0.95)]">
                        {activeRoom.announcement}
                      </p>
                    </div>
                    {mySeat && mySeat.seatIndex !== 0 && (
                      <button
                        type="button"
                        onClick={() => void performSeatAction('LEAVE_SEAT')}
                        className="text-[10.5px] font-semibold text-[#FCE3A1] hover:text-white whitespace-nowrap shrink-0 cursor-pointer [text-shadow:0_1px_3px_rgba(0,0,0,0.95)]"
                      >
                        Step down
                      </button>
                    )}
                  </div>

                  <div
                    ref={chatScrollRef}
                    className="flex-1 min-h-0 overflow-y-auto overscroll-contain scroll-smooth rivo-room-scroll px-1 py-1 space-y-1.5"
                  >
                    {activeRoom.messages.slice(-200).map((m) => (
                      <div key={m.id} className="leading-snug">
                        {renderChatRow(m)}
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            );
          }

          // NORMAL & ADVANCED ROOM LAYOUT (Exact-dp full-width seat stage + zero-gap announcement + scrollable chat)
          return (
            <div className="relative z-10 flex-1 min-h-0 flex flex-col overflow-visible overscroll-none pt-0 pb-1 gap-0.5 max-w-3xl w-full mx-auto">
              {/* Fixed Status / Notice Banners */}
              {activeRoom.status === 'CLOSED' && (
                <div className="shrink-0 mx-2 sm:mx-6 rounded-2xl bg-red-950/75 border border-red-400/45 p-2.5 text-center backdrop-blur-md">
                  <p className="font-display text-sm font-bold text-red-200 tracking-wide">
                    ROOM CLOSED
                  </p>
                </div>
              )}

              {((error && !/voice is not configured/i.test(error)) || notice) && (
                <div className="shrink-0 mx-2 sm:mx-6 px-3 py-1 rounded-xl border text-xs backdrop-blur-md truncate bg-black/50 border-[#F5DC9B]/35 text-[#FCE3A1]">
                  {(error && !/voice is not configured/i.test(error) ? error : null) || notice}
                </div>
              )}

              {/* Fixed Exact-Coordinate Seat Stage (full room width W; never moves when chat scrolls) */}
              {activeRoom.status === 'OPEN' && isAdvanced && activeRoom.micsUnavailable ? (
                <section
                  aria-label="Voice room closed notice"
                  className="shrink-0 max-w-lg mx-auto my-2 rounded-3xl bg-[#130720]/85 border border-[#F5C451]/45 p-5 text-center backdrop-blur-xl shadow-[0_18px_55px_rgba(0,0,0,0.6)] space-y-3"
                >
                  <div className="w-12 h-12 rounded-2xl mx-auto bg-gradient-to-br from-[#F5C451]/20 via-[#A855F7]/20 to-[#087FFF]/15 border border-[#F5C451]/50 flex items-center justify-center">
                    <Lock className="w-6 h-6 text-[#FCE3A1]" />
                  </div>
                  <h2 className="font-display text-lg font-bold text-white tracking-tight">
                    This Voice Room is Closed
                  </h2>
                  <p className="text-xs text-[#E4C7A6] leading-relaxed">
                    {activeRoom.micsUnavailableReason ||
                      'The owner, co-owners and admins are offline or not in this room.'}
                  </p>
                </section>
              ) : (
                renderUnifiedSeatsStage('Voice Room Seats')
              )}

              {/* Plain Announcement Line directly under last visible seat row (zero empty gap) */}
              <div className="shrink-0 px-3 sm:px-6 pt-0.5 flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 min-w-0">
                  <Volume2 className="w-3.5 h-3.5 text-[#F6D482] shrink-0 drop-shadow" />
                  <p className="text-[12px] text-[#F9DF9B] truncate [text-shadow:0_1px_4px_rgba(0,0,0,0.95)]">
                    {activeRoom.announcement}
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {mySeat && mySeat.seatIndex !== 0 && (
                    <button
                      type="button"
                      onClick={() => void performSeatAction('LEAVE_SEAT')}
                      className="text-[11px] font-semibold text-[#FCE3A1] hover:text-white whitespace-nowrap cursor-pointer [text-shadow:0_1px_3px_rgba(0,0,0,0.95)]"
                    >
                      Step down
                    </button>
                  )}
                </div>
              </div>

              {/* ONLY SCROLLABLE ELEMENT IN THE ROOM: Plain-Line Chat Directly Over Wallpaper */}
              <div
                ref={chatScrollRef}
                className="flex-1 min-h-0 overflow-y-auto overscroll-contain scroll-smooth rivo-room-scroll px-3 sm:px-6 py-1 space-y-1.5"
              >
                {activeRoom.messages.slice(-200).map((m) => (
                  <div key={m.id} className="leading-snug">
                    {renderChatRow(m)}
                  </div>
                ))}
              </div>
            </div>
          );
        })()}

        {/* ROOM FEATURES TRAY (Opened by Bottom Grid Menu Button — NO Red Packet) */}
        {showMoreFeatures && (
          <div className="relative z-30 mx-3 sm:mx-auto sm:max-w-3xl sm:w-full mb-2 rounded-2xl bg-[#1B0622]/92 backdrop-blur-xl border border-[#D4A143]/35 p-3 shadow-2xl">
            <div className="flex items-center justify-between mb-2">
              <p className="text-xs font-semibold text-[#FCE3A1]">Room Menu</p>
              <button
                type="button"
                onClick={() => setShowMoreFeatures(false)}
                aria-label="Close features drawer"
                className="text-[#DEC6A9] hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              <button
                type="button"
                onClick={() => {
                  setShowMoreFeatures(false);
                  setShowInviteSheet(true);
                }}
                className="min-h-[44px] px-3 rounded-xl bg-[#290B31] border border-[#D4A143]/30 hover:border-[#F6D482] text-xs font-medium text-[#FFF7EB] flex items-center gap-2 cursor-pointer"
              >
                <UserPlus className="w-4 h-4 text-[#22D3EE]" />
                <span>Invite Friends</span>
              </button>

              {onOpenGames && (
                <button
                  type="button"
                  onClick={() => {
                    setShowMoreFeatures(false);
                    minimizeRoom();
                    onOpenGames();
                  }}
                  className="min-h-[44px] px-3 rounded-xl bg-[#290B31] border border-[#D4A143]/30 hover:border-[#F6D482] text-xs font-medium text-[#FFF7EB] flex items-center gap-2 cursor-pointer"
                >
                  <Gamepad2 className="w-4 h-4 text-[#F6D482]" />
                  <span>Games</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  setShowMoreFeatures(false);
                  setShowDeviceModal(true);
                  void refreshAudioDevices();
                }}
                className="min-h-[44px] px-3 rounded-xl bg-[#290B31] border border-[#D4A143]/30 hover:border-[#F6D482] text-xs font-medium text-[#FFF7EB] flex items-center gap-2 cursor-pointer"
              >
                <SlidersHorizontal className="w-4 h-4 text-[#F6D482]" />
                <span>Audio Device</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setShowMoreFeatures(false);
                  setShowBackgroundModal(true);
                }}
                className="min-h-[44px] px-3 rounded-xl bg-[#290B31] border border-[#D4A143]/30 hover:border-[#F6D482] text-xs font-medium text-[#FFF7EB] flex items-center gap-2 cursor-pointer"
              >
                <ImageIcon className="w-4 h-4 text-[#F6D482]" />
                <span>Room Theme</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setShowMoreFeatures(false);
                  setSubView('DETAILS');
                }}
                className="min-h-[44px] px-3 rounded-xl bg-[#290B31] border border-[#D4A143]/30 hover:border-[#F6D482] text-xs font-medium text-[#FFF7EB] flex items-center gap-2 cursor-pointer"
              >
                <Info className="w-4 h-4 text-[#F6D482]" />
                <span>Room Info</span>
              </button>

              {canManageRoomSettings && (
                <button
                  type="button"
                  onClick={() => {
                    setShowMoreFeatures(false);
                    setEditTagsDraft(activeRoom.tags || []);
                    setShowEditTagsModal(true);
                  }}
                  className="min-h-[44px] px-3 rounded-xl bg-[#290B31] border border-[#D4A143]/30 hover:border-[#F6D482] text-xs font-medium text-[#FFF7EB] flex items-center gap-2 cursor-pointer"
                >
                  <Tag className="w-4 h-4 text-[#38B6FF]" />
                  <span>Edit Tags</span>
                </button>
              )}

              {isAdvanced && (
                <button
                  type="button"
                  onClick={() => {
                    setShowMoreFeatures(false);
                    setSubView('LEVELS');
                  }}
                  className="min-h-[44px] px-3 rounded-xl bg-[#290B31] border border-[#D4A143]/30 hover:border-[#F6D482] text-xs font-medium text-[#FFF7EB] flex items-center gap-2 cursor-pointer"
                >
                  <TrendingUp className="w-4 h-4 text-[#F6D482]" />
                  <span>Room Level</span>
                </button>
              )}
            </div>
          </div>
        )}

        {/* UNIFIED TRANSPARENT 14-EMOTE BOTTOM SHEET */}
        <EmotePickerPanel
          open={showEmotePanel}
          cooldownUntilMs={lastEmoteSentAt + EMOTE_COOLDOWN_MS}
          onSelectEmote={(emote) => void handleSendRoomEmote(emote.id)}
          onClose={() => setShowEmotePanel(false)}
        />

        {/* FLOATING EMOTES FOR UNSEATED USERS (Shown cleanly above chat input, transparent) */}
        {floatingUnseatedEmotes.length > 0 && (
          <div className="pointer-events-none relative z-30 flex items-end justify-center gap-3 px-4 -mb-2 h-0 overflow-visible">
            <div className="flex items-end gap-3 -translate-y-4">
              {floatingUnseatedEmotes.map((evt) => (
                <SeatEmoteOverlay key={evt.id} event={evt} size={86} showSenderLabel />
              ))}
            </div>
          </div>
        )}

        {/* BOTTOM BAR (Transparent): Speaker, Translucent "Type..." Input, Emote, Gift, Mic/Seat, Grid Menu */}
        <footer className="relative z-20 px-2.5 sm:px-6 pt-1.5 pb-[max(0.65rem,env(safe-area-inset-bottom))] bg-transparent shrink-0">
          <div className="max-w-3xl mx-auto flex items-center gap-1.5 sm:gap-2">
            {/* 1. Speaker Toggle (Local Volume Control) */}
            <div className="relative shrink-0">
              <button
                type="button"
                onClick={() => {
                  setShowMoreFeatures(false);
                  setShowEmotePanel(false);
                  setShowVolumePopover((prev) => !prev);
                }}
                aria-label={speakerMuted || speakerVolume === 0 ? 'Sound muted — adjust volume' : 'Adjust your volume'}
                title={speakerMuted || speakerVolume === 0 ? 'Muted (your volume)' : `Your volume: ${speakerVolume}%`}
                className={`min-h-[38px] min-w-[38px] sm:min-h-[42px] sm:min-w-[42px] rounded-full border flex items-center justify-center shrink-0 cursor-pointer backdrop-blur-sm transition ${
                  speakerMuted || speakerVolume === 0
                    ? 'bg-red-950/65 border-red-400/50 text-red-200'
                    : showVolumePopover
                      ? 'bg-[#D4A143]/30 border-[#FCE3A1] text-[#FCE3A1]'
                      : 'bg-black/35 border-white/15 text-white hover:border-[#F5DC9B]/70'
                }`}
              >
                {speakerMuted || speakerVolume === 0 ? (
                  <VolumeX className="w-4 h-4" />
                ) : (
                  <Volume2 className="w-4 h-4" />
                )}
              </button>

              {showVolumePopover && (
                <div className="absolute bottom-13 left-0 z-40 w-52 rounded-2xl bg-[#1A0722]/95 backdrop-blur-xl border border-[#D4A143]/45 p-3 shadow-2xl space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-bold text-[#FCE3A1]">Your Volume</span>
                    <span className="text-[11px] font-mono-num font-bold text-white">
                      {speakerMuted ? 'Muted' : `${speakerVolume}%`}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    value={speakerMuted ? 0 : speakerVolume}
                    onChange={(e) => {
                      const nextVol = Number(e.target.value);
                      if (speakerMuted && nextVol > 0) {
                        toggleSpeaker();
                      }
                      setSpeakerVolume(nextVol);
                    }}
                    aria-label="Local volume slider"
                    className="w-full accent-[#F5C451] cursor-pointer"
                  />
                  <button
                    type="button"
                    onClick={toggleSpeaker}
                    className="w-full py-1.5 rounded-xl bg-white/10 hover:bg-white/15 text-[11px] font-semibold text-white cursor-pointer"
                  >
                    {speakerMuted ? 'Unmute Sound' : 'Mute Sound'}
                  </button>
                </div>
              )}
            </div>

            {/* 2. Rounded Translucent "Type..." Input */}
            <form onSubmit={handleSendChat} className="flex-1 min-w-0 relative flex items-center">
              <input
                type="text"
                value={chatInput}
                onChange={(e) => setChatInput(e.target.value)}
                placeholder={
                  activeRoom.textChatEnabled === false && !isLeadership
                    ? 'Chat disabled by host'
                    : 'Type...'
                }
                disabled={
                  activeRoom.status === 'CLOSED' ||
                  (activeRoom.textChatEnabled === false && !isLeadership)
                }
                className="w-full h-9 sm:h-10 pl-3.5 pr-9 rounded-full bg-black/35 backdrop-blur-sm border border-white/15 text-xs sm:text-sm text-white placeholder:text-white/60 focus:outline-none focus:border-[#F5DC9B]/75 disabled:opacity-50"
              />
              {chatInput.trim().length > 0 && (
                <button
                  type="submit"
                  disabled={
                    activeRoom.status === 'CLOSED' ||
                    (activeRoom.textChatEnabled === false && !isLeadership)
                  }
                  aria-label="Send message"
                  className="absolute right-1 w-7 h-7 sm:w-8 sm:h-8 rounded-full bg-gradient-to-br from-[#FCE3A1] to-[#D4972C] text-[#1A0620] flex items-center justify-center cursor-pointer"
                >
                  <Send className="w-3.5 h-3.5" />
                </button>
              )}
            </form>

            {/* 3. Emote Button Next to Input */}
            <EmoteTriggerButton
              cooldownUntilMs={lastEmoteSentAt + EMOTE_COOLDOWN_MS}
              active={showEmotePanel}
              size={38}
              title="Emotes"
              onClick={() => {
                if (activeRoom.status === 'CLOSED') return;
                setShowMoreFeatures(false);
                setShowSettingsMenu(false);
                setShowEmotePanel((prev) => !prev);
              }}
              className={activeRoom.status === 'CLOSED' ? 'opacity-40 pointer-events-none' : ''}
            />

            {/* 4. Gift Button */}
            <button
              type="button"
              onClick={() => {
                setGiftRecipientUid('');
                setShowGiftModal(true);
              }}
              disabled={activeRoom.status === 'CLOSED'}
              aria-label="Send gift"
              title="Send Gift"
              className="min-h-[38px] min-w-[38px] sm:min-h-[42px] sm:min-w-[42px] rounded-full bg-gradient-to-br from-[#FF5EA8] via-[#EC4899] to-[#C026D3] text-white inline-flex items-center justify-center border border-pink-200/55 shadow-[0_0_16px_rgba(236,72,153,0.55)] hover:brightness-110 active:scale-95 transition disabled:opacity-40 shrink-0 cursor-pointer"
            >
              <Gift className="w-4 h-4" />
            </button>

            {/* 5. Mic / Seat Button */}
            <button
              type="button"
              onClick={() => {
                if (mySeat) {
                  toggleMicrophone();
                  return;
                }
                const openSeat = activeRoom.seats.find(
                  (s) => s.seatIndex > 0 && !s.occupantUid && !s.isLocked
                );
                if (openSeat) {
                  void performSeatAction('TAKE', { seatIndex: openSeat.seatIndex });
                } else {
                  toggleMicrophone();
                }
              }}
              disabled={activeRoom.status === 'CLOSED' || activeRoom.micsUnavailable}
              aria-label={
                mySeat
                  ? micActive && !micMuted
                    ? 'Mute microphone'
                    : 'Unmute microphone'
                  : 'Take an open seat'
              }
              title={
                activeRoom.micsUnavailable
                  ? 'Mics temporarily unavailable'
                  : mySeat
                    ? micActive && !micMuted
                      ? 'Mute microphone'
                      : 'Unmute microphone'
                    : 'Take an open seat'
              }
              className={`min-h-[38px] min-w-[38px] sm:min-h-[42px] sm:min-w-[42px] rounded-full border flex items-center justify-center shrink-0 disabled:opacity-40 cursor-pointer backdrop-blur-sm transition ${
                mySeat && micActive && !micMuted && !activeRoom.micsUnavailable
                  ? 'bg-gradient-to-br from-[#FCE3A1] to-[#D4972C] border-[#FFF2C9] text-[#1A0620] shadow-[0_0_14px_rgba(246,212,130,0.45)]'
                  : 'bg-black/35 border-white/15 text-white hover:border-[#F5DC9B]/70'
              }`}
            >
              {mySeat && micActive && !micMuted && !activeRoom.micsUnavailable ? (
                <Mic className="w-4 h-4" />
              ) : (
                <MicOff className="w-4 h-4" />
              )}
            </button>

            {/* 6. Grid Menu Button -> opens unified Room Settings */}
            <button
              type="button"
              onClick={() => {
                setShowEmotePanel(false);
                setShowMoreFeatures(false);
                setShowSettingsMenu(true);
              }}
              aria-label="Room Settings"
              title="Room Settings"
              className={`min-h-[38px] min-w-[38px] sm:min-h-[42px] sm:min-w-[42px] rounded-full border flex items-center justify-center shrink-0 cursor-pointer backdrop-blur-sm transition ${
                showSettingsMenu
                  ? 'bg-[#D4A143]/30 border-[#FCE3A1] text-[#FCE3A1]'
                  : 'bg-black/35 border-white/15 text-white hover:border-[#F5DC9B]/70'
              }`}
            >
              <LayoutGrid className="w-4 h-4" />
            </button>
          </div>
        </footer>

        {/* DRAGGABLE MEMBER PANEL BOTTOM SHEET */}
        <AnimatePresence>
          {showMemberSheet && (
            <VoiceRoomMemberSheet
              room={activeRoom}
              currentUid={rivoUser.uid}
              currentUserRole={currentUserRole}
              initialTab={memberSheetInitialTab}
              onClose={() => setShowMemberSheet(false)}
              onAssignRole={handleAssignRole}
              onMuteUser={(uid) => performSeatAction('MUTE_USER', { targetUid: uid })}
              onKickUser={(uid) => performSeatAction('KICK_USER', { targetUid: uid })}
              onInviteUser={(uid) => {
                const emptySeat = activeRoom.seats.find(
                  (s) => s.seatIndex > 0 && !s.occupantUid && !s.isLocked
                );
                if (!emptySeat) {
                  setError('No open unlocked speaker seats available.');
                  return Promise.resolve();
                }
                return performSeatAction('INVITE', {
                  seatIndex: emptySeat.seatIndex,
                  targetUid: uid,
                });
              }}
              onOpenUserProfile={onOpenUserProfile}
            />
          )}
        </AnimatePresence>

        {/* TAPPED RELATIONSHIP TAG PAGE / SHEET */}
        {selectedTagLink && (() => {
          const seatA = activeRoom.seats[selectedTagLink.seatIndexA];
          const seatB = activeRoom.seats[selectedTagLink.seatIndexB];
          const palette = getRelationshipLinkPalette('TAG', selectedTagLink.tagId);
          const tagLevel = Math.max(1, Math.min(10, Number(selectedTagLink.tagLevel || 1)));
          const effectSpec = getBffLevelEffectSpec(tagLevel);
          return (
            <div
              className="fixed inset-0 z-[95] bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
              onClick={() => setSelectedTagLink(null)}
            >
              <div
                onClick={(e) => e.stopPropagation()}
                className="w-full max-w-sm rounded-t-3xl sm:rounded-3xl bg-[#12081F] border border-[#D4A143]/40 p-5 space-y-4 shadow-2xl"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <RelationshipTagIconSvg
                      tagId={selectedTagLink.tagId || 'friend'}
                      size={28}
                    />
                    <div>
                      <h3 className="font-display text-base font-bold text-white leading-tight">
                        {selectedTagLink.label}
                      </h3>
                      <p className="text-[11px] font-mono-num tabular-nums" style={{ color: palette.light }}>
                        Lv.{tagLevel} / 10 · {effectSpec.title}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSelectedTagLink(null)}
                    aria-label="Close relationship tag page"
                    className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <div className="flex items-center justify-center gap-4 py-2 overflow-visible">
                  {[
                    { uid: selectedTagLink.uidA, seat: seatA },
                    { uid: selectedTagLink.uidB, seat: seatB },
                  ].map((entry, i) => (
                    <React.Fragment key={entry.uid || i}>
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedTagLink(null);
                          if (entry.uid) {
                            onOpenUserProfile(entry.uid);
                          }
                        }}
                        className="flex flex-col items-center gap-1.5 cursor-pointer group overflow-visible"
                      >
                        <AvatarWithFrame
                          name={entry.seat?.occupantName || 'User'}
                          src={entry.seat?.occupantAvatar}
                          frameId={entry.seat?.occupantFrameId}
                          vipLevel={entry.seat?.occupantVipLevel || 0}
                          size={52}
                          reserveMargin={true}
                        />
                        <span className="text-xs font-semibold text-white group-hover:text-[#FCE3A1] truncate max-w-[92px]">
                          {entry.seat?.occupantName || 'Member'}
                        </span>
                      </button>
                      {i === 0 && (
                        <div className="flex flex-col items-center overflow-visible">
                          <BffTagVisualEffects
                            level={tagLevel}
                            tagId={selectedTagLink.tagId}
                            size="md"
                          >
                            <RelationshipTagIconSvg
                              tagId={selectedTagLink.tagId || 'friend'}
                              size={44}
                            />
                          </BffTagVisualEffects>
                        </div>
                      )}
                    </React.Fragment>
                  ))}
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      const targetUid =
                        selectedTagLink.uidA === rivoUser.uid
                          ? selectedTagLink.uidB
                          : selectedTagLink.uidA;
                      setSelectedTagLink(null);
                      if (targetUid) {
                        onOpenUserProfile(targetUid);
                      }
                    }}
                    className="min-h-[40px] rounded-xl font-semibold text-xs text-white cursor-pointer"
                    style={{
                      background: `linear-gradient(135deg, ${palette.primary}, ${palette.secondary})`,
                    }}
                  >
                    View Partner Profile
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedTagLink(null)}
                    className="min-h-[40px] rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-xs font-semibold text-white cursor-pointer"
                  >
                    Close
                  </button>
                </div>
              </div>
            </div>
          );
        })()}

        {/* SEAT TAP BOTTOM SHEET: Sit here / Invite / Mute seat / Move to Listeners / Make Admin / Close seat */}
        {selectedSeatForAction && (() => {
          const occupantUid = selectedSeatForAction.occupantUid || null;
          const occupantRole: RoomRole = occupantUid
            ? occupantUid === activeRoom.ownerUid
              ? 'OWNER'
              : activeRoom.permanentMembers.find((m) => m.uid === occupantUid)?.role ||
                activeRoom.participants.find((p) => p.uid === occupantUid)?.role ||
                selectedSeatForAction.occupantRole ||
                'MEMBER'
            : 'MEMBER';
          const roleRank = (r: RoomRole) =>
            r === 'OWNER' ? 5 : r === 'CO_OWNER' ? 4 : r === 'ADMIN' ? 3 : r === 'MODERATOR' ? 2 : 1;
          const canModerateOccupant = Boolean(
            occupantUid &&
              occupantUid !== rivoUser.uid &&
              occupantUid !== activeRoom.ownerUid &&
              roleRank(currentUserRole) > roleRank(occupantRole)
          );
          const canOwnerToggleAdmin = Boolean(
            isOwnerViewer &&
              !isCpRoom &&
              occupantUid &&
              occupantUid !== activeRoom.ownerUid &&
              occupantRole !== 'CO_OWNER'
          );
          const activeAdminsCount = activeRoom.permanentMembers.filter(
            (m) => m.role === 'ADMIN'
          ).length;
          const maxAdminsAllowed = activeRoom.roleLimits?.maxAdmins ?? 2;

          return (
          <div
            className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
            onClick={() => setSelectedSeatForAction(null)}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-sm rounded-t-3xl sm:rounded-2xl bg-[#1A0722] border border-[#D4A143]/40 p-5 space-y-4 shadow-2xl"
            >
              <div className="w-10 h-1 rounded-full bg-white/20 mx-auto sm:hidden" />
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0 flex-wrap">
                  <h3 className="font-display text-base font-bold text-[#FFF9F0] truncate">
                    {selectedSeatForAction.seatIndex === 0
                      ? `Host Seat · ${selectedSeatForAction.occupantName || activeRoom.ownerName}`
                      : selectedSeatForAction.seatIndex === 1
                        ? `Seat 2 · ${selectedSeatForAction.occupantName || 'Open'}`
                        : `Seat ${selectedSeatForAction.seatIndex + 1} · ${
                            selectedSeatForAction.occupantName || 'Open'
                          }`}
                  </h3>
                  {occupantUid && occupantRole === 'ADMIN' && (
                    <span className="shrink-0 inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-sky-500/20 border border-sky-400/50 text-[10px] font-bold text-sky-200">
                      <Shield className="w-2.5 h-2.5" />
                      Admin
                    </span>
                  )}
                  {selectedSeatForAction.occupantUid &&
                    (selectedSeatForAction.occupantVipLevel || 0) > 0 && (
                      <RivoVipBadge level={selectedSeatForAction.occupantVipLevel || 0} size={24} />
                    )}
                  {selectedSeatForAction.seatIndex === 0 && (
                    <span
                      className={`shrink-0 px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider ${
                        selectedSeatForAction.isOwnerAbsent ||
                        selectedSeatForAction.ownerPresenceStatus === 'LEAVE'
                          ? 'bg-[#991B1B] border border-[#FCE3A1]/70 text-[#FFF8EB]'
                          : 'bg-[#D4A143]/25 border border-[#FCE3A1]/60 text-[#FCE3A1]'
                      }`}
                    >
                      {selectedSeatForAction.isOwnerAbsent ||
                      selectedSeatForAction.ownerPresenceStatus === 'LEAVE'
                        ? 'LEAVE'
                        : 'ONLINE'}
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedSeatForAction(null)}
                  className="text-[#C9A875] hover:text-white cursor-pointer shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="space-y-2">
                {/* 1. Sit here (everyone when seat > 0 is open & unlocked, non-owner) */}
                {selectedSeatForAction.seatIndex > 0 &&
                  !selectedSeatForAction.occupantUid &&
                  !selectedSeatForAction.isLocked &&
                  !isOwnerViewer && (
                    <button
                      type="button"
                      onClick={() =>
                        void performSeatAction('TAKE', {
                          seatIndex: selectedSeatForAction.seatIndex,
                        })
                      }
                      className="w-full min-h-[44px] rounded-xl bg-gradient-to-r from-[#087FFF] to-[#38B6FF] text-xs font-bold text-white inline-flex items-center justify-center gap-2 cursor-pointer"
                    >
                      <Mic className="w-4 h-4" />
                      <span>Sit here</span>
                    </button>
                  )}

                {selectedSeatForAction.seatIndex > 0 &&
                  !selectedSeatForAction.occupantUid &&
                  selectedSeatForAction.isLocked &&
                  !isLeadership && (
                    <p className="text-xs text-center text-[#E4C7A6] py-2 rounded-xl bg-[#270A2D]/75 border border-[#D4A143]/25">
                      This seat is currently locked by the host.
                    </p>
                  )}

                {/* Occupied seat actions */}
                {selectedSeatForAction.occupantUid && (
                  <button
                    type="button"
                    onClick={() => {
                      const targetUid = selectedSeatForAction.occupantUid!;
                      setSelectedSeatForAction(null);
                      onOpenUserProfile(targetUid);
                    }}
                    className="w-full min-h-[44px] rounded-xl bg-[#270B2F] border border-[#D4A143]/45 hover:border-[#FCE3A1] text-xs font-semibold text-[#FFF7EB] inline-flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <User className="w-4 h-4 text-[#FCE3A1]" />
                    <span>View Public Profile</span>
                  </button>
                )}

                {selectedSeatForAction.occupantUid === rivoUser.uid &&
                  selectedSeatForAction.seatIndex !== 0 && (
                    <button
                      type="button"
                      onClick={() => void performSeatAction('LEAVE_SEAT')}
                      className="w-full min-h-[44px] rounded-xl bg-[#130519] border border-[#D4A143]/30 text-xs font-semibold text-[#FFF7EB] hover:border-[#FCE3A1] cursor-pointer"
                    >
                      Leave Seat
                    </button>
                  )}

                {selectedSeatForAction.occupantUid &&
                  selectedSeatForAction.occupantUid !== rivoUser.uid && (
                    <button
                      type="button"
                      onClick={() => {
                        setGiftRecipientUid(selectedSeatForAction.occupantUid || '');
                        setSelectedSeatForAction(null);
                        setShowGiftModal(true);
                      }}
                      className="w-full min-h-[44px] rounded-xl bg-gradient-to-r from-[#FF4F9A] via-[#EC4899] to-[#DB2777] text-xs font-bold text-white cursor-pointer"
                    >
                      Send Gift to {selectedSeatForAction.occupantName}
                    </button>
                  )}

                {/* Owner-only Admin toggle right on the seat profile card */}
                {canOwnerToggleAdmin && occupantUid && (
                  <button
                    type="button"
                    disabled={occupantRole !== 'ADMIN' && activeAdminsCount >= maxAdminsAllowed}
                    onClick={async () => {
                      await handleAssignRole(
                        occupantUid,
                        occupantRole === 'ADMIN' ? 'MEMBER' : 'ADMIN'
                      );
                      setSelectedSeatForAction(null);
                    }}
                    className={`w-full min-h-[44px] rounded-xl border text-xs font-semibold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-45 ${
                      occupantRole === 'ADMIN'
                        ? 'bg-sky-500/15 border-sky-400/45 text-sky-200 hover:bg-sky-500/25'
                        : 'bg-[#130519] border-sky-400/35 text-sky-300 hover:border-sky-300'
                    }`}
                  >
                    <Shield className="w-4 h-4" />
                    <span>
                      {occupantRole === 'ADMIN'
                        ? 'Remove Admin'
                        : `Make Admin (${activeAdminsCount}/${maxAdminsAllowed})`}
                    </span>
                  </button>
                )}

                {/* Owner / Admin Seat Controls: Invite, Mute seat, Move to listeners, Close seat, Temp Remove */}
                {isLeadership && selectedSeatForAction.seatIndex > 0 && (
                  <>
                    {!selectedSeatForAction.occupantUid && (
                      <button
                        type="button"
                        onClick={() => {
                          const idx = selectedSeatForAction.seatIndex;
                          setSelectedSeatForAction(null);
                          setInviteTargetSeatIndex(idx);
                        }}
                        className="w-full min-h-[44px] rounded-xl bg-[#270B2F] border border-[#38B6FF]/45 text-xs font-semibold text-[#BAE6FD] inline-flex items-center justify-center gap-2 cursor-pointer"
                      >
                        <UserPlus className="w-4 h-4" />
                        <span>Invite</span>
                      </button>
                    )}

                    {(!occupantUid || canModerateOccupant || occupantUid === rivoUser.uid) && (
                      <button
                        type="button"
                        onClick={() =>
                          void performSeatAction('MUTE_SEAT', {
                            seatIndex: selectedSeatForAction.seatIndex,
                          })
                        }
                        className="w-full min-h-[44px] rounded-xl bg-[#130519] border border-[#D4A143]/35 text-xs font-semibold text-amber-300 inline-flex items-center justify-center gap-2 cursor-pointer"
                      >
                        <MicOff className="w-4 h-4" />
                        <span>{selectedSeatForAction.isMicMuted ? 'Unmute seat' : 'Mute seat'}</span>
                      </button>
                    )}

                    {canModerateOccupant && occupantUid && (
                      <button
                        type="button"
                        onClick={() =>
                          void performSeatAction('MOVE_TO_LISTENERS', {
                            seatIndex: selectedSeatForAction.seatIndex,
                            targetUid: occupantUid,
                          })
                        }
                        className="w-full min-h-[44px] rounded-xl bg-[#130519] border border-amber-400/35 text-xs font-semibold text-[#FCE3A1] inline-flex items-center justify-center gap-2 cursor-pointer"
                      >
                        <Users className="w-4 h-4" />
                        <span>Move to Listeners</span>
                      </button>
                    )}

                    {(!occupantUid || canModerateOccupant) && (
                      <button
                        type="button"
                        onClick={() =>
                          void performSeatAction(selectedSeatForAction.isLocked ? 'UNLOCK' : 'LOCK', {
                            seatIndex: selectedSeatForAction.seatIndex,
                          })
                        }
                        className="w-full min-h-[44px] rounded-xl bg-[#130519] border border-[#D4A143]/35 text-xs font-semibold text-[#FCE3A1] inline-flex items-center justify-center gap-2 cursor-pointer"
                      >
                        {selectedSeatForAction.isLocked ? (
                          <>
                            <Unlock className="w-4 h-4 text-[#FCE3A1]" /> Open seat
                          </>
                        ) : (
                          <>
                            <Lock className="w-4 h-4 text-[#FCE3A1]" /> Close seat
                          </>
                        )}
                      </button>
                    )}

                    {canModerateOccupant && occupantUid && (
                      <button
                        type="button"
                        onClick={() =>
                          void performSeatAction('KICK_USER', {
                            targetUid: occupantUid,
                          })
                        }
                        className="w-full min-h-[44px] rounded-xl bg-red-500/15 border border-red-500/35 text-xs font-semibold text-red-300 cursor-pointer"
                      >
                        Remove from Room ({ROOM_SEAT_CONFIG.tempKickDurationMinutes} min)
                      </button>
                    )}
                  </>
                )}
              </div>
            </div>
          </div>
          );
        })()}

        {/* MINIMIZE OR LEAVE MODAL (First back-press or Android/browser hardware back) */}
        {showMinimizeOrLeaveModal && (
          <div
            className="fixed inset-0 z-[60] bg-black/70 backdrop-blur-sm flex items-center justify-center p-4"
            onClick={() => setShowMinimizeOrLeaveModal(false)}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-xs rounded-2xl bg-[#1A0722] border border-[#D4A143]/45 p-5 space-y-4 shadow-2xl"
            >
              <div className="space-y-1 text-center">
                <h3 className="font-display text-base font-bold text-[#FFF9F0]">
                  Minimize or leave room?
                </h3>
                <p className="text-xs text-[#DEC6A9]">
                  Minimize keeps your voice connected in a floating bubble while you browse RIVO.
                </p>
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => {
                    try {
                      window.localStorage.setItem('rivo_room_back_prompt_seen_v1', '1');
                    } catch {
                      // ignore
                    }
                    handleMinimizeRoom();
                  }}
                  className="min-h-[44px] rounded-xl bg-gradient-to-r from-[#FCE3A1] to-[#D9A441] text-[#1A0620] text-xs font-bold cursor-pointer"
                >
                  Minimize
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShowMinimizeOrLeaveModal(false);
                    void handleLeaveRoom();
                  }}
                  className="min-h-[44px] rounded-xl bg-red-500/20 border border-red-400/40 text-red-200 text-xs font-bold cursor-pointer"
                >
                  Leave Room
                </button>
              </div>
              <button
                type="button"
                onClick={() => setShowMinimizeOrLeaveModal(false)}
                className="w-full py-1.5 text-[11px] text-[#C9A875] hover:text-white cursor-pointer"
              >
                Stay in room
              </button>
            </div>
          </div>
        )}

        {/* INVITE LISTENER TO SPECIFIC SEAT MODAL */}
        {inviteTargetSeatIndex !== null && (
          <div
            className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
            onClick={() => setInviteTargetSeatIndex(null)}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-sm rounded-t-3xl sm:rounded-2xl bg-[#1A0722] border border-[#D4A143]/40 p-5 space-y-3 shadow-2xl max-h-[75vh] flex flex-col"
            >
              <div className="flex items-center justify-between">
                <h3 className="font-display text-base font-bold text-[#FFF9F0]">
                  Invite to {inviteTargetSeatIndex === 1 ? 'Partner Seat' : `Seat No.${inviteTargetSeatIndex}`}
                </h3>
                <button
                  type="button"
                  onClick={() => setInviteTargetSeatIndex(null)}
                  className="text-[#C9A875] hover:text-white cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="overflow-y-auto space-y-2">
                {activeRoom.participants.filter(
                  (p) => p.uid !== activeRoom.ownerUid && !activeRoom.seats.some((s) => s.occupantUid === p.uid)
                ).length === 0 ? (
                  <p className="text-xs text-[#DEC6A9] py-4 text-center">
                    No unseated listeners available to invite right now.
                  </p>
                ) : (
                  activeRoom.participants
                    .filter(
                      (p) =>
                        p.uid !== activeRoom.ownerUid &&
                        !activeRoom.seats.some((s) => s.occupantUid === p.uid)
                    )
                    .map((p) => (
                      <div
                        key={p.uid}
                        className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-[#120418]/85 border border-[#D4A143]/20"
                      >
                        <div className="flex items-center gap-2 min-w-0 overflow-visible">
                          <RivoAvatar
                            src={p.avatarUrl}
                            name={p.username}
                            frameId={(p as unknown as { frameId?: string }).frameId}
                            vipLevel={(p as unknown as { vipLevel?: number }).vipLevel}
                            size="sm"
                          />
                          <span className="text-xs font-semibold text-white truncate">{p.username}</span>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            const idx = inviteTargetSeatIndex;
                            setInviteTargetSeatIndex(null);
                            void performSeatAction('INVITE', {
                              seatIndex: idx,
                              targetUid: p.uid,
                            });
                          }}
                          className="px-3 py-1.5 rounded-lg bg-[#087FFF] text-white text-[11px] font-bold cursor-pointer shrink-0"
                        >
                          Invite
                        </button>
                      </div>
                    ))
                )}
              </div>
            </div>
          </div>
        )}

        {/* EDIT ROOM TAGS MODAL (Up to 3 tags) */}
        {showEditTagsModal && (
          <div
            className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
            onClick={() => setShowEditTagsModal(false)}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-md rounded-2xl bg-[#111A28] border border-[#24364A] p-5 space-y-4 shadow-2xl"
            >
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="font-display text-base font-bold text-white">Room Tags</h3>
                  <p className="text-xs text-[#91A1B5]">
                    Choose up to {MAX_ROOM_TAGS} tags ({editTagsDraft.length}/{MAX_ROOM_TAGS})
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowEditTagsModal(false)}
                  className="text-[#91A1B5] hover:text-white cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="flex flex-wrap gap-2">
                {ROOM_TAGS.map((tag) => {
                  const selected = editTagsDraft.includes(tag);
                  const disabled = !selected && editTagsDraft.length >= MAX_ROOM_TAGS;
                  return (
                    <button
                      key={tag}
                      type="button"
                      disabled={disabled}
                      onClick={() => toggleEditTag(tag)}
                      className={`px-3 py-1.5 rounded-xl text-xs font-semibold border transition cursor-pointer disabled:opacity-40 ${
                        selected
                          ? 'bg-[#087FFF]/25 border-[#38B6FF] text-white'
                          : 'bg-[#070A10] border-[#24364A] text-[#91A1B5] hover:text-white'
                      }`}
                    >
                      #{tag}
                    </button>
                  );
                })}
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowEditTagsModal(false)}
                  className="min-h-[40px] px-4 rounded-xl bg-[#070A10] border border-[#24364A] text-xs text-[#91A1B5] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={savingSettings}
                  onClick={() => void handleSaveRoomTags()}
                  className="min-h-[40px] px-5 rounded-xl rivo-electric-gradient text-xs font-bold text-white cursor-pointer"
                >
                  {savingSettings ? 'Saving...' : 'Save Tags'}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* CONFIRM SWITCH ROOM TYPE DIALOG (Normal <-> Video, Owner only) */}
        {confirmRoomModeTarget && (
          <div
            className="fixed inset-0 z-[75] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
            onClick={() => !savingSettings && setConfirmRoomModeTarget(null)}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-sm rounded-2xl bg-[#160824] border border-[#D4A143]/45 p-5 space-y-4 shadow-2xl"
            >
              <div className="flex items-center justify-between gap-2">
                <h3 className="font-display text-base font-bold text-[#FFF9F0]">
                  {confirmRoomModeTarget === 'VIDEO'
                    ? 'Switch to Video room?'
                    : 'Switch back to Normal room?'}
                </h3>
                <button
                  type="button"
                  disabled={savingSettings}
                  onClick={() => setConfirmRoomModeTarget(null)}
                  className="text-[#C9A875] hover:text-white cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <p className="text-xs text-[#E4C7A6] leading-relaxed">
                {confirmRoomModeTarget === 'VIDEO'
                  ? 'Your room name, ID, tags, theme, members, admins, and seated users will stay the same. An empty YouTube watch screen will open.'
                  : 'Your room name, ID, tags, theme, members, admins, and seated users will stay the same. The video player and queue will stop and clear.'}
              </p>
              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  disabled={savingSettings}
                  onClick={() => setConfirmRoomModeTarget(null)}
                  className="min-h-[40px] px-4 rounded-xl bg-[#0D0516] border border-[#D4A143]/30 text-xs font-semibold text-[#DEC6A9] hover:text-white cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={savingSettings}
                  onClick={() => void handleSwitchRoomMode(confirmRoomModeTarget)}
                  className="min-h-[40px] px-5 rounded-xl bg-gradient-to-r from-[#FCE3A1] to-[#D9A441] text-xs font-extrabold text-[#1A0620] cursor-pointer disabled:opacity-55"
                >
                  {savingSettings
                    ? 'Switching...'
                    : confirmRoomModeTarget === 'VIDEO'
                      ? 'Switch to Video'
                      : 'Switch to Normal'}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* AUDIO INPUT DEVICE MODAL */}
        {showDeviceModal && (
          <div
            className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4"
            onClick={() => setShowDeviceModal(false)}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-md rounded-2xl bg-[#111A28] border border-[#24364A] p-5 space-y-4"
            >
              <div className="flex items-center justify-between">
                <h3 className="font-display text-base font-bold text-white">Audio Device Settings</h3>
                <button
                  type="button"
                  onClick={() => setShowDeviceModal(false)}
                  className="text-[#91A1B5] hover:text-white cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <p className="text-xs text-[#91A1B5]">
                Active transport: <strong className="text-[#38B6FF]">{audioTransportLabel}</strong> ·
                Switch microphone inputs live without dropping active peer connections.
              </p>
              <select
                value={selectedInputDeviceId}
                onChange={(e) => {
                  const id = e.target.value;
                  setSelectedInputDeviceId(id);
                  if (micActive) {
                    void startLiveMicrophone(id);
                  }
                }}
                className="w-full h-11 px-3 rounded-xl bg-[#070A10] border border-[#24364A] text-xs text-white"
              >
                {audioDevices.length === 0 ? (
                  <option value="">Default System Microphone</option>
                ) : (
                  audioDevices.map((d, idx) => (
                    <option key={d.deviceId || idx} value={d.deviceId}>
                      {d.label || `Microphone ${idx + 1}`}
                    </option>
                  ))
                )}
              </select>
              <button
                type="button"
                onClick={() => setShowDeviceModal(false)}
                className="w-full min-h-[44px] rounded-xl rivo-electric-gradient text-xs font-semibold text-white cursor-pointer"
              >
                Done
              </button>
            </div>
          </div>
        )}

        {/* ROOM BACKGROUND THEME & LEVEL 10 CUSTOM STUDIO MODAL */}
        {showBackgroundModal && (
          <RoomBackgroundModal
            room={activeRoom}
            myRole={currentUserRole}
            onClose={() => setShowBackgroundModal(false)}
            onRoomUpdated={(updated) => {
              setActiveRoom(updated);
              setRooms((prev) => prev.map((r) => (r.id === updated.id ? updated : r)));
            }}
            onOpenLevelProgress={() => setSubView('LEVELS')}
          />
        )}

        {/* EDIT ANNOUNCEMENT MODAL */}
        {editingAnnouncement && (
          <div
            className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4"
            onClick={() => setEditingAnnouncement(false)}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-md rounded-2xl bg-[#111A28] border border-[#24364A] p-5 space-y-4"
            >
              <h3 className="font-display text-base font-bold text-white">Update Room Announcement</h3>
              <textarea
                rows={3}
                value={announcementDraft}
                onChange={(e) => setAnnouncementDraft(e.target.value)}
                maxLength={260}
                className="w-full p-3 rounded-xl bg-[#070A10] border border-[#24364A] text-sm text-white"
              />
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setEditingAnnouncement(false)}
                  className="min-h-[40px] px-4 rounded-xl bg-[#070A10] border border-[#24364A] text-xs text-[#91A1B5] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => void handleUpdateAnnouncement(announcementDraft)}
                  className="min-h-[40px] px-4 rounded-xl rivo-electric-gradient text-xs font-semibold text-white cursor-pointer"
                >
                  Publish
                </button>
              </div>
            </div>
          </div>
        )}

        {/* SHARED LUXURY VOICE ROOM & PRIVATE CHAT GIFT STORE BOTTOM SHEET */}
        <RivoGiftStoreSheet
          open={showGiftModal}
          onClose={() => setShowGiftModal(false)}
          walletBalance={wallet?.balance ?? 0}
          onWalletUpdate={() => {
            void refreshAccount();
          }}
          onOpenRecharge={() => {
            setShowGiftModal(false);
            onOpenWallet();
          }}
          roomId={activeRoom.id}
          recipients={(() => {
            const byUid = new Map<
              string,
              {
                uid: string;
                username: string;
                rivoId?: string;
                avatarUrl?: string;
                frameId?: string | null;
                roleLabel?: string;
                seatNumber?: number | null;
                isSeated?: boolean;
                isOnline?: boolean;
                isSelf?: boolean;
              }
            >();
            // Include ALL participants (including room owner / self) so hosts can gift themselves or All on Mic
            for (const p of activeRoom.participants) {
              const seat = activeRoom.seats.find((s) => s.occupantUid === p.uid);
              byUid.set(p.uid, {
                uid: p.uid,
                username: p.username,
                rivoId: (p as any).rivoId,
                avatarUrl: p.avatarUrl,
                frameId: (p as any).frameId || (seat as any)?.occupantFrameId,
                roleLabel: p.uid === activeRoom.ownerUid ? 'OWNER' : p.role.replace('_', '-'),
                seatNumber: seat ? seat.seatIndex + 1 : null,
                isSeated: Boolean(seat),
                isOnline: true,
                isSelf: p.uid === rivoUser.uid,
              });
            }
            for (const seat of activeRoom.seats) {
              if (!seat.occupantUid) continue;
              if (!byUid.has(seat.occupantUid)) {
                byUid.set(seat.occupantUid, {
                  uid: seat.occupantUid,
                  username: seat.occupantName || `Seat ${seat.seatIndex + 1}`,
                  avatarUrl: seat.occupantAvatar || '',
                  frameId: (seat as any).occupantFrameId,
                  roleLabel: seat.occupantUid === activeRoom.ownerUid ? 'OWNER' : 'MEMBER',
                  seatNumber: seat.seatIndex + 1,
                  isSeated: true,
                  isOnline: true,
                  isSelf: seat.occupantUid === rivoUser.uid,
                });
              }
            }
            // Ensure current user is always selectable if they own the room
            if (activeRoom.ownerUid === rivoUser.uid && !byUid.has(rivoUser.uid)) {
              const ownerSeat = activeRoom.seats.find((s) => s.occupantUid === rivoUser.uid || s.seatIndex === 0);
              byUid.set(rivoUser.uid, {
                uid: rivoUser.uid,
                username: rivoUser.username,
                rivoId: rivoUser.rivoId,
                avatarUrl: rivoUser.avatarUrl,
                frameId: rivoUser.frameId,
                roleLabel: 'OWNER',
                seatNumber: ownerSeat ? ownerSeat.seatIndex + 1 : 1,
                isSeated: true,
                isOnline: true,
                isSelf: true,
              });
            }
            return Array.from(byUid.values()).sort((a, b) => {
              const aOwner = a.roleLabel === 'OWNER' ? 0 : 1;
              const bOwner = b.roleLabel === 'OWNER' ? 0 : 1;
              if (aOwner !== bOwner) return aOwner - bOwner;
              const aSeat = a.isSeated && a.seatNumber ? a.seatNumber : 999;
              const bSeat = b.isSeated && b.seatNumber ? b.seatNumber : 999;
              if (aSeat !== bSeat) return aSeat - bSeat;
              return a.username.localeCompare(b.username);
            });
          })()}
          defaultRecipientUid={giftRecipientUid || null}
          onGiftSent={(sent) => {
            if (sent.room) {
              setActiveRoom(sent.room);
              setRooms((prev) => prev.map((r) => (r.id === sent.room!.id ? sent.room! : r)));
              if (myAdvancedRoom && myAdvancedRoom.id === sent.room.id) {
                setMyAdvancedRoom(sent.room);
              }
            }
            void refreshAccount();
            if (
              sent.gift.price > 0 &&
              !sent.gift.relationshipTagId &&
              (sent.rivoCoinsAwarded <= 0 || sent.charmAwarded <= 0)
            ) {
              logDebugError({
                screen: 'Voice Room · Gift',
                message: `Unexpected +0 gift return for ${sent.gift.name} (price=${sent.gift.price}, qty=${sent.quantity}): RIVO Coins +${sent.rivoCoinsAwarded}, Charm +${sent.charmAwarded}`,
              });
            }
            if (activeRoom.giftAnimationsEnabled !== false) {
              onTriggerGiftVisual({
                id: sent.transactionId || `${sent.gift.id}_${Date.now()}`,
                gift: sent.gift,
                isCinematic:
                  sent.animationTier === 'FULLSCREEN_CINEMATIC' ||
                  sent.animationTier === 'SERVER_EPIC' ||
                  sent.animationTier === 'CINEMATIC',
                animationTier: sent.animationTier,
                senderName: rivoUser.username,
                receiverName: sent.recipientName,
                recipientMode: sent.recipientMode,
                quantity: sent.quantity,
                charmAwarded: sent.charmAwarded,
                rivoCoinsAwarded: sent.rivoCoinsAwarded,
              });
            }
          }}
        />

        <RoomInviteSheet
          open={showInviteSheet}
          room={activeRoom}
          onClose={() => setShowInviteSheet(false)}
        />

        {/* UNIFIED ROOM SETTINGS DRAWER (Opened by top-bar "..." or bottom grid button) */}
        <RoomSettingsDrawer
          open={showSettingsMenu}
          room={activeRoom}
          currentUserRole={currentUserRole}
          canManageRoomSettings={canManageRoomSettings}
          isLeadership={isLeadership}
          isAdvanced={isAdvanced}
          extraSeatsUnlocked={extraSeatsUnlocked}
          lv8ProgressPct={lv8ProgressPct}
          savingSettings={savingSettings}
          onClose={() => setShowSettingsMenu(false)}
          onRoomUpdated={(updated) => {
            setActiveRoom(updated);
            setRooms((prev) => prev.map((r) => (r.id === updated.id ? updated : r)));
          }}
          onOpenThemeModal={() => setShowBackgroundModal(true)}
          onOpenMembers={(tab) => {
            setMemberSheetInitialTab(tab);
            setShowMemberSheet(true);
          }}
          onOpenDetails={() => setSubView('DETAILS')}
          onOpenLevels={() => setSubView('LEVELS')}
          onOpenDeviceModal={() => {
            setShowDeviceModal(true);
            void refreshAudioDevices();
          }}
          onOpenVoiceDiagnostics={() => setShowVoiceDiagnostics(true)}
          onOpenInviteSheet={() => setShowInviteSheet(true)}
          onOpenGames={
            onOpenGames
              ? () => {
                  minimizeRoom();
                  onOpenGames();
                }
              : undefined
          }
          onRequestRoomModeSwitch={(mode) => setConfirmRoomModeTarget(mode)}
          onToggleExtraSeats={handleToggleExtraSeats}
          onTogglePartnerSeat={handleTogglePartnerSeat}
          onAssignRole={handleAssignRole}
          onLeaveRoom={handleLeaveRoom}
          onNotify={(msg) => setNotice(msg)}
          onError={(msg) => setError(msg)}
        />

        {/* VOICE DIAGNOSTICS MODAL (Opened by tapping the single voice status chip when not configured) */}
        <VoiceDiagnosticsModal
          open={showVoiceDiagnostics}
          onClose={() => setShowVoiceDiagnostics(false)}
        />

        {/* OWNER ENTRANCE & VIP 4–15 REAL-TIME ENTRANCE EFFECT BANNER */}
        <RoomEntranceBanner
          event={entranceQueue[0] || null}
          onComplete={shiftEntranceEvent}
        />
      </div>
    );
  }

  // ============================================================================
  // VOICE ROOM LOBBY — CLEAN COMPACT TOP SECTION + REAL BACKEND FILTERS
  // ============================================================================
  const openCreateFlow = () => {
    setError(null);
    setNewTitle('');
    setNewTopic('');
    setNewPassword('');
    setNewPrivate(false);
    if (myAdvancedRoom) {
      // User already owns an Advanced Room -> '+' opens Normal Room creation directly
      setCreateModalMode('NORMAL');
      setNewRoomType('NORMAL');
    } else {
      // User does NOT own an Advanced Room -> '+' opens 2 options: Normal or Advanced
      setCreateModalMode('CHOOSE');
      setNewRoomType('NORMAL');
    }
    setShowCreate(true);
  };

  return (
    <div className="space-y-4">
      {/* Compact Top Row: Title + Small Circular '+' Button Top-Right */}
      <div className="flex items-center justify-between gap-3">
        <h1 className="font-display text-xl sm:text-2xl font-bold text-white tracking-tight">
          Voice Rooms
        </h1>
        <button
          type="button"
          onClick={openCreateFlow}
          aria-label={myAdvancedRoom ? 'Create Normal Room' : 'Create Room'}
          title={myAdvancedRoom ? 'Create Normal Room' : 'Create Normal or Advanced Room'}
          className="w-10 h-10 rounded-full rivo-electric-gradient text-white flex items-center justify-center shadow-[0_6px_20px_rgba(8,127,255,0.45)] hover:brightness-110 active:scale-95 transition cursor-pointer shrink-0"
        >
          <Plus className="w-5 h-5 stroke-[2.6]" />
        </button>
      </div>

      {/* User's Own Advanced Room Card (Shown ONLY when user actually owns an Advanced Room; NO placeholder otherwise) */}
      {myAdvancedRoom && (
        <button
          type="button"
          onClick={() => void joinRoomById(myAdvancedRoom.id)}
          className="group w-full rounded-2xl overflow-hidden bg-gradient-to-r from-[#131F36] via-[#101A2E] to-[#1A1335] border border-[#38B6FF]/45 hover:border-[#38B6FF] p-3 flex items-center gap-3.5 text-left transition-all shadow-[0_10px_28px_rgba(0,0,0,0.45)] cursor-pointer"
        >
          <div className="relative w-16 h-16 rounded-xl overflow-hidden border border-[#38B6FF]/40 shrink-0">
            <RivoImage
              src={myAdvancedRoom.coverImage || RIVO_ASSETS.loungeCover}
              alt={myAdvancedRoom.title}
              className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
              fallbackTitle={myAdvancedRoom.title}
            />
          </div>
          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex items-center gap-2 min-w-0 overflow-visible">
              <RivoRoomLevelBadge roomType="ADVANCED" level={myAdvancedRoom.roomLevel} size="sm" />
              <p className="font-display text-base font-bold text-white truncate">
                {myAdvancedRoom.title}
              </p>
            </div>
            <div className="flex items-center gap-2.5 text-xs text-[#C7D0DA] font-mono-num">
              <span className="text-[#38B6FF] font-semibold">
                {myAdvancedRoom.permanentRoomId || `#${myAdvancedRoom.roomCode}`}
              </span>
              <span className="text-[#2E435C]">·</span>
              <span>Lv.{myAdvancedRoom.roomLevel}</span>
              <span className="text-[#2E435C]">·</span>
              <span className="inline-flex items-center gap-1 text-emerald-300">
                <Users className="w-3.5 h-3.5" />
                {myAdvancedRoom.participants.length} online
              </span>
            </div>
          </div>
          <span className="px-3 py-1.5 rounded-xl bg-[#087FFF]/20 border border-[#38B6FF]/50 text-xs font-bold text-[#38B6FF] shrink-0">
            Enter
          </span>
        </button>
      )}

      {/* Clean Search Bar Positioned Tightly Near the Top */}
      <div className="relative">
        <Search className="w-4 h-4 text-[#91A1B5] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
        <input
          type="text"
          value={searchLobby}
          onChange={(e) => setSearchLobby(e.target.value)}
          placeholder="Search rooms by name, ID, or host..."
          className="w-full h-11 pl-10 pr-4 rounded-xl bg-[#111A28] border border-[#24364A] text-sm text-white placeholder:text-[#91A1B5]/70 focus:outline-none focus:border-[#087FFF]"
        />
      </div>

      {/* Filter & Category Tabs — Zero Horizontal Scrollbar / Underline (.no-scrollbar) */}
      <div className="flex items-center gap-2 overflow-x-auto no-scrollbar py-0.5">
        <button
          type="button"
          onClick={() => {
            setLobbyFilter((prev) => (prev === 'RECENT' ? 'ALL' : 'RECENT'));
            setCategory('ALL');
          }}
          className={`min-h-[36px] px-3.5 rounded-xl text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer shrink-0 ${
            lobbyFilter === 'RECENT'
              ? 'rivo-electric-gradient text-white shadow-[0_4px_14px_rgba(8,127,255,0.35)]'
              : 'bg-[#111A28] border border-[#24364A] text-[#C7D0DA] hover:text-white'
          }`}
        >
          Recently Joined
        </button>

        <button
          type="button"
          onClick={() => {
            setLobbyFilter((prev) => (prev === 'FOLLOWING' ? 'ALL' : 'FOLLOWING'));
            setCategory('ALL');
          }}
          className={`min-h-[36px] px-3.5 rounded-xl text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer shrink-0 ${
            lobbyFilter === 'FOLLOWING'
              ? 'rivo-electric-gradient text-white shadow-[0_4px_14px_rgba(8,127,255,0.35)]'
              : 'bg-[#111A28] border border-[#24364A] text-[#C7D0DA] hover:text-white'
          }`}
        >
          Following Rooms
        </button>

        {VOICE_ROOM_CATEGORIES.map((cat) => (
          <button
            key={cat}
            type="button"
            onClick={() => {
              setLobbyFilter('ALL');
              setCategory((prev) => (prev === cat ? 'ALL' : cat));
            }}
            className={`min-h-[36px] px-3.5 rounded-xl text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer shrink-0 ${
              category === cat && lobbyFilter === 'ALL'
                ? 'bg-[#087FFF]/25 border border-[#38B6FF] text-white'
                : 'bg-[#111A28] border border-[#24364A] text-[#91A1B5] hover:text-white'
            }`}
          >
            {cat}
          </button>
        ))}
      </div>

      {/* Room Tags Filter Bar (11 official room tags) */}
      <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar py-0.5">
        <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#91A1B5] shrink-0 mr-1">
          <Tag className="w-3 h-3 text-[#38B6FF]" />
          Tags:
        </span>
        <button
          type="button"
          onClick={() => setSelectedTagFilter('ALL')}
          className={`min-h-[30px] px-3 rounded-full text-[11px] font-semibold whitespace-nowrap transition cursor-pointer shrink-0 ${
            selectedTagFilter === 'ALL'
              ? 'bg-[#38B6FF]/20 border border-[#38B6FF] text-white'
              : 'bg-[#111A28] border border-[#24364A] text-[#91A1B5] hover:text-white'
          }`}
        >
          All
        </button>
        {ROOM_TAGS.map((tag) => (
          <button
            key={tag}
            type="button"
            onClick={() => setSelectedTagFilter((prev) => (prev === tag ? 'ALL' : tag))}
            className={`min-h-[30px] px-3 rounded-full text-[11px] font-semibold whitespace-nowrap transition cursor-pointer shrink-0 ${
              selectedTagFilter === tag
                ? 'bg-[#087FFF]/25 border border-[#38B6FF] text-white'
                : 'bg-[#111A28] border border-[#24364A] text-[#91A1B5] hover:text-white'
            }`}
          >
            #{tag}
          </button>
        ))}
      </div>

      {error && (
        <div className="rounded-xl bg-red-500/15 border border-red-500/35 px-4 py-3 text-xs text-red-200">
          {error}
        </div>
      )}

      {/* Rooms Grid */}
      {loading ? (
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-52 rounded-2xl bg-[#111A28] border border-[#24364A] animate-pulse" />
          ))}
        </div>
      ) : displayedRooms.length === 0 ? (
        <div className="rounded-3xl bg-[#111A28] border border-[#24364A] p-10 text-center space-y-3">
          <Radio className="w-9 h-9 text-[#38B6FF] mx-auto" />
          <h2 className="font-display text-base font-bold text-white">
            {lobbyFilter === 'FOLLOWING'
              ? 'No following rooms live right now'
              : lobbyFilter === 'RECENT'
                ? 'No recently joined rooms yet'
                : category !== 'ALL'
                  ? `No live ${category} rooms yet`
                  : 'No active voice rooms'}
          </h2>
          <button
            type="button"
            onClick={openCreateFlow}
            className="min-h-[42px] px-5 rounded-xl rivo-electric-gradient text-white text-xs font-semibold cursor-pointer"
          >
            Create Room
          </button>
        </div>
      ) : (
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-5">
          {displayedRooms.map((r) => {
            const isAdv = r.roomType === 'ADVANCED';
            return (
              <div
                key={r.id}
                onClick={() => {
                  if (r.hasPassword && r.ownerUid !== rivoUser?.uid) {
                    setPasswordRoom(r);
                  } else {
                    void joinRoomById(r.id);
                  }
                }}
                className="group rounded-2xl overflow-hidden bg-[#111A28] border border-[#24364A] hover:border-[#38B6FF]/65 transition-all cursor-pointer flex flex-col"
              >
                <div className="relative h-36 w-full overflow-hidden">
                  <RivoImage
                    src={r.coverImage || RIVO_ASSETS.loungeCover}
                    alt={r.title}
                    className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                    style={{
                      objectPosition: `${r.coverCropX ?? 50}% ${r.coverCropY ?? 50}%`,
                    }}
                    fallbackTitle={r.title}
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-[#070A10] via-[#070A10]/35 to-transparent" />
                  <div className="absolute top-3 left-3 flex items-center gap-2 text-[11px] font-semibold">
                    <span
                      className={`px-2.5 py-1 rounded-lg backdrop-blur-md ${
                        isAdv
                          ? 'bg-[#087FFF]/85 text-white'
                          : 'bg-[#070A10]/80 border border-[#24364A] text-[#C7D0DA]'
                      }`}
                    >
                      {isAdv ? 'Permanent' : 'Free Temporary'}
                    </span>
                    {isAdv && r.micsUnavailable && (
                      <span className="px-2 py-1 rounded-lg bg-[#2A100A]/90 border border-[#F5C451]/55 text-[#FCE3A1] inline-flex items-center gap-1 backdrop-blur-md">
                        <Lock className="w-3 h-3" />
                        Closed
                      </span>
                    )}
                  </div>
                  <div className="absolute bottom-3 left-3 right-3 flex items-end justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 min-w-0 overflow-visible">
                        <RivoRoomLevelBadge roomType={r.roomType} level={r.roomLevel} size="sm" />
                        <h3 className="font-display text-base font-bold text-white truncate">
                          {r.title}
                        </h3>
                      </div>
                      <p className="text-[11px] font-mono-num text-[#C7D0DA] mt-0.5">
                        {r.permanentRoomId || `#${r.roomCode}`} · {r.category}
                      </p>
                    </div>
                    <span className="text-xs font-mono-num text-white bg-[#070A10]/80 px-2.5 py-1 rounded-lg border border-[#24364A] inline-flex items-center gap-1 shrink-0">
                      <Users className="w-3.5 h-3.5 text-[#38B6FF]" />
                      {r.participants.length}
                    </span>
                  </div>
                </div>

                <div className="p-4 flex-1 flex flex-col justify-between gap-2.5">
                  <div className="flex items-center justify-between gap-2 text-xs text-[#91A1B5]">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onOpenUserProfile(r.ownerUid);
                      }}
                      className="truncate hover:text-[#38B6FF] transition-colors text-left cursor-pointer"
                    >
                      Host: {r.ownerName}
                    </button>
                    <span
                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold shrink-0 ${
                        r.roomMode === 'VIDEO'
                          ? 'bg-red-500/20 border border-red-400/40 text-red-200'
                          : 'bg-[#087FFF]/15 border border-[#38B6FF]/35 text-[#BAE6FD]'
                      }`}
                    >
                      {r.roomMode === 'VIDEO' ? (
                        <>
                          <Youtube className="w-3 h-3" />
                          <span>Watch Together</span>
                        </>
                      ) : (
                        <>
                          <Mic className="w-3 h-3" />
                          <span>Voice</span>
                        </>
                      )}
                    </span>
                  </div>

                  {/* Room Tags on Card */}
                  {r.tags && r.tags.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {r.tags.slice(0, MAX_ROOM_TAGS).map((tag) => (
                        <span
                          key={tag}
                          className="px-2 py-0.5 rounded-full bg-[#070A10] border border-[#24364A] text-[10px] font-semibold text-[#C7D0DA]"
                        >
                          #{tag}
                        </span>
                      ))}
                    </div>
                  )}

                  <div className="flex items-center justify-between text-[11px] text-[#91A1B5] pt-2 border-t border-[#24364A]/60">
                    <span className="inline-flex items-center gap-1">
                      <Globe className="w-3.5 h-3.5" />
                      {r.region}
                    </span>
                    {r.hasPassword ? (
                      <span className="inline-flex items-center gap-1 text-amber-300">
                        <Lock className="w-3 h-3" /> Password
                      </span>
                    ) : (
                      <span className="font-mono-num text-[#38B6FF]">
                        {(r.roomLevelPoints ?? r.roomXp ?? 0).toLocaleString()} Pts
                      </span>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* CREATE ROOM MODAL — Simple Normal Room Input OR 2-Option Picker When No Advanced Room */}
      {showCreate && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setShowCreate(false)}
        >
          {createModalMode === 'CHOOSE' ? (
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-sm rounded-3xl bg-[#111A28] border border-[#24364A] p-5 space-y-3.5 shadow-2xl"
            >
              <div className="flex items-center justify-between">
                <h2 className="font-display text-lg font-bold text-white">Create Room</h2>
                <button
                  type="button"
                  onClick={() => setShowCreate(false)}
                  className="text-[#91A1B5] hover:text-white cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
              <button
                type="button"
                onClick={() => {
                  setNewRoomType('NORMAL');
                  setCreateModalMode('NORMAL');
                }}
                className="w-full p-4 rounded-2xl bg-[#070A10] border border-[#24364A] hover:border-[#38B6FF] text-left transition cursor-pointer"
              >
                <p className="font-display text-sm font-bold text-white">1. Create Normal Room</p>
                <p className="text-xs text-[#91A1B5] mt-0.5">Quick temporary voice room</p>
              </button>
              <button
                type="button"
                onClick={() => {
                  setNewRoomType('ADVANCED');
                  setCreateModalMode('ADVANCED');
                }}
                className="w-full p-4 rounded-2xl bg-[#087FFF]/10 border border-[#38B6FF]/55 hover:border-[#38B6FF] text-left transition cursor-pointer"
              >
                <p className="font-display text-sm font-bold text-[#38B6FF]">
                  2. Create Advanced Room
                </p>
                <p className="text-xs text-[#C7D0DA] mt-0.5">
                  Permanent Room ID · Levels 1–10
                </p>
              </button>
            </div>
          ) : createModalMode === 'NORMAL' ? (
            <form
              onSubmit={handleCreateRoom}
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-md rounded-3xl bg-[#111A28] border border-[#24364A] p-5 space-y-4 max-h-[88vh] overflow-y-auto shadow-2xl"
            >
              <div className="flex items-center justify-between">
                <h2 className="font-display text-lg font-bold text-white">Create Normal Room</h2>
                <button
                  type="button"
                  onClick={() => setShowCreate(false)}
                  className="text-[#91A1B5] hover:text-white cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
              <input
                type="text"
                required
                minLength={2}
                maxLength={80}
                autoFocus
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                placeholder="Enter room name"
                className="w-full h-11 px-4 rounded-xl bg-[#070A10] border border-[#24364A] focus:border-[#087FFF] focus:outline-none text-sm text-white"
              />

              {/* Room Type Selector: Voice Room OR YouTube Watch Together Video Room */}
              <div className="space-y-1.5">
                <p className="text-xs font-semibold text-[#C7D0DA]">Room Type</p>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setNewRoomMode('VOICE')}
                    className={`p-3 rounded-xl border text-left transition cursor-pointer ${
                      newRoomMode === 'VOICE'
                        ? 'bg-[#087FFF]/20 border-[#38B6FF] text-white'
                        : 'bg-[#070A10] border-[#24364A] text-[#91A1B5]'
                    }`}
                  >
                    <p className="text-xs font-bold flex items-center gap-1.5">
                      <Mic className="w-3.5 h-3.5 text-[#38B6FF]" />
                      <span>Normal Room</span>
                    </p>
                    <p className="text-[10px] opacity-80 mt-0.5">10 live voice seats</p>
                  </button>
                  <button
                    type="button"
                    onClick={() => setNewRoomMode('VIDEO')}
                    className={`p-3 rounded-xl border text-left transition cursor-pointer ${
                      newRoomMode === 'VIDEO'
                        ? 'bg-red-500/20 border-red-400 text-white'
                        : 'bg-[#070A10] border-[#24364A] text-[#91A1B5]'
                    }`}
                  >
                    <p className="text-xs font-bold flex items-center gap-1.5">
                      <Youtube className="w-3.5 h-3.5 text-red-400" />
                      <span>Video Room</span>
                    </p>
                    <p className="text-[10px] opacity-80 mt-0.5">YouTube Watch Together</p>
                  </button>
                </div>
              </div>

              {/* Room Tags Picker (up to 3 tags) */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-[#C7D0DA]">Room Tags</span>
                  <span className="font-mono-num text-[#91A1B5]">
                    {newTags.length}/{MAX_ROOM_TAGS}
                  </span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {ROOM_TAGS.map((tag) => {
                    const selected = newTags.includes(tag);
                    const disabled = !selected && newTags.length >= MAX_ROOM_TAGS;
                    return (
                      <button
                        key={tag}
                        type="button"
                        disabled={disabled}
                        onClick={() => toggleCreateTag(tag)}
                        className={`px-2.5 py-1 rounded-full text-[11px] font-semibold border transition cursor-pointer disabled:opacity-40 ${
                          selected
                            ? 'bg-[#087FFF]/25 border-[#38B6FF] text-white'
                            : 'bg-[#070A10] border-[#24364A] text-[#91A1B5] hover:text-white'
                        }`}
                      >
                        #{tag}
                      </button>
                    );
                  })}
                </div>
              </div>

              <button
                type="submit"
                disabled={creatingRoom || newTitle.trim().length < 2}
                className="w-full min-h-[44px] rounded-xl rivo-electric-gradient text-white text-sm font-semibold disabled:opacity-50 cursor-pointer"
              >
                {creatingRoom ? 'Creating...' : 'Create Room'}
              </button>
            </form>
          ) : (
            <form
              onSubmit={handleCreateRoom}
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-md rounded-3xl bg-[#111A28] border border-[#24364A] p-5 space-y-4 max-h-[88vh] overflow-y-auto shadow-2xl"
            >
              <div className="flex items-center justify-between">
                <h2 className="font-display text-lg font-bold text-white">Create Advanced Room</h2>
                <button
                  type="button"
                  onClick={() => setShowCreate(false)}
                  className="text-[#91A1B5] hover:text-white cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
              <div className="space-y-3">
                <input
                  type="text"
                  required
                  minLength={2}
                  maxLength={80}
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  placeholder="Advanced room name"
                  className="w-full h-11 px-4 rounded-xl bg-[#070A10] border border-[#24364A] focus:border-[#087FFF] focus:outline-none text-sm text-white"
                />
                <input
                  type="text"
                  maxLength={180}
                  value={newTopic}
                  onChange={(e) => setNewTopic(e.target.value)}
                  placeholder="Room tagline (optional)"
                  className="w-full h-11 px-4 rounded-xl bg-[#070A10] border border-[#24364A] text-sm text-white"
                />

                {/* Room Type Selector */}
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setNewRoomMode('VOICE')}
                    className={`p-2.5 rounded-xl border text-left transition cursor-pointer ${
                      newRoomMode === 'VOICE'
                        ? 'bg-[#087FFF]/20 border-[#38B6FF] text-white'
                        : 'bg-[#070A10] border-[#24364A] text-[#91A1B5]'
                    }`}
                  >
                    <p className="text-xs font-bold flex items-center gap-1.5">
                      <Mic className="w-3.5 h-3.5 text-[#38B6FF]" />
                      <span>Normal Room</span>
                    </p>
                    <p className="text-[10px] opacity-80">10 live voice seats</p>
                  </button>
                  <button
                    type="button"
                    onClick={() => setNewRoomMode('VIDEO')}
                    className={`p-2.5 rounded-xl border text-left transition cursor-pointer ${
                      newRoomMode === 'VIDEO'
                        ? 'bg-red-500/20 border-red-400 text-white'
                        : 'bg-[#070A10] border-[#24364A] text-[#91A1B5]'
                    }`}
                  >
                    <p className="text-xs font-bold flex items-center gap-1.5">
                      <Youtube className="w-3.5 h-3.5 text-red-400" />
                      <span>Video Room</span>
                    </p>
                    <p className="text-[10px] opacity-80">YouTube Watch Together</p>
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <select
                    value={newCategory}
                    onChange={(e) => setNewCategory(e.target.value as VoiceRoom['category'])}
                    className="h-11 px-3 rounded-xl bg-[#070A10] border border-[#24364A] text-xs text-white"
                  >
                    {VOICE_ROOM_CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                  <input
                    type="text"
                    value={newRegion}
                    onChange={(e) => setNewRegion(e.target.value)}
                    placeholder="Region"
                    className="h-11 px-3 rounded-xl bg-[#070A10] border border-[#24364A] text-xs text-white"
                  />
                </div>

                {/* Room Tags Picker (up to 3 tags) */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-[#C7D0DA]">Room Tags</span>
                    <span className="font-mono-num text-[#91A1B5]">
                      {newTags.length}/{MAX_ROOM_TAGS}
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {ROOM_TAGS.map((tag) => {
                      const selected = newTags.includes(tag);
                      const disabled = !selected && newTags.length >= MAX_ROOM_TAGS;
                      return (
                        <button
                          key={tag}
                          type="button"
                          disabled={disabled}
                          onClick={() => toggleCreateTag(tag)}
                          className={`px-2.5 py-1 rounded-full text-[11px] font-semibold border transition cursor-pointer disabled:opacity-40 ${
                            selected
                              ? 'bg-[#087FFF]/25 border-[#38B6FF] text-white'
                              : 'bg-[#070A10] border-[#24364A] text-[#91A1B5] hover:text-white'
                          }`}
                        >
                          #{tag}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <label className="flex items-center gap-2 text-xs text-[#C7D0DA] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={newPrivate}
                    onChange={(e) => setNewPrivate(e.target.checked)}
                    className="rounded accent-[#087FFF]"
                  />
                  Private / Locked room
                </label>
                {newPrivate && (
                  <input
                    type="password"
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="Optional room password"
                    className="w-full h-11 px-4 rounded-xl bg-[#070A10] border border-[#24364A] text-sm text-white"
                  />
                )}
              </div>
              <button
                type="submit"
                disabled={creatingRoom}
                className="w-full min-h-[44px] rounded-xl rivo-electric-gradient text-white text-sm font-semibold cursor-pointer"
              >
                {creatingRoom ? 'Creating...' : 'Create Advanced Room'}
              </button>
            </form>
          )}
        </div>
      )}

      {/* PASSWORD JOIN MODAL */}
      {passwordRoom && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setPasswordRoom(null)}
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void joinRoomById(passwordRoom.id, joinPassword);
            }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm rounded-2xl bg-[#111A28] border border-[#24364A] p-5 space-y-4"
          >
            <h3 className="font-display text-base font-bold text-white">
              Enter Password for {passwordRoom.title}
            </h3>
            <input
              type="password"
              required
              value={joinPassword}
              onChange={(e) => setJoinPassword(e.target.value)}
              placeholder="Room password"
              className="w-full h-11 px-3.5 rounded-xl bg-[#070A10] border border-[#24364A] text-sm text-white"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setPasswordRoom(null)}
                className="min-h-[40px] px-4 rounded-xl bg-[#070A10] border border-[#24364A] text-xs text-[#91A1B5] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="min-h-[40px] px-4 rounded-xl rivo-electric-gradient text-xs font-semibold text-white cursor-pointer"
              >
                Join Room
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
