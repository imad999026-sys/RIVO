import React, { useCallback, useEffect, useState } from 'react';
import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  where,
} from 'firebase/firestore';
import {
  ArrowLeft,
  Check,
  Gamepad2,
  MessageSquare,
  Mic,
  RefreshCw,
  UserPlus,
  Users,
} from 'lucide-react';
import { apiRequest } from '../lib/api';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { useAuth } from '../context/AuthContext';
import { RivoAvatar } from './RivoBrand';
import { RivoCharmBadge, RivoVipBadge } from './RivoBadges';
import type { GameType, OnlineFriendEntry } from '../types/rivo';

type ActiveTab = 'ONLINE_FRIEND' | 'FAMILY';

interface OnlineFriendsPayload {
  onlineUsers: OnlineFriendEntry[];
  totalOnline: number;
  directoryMap: Record<string, OnlineFriendEntry>;
  refreshedAt: string;
}

interface FamilyMemberCard extends OnlineFriendEntry {
  familyName: string;
  familyTag: string;
  familyRole: string;
}

export function OnlineFriendsScreen({
  onBack,
  onOpenUserProfile,
  onStartChat,
  onOpenRoom,
  onLaunchGame,
  onOpenDiscoverFamilies,
}: {
  onBack: () => void;
  onOpenUserProfile: (uid: string) => void;
  onStartChat: (peer: { uid: string; username: string }) => void;
  onOpenRoom: (roomId: string) => void;
  onLaunchGame: (game: GameType) => void;
  onOpenDiscoverFamilies: () => void;
}) {
  const { rivoUser } = useAuth();
  const [tab, setTab] = useState<ActiveTab>('ONLINE_FRIEND');
  const [onlineUsers, setOnlineUsers] = useState<OnlineFriendEntry[]>([]);
  const [directoryMap, setDirectoryMap] = useState<Record<string, OnlineFriendEntry>>({});
  const [familyMembers, setFamilyMembers] = useState<FamilyMemberCard[]>([]);
  const [followingIds, setFollowingIds] = useState<Set<string>>(new Set());
  const [followBusyUid, setFollowBusyUid] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadOnlineFeed = useCallback(
    async (isManualRefresh = false) => {
      if (!rivoUser?.uid) {
        setLoading(false);
        return;
      }
      if (isManualRefresh) setRefreshing(true);
      setError(null);
      try {
        const res = await apiRequest<OnlineFriendsPayload>('/api/online-friends?includeAll=1', {
          suppressDebugLogOn404: true,
        });
        setOnlineUsers(res.onlineUsers);
        setDirectoryMap(res.directoryMap || {});
      } catch (err: any) {
        if (err?.isNotFound || err?.status === 404 || err?.isEndpointMissing) {
          setOnlineUsers([]);
          setError(null);
        } else {
          setError(err.message || 'Could not load online friends.');
        }
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [rivoUser?.uid]
  );

  useEffect(() => {
    if (!rivoUser?.uid) return;
    void loadOnlineFeed(false);
  }, [rivoUser?.uid, loadOnlineFeed]);

  // Real-time Firestore follows listener so Follow button reflects live truth
  useEffect(() => {
    if (!rivoUser) return;
    const qFollows = query(
      collection(db, 'follows'),
      where('followerId', '==', rivoUser.uid),
      limit(200)
    );
    const unsub = onSnapshot(
      qFollows,
      (snap) => {
        const set = new Set<string>();
        for (const d of snap.docs) {
          const followingId = String(d.data().followingId || '');
          if (followingId) set.add(followingId);
        }
        setFollowingIds(set);
      },
      (err) => {
        try {
          handleFirestoreError(err, OperationType.LIST, 'follows');
        } catch {
          // Graceful fallback
        }
      }
    );
    return () => unsub();
  }, [rivoUser]);

  // Load real Family members from Firestore communities the user participates in
  const loadFamilyMembers = useCallback(async () => {
    if (!rivoUser) return;
    try {
      const commsSnap = await getDocs(
        query(collection(db, 'communities'), where('visibility', '==', 'PUBLIC'), limit(25))
      );
      const collected: FamilyMemberCard[] = [];
      const seen = new Set<string>();

      await Promise.all(
        commsSnap.docs.map(async (cDoc) => {
          const cData = cDoc.data();
          const familyName = String(cData.name || 'RIVO Family');
          const familyTag = String(cData.tag || 'FAM');
          const membersSnap = await getDocs(
            query(collection(db, 'communities', cDoc.id, 'members'), limit(40))
          );
          const isMemberOrFounder =
            cData.founderId === rivoUser.uid ||
            membersSnap.docs.some((m) => m.data().userId === rivoUser.uid);
          if (!isMemberOrFounder) return;

          for (const mDoc of membersSnap.docs) {
            const mData = mDoc.data();
            const uid = String(mData.userId || '');
            if (!uid || uid === rivoUser.uid || seen.has(uid)) continue;
            seen.add(uid);
            const liveInfo = directoryMap[uid];
            if (!liveInfo || !liveInfo.isOnline) continue;
            collected.push({
              ...liveInfo,
              familyName,
              familyTag,
              familyRole: String(mData.role || 'MEMBER'),
            });
          }
        })
      );

      setFamilyMembers(collected);
    } catch {
      // Keep graceful empty list if Firestore unavailable
    }
  }, [rivoUser, directoryMap]);

  useEffect(() => {
    void loadFamilyMembers();
  }, [loadFamilyMembers]);

  const handleToggleFollow = async (target: OnlineFriendEntry) => {
    if (!rivoUser || followBusyUid) return;
    setFollowBusyUid(target.uid);
    const followId = `fl_${rivoUser.uid}_${target.uid}`;
    const alreadyFollowing = followingIds.has(target.uid);
    try {
      if (alreadyFollowing) {
        await deleteDoc(doc(db, 'follows', followId));
      } else {
        await setDoc(doc(db, 'follows', followId), {
          followerId: rivoUser.uid,
          followingId: target.uid,
          createdAt: serverTimestamp(),
        });
      }
    } catch (err: any) {
      setError(err.message || 'Could not update follow status.');
    } finally {
      setFollowBusyUid(null);
    }
  };

  const renderUserRow = (user: OnlineFriendEntry, familySubtitle?: string) => {
    const isFollowing = followingIds.has(user.uid);
    const isBusy = followBusyUid === user.uid;
    return (
      <div
        key={user.uid}
        className="rounded-2xl bg-[#111A28] border border-[#24364A] hover:border-[#38B6FF]/45 p-4 flex items-center justify-between gap-3 transition-colors"
      >
        <div className="flex items-center gap-3.5 min-w-0 flex-1">
          <button
            type="button"
            onClick={() => onOpenUserProfile(user.uid)}
            className="relative shrink-0 cursor-pointer"
          >
            <RivoAvatar
              src={user.avatarUrl}
              name={user.username}
              frameId={user.frameId}
              vipLevel={user.vipLevel}
              size="md"
            />
            <span
              title="Online now"
              className="absolute bottom-0 right-0 w-3 h-3 rounded-full bg-[#38B6FF] ring-2 ring-[#111A28]"
            />
          </button>

          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex items-center gap-1.5 flex-wrap overflow-visible">
              <button
                type="button"
                onClick={() => onOpenUserProfile(user.uid)}
                className="text-sm font-semibold text-white hover:text-[#38B6FF] transition-colors truncate max-w-[150px] cursor-pointer"
              >
                {user.username}
              </button>
              {user.vipLevel > 0 && <RivoVipBadge level={user.vipLevel} size="xs" />}
              <RivoCharmBadge batch={user.charmLevel} tier={user.charmTier} size="xs" />
            </div>

            <div className="flex items-center gap-2 text-xs text-[#91A1B5] flex-wrap">
              {user.activity.type === 'VOICE_ROOM' && user.activity.roomId ? (
                <button
                  type="button"
                  onClick={() => onOpenRoom(user.activity.roomId!)}
                  className="inline-flex items-center gap-1 text-[#38B6FF] hover:text-white font-medium cursor-pointer truncate max-w-[220px]"
                >
                  <Mic className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">{user.activity.label}</span>
                </button>
              ) : user.activity.type === 'GAMING' && user.activity.gameType ? (
                <button
                  type="button"
                  onClick={() => onLaunchGame(user.activity.gameType!)}
                  className="inline-flex items-center gap-1 text-[#38B6FF] hover:text-white font-medium cursor-pointer truncate max-w-[220px]"
                >
                  <Gamepad2 className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">{user.activity.label}</span>
                </button>
              ) : (
                <span className="truncate">{user.activity.label}</span>
              )}
              {familySubtitle && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="text-[#C7D0DA]">{familySubtitle}</span>
                </>
              )}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => onStartChat({ uid: user.uid, username: user.username })}
            aria-label={`Message ${user.username}`}
            className="min-h-[38px] min-w-[38px] rounded-xl bg-[#070A10] border border-[#24364A] hover:border-[#38B6FF] text-[#C7D0DA] hover:text-white flex items-center justify-center cursor-pointer"
          >
            <MessageSquare className="w-4 h-4" />
          </button>

          <button
            type="button"
            disabled={isBusy}
            onClick={() => void handleToggleFollow(user)}
            className={`min-h-[38px] px-3.5 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 transition-colors disabled:opacity-50 cursor-pointer whitespace-nowrap ${
              isFollowing
                ? 'bg-[#070A10] border border-[#24364A] text-[#C7D0DA] hover:border-red-400/50 hover:text-red-200'
                : 'rivo-electric-gradient text-white shadow-md shadow-[#087FFF]/25 hover:brightness-110'
            }`}
          >
            {isFollowing ? (
              <>
                <Check className="w-3.5 h-3.5" />
                <span>Following</span>
              </>
            ) : (
              <>
                <UserPlus className="w-3.5 h-3.5" />
                <span>Follow</span>
              </>
            )}
          </button>
        </div>
      </div>
    );
  };

  const activeList = tab === 'ONLINE_FRIEND' ? onlineUsers : familyMembers;

  return (
    <div className="space-y-5 pb-24 lg:pb-12">
      {/* Top Bar */}
      <header className="flex items-center justify-between gap-3 pb-4 border-b border-[#24364A]">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onBack}
            aria-label="Back to Home"
            className="min-h-[42px] min-w-[42px] rounded-xl bg-[#111A28] border border-[#24364A] text-[#C7D0DA] hover:text-white flex items-center justify-center shrink-0 cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <div className="min-w-0">
            <h1 className="font-display text-xl sm:text-2xl font-bold text-white truncate">
              Online Friend
            </h1>
            <p className="text-xs text-[#91A1B5]">
              {onlineUsers.length} active right now on RIVO
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => {
            void loadOnlineFeed(true);
            void loadFamilyMembers();
          }}
          aria-label="Refresh online friends"
          className="min-h-[42px] px-3.5 rounded-xl bg-[#111A28] border border-[#24364A] hover:border-[#38B6FF] text-xs font-semibold text-[#C7D0DA] hover:text-white inline-flex items-center gap-1.5 cursor-pointer shrink-0"
        >
          <RefreshCw className={`w-4 h-4 ${refreshing ? 'animate-spin text-[#38B6FF]' : ''}`} />
          <span className="hidden sm:inline">Refresh</span>
        </button>
      </header>

      {/* Segmented Tabs: Online Friend | Family */}
      <div className="grid grid-cols-2 gap-1.5 p-1 rounded-2xl bg-[#111A28] border border-[#24364A] max-w-md">
        <button
          type="button"
          onClick={() => setTab('ONLINE_FRIEND')}
          className={`min-h-[42px] rounded-xl text-xs sm:text-sm font-semibold transition-all cursor-pointer ${
            tab === 'ONLINE_FRIEND'
              ? 'rivo-electric-gradient text-white shadow-md shadow-[#087FFF]/25'
              : 'text-[#C7D0DA] hover:text-white'
          }`}
        >
          Online Friend ({onlineUsers.length})
        </button>
        <button
          type="button"
          onClick={() => setTab('FAMILY')}
          className={`min-h-[42px] rounded-xl text-xs sm:text-sm font-semibold transition-all cursor-pointer ${
            tab === 'FAMILY'
              ? 'rivo-electric-gradient text-white shadow-md shadow-[#087FFF]/25'
              : 'text-[#C7D0DA] hover:text-white'
          }`}
        >
          Family ({familyMembers.length})
        </button>
      </div>

      {error && (
        <div className="p-3.5 rounded-xl bg-red-500/15 border border-red-500/35 text-xs text-red-200">
          {error}
        </div>
      )}

      {/* List or Empty State */}
      {loading ? (
        <div className="space-y-3">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-20 rounded-2xl bg-[#111A28] border border-[#24364A] animate-pulse" />
          ))}
        </div>
      ) : activeList.length === 0 ? (
        <div className="rounded-2xl bg-[#111A28] border border-[#24364A] p-10 text-center space-y-4">
          <div className="w-14 h-14 rounded-2xl bg-[#070A10] border border-[#24364A] flex items-center justify-center mx-auto text-[#38B6FF]">
            <Users className="w-7 h-7" />
          </div>
          <div className="space-y-1 max-w-sm mx-auto">
            <h2 className="text-base font-semibold text-white">
              {tab === 'ONLINE_FRIEND' ? 'No friends are online right now' : 'No active Family members online'}
            </h2>
            <p className="text-xs text-[#91A1B5] leading-relaxed">
              {tab === 'ONLINE_FRIEND'
                ? 'When RIVO members come online, join voice rooms, or play games, their live status will appear here automatically.'
                : 'Join or create a RIVO Family in Discover to see your Family members live activity here.'}
            </p>
          </div>
          <div className="flex items-center justify-center gap-2.5">
            <button
              type="button"
              onClick={() => {
                void loadOnlineFeed(true);
                void loadFamilyMembers();
              }}
              className="min-h-[42px] px-4 rounded-xl bg-[#070A10] border border-[#24364A] hover:border-[#38B6FF] text-xs font-semibold text-white inline-flex items-center gap-1.5 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
              Refresh
            </button>
            {tab === 'FAMILY' && (
              <button
                type="button"
                onClick={onOpenDiscoverFamilies}
                className="min-h-[42px] px-4 rounded-xl rivo-electric-gradient text-xs font-semibold text-white cursor-pointer"
              >
                Explore Families
              </button>
            )}
          </div>
        </div>
      ) : (
        <div className="space-y-3">
          {tab === 'ONLINE_FRIEND'
            ? onlineUsers.map((u) => renderUserRow(u))
            : familyMembers.map((fm) => renderUserRow(fm, `[${fm.familyTag}] ${fm.familyName}`))}
        </div>
      )}
    </div>
  );
}
