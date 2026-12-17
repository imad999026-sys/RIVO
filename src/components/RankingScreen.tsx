import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Crown,
  Gift,
  Heart,
  HelpCircle,
  Radio,
  RefreshCw,
  Shield,
  Sparkles,
  Trophy,
  Users,
  X,
} from 'lucide-react';
import { apiRequest } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import type { RankingCategory, RankingEntry, RankingMyRank, RankingPeriod } from '../types/rivo';
import { AvatarWithFrame, RivoAvatar } from './RivoBrand';
import { RivoVipBadge } from './RivoBadges';
import { RelationshipTagIconSvg, normalizeRelationshipTagKey } from './RelationshipTagIconSvg';
import { FamilyEmblemArt } from './FamilyEmblemArt';
import { VirtualList } from './VirtualList';

interface RankingScreenProps {
  initialCategory?: RankingCategory | null;
  onClearInitialCategory?: () => void;
  onBack?: () => void;
  onOpenPublicProfile?: (uid: string) => void;
  onJoinRoom?: (roomId: string) => void;
  onOpenFamily?: (familyId: string) => void;
  onGetGifts?: () => void;
}

interface RankingApiResponse {
  category: RankingCategory;
  period: RankingPeriod;
  entries: RankingEntry[];
  myRank: RankingMyRank | null;
  computedAt: string;
}

interface CachedRankingPayload {
  entries: RankingEntry[];
  myRank: RankingMyRank | null;
  computedAt: string;
  cachedAtMs: number;
}

const RANKING_CACHE_TTL_MS = 60_000;
const rankingClientCache = new Map<string, CachedRankingPayload>();

export function clearRankingClientCache(): void {
  rankingClientCache.clear();
}

const TOP_TABS: { id: RankingCategory; label: string }[] = [
  { id: 'CHARM', label: 'Charm' },
  { id: 'VIP', label: 'VIP' },
  { id: 'ROOM', label: 'Rooms' },
  { id: 'BFF', label: 'BFF' },
  { id: 'FAMILY', label: 'Family' },
];

const PERIOD_CHIPS: { id: RankingPeriod; label: string }[] = [
  { id: 'TODAY', label: 'Today' },
  { id: 'YESTERDAY', label: 'Yesterday' },
  { id: 'WEEK', label: 'This Week' },
  { id: 'MONTH', label: 'This Month' },
  { id: 'ALL_TIME', label: 'All Time' },
];

function formatCompactScore(n: number): string {
  const safe = Math.max(0, Math.floor(Number(n) || 0));
  if (safe >= 1_000_000) return `${(safe / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`;
  if (safe >= 10_000) return `${(safe / 1_000).toFixed(1).replace(/\.0$/, '')}K`;
  return safe.toLocaleString();
}

/** Custom SVG Laurel/Wing Podium Frame for #1 (Gold + Crown), #2 (Silver), #3 (Bronze) */
const PodiumLaurelFrame: React.FC<{
  rank: 1 | 2 | 3;
  children: React.ReactNode;
}> = ({ rank, children }) => {
  const isFirst = rank === 1;
  const palette =
    rank === 1
      ? {
          stroke1: '#FFE27A',
          stroke2: '#E5A100',
          glow: 'rgba(245,196,81,0.45)',
          badgeBg: 'linear-gradient(135deg, #FDE047, #D97706)',
          badgeText: '#1A1100',
        }
      : rank === 2
        ? {
            stroke1: '#F1F5F9',
            stroke2: '#94A3B8',
            glow: 'rgba(203,213,225,0.32)',
            badgeBg: 'linear-gradient(135deg, #E2E8F0, #64748B)',
            badgeText: '#0F172A',
          }
        : {
            stroke1: '#FDBA74',
            stroke2: '#B45309',
            glow: 'rgba(245,158,11,0.28)',
            badgeBg: 'linear-gradient(135deg, #FDBA74, #9A3412)',
            badgeText: '#1F0C00',
          };

  const gradId = `podium_grad_${rank}`;

  return (
    <div
      className="relative flex items-center justify-center"
      style={{ width: isFirst ? 116 : 92, height: isFirst ? 116 : 92 }}
    >
      {/* Top Crown for #1 */}
      {isFirst && (
        <div
          className="absolute -top-4 left-1/2 -translate-x-1/2 z-30 drop-shadow-[0_3px_8px_rgba(245,196,81,0.75)]"
          aria-hidden="true"
        >
          <svg width="34" height="24" viewBox="0 0 34 24" fill="none">
            <path
              d="M3 19L6 7L12.5 13L17 4L21.5 13L28 7L31 19H3Z"
              fill="url(#crownGold)"
              stroke="#FFF4B8"
              strokeWidth="1.2"
              strokeLinejoin="round"
            />
            <rect x="4" y="19.5" width="26" height="3" rx="1.5" fill="#F59E0B" />
            <circle cx="17" cy="3.5" r="2" fill="#FFF8D6" />
            <circle cx="6" cy="6.5" r="1.5" fill="#FFF8D6" />
            <circle cx="28" cy="6.5" r="1.5" fill="#FFF8D6" />
            <defs>
              <linearGradient id="crownGold" x1="17" y1="3" x2="17" y2="21" gradientUnits="userSpaceOnUse">
                <stop stopColor="#FFF09A" />
                <stop offset="1" stopColor="#D97706" />
              </linearGradient>
            </defs>
          </svg>
        </div>
      )}

      {/* Laurel / Wing SVG ring */}
      <svg
        viewBox="0 0 120 120"
        className="absolute inset-0 w-full h-full pointer-events-none z-10"
        style={{ filter: `drop-shadow(0 0 12px ${palette.glow})` }}
        aria-hidden="true"
      >
        <defs>
          <linearGradient id={gradId} x1="0" y1="0" x2="120" y2="120" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor={palette.stroke1} />
            <stop offset="100%" stopColor={palette.stroke2} />
          </linearGradient>
        </defs>
        {/* Outer ring */}
        <circle cx="60" cy="60" r="44" fill="none" stroke={`url(#${gradId})`} strokeWidth={isFirst ? '3.5' : '2.8'} />
        {/* Left wing / laurel leaves */}
        <path
          d="M17 64 C9 52, 11 36, 22 25 C17 37, 17 49, 23 58 Z"
          fill={`url(#${gradId})`}
          opacity="0.92"
        />
        <path
          d="M19 78 C11 69, 10 56, 15 44 C15 56, 18 66, 26 73 Z"
          fill={`url(#${gradId})`}
          opacity="0.82"
        />
        <path
          d="M28 91 C19 86, 15 76, 17 66 C20 75, 25 82, 34 86 Z"
          fill={`url(#${gradId})`}
          opacity="0.78"
        />
        {/* Right wing / laurel leaves */}
        <path
          d="M103 64 C111 52, 109 36, 98 25 C103 37, 103 49, 97 58 Z"
          fill={`url(#${gradId})`}
          opacity="0.92"
        />
        <path
          d="M101 78 C109 69, 110 56, 105 44 C105 56, 102 66, 94 73 Z"
          fill={`url(#${gradId})`}
          opacity="0.82"
        />
        <path
          d="M92 91 C101 86, 105 76, 103 66 C100 75, 95 82, 86 86 Z"
          fill={`url(#${gradId})`}
          opacity="0.78"
        />
      </svg>

      {/* Avatar content inside */}
      <div className="relative z-20 flex items-center justify-center">{children}</div>

      {/* Rank pill at bottom */}
      <span
        className="absolute -bottom-1.5 left-1/2 -translate-x-1/2 z-30 min-w-[26px] h-[20px] px-2 rounded-full text-[11px] font-black font-mono-num flex items-center justify-center shadow-md border border-white/30"
        style={{ background: palette.badgeBg, color: palette.badgeText }}
      >
        #{rank}
      </span>
    </div>
  );
};

export const RankingScreen: React.FC<RankingScreenProps> = ({
  initialCategory,
  onClearInitialCategory,
  onBack,
  onOpenPublicProfile,
  onJoinRoom,
  onOpenFamily,
  onGetGifts,
}) => {
  const { rivoUser } = useAuth();
  const [category, setCategory] = useState<RankingCategory>(initialCategory || 'CHARM');
  const [period, setPeriod] = useState<RankingPeriod>(initialCategory === 'FAMILY' ? 'WEEK' : 'TODAY');

  useEffect(() => {
    if (initialCategory) {
      setCategory(initialCategory);
      if (initialCategory === 'FAMILY') {
        setPeriod('WEEK');
      }
      onClearInitialCategory?.();
    }
  }, [initialCategory, onClearInitialCategory]);
  const [entries, setEntries] = useState<RankingEntry[]>([]);
  const [myRank, setMyRank] = useState<RankingMyRank | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showHelpModal, setShowHelpModal] = useState(false);

  // Pull-to-refresh touch state
  const containerRef = useRef<HTMLDivElement | null>(null);
  const touchStartYRef = useRef<number | null>(null);
  const [pullDistance, setPullDistance] = useState(0);

  const loadRankings = useCallback(
    async (cat: RankingCategory, per: RankingPeriod, opts?: { force?: boolean }) => {
      if (!rivoUser?.uid) {
        setLoading(false);
        return;
      }
      const cacheKey = `${cat}:${per}`;
      const cached = rankingClientCache.get(cacheKey);
      if (!opts?.force && cached && Date.now() - cached.cachedAtMs < RANKING_CACHE_TTL_MS) {
        setEntries(cached.entries);
        setMyRank(cached.myRank);
        setLoading(false);
        setError(null);
        return;
      }

      if (opts?.force) {
        setRefreshing(true);
      } else {
        setLoading(true);
      }
      setError(null);
      try {
        const res = await apiRequest<RankingApiResponse>(
          `/api/rankings?category=${encodeURIComponent(cat)}&period=${encodeURIComponent(per)}`,
          { suppressDebugLogOn404: true }
        );
        const nextEntries = Array.isArray(res.entries) ? res.entries : [];
        const nextMyRank = res.myRank || null;
        rankingClientCache.set(cacheKey, {
          entries: nextEntries,
          myRank: nextMyRank,
          computedAt: res.computedAt || new Date().toISOString(),
          cachedAtMs: Date.now(),
        });
        setEntries(nextEntries);
        setMyRank(nextMyRank);
      } catch (err: any) {
        if (err?.isNotFound || err?.status === 404 || err?.isEndpointMissing) {
          setEntries([]);
          setMyRank(null);
          setError(null);
        } else {
          setError(err?.message || 'Unable to load rankings right now.');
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
    void loadRankings(category, period);
  }, [rivoUser?.uid, category, period, loadRankings]);

  const handleTouchStart = useCallback((e: React.TouchEvent) => {
    const top = window.scrollY || containerRef.current?.scrollTop || 0;
    if (top <= 2 && e.touches.length === 1) {
      touchStartYRef.current = e.touches[0].clientY;
    } else {
      touchStartYRef.current = null;
    }
  }, []);

  const handleTouchMove = useCallback(
    (e: React.TouchEvent) => {
      if (touchStartYRef.current === null || refreshing) return;
      const delta = e.touches[0].clientY - touchStartYRef.current;
      if (delta > 8) {
        setPullDistance(Math.min(72, Math.round(delta * 0.45)));
      } else {
        setPullDistance(0);
      }
    },
    [refreshing]
  );

  const handleTouchEnd = useCallback(async () => {
    if (touchStartYRef.current === null) return;
    touchStartYRef.current = null;
    if (pullDistance >= 48 && !refreshing) {
      setPullDistance(40);
      await loadRankings(category, period, { force: true });
      setPullDistance(0);
    } else {
      setPullDistance(0);
    }
  }, [pullDistance, refreshing, loadRankings, category, period]);

  const handleSelectEntry = useCallback(
    (entry: RankingEntry) => {
      if (category === 'ROOM') {
        onJoinRoom?.(entry.entityId);
      } else if (category === 'BFF') {
        if (entry.partnerOne?.uid) onOpenPublicProfile?.(entry.partnerOne.uid);
      } else if (category === 'FAMILY') {
        if (entry.entityId) onOpenFamily?.(entry.entityId);
      } else {
        onOpenPublicProfile?.(entry.entityId);
      }
    },
    [category, onJoinRoom, onOpenFamily, onOpenPublicProfile]
  );

  const top3 = entries.slice(0, 3);
  const restEntries = entries.slice(3);

  const podiumSlots: { rank: 1 | 2 | 3; entry: RankingEntry | null }[] = [
    { rank: 2, entry: top3[1] || null },
    { rank: 1, entry: top3[0] || null },
    { rank: 3, entry: top3[2] || null },
  ];

  const defaultScoreUnit =
    category === 'CHARM'
      ? 'Charm'
      : category === 'VIP'
        ? 'VIP Pts'
        : category === 'ROOM'
          ? 'Contrib'
          : category === 'BFF'
            ? 'BFF Pts'
            : 'Family Pts';

  return (
    <div
      ref={containerRef}
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={() => void handleTouchEnd()}
      className="min-h-[82vh] pb-24 max-w-2xl mx-auto text-white select-none"
    >
      {/* Pull-to-refresh indicator */}
      {(pullDistance > 0 || refreshing) && (
        <div
          className="flex items-center justify-center overflow-hidden transition-all"
          style={{ height: refreshing ? 40 : pullDistance }}
        >
          <div className="inline-flex items-center gap-2 text-xs font-semibold text-[#38B6FF]">
            <RefreshCw className={`w-4 h-4 ${refreshing ? 'animate-spin' : ''}`} />
            <span>{refreshing ? 'Refreshing rankings...' : 'Release to refresh'}</span>
          </div>
        </div>
      )}

      {/* Header: Back arrow + "Ranking" + Help icon */}
      <header className="flex items-center justify-between gap-2 pb-3">
        <div className="flex items-center gap-2 min-w-0">
          {onBack && (
            <button
              type="button"
              onClick={onBack}
              aria-label="Back"
              className="w-10 h-10 rounded-full bg-[#111A28] hover:bg-[#162336] border border-[#24364A] flex items-center justify-center text-white cursor-pointer shrink-0"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
          )}
          <h1 className="text-xl font-bold font-display tracking-tight text-white">Ranking</h1>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void loadRankings(category, period, { force: true })}
            aria-label="Refresh rankings"
            className="w-10 h-10 rounded-full bg-[#111A28] hover:bg-[#162336] border border-[#24364A] flex items-center justify-center text-[#91A1B5] hover:text-white cursor-pointer"
          >
            <RefreshCw className={`w-4 h-4 ${refreshing ? 'animate-spin text-[#38B6FF]' : ''}`} />
          </button>
          <button
            type="button"
            onClick={() => setShowHelpModal(true)}
            aria-label="Ranking rules"
            className="w-10 h-10 rounded-full bg-[#111A28] hover:bg-[#162336] border border-[#24364A] flex items-center justify-center text-[#91A1B5] hover:text-white cursor-pointer"
          >
            <HelpCircle className="w-5 h-5" />
          </button>
        </div>
      </header>

      {/* Top Category Tabs: Charm | VIP | Rooms | BFF | Family */}
      <div className="grid grid-cols-5 border-b border-[#24364A]/80 mb-3">
        {TOP_TABS.map((tab) => {
          const active = category === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setCategory(tab.id)}
              className={`relative min-h-[44px] flex items-center justify-center text-[13px] font-bold transition-colors cursor-pointer ${
                active ? 'text-white' : 'text-[#91A1B5] hover:text-[#C7D0DA]'
              }`}
            >
              <span>{tab.label}</span>
              {active && (
                <span className="absolute bottom-0 left-1/2 -translate-x-1/2 w-8 h-[3px] rounded-full bg-gradient-to-r from-[#087FFF] to-[#38B6FF]" />
              )}
            </button>
          );
        })}
      </div>

      {/* Period Chips: Today | Yesterday | This Week | This Month | All Time */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-2 no-scrollbar">
        {PERIOD_CHIPS.map((p) => {
          const active = period === p.id;
          return (
            <button
              key={p.id}
              type="button"
              onClick={() => setPeriod(p.id)}
              className={`min-h-[34px] px-3 rounded-full text-xs font-semibold whitespace-nowrap transition-all cursor-pointer shrink-0 ${
                active
                  ? 'rivo-electric-gradient text-white shadow-sm'
                  : 'bg-[#111A28] border border-[#24364A] text-[#91A1B5] hover:text-white'
              }`}
            >
              {p.label}
            </button>
          );
        })}
      </div>

      {/* Loading Skeleton */}
      {loading ? (
        <div className="mt-4 space-y-4">
          <div className="rounded-3xl bg-[#111A28] border border-[#24364A]/80 p-5 grid grid-cols-3 gap-3 items-end">
            <div className="flex flex-col items-center gap-2">
              <div className="w-20 h-20 rounded-full bg-[#1C2A3E] animate-pulse" />
              <div className="w-16 h-3 rounded bg-[#1C2A3E] animate-pulse" />
              <div className="w-14 h-5 rounded-full bg-[#1C2A3E] animate-pulse" />
            </div>
            <div className="flex flex-col items-center gap-2 -mt-4">
              <div className="w-24 h-24 rounded-full bg-[#1C2A3E] animate-pulse" />
              <div className="w-20 h-3.5 rounded bg-[#1C2A3E] animate-pulse" />
              <div className="w-16 h-5 rounded-full bg-[#1C2A3E] animate-pulse" />
            </div>
            <div className="flex flex-col items-center gap-2">
              <div className="w-20 h-20 rounded-full bg-[#1C2A3E] animate-pulse" />
              <div className="w-16 h-3 rounded bg-[#1C2A3E] animate-pulse" />
              <div className="w-14 h-5 rounded-full bg-[#1C2A3E] animate-pulse" />
            </div>
          </div>
          <div className="space-y-2">
            {[0, 1, 2, 3, 4].map((i) => (
              <div
                key={i}
                className="h-[68px] rounded-2xl bg-[#111A28] border border-[#24364A]/60 animate-pulse"
              />
            ))}
          </div>
        </div>
      ) : error ? (
        <div className="mt-6 rounded-2xl bg-[#111A28] border border-rose-500/35 p-6 text-center space-y-3">
          <p className="text-sm text-rose-300">{error}</p>
          <button
            type="button"
            onClick={() => void loadRankings(category, period, { force: true })}
            className="min-h-[44px] px-5 rounded-full rivo-electric-gradient text-xs font-bold text-white cursor-pointer"
          >
            Try Again
          </button>
        </div>
      ) : entries.length === 0 ? (
        <div className="mt-6 rounded-3xl bg-[#111A28] border border-[#24364A] p-10 text-center space-y-2.5">
          <Trophy className="w-10 h-10 text-[#38B6FF]/60 mx-auto" />
          <p className="text-base font-bold text-white">No rankings yet for this period</p>
          <p className="text-xs text-[#91A1B5] max-w-xs mx-auto">
            Rankings update live from verified gifts, room activity, and couple bonds.
          </p>
        </div>
      ) : (
        <div className="mt-3 space-y-4">
          {/* =============================================================== */}
          {/* TOP 3 PODIUM STAGE (#2 left Silver, #1 center Gold+Crown, #3 right Bronze) */}
          {/* =============================================================== */}
          <section className="relative rounded-3xl bg-gradient-to-b from-[#132238] via-[#0F1929] to-[#0B111C] border border-[#24364A] px-2.5 pt-7 pb-5 overflow-hidden">
            <div className="pointer-events-none absolute inset-x-0 top-0 h-28 bg-gradient-to-b from-[#087FFF]/15 to-transparent" />
            <div className="relative z-10 grid grid-cols-3 gap-1.5 items-end">
              {podiumSlots.map(({ rank, entry }) => {
                const isFirst = rank === 1;
                if (!entry) {
                  return (
                    <div
                      key={rank}
                      className={`flex flex-col items-center text-center opacity-45 ${
                        isFirst ? '-mt-4' : 'pt-4'
                      }`}
                    >
                      <PodiumLaurelFrame rank={rank}>
                        <div
                          className="rounded-full bg-[#162336] border border-[#24364A] flex items-center justify-center text-[#91A1B5]"
                          style={{ width: isFirst ? 72 : 58, height: isFirst ? 72 : 58 }}
                        >
                          <Trophy className="w-5 h-5 opacity-50" />
                        </div>
                      </PodiumLaurelFrame>
                      <p className="mt-3 text-xs font-semibold text-[#91A1B5]">Open #{rank}</p>
                      <span className="mt-1 px-2.5 py-0.5 rounded-full bg-[#111A28] border border-[#24364A] text-[11px] font-mono-num text-[#91A1B5]">
                        0
                      </span>
                    </div>
                  );
                }

                return (
                  <button
                    key={rank}
                    type="button"
                    onClick={() => handleSelectEntry(entry)}
                    className={`flex flex-col items-center text-center min-w-0 cursor-pointer group ${
                      isFirst ? '-mt-4' : 'pt-3'
                    }`}
                  >
                    <PodiumLaurelFrame rank={rank}>
                      {category === 'BFF' && entry.partnerOne && entry.partnerTwo ? (
                        <div className="flex items-center -space-x-3">
                          <RivoAvatar
                            src={entry.partnerOne.avatarUrl}
                            name={entry.partnerOne.name}
                            size={isFirst ? 44 : 36}
                          />
                          <RivoAvatar
                            src={entry.partnerTwo.avatarUrl}
                            name={entry.partnerTwo.name}
                            size={isFirst ? 44 : 36}
                          />
                        </div>
                      ) : category === 'ROOM' ? (
                        <img
                          src={entry.avatarUrl || '/assets/images/rivo_profile_cover_default_1795608069917.jpg'}
                          alt={entry.name}
                          className="rounded-full object-cover border-2 border-white/20"
                          style={{ width: isFirst ? 72 : 58, height: isFirst ? 72 : 58 }}
                        />
                      ) : category === 'FAMILY' ? (
                        <FamilyEmblemArt
                          emblemId={entry.familyTag}
                          imageUrl={entry.avatarUrl || null}
                          name={entry.name}
                          size={isFirst ? 70 : 56}
                        />
                      ) : (
                        <AvatarWithFrame
                          avatar={entry.avatarUrl}
                          name={entry.name}
                          frame={entry.frameId || 'default'}
                          vipLevel={entry.vipLevel || 0}
                          size={isFirst ? 72 : 58}
                          reserveMargin={false}
                          debugLogContext={isFirst ? 'Ranking Podium' : undefined}
                        />
                      )}
                    </PodiumLaurelFrame>

                    <p
                      className={`mt-3 w-full truncate font-bold text-white group-hover:text-[#38B6FF] transition-colors ${
                        isFirst ? 'text-[13px]' : 'text-[12px]'
                      }`}
                    >
                      {entry.name}
                    </p>

                    {/* Score pill with heart */}
                    <span
                      className={`mt-1.5 inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold font-mono-num tabular-nums ${
                        isFirst
                          ? 'bg-gradient-to-r from-amber-500/25 to-rose-500/25 border border-amber-400/45 text-amber-200'
                          : 'bg-[#111A28] border border-[#24364A] text-rose-300'
                      }`}
                    >
                      <Heart className="w-3 h-3 fill-rose-400 text-rose-400 shrink-0" />
                      <span>{formatCompactScore(entry.score)}</span>
                    </span>
                  </button>
                );
              })}
            </div>
          </section>

          {/* =============================================================== */}
          {/* VIRTUALIZED RANK 4+ LIST                                        */}
          {/* =============================================================== */}
          {restEntries.length > 0 && (
            <section className="rounded-3xl bg-[#111A28] border border-[#24364A] overflow-hidden">
              <VirtualList
                items={restEntries}
                itemHeight={72}
                overscan={8}
                className="max-h-[54vh] overflow-y-auto divide-y divide-[#24364A]/60"
                getKey={(item) => `${category}_${item.rank}_${item.entityId}`}
                renderItem={(entry) => (
                  <button
                    type="button"
                    onClick={() => handleSelectEntry(entry)}
                    className="w-full h-[72px] px-3.5 flex items-center justify-between gap-2.5 hover:bg-[#162336]/75 transition-colors text-left cursor-pointer"
                  >
                    <div className="flex items-center gap-2.5 min-w-0 flex-1">
                      <span className="w-7 text-center text-[13px] font-bold font-mono-num text-[#91A1B5] tabular-nums shrink-0">
                        {entry.rank}
                      </span>

                      {category === 'BFF' && entry.partnerOne && entry.partnerTwo ? (
                        <div className="flex items-center gap-1.5 shrink-0">
                          <RivoAvatar
                            src={entry.partnerOne.avatarUrl}
                            name={entry.partnerOne.name}
                            size={34}
                          />
                          <div className="flex flex-col items-center justify-center">
                            {entry.pairKind === 'CP' ? (
                              <Heart className="w-4 h-4 fill-pink-500 text-pink-400" />
                            ) : (
                              <RelationshipTagIconSvg
                                tagId={normalizeRelationshipTagKey(entry.tagId || 'bestie')}
                                size={22}
                              />
                            )}
                          </div>
                          <RivoAvatar
                            src={entry.partnerTwo.avatarUrl}
                            name={entry.partnerTwo.name}
                            size={34}
                          />
                        </div>
                      ) : category === 'ROOM' ? (
                        <div className="relative shrink-0">
                          <img
                            src={entry.avatarUrl || '/assets/images/rivo_profile_cover_default_1795608069917.jpg'}
                            alt={entry.name}
                            className="w-11 h-11 rounded-full object-cover border border-[#24364A]"
                          />
                          <Radio className="w-3.5 h-3.5 text-emerald-400 absolute -bottom-0.5 -right-0.5 bg-[#111A28] rounded-full p-0.5" />
                        </div>
                      ) : category === 'FAMILY' ? (
                        <FamilyEmblemArt
                          emblemId={entry.familyTag}
                          imageUrl={entry.avatarUrl || null}
                          name={entry.name}
                          size={44}
                        />
                      ) : (
                        <div className="shrink-0 overflow-visible">
                          <AvatarWithFrame
                            avatar={entry.avatarUrl}
                            name={entry.name}
                            frame={entry.frameId || 'default'}
                            vipLevel={entry.vipLevel || 0}
                            size={42}
                            reserveMargin={false}
                          />
                        </div>
                      )}

                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span className="text-[13px] font-semibold text-white truncate">
                            {entry.name}
                          </span>
                          {/* Small VIP badge ONLY if user has purchased active VIP */}
                          {category !== 'ROOM' &&
                            category !== 'FAMILY' &&
                            category !== 'BFF' &&
                            (entry.vipLevel || 0) > 0 && (
                              <RivoVipBadge level={entry.vipLevel!} size="xs" />
                            )}
                        </div>
                        <p className="text-[11px] text-[#91A1B5] truncate">{entry.subtitle}</p>
                      </div>
                    </div>

                    <div className="text-right shrink-0">
                      <p className="text-[13px] font-bold font-mono-num text-white tabular-nums">
                        {entry.score.toLocaleString()}
                      </p>
                      <p className="text-[10px] text-[#91A1B5]">
                        {entry.scoreLabel || defaultScoreUnit}
                      </p>
                    </div>
                  </button>
                )}
              />
            </section>
          )}
        </div>
      )}

      {/* ================================================================= */}
      {/* STICKY BOTTOM VIEWER RANK BAR ("#500+" if outside top 500)        */}
      {/* ================================================================= */}
      {myRank && (
        <div className="fixed bottom-[68px] lg:bottom-0 left-0 lg:left-64 right-0 z-30 bg-[#0D1522]/96 backdrop-blur-md border-t border-[#24364A]">
          <div className="max-w-2xl mx-auto px-4 py-2.5 flex items-center justify-between gap-2.5">
            <div className="flex items-center gap-2.5 min-w-0 flex-1">
              <span className="min-w-[46px] text-center text-xs font-extrabold font-mono-num text-[#38B6FF] tabular-nums shrink-0">
                {myRank.rankLabel}
              </span>
              <div className="shrink-0 overflow-visible">
                <AvatarWithFrame
                  avatar={myRank.avatarUrl}
                  name={myRank.name}
                  frame={myRank.frameId || 'default'}
                  vipLevel={myRank.vipLevel || 0}
                  size={38}
                  reserveMargin={false}
                  debugLogContext="Ranking My Rank"
                />
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-[13px] font-semibold text-white truncate">{myRank.name}</p>
                <p className="text-[11px] font-mono-num text-[#91A1B5] tabular-nums">
                  {myRank.score.toLocaleString()} {myRank.scoreLabel || defaultScoreUnit}
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={onGetGifts}
              className="min-h-[40px] px-4 rounded-full bg-gradient-to-r from-pink-500 to-rose-500 hover:brightness-110 text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-md shrink-0 cursor-pointer active:scale-95 transition-transform"
            >
              <Gift className="w-3.5 h-3.5" />
              <span>Get Gifts</span>
            </button>
          </div>
        </div>
      )}

      {/* Ranking Rules Help Modal */}
      {showHelpModal && (
        <div
          className="fixed inset-0 z-[90] bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-4"
          onClick={() => setShowHelpModal(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-3xl bg-[#111A28] border border-[#24364A] p-5 space-y-4 text-white shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Crown className="w-5 h-5 text-amber-400" />
                <h3 className="text-base font-bold font-display">How RIVO Ranking Works</h3>
              </div>
              <button
                type="button"
                onClick={() => setShowHelpModal(false)}
                aria-label="Close"
                className="w-9 h-9 rounded-full bg-[#162336] flex items-center justify-center text-[#91A1B5] hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-2.5 text-xs text-[#C7D0DA] leading-relaxed">
              <p>
                <strong className="text-white">Charm:</strong> Ranks users by Charm earned from gifts received during the selected period.
              </p>
              <p>
                <strong className="text-white">VIP:</strong> Ranks top VIP point earners. VIP badges appear only for active purchased VIP plans.
              </p>
              <p>
                <strong className="text-white">Rooms:</strong> Ranks voice and video rooms by gift contribution earned in that period.
              </p>
              <p>
                <strong className="text-white">BFF:</strong> Ranks CP couples and relationship-tag pairs by shared bond points and gifts.
              </p>
              <p>
                <strong className="text-white">Family:</strong> Ranks RIVO Families by weekly activeness (resets every Monday at 00:00 IST). Members of the Top 3 families earn 100, 60, and 30 RIVO Coins at weekly settlement.
              </p>
              <p className="text-[#91A1B5] pt-1 border-t border-[#24364A]">
                All periods (Today, Yesterday, This Week, This Month, All Time) are calculated on the server in IST (UTC+5:30).
              </p>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
