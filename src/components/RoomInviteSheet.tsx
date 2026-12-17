import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Check,
  Clock,
  Copy,
  History,
  Link2,
  Lock,
  Search,
  Share2,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { apiRequest } from '../lib/api';
import { AvatarWithFrame } from './AvatarWithFrame';
import { VipBadge } from './VipBadge';
import type { RoomInviteCandidate, VoiceRoom } from '../types/rivo';

interface RoomInviteSheetProps {
  open: boolean;
  room: VoiceRoom;
  onClose: () => void;
}

export function RoomInviteSheet({ open, room, onClose }: RoomInviteSheetProps) {
  const [activeList, setActiveList] = useState<'FRIENDS' | 'RECENT'>('FRIENDS');
  const [search, setSearch] = useState('');
  const [friends, setFriends] = useState<RoomInviteCandidate[]>([]);
  const [recentPlayers, setRecentPlayers] = useState<RoomInviteCandidate[]>([]);
  const [loading, setLoading] = useState(false);
  const [invitingUid, setInvitingUid] = useState<string | null>(null);
  const [cooldownEndsAt, setCooldownEndsAt] = useState<Record<string, number>>({});
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [feedback, setFeedback] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);

  const loadCandidates = useCallback(async () => {
    if (!open || !room?.id) return;
    setLoading(true);
    try {
      const res = await apiRequest<{
        friends: RoomInviteCandidate[];
        recentPlayers: RoomInviteCandidate[];
      }>(`/api/rooms/${room.id}/invite-candidates`);
      setFriends(res.friends || []);
      setRecentPlayers(res.recentPlayers || []);
      const now = Date.now();
      const nextMap: Record<string, number> = {};
      for (const item of [...(res.friends || []), ...(res.recentPlayers || [])]) {
        if (item.cooldownRemainingSec > 0) {
          nextMap[item.uid] = now + item.cooldownRemainingSec * 1000;
        }
      }
      setCooldownEndsAt((prev) => ({ ...prev, ...nextMap }));
    } catch (err: any) {
      setFeedback({ kind: 'err', text: err?.message || 'Could not load friends.' });
    } finally {
      setLoading(false);
    }
  }, [open, room?.id]);

  useEffect(() => {
    if (open) {
      setFeedback(null);
      setCopiedLink(false);
      void loadCandidates();
    }
  }, [open, loadCandidates]);

  // 1-second ticker for smooth 30s "Invited (Ns)" cooldown countdown
  useEffect(() => {
    if (!open) return;
    const hasActiveCooldown = Object.values(cooldownEndsAt).some((end) => end > Date.now());
    if (!hasActiveCooldown) return;
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [open, cooldownEndsAt]);

  const displayedList = useMemo(() => {
    const base = activeList === 'FRIENDS' ? friends : recentPlayers;
    const q = search.trim().toLowerCase();
    if (!q) return base;
    return base.filter(
      (c) =>
        c.username.toLowerCase().includes(q) ||
        String(c.rivoId || '').toLowerCase().includes(q)
    );
  }, [activeList, friends, recentPlayers, search]);

  if (!open) return null;

  const shareUrl = `${window.location.origin}/?room=${encodeURIComponent(room.id)}&code=${encodeURIComponent(room.roomCode)}`;
  const shareSummary = `Join "${room.title}" on RIVO! Room code: ${room.roomCode} — ${shareUrl}`;

  const handleShareLink = async () => {
    setFeedback(null);
    let copied = false;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(shareSummary);
        copied = true;
      }
    } catch {
      // Clipboard may require focus
    }

    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({
          title: `Join ${room.title} on RIVO`,
          text: `Join "${room.title}" (Code: ${room.roomCode})`,
          url: shareUrl,
        });
        setCopiedLink(true);
        setFeedback({ kind: 'ok', text: 'Room link shared & copied.' });
        window.setTimeout(() => setCopiedLink(false), 2500);
        return;
      } catch (err: any) {
        if (err?.name === 'AbortError' && copied) {
          setCopiedLink(true);
          setFeedback({ kind: 'ok', text: `Room link & code (${room.roomCode}) copied!` });
          window.setTimeout(() => setCopiedLink(false), 2500);
          return;
        }
      }
    }

    if (copied) {
      setCopiedLink(true);
      setFeedback({ kind: 'ok', text: `Room link & code (${room.roomCode}) copied!` });
      window.setTimeout(() => setCopiedLink(false), 2500);
    } else {
      setFeedback({ kind: 'ok', text: `Room Code: ${room.roomCode} · ${shareUrl}` });
    }
  };

  const handleInviteFriend = async (candidate: RoomInviteCandidate) => {
    if (invitingUid || candidate.alreadyInRoom) return;
    const remainingSec = Math.max(
      0,
      Math.ceil(((cooldownEndsAt[candidate.uid] || 0) - nowMs) / 1000)
    );
    if (remainingSec > 0) return;

    setInvitingUid(candidate.uid);
    setFeedback(null);
    try {
      const res = await apiRequest<{ cooldownSec?: number }>(`/api/rooms/${room.id}/invite`, {
        method: 'POST',
        body: { targetUid: candidate.uid },
      });
      const cooldownSec = res.cooldownSec || 30;
      const now = Date.now();
      setNowMs(now);
      setCooldownEndsAt((prev) => ({
        ...prev,
        [candidate.uid]: now + cooldownSec * 1000,
      }));
      setFeedback({
        kind: 'ok',
        text: `Invited ${candidate.username} to ${room.title}.`,
      });
    } catch (err: any) {
      setFeedback({
        kind: 'err',
        text: err?.message || 'Unable to send invite.',
      });
    } finally {
      setInvitingUid(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[75] bg-black/70 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full sm:max-w-md max-h-[84dvh] rounded-t-3xl sm:rounded-3xl bg-[#180721] border border-[#D4A143]/35 shadow-2xl flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-4 py-3.5 border-b border-[#D4A143]/25 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-[#F5C451]/25 to-[#D4972C]/15 border border-[#F5C451]/40 flex items-center justify-center text-[#FCE3A1] shrink-0">
              <UserPlus className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm font-bold text-[#FFF9F0] truncate">Invite Friends</h3>
              <p className="text-[11px] text-[#D8B979] truncate flex items-center gap-1">
                <span>Code: {room.roomCode}</span>
                {room.hasPassword && (
                  <span className="inline-flex items-center gap-0.5 text-[#FCE3A1]">
                    · <Lock className="w-2.5 h-2.5" /> Invite bypasses PIN once
                  </span>
                )}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close invite sheet"
            className="w-8 h-8 rounded-full bg-white/5 hover:bg-white/10 text-[#E4C7A6] flex items-center justify-center cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Share Link Card */}
        <div className="px-4 pt-3 pb-2 shrink-0">
          <button
            type="button"
            onClick={() => void handleShareLink()}
            className="w-full px-3.5 py-2.5 rounded-2xl bg-gradient-to-r from-[#2D0E3B] via-[#3A1447] to-[#2B0C38] border border-[#F5C451]/40 hover:border-[#FCE3A1] flex items-center justify-between gap-3 transition cursor-pointer"
          >
            <div className="flex items-center gap-2.5 min-w-0 text-left">
              <div className="w-8 h-8 rounded-xl bg-[#F5C451]/15 text-[#FCE3A1] flex items-center justify-center shrink-0">
                <Link2 className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <p className="text-xs font-bold text-white">Share link</p>
                <p className="text-[11px] text-[#E4C7A6] truncate">
                  Copy link &amp; code {room.roomCode} or share via apps
                </p>
              </div>
            </div>
            <span className="shrink-0 px-2.5 py-1.5 rounded-xl bg-[#F5C451] text-[#1A0620] text-[11px] font-bold inline-flex items-center gap-1">
              {copiedLink ? (
                <>
                  <Check className="w-3.5 h-3.5" />
                  Copied
                </>
              ) : (
                <>
                  <Share2 className="w-3.5 h-3.5" />
                  Share
                </>
              )}
            </span>
          </button>
        </div>

        {/* Tabs: Friends vs Recent Players + Search */}
        <div className="px-4 py-2 space-y-2.5 shrink-0">
          <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-[#110418] border border-white/10">
            <button
              type="button"
              onClick={() => setActiveList('FRIENDS')}
              className={`py-1.5 rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition cursor-pointer ${
                activeList === 'FRIENDS'
                  ? 'bg-[#F5C451]/20 text-[#FCE3A1] border border-[#F5C451]/40'
                  : 'text-[#C8B2CE] hover:text-white'
              }`}
            >
              <Users className="w-3.5 h-3.5" />
              Friends ({friends.length})
            </button>
            <button
              type="button"
              onClick={() => setActiveList('RECENT')}
              className={`py-1.5 rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition cursor-pointer ${
                activeList === 'RECENT'
                  ? 'bg-[#F5C451]/20 text-[#FCE3A1] border border-[#F5C451]/40'
                  : 'text-[#C8B2CE] hover:text-white'
              }`}
            >
              <History className="w-3.5 h-3.5" />
              Recent players ({recentPlayers.length})
            </button>
          </div>

          <div className="relative">
            <Search className="w-4 h-4 text-[#C8B2CE]/70 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search friends by name or RIVO ID..."
              className="w-full h-9 pl-9 pr-3 rounded-xl bg-[#110418] border border-[#D4A143]/25 text-xs text-white placeholder:text-[#C8B2CE]/55 focus:outline-none focus:border-[#FCE3A1]"
            />
          </div>

          {feedback && (
            <div
              className={`px-3 py-2 rounded-xl text-xs border flex items-center justify-between gap-2 ${
                feedback.kind === 'ok'
                  ? 'bg-emerald-500/15 border-emerald-400/35 text-emerald-100'
                  : 'bg-rose-500/15 border-rose-400/35 text-rose-100'
              }`}
            >
              <span>{feedback.text}</span>
              <button type="button" onClick={() => setFeedback(null)} className="cursor-pointer">
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
        </div>

        {/* Candidate List */}
        <div className="flex-1 overflow-y-auto px-4 pb-4 space-y-2">
          {loading ? (
            <div className="py-10 text-center text-xs text-[#C8B2CE]">Loading friends...</div>
          ) : displayedList.length === 0 ? (
            <div className="py-10 text-center space-y-1.5">
              <p className="text-xs font-semibold text-white">
                {activeList === 'RECENT' ? 'No recent players yet' : 'No matching friends found'}
              </p>
              <p className="text-[11px] text-[#C8B2CE]/80">
                Use Share link above to invite anyone with room code {room.roomCode}.
              </p>
            </div>
          ) : (
            displayedList.map((candidate) => {
              const remainingSec = Math.max(
                0,
                Math.ceil(((cooldownEndsAt[candidate.uid] || 0) - nowMs) / 1000)
              );
              const onCooldown = remainingSec > 0;
              const isBusy = invitingUid === candidate.uid;

              return (
                <div
                  key={candidate.uid}
                  className="p-2.5 rounded-2xl bg-[#220A2C]/85 border border-white/10 flex items-center justify-between gap-2.5"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="relative shrink-0">
                      <AvatarWithFrame
                        name={candidate.username}
                        src={candidate.avatarUrl}
                        frameId={candidate.frameId}
                        vipLevel={candidate.vipLevel}
                        size={40}
                        reserveMargin={false}
                      />
                      <span
                        title={candidate.isOnline ? 'Online' : 'Offline'}
                        className={`absolute bottom-0 right-0 w-3 h-3 rounded-full border-2 border-[#220A2C] ${
                          candidate.isOnline ? 'bg-emerald-400' : 'bg-slate-500'
                        }`}
                      />
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <p className="text-xs font-bold text-white truncate">{candidate.username}</p>
                        {candidate.vipLevel > 0 && <VipBadge level={candidate.vipLevel} size={20} />}
                      </div>
                      <p className="text-[11px] text-[#D8B979]/85 truncate">
                        {candidate.statusLabel}
                      </p>
                    </div>
                  </div>

                  {candidate.alreadyInRoom ? (
                    <span className="shrink-0 px-3 py-1.5 rounded-xl bg-white/5 border border-white/10 text-[11px] font-semibold text-[#C8B2CE]">
                      In Room
                    </span>
                  ) : onCooldown ? (
                    <span className="shrink-0 px-2.5 py-1.5 rounded-xl bg-emerald-500/15 border border-emerald-400/35 text-[11px] font-semibold text-emerald-200 inline-flex items-center gap-1 font-mono-num">
                      <Clock className="w-3 h-3" />
                      Invited ({remainingSec}s)
                    </span>
                  ) : (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleInviteFriend(candidate)}
                      className="shrink-0 px-3.5 py-1.5 rounded-xl bg-gradient-to-r from-[#FF6BAA] to-[#9B6BFF] hover:brightness-110 text-white text-xs font-bold disabled:opacity-50 cursor-pointer transition"
                    >
                      {isBusy ? 'Sending...' : 'Invite'}
                    </button>
                  )}
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
