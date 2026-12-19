import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  addDoc,
  collection,
  doc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  where,
} from 'firebase/firestore';
import {
  ArrowLeft,
  BadgeCheck,
  Gift,
  Lock,
  MessageSquare,
  Mic,
  Plus,
  Search,
  Send,
  Smile,
  Users,
  X,
} from 'lucide-react';
import { apiRequest, rivoSocket } from '../lib/api';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { useAuth } from '../context/AuthContext';
import { getEffectiveVipLevel, getSafeFrameId, hasActiveVip } from '../config/economyConfig';
import {
  fetchOfficialMessages,
  markOfficialMessagesAsRead,
} from '../services/paymentGateway';
import {
  EMOTE_COOLDOWN_MS,
  encodeEmoteMessage,
  getEmoteById,
  parseEmoteMessage,
} from '../config/emotesConfig';
import { RivoAvatar, RivoUsername, getGiftArtwork } from './RivoBrand';
import { CoinIcon } from './CoinIcon';
import { RivoCharmBadge, RivoVipBadge } from './RivoBadges';
import { ChatBubbleMessage } from './ChatBubbleMessage';
import { useShowChatBubblesSetting } from '../lib/chatBubbleCache';
import { RivoGiftStoreSheet } from './RivoGiftStoreSheet';
import { ChatEmoteBubble, EmotePickerPanel, EmoteTriggerButton } from './EmoteSystem';
import type { ActiveGiftVisual } from './GiftAnimationOverlay';
import { ChatGiftThumb } from './ChatGiftThumb';
import type { OfficialMessageRecord, RivoUserRecord, RoomInviteRecord } from '../types/rivo';

const MAX_CHAT_MESSAGES = 200;

interface PrivateChatGiftCardData {
  giftId: string;
  giftName: string;
  giftImageUrl?: string | null;
  giftIconKey: string;
  quantity: number;
  totalCoins: number;
  charmAwarded?: number;
  rivoCoinsAwarded?: number;
  senderName: string;
  receiverName: string;
  customMessage?: string | null;
}

const CHAT_GIFT_PREFIX = '[[RIVO_GIFT:';
const CHAT_GIFT_SUFFIX = ']]';

function parseChatGiftPayload(content: string): PrivateChatGiftCardData | null {
  if (!content.startsWith(CHAT_GIFT_PREFIX) || !content.endsWith(CHAT_GIFT_SUFFIX)) {
    return null;
  }
  try {
    const raw = content.slice(CHAT_GIFT_PREFIX.length, -CHAT_GIFT_SUFFIX.length);
    const parsed = JSON.parse(raw) as Partial<PrivateChatGiftCardData>;
    if (!parsed || typeof parsed.giftName !== 'string' || typeof parsed.totalCoins !== 'number') {
      return null;
    }
    const legacyCoins = (parsed as any).goldCoinsAwarded;
    return {
      giftId: String(parsed.giftId || ''),
      giftName: parsed.giftName,
      giftImageUrl: typeof parsed.giftImageUrl === 'string' ? parsed.giftImageUrl : null,
      giftIconKey: String(parsed.giftIconKey || 'sparkles'),
      quantity: Math.max(1, Number(parsed.quantity || 1)),
      totalCoins: Math.max(0, Number(parsed.totalCoins || 0)),
      charmAwarded: typeof parsed.charmAwarded === 'number' ? parsed.charmAwarded : undefined,
      rivoCoinsAwarded:
        typeof parsed.rivoCoinsAwarded === 'number'
          ? parsed.rivoCoinsAwarded
          : typeof legacyCoins === 'number'
            ? legacyCoins
            : undefined,
      senderName: String(parsed.senderName || 'Sender'),
      receiverName: String(parsed.receiverName || 'Recipient'),
      customMessage: typeof parsed.customMessage === 'string' ? parsed.customMessage : null,
    };
  } catch {
    return null;
  }
}

interface DirectMsgDoc {
  id: string;
  threadId: string;
  senderId: string;
  receiverId: string;
  senderName: string;
  messageType: 'TEXT' | 'IMAGE' | 'VIDEO' | 'VOICE' | 'ROOM_INVITE';
  content: string;
  mediaDurationSec?: number;
  createdAtMs: number;
  roomInvite?: RoomInviteRecord;
}

interface GroupCommunity {
  id: string;
  name: string;
  tag: string;
  description: string;
  founderId: string;
  founderName: string;
  memberCount: number;
  lastMessage?: string;
  lastMessageAtMs?: number;
  unreadCount?: number;
}

interface GroupMessageDoc {
  id: string;
  communityId: string;
  senderId: string;
  senderName: string;
  content: string;
  createdAtMs: number;
}

type ChatFilter = 'ALL' | 'PRIVATE' | 'GROUPS';

type ActiveThread =
  | { kind: 'OFFICIAL' }
  | { kind: 'PRIVATE'; peerUid: string; peerName: string; peerAvatar?: string; peerFrameId?: string }
  | { kind: 'GROUP'; community: GroupCommunity };

function formatDateSeparator(isoOrMs: string | number): string {
  const d = new Date(isoOrMs);
  const now = new Date();
  if (d.toDateString() === now.toDateString()) return 'Today';
  const yesterday = new Date(now.getTime() - 86_400_000);
  if (d.toDateString() === yesterday.toDateString()) return 'Yesterday';
  return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
}

function formatTimestamp(ms: number): string {
  if (!ms) return '';
  const diff = Date.now() - ms;
  if (diff < 60_000) return 'Just now';
  if (diff < 3600_000) return `${Math.floor(diff / 60_000)}m`;
  const d = new Date(ms);
  const now = new Date();
  if (d.toDateString() === now.toDateString()) {
    return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  }
  return d.toLocaleDateString([], { month: 'short', day: 'numeric' });
}

function toMillis(ts: any): number {
  if (!ts) return 0;
  if (typeof ts.toMillis === 'function') return ts.toMillis();
  if (typeof ts.seconds === 'number') return ts.seconds * 1000;
  const parsed = Date.parse(String(ts));
  return Number.isNaN(parsed) ? 0 : parsed;
}

export function ChatsScreen({
  pendingChatPeer,
  onClearPendingChatPeer,
  onOpenUserProfile,
  onUnreadCountChange,
  onOpenWallet,
  onTriggerGiftVisual,
  onActivePrivateChatChange,
  onJoinRoomInvite,
}: {
  pendingChatPeer?: { uid: string; username: string } | null;
  onClearPendingChatPeer?: () => void;
  onOpenUserProfile: (uid: string) => void;
  onUnreadCountChange?: (totalUnread: number) => void;
  onOpenWallet?: () => void;
  onTriggerGiftVisual?: (visual: ActiveGiftVisual) => void;
  onActivePrivateChatChange?: (peerUid: string | null) => void;
  onJoinRoomInvite?: (invite: { roomId: string; inviteToken?: string }) => Promise<void> | void;
}) {
  const { rivoUser, wallet, refreshAccount } = useAuth();
  const [filter, setFilter] = useState<ChatFilter>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [directory, setDirectory] = useState<Omit<RivoUserRecord, 'email'>[]>([]);
  const [sentMsgs, setSentMsgs] = useState<DirectMsgDoc[]>([]);
  const [recvMsgs, setRecvMsgs] = useState<DirectMsgDoc[]>([]);
  const [roomInviteMsgs, setRoomInviteMsgs] = useState<DirectMsgDoc[]>([]);
  const [joiningInviteId, setJoiningInviteId] = useState<string | null>(null);
  const [groups, setGroups] = useState<GroupCommunity[]>([]);
  const [myGroupIds, setMyGroupIds] = useState<Set<string>>(new Set());
  const [activeThread, setActiveThread] = useState<ActiveThread | null>(null);
  const [groupMessages, setGroupMessages] = useState<GroupMessageDoc[]>([]);
  const [officialMessages, setOfficialMessages] = useState<OfficialMessageRecord[]>([]);
  const [officialUnreadCount, setOfficialUnreadCount] = useState<number>(0);
  const [composerText, setComposerText] = useState('');
  const [isRecordingVoice, setIsRecordingVoice] = useState(false);
  const [showGiftSheet, setShowGiftSheet] = useState(false);
  const [showEmotePicker, setShowEmotePicker] = useState(false);
  const [lastEmoteSentAt, setLastEmoteSentAt] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [showChatBubbles] = useShowChatBubblesSetting();

  const bubbleByUid = useMemo(() => {
    const map = new Map<string, string>();
    for (const u of directory) {
      if (u.chatBubbleId && u.chatBubbleId !== 'default') {
        map.set(u.uid, u.chatBubbleId);
      }
    }
    if (rivoUser?.uid && rivoUser.chatBubbleId && rivoUser.chatBubbleId !== 'default') {
      map.set(rivoUser.uid, rivoUser.chatBubbleId);
    }
    return map;
  }, [directory, rivoUser?.uid, rivoUser?.chatBubbleId]);

  const loadOfficialInbox = useCallback(async () => {
    if (!rivoUser) return;
    try {
      const res = await fetchOfficialMessages();
      setOfficialMessages(res.messages || []);
      setOfficialUnreadCount(Number(res.unreadCount || 0));
    } catch {
      // Non-blocking
    }
  }, [rivoUser]);

  useEffect(() => {
    void loadOfficialInbox();
  }, [loadOfficialInbox]);

  const mapInviteToDirectMsg = useCallback((inv: RoomInviteRecord): DirectMsgDoc => {
    const pair = [inv.inviterUid, inv.targetUid].sort().join('__');
    return {
      id: `rinv_msg_${inv.inviteId}`,
      threadId: pair,
      senderId: inv.inviterUid,
      receiverId: inv.targetUid,
      senderName: inv.inviterName,
      messageType: 'ROOM_INVITE',
      content: `${inv.inviterName} invited you to ${inv.roomTitle}`,
      createdAtMs: inv.createdAtMs || Date.parse(inv.createdAt) || Date.now(),
      roomInvite: inv,
    };
  }, []);

  useEffect(() => {
    if (!rivoUser) {
      setRoomInviteMsgs([]);
      return;
    }
    apiRequest<{ invites: RoomInviteRecord[] }>('/api/rooms/invites/messages')
      .then((res) => {
        setRoomInviteMsgs((res.invites || []).map(mapInviteToDirectMsg));
      })
      .catch(() => {});
  }, [rivoUser, mapInviteToDirectMsg]);

  // Live WS subscription for RIVO Official messages and Room Invite DM cards
  useEffect(() => {
    if (!rivoUser) return;
    const unsub = rivoSocket.subscribe((msg) => {
      if (msg.type === 'official:message' && msg.message) {
        const incoming = msg.message as OfficialMessageRecord;
        setOfficialMessages((prev) => {
          if (prev.some((m) => m.id === incoming.id)) return prev;
          return [...prev, incoming];
        });
        setActiveThread((curr) => {
          if (curr?.kind === 'OFFICIAL') {
            void markOfficialMessagesAsRead().catch(() => {});
            setOfficialUnreadCount(0);
          } else {
            setOfficialUnreadCount((c) => c + 1);
          }
          return curr;
        });
      } else if (
        (msg.type === 'room:invite_received' || msg.type === 'room:invite_sent') &&
        msg.invite
      ) {
        const docItem = mapInviteToDirectMsg(msg.invite as RoomInviteRecord);
        setRoomInviteMsgs((prev) => {
          if (prev.some((m) => m.id === docItem.id)) return prev;
          return [...prev, docItem].slice(-120);
        });
      }
    });
    return unsub;
  }, [rivoUser, mapInviteToDirectMsg]);

  useEffect(() => {
    onActivePrivateChatChange?.(activeThread?.kind === 'PRIVATE' ? activeThread.peerUid : null);
    return () => {
      onActivePrivateChatChange?.(null);
    };
  }, [activeThread, onActivePrivateChatChange]);

  // New Chat / Group Modal
  const [showNewChat, setShowNewChat] = useState(false);
  const [newChatMode, setNewChatMode] = useState<'PRIVATE' | 'GROUP'>('PRIVATE');
  const [newChatSearch, setNewChatSearch] = useState('');
  const [newGroupName, setNewGroupName] = useState('');
  const [newGroupTag, setNewGroupTag] = useState('');
  const [newGroupDesc, setNewGroupDesc] = useState('');
  const [creatingGroup, setCreatingGroup] = useState(false);

  const recStartRef = useRef<number>(0);
  const msgEndRef = useRef<HTMLDivElement | null>(null);

  // Persisted per-thread last-read timestamps (client-side read state)
  const storageKey = rivoUser ? `rivo_chat_reads_${rivoUser.uid}` : '';
  const [readMap, setReadMap] = useState<Record<string, number>>(() => {
    if (!storageKey) return {};
    try {
      const raw = window.localStorage.getItem(storageKey);
      return raw ? (JSON.parse(raw) as Record<string, number>) : {};
    } catch {
      return {};
    }
  });

  const markThreadRead = useCallback(
    (threadKey: string) => {
      if (!storageKey) return;
      const now = Date.now();
      setReadMap((prev) => {
        const next = { ...prev, [threadKey]: now };
        try {
          window.localStorage.setItem(storageKey, JSON.stringify(next));
        } catch {
          // Ignore storage quota errors
        }
        return next;
      });
    },
    [storageKey]
  );

  // Load verified RIVO user directory for avatars, badges, and New Chat picker
  useEffect(() => {
    if (!rivoUser) return;
    apiRequest<{ users: Omit<RivoUserRecord, 'email'>[] }>('/api/users?limit=50')
      .then((res) => setDirectory(res.users.filter((u) => u.uid !== rivoUser.uid)))
      .catch(() => {});
  }, [rivoUser]);

  const userMap = useMemo(() => {
    const map = new Map<string, Omit<RivoUserRecord, 'email'>>();
    for (const u of directory) map.set(u.uid, u);
    return map;
  }, [directory]);

  // Open pending peer chat when routed from Profile / Online Friends / Discover
  useEffect(() => {
    if (!pendingChatPeer) return;
    const found = userMap.get(pendingChatPeer.uid);
    setActiveThread({
      kind: 'PRIVATE',
      peerUid: pendingChatPeer.uid,
      peerName: found?.username || pendingChatPeer.username,
      peerAvatar: found?.avatarUrl,
      peerFrameId: found?.frameId,
    });
    markThreadRead(`dm_${pendingChatPeer.uid}`);
    onClearPendingChatPeer?.();
  }, [pendingChatPeer, onClearPendingChatPeer, userMap, markThreadRead]);

  // Real-time Firestore Direct Messages listeners (sent + received)
  useEffect(() => {
    if (!rivoUser) return;

    const qSent = query(
      collection(db, 'direct_messages'),
      where('senderId', '==', rivoUser.uid),
      limit(150)
    );
    const qRecv = query(
      collection(db, 'direct_messages'),
      where('receiverId', '==', rivoUser.uid),
      limit(150)
    );

    const mapDoc = (d: any): DirectMsgDoc => {
      const data = d.data();
      return {
        id: d.id,
        threadId: String(data.threadId || ''),
        senderId: String(data.senderId || ''),
        receiverId: String(data.receiverId || ''),
        senderName: String(data.senderName || 'Member'),
        messageType: (data.messageType || 'TEXT') as DirectMsgDoc['messageType'],
        content: String(data.content || ''),
        mediaDurationSec: Number(data.mediaDurationSec || 0),
        createdAtMs: toMillis(data.createdAt),
      };
    };

    const unsubSent = onSnapshot(
      qSent,
      (snap) => setSentMsgs(snap.docs.map(mapDoc)),
      (err) => {
        try {
          handleFirestoreError(err, OperationType.LIST, 'direct_messages');
        } catch {
          // Graceful fallback
        }
      }
    );

    const unsubRecv = onSnapshot(
      qRecv,
      (snap) => setRecvMsgs(snap.docs.map(mapDoc)),
      (err) => {
        try {
          handleFirestoreError(err, OperationType.LIST, 'direct_messages');
        } catch {
          // Graceful fallback
        }
      }
    );

    return () => {
      unsubSent();
      unsubRecv();
    };
  }, [rivoUser]);

  // Real-time Firestore Group Conversations (RIVO Families / Groups)
  useEffect(() => {
    if (!rivoUser) return;
    const qComms = query(
      collection(db, 'communities'),
      where('visibility', '==', 'PUBLIC'),
      limit(30)
    );
    const unsub = onSnapshot(
      qComms,
      async (snap) => {
        const list: GroupCommunity[] = snap.docs.map((d) => {
          const data = d.data();
          return {
            id: d.id,
            name: String(data.name || 'Group Chat'),
            tag: String(data.tag || 'GRP'),
            description: String(data.description || ''),
            founderId: String(data.founderId || ''),
            founderName: String(data.founderName || 'Founder'),
            memberCount: Number(data.memberCount || 1),
          };
        });
        setGroups(list);

        // Check membership cleanly so joined/founded groups appear first
        const joined = new Set<string>();
        await Promise.all(
          list.map(async (g) => {
            if (g.founderId === rivoUser.uid) {
              joined.add(g.id);
              return;
            }
            try {
              const membersSnap = await getDocs(
                query(collection(db, 'communities', g.id, 'members'), where('userId', '==', rivoUser.uid), limit(1))
              );
              if (!membersSnap.empty) joined.add(g.id);
            } catch {
              // Skip unreadable member list
            }
          })
        );
        setMyGroupIds(joined);
      },
      (err) => {
        try {
          handleFirestoreError(err, OperationType.LIST, 'communities');
        } catch {
          // Graceful fallback
        }
      }
    );
    return () => unsub();
  }, [rivoUser]);

  // Listen to active group messages when a group conversation is open
  useEffect(() => {
    if (!activeThread || activeThread.kind !== 'GROUP') {
      setGroupMessages([]);
      return;
    }
    const commId = activeThread.community.id;
    const qMsgs = query(
      collection(db, 'communities', commId, 'messages'),
      orderBy('createdAt', 'asc'),
      limit(80)
    );
    const unsub = onSnapshot(
      qMsgs,
      (snap) => {
        setGroupMessages(
          snap.docs
            .map((d) => {
              const data = d.data();
              return {
                id: d.id,
                communityId: commId,
                senderId: String(data.senderId || ''),
                senderName: String(data.senderName || 'Member'),
                content: String(data.content || ''),
                createdAtMs: toMillis(data.createdAt),
              };
            })
            .slice(-MAX_CHAT_MESSAGES)
        );
        markThreadRead(`grp_${commId}`);
      },
      (err) => {
        try {
          handleFirestoreError(err, OperationType.LIST, `communities/${commId}/messages`);
        } catch {
          // Graceful fallback
        }
      }
    );
    return () => unsub();
  }, [activeThread, markThreadRead]);

  // Aggregate Private Conversations with unread counts, last message & timestamp
  const privateConversations = useMemo(() => {
    if (!rivoUser) return [];
    const byPeer = new Map<
      string,
      {
        peerUid: string;
        peerName: string;
        peerAvatar: string;
        peerFrameId: string;
        peerNameColor?: string;
        vipLevel: number;
        userLevel: number;
        charmLevel: number;
        charmTier: 'STAR' | 'CROWN' | 'LEGEND' | 'LEGENDARY';
        lastMessage: string;
        lastTimestampMs: number;
        unreadCount: number;
        messages: DirectMsgDoc[];
      }
    >();

    const allDms = [...sentMsgs, ...recvMsgs, ...roomInviteMsgs];
    const seenIds = new Set<string>();

    for (const m of allDms) {
      if (seenIds.has(m.id)) continue;
      seenIds.add(m.id);
      const peerUid = m.senderId === rivoUser.uid ? m.receiverId : m.senderId;
      if (!peerUid || peerUid === rivoUser.uid) continue;

      const dirUser = userMap.get(peerUid);
      const peerHasActiveVip = hasActiveVip(dirUser);
      const peerEffectiveVip = getEffectiveVipLevel(dirUser);
      const existing = byPeer.get(peerUid) || {
        peerUid,
        peerName:
          dirUser?.username ||
          (m.senderId === peerUid
            ? m.senderName
            : m.roomInvite?.targetName || 'RIVO Member'),
        peerAvatar: dirUser?.avatarUrl || (m.senderId === peerUid ? m.roomInvite?.inviterAvatar || '' : ''),
        peerFrameId: getSafeFrameId(dirUser),
        peerNameColor: peerHasActiveVip ? dirUser?.nameColor : undefined,
        vipLevel: peerEffectiveVip,
        userLevel: Math.max(1, dirUser?.userLevel || 1),
        charmLevel: dirUser?.charmLevel || 1,
        charmTier: dirUser?.charmTier || 'STAR',
        lastMessage: '',
        lastTimestampMs: 0,
        unreadCount: 0,
        messages: [],
      };
      existing.messages.push(m);
      if (m.createdAtMs >= existing.lastTimestampMs) {
        existing.lastTimestampMs = m.createdAtMs;
        const giftCard = parseChatGiftPayload(m.content);
        const parsedEmote = parseEmoteMessage(m.content);
        existing.lastMessage = m.roomInvite
          ? `${m.roomInvite.inviterName} invited you to ${m.roomInvite.roomTitle}`
          : giftCard
            ? `Sent Gift: ${giftCard.quantity}× ${giftCard.giftName} (${giftCard.totalCoins.toLocaleString()} coins)`
            : parsedEmote
              ? `[Emote] ${parsedEmote.emote.name}${parsedEmote.result ? ` · ${parsedEmote.result.value}` : ''}`
              : m.messageType === 'VOICE'
                ? `Voice note · ${m.content}`
                : m.content;
      }
      const lastRead = readMap[`dm_${peerUid}`] || 0;
      if (m.receiverId === rivoUser.uid && m.createdAtMs > lastRead) {
        existing.unreadCount += 1;
      }
      byPeer.set(peerUid, existing);
    }

    return Array.from(byPeer.values())
      .map((conv) => ({
        ...conv,
        messages: conv.messages
          .sort((a, b) => a.createdAtMs - b.createdAtMs)
          .slice(-MAX_CHAT_MESSAGES),
      }))
      .sort((a, b) => b.lastTimestampMs - a.lastTimestampMs);
  }, [rivoUser, sentMsgs, recvMsgs, roomInviteMsgs, userMap, readMap]);

  // Report live unread count upward for Bottom Navigation badge (includes RIVO Official unread)
  const totalUnreadCount = useMemo(
    () =>
      officialUnreadCount +
      privateConversations.reduce((acc, c) => acc + c.unreadCount, 0),
    [officialUnreadCount, privateConversations]
  );

  useEffect(() => {
    onUnreadCountChange?.(totalUnreadCount);
  }, [totalUnreadCount, onUnreadCountChange]);

  // Auto-scroll active chat to bottom
  const activePrivateMessages = useMemo(() => {
    if (!activeThread || activeThread.kind !== 'PRIVATE') return [];
    const found = privateConversations.find((c) => c.peerUid === activeThread.peerUid);
    return found?.messages || [];
  }, [activeThread, privateConversations]);

  useEffect(() => {
    msgEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [activePrivateMessages.length, groupMessages.length, officialMessages.length, activeThread]);

  // Mark open private conversation read when new incoming messages arrive
  useEffect(() => {
    if (activeThread?.kind === 'PRIVATE') {
      markThreadRead(`dm_${activeThread.peerUid}`);
    }
  }, [activeThread, activePrivateMessages.length, markThreadRead]);

  const handleSendPrivateMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rivoUser || !activeThread || activeThread.kind !== 'PRIVATE' || !composerText.trim()) return;
    const text = composerText.trim().slice(0, 1900);
    setComposerText('');
    setError(null);
    const pair = [rivoUser.uid, activeThread.peerUid].sort().join('__');
    try {
      await addDoc(collection(db, 'direct_messages'), {
        threadId: pair,
        senderId: rivoUser.uid,
        receiverId: activeThread.peerUid,
        senderName: rivoUser.username,
        messageType: 'TEXT',
        content: text,
        mediaDurationSec: 0,
        createdAt: serverTimestamp(),
      });
      markThreadRead(`dm_${activeThread.peerUid}`);
      void apiRequest('/api/tasks/record-chat', { method: 'POST' }).catch(() => {});
    } catch (err: any) {
      setError(err.message || 'Could not send message.');
    }
  };

  const handleVoiceNote = async () => {
    if (!rivoUser || !activeThread || activeThread.kind !== 'PRIVATE') return;
    if (!isRecordingVoice) {
      recStartRef.current = Date.now();
      setIsRecordingVoice(true);
      return;
    }
    setIsRecordingVoice(false);
    const dur = Math.max(1, Math.round((Date.now() - recStartRef.current) / 1000));
    const pair = [rivoUser.uid, activeThread.peerUid].sort().join('__');
    try {
      await addDoc(collection(db, 'direct_messages'), {
        threadId: pair,
        senderId: rivoUser.uid,
        receiverId: activeThread.peerUid,
        senderName: rivoUser.username,
        messageType: 'VOICE',
        content: `Voice message (${dur}s)`,
        mediaDurationSec: dur,
        createdAt: serverTimestamp(),
      });
      void apiRequest('/api/tasks/record-chat', { method: 'POST' }).catch(() => {});
    } catch (err: any) {
      setError(err.message || 'Could not send voice note.');
    }
  };

  const handleSendGroupMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rivoUser || !activeThread || activeThread.kind !== 'GROUP' || !composerText.trim()) return;
    const commId = activeThread.community.id;
    const text = composerText.trim().slice(0, 480);
    setComposerText('');
    setError(null);
    try {
      // Ensure user is a member before posting to satisfy Firestore rules cleanly
      if (!myGroupIds.has(commId)) {
        await setDoc(doc(db, 'communities', commId, 'members', rivoUser.uid), {
          userId: rivoUser.uid,
          username: rivoUser.username,
          role: activeThread.community.founderId === rivoUser.uid ? 'FOUNDER' : 'MEMBER',
          joinedAt: serverTimestamp(),
        });
        setMyGroupIds((prev) => new Set(prev).add(commId));
      }
      await addDoc(collection(db, 'communities', commId, 'messages'), {
        communityId: commId,
        senderId: rivoUser.uid,
        senderName: rivoUser.username,
        content: text,
        createdAt: serverTimestamp(),
      });
      markThreadRead(`grp_${commId}`);
      void apiRequest('/api/tasks/record-chat', { method: 'POST' }).catch(() => {});
    } catch (err: any) {
      setError(err.message || 'Could not send group message.');
    }
  };

  const handleSendChatEmote = async (emoteId: string) => {
    if (!rivoUser || !activeThread) return;
    const now = Date.now();
    if (now - lastEmoteSentAt < EMOTE_COOLDOWN_MS) return;
    const emote = getEmoteById(emoteId);
    if (!emote) return;
    setLastEmoteSentAt(now);
    setShowEmotePicker(false);
    setError(null);
    let rollResult = null;
    if (emote.rollKind) {
      const roll = await apiRequest<{ result: any }>('/api/emotes/roll', {
        method: 'POST',
        body: { emoteId: emote.id },
      }).catch(() => ({ result: null }));
      rollResult = roll.result || null;
    }
    const encoded = encodeEmoteMessage(emoteId, rollResult);
    try {
      if (activeThread.kind === 'PRIVATE') {
        const pair = [rivoUser.uid, activeThread.peerUid].sort().join('__');
        await addDoc(collection(db, 'direct_messages'), {
          threadId: pair,
          senderId: rivoUser.uid,
          receiverId: activeThread.peerUid,
          senderName: rivoUser.username,
          messageType: 'TEXT',
          content: encoded,
          mediaDurationSec: 0,
          createdAt: serverTimestamp(),
        });
        markThreadRead(`dm_${activeThread.peerUid}`);
      } else if (activeThread.kind === 'GROUP') {
        const commId = activeThread.community.id;
        if (!myGroupIds.has(commId)) {
          await setDoc(doc(db, 'communities', commId, 'members', rivoUser.uid), {
            userId: rivoUser.uid,
            username: rivoUser.username,
            role: activeThread.community.founderId === rivoUser.uid ? 'FOUNDER' : 'MEMBER',
            joinedAt: serverTimestamp(),
          });
          setMyGroupIds((prev) => new Set(prev).add(commId));
        }
        await addDoc(collection(db, 'communities', commId, 'messages'), {
          communityId: commId,
          senderId: rivoUser.uid,
          senderName: rivoUser.username,
          content: encoded,
          createdAt: serverTimestamp(),
        });
        markThreadRead(`grp_${commId}`);
      }
    } catch (err: any) {
      setError(err.message || 'Could not send emote.');
    }
  };

  const handleCreateGroup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rivoUser || !newGroupName.trim() || creatingGroup) return;
    setCreatingGroup(true);
    setError(null);
    try {
      const cleanName = newGroupName.trim().slice(0, 56);
      const rawTag = (newGroupTag.trim() || cleanName.replace(/\s+/g, '').slice(0, 4)).toUpperCase().slice(0, 10);
      const cleanTag = rawTag.length >= 2 ? rawTag : (rawTag + 'RV').slice(0, 2);
      const cleanDesc = newGroupDesc.trim().slice(0, 260) || 'RIVO Group Conversation';
      const ref = await addDoc(collection(db, 'communities'), {
        name: cleanName,
        tag: cleanTag,
        description: cleanDesc,
        founderId: rivoUser.uid,
        founderName: rivoUser.username,
        memberCount: 1,
        level: 1,
        visibility: 'PUBLIC',
        createdAt: serverTimestamp(),
      });
      await setDoc(doc(db, 'communities', ref.id, 'members', rivoUser.uid), {
        userId: rivoUser.uid,
        username: rivoUser.username,
        role: 'FOUNDER',
        joinedAt: serverTimestamp(),
      });
      const created: GroupCommunity = {
        id: ref.id,
        name: cleanName,
        tag: cleanTag,
        description: cleanDesc,
        founderId: rivoUser.uid,
        founderName: rivoUser.username,
        memberCount: 1,
      };
      setMyGroupIds((prev) => new Set(prev).add(ref.id));
      setShowNewChat(false);
      setNewGroupName('');
      setNewGroupTag('');
      setNewGroupDesc('');
      setActiveThread({ kind: 'GROUP', community: created });
    } catch (err: any) {
      setError(err.message || 'Could not create group chat.');
    } finally {
      setCreatingGroup(false);
    }
  };

  // Filtered Lists
  const queryLower = searchQuery.trim().toLowerCase();
  const visiblePrivate = useMemo(
    () =>
      privateConversations.filter(
        (c) =>
          !queryLower ||
          c.peerName.toLowerCase().includes(queryLower) ||
          c.lastMessage.toLowerCase().includes(queryLower)
      ),
    [privateConversations, queryLower]
  );

  const visibleGroups = useMemo(
    () =>
      groups
        .filter(
          (g) =>
            !queryLower ||
            g.name.toLowerCase().includes(queryLower) ||
            g.tag.toLowerCase().includes(queryLower) ||
            g.description.toLowerCase().includes(queryLower)
        )
        .sort((a, b) => Number(myGroupIds.has(b.id)) - Number(myGroupIds.has(a.id))),
    [groups, queryLower, myGroupIds]
  );

  // ============================================================================
  // ACTIVE CONVERSATION VIEW (RIVO OFFICIAL, PRIVATE, OR GROUP)
  // ============================================================================
  if (activeThread?.kind === 'OFFICIAL') {
    const sortedOfficial = [...officialMessages].sort(
      (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
    );
    return (
      <div className="flex flex-col h-[calc(100dvh-7.5rem)] lg:h-[calc(100dvh-3.5rem)] rounded-2xl bg-[#111A28] border border-[#24364A] overflow-hidden">
        <header className="px-4 py-3 bg-[#0B1220] border-b border-[#24364A] flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setActiveThread(null)}
              aria-label="Back to chats"
              className="min-h-[40px] min-w-[40px] rounded-xl bg-[#111A28] border border-[#24364A] text-[#C7D0DA] hover:text-white flex items-center justify-center shrink-0 cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
            <div className="w-10 h-10 rounded-full bg-gradient-to-br from-[#087FFF] via-[#38B6FF] to-[#F5C451] p-[1.5px] shrink-0">
              <div className="w-full h-full rounded-full bg-[#091224] flex items-center justify-center">
                <BadgeCheck className="w-5 h-5 text-[#38B6FF]" />
              </div>
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <p className="text-sm font-bold text-white truncate">RIVO Official</p>
                <BadgeCheck className="w-4 h-4 text-[#38B6FF] shrink-0" aria-label="Verified" />
                <span className="px-1.5 py-0.5 rounded bg-[#F5C451]/15 border border-[#F5C451]/45 text-[9px] font-bold uppercase text-[#FDE68A]">
                  Verified
                </span>
              </div>
              <p className="text-[11px] text-[#91A1B5]">
                Official payment, VIP &amp; account notifications
              </p>
            </div>
          </div>
        </header>

        <div className="flex-1 overflow-y-auto p-4 space-y-3 scroll-smooth">
          {sortedOfficial.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-center px-6 text-xs text-[#91A1B5] space-y-2">
              <BadgeCheck className="w-8 h-8 text-[#38B6FF]" />
              <p className="text-sm font-semibold text-white">Welcome to RIVO Official</p>
              <p className="max-w-xs">
                Verified updates about your RIVO Coins purchases, VIP memberships, and achievements will appear here.
              </p>
            </div>
          ) : (
            sortedOfficial.map((m, idx) => {
              const prevDate =
                idx > 0 ? formatDateSeparator(sortedOfficial[idx - 1].createdAt) : null;
              const currDate = formatDateSeparator(m.createdAt);
              const showDate = currDate !== prevDate;
              return (
                <React.Fragment key={m.id}>
                  {showDate && (
                    <div className="flex justify-center py-1">
                      <span className="px-3 py-1 rounded-full bg-[#0B1220] border border-[#24364A] text-[10px] font-semibold text-[#91A1B5]">
                        {currDate}
                      </span>
                    </div>
                  )}
                  <div className="flex justify-start">
                    <div className="max-w-[88%] sm:max-w-[440px] rounded-2xl rounded-bl-sm bg-[#0B1426] border border-[#38B6FF]/35 p-3.5 space-y-1.5 shadow-lg">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-bold text-[#38B6FF] inline-flex items-center gap-1.5">
                          <BadgeCheck className="w-3.5 h-3.5 shrink-0" />
                          {(/coin|wallet|reward|recharge/i.test(`${m.title || ''} ${m.body || ''}`) ||
                            m.category === 'COIN_APPROVED' ||
                            m.category === 'PAYMENT_SUBMITTED') && <CoinIcon size="xs" />}
                          <span>{m.title || 'RIVO Official'}</span>
                        </span>
                        <span className="text-[10px] font-mono-num text-[#91A1B5]">
                          {new Date(m.createdAt).toLocaleTimeString([], {
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </span>
                      </div>
                      <p className="text-sm text-[#E8EEF5] leading-relaxed break-words">
                        {m.body}
                      </p>
                    </div>
                  </div>
                </React.Fragment>
              );
            })
          )}
          <div ref={msgEndRef} />
        </div>

        {/* Read-only footer — users cannot reply to RIVO Official */}
        <div className="px-4 py-3 bg-[#0B1220] border-t border-[#24364A] flex items-center justify-center gap-2 text-xs text-[#91A1B5] shrink-0">
          <Lock className="w-3.5 h-3.5 text-[#38B6FF]" />
          <span>RIVO Official is a verified read-only notification channel.</span>
        </div>
      </div>
    );
  }

  if (activeThread) {
    const isPrivate = activeThread.kind === 'PRIVATE';
    const headerTitle = isPrivate ? activeThread.peerName : activeThread.community.name;
    const headerSub = isPrivate
      ? 'Private Conversation'
      : `[${activeThread.community.tag}] · ${activeThread.community.memberCount} members`;

    return (
      <div className="flex flex-col h-[calc(100dvh-7.5rem)] lg:h-[calc(100dvh-3.5rem)] rounded-2xl bg-[#111A28] border border-[#24364A] overflow-hidden">
        {/* Conversation Header */}
        <header className="px-4 py-3 bg-[#0B1220] border-b border-[#24364A] flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setActiveThread(null)}
              aria-label="Back to chats"
              className="min-h-[40px] min-w-[40px] rounded-xl bg-[#111A28] border border-[#24364A] text-[#C7D0DA] hover:text-white flex items-center justify-center shrink-0 cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>

            {isPrivate ? (
              <button
                type="button"
                onClick={() => onOpenUserProfile(activeThread.peerUid)}
                className="flex items-center gap-2.5 min-w-0 text-left group cursor-pointer overflow-visible"
              >
                <RivoAvatar
                  src={activeThread.peerAvatar}
                  name={activeThread.peerName}
                  frameId={activeThread.peerFrameId}
                  size={38}
                  debugLogContext="Chat Header"
                />
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <p className="text-sm font-semibold text-white group-hover:text-[#38B6FF] truncate">
                      {headerTitle}
                    </p>
                  </div>
                  <p className="text-[11px] text-[#91A1B5]">{headerSub}</p>
                </div>
              </button>
            ) : (
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-9 h-9 rounded-full bg-gradient-to-br from-[#087FFF]/30 to-[#38B6FF]/15 border border-[#38B6FF]/50 flex items-center justify-center text-[#38B6FF] shrink-0">
                  <Users className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-white truncate">{headerTitle}</p>
                  <p className="text-[11px] text-[#91A1B5] truncate">{headerSub}</p>
                </div>
              </div>
            )}
          </div>

          {isPrivate && (
            <button
              type="button"
              onClick={() => onOpenUserProfile(activeThread.peerUid)}
              className="min-h-[36px] px-3 rounded-xl bg-[#111A28] border border-[#24364A] hover:border-[#38B6FF] text-xs font-medium text-[#C7D0DA] hover:text-white shrink-0 cursor-pointer"
            >
              Profile
            </button>
          )}
        </header>

        {error && (
          <div className="mx-4 mt-3 px-3 py-2 rounded-xl bg-red-500/15 border border-red-500/35 text-xs text-red-200 flex items-center justify-between">
            <span>{error}</span>
            <button type="button" onClick={() => setError(null)} className="cursor-pointer">
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Message List */}
        <div className="flex-1 overflow-y-auto p-4 space-y-3 scroll-smooth">
          {isPrivate ? (
            activePrivateMessages.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center text-center px-6 text-xs text-[#91A1B5] space-y-2">
                <MessageSquare className="w-7 h-7 text-[#38B6FF]/70" />
                <p>No messages with {activeThread.peerName} yet. Say hello to start the conversation.</p>
              </div>
            ) : (
              activePrivateMessages.map((m) => {
                const mine = m.senderId === rivoUser?.uid;
                if (m.roomInvite) {
                  const inv = m.roomInvite;
                  const isBusy = joiningInviteId === inv.inviteId;
                  return (
                    <div key={m.id} className={`flex ${mine ? 'justify-end' : 'justify-start'}`}>
                      <div className="w-full max-w-[88%] sm:max-w-[320px] rounded-2xl border border-[#9B6BFF]/50 bg-gradient-to-br from-[#23103A] via-[#151833] to-[#0B1220] p-3.5 shadow-[0_10px_28px_rgba(155,107,255,0.22)] space-y-2.5">
                        <div className="flex items-center justify-between gap-2 text-[10px] font-semibold uppercase tracking-wider text-[#F9A8D4]">
                          <span className="inline-flex items-center gap-1.5">
                            <Mic className="w-3.5 h-3.5 text-[#FF6BAA]" />
                            <span>
                              {inv.roomMode === 'VIDEO'
                                ? 'Video Room Invite'
                                : inv.roomType === 'ADVANCED'
                                  ? 'Advanced Room Invite'
                                  : 'Voice Room Invite'}
                            </span>
                          </span>
                          <span className="font-mono-num text-[#91A1B5] normal-case font-normal">
                            {formatTimestamp(m.createdAtMs)}
                          </span>
                        </div>
                        <p className="text-sm font-bold text-white leading-snug">
                          {mine
                            ? `You invited ${inv.targetName} to ${inv.roomTitle}`
                            : `${inv.inviterName} invited you to ${inv.roomTitle}`}
                        </p>
                        <div className="flex items-center justify-between gap-2 text-[11px] text-[#C7D0DA]">
                          <span className="font-mono-num">Code: {inv.roomCode}</span>
                          {inv.isLocked && (
                            <span className="inline-flex items-center gap-1 text-[#FCE3A1]">
                              <Lock className="w-3 h-3" />
                              No PIN needed once
                            </span>
                          )}
                        </div>
                        {onJoinRoomInvite && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={async () => {
                              setJoiningInviteId(inv.inviteId);
                              setError(null);
                              try {
                                await onJoinRoomInvite({
                                  roomId: inv.roomId,
                                  inviteToken: mine ? undefined : inv.inviteToken,
                                });
                              } catch (err: any) {
                                const msg = err?.message || 'Unable to join room.';
                                if (!(err?.isNotFound || err?.status === 404 || /no longer available|not found|closed/i.test(msg))) {
                                  setError(msg);
                                }
                              } finally {
                                setJoiningInviteId(null);
                              }
                            }}
                            className="w-full py-2 rounded-xl bg-gradient-to-r from-[#FF6BAA] to-[#9B6BFF] hover:brightness-110 text-white text-xs font-bold shadow-md disabled:opacity-55 cursor-pointer transition"
                          >
                            {isBusy ? 'Joining...' : 'Join'}
                          </button>
                        )}
                      </div>
                    </div>
                  );
                }
                const giftCard = parseChatGiftPayload(m.content);
                if (giftCard) {
                  return (
                    <div key={m.id} className={`flex ${mine ? 'justify-end' : 'justify-start'}`}>
                      <div className="w-full max-w-[88%] sm:max-w-[320px] rounded-2xl border border-[#F5C451]/55 bg-gradient-to-br from-[#1C1036] via-[#131C32] to-[#0B1220] p-3.5 shadow-[0_10px_28px_rgba(147,51,234,0.22)] space-y-2.5">
                        <div className="flex items-center justify-between gap-2 text-[10px] font-semibold uppercase tracking-wider text-[#FCE3A1]">
                          <span className="inline-flex items-center gap-1">
                            <Gift className="w-3.5 h-3.5 text-[#F5C451]" />
                            <span>RIVO Gift</span>
                          </span>
                          <span className="font-mono-num text-[#91A1B5] normal-case font-normal">
                            {formatTimestamp(m.createdAtMs)}
                          </span>
                        </div>
                        <div className="flex items-center gap-3">
                          <ChatGiftThumb
                            giftId={giftCard.giftId}
                            giftName={giftCard.giftName}
                            giftImageUrl={giftCard.giftImageUrl}
                            giftIconKey={giftCard.giftIconKey}
                            sizeClass="w-14 h-14"
                          />
                          <div className="min-w-0 flex-1 space-y-1">
                            <p className="text-sm font-bold text-white truncate">
                              {giftCard.quantity > 1 ? `${giftCard.quantity}× ` : ''}
                              {giftCard.giftName}
                            </p>
                            <p className="text-[11px] text-[#C7D0DA] truncate">
                              {giftCard.senderName} → {giftCard.receiverName}
                            </p>
                          </div>
                        </div>
                        <div className="flex items-center justify-between gap-2 pt-2 border-t border-white/10 text-[11px]">
                          <span className="text-[#91A1B5] font-medium">Original Price</span>
                          <span className="inline-flex items-center gap-1 font-bold font-mono-num tabular-nums text-white">
                            <CoinIcon size="xs" className="shrink-0" />
                            <span>{giftCard.totalCoins.toLocaleString()}</span>
                          </span>
                        </div>
                        <div className="grid grid-cols-2 gap-2">
                          <div className="min-w-0 rounded-xl bg-white/[0.05] px-2.5 py-1.5 flex items-center gap-1.5">
                            <CoinIcon size="xs" className="shrink-0" />
                            <div className="min-w-0 flex flex-wrap items-baseline gap-x-1 leading-tight">
                              <span className="text-[10px] font-semibold text-[#FCE3A1]/90 whitespace-nowrap">
                                Coin Reward
                              </span>
                              <span className="text-[12px] font-bold font-mono-num tabular-nums text-[#F5C542] whitespace-nowrap">
                                {(giftCard.rivoCoinsAwarded ?? 0) > 0
                                  ? `+${(giftCard.rivoCoinsAwarded ?? 0).toLocaleString()}`
                                  : '0'}
                              </span>
                            </div>
                          </div>
                          <div className="min-w-0 rounded-xl bg-white/[0.05] px-2.5 py-1.5 flex items-center">
                            <div className="min-w-0 flex flex-wrap items-baseline gap-x-1 leading-tight">
                              <span className="text-[10px] font-semibold text-[#E9D5FF]/90 whitespace-nowrap">
                                Charm
                              </span>
                              <span className="text-[12px] font-bold font-mono-num tabular-nums text-[#D8B4FE] whitespace-nowrap">
                                +{(giftCard.charmAwarded ?? 0).toLocaleString()}
                              </span>
                            </div>
                          </div>
                        </div>
                        {giftCard.customMessage && (
                          <p className="text-xs text-purple-100/90 italic border-t border-white/10 pt-2">
                            “{giftCard.customMessage}”
                          </p>
                        )}
                      </div>
                    </div>
                  );
                }
                const parsedEmote = parseEmoteMessage(m.content);
                if (parsedEmote) {
                  return (
                    <div key={m.id} className={`flex ${mine ? 'justify-end' : 'justify-start'}`}>
                      <div className={`space-y-1 flex flex-col ${mine ? 'items-end' : 'items-start'}`}>
                        <ChatEmoteBubble
                          emoteId={parsedEmote.emote.id}
                          result={parsedEmote.result}
                        />
                        <p className="text-[10px] font-mono-num text-[#91A1B5]">
                          {formatTimestamp(m.createdAtMs)}
                        </p>
                      </div>
                    </div>
                  );
                }
                const senderBubbleId = bubbleByUid.get(m.senderId) || null;
                return (
                  <div key={m.id} className={`flex ${mine ? 'justify-end' : 'justify-start'}`}>
                    <div className={`flex flex-col max-w-full ${mine ? 'items-end' : 'items-start'} space-y-1`}>
                      <ChatBubbleMessage
                        bubbleId={senderBubbleId}
                        enabled={showChatBubbles}
                        align={mine ? 'right' : 'left'}
                        maxWidthClass="max-w-[78%]"
                        plainClassName={`rounded-2xl px-3.5 py-2.5 text-sm ${
                          mine
                            ? 'bg-gradient-to-r from-[#087FFF] to-[#2196FF] text-white rounded-br-sm'
                            : 'bg-[#0B1220] border border-[#24364A] text-[#E8EEF5] rounded-bl-sm'
                        }`}
                      >
                        <p className="text-sm break-words [overflow-wrap:anywhere]">{m.content}</p>
                        <p className="text-[10px] font-mono-num opacity-75 mt-1 text-right">
                          {formatTimestamp(m.createdAtMs)}
                        </p>
                      </ChatBubbleMessage>
                    </div>
                  </div>
                );
              })
            )
          ) : groupMessages.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-center px-6 text-xs text-[#91A1B5] space-y-2">
              <Users className="w-7 h-7 text-[#38B6FF]/70" />
              <p>Welcome to {activeThread.community.name}. Send the first group message below.</p>
            </div>
          ) : (
            groupMessages.map((m) => {
              const mine = m.senderId === rivoUser?.uid;
              const parsedEmote = parseEmoteMessage(m.content);
              if (parsedEmote) {
                return (
                  <div key={m.id} className={`flex ${mine ? 'justify-end' : 'justify-start'}`}>
                    <div className={`space-y-1 flex flex-col ${mine ? 'items-end' : 'items-start'}`}>
                      {!mine && (
                        <button
                          type="button"
                          onClick={() => onOpenUserProfile(m.senderId)}
                          className="text-[11px] font-semibold text-[#38B6FF] hover:text-white cursor-pointer"
                        >
                          {m.senderName}
                        </button>
                      )}
                      <ChatEmoteBubble
                        emoteId={parsedEmote.emote.id}
                        result={parsedEmote.result}
                      />
                      <p className="text-[10px] font-mono-num text-[#91A1B5]">
                        {formatTimestamp(m.createdAtMs)}
                      </p>
                    </div>
                  </div>
                );
              }
              const senderBubbleId = bubbleByUid.get(m.senderId) || null;
              return (
                <div key={m.id} className={`flex ${mine ? 'justify-end' : 'justify-start'}`}>
                  <div className={`flex flex-col max-w-full ${mine ? 'items-end' : 'items-start'} space-y-1`}>
                    {!mine && (
                      <button
                        type="button"
                        onClick={() => onOpenUserProfile(m.senderId)}
                        className="text-[11px] font-semibold text-[#38B6FF] hover:text-white cursor-pointer px-1"
                      >
                        {m.senderName}
                      </button>
                    )}
                    <ChatBubbleMessage
                      bubbleId={senderBubbleId}
                      enabled={showChatBubbles}
                      align={mine ? 'right' : 'left'}
                      maxWidthClass="max-w-[78%]"
                      plainClassName={`rounded-2xl px-3.5 py-2.5 text-sm ${
                        mine
                          ? 'bg-gradient-to-r from-[#087FFF] to-[#2196FF] text-white rounded-br-sm'
                          : 'bg-[#0B1220] border border-[#24364A] text-[#E8EEF5] rounded-bl-sm'
                      }`}
                    >
                      <p className="text-sm break-words [overflow-wrap:anywhere]">{m.content}</p>
                      <p className="text-[10px] font-mono-num opacity-75 mt-1 text-right">
                        {formatTimestamp(m.createdAtMs)}
                      </p>
                    </ChatBubbleMessage>
                  </div>
                </div>
              );
            })
          )}
          <div ref={msgEndRef} />
        </div>

        {/* Unified Transparent 14-Emote Bottom Sheet for Private & Group Chats */}
        <EmotePickerPanel
          open={showEmotePicker}
          cooldownUntilMs={lastEmoteSentAt + EMOTE_COOLDOWN_MS}
          onSelectEmote={(emote) => void handleSendChatEmote(emote.id)}
          onClose={() => setShowEmotePicker(false)}
        />

        {/* Composer */}
        <form
          onSubmit={isPrivate ? handleSendPrivateMessage : handleSendGroupMessage}
          className="px-2.5 sm:px-3 pt-2.5 pb-[max(0.65rem,env(safe-area-inset-bottom))] bg-[#0B1220] border-t border-[#24364A] flex items-center gap-1.5 sm:gap-2 shrink-0"
        >
          {isPrivate && (
            <>
              <button
                type="button"
                onClick={() => void handleVoiceNote()}
                aria-label={isRecordingVoice ? 'Stop and send voice note' : 'Record voice note'}
                className={`min-h-[42px] min-w-[42px] sm:min-h-[44px] sm:min-w-[44px] rounded-xl border flex items-center justify-center shrink-0 cursor-pointer ${
                  isRecordingVoice
                    ? 'bg-red-500/20 border-red-400 text-red-200'
                    : 'bg-[#111A28] border-[#24364A] text-[#C7D0DA] hover:text-white'
                }`}
              >
                <Mic className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setShowGiftSheet(true)}
                aria-label="Send gift in private chat"
                title="Send RIVO Gift"
                className="min-h-[42px] min-w-[42px] sm:min-h-[44px] sm:min-w-[44px] rounded-xl bg-gradient-to-br from-[#F5C451] via-[#E5A72B] to-[#C27803] text-[#140921] border border-[#FCE3A1]/70 flex items-center justify-center shrink-0 shadow-[0_0_14px_rgba(245,196,81,0.32)] hover:brightness-110 active:scale-95 transition cursor-pointer"
              >
                <Gift className="w-4 h-4" />
              </button>
            </>
          )}
          <EmoteTriggerButton
            cooldownUntilMs={lastEmoteSentAt + EMOTE_COOLDOWN_MS}
            active={showEmotePicker}
            onClick={() => setShowEmotePicker((p) => !p)}
            size={42}
            title="Emotes"
          />
          <input
            type="text"
            value={composerText}
            onChange={(e) => setComposerText(e.target.value)}
            placeholder={
              isPrivate ? `Message ${activeThread.peerName}...` : `Message ${activeThread.community.name}...`
            }
            className="flex-1 min-w-0 h-11 px-3 sm:px-4 rounded-xl bg-[#111A28] border border-[#24364A] text-sm text-white placeholder:text-[#91A1B5]/70 focus:outline-none focus:border-[#087FFF]"
          />
          <button
            type="submit"
            disabled={!composerText.trim()}
            aria-label="Send message"
            className="min-h-[42px] min-w-[42px] sm:min-h-[44px] sm:min-w-[44px] rounded-xl rivo-electric-gradient text-white flex items-center justify-center disabled:opacity-40 shrink-0 cursor-pointer"
          >
            <Send className="w-4 h-4" />
          </button>
        </form>

        {/* SHARED LUXURY GIFT STORE BOTTOM SHEET FOR PRIVATE CHAT */}
        {isPrivate && (
          <RivoGiftStoreSheet
            open={showGiftSheet}
            onClose={() => setShowGiftSheet(false)}
            walletBalance={wallet?.balance ?? 0}
            onWalletUpdate={() => {
              void refreshAccount();
            }}
            onOpenRecharge={() => {
              setShowGiftSheet(false);
              onOpenWallet?.();
            }}
            roomId={null}
            lockedRecipient={{
              uid: activeThread.peerUid,
              username: activeThread.peerName,
              avatarUrl: activeThread.peerAvatar,
            }}
            onGiftSent={async (sent) => {
              void refreshAccount();
              onTriggerGiftVisual?.({
                id: sent.transactionId || `${sent.gift.id}_${Date.now()}`,
                gift: sent.gift,
                isCinematic:
                  sent.animationTier === 'FULLSCREEN_CINEMATIC' ||
                  sent.animationTier === 'SERVER_EPIC' ||
                  sent.animationTier === 'CINEMATIC',
                animationTier: sent.animationTier,
                senderName: rivoUser?.username,
                receiverName: activeThread.peerName,
                recipientMode: sent.recipientMode,
                quantity: sent.quantity,
                charmAwarded: sent.charmAwarded,
                rivoCoinsAwarded: sent.rivoCoinsAwarded,
              });
              if (rivoUser) {
                const pair = [rivoUser.uid, activeThread.peerUid].sort().join('__');
                const payload: PrivateChatGiftCardData = {
                  giftId: sent.gift.id,
                  giftName: sent.gift.name,
                  giftImageUrl: sent.gift.imageUrl || null,
                  giftIconKey: sent.gift.iconKey,
                  quantity: sent.quantity,
                  totalCoins: sent.totalCoins,
                  charmAwarded: sent.charmAwarded,
                  rivoCoinsAwarded: sent.rivoCoinsAwarded,
                  senderName: rivoUser.username,
                  receiverName: activeThread.peerName,
                  customMessage: sent.customMessage || null,
                };
                try {
                  await addDoc(collection(db, 'direct_messages'), {
                    threadId: pair,
                    senderId: rivoUser.uid,
                    receiverId: activeThread.peerUid,
                    senderName: rivoUser.username,
                    messageType: 'TEXT',
                    content: `${CHAT_GIFT_PREFIX}${JSON.stringify(payload)}${CHAT_GIFT_SUFFIX}`,
                    mediaDurationSec: 0,
                    createdAt: serverTimestamp(),
                  });
                } catch {
                  // Gift transaction is already verified server-side
                }
              }
            }}
          />
        )}
      </div>
    );
  }

  // ============================================================================
  // CHATS INBOX VIEW (PRIVATE + GROUP CONVERSATIONS)
  // ============================================================================
  return (
    <div className="space-y-5 pb-24 lg:pb-12">
      {/* Header */}
      <header className="flex items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold text-white">Chats</h1>
          <p className="text-xs text-[#91A1B5]">
            Private messages and RIVO group conversations
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            setNewChatMode('PRIVATE');
            setNewChatSearch('');
            setShowNewChat(true);
          }}
          className="min-h-[42px] px-4 rounded-xl rivo-electric-gradient hover:brightness-110 text-white text-xs font-semibold inline-flex items-center gap-1.5 shadow-lg shadow-[#087FFF]/25 cursor-pointer whitespace-nowrap"
        >
          <Plus className="w-4 h-4" />
          <span>New Chat</span>
        </button>
      </header>

      {/* Search & Filter Tabs */}
      <div className="space-y-3">
        <div className="relative">
          <Search className="w-4 h-4 text-[#91A1B5] absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search private chats, groups, or messages..."
            className="w-full h-11 pl-11 pr-4 rounded-xl bg-[#111A28] border border-[#24364A] text-sm text-white placeholder:text-[#91A1B5]/70 focus:outline-none focus:border-[#087FFF]"
          />
        </div>

        <div className="flex items-center gap-1.5 p-1 rounded-xl bg-[#111A28] border border-[#24364A] w-fit">
          {(
            [
              { id: 'ALL', label: `All (${visiblePrivate.length + visibleGroups.length})` },
              { id: 'PRIVATE', label: `Private (${visiblePrivate.length})` },
              { id: 'GROUPS', label: `Groups (${visibleGroups.length})` },
            ] as { id: ChatFilter; label: string }[]
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setFilter(t.id)}
              className={`min-h-[36px] px-3.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                filter === t.id
                  ? 'bg-[#087FFF] text-white shadow-sm'
                  : 'text-[#C7D0DA] hover:text-white'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {error && (
        <div className="p-3.5 rounded-xl bg-red-500/15 border border-red-500/35 text-xs text-red-200 flex items-center justify-between">
          <span>{error}</span>
          <button type="button" onClick={() => setError(null)} className="cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* PINNED VERIFIED RIVO OFFICIAL CHANNEL */}
      {(() => {
        const latestOfficial =
          officialMessages.length > 0
            ? [...officialMessages].sort(
                (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
              )[0]
            : null;
        return (
          <section>
            <button
              type="button"
              onClick={() => {
                setActiveThread({ kind: 'OFFICIAL' });
                if (officialUnreadCount > 0) {
                  setOfficialUnreadCount(0);
                  setOfficialMessages((prev) => prev.map((m) => ({ ...m, read: true })));
                  void markOfficialMessagesAsRead().catch(() => {});
                }
              }}
              className="w-full rounded-2xl bg-gradient-to-r from-[#10203B] via-[#111A28] to-[#131C30] border border-[#38B6FF]/45 hover:border-[#38B6FF] px-4 py-3.5 transition-colors flex items-center gap-3.5 text-left cursor-pointer shadow-[0_8px_24px_rgba(8,127,255,0.12)]"
            >
              <div className="w-12 h-12 rounded-full bg-gradient-to-br from-[#087FFF] via-[#38B6FF] to-[#F5C451] p-[2px] shrink-0">
                <div className="w-full h-full rounded-full bg-[#091224] flex items-center justify-center">
                  <BadgeCheck className="w-6 h-6 text-[#38B6FF]" />
                </div>
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span className="text-sm font-bold text-white truncate">RIVO Official</span>
                    <BadgeCheck className="w-4 h-4 text-[#38B6FF] shrink-0" />
                    <span className="px-1.5 py-0.5 rounded bg-[#F5C451]/15 border border-[#F5C451]/45 text-[9px] font-bold uppercase text-[#FDE68A] shrink-0">
                      Official
                    </span>
                  </div>
                  <span className="text-[11px] font-mono-num text-[#91A1B5] shrink-0">
                    {latestOfficial ? formatTimestamp(new Date(latestOfficial.createdAt).getTime()) : ''}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2 mt-1">
                  <p className="text-xs text-[#C7D0DA] truncate">
                    {latestOfficial
                      ? latestOfficial.body
                      : 'Payment confirmations, VIP updates & official RIVO notices'}
                  </p>
                  {officialUnreadCount > 0 && (
                    <span className="min-w-[20px] h-5 px-1.5 rounded-full bg-[#087FFF] text-white text-[10px] font-bold font-mono-num flex items-center justify-center shrink-0">
                      {officialUnreadCount > 99 ? '99+' : officialUnreadCount}
                    </span>
                  )}
                </div>
              </div>
            </button>
          </section>
        );
      })()}

      {/* Private Conversations Section */}
      {(filter === 'ALL' || filter === 'PRIVATE') && (
        <section className="space-y-2.5">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-[#C7D0DA]">Private Conversations</h2>
            <span className="text-xs font-mono-num text-[#91A1B5]">
              {visiblePrivate.length} active
            </span>
          </div>

          {visiblePrivate.length === 0 ? (
            <div className="rounded-2xl bg-[#111A28] border border-[#24364A] p-7 text-center space-y-3">
              <MessageSquare className="w-7 h-7 text-[#38B6FF] mx-auto" />
              <div className="space-y-1">
                <p className="text-sm font-semibold text-white">No private conversations yet</p>
                <p className="text-xs text-[#91A1B5]">
                  Start a direct chat with any RIVO friend using New Chat above.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setNewChatMode('PRIVATE');
                  setShowNewChat(true);
                }}
                className="min-h-[40px] px-4 rounded-xl bg-[#087FFF]/15 border border-[#087FFF]/40 text-xs font-semibold text-[#38B6FF] hover:bg-[#087FFF]/25 cursor-pointer"
              >
                Start a Conversation
              </button>
            </div>
          ) : (
            <div className="rounded-2xl bg-[#111A28] border border-[#24364A] divide-y divide-[#24364A]/70 overflow-visible">
              {visiblePrivate.map((conv) => (
                <button
                  key={conv.peerUid}
                  type="button"
                  onClick={() => {
                    markThreadRead(`dm_${conv.peerUid}`);
                    setActiveThread({
                      kind: 'PRIVATE',
                      peerUid: conv.peerUid,
                      peerName: conv.peerName,
                      peerAvatar: conv.peerAvatar,
                      peerFrameId: conv.peerFrameId,
                    });
                  }}
                  className="w-full px-4 py-3.5 first:rounded-t-2xl last:rounded-b-2xl hover:bg-[#162235] transition-colors flex items-center gap-3.5 text-left cursor-pointer overflow-visible"
                >
                  <div
                    role="button"
                    tabIndex={0}
                    onClick={(e) => {
                      e.stopPropagation();
                      onOpenUserProfile(conv.peerUid);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.stopPropagation();
                        onOpenUserProfile(conv.peerUid);
                      }
                    }}
                    className="shrink-0 overflow-visible"
                  >
                    <RivoAvatar
                      src={conv.peerAvatar}
                      name={conv.peerName}
                      frameId={conv.peerFrameId}
                      size={46}
                      debugLogContext="Chat List"
                    />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 min-w-0 overflow-visible">
                        <p className="text-sm font-semibold text-white truncate">
                          <RivoUsername
                            name={conv.peerName}
                            nameColor={conv.vipLevel > 0 ? conv.peerNameColor : undefined}
                            vipLevel={conv.vipLevel}
                            vipActive={conv.vipLevel > 0}
                          />
                        </p>
                        {conv.vipLevel > 0 && <RivoVipBadge level={conv.vipLevel} size="xs" />}
                        <RivoCharmBadge batch={conv.charmLevel} tier={conv.charmTier} size="xs" />
                      </div>
                      <span className="text-[11px] font-mono-num text-[#91A1B5] shrink-0">
                        {formatTimestamp(conv.lastTimestampMs)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2 mt-1">
                      <p className="text-xs text-[#91A1B5] truncate">{conv.lastMessage}</p>
                      {conv.unreadCount > 0 && (
                        <span className="min-w-[20px] h-5 px-1.5 rounded-full bg-[#087FFF] text-white text-[10px] font-bold font-mono-num flex items-center justify-center shrink-0">
                          {conv.unreadCount > 99 ? '99+' : conv.unreadCount}
                        </span>
                      )}
                    </div>
                  </div>
                </button>
              ))}
            </div>
          )}
        </section>
      )}

      {/* Group Conversations Section */}
      {(filter === 'ALL' || filter === 'GROUPS') && (
        <section className="space-y-2.5">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-[#C7D0DA]">Group Conversations</h2>
            <button
              type="button"
              onClick={() => {
                setNewChatMode('GROUP');
                setShowNewChat(true);
              }}
              className="text-xs font-medium text-[#38B6FF] hover:text-white cursor-pointer"
            >
              + Create Group
            </button>
          </div>

          {visibleGroups.length === 0 ? (
            <div className="rounded-2xl bg-[#111A28] border border-[#24364A] p-7 text-center space-y-2">
              <Users className="w-7 h-7 text-[#C7D0DA] mx-auto" />
              <p className="text-sm font-semibold text-white">No group conversations yet</p>
              <p className="text-xs text-[#91A1B5]">
                Create a RIVO group chat or join a Family community to message together.
              </p>
            </div>
          ) : (
            <div className="rounded-2xl bg-[#111A28] border border-[#24364A] divide-y divide-[#24364A]/70 overflow-hidden">
              {visibleGroups.map((g) => (
                <button
                  key={g.id}
                  type="button"
                  onClick={() => setActiveThread({ kind: 'GROUP', community: g })}
                  className="w-full px-4 py-3.5 hover:bg-[#162235] transition-colors flex items-center gap-3.5 text-left cursor-pointer"
                >
                  <div className="w-11 h-11 rounded-full bg-gradient-to-br from-[#087FFF]/25 to-[#38B6FF]/10 border border-[#38B6FF]/45 flex items-center justify-center text-[#38B6FF] shrink-0">
                    <Users className="w-5 h-5" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-sm font-semibold text-white truncate">
                        [{g.tag}] {g.name}
                      </p>
                      <span className="text-[11px] font-mono-num text-[#38B6FF] shrink-0">
                        {myGroupIds.has(g.id) ? 'Joined' : `${g.memberCount} members`}
                      </span>
                    </div>
                    <p className="text-xs text-[#91A1B5] truncate mt-0.5">
                      {g.description || `Founded by ${g.founderName}`}
                    </p>
                  </div>
                </button>
              ))}
            </div>
          )}
        </section>
      )}

      {/* NEW CHAT / NEW GROUP MODAL */}
      {showNewChat && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setShowNewChat(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-t-3xl sm:rounded-2xl bg-[#111A28] border border-[#24364A] p-5 space-y-4 max-h-[82vh] flex flex-col"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display text-base font-bold text-white">Start New Chat</h3>
              <button
                type="button"
                onClick={() => setShowNewChat(false)}
                className="text-[#91A1B5] hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2 p-1 rounded-xl bg-[#070A10] border border-[#24364A]">
              <button
                type="button"
                onClick={() => setNewChatMode('PRIVATE')}
                className={`min-h-[38px] rounded-lg text-xs font-semibold cursor-pointer ${
                  newChatMode === 'PRIVATE' ? 'bg-[#087FFF] text-white' : 'text-[#91A1B5]'
                }`}
              >
                Private Chat
              </button>
              <button
                type="button"
                onClick={() => setNewChatMode('GROUP')}
                className={`min-h-[38px] rounded-lg text-xs font-semibold cursor-pointer ${
                  newChatMode === 'GROUP' ? 'bg-[#087FFF] text-white' : 'text-[#91A1B5]'
                }`}
              >
                New Group
              </button>
            </div>

            {newChatMode === 'PRIVATE' ? (
              <div className="space-y-3 overflow-y-auto flex-1">
                <div className="relative">
                  <Search className="w-4 h-4 text-[#91A1B5] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="search"
                    value={newChatSearch}
                    onChange={(e) => setNewChatSearch(e.target.value)}
                    placeholder="Search RIVO users by name or ID..."
                    className="w-full h-10 pl-10 pr-3 rounded-xl bg-[#070A10] border border-[#24364A] text-xs text-white focus:outline-none focus:border-[#087FFF]"
                  />
                </div>

                <div className="space-y-1.5 max-h-72 overflow-y-auto">
                  {directory
                    .filter(
                      (u) =>
                        !newChatSearch.trim() ||
                        u.username.toLowerCase().includes(newChatSearch.toLowerCase()) ||
                        u.rivoId.toLowerCase().includes(newChatSearch.toLowerCase())
                    )
                    .map((u) => (
                      <button
                        key={u.uid}
                        type="button"
                        onClick={() => {
                          setShowNewChat(false);
                          markThreadRead(`dm_${u.uid}`);
                          setActiveThread({
                            kind: 'PRIVATE',
                            peerUid: u.uid,
                            peerName: u.username,
                            peerAvatar: u.avatarUrl,
                            peerFrameId: u.frameId,
                          });
                        }}
                        className="w-full p-2.5 rounded-xl hover:bg-[#162235] flex items-center gap-3 text-left cursor-pointer"
                      >
                        <RivoAvatar
                          src={u.avatarUrl}
                          name={u.username}
                          frameId={u.frameId}
                          vipLevel={u.vipLevel}
                          size="sm"
                          debugLogContext="Chat Search"
                        />
                        <div className="min-w-0 flex-1">
                          <p className="text-sm font-medium text-white truncate">{u.username}</p>
                          <p className="text-[11px] font-mono-num text-[#91A1B5]">{u.rivoId}</p>
                        </div>
                        <span className="text-xs font-semibold text-[#38B6FF]">Chat</span>
                      </button>
                    ))}
                  {directory.length === 0 && (
                    <p className="text-xs text-[#91A1B5] text-center py-6">
                      Other verified RIVO accounts will appear here when available.
                    </p>
                  )}
                </div>
              </div>
            ) : (
              <form onSubmit={handleCreateGroup} className="space-y-3">
                <input
                  type="text"
                  required
                  minLength={2}
                  maxLength={56}
                  value={newGroupName}
                  onChange={(e) => setNewGroupName(e.target.value)}
                  placeholder="Group Name (e.g. Midnight Lounge Squad)"
                  className="w-full h-11 px-3.5 rounded-xl bg-[#070A10] border border-[#24364A] text-sm text-white"
                />
                <input
                  type="text"
                  required
                  minLength={2}
                  maxLength={10}
                  value={newGroupTag}
                  onChange={(e) => setNewGroupTag(e.target.value)}
                  placeholder="Short Tag (e.g. VIP, RIVO)"
                  className="w-full h-11 px-3.5 rounded-xl bg-[#070A10] border border-[#24364A] text-sm text-white uppercase"
                />
                <textarea
                  rows={2}
                  maxLength={260}
                  value={newGroupDesc}
                  onChange={(e) => setNewGroupDesc(e.target.value)}
                  placeholder="Group topic or description..."
                  className="w-full p-3 rounded-xl bg-[#070A10] border border-[#24364A] text-sm text-white"
                />
                <button
                  type="submit"
                  disabled={creatingGroup || !newGroupName.trim()}
                  className="w-full min-h-[44px] rounded-xl rivo-electric-gradient text-sm font-semibold text-white disabled:opacity-50 cursor-pointer"
                >
                  {creatingGroup ? 'Creating Group...' : 'Create Group Conversation'}
                </button>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
