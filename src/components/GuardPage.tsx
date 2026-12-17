import React, { useCallback, useEffect, useState } from 'react';
import {
  ArrowLeft,
  Gift,
  HelpCircle,
  Loader2,
  Shield,
  Sprout,
  UserRound,
  X,
} from 'lucide-react';
import { apiRequest, rivoSocket } from '../lib/api';
import type { GuardPageResponse, GuardRankingEntry } from '../types/rivo';
import { AvatarWithFrame, RivoUsername } from './RivoBrand';

interface GuardPageProps {
  targetUid: string;
  onClose: () => void;
  onOpenUserProfile: (uid: string) => void;
  onOpenSendGift: (opts: {
    recipientUid: string;
    recipientName: string;
    recipientAvatar?: string;
    initialTab?: 'Gift' | 'Tags';
  }) => void;
}

type PodiumTier = 1 | 2 | 3;

const PODIUM_STYLES: Record<
  PodiumTier,
  {
    strokeStart: string;
    strokeEnd: string;
    fillTop: string;
    fillBottom: string;
    crownFill: string;
    crownStroke: string;
    gemFill: string;
    rankBadgeBg: string;
    rankBadgeText: string;
    glow: string;
    label: string;
  }
> = {
  1: {
    strokeStart: '#FFE28A',
    strokeEnd: '#C78A1C',
    fillTop: '#2B2212',
    fillBottom: '#15120C',
    crownFill: '#FACC15',
    crownStroke: '#B45309',
    gemFill: '#FF4D8D',
    rankBadgeBg: 'bg-gradient-to-b from-[#FFE28A] to-[#D99B26]',
    rankBadgeText: 'text-[#2B1A00]',
    glow: 'drop-shadow-[0_8px_22px_rgba(245,196,81,0.22)]',
    label: '1st Guard',
  },
  2: {
    strokeStart: '#F1F5F9',
    strokeEnd: '#94A3B8',
    fillTop: '#1D2533',
    fillBottom: '#111622',
    crownFill: '#E2E8F0',
    crownStroke: '#64748B',
    gemFill: '#38BDF8',
    rankBadgeBg: 'bg-gradient-to-b from-[#F1F5F9] to-[#94A3B8]',
    rankBadgeText: 'text-[#0F172A]',
    glow: 'drop-shadow-[0_6px_16px_rgba(148,163,184,0.18)]',
    label: '2nd Guard',
  },
  3: {
    strokeStart: '#F2B88C',
    strokeEnd: '#A45A2A',
    fillTop: '#281C15',
    fillBottom: '#15100D',
    crownFill: '#E5A16F',
    crownStroke: '#7C3E18',
    gemFill: '#34D399',
    rankBadgeBg: 'bg-gradient-to-b from-[#F2B88C] to-[#A45A2A]',
    rankBadgeText: 'text-[#261103]',
    glow: 'drop-shadow-[0_6px_16px_rgba(205,127,50,0.18)]',
    label: '3rd Guard',
  },
};

function PodiumCrownSvg({ tier, size }: { tier: PodiumTier; size: number }) {
  const s = PODIUM_STYLES[tier];
  return (
    <svg
      width={size}
      height={Math.round(size * 0.72)}
      viewBox="0 0 44 32"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className="shrink-0"
    >
      <path
        d="M5 25L3 10L13.5 16.5L22 5L30.5 16.5L41 10L39 25C39 26.6569 37.6569 28 36 28H8C6.34315 28 5 26.6569 5 25Z"
        fill={s.crownFill}
        stroke={s.crownStroke}
        strokeWidth="1.6"
        strokeLinejoin="round"
      />
      <circle cx="22" cy="4.2" r="2.2" fill={s.crownFill} stroke={s.crownStroke} strokeWidth="1" />
      <circle cx="3.2" cy="9.2" r="1.8" fill={s.crownFill} stroke={s.crownStroke} strokeWidth="1" />
      <circle cx="40.8" cy="9.2" r="1.8" fill={s.crownFill} stroke={s.crownStroke} strokeWidth="1" />
      {/* Faceted jewel/gem in the center of the crown */}
      <polygon
        points="22,13.5 26,18.2 22,23 18,18.2"
        fill={s.gemFill}
        stroke="#FFFFFF"
        strokeWidth="1"
      />
    </svg>
  );
}

function AnonymousGuardAvatar({ size }: { size: number }) {
  return (
    <div
      style={{ width: size, height: size }}
      className="rounded-full bg-[#1C273B] border border-white/15 flex items-center justify-center text-[#94A3B8] shrink-0"
      aria-label="Anonymous guard"
    >
      <UserRound style={{ width: Math.round(size * 0.5), height: Math.round(size * 0.5) }} />
    </div>
  );
}

function PodiumShieldCard({
  tier,
  entry,
  onSelectUser,
}: {
  tier: PodiumTier;
  entry: GuardRankingEntry | null;
  onSelectUser: (uid: string) => void;
}) {
  const s = PODIUM_STYLES[tier];
  const isFirst = tier === 1;
  const avatarSize = isFirst ? 52 : 42;
  const crownSize = isFirst ? 34 : 26;
  const gradId = `guardShieldGrad_${tier}`;
  const borderGradId = `guardShieldBorder_${tier}`;
  const interactive = Boolean(entry && !entry.isAnonymous && entry.uid);

  const handleClick = () => {
    if (interactive && entry?.uid) {
      onSelectUser(entry.uid);
    }
  };

  return (
    <div
      className={`relative flex flex-col items-center overflow-visible ${
        isFirst ? 'z-10 -mt-3' : 'mt-3'
      }`}
    >
      {/* Crown sits right on top of the shield crest */}
      <div className="relative z-20 -mb-2.5 flex items-center justify-center">
        <PodiumCrownSvg tier={tier} size={crownSize} />
      </div>

      <button
        type="button"
        disabled={!interactive}
        onClick={handleClick}
        className={`relative w-full overflow-visible flex flex-col items-center text-center transition-transform ${
          interactive ? 'cursor-pointer active:scale-[0.98]' : 'cursor-default'
        } ${s.glow}`}
        style={{
          minHeight: isFirst ? 174 : 154,
        }}
      >
        {/* Metallic Shield SVG Background */}
        <svg
          viewBox="0 0 120 156"
          preserveAspectRatio="none"
          className="pointer-events-none absolute inset-0 w-full h-full"
          aria-hidden="true"
        >
          <defs>
            <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={s.fillTop} />
              <stop offset="100%" stopColor={s.fillBottom} />
            </linearGradient>
            <linearGradient id={borderGradId} x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor={s.strokeStart} />
              <stop offset="100%" stopColor={s.strokeEnd} />
            </linearGradient>
          </defs>
          <path
            d="M14 4 H106 C112 4 116 8 116 14 V104 C116 125 94 140 60 152 C26 140 4 125 4 104 V14 C4 8 8 4 14 4 Z"
            fill={`url(#${gradId})`}
            stroke={`url(#${borderGradId})`}
            strokeWidth={isFirst ? '2.6' : '2'}
          />
          {/* Inner subtle metallic rim */}
          <path
            d="M16 9 H104 C108 9 111 12 111 16 V103 C111 121 91 135 60 146 C29 135 9 121 9 103 V16 C9 12 12 9 16 9 Z"
            fill="none"
            stroke={s.strokeStart}
            strokeOpacity="0.22"
            strokeWidth="1"
          />
        </svg>

        {/* Shield Content */}
        <div
          className={`relative z-10 w-full flex flex-col items-center px-2 overflow-visible ${
            isFirst ? 'pt-5 pb-6' : 'pt-4 pb-5'
          }`}
        >
          {/* Avatar + frame + rank medallion */}
          <div className="relative flex items-center justify-center overflow-visible">
            {entry ? (
              entry.isAnonymous ? (
                <AnonymousGuardAvatar size={avatarSize} />
              ) : (
                <AvatarWithFrame
                  avatar={entry.avatarUrl}
                  name={entry.username}
                  frame={entry.frameId}
                  size={avatarSize}
                  reserveMargin={false}
                />
              )
            ) : (
              <div
                style={{ width: avatarSize, height: avatarSize }}
                className="rounded-full bg-white/[0.04] border border-dashed border-white/15 flex items-center justify-center text-white/25"
              >
                <Shield className="w-4 h-4" />
              </div>
            )}
            <span
              className={`absolute -bottom-1.5 left-1/2 -translate-x-1/2 z-20 min-w-[18px] h-[18px] px-1 rounded-full text-[10px] font-extrabold font-mono-num flex items-center justify-center shadow ${s.rankBadgeBg} ${s.rankBadgeText}`}
            >
              {tier}
            </span>
          </div>

          {/* Name (single line with ellipsis, golden if VIP) */}
          <div className="mt-3 w-full px-1">
            {entry ? (
              entry.isAnonymous ? (
                <p className="text-[12px] font-semibold text-rivo-silver truncate">
                  {entry.username}
                </p>
              ) : (
                <RivoUsername
                  name={entry.username}
                  nameColor={entry.nameColor}
                  vipLevel={entry.vipLevel}
                  vipActive={entry.vipLevel > 0}
                  className="block text-[12px] font-semibold text-white truncate"
                />
              )
            ) : (
              <p className="text-[11px] text-white/35 truncate">Open spot</p>
            )}
          </div>

          {/* Points in pink */}
          <p className="mt-0.5 text-[12px] font-bold font-mono-num tabular-nums text-[#FF5C97] truncate max-w-full">
            {entry ? entry.guardPoints.toLocaleString() : '—'}
          </p>
        </div>
      </button>
    </div>
  );
}

export const GuardPage: React.FC<GuardPageProps> = ({
  targetUid,
  onClose,
  onOpenUserProfile,
  onOpenSendGift,
}) => {
  const [data, setData] = useState<GuardPageResponse | null>(null);
  const [listEntries, setListEntries] = useState<GuardRankingEntry[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [nextOffset, setNextOffset] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showHelp, setShowHelp] = useState(false);

  const loadInitial = useCallback(async () => {
    setError(null);
    try {
      const res = await apiRequest<GuardPageResponse>(
        `/api/users/${encodeURIComponent(targetUid)}/guards?offset=0&limit=10`
      );
      setData(res);
      setListEntries(res.entries || []);
      setHasMore(Boolean(res.hasMore));
      setNextOffset(Number(res.nextOffset || 0));
    } catch (err: any) {
      setError(err?.message || 'Unable to load Guard ranking.');
    } finally {
      setLoading(false);
    }
  }, [targetUid]);

  useEffect(() => {
    setLoading(true);
    void loadInitial();
  }, [loadInitial]);

  // Live refresh when gifts are sent/received while Guard page is open
  useEffect(() => {
    const unsub = rivoSocket.subscribe((msg) => {
      if (
        msg.type === 'profile:gift_updated' ||
        msg.type === 'gift:received' ||
        msg.type === 'wallet:updated'
      ) {
        void loadInitial();
      }
    });
    return () => unsub();
  }, [loadInitial]);

  const handleLoadMore = async () => {
    if (loadingMore || !hasMore) return;
    setLoadingMore(true);
    try {
      const res = await apiRequest<GuardPageResponse>(
        `/api/users/${encodeURIComponent(targetUid)}/guards?offset=${nextOffset}&limit=10`
      );
      setListEntries((prev) => {
        const seen = new Set(prev.map((e) => e.entryKey));
        const merged = [...prev];
        for (const item of res.entries || []) {
          if (!seen.has(item.entryKey)) {
            seen.add(item.entryKey);
            merged.push(item);
          }
        }
        return merged;
      });
      setHasMore(Boolean(res.hasMore));
      setNextOffset(Number(res.nextOffset || nextOffset));
    } catch {
      // Keep existing loaded list intact
    } finally {
      setLoadingMore(false);
    }
  };

  const handleOpenGiftForTarget = () => {
    if (!data) return;
    onOpenSendGift({
      recipientUid: data.target.uid,
      recipientName: data.target.username,
      recipientAvatar: data.target.avatarUrl,
      initialTab: 'Gift',
    });
  };

  const handleSelectProfile = (uid: string) => {
    onClose();
    onOpenUserProfile(uid);
  };

  const isOwnPage = Boolean(data?.isOwnPage);
  const topThree = data?.topThree || [];
  const rank1 = topThree[0] || null;
  const rank2 = topThree[1] || null;
  const rank3 = topThree[2] || null;

  return (
    <div
      className="fixed inset-0 z-[65] bg-rivo-bg text-white flex flex-col"
      role="dialog"
      aria-modal="true"
      aria-label="Guard"
    >
      {/* Top Bar: Back arrow, "Guard", Help icon */}
      <header className="sticky top-0 z-30 h-14 px-3 bg-rivo-bg/95 backdrop-blur-md border-b border-rivo-border/70 flex items-center justify-between shrink-0">
        <button
          type="button"
          onClick={onClose}
          aria-label="Back"
          className="min-w-[44px] min-h-[44px] rounded-full flex items-center justify-center text-white hover:bg-white/10 transition-colors cursor-pointer"
        >
          <ArrowLeft className="w-5 h-5" />
        </button>

        <h1 className="text-[17px] font-bold tracking-tight text-white truncate">Guard</h1>

        <button
          type="button"
          onClick={() => setShowHelp(true)}
          aria-label="Guard rules help"
          className="min-w-[44px] min-h-[44px] rounded-full flex items-center justify-center text-rivo-silver hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
        >
          <HelpCircle className="w-5 h-5" />
        </button>
      </header>

      {/* Scrollable Page Body (extra bottom padding when sticky Send Gift CTA is shown) */}
      <div
        className={`flex-1 overflow-y-auto overflow-x-hidden ${
          !isOwnPage && data ? 'pb-28' : 'pb-10'
        }`}
      >
        <div className="mx-auto w-full max-w-xl px-4 pt-4 space-y-6">
          {loading ? (
            <div className="py-24 flex flex-col items-center justify-center gap-3 text-rivo-muted">
              <Loader2 className="w-6 h-6 animate-spin text-[#FF5C97]" />
              <p className="text-sm">Loading Guard ranking...</p>
            </div>
          ) : error || !data ? (
            <div className="py-20 text-center space-y-3">
              <p className="text-sm text-rose-300">{error || 'Unable to load Guard page.'}</p>
              <button
                type="button"
                onClick={() => {
                  setLoading(true);
                  void loadInitial();
                }}
                className="min-h-[44px] px-5 rounded-full bg-rivo-card border border-rivo-border text-sm font-semibold text-white cursor-pointer"
              >
                Retry
              </button>
            </div>
          ) : (
            <>
              {/* HEADER CARD */}
              {isOwnPage ? (
                /* Own Guard page: my avatar + my name only */
                <section className="rounded-2xl bg-rivo-card border border-rivo-border/75 px-4 py-4 flex items-center gap-3.5 overflow-visible">
                  <div className="shrink-0 overflow-visible">
                    <AvatarWithFrame
                      avatar={data.viewer.avatarUrl}
                      name={data.viewer.username}
                      frame={data.viewer.frameId}
                      size={54}
                    />
                  </div>
                  <div className="min-w-0 flex-1">
                    <RivoUsername
                      name={data.viewer.username}
                      nameColor={data.viewer.nameColor}
                      vipLevel={data.viewer.vipLevel}
                      vipActive={data.viewer.vipLevel > 0}
                      className="block text-[17px] font-bold text-white truncate"
                    />
                  </div>
                </section>
              ) : (
                /* Someone else's Guard page: my avatar + "My Guard" + sprout + pink points + pink "Protect" button */
                <section className="rounded-2xl bg-rivo-card border border-rivo-border/75 px-4 py-4 flex items-center justify-between gap-3 overflow-visible">
                  <div className="flex items-center gap-3.5 min-w-0 flex-1 overflow-visible">
                    <div className="shrink-0 overflow-visible">
                      <AvatarWithFrame
                        avatar={data.viewer.avatarUrl}
                        name={data.viewer.username}
                        frame={data.viewer.frameId}
                        size={54}
                      />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-[14px] font-semibold text-white leading-tight truncate">
                        My Guard
                      </p>
                      <div className="mt-1 inline-flex items-center gap-1.5">
                        <Sprout
                          className="w-4 h-4 text-emerald-400 shrink-0"
                          aria-hidden="true"
                        />
                        <span className="text-[17px] font-extrabold font-mono-num tabular-nums text-[#FF5C97] leading-none">
                          {data.myGuardPoints.toLocaleString()}
                        </span>
                      </div>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={handleOpenGiftForTarget}
                    className="min-h-[40px] px-5 rounded-full bg-gradient-to-r from-[#FF4B8B] to-[#FF6FA5] hover:brightness-110 active:scale-[0.97] text-white text-sm font-bold whitespace-nowrap shrink-0 shadow-[0_6px_18px_rgba(255,75,139,0.32)] transition-all cursor-pointer"
                  >
                    Protect
                  </button>
                </section>
              )}

              {/* GUARD RANKING */}
              <section className="space-y-4 overflow-visible">
                <div className="flex items-baseline justify-between gap-2">
                  <h2 className="text-[16px] font-bold text-white tracking-tight">
                    Guard Ranking
                  </h2>
                  {data.totalGuards > 0 && (
                    <span className="text-xs font-mono-num tabular-nums text-rivo-muted">
                      {data.totalGuards.toLocaleString()}{' '}
                      {data.totalGuards === 1 ? 'guard' : 'guards'}
                    </span>
                  )}
                </div>

                {data.totalGuards === 0 ? (
                  /* EMPTY STATE */
                  <div className="rounded-2xl bg-rivo-card/70 border border-rivo-border/70 px-6 py-12 flex flex-col items-center text-center space-y-4">
                    <div className="w-14 h-14 rounded-2xl bg-[#FF4B8B]/12 border border-[#FF4B8B]/30 flex items-center justify-center text-[#FF5C97]">
                      <Shield className="w-7 h-7" />
                    </div>
                    <p className="text-sm text-rivo-silver max-w-[260px] leading-relaxed">
                      No guards yet. Send a gift to become the first Guard.
                    </p>
                    <button
                      type="button"
                      onClick={handleOpenGiftForTarget}
                      className="min-h-[44px] px-6 rounded-full bg-gradient-to-r from-[#FF4B8B] to-[#FF6FA5] hover:brightness-110 active:scale-[0.98] text-white text-sm font-bold inline-flex items-center justify-center gap-2 whitespace-nowrap shadow-[0_8px_22px_rgba(255,75,139,0.32)] transition-all cursor-pointer"
                    >
                      <Gift className="w-4 h-4" />
                      <span>Send Gift</span>
                    </button>
                  </div>
                ) : (
                  <>
                    {/* PODIUM: #2 Silver (left), #1 Gold (center, larger), #3 Bronze (right) */}
                    <div className="grid grid-cols-3 items-end gap-2 sm:gap-3 pt-4 pb-1 overflow-visible">
                      <PodiumShieldCard
                        tier={2}
                        entry={rank2}
                        onSelectUser={handleSelectProfile}
                      />
                      <PodiumShieldCard
                        tier={1}
                        entry={rank1}
                        onSelectUser={handleSelectProfile}
                      />
                      <PodiumShieldCard
                        tier={3}
                        entry={rank3}
                        onSelectUser={handleSelectProfile}
                      />
                    </div>

                    {/* RANKED LIST FROM RANK 4 ONWARD */}
                    {listEntries.length > 0 && (
                      <div className="pt-1 divide-y divide-white/10 overflow-visible">
                        {listEntries.map((entry) => {
                          const canOpen = Boolean(!entry.isAnonymous && entry.uid);
                          return (
                            <button
                              key={entry.entryKey}
                              type="button"
                              disabled={!canOpen}
                              onClick={() => {
                                if (canOpen && entry.uid) {
                                  handleSelectProfile(entry.uid);
                                }
                              }}
                              className={`w-full min-h-[64px] py-3 px-1 flex items-center gap-3 text-left overflow-visible transition-colors ${
                                canOpen
                                  ? 'hover:bg-white/[0.03] active:bg-white/[0.05] cursor-pointer'
                                  : 'cursor-default'
                              }`}
                            >
                              {/* Rank Number */}
                              <span className="w-7 text-center text-sm font-bold font-mono-num tabular-nums text-rivo-muted shrink-0">
                                {entry.rank}
                              </span>

                              {/* Round Avatar with Frame */}
                              <div className="shrink-0 overflow-visible">
                                {entry.isAnonymous ? (
                                  <AnonymousGuardAvatar size={42} />
                                ) : (
                                  <AvatarWithFrame
                                    avatar={entry.avatarUrl}
                                    name={entry.username}
                                    frame={entry.frameId}
                                    size={42}
                                  />
                                )}
                              </div>

                              {/* Name (golden if VIP, single line with ellipsis) */}
                              <div className="min-w-0 flex-1">
                                {entry.isAnonymous ? (
                                  <p className="text-[14px] font-semibold text-rivo-silver truncate">
                                    {entry.username}
                                  </p>
                                ) : (
                                  <RivoUsername
                                    name={entry.username}
                                    nameColor={entry.nameColor}
                                    vipLevel={entry.vipLevel}
                                    vipActive={entry.vipLevel > 0}
                                    className="block text-[14px] font-semibold text-white truncate"
                                  />
                                )}
                              </div>

                              {/* Pink Points + "Guard" under it */}
                              <div className="text-right shrink-0 pl-2">
                                <p className="text-[15px] font-bold font-mono-num tabular-nums text-[#FF5C97] leading-tight">
                                  {entry.guardPoints.toLocaleString()}
                                </p>
                                <p className="text-[11px] text-rivo-muted leading-tight mt-0.5">
                                  Guard
                                </p>
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    )}

                    {/* Load More Pagination (10 rows at a time) */}
                    {hasMore && (
                      <div className="pt-2">
                        <button
                          type="button"
                          disabled={loadingMore}
                          onClick={() => void handleLoadMore()}
                          className="w-full min-h-[44px] rounded-xl bg-rivo-card border border-rivo-border/80 hover:border-rivo-border text-sm font-semibold text-rivo-silver hover:text-white flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-50"
                        >
                          {loadingMore ? (
                            <>
                              <Loader2 className="w-4 h-4 animate-spin" />
                              <span>Loading...</span>
                            </>
                          ) : (
                            <span>Load more</span>
                          )}
                        </button>
                      </div>
                    )}
                  </>
                )}
              </section>
            </>
          )}
        </div>
      </div>

      {/* Sticky Pink "Send Gift" CTA at bottom (when viewing someone else's Guard page) */}
      {!loading && data && !isOwnPage && (
        <div
          className="fixed bottom-0 left-0 right-0 z-30 bg-gradient-to-t from-rivo-bg via-rivo-bg/95 to-transparent px-4 pt-4"
          style={{ paddingBottom: 'max(14px, env(safe-area-inset-bottom))' }}
        >
          <div className="mx-auto w-full max-w-xl">
            <button
              type="button"
              onClick={handleOpenGiftForTarget}
              className="w-full h-12 rounded-full bg-gradient-to-r from-[#FF4B8B] to-[#FF6FA5] hover:brightness-110 active:scale-[0.98] text-white text-[15px] font-bold flex items-center justify-center gap-2 shadow-[0_8px_24px_rgba(255,75,139,0.38)] transition-all cursor-pointer"
            >
              <Gift className="w-4 h-4" />
              <span>Send Gift</span>
            </button>
          </div>
        </div>
      )}

      {/* Help Modal */}
      {showHelp && (
        <div
          className="fixed inset-0 z-[70] bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-4"
          onClick={() => setShowHelp(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm rounded-3xl bg-rivo-card border border-rivo-border p-5 space-y-4 text-white shadow-2xl"
          >
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-base font-bold">About Guard</h3>
              <button
                type="button"
                onClick={() => setShowHelp(false)}
                aria-label="Close help"
                className="min-w-[40px] min-h-[40px] rounded-full bg-rivo-elevated flex items-center justify-center text-rivo-silver hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-2.5 text-sm text-rivo-silver leading-relaxed">
              <p>
                Guard measures your support for another member. Your Guard points for someone equal
                the total Charm they received from your gifts (for example, 20 Charm sent equals 20
                Guard points).
              </p>
              <p>
                Gifts count whether you follow them or not, and Guard points never decrease. Gifts
                sent to yourself do not earn Guard points.
              </p>
              <p>
                Prefer privacy? Turn off <span className="text-white font-medium">Show my name in Guard rankings</span> in Settings to appear as <span className="text-white font-medium">Anonymous guard</span>.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowHelp(false)}
              className="w-full min-h-[44px] rounded-full bg-gradient-to-r from-[#FF4B8B] to-[#FF6FA5] text-white text-sm font-bold cursor-pointer"
            >
              Got it
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
