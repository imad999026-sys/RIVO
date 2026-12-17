import React from 'react';
import { Crown, Heart, Sparkles, Gift } from 'lucide-react';
import {
  RELATIONSHIP_TAG_DEFS,
  computeRelationshipTagLevel,
} from '../config/roomConfig';
import type {
  ActiveMarriageProfileBadge,
  UserSavedRelationshipTag,
} from '../types/rivo';
import { RingCollectionArtwork } from './RingCollectionArtwork';
import { RelationshipTagIconSvg } from './RelationshipTagIconSvg';
import cpCardBackdrop from '../assets/images/cp_card_royal_stage_1795944970659.jpg';

interface CpTagsViewProps {
  ownerUsername: string;
  ownerAvatarUrl?: string;
  marriageSummary?: ActiveMarriageProfileBadge | null;
  savedRelationshipTags?: UserSavedRelationshipTag[];
  onOpenCoupleHome?: () => void;
  onOpenUserProfile?: (uid: string) => void;
  onSelectTag?: (tag: UserSavedRelationshipTag) => void;
  onAddTag?: (tagId: string) => void;
  theme?: 'dark' | 'light';
}

function computeMarriedDays(marriedAt?: string | null): number {
  if (!marriedAt) return 1;
  const ms = new Date(marriedAt).getTime();
  if (!Number.isFinite(ms)) return 1;
  return Math.max(1, Math.floor((Date.now() - ms) / 86_400_000) + 1);
}

/**
 * Reusable CP & Relationship Tags ("X's tags") showcase:
 * - Big CP Card (CP LV luxury gradient, heart frame around both avatars, REAL ring in the exact center, "Be together N days")
 * - Exclusive relationship cards
 * - Full 8-tag Relationship Grid (Buddy, Master, Healer, Friend, Bro, Bestie, Sis, Confidant)
 *   showing 3D WebP tag artwork, Tag Level (grows with gifts exchanged), partner avatar, partner name, and XP bar.
 */
export const CpTagsView: React.FC<CpTagsViewProps> = ({
  ownerUsername,
  ownerAvatarUrl,
  marriageSummary,
  savedRelationshipTags = [],
  onOpenCoupleHome,
  onOpenUserProfile,
  onSelectTag,
  onAddTag,
  theme = 'dark',
}) => {
  const isLight = theme === 'light';
  const daysTogether = computeMarriedDays(marriageSummary?.marriedAt);
  const cpLevel = marriageSummary?.loveLevel || 1;
  const lovePoints = marriageSummary?.lovePoints || 0;

  // Map each of the 8 official relationship tag IDs to its highest-level / most recent won bond
  const bestTagById = new Map<string, UserSavedRelationshipTag>();
  for (const tag of savedRelationshipTags) {
    const rawKey = String(tag.tagId || '').toLowerCase();
    const key = rawKey === 'sis' ? 'siblings' : rawKey === 'confidant' ? 'confident' : rawKey;
    const existing = bestTagById.get(key);
    const coins = tag.giftCoinsTotal ?? tag.winningBid ?? 0;
    const existingCoins = existing ? existing.giftCoinsTotal ?? existing.winningBid ?? 0 : -1;
    if (!existing || coins > existingCoins) {
      bestTagById.set(key, tag);
    }
  }

  // Exclusive relationships = active CP partner + top 2 highest-level relationship tags
  const exclusiveBonds = [...savedRelationshipTags]
    .sort((a, b) => (b.giftCoinsTotal ?? b.winningBid ?? 0) - (a.giftCoinsTotal ?? a.winningBid ?? 0))
    .slice(0, 2);

  return (
    <div className="space-y-5">
      {/* Header label: "X's tags" */}
      <div className="flex items-center justify-between">
        <div>
          <h3 className={`text-base font-extrabold font-display flex items-center gap-2 ${isLight ? 'text-[#111827]' : 'text-white'}`}>
            <Sparkles className={`w-4 h-4 ${isLight ? 'text-amber-500' : 'text-amber-300'}`} />
            {ownerUsername}&apos;s tags
          </h3>
          <p className={`text-[11px] ${isLight ? 'text-[#6B7280]' : 'text-[#91A1B5]'}`}>
            CP bond, exclusive relationships &amp; gift-leveled tags
          </p>
        </div>
        <span
          className={`px-2.5 py-1 rounded-full text-[10px] font-bold font-mono-num ${
            isLight
              ? 'bg-[#FFF8E6] border border-[#F3DFA8] text-[#92400E]'
              : 'bg-white/[0.06] border border-white/10 text-amber-200'
          }`}
        >
          {bestTagById.size}/8 Unlocked
        </span>
      </div>

      {/* === 1. BIG LUXURY CP CARD === */}
      {marriageSummary ? (
        <div
          onClick={onOpenCoupleHome}
          role={onOpenCoupleHome ? 'button' : undefined}
          tabIndex={onOpenCoupleHome ? 0 : undefined}
          className={`relative rounded-3xl overflow-hidden border border-rose-300/35 shadow-[0_18px_48px_rgba(0,0,0,0.55)] ${
            onOpenCoupleHome ? 'cursor-pointer hover:border-amber-300/55 transition-colors' : ''
          }`}
        >
          <img
            src={cpCardBackdrop}
            alt="CP Royal Stage"
            referrerPolicy="no-referrer"
            className="absolute inset-0 w-full h-full object-cover opacity-55 scale-110"
          />
          <div
            className="absolute inset-0"
            style={{
              background:
                'linear-gradient(135deg, rgba(16,12,38,0.82) 0%, rgba(68,16,58,0.68) 48%, rgba(16,24,52,0.86) 100%)',
            }}
          />

          <div className="relative z-10 p-5 space-y-4">
            {/* Top row: CP LV badge + Days Together */}
            <div className="flex items-center justify-between gap-2">
              <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-gradient-to-r from-amber-400/25 via-rose-500/25 to-fuchsia-500/25 border border-amber-300/45 shadow-[0_0_16px_rgba(251,191,36,0.3)]">
                <Crown className="w-3.5 h-3.5 text-amber-300" />
                <span className="text-[11px] font-extrabold tracking-wider text-amber-100">
                  CP LV.{cpLevel}
                </span>
              </div>
              <span className="px-3 py-1 rounded-full bg-black/45 border border-white/15 text-[11px] font-semibold text-rose-100">
                Be together <span className="font-extrabold text-amber-200 font-mono-num">{daysTogether}</span>{' '}
                {daysTogether === 1 ? 'day' : 'days'}
              </span>
            </div>

            {/* Center Heart-Framed Dual Avatars + REAL Ring in exact middle */}
            <div className="relative py-2 flex items-center justify-center gap-3">
              {/* Soft heart glow behind the pair */}
              <div
                className="pointer-events-none absolute w-48 h-28 rounded-full blur-2xl"
                style={{
                  background:
                    'radial-gradient(circle, rgba(251,113,133,0.42) 0%, rgba(253,224,71,0.18) 55%, transparent 80%)',
                }}
              />

              {/* Left Avatar */}
              <div className="relative z-10 flex flex-col items-center w-24">
                <div className="relative w-16 h-16 rounded-full p-[2.5px] bg-gradient-to-tr from-rose-400 via-amber-300 to-fuchsia-400 shadow-[0_0_20px_rgba(251,113,133,0.55)]">
                  {ownerAvatarUrl ? (
                    <img
                      src={ownerAvatarUrl}
                      alt={ownerUsername}
                      referrerPolicy="no-referrer"
                      className="w-full h-full rounded-full object-cover bg-[#0D1322]"
                    />
                  ) : (
                    <div className="w-full h-full rounded-full bg-[#152133] flex items-center justify-center text-lg font-bold text-white">
                      {ownerUsername.slice(0, 1).toUpperCase()}
                    </div>
                  )}
                  <Heart className="w-4 h-4 text-rose-400 fill-rose-400 absolute -bottom-1 -right-0.5 drop-shadow-[0_0_6px_rgba(244,63,94,0.9)]" />
                </div>
                <span className="mt-1.5 text-xs font-bold text-white truncate max-w-[92px]">
                  {ownerUsername}
                </span>
              </div>

              {/* REAL Purchased / Equipped Ring in the EXACT center */}
              <div className="relative z-20 flex flex-col items-center shrink-0">
                <div className="w-16 h-16 rounded-full bg-white/[0.08] border border-amber-300/45 flex items-center justify-center shadow-[0_0_24px_rgba(251,191,36,0.4)]">
                  <RingCollectionArtwork ring={marriageSummary.ring} size="md" />
                </div>
                <span className="mt-1 text-[10px] font-bold text-amber-200 truncate max-w-[110px]">
                  {marriageSummary.ring?.name || 'Couple Ring'}
                </span>
              </div>

              {/* Right Partner Avatar */}
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  if (marriageSummary.partner?.uid) {
                    onOpenUserProfile?.(marriageSummary.partner.uid);
                  }
                }}
                className="relative z-10 flex flex-col items-center w-24 focus:outline-none"
              >
                <div className="relative w-16 h-16 rounded-full p-[2.5px] bg-gradient-to-tr from-sky-300 via-amber-300 to-rose-400 shadow-[0_0_20px_rgba(56,189,248,0.45)]">
                  {marriageSummary.partner?.avatarUrl ? (
                    <img
                      src={marriageSummary.partner.avatarUrl}
                      alt={marriageSummary.partner.username}
                      referrerPolicy="no-referrer"
                      className="w-full h-full rounded-full object-cover bg-[#0D1322]"
                    />
                  ) : (
                    <div className="w-full h-full rounded-full bg-[#152133] flex items-center justify-center text-lg font-bold text-white">
                      {(marriageSummary.partner?.username || 'P').slice(0, 1).toUpperCase()}
                    </div>
                  )}
                  <Heart className="w-4 h-4 text-rose-400 fill-rose-400 absolute -bottom-1 -left-0.5 drop-shadow-[0_0_6px_rgba(244,63,94,0.9)]" />
                </div>
                <span className="mt-1.5 text-xs font-bold text-white truncate max-w-[92px]">
                  {marriageSummary.partner?.username || 'Partner'}
                </span>
              </button>
            </div>

            {/* Bottom CP Stats */}
            <div className="flex items-center justify-between gap-2 pt-1 border-t border-white/10 text-[11px]">
              <span className="text-rose-200 font-semibold flex items-center gap-1">
                <Heart className="w-3.5 h-3.5 fill-rose-400 text-rose-400" />
                Love <span className="font-mono-num text-white font-bold">{lovePoints.toLocaleString()}</span>
              </span>
              <span className="text-amber-200 font-semibold">
                Blessing{' '}
                <span className="font-mono-num text-white font-bold">
                  {(marriageSummary.blessingPoints || 0).toLocaleString()}
                </span>
              </span>
            </div>
          </div>
        </div>
      ) : (
        <div
          className={`rounded-2xl border border-dashed p-4 text-center space-y-1.5 ${
            isLight
              ? 'border-[#F3D1DA] bg-[#FFF8FA]'
              : 'border-rose-400/25 bg-[#101829]/80'
          }`}
        >
          <div
            className={`w-10 h-10 rounded-full mx-auto flex items-center justify-center ${
              isLight
                ? 'bg-[#FFE4EC] border border-[#FBCFE8]'
                : 'bg-rose-500/15 border border-rose-400/30'
            }`}
          >
            <Heart className={`w-5 h-5 ${isLight ? 'text-[#EC4899]' : 'text-rose-300'}`} />
          </div>
          <p className={`text-xs font-bold ${isLight ? 'text-[#111827]' : 'text-white'}`}>
            No CP Bond Yet
          </p>
          <p className={`text-[11px] ${isLight ? 'text-[#6B7280]' : 'text-[#91A1B5]'}`}>
            Propose with a Ring from the Ring Shop to unlock the luxury CP card &amp; Couple Home.
          </p>
        </div>
      )}

      {/* === 2. EXCLUSIVE RELATIONSHIPS === */}
      {(marriageSummary || exclusiveBonds.length > 0) && (
        <div className="space-y-2.5">
          <h4
            className={`text-xs font-extrabold uppercase tracking-[0.14em] ${
              isLight ? 'text-[#6B7280]' : 'text-[#91A1B5]'
            }`}
          >
            Exclusive Relationship
          </h4>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {marriageSummary && (
              <button
                type="button"
                onClick={onOpenCoupleHome}
                className="flex items-center gap-3 py-2 px-1.5 text-left cursor-pointer bg-transparent hover:scale-[1.01] transition-transform"
              >
                <div className="shrink-0 drop-shadow-[0_6px_14px_rgba(244,63,94,0.3)]">
                  <RingCollectionArtwork ring={marriageSummary.ring} size="sm" animate={false} />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <span className={`text-xs font-extrabold ${isLight ? 'text-[#B45309]' : 'text-amber-200'}`}>
                      CP Soulmate
                    </span>
                    <span
                      className={`text-[10px] font-bold font-mono-num ${
                        isLight ? 'text-[#BE185D]' : 'text-rose-300'
                      }`}
                    >
                      LV.{cpLevel}
                    </span>
                  </div>
                  <p className={`text-xs font-semibold truncate ${isLight ? 'text-[#111827]' : 'text-white'}`}>
                    {marriageSummary.partner?.username}
                  </p>
                  <p className={`text-[10px] ${isLight ? 'text-[#6B7280]' : 'text-[#91A1B5]'}`}>
                    {daysTogether} {daysTogether === 1 ? 'day' : 'days'} together
                  </p>
                </div>
              </button>
            )}

            {exclusiveBonds.map((bond) => {
              const lvlInfo = computeRelationshipTagLevel(bond.giftCoinsTotal ?? bond.winningBid ?? 0);
              return (
                <button
                  key={bond.id}
                  type="button"
                  onClick={() =>
                    onSelectTag ? onSelectTag(bond) : onOpenUserProfile?.(bond.partnerUid)
                  }
                  className="flex items-center gap-3 py-2 px-1.5 text-left cursor-pointer bg-transparent hover:scale-[1.01] transition-transform"
                >
                  <div className="shrink-0 drop-shadow-[0_6px_14px_rgba(0,0,0,0.28)]">
                    <RelationshipTagIconSvg tagId={bond.tagId} size={42} />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <span className={`text-xs font-extrabold truncate ${isLight ? 'text-[#111827]' : 'text-white'}`}>
                        {bond.tagLabel === 'Confident' ? 'Confidant' : bond.tagLabel}
                      </span>
                      <span
                        className={`text-[10px] font-bold font-mono-num ${
                          isLight ? 'text-[#B45309]' : 'text-amber-300'
                        }`}
                      >
                        Lv.{lvlInfo.level}
                      </span>
                    </div>
                    <p className={`text-xs truncate ${isLight ? 'text-[#4B5563]' : 'text-[#C7D0DA]'}`}>
                      {bond.partnerName}
                    </p>
                    <p className={`text-[10px] font-mono-num ${isLight ? 'text-[#8A94A6]' : 'text-[#91A1B5]'}`}>
                      {(bond.giftCoinsTotal ?? bond.winningBid ?? 0).toLocaleString()} gift pts
                    </p>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* === 3. ALL 8 RELATIONSHIP TAG ITEMS (TRANSPARENT FLOATING) === */}
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <h4
            className={`text-xs font-extrabold uppercase tracking-[0.14em] ${
              isLight ? 'text-[#6B7280]' : 'text-[#91A1B5]'
            }`}
          >
            Relationship Tags (8)
          </h4>
          <span className={`text-[10px] flex items-center gap-1 ${isLight ? 'text-[#6B7280]' : 'text-[#91A1B5]'}`}>
            <Gift className={`w-3 h-3 ${isLight ? 'text-amber-500' : 'text-amber-300'}`} />
            Levels grow with gifts
          </span>
        </div>

        <div className="grid grid-cols-2 gap-x-3 gap-y-4">
          {RELATIONSHIP_TAG_DEFS.map((tagDef) => {
            const bound = bestTagById.get(tagDef.id);
            const giftCoins = bound ? Math.max(0, bound.giftCoinsTotal ?? bound.winningBid ?? 0) : 0;
            const lvl = computeRelationshipTagLevel(giftCoins);
            const isHighTier = Boolean(bound && lvl.level >= 6);

            return (
              <div
                key={tagDef.id}
                onClick={() => {
                  if (bound) {
                    if (onSelectTag) onSelectTag(bound);
                    else if (bound.partnerUid) onOpenUserProfile?.(bound.partnerUid);
                  } else if (onAddTag) {
                    onAddTag(tagDef.id);
                  }
                }}
                className={`relative py-2 px-1 bg-transparent transition-transform ${
                  bound || onAddTag ? 'cursor-pointer hover:-translate-y-0.5' : 'opacity-75'
                }`}
              >
                {/* Soft ambient aura behind floating tag art (transparent edges, zero box) */}
                {bound && (
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute top-0 left-0 w-14 h-14 rounded-full blur-xl opacity-45"
                    style={{
                      background: isHighTier
                        ? 'radial-gradient(circle, rgba(245,196,81,0.75) 0%, transparent 72%)'
                        : `radial-gradient(circle, ${tagDef.glowHex} 0%, transparent 72%)`,
                    }}
                  />
                )}

                {/* Top Row: Floating Tag Emblem + Name + Level */}
                <div className="relative z-10 flex items-center gap-2.5 min-w-0">
                  <div
                    className={`w-12 h-12 flex items-center justify-center shrink-0 bg-transparent ${
                      bound
                        ? 'drop-shadow-[0_6px_14px_rgba(0,0,0,0.32)]'
                        : 'opacity-45 grayscale-[30%]'
                    }`}
                  >
                    <RelationshipTagIconSvg tagId={tagDef.id} size={46} />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className={`text-xs font-extrabold truncate ${isLight ? 'text-[#111827]' : 'text-white'}`}>
                      {tagDef.label}
                    </p>
                    <span
                      className="inline-block text-[10px] font-extrabold font-mono-num"
                      style={{
                        color: bound
                          ? isHighTier
                            ? '#D97706'
                            : isLight
                              ? '#B45309'
                              : '#FDE68A'
                          : isLight
                            ? '#8A94A6'
                            : '#91A1B5',
                      }}
                    >
                      {bound ? `Lv.${lvl.level}` : 'Tap to add'}
                    </span>
                  </div>
                </div>

                {/* Partner Avatar + Name or Empty Prompt */}
                {bound ? (
                  <div className="relative z-10 mt-2 space-y-1.5 pl-1">
                    <div className="flex items-center gap-2">
                      {bound.partnerAvatar ? (
                        <img
                          src={bound.partnerAvatar}
                          alt={bound.partnerName}
                          referrerPolicy="no-referrer"
                          className={`w-6 h-6 rounded-full object-cover shrink-0 ${
                            isHighTier ? 'ring-1.5 ring-amber-400/90' : 'ring-1 ring-white/30'
                          }`}
                        />
                      ) : (
                        <div
                          className={`w-6 h-6 rounded-full flex items-center justify-center text-[10px] font-bold shrink-0 ${
                            isLight
                              ? 'bg-[#F3E7C9] text-[#78350F]'
                              : 'bg-[#1C2A40] text-white'
                          }`}
                        >
                          {bound.partnerName.slice(0, 1).toUpperCase()}
                        </div>
                      )}
                      <div className="min-w-0 flex-1">
                        <p className={`text-[11px] font-bold truncate ${isLight ? 'text-[#111827]' : 'text-white'}`}>
                          {bound.partnerName}
                        </p>
                        {bound.customText && (
                          <p className={`text-[9px] truncate ${isLight ? 'text-[#6B7280]' : 'text-[#C7D0DA]'}`}>
                            {bound.customText}
                          </p>
                        )}
                      </div>
                    </div>

                    {/* Gift-based Tag Level XP Progress Bar */}
                    <div className="space-y-0.5">
                      <div className={`h-1 rounded-full overflow-hidden ${isLight ? 'bg-black/10' : 'bg-white/15'}`}>
                        <div
                          className="h-full rounded-full transition-all duration-300"
                          style={{
                            width: `${Math.max(4, lvl.progressPct)}%`,
                            background: isLight
                              ? 'linear-gradient(90deg, #F59E0B, #D97706)'
                              : `linear-gradient(90deg, ${tagDef.color}, ${tagDef.secondaryColor})`,
                          }}
                        />
                      </div>
                      <div
                        className={`flex items-center justify-between text-[9px] font-mono-num ${
                          isLight ? 'text-[#6B7280]' : 'text-[#91A1B5]'
                        }`}
                      >
                        <span>{giftCoins.toLocaleString()} pts</span>
                        <span>
                          {lvl.nextLevelCoins ? `Next ${lvl.nextLevelCoins.toLocaleString()}` : 'MAX'}
                        </span>
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="relative z-10 mt-1.5 pl-1">
                    <p className={`text-[10px] leading-snug ${isLight ? 'text-[#6B7280]' : 'text-[#91A1B5]'}`}>
                      {tagDef.subtitle}
                    </p>
                    <p className={`mt-0.5 text-[9px] font-semibold ${isLight ? 'text-[#D97706]' : 'text-sky-300/80'}`}>
                      {onAddTag ? '+ Send Tag Request' : 'Send from Gift Panel > Tags'}
                    </p>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};
