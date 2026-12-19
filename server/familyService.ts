import crypto from 'crypto';
import {
  FAMILY_CONFIG,
  FAMILY_COUNTRY_TAGS,
  FAMILY_DAILY_CHESTS,
  FAMILY_DAILY_TASKS,
  FAMILY_EMBLEM_BY_ID,
  FAMILY_EMBLEM_PRESETS,
  FAMILY_TAG_TIERS,
  getFamilyLevelConfig,
  getFamilyTagTierConfig,
  getIstWeekKey,
  resolveEffectiveFamilyTagTier,
  resolveFamilyLevelFromActiveness,
  type FamilyJoinMode,
  type FamilyRole,
  type FamilyTaskId,
} from '../src/config/familyConfig';
import { getIstDateKey } from '../src/config/dailyRewardsConfig';
import { awardGiftSpendLevelPoints } from './levelService.ts';
import { recordGuardPointsFromGift } from './guardService.ts';
import type {
  FamilyApplicationRecord,
  FamilyAuditLogRecord,
  FamilyChatMessageRecord,
  FamilyDetailResponse,
  FamilyHubListItem,
  FamilyMemberDetailView,
  FamilyNewsItem,
  FamilyWorldNewsItem,
  RivoFamilyRecord,
} from '../src/types/rivo';
import {
  awardServerFreeCoins,
  computeCharmTier,
  getEffectiveChatBubbleId,
  getStore,
  getWallet,
  persistStore,
  sendOfficialMessage,
  touchMeaningfulActivity,
} from './store';
import { evaluateUserCollectibleBadges } from './collectibleBadgesEngine';

// ----------------------------------------------------------------------------
// MODERATION, URL VALIDATION & RATE LIMITS
// ----------------------------------------------------------------------------
const BLOCKED_TERMS = [
  'fuck',
  'shit',
  'bitch',
  'asshole',
  'bastard',
  'cunt',
  'slut',
  'whore',
  'nigger',
  'faggot',
  'rape',
  'kill yourself',
  'kys',
  'porn',
  'xxx',
  'nude',
  'scam',
  'hack coins',
  'free coins hack',
  'casino',
  'betting',
  'gambling',
  'whatsapp.com',
  't.me/',
];

export function moderateFamilyText(
  raw: unknown,
  fieldLabel: string,
  opts: { min?: number; max: number; allowEmpty?: boolean }
): string {
  const cleaned = String(raw ?? '')
    .replace(/<[^>]*>/g, '')
    .replace(/[\u0000-\u001F\u007F]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!cleaned) {
    if (opts.allowEmpty) return '';
    throw new Error(`${fieldLabel} cannot be empty.`);
  }
  if (opts.min && cleaned.length < opts.min) {
    throw new Error(`${fieldLabel} must be at least ${opts.min} characters.`);
  }
  if (cleaned.length > opts.max) {
    throw new Error(`${fieldLabel} cannot exceed ${opts.max} characters.`);
  }
  const lower = cleaned.toLowerCase();
  for (const term of BLOCKED_TERMS) {
    if (lower.includes(term)) {
      throw new Error(`${fieldLabel} contains restricted words. Please choose respectful text.`);
    }
  }
  if (/https?:\/\/|www\./i.test(cleaned)) {
    throw new Error(`${fieldLabel} cannot contain external links.`);
  }
  return cleaned;
}

export function validateSafeFamilyEmblemUrl(rawUrl?: string | null): string | null {
  if (rawUrl === undefined || rawUrl === null) return null;
  const trimmed = String(rawUrl).trim();
  if (!trimmed) return null;
  if (trimmed.length > 600) {
    throw new Error('Emblem image URL is too long.');
  }
  if (trimmed.startsWith('/')) {
    if (trimmed.startsWith('//') || trimmed.includes('..') || trimmed.includes('\\')) {
      throw new Error('Invalid emblem image path.');
    }
    if (!/^\/(assets|uploads|api\/media)\/[a-zA-Z0-9._\-\/]+$/.test(trimmed)) {
      throw new Error('Emblem image path must be an uploaded RIVO media or asset path.');
    }
    return trimmed;
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error('Emblem image URL must be a valid https:// URL.');
  }
  if (parsed.protocol !== 'https:') {
    throw new Error('Emblem image URL must use https://.');
  }
  const host = parsed.hostname.toLowerCase();
  if (
    host === 'localhost' ||
    host === '0.0.0.0' ||
    host === '::1' ||
    host === '[::1]' ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    /^127\./.test(host) ||
    /^10\./.test(host) ||
    /^192\.168\./.test(host) ||
    /^169\.254\./.test(host) ||
    /^172\.(1[6-9]|2\d|3[0-1])\./.test(host)
  ) {
    throw new Error('Emblem image URL cannot point to a private or local address.');
  }
  return parsed.toString();
}

// Per-user server-side sliding window rate limiters
const familyRateBuckets = new Map<string, number[]>();

export function assertFamilyRateLimit(
  bucketKey: string,
  maxRequests: number,
  windowMs: number,
  friendlyMessage: string
): void {
  const now = Date.now();
  const list = (familyRateBuckets.get(bucketKey) || []).filter((ts) => now - ts < windowMs);
  if (list.length >= maxRequests) {
    throw new Error(friendlyMessage);
  }
  list.push(now);
  familyRateBuckets.set(bucketKey, list);
}

// ----------------------------------------------------------------------------
// NORMALIZATION & HELPERS
// ----------------------------------------------------------------------------
function generateNumericFamilyId(existingIds: Set<string>): string {
  for (let i = 0; i < 30; i++) {
    const candidate = String(100_000 + crypto.randomInt(0, 899_999));
    if (!existingIds.has(candidate)) return candidate;
  }
  return String(100_000 + (Date.now() % 899_999));
}

export function getFamilyMemberUids(fam: RivoFamilyRecord): string[] {
  const raw =
    Array.isArray(fam.memberIds) && fam.memberIds.length > 0
      ? fam.memberIds
      : Array.isArray(fam.memberUids)
        ? fam.memberUids
        : [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const id of raw) {
    if (typeof id === 'string' && id && !seen.has(id)) {
      seen.add(id);
      out.push(id);
    }
  }
  return out;
}

export function ensureFamilyNormalized(
  fam: RivoFamilyRecord,
  nowMs: number = Date.now()
): RivoFamilyRecord {
  const store = getStore();
  const todayIst = getIstDateKey(nowMs);
  const weekKeyIst = getIstWeekKey(nowMs);

  if (!fam.numericId) {
    const used = new Set<string>(
      (store.families || []).map((f) => f.numericId || '').filter(Boolean)
    );
    fam.numericId = generateNumericFamilyId(used);
  }

  const members = getFamilyMemberUids(fam);
  const ownerUid = fam.ownerUid || fam.founderId || members[0] || '';
  if (ownerUid && !members.includes(ownerUid)) {
    members.unshift(ownerUid);
  }
  fam.ownerUid = ownerUid;
  fam.memberIds = members;
  fam.memberUids = [...members];
  fam.memberCount = members.length;
  fam.membersCount = members.length;

  if (!fam.emblemId || !FAMILY_EMBLEM_BY_ID[fam.emblemId]) {
    fam.emblemId = FAMILY_EMBLEM_BY_ID[fam.iconKey || '']
      ? fam.iconKey!
      : FAMILY_EMBLEM_PRESETS[0].id;
  }
  if (fam.emblemImageUrl === undefined) fam.emblemImageUrl = null;
  if (!fam.slogan) fam.slogan = fam.description || 'Together we rise on RIVO.';
  if (!fam.introduction) fam.introduction = fam.description || fam.slogan;
  if (fam.announcement === undefined) fam.announcement = '';
  if (!fam.countryTag) fam.countryTag = 'GLOBAL';
  if (!fam.joinMode || !['OPEN', 'APPROVAL', 'CHARM'].includes(fam.joinMode)) {
    fam.joinMode = 'APPROVAL';
  }
  if (typeof fam.requiredCharm !== 'number' || !Number.isFinite(fam.requiredCharm)) {
    fam.requiredCharm = 0;
  }
  if (typeof fam.freeJoin !== 'boolean') {
    fam.freeJoin = fam.joinMode === 'OPEN';
  }

  if (!fam.roles || typeof fam.roles !== 'object') fam.roles = {};
  for (const uid of members) {
    if (uid === ownerUid) {
      fam.roles[uid] = 'OWNER';
    } else if (fam.roles[uid] !== 'ADMIN') {
      fam.roles[uid] = 'MEMBER';
    }
  }
  for (const uid of Object.keys(fam.roles)) {
    if (!members.includes(uid)) delete fam.roles[uid];
  }

  if (!fam.mutedMembers || typeof fam.mutedMembers !== 'object') fam.mutedMembers = {};
  for (const [uid, rec] of Object.entries(fam.mutedMembers)) {
    if (rec?.mutedUntilMs && rec.mutedUntilMs <= nowMs) {
      delete fam.mutedMembers[uid];
    }
  }

  if (!Array.isArray(fam.bannedUids)) fam.bannedUids = [];
  if (typeof fam.cumulativeActiveness !== 'number' || !Number.isFinite(fam.cumulativeActiveness)) {
    fam.cumulativeActiveness = Math.max(0, Number(fam.weeklyActiveness) || 0);
  }
  if (typeof fam.weeklyActiveness !== 'number' || !Number.isFinite(fam.weeklyActiveness)) {
    fam.weeklyActiveness = 0;
  }
  if (typeof fam.dailyActiveness !== 'number' || !Number.isFinite(fam.dailyActiveness)) {
    fam.dailyActiveness = 0;
  }

  // Daily rollover at 00:00 IST
  if (fam.dailyActivenessDateIst !== todayIst) {
    fam.dailyActivenessDateIst = todayIst;
    fam.dailyActiveness = 0;
  }
  // Weekly rollover at Monday 00:00 IST
  if (fam.weeklyResetKeyIst !== weekKeyIst) {
    fam.weeklyResetKeyIst = weekKeyIst;
    fam.weeklyActiveness = 0;
    fam.weeklyDonationsByUid = {};
    fam.weeklyContributionByUid = {};
  }

  if (typeof fam.treasuryBalanceCoins !== 'number') fam.treasuryBalanceCoins = 0;
  if (typeof fam.treasuryTotalDonatedCoins !== 'number') fam.treasuryTotalDonatedCoins = 0;
  if (!fam.weeklyDonationsByUid || typeof fam.weeklyDonationsByUid !== 'object') fam.weeklyDonationsByUid = {};
  if (!fam.totalDonationsByUid || typeof fam.totalDonationsByUid !== 'object') fam.totalDonationsByUid = {};
  if (!fam.weeklyContributionByUid || typeof fam.weeklyContributionByUid !== 'object') fam.weeklyContributionByUid = {};
  if (!fam.totalContributionByUid || typeof fam.totalContributionByUid !== 'object') fam.totalContributionByUid = {};
  if (!fam.memberJoinedAt || typeof fam.memberJoinedAt !== 'object') fam.memberJoinedAt = {};
  for (const uid of members) {
    if (!fam.memberJoinedAt[uid]) fam.memberJoinedAt[uid] = fam.createdAt || new Date(nowMs).toISOString();
  }
  if (!fam.dailyTaskCompletions || typeof fam.dailyTaskCompletions !== 'object') fam.dailyTaskCompletions = {};
  if (!fam.dailyChestClaims || typeof fam.dailyChestClaims !== 'object') fam.dailyChestClaims = {};
  if (!Array.isArray(fam.news)) fam.news = [];
  if (!Array.isArray(fam.chatMessages)) fam.chatMessages = [];
  if (!Array.isArray(fam.applications)) fam.applications = [];
  if (!Array.isArray(fam.reports)) fam.reports = [];
  if (!Array.isArray(fam.auditLogs)) fam.auditLogs = [];

  const lvlInfo = resolveFamilyLevelFromActiveness(fam.cumulativeActiveness);
  fam.level = lvlInfo.level;

  return fam;
}

export function findUserFamily(uid: string, nowMs: number = Date.now()): RivoFamilyRecord | null {
  const store = getStore();
  for (const fam of store.families || []) {
    ensureFamilyNormalized(fam, nowMs);
    if (fam.memberIds.includes(uid)) return fam;
  }
  return null;
}

export function getUserLeaveCooldownUntilMs(uid: string, nowMs: number = Date.now()): number | null {
  const store = getStore();
  const until = store.familyLeaveCooldownUntilMs?.[uid];
  if (typeof until === 'number' && until > nowMs) return until;
  return null;
}

export function countUserPendingApplications(uid: string): number {
  const store = getStore();
  let count = 0;
  for (const fam of store.families || []) {
    if (!Array.isArray(fam.applications)) continue;
    for (const app of fam.applications) {
      if (app.uid === uid && app.status === 'PENDING') count += 1;
    }
  }
  return count;
}

function getFamilyRole(fam: RivoFamilyRecord, uid: string): FamilyRole | null {
  if (!fam.memberIds.includes(uid)) return null;
  if (fam.ownerUid === uid) return 'OWNER';
  return fam.roles?.[uid] === 'ADMIN' ? 'ADMIN' : 'MEMBER';
}

function getFamilyAdminUids(fam: RivoFamilyRecord): string[] {
  return fam.memberIds.filter((uid) => {
    const r = getFamilyRole(fam, uid);
    return r === 'OWNER' || r === 'ADMIN';
  });
}

function pushFamilyNews(
  fam: RivoFamilyRecord,
  entry: Omit<FamilyNewsItem, 'id' | 'familyId' | 'createdAt'>,
  nowIso: string
): FamilyNewsItem {
  const item: FamilyNewsItem = {
    id: `fnews_${crypto.randomBytes(6).toString('hex')}`,
    familyId: fam.id,
    ...entry,
    createdAt: nowIso,
  };
  fam.news = fam.news || [];
  fam.news.unshift(item);
  if (fam.news.length > 150) fam.news.length = 150;
  return item;
}

function pushWorldFamilyNews(
  fam: RivoFamilyRecord,
  type: FamilyWorldNewsItem['type'],
  title: string,
  body: string,
  nowIso: string
): FamilyWorldNewsItem {
  const store = getStore();
  if (!Array.isArray(store.worldFamilyNews)) store.worldFamilyNews = [];
  const item: FamilyWorldNewsItem = {
    id: `wnews_${crypto.randomBytes(6).toString('hex')}`,
    type,
    familyId: fam.id,
    familyName: fam.name,
    familyEmblemId: fam.emblemId || FAMILY_EMBLEM_PRESETS[0].id,
    familyEmblemImageUrl: fam.emblemImageUrl || null,
    familyLevel: fam.level || 1,
    title,
    body,
    createdAt: nowIso,
  };
  store.worldFamilyNews.unshift(item);
  if (store.worldFamilyNews.length > 120) store.worldFamilyNews.length = 120;
  return item;
}

function pushFamilyChatSystemLine(
  fam: RivoFamilyRecord,
  content: string,
  nowIso: string,
  extra?: Partial<FamilyChatMessageRecord>
): FamilyChatMessageRecord {
  const msg: FamilyChatMessageRecord = {
    id: `fmsg_${crypto.randomBytes(6).toString('hex')}`,
    familyId: fam.id,
    kind: extra?.kind || 'SYSTEM',
    senderUid: extra?.senderUid || 'SYSTEM',
    senderName: extra?.senderName || 'Family',
    senderAvatar: extra?.senderAvatar || '',
    senderRole: extra?.senderRole || 'SYSTEM',
    senderBubbleId: extra?.senderBubbleId ?? null,
    content,
    giftMeta: extra?.giftMeta,
    donationCoins: extra?.donationCoins,
    createdAt: nowIso,
  };
  fam.chatMessages = fam.chatMessages || [];
  fam.chatMessages.push(msg);
  if (fam.chatMessages.length > 250) {
    fam.chatMessages.splice(0, fam.chatMessages.length - 250);
  }
  return msg;
}

function recordFamilyAudit(
  fam: RivoFamilyRecord,
  params: {
    actorUid: string;
    actorName: string;
    actorRole: FamilyRole;
    action: string;
    targetUid?: string;
    targetName?: string;
    summary: string;
  },
  nowIso: string
): void {
  const store = getStore();
  const entry: FamilyAuditLogRecord = {
    id: `faud_${crypto.randomBytes(5).toString('hex')}`,
    familyId: fam.id,
    actorUid: params.actorUid,
    actorName: params.actorName,
    actorRole: params.actorRole,
    action: params.action,
    targetUid: params.targetUid,
    targetName: params.targetName,
    summary: params.summary,
    createdAt: nowIso,
  };
  fam.auditLogs = fam.auditLogs || [];
  fam.auditLogs.unshift(entry);
  if (fam.auditLogs.length > 200) fam.auditLogs.length = 200;

  store.auditLogs.unshift({
    id: `aud_${crypto.randomBytes(5).toString('hex')}`,
    actorUid: params.actorUid,
    actorEmail: store.users[params.actorUid]?.email || '',
    actorRole: store.users[params.actorUid]?.adminRole || 'MODERATOR',
    action: `FAMILY_${params.action}`,
    targetType: 'USER',
    targetId: params.targetUid || fam.id,
    details: {
      familyId: fam.id,
      familyName: fam.name,
      summary: params.summary,
    },
    createdAt: nowIso,
  });
}

function addFamilyActivenessAndCheckLevelUp(
  fam: RivoFamilyRecord,
  activenessDelta: number,
  nowMs: number
): { leveledUp: boolean; oldLevel: number; newLevel: number } {
  const delta = Math.max(0, Math.floor(activenessDelta));
  const oldLevel = fam.level || 1;
  if (delta <= 0) return { leveledUp: false, oldLevel, newLevel: oldLevel };

  fam.dailyActiveness = (fam.dailyActiveness || 0) + delta;
  fam.weeklyActiveness = (fam.weeklyActiveness || 0) + delta;
  fam.cumulativeActiveness = (fam.cumulativeActiveness || 0) + delta;

  const resolved = resolveFamilyLevelFromActiveness(fam.cumulativeActiveness);
  fam.level = resolved.level;
  if (resolved.level > oldLevel) {
    const nowIso = new Date(nowMs).toISOString();
    const lvlCfg = getFamilyLevelConfig(resolved.level);
    pushFamilyNews(
      fam,
      {
        type: 'LEVEL_UP',
        title: `Reached Family Level ${resolved.level}!`,
        body: `${fam.name} leveled up to Lv.${resolved.level} — unlocked ${lvlCfg.perkSummary}.`,
      },
      nowIso
    );
    pushWorldFamilyNews(
      fam,
      'LEVEL_UP',
      `${fam.name} reached Level ${resolved.level}!`,
      `${fam.name} upgraded to Lv.${resolved.level} (${lvlCfg.memberLimit} member slots · ${lvlCfg.bannerFrameName}).`,
      nowIso
    );
    pushFamilyChatSystemLine(
      fam,
      `Congratulations! ${fam.name} reached Level ${resolved.level} (${lvlCfg.perkSummary}).`,
      nowIso
    );
    return { leveledUp: true, oldLevel, newLevel: resolved.level };
  }
  return { leveledUp: false, oldLevel, newLevel: oldLevel };
}

function addMemberContribution(
  fam: RivoFamilyRecord,
  uid: string,
  delta: number
): void {
  const safe = Math.max(0, Math.floor(delta));
  if (safe <= 0) return;
  fam.weeklyContributionByUid = fam.weeklyContributionByUid || {};
  fam.totalContributionByUid = fam.totalContributionByUid || {};
  fam.weeklyContributionByUid[uid] = (fam.weeklyContributionByUid[uid] || 0) + safe;
  fam.totalContributionByUid[uid] = (fam.totalContributionByUid[uid] || 0) + safe;
}

function canUserDirectJoinFamily(
  fam: RivoFamilyRecord,
  userCharmPoints: number
): boolean {
  if (fam.joinMode === 'OPEN') return true;
  if (fam.joinMode === 'CHARM' && fam.freeJoin && userCharmPoints >= (fam.requiredCharm || 0)) {
    return true;
  }
  return false;
}

function toFamilyHubItem(
  fam: RivoFamilyRecord,
  viewerUid: string,
  viewerCharm: number
): FamilyHubListItem {
  const lvlCfg = getFamilyLevelConfig(fam.level || 1);
  const effectiveTier = resolveEffectiveFamilyTagTier(fam.level || 1, fam.selectedTagTier);
  const displayTag = (fam.customTagLabel || fam.tag || fam.name).slice(
    0,
    FAMILY_CONFIG.profileTagMaxLength
  );
  const isMember = fam.memberIds.includes(viewerUid);
  const hasPendingApplication = (fam.applications || []).some(
    (a) => a.uid === viewerUid && a.status === 'PENDING'
  );
  return {
    id: fam.id,
    numericId: fam.numericId || fam.id.slice(-6),
    name: fam.name,
    emblemId: fam.emblemId || FAMILY_EMBLEM_PRESETS[0].id,
    emblemImageUrl: fam.emblemImageUrl || null,
    level: fam.level || 1,
    memberCount: fam.memberIds.length,
    memberLimit: lvlCfg.memberLimit,
    slogan: fam.slogan || fam.description || '',
    countryTag: fam.countryTag || 'GLOBAL',
    joinMode: fam.joinMode || 'APPROVAL',
    requiredCharm: fam.requiredCharm || 0,
    freeJoin: Boolean(fam.freeJoin),
    weeklyActiveness: fam.weeklyActiveness || 0,
    cumulativeActiveness: fam.cumulativeActiveness || 0,
    ownerUid: fam.ownerUid || fam.founderId,
    ownerName: fam.ownerName || fam.founderName,
    ownerAvatar: fam.ownerAvatar || '',
    isMember,
    hasPendingApplication,
    canDirectJoin: canUserDirectJoinFamily(fam, viewerCharm),
    tagBg: lvlCfg.tagBg,
    tagBorder: lvlCfg.tagBorder,
    tagText: lvlCfg.tagText,
    tag: displayTag,
    tagTier: effectiveTier,
    customTagLabel: fam.customTagLabel || null,
  };
}

// ----------------------------------------------------------------------------
// 1. HUB LISTING
// ----------------------------------------------------------------------------
export function listFamilyHub(
  viewerUid: string,
  options: { search?: string } = {}
): {
  myFamily: FamilyHubListItem | null;
  families: FamilyHubListItem[];
  creationFeeCoins: number;
  minCreateUserLevel: number;
  pendingApplicationsCount: number;
  leaveCooldownUntilMs: number | null;
} {
  const store = getStore();
  const nowMs = Date.now();
  const viewer = store.users[viewerUid];
  const viewerCharm = Math.max(0, Number(viewer?.charmPoints) || 0);
  const search = String(options.search || '').trim().toLowerCase();

  const normalized = (store.families || []).map((f) => ensureFamilyNormalized(f, nowMs));
  const myFamRecord = normalized.find((f) => f.memberIds.includes(viewerUid)) || null;

  let filtered = normalized;
  if (search) {
    filtered = normalized.filter(
      (f) =>
        f.name.toLowerCase().includes(search) ||
        String(f.numericId || '').toLowerCase().includes(search) ||
        String(f.slogan || '').toLowerCase().includes(search) ||
        String(f.countryTag || '').toLowerCase().includes(search)
    );
  }

  filtered.sort(
    (a, b) =>
      (b.weeklyActiveness || 0) - (a.weeklyActiveness || 0) ||
      (b.cumulativeActiveness || 0) - (a.cumulativeActiveness || 0) ||
      b.memberIds.length - a.memberIds.length
  );

  return {
    myFamily: myFamRecord ? toFamilyHubItem(myFamRecord, viewerUid, viewerCharm) : null,
    families: filtered.map((f) => toFamilyHubItem(f, viewerUid, viewerCharm)),
    creationFeeCoins: FAMILY_CONFIG.creationFeeCoins,
    minCreateUserLevel: FAMILY_CONFIG.minCreateUserLevel,
    pendingApplicationsCount: countUserPendingApplications(viewerUid),
    leaveCooldownUntilMs: getUserLeaveCooldownUntilMs(viewerUid, nowMs),
  };
}

// ----------------------------------------------------------------------------
// 2. CREATE FAMILY (LEVEL >= 10, NOT IN A FAMILY, 5,000 RIVO COINS)
// ----------------------------------------------------------------------------
export function createFamily(params: {
  actorUid: string;
  name: string;
  emblemId?: string;
  emblemImageUrl?: string | null;
  slogan?: string;
  introduction?: string;
  joinMode?: FamilyJoinMode;
  requiredCharm?: number;
  countryTag?: string;
  idempotencyKey: string;
}): {
  duplicate: boolean;
  family: RivoFamilyRecord;
  wallet: ReturnType<typeof getWallet>;
  transaction: any;
} {
  const store = getStore();
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const user = store.users[params.actorUid];
  if (!user) throw new Error('User account not found.');

  const idemKey = String(params.idempotencyKey || '').trim();
  if (!idemKey) throw new Error('Missing creation idempotency key.');

  const fullIdemKey = `family_create:${user.uid}:${idemKey}`;
  if (store.usedIdempotencyKeys[fullIdemKey]) {
    const existing = store.families.find(
      (f) => f.id === store.usedIdempotencyKeys[fullIdemKey].resultId
    );
    if (existing) {
      return {
        duplicate: true,
        family: ensureFamilyNormalized(existing, nowMs),
        wallet: getWallet(user.uid),
        transaction: null,
      };
    }
  }

  assertFamilyRateLimit(
    `create:${user.uid}`,
    3,
    3_600_000,
    'Too many family creation attempts. Please wait before trying again.'
  );

  // Requirement 1: User level >= 10
  if ((user.userLevel || 1) < FAMILY_CONFIG.minCreateUserLevel) {
    throw new Error(
      `You need User Level ${FAMILY_CONFIG.minCreateUserLevel} or higher to create a Family (your level: Lv.${user.userLevel || 1}).`
    );
  }

  // Requirement 2: Not already in a family
  if (findUserFamily(user.uid, nowMs)) {
    throw new Error('You are already in a Family. Leave your current Family first.');
  }

  // 24-hour rejoin cooldown check
  const cooldownUntil = getUserLeaveCooldownUntilMs(user.uid, nowMs);
  if (cooldownUntil) {
    const hrs = Math.max(1, Math.ceil((cooldownUntil - nowMs) / 3_600_000));
    throw new Error(`You can join or create a new Family in ${hrs} hour${hrs > 1 ? 's' : ''}.`);
  }

  // Moderated fields
  const cleanName = moderateFamilyText(params.name, 'Family name', {
    min: FAMILY_CONFIG.nameMinLength,
    max: FAMILY_CONFIG.nameMaxLength,
  });
  const cleanSlogan = moderateFamilyText(
    params.slogan || 'United by voice and friendship.',
    'Slogan',
    { min: 2, max: FAMILY_CONFIG.sloganMaxLength }
  );
  const cleanIntro = moderateFamilyText(
    params.introduction || cleanSlogan,
    'Introduction',
    { min: 2, max: FAMILY_CONFIG.introMaxLength }
  );

  // Unique family name (case-insensitive)
  const dup = (store.families || []).find(
    (f) => f.name.toLowerCase() === cleanName.toLowerCase()
  );
  if (dup) {
    throw new Error('A Family with that name already exists. Please choose a unique name.');
  }

  const emblemId =
    params.emblemId && FAMILY_EMBLEM_BY_ID[params.emblemId]
      ? params.emblemId
      : FAMILY_EMBLEM_PRESETS[0].id;
  const emblemImageUrl = validateSafeFamilyEmblemUrl(params.emblemImageUrl);

  const joinMode: FamilyJoinMode =
    params.joinMode === 'OPEN' || params.joinMode === 'CHARM' ? params.joinMode : 'APPROVAL';
  const requiredCharm =
    joinMode === 'CHARM'
      ? Math.max(0, Math.min(50_000_000, Math.floor(Number(params.requiredCharm) || 0)))
      : 0;
  const validCountries = new Set<string>(FAMILY_COUNTRY_TAGS.map((c) => c.code));
  const countryTag = validCountries.has(String(params.countryTag || 'GLOBAL').toUpperCase())
    ? String(params.countryTag || 'GLOBAL').toUpperCase()
    : 'GLOBAL';

  // Requirement 3: Fee of 5,000 RIVO Coins
  const fee = FAMILY_CONFIG.creationFeeCoins;
  const wallet = getWallet(user.uid);
  if (wallet.balance < fee) {
    throw new Error(
      `Insufficient RIVO Coins. Creating a Family costs ${fee.toLocaleString()} RIVO Coins (your balance: ${wallet.balance.toLocaleString()}).`
    );
  }

  const balanceBefore = wallet.balance;
  wallet.balance -= fee;
  wallet.totalSpent += fee;
  wallet.updatedAt = nowIso;

  const familyId = `fam_${crypto.randomBytes(7).toString('hex')}`;
  const usedNumeric = new Set<string>(
    (store.families || []).map((f) => f.numericId || '').filter(Boolean)
  );
  const numericId = generateNumericFamilyId(usedNumeric);

  const wtx = {
    id: `tx_fam_${crypto.randomBytes(6).toString('hex')}`,
    uid: user.uid,
    type: 'FAMILY_CREATION' as const,
    amount: -fee,
    balanceBefore,
    balanceAfter: wallet.balance,
    idempotencyKey: fullIdemKey,
    referenceId: familyId,
    description: `Created RIVO Family: ${cleanName} (${fee.toLocaleString()} RIVO Coins)`,
    createdAt: nowIso,
  };
  store.walletTransactions.unshift(wtx);

  // Clear any pending applications the creator had elsewhere
  for (const other of store.families || []) {
    if (Array.isArray(other.applications)) {
      other.applications = other.applications.filter(
        (a) => !(a.uid === user.uid && a.status === 'PENDING')
      );
    }
  }

  const family: RivoFamilyRecord = {
    id: familyId,
    numericId,
    name: cleanName,
    tag: cleanName.slice(0, FAMILY_CONFIG.profileTagMaxLength),
    description: cleanSlogan,
    slogan: cleanSlogan,
    introduction: cleanIntro,
    announcement: `Welcome to ${cleanName}! Stay active, complete daily tasks, and grow together.`,
    announcementUpdatedAt: nowIso,
    announcementUpdatedBy: user.username,
    iconKey: emblemId,
    emblemId,
    emblemImageUrl,
    countryTag,
    joinMode,
    requiredCharm,
    freeJoin: joinMode === 'OPEN',
    founderId: user.uid,
    founderName: user.username,
    ownerUid: user.uid,
    ownerName: user.username,
    ownerAvatar: user.avatarUrl || '',
    memberIds: [user.uid],
    memberUids: [user.uid],
    memberCount: 1,
    membersCount: 1,
    roles: { [user.uid]: 'OWNER' },
    mutedMembers: {},
    bannedUids: [],
    level: 1,
    cumulativeActiveness: 0,
    weeklyActiveness: 0,
    dailyActiveness: 0,
    dailyActivenessDateIst: getIstDateKey(nowMs),
    weeklyResetKeyIst: getIstWeekKey(nowMs),
    treasuryBalanceCoins: 0,
    treasuryTotalDonatedCoins: 0,
    weeklyDonationsByUid: {},
    totalDonationsByUid: {},
    weeklyContributionByUid: {},
    totalContributionByUid: {},
    memberJoinedAt: { [user.uid]: nowIso },
    lastNameChangedAt: null,
    voiceRoomId: null,
    dailyTaskCompletions: {},
    dailyChestClaims: {},
    news: [],
    chatMessages: [],
    applications: [],
    reports: [],
    auditLogs: [],
    creationFeeCoins: fee,
    visibility: 'PUBLIC',
    walletTransactionId: wtx.id,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  pushFamilyNews(
    family,
    {
      type: 'SYSTEM',
      title: `${cleanName} Founded`,
      body: `${user.username} founded ${cleanName} (ID: ${numericId}).`,
      actorUid: user.uid,
      actorName: user.username,
    },
    nowIso
  );
  pushWorldFamilyNews(
    family,
    'FOUNDED',
    `New Family: ${cleanName}`,
    `${user.username} founded ${cleanName} (ID: ${numericId}).`,
    nowIso
  );
  pushFamilyChatSystemLine(
    family,
    `${user.username} created ${cleanName}. Welcome to the Family Group Chat!`,
    nowIso
  );
  recordFamilyAudit(
    family,
    {
      actorUid: user.uid,
      actorName: user.username,
      actorRole: 'OWNER',
      action: 'CREATE_FAMILY',
      summary: `Created family ${cleanName} (fee ${fee.toLocaleString()} RIVO Coins)`,
    },
    nowIso
  );

  store.families.unshift(family);
  store.usedIdempotencyKeys[fullIdemKey] = { resultId: familyId, createdAt: nowIso };
  touchMeaningfulActivity(user.uid);
  persistStore();

  return { duplicate: false, family, wallet, transaction: wtx };
}

// ----------------------------------------------------------------------------
// 3. JOIN OR APPLY FLOW
// ----------------------------------------------------------------------------
export function joinOrApplyFamily(params: {
  actorUid: string;
  familyId: string;
  note?: string;
}): {
  status: 'JOINED' | 'APPLIED';
  family: RivoFamilyRecord;
  application?: FamilyApplicationRecord;
  notifyAdminUids: string[];
} {
  const store = getStore();
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const user = store.users[params.actorUid];
  if (!user) throw new Error('User account not found.');

  assertFamilyRateLimit(
    `apply:${user.uid}`,
    15,
    3_600_000,
    'Too many family join or apply requests. Please wait a little while.'
  );

  const fam = (store.families || []).find((f) => f.id === params.familyId);
  if (!fam) throw new Error('Family not found.');
  ensureFamilyNormalized(fam, nowMs);

  if (fam.memberIds.includes(user.uid)) {
    return { status: 'JOINED', family: fam, notifyAdminUids: [] };
  }
  if (findUserFamily(user.uid, nowMs)) {
    throw new Error('You are already in a Family. Leave your current Family before joining another.');
  }
  if (fam.adminSuspended) {
    throw new Error('This Family is temporarily suspended by RIVO moderation.');
  }
  if ((fam.bannedUids || []).includes(user.uid)) {
    throw new Error('You cannot join this Family because you were banned by its admins.');
  }

  const cooldownUntil = getUserLeaveCooldownUntilMs(user.uid, nowMs);
  if (cooldownUntil) {
    const hrs = Math.max(1, Math.ceil((cooldownUntil - nowMs) / 3_600_000));
    throw new Error(
      `After leaving a Family, you must wait 24 hours before joining another (${hrs}h remaining).`
    );
  }

  const lvlCfg = getFamilyLevelConfig(fam.level || 1);
  if (fam.memberIds.length >= lvlCfg.memberLimit) {
    throw new Error(`This Family is full (${fam.memberIds.length}/${lvlCfg.memberLimit}).`);
  }

  const userCharm = Math.max(0, Number(user.charmPoints) || 0);
  if (fam.joinMode === 'CHARM' && userCharm < (fam.requiredCharm || 0)) {
    throw new Error(
      `This Family requires at least ${(fam.requiredCharm || 0).toLocaleString()} Charm (your Charm: ${userCharm.toLocaleString()}).`
    );
  }

  // Direct join path (Open OR Charm-met with freeJoin enabled)
  if (canUserDirectJoinFamily(fam, userCharm)) {
    addMemberToFamilyInternal(fam, user.uid, nowIso);
    persistStore();
    return { status: 'JOINED', family: fam, notifyAdminUids: [] };
  }

  // Application path
  const alreadyPending = (fam.applications || []).find(
    (a) => a.uid === user.uid && a.status === 'PENDING'
  );
  if (alreadyPending) {
    throw new Error('You already have a pending application for this Family.');
  }
  const pendingTotal = countUserPendingApplications(user.uid);
  if (pendingTotal >= FAMILY_CONFIG.maxPendingApplicationsPerUser) {
    throw new Error(
      `You can have at most ${FAMILY_CONFIG.maxPendingApplicationsPerUser} pending Family applications at a time.`
    );
  }

  const cleanNote = params.note
    ? moderateFamilyText(params.note, 'Application note', { max: 140, allowEmpty: true })
    : '';

  const application: FamilyApplicationRecord = {
    id: `fapp_${crypto.randomBytes(6).toString('hex')}`,
    familyId: fam.id,
    uid: user.uid,
    username: user.username,
    rivoId: user.rivoId,
    avatarUrl: user.avatarUrl || '',
    userLevel: user.userLevel || 1,
    charmPoints: userCharm,
    note: cleanNote,
    status: 'PENDING',
    createdAt: nowIso,
  };
  fam.applications = fam.applications || [];
  fam.applications.unshift(application);
  if (fam.applications.length > 200) fam.applications.length = 200;

  const adminUids = getFamilyAdminUids(fam);
  for (const adminUid of adminUids) {
    sendOfficialMessage({
      userId: adminUid,
      title: 'New Family Application',
      body: `${user.username} (${user.rivoId}) applied to join ${fam.name}. Open Manage > Applications to approve or reject.`,
      category: 'SYSTEM',
      referenceId: application.id,
    });
  }

  persistStore();
  return { status: 'APPLIED', family: fam, application, notifyAdminUids: adminUids };
}

function addMemberToFamilyInternal(
  fam: RivoFamilyRecord,
  uid: string,
  nowIso: string
): void {
  const store = getStore();
  const user = store.users[uid];
  const username = user?.username || 'RIVO Member';

  if (!fam.memberIds.includes(uid)) {
    fam.memberIds.push(uid);
    fam.memberUids = [...fam.memberIds];
    fam.memberCount = fam.memberIds.length;
    fam.membersCount = fam.memberIds.length;
  }
  fam.roles = fam.roles || {};
  if (fam.ownerUid !== uid) fam.roles[uid] = 'MEMBER';
  fam.memberJoinedAt = fam.memberJoinedAt || {};
  fam.memberJoinedAt[uid] = nowIso;
  fam.updatedAt = nowIso;

  // Cancel any other pending applications by this user across all families
  for (const other of store.families || []) {
    if (!Array.isArray(other.applications)) continue;
    for (const app of other.applications) {
      if (app.uid === uid && app.status === 'PENDING' && other.id !== fam.id) {
        app.status = 'REJECTED';
        app.reviewedAt = nowIso;
      }
    }
  }

  pushFamilyNews(
    fam,
    {
      type: 'JOIN',
      title: `${username} joined the family`,
      body: `${username} is now a member of ${fam.name}.`,
      actorUid: uid,
      actorName: username,
    },
    nowIso
  );
  pushFamilyChatSystemLine(fam, `${username} joined the family. Say hello!`, nowIso);
}

// ----------------------------------------------------------------------------
// 4. APPROVE OR REJECT APPLICATION
// ----------------------------------------------------------------------------
export function reviewFamilyApplication(params: {
  actorUid: string;
  familyId: string;
  applicationId: string;
  decision: 'APPROVE' | 'REJECT';
}): { family: RivoFamilyRecord; application: FamilyApplicationRecord } {
  const store = getStore();
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const fam = (store.families || []).find((f) => f.id === params.familyId);
  if (!fam) throw new Error('Family not found.');
  ensureFamilyNormalized(fam, nowMs);

  const actorRole = getFamilyRole(fam, params.actorUid);
  if (actorRole !== 'OWNER' && actorRole !== 'ADMIN') {
    throw new Error('Only the Family Owner or Admins can review applications.');
  }

  const app = (fam.applications || []).find((a) => a.id === params.applicationId);
  if (!app) throw new Error('Application not found.');
  if (app.status !== 'PENDING') {
    throw new Error('This application has already been processed.');
  }

  const actorName = store.users[params.actorUid]?.username || 'Admin';

  if (params.decision === 'APPROVE') {
    if ((fam.bannedUids || []).includes(app.uid)) {
      throw new Error('Applicant is banned from this Family.');
    }
    if (findUserFamily(app.uid, nowMs)) {
      app.status = 'REJECTED';
      app.reviewedAt = nowIso;
      app.reviewedByUid = params.actorUid;
      persistStore();
      throw new Error('This user has already joined another Family.');
    }
    const cooldownUntil = getUserLeaveCooldownUntilMs(app.uid, nowMs);
    if (cooldownUntil) {
      throw new Error('Applicant is still in a 24-hour Family rejoin cooldown.');
    }
    const lvlCfg = getFamilyLevelConfig(fam.level || 1);
    if (fam.memberIds.length >= lvlCfg.memberLimit) {
      throw new Error(`Family is full (${fam.memberIds.length}/${lvlCfg.memberLimit}).`);
    }

    app.status = 'APPROVED';
    app.reviewedAt = nowIso;
    app.reviewedByUid = params.actorUid;
    addMemberToFamilyInternal(fam, app.uid, nowIso);

    sendOfficialMessage({
      userId: app.uid,
      title: 'Family Application Approved',
      body: `Welcome to ${fam.name}! Your application was approved by ${actorName}. You now have the ${fam.name} family tag and access to the Family Group Chat.`,
      category: 'SYSTEM',
      referenceId: fam.id,
    });
    recordFamilyAudit(
      fam,
      {
        actorUid: params.actorUid,
        actorName,
        actorRole,
        action: 'APPROVE_APPLICATION',
        targetUid: app.uid,
        targetName: app.username,
        summary: `Approved ${app.username}'s application`,
      },
      nowIso
    );
  } else {
    app.status = 'REJECTED';
    app.reviewedAt = nowIso;
    app.reviewedByUid = params.actorUid;

    sendOfficialMessage({
      userId: app.uid,
      title: 'Family Application Update',
      body: `Your application to join ${fam.name} was not approved at this time.`,
      category: 'SYSTEM',
      referenceId: fam.id,
    });
    recordFamilyAudit(
      fam,
      {
        actorUid: params.actorUid,
        actorName,
        actorRole,
        action: 'REJECT_APPLICATION',
        targetUid: app.uid,
        targetName: app.username,
        summary: `Rejected ${app.username}'s application`,
      },
      nowIso
    );
  }

  persistStore();
  return { family: fam, application: app };
}

// ----------------------------------------------------------------------------
// 5. DONATE TO FAMILY TREASURY (ATOMIC RIVO COINS TRANSACTION)
// ----------------------------------------------------------------------------
export function donateToFamily(params: {
  actorUid: string;
  familyId: string;
  amountCoins: number;
  idempotencyKey?: string;
}): {
  family: RivoFamilyRecord;
  wallet: ReturnType<typeof getWallet>;
  chatMessage: FamilyChatMessageRecord;
  activenessGained: number;
  newlyLitBadges: ReturnType<typeof evaluateUserCollectibleBadges>['newlyLit'];
} {
  const store = getStore();
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const user = store.users[params.actorUid];
  if (!user) throw new Error('User account not found.');

  assertFamilyRateLimit(
    `donate:${user.uid}`,
    30,
    3_600_000,
    'Donation rate limit reached. Please wait before donating again.'
  );

  const fam = (store.families || []).find((f) => f.id === params.familyId);
  if (!fam) throw new Error('Family not found.');
  ensureFamilyNormalized(fam, nowMs);

  if (!fam.memberIds.includes(user.uid)) {
    throw new Error('Join this Family first before donating to its Treasury.');
  }

  const amount = Math.floor(Number(params.amountCoins));
  if (
    !Number.isFinite(amount) ||
    amount < FAMILY_CONFIG.minCustomDonationCoins ||
    amount > FAMILY_CONFIG.maxCustomDonationCoins
  ) {
    throw new Error(
      `Donation must be between ${FAMILY_CONFIG.minCustomDonationCoins.toLocaleString()} and ${FAMILY_CONFIG.maxCustomDonationCoins.toLocaleString()} RIVO Coins.`
    );
  }

  const idemKey = String(params.idempotencyKey || '').trim();
  const fullIdemKey = idemKey ? `family_donate:${user.uid}:${idemKey}` : '';
  if (fullIdemKey && store.usedIdempotencyKeys[fullIdemKey]) {
    throw new Error('This donation was already processed.');
  }

  const wallet = getWallet(user.uid);
  if (wallet.balance < amount) {
    throw new Error(
      `Insufficient RIVO Coins (balance: ${wallet.balance.toLocaleString()}, needed: ${amount.toLocaleString()}).`
    );
  }

  const balanceBefore = wallet.balance;
  wallet.balance -= amount;
  wallet.totalSpent += amount;
  wallet.updatedAt = nowIso;

  const wtxId = `tx_fdon_${crypto.randomBytes(6).toString('hex')}`;
  store.walletTransactions.unshift({
    id: wtxId,
    uid: user.uid,
    type: 'FAMILY_DONATION',
    amount: -amount,
    balanceBefore,
    balanceAfter: wallet.balance,
    idempotencyKey: fullIdemKey || wtxId,
    referenceId: fam.id,
    description: `Donated ${amount.toLocaleString()} RIVO Coins to ${fam.name} Treasury`,
    createdAt: nowIso,
  });
  if (fullIdemKey) {
    store.usedIdempotencyKeys[fullIdemKey] = { resultId: wtxId, createdAt: nowIso };
  }

  fam.treasuryBalanceCoins = (fam.treasuryBalanceCoins || 0) + amount;
  fam.treasuryTotalDonatedCoins = (fam.treasuryTotalDonatedCoins || 0) + amount;
  fam.weeklyDonationsByUid = fam.weeklyDonationsByUid || {};
  fam.totalDonationsByUid = fam.totalDonationsByUid || {};
  fam.weeklyDonationsByUid[user.uid] = (fam.weeklyDonationsByUid[user.uid] || 0) + amount;
  fam.totalDonationsByUid[user.uid] = (fam.totalDonationsByUid[user.uid] || 0) + amount;

  addMemberContribution(fam, user.uid, amount);
  const donationActiveness = Math.max(
    10,
    Math.floor((amount / 100) * FAMILY_CONFIG.activenessPer100DonatedCoins)
  );
  addFamilyActivenessAndCheckLevelUp(fam, donationActiveness, nowMs);

  // Also complete daily "Donate to the family" task if not yet done today
  const taskResult = markFamilyDailyTaskCompletedInternal(fam, user.uid, 'donate_family', nowMs);

  pushFamilyNews(
    fam,
    {
      type: 'DONATION',
      title: `${user.username} donated ${amount.toLocaleString()} Coins`,
      body: `${user.username} contributed ${amount.toLocaleString()} RIVO Coins to the ${fam.name} Treasury (+${donationActiveness} activeness).`,
      actorUid: user.uid,
      actorName: user.username,
      amountCoins: amount,
    },
    nowIso
  );

  const chatMessage = pushFamilyChatSystemLine(
    fam,
    `${user.username} donated ${amount.toLocaleString()} RIVO Coins to the Family Treasury!`,
    nowIso,
    {
      kind: 'DONATION',
      senderUid: user.uid,
      senderName: user.username,
      senderAvatar: user.avatarUrl || '',
      senderRole: getFamilyRole(fam, user.uid) || 'MEMBER',
      donationCoins: amount,
    }
  );

  fam.updatedAt = nowIso;
  touchMeaningfulActivity(user.uid);
  const { newlyLit } = evaluateUserCollectibleBadges(user.uid, nowMs);
  persistStore();

  return {
    family: fam,
    wallet,
    chatMessage,
    activenessGained: donationActiveness + taskResult.activenessAdded,
    newlyLitBadges: newlyLit,
  };
}

// ----------------------------------------------------------------------------
// 6. DAILY TASKS (00:00 IST) & MILESTONE CHESTS (10–100 COINS, NO GACHA)
// ----------------------------------------------------------------------------
function markFamilyDailyTaskCompletedInternal(
  fam: RivoFamilyRecord,
  uid: string,
  taskId: FamilyTaskId,
  nowMs: number = Date.now()
): { completedNow: boolean; activenessAdded: number; memberXpAdded: number } {
  const store = getStore();
  const todayIst = getIstDateKey(nowMs);
  const taskDef = FAMILY_DAILY_TASKS.find((t) => t.id === taskId);
  if (!taskDef || !fam.memberIds.includes(uid)) {
    return { completedNow: false, activenessAdded: 0, memberXpAdded: 0 };
  }

  fam.dailyTaskCompletions = fam.dailyTaskCompletions || {};
  if (!fam.dailyTaskCompletions[todayIst]) fam.dailyTaskCompletions[todayIst] = {};
  const doneList = fam.dailyTaskCompletions[todayIst][uid] || [];
  if (doneList.includes(taskId)) {
    return { completedNow: false, activenessAdded: 0, memberXpAdded: 0 };
  }
  doneList.push(taskId);
  fam.dailyTaskCompletions[todayIst][uid] = doneList;

  // Prune old dates beyond 14 days
  const keys = Object.keys(fam.dailyTaskCompletions).sort();
  if (keys.length > 14) {
    for (const oldKey of keys.slice(0, keys.length - 14)) {
      delete fam.dailyTaskCompletions[oldKey];
    }
  }

  addFamilyActivenessAndCheckLevelUp(fam, taskDef.activenessPoints, nowMs);
  addMemberContribution(fam, uid, taskDef.activenessPoints);

  const user = store.users[uid];
  if (user) {
    user.lastMeaningfulActivityAt = new Date(nowMs).toISOString();
    user.updatedAt = new Date(nowMs).toISOString();
  }

  return {
    completedNow: true,
    activenessAdded: taskDef.activenessPoints,
    memberXpAdded: taskDef.memberXp,
  };
}

export function recordFamilyTaskForUser(
  uid: string,
  taskId: FamilyTaskId,
  nowMs: number = Date.now()
): { familyId: string | null; completedNow: boolean; activenessAdded: number; memberXpAdded: number } {
  const fam = findUserFamily(uid, nowMs);
  if (!fam) return { familyId: null, completedNow: false, activenessAdded: 0, memberXpAdded: 0 };
  const res = markFamilyDailyTaskCompletedInternal(fam, uid, taskId, nowMs);
  if (res.completedNow) {
    evaluateUserCollectibleBadges(uid, nowMs);
    persistStore();
  }
  return { familyId: fam.id, ...res };
}

export function claimFamilyDailyChest(params: {
  actorUid: string;
  familyId: string;
  chestId: string;
}): {
  chestId: string;
  rewardCoins: number;
  wallet: ReturnType<typeof getWallet>;
  family: RivoFamilyRecord;
} {
  const store = getStore();
  const nowMs = Date.now();
  const todayIst = getIstDateKey(nowMs);
  const fam = (store.families || []).find((f) => f.id === params.familyId);
  if (!fam) throw new Error('Family not found.');
  ensureFamilyNormalized(fam, nowMs);

  if (!fam.memberIds.includes(params.actorUid)) {
    throw new Error('Only Family members can open milestone chests.');
  }

  const chest = FAMILY_DAILY_CHESTS.find((c) => c.id === params.chestId);
  if (!chest) throw new Error('Milestone chest not found.');

  if ((fam.dailyActiveness || 0) < chest.requiredActiveness) {
    throw new Error(
      `Your Family needs ${chest.requiredActiveness.toLocaleString()} daily activeness to unlock this chest (current: ${(fam.dailyActiveness || 0).toLocaleString()}).`
    );
  }

  fam.dailyChestClaims = fam.dailyChestClaims || {};
  if (!fam.dailyChestClaims[todayIst]) fam.dailyChestClaims[todayIst] = {};
  const userClaims = fam.dailyChestClaims[todayIst][params.actorUid] || [];
  if (userClaims.includes(chest.id)) {
    throw new Error('You already opened this milestone chest today.');
  }

  const rewardResult = awardServerFreeCoins({
    uid: params.actorUid,
    requestedCoins: chest.rewardCoins,
    ledgerType: 'TASK_REWARD',
    walletTxType: 'TASK_REWARD',
    source: 'FAMILY_DAILY_CHEST',
    referenceId: `${fam.id}:${todayIst}:${chest.id}`,
    idempotencyKey: `fam_chest:${fam.id}:${todayIst}:${params.actorUid}:${chest.id}`,
    description: `${fam.name} Daily Milestone Chest (${chest.requiredActiveness} Activeness)`,
    nowMs,
  });

  if (rewardResult.cappedByDailyLimit && rewardResult.coinsAwarded <= 0) {
    throw new Error('You reached today’s free coin reward limit. Come back tomorrow at 00:00 IST.');
  }

  userClaims.push(chest.id);
  fam.dailyChestClaims[todayIst][params.actorUid] = userClaims;
  persistStore();

  return {
    chestId: chest.id,
    rewardCoins: rewardResult.coinsAwarded,
    wallet: getWallet(params.actorUid),
    family: fam,
  };
}

// ----------------------------------------------------------------------------
// 7. FAMILY GROUP CHAT (TEXT, EMOTES, REAL GIFTS, FAMILY VOICE ROOM)
// ----------------------------------------------------------------------------
export function sendFamilyChatMessage(params: {
  actorUid: string;
  familyId: string;
  content: string;
  kind?: 'TEXT' | 'EMOTE';
}): {
  message: FamilyChatMessageRecord;
  memberUids: string[];
  taskCompleted: boolean;
} {
  const store = getStore();
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const user = store.users[params.actorUid];
  if (!user) throw new Error('User account not found.');

  assertFamilyRateLimit(
    `fchat:${user.uid}`,
    30,
    60_000,
    'You are sending messages too fast. Please wait a moment.'
  );

  const fam = (store.families || []).find((f) => f.id === params.familyId);
  if (!fam) throw new Error('Family not found.');
  ensureFamilyNormalized(fam, nowMs);

  if (!fam.memberIds.includes(user.uid)) {
    throw new Error('Join this Family to participate in the Family Group Chat.');
  }

  const muteRec = fam.mutedMembers?.[user.uid];
  if (muteRec && (!muteRec.mutedUntilMs || muteRec.mutedUntilMs > nowMs)) {
    throw new Error('You are muted in the Family Group Chat by an admin.');
  }

  const isEmote = params.kind === 'EMOTE' || String(params.content || '').startsWith('[EMOTE:');
  const cleanContent = isEmote
    ? String(params.content || '').trim().slice(0, 80)
    : moderateFamilyText(params.content, 'Message', { min: 1, max: 320 });

  const msg = pushFamilyChatSystemLine(fam, cleanContent, nowIso, {
    kind: isEmote ? 'EMOTE' : 'TEXT',
    senderUid: user.uid,
    senderName: user.username,
    senderAvatar: user.avatarUrl || '',
    senderRole: getFamilyRole(fam, user.uid) || 'MEMBER',
    senderBubbleId: getEffectiveChatBubbleId(user, nowMs),
  });

  const taskRes = markFamilyDailyTaskCompletedInternal(fam, user.uid, 'chat_family_group', nowMs);
  touchMeaningfulActivity(user.uid);
  persistStore();

  return {
    message: msg,
    memberUids: [...fam.memberIds],
    taskCompleted: taskRes.completedNow,
  };
}

export function sendFamilyGroupGift(params: {
  actorUid: string;
  familyId: string;
  recipientUid: string;
  giftId: string;
  quantity: number;
  idempotencyKey?: string;
}): {
  message: FamilyChatMessageRecord;
  senderWallet: ReturnType<typeof getWallet>;
  recipientWallet: ReturnType<typeof getWallet>;
  memberUids: string[];
  giftName: string;
  totalCoins: number;
  newlyLitByUid: Record<string, ReturnType<typeof evaluateUserCollectibleBadges>['newlyLit']>;
} {
  const store = getStore();
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const sender = store.users[params.actorUid];
  const recipient = store.users[params.recipientUid];
  if (!sender) throw new Error('Sender account not found.');
  if (!recipient) throw new Error('Recipient member not found.');
  if (sender.uid === recipient.uid) throw new Error('Choose another Family member to send a gift to.');

  const fam = (store.families || []).find((f) => f.id === params.familyId);
  if (!fam) throw new Error('Family not found.');
  ensureFamilyNormalized(fam, nowMs);

  if (!fam.memberIds.includes(sender.uid) || !fam.memberIds.includes(recipient.uid)) {
    throw new Error('Both sender and recipient must belong to this Family.');
  }

  const gift = (store.gifts || []).find(
    (g) => g.id === params.giftId && g.isActive !== false && g.status === 'APPROVED'
  );
  if (!gift) throw new Error('Selected gift is not available.');

  const qty = Math.max(1, Math.min(99, Math.floor(Number(params.quantity) || 1)));
  const unitPrice = Math.max(1, Math.floor(Number(gift.price) || 0));
  const totalCoins = unitPrice * qty;
  if (totalCoins <= 0) throw new Error('Invalid gift price.');

  const senderWallet = getWallet(sender.uid);
  if (senderWallet.balance < totalCoins) {
    throw new Error(
      `Insufficient RIVO Coins (need ${totalCoins.toLocaleString()}, balance ${senderWallet.balance.toLocaleString()}).`
    );
  }

  const idem = params.idempotencyKey
    ? `fam_gift:${sender.uid}:${params.idempotencyKey}`
    : `fam_gift:${crypto.randomBytes(6).toString('hex')}`;
  if (store.usedIdempotencyKeys[idem]) {
    throw new Error('This family gift was already sent.');
  }

  // Debit sender
  const senderBefore = senderWallet.balance;
  senderWallet.balance -= totalCoins;
  senderWallet.totalSpent += totalCoins;
  senderWallet.updatedAt = nowIso;

  const txId = `tx_fgift_${crypto.randomBytes(6).toString('hex')}`;
  store.walletTransactions.unshift({
    id: txId,
    uid: sender.uid,
    type: 'GIFT_DEBIT',
    amount: -totalCoins,
    balanceBefore: senderBefore,
    balanceAfter: senderWallet.balance,
    idempotencyKey: idem,
    referenceId: fam.id,
    description: `Sent ${qty}× ${gift.name} to ${recipient.username} in ${fam.name} chat`,
    createdAt: nowIso,
  });

  // Credit recipient charm 1:1 per unit gift charmValue/price (strict no-inflation economy)
  const charmDelta = Math.max(1, Math.floor((gift.charmValue || unitPrice) * qty));
  recipient.charmPoints = (recipient.charmPoints || 0) + charmDelta;
  recipient.charmReceived = recipient.charmPoints;
  recipient.giftsReceivedCount = (recipient.giftsReceivedCount || 0) + qty;
  const newCharmTier = computeCharmTier(recipient.charmPoints);
  recipient.charmTier = newCharmTier.charmTier;
  recipient.charmLevel = newCharmTier.charmLevel;
  recipient.updatedAt = nowIso;

  const recipientWallet = getWallet(recipient.uid);
  const giftTxId = `gtx_${crypto.randomBytes(6).toString('hex')}`;

  store.giftTransactions.unshift({
    id: giftTxId,
    idempotencyKey: idem,
    senderId: sender.uid,
    senderName: sender.username,
    receiverId: recipient.uid,
    receiverName: recipient.username,
    roomId: null,
    giftId: gift.id,
    giftName: gift.name,
    giftPrice: unitPrice,
    isCinematic: Boolean(gift.isCinematic),
    quantity: qty,
    totalCoins,
    charmAwarded: charmDelta,
    rivoCoinsAwarded: 0,
    status: 'COMPLETED',
    createdAt: nowIso,
  });

  // Award sender level points (1 pt per 100 coins spent on non-self gifts; remainder carries over)
  if (sender.uid !== recipient.uid && totalCoins > 0) {
    awardGiftSpendLevelPoints({
      store,
      sender,
      receiverUid: recipient.uid,
      coinsSpent: totalCoins,
      referenceId: giftTxId,
      nowIso,
    });
  }

  // Record Guard points for (sender -> recipient): 1 Charm received = 1 Guard point (never self-gift)
  if (sender.uid !== recipient.uid && charmDelta > 0) {
    recordGuardPointsFromGift({
      store,
      senderUid: sender.uid,
      receiverUid: recipient.uid,
      charmAwarded: charmDelta,
      quantity: qty,
      giftTxId,
      nowIso,
    });
  }

  // Add family activeness & member contribution
  addMemberContribution(fam, sender.uid, totalCoins);
  const giftActiveness = Math.max(10, Math.floor((totalCoins / 100) * 15));
  addFamilyActivenessAndCheckLevelUp(fam, giftActiveness, nowMs);
  markFamilyDailyTaskCompletedInternal(fam, sender.uid, 'send_family_gift', nowMs);

  const message = pushFamilyChatSystemLine(
    fam,
    `${sender.username} sent ${qty}× ${gift.name} to ${recipient.username}`,
    nowIso,
    {
      kind: 'GIFT',
      senderUid: sender.uid,
      senderName: sender.username,
      senderAvatar: sender.avatarUrl || '',
      senderRole: getFamilyRole(fam, sender.uid) || 'MEMBER',
      giftMeta: {
        giftId: gift.id,
        giftName: gift.name,
        giftImageUrl: gift.imageUrl || undefined,
        quantity: qty,
        totalCoins,
        recipientUid: recipient.uid,
        recipientName: recipient.username,
      },
    }
  );

  store.usedIdempotencyKeys[idem] = { resultId: txId, createdAt: nowIso };
  touchMeaningfulActivity(sender.uid);

  const newlyLitByUid: Record<string, ReturnType<typeof evaluateUserCollectibleBadges>['newlyLit']> = {};
  for (const uid of [sender.uid, recipient.uid]) {
    const { newlyLit } = evaluateUserCollectibleBadges(uid, nowMs);
    if (newlyLit.length > 0) newlyLitByUid[uid] = newlyLit;
  }

  persistStore();
  return {
    message,
    senderWallet,
    recipientWallet,
    memberUids: [...fam.memberIds],
    giftName: gift.name,
    totalCoins,
    newlyLitByUid,
  };
}

export function openOrGetFamilyVoiceRoom(params: {
  actorUid: string;
  familyId: string;
}): { roomId: string; roomTitle: string; created: boolean } {
  const store = getStore();
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const fam = (store.families || []).find((f) => f.id === params.familyId);
  if (!fam) throw new Error('Family not found.');
  ensureFamilyNormalized(fam, nowMs);

  if (!fam.memberIds.includes(params.actorUid)) {
    throw new Error('Join this Family to open or enter its voice room.');
  }

  if (fam.voiceRoomId && store.rooms[fam.voiceRoomId] && store.rooms[fam.voiceRoomId].status === 'OPEN') {
    const existing = store.rooms[fam.voiceRoomId];
    return { roomId: existing.id, roomTitle: existing.title, created: false };
  }

  const actor = store.users[params.actorUid];
  const owner = store.users[fam.ownerUid || params.actorUid] || actor;
  const roomId = `room_fam_${crypto.randomBytes(5).toString('hex')}`;
  const roomNumber = String(100_000 + crypto.randomInt(0, 899_999));
  const title = `${fam.name} Family Room`;

  store.rooms[roomId] = {
    id: roomId,
    roomNumber,
    title,
    topic: fam.slogan || `${fam.name} Official Family Voice Room`,
    category: 'Chat',
    roomType: 'NORMAL',
    roomMode: 'NORMAL',
    status: 'OPEN',
    ownerUid: owner?.uid || params.actorUid,
    ownerName: owner?.username || 'Family Owner',
    ownerAvatar: owner?.avatarUrl || '',
    ownerVipLevel: owner?.vipLevel || 0,
    ownerFrameId: owner?.frameId || 'default',
    coverUrl: fam.emblemImageUrl || '',
    backgroundTheme: 'royal_midnight',
    seatCount: 10,
    seats: Array.from({ length: 10 }, (_, idx) => ({
      seatIndex: idx,
      uid: null,
      username: null,
      avatarUrl: null,
      frameId: null,
      vipLevel: 0,
      isMuted: false,
      isLocked: false,
      isSpeaking: false,
      joinedAt: null,
    })),
    participants: [],
    adminUids: getFamilyAdminUids(fam),
    memberUids: [...fam.memberIds],
    mutedUids: [],
    bannedUids: [...(fam.bannedUids || [])],
    pinProtected: false,
    pinHash: null,
    roomLevel: 1,
    roomXp: 0,
    dailyExpEarned: 0,
    dailyExpDate: getIstDateKey(nowMs),
    contributions: {},
    giftTotalsCoins: 0,
    announcement: fam.announcement || '',
    createdAt: nowIso,
    updatedAt: nowIso,
  } as any;

  fam.voiceRoomId = roomId;
  pushFamilyChatSystemLine(
    fam,
    `${actor?.username || 'A member'} opened the Family Voice Room (${title}). Tap the mic icon above to join!`,
    nowIso
  );
  persistStore();

  return { roomId, roomTitle: title, created: true };
}

// ----------------------------------------------------------------------------
// 8. MANAGEMENT ACTIONS (RBAC + AUDIT LOG + SAFETY)
// ----------------------------------------------------------------------------
export function updateFamilyInfo(params: {
  actorUid: string;
  familyId: string;
  name?: string;
  emblemId?: string;
  emblemImageUrl?: string | null;
  slogan?: string;
  introduction?: string;
  countryTag?: string;
  selectedTagTier?: number;
  customTagLabel?: string | null;
}): RivoFamilyRecord {
  const store = getStore();
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const fam = (store.families || []).find((f) => f.id === params.familyId);
  if (!fam) throw new Error('Family not found.');
  ensureFamilyNormalized(fam, nowMs);

  const actorRole = getFamilyRole(fam, params.actorUid);
  if (actorRole !== 'OWNER' && actorRole !== 'ADMIN') {
    throw new Error('Only the Family Owner or Admins can edit Family details.');
  }
  const actorName = store.users[params.actorUid]?.username || 'Admin';
  const changes: string[] = [];

  if (typeof params.name === 'string' && params.name.trim() && params.name.trim() !== fam.name) {
    if (actorRole !== 'OWNER') {
      throw new Error('Only the Family Owner can rename the Family.');
    }
    const cooldownMs = FAMILY_CONFIG.nameChangeCooldownDays * 86_400_000;
    if (fam.lastNameChangedAt) {
      const lastMs = new Date(fam.lastNameChangedAt).getTime();
      if (Number.isFinite(lastMs) && nowMs - lastMs < cooldownMs) {
        const daysLeft = Math.max(1, Math.ceil((lastMs + cooldownMs - nowMs) / 86_400_000));
        throw new Error(
          `Family name can only be changed once every ${FAMILY_CONFIG.nameChangeCooldownDays} days (${daysLeft} day${daysLeft > 1 ? 's' : ''} remaining).`
        );
      }
    }
    const cleanName = moderateFamilyText(params.name, 'Family name', {
      min: FAMILY_CONFIG.nameMinLength,
      max: FAMILY_CONFIG.nameMaxLength,
    });
    const dup = store.families.find(
      (f) => f.id !== fam.id && f.name.toLowerCase() === cleanName.toLowerCase()
    );
    if (dup) throw new Error('That Family name is already taken.');
    const oldName = fam.name;
    fam.name = cleanName;
    if (!fam.customTagLabel) {
      fam.tag = cleanName.slice(0, FAMILY_CONFIG.profileTagMaxLength);
    }
    fam.lastNameChangedAt = nowIso;
    changes.push(`renamed "${oldName}" -> "${cleanName}"`);
  }

  if (typeof params.emblemId === 'string' && FAMILY_EMBLEM_BY_ID[params.emblemId]) {
    fam.emblemId = params.emblemId;
    fam.iconKey = params.emblemId;
    changes.push(`updated emblem (${params.emblemId})`);
  }
  if (params.emblemImageUrl !== undefined) {
    fam.emblemImageUrl = validateSafeFamilyEmblemUrl(params.emblemImageUrl);
    changes.push('updated custom emblem');
  }
  if (typeof params.slogan === 'string') {
    const cleanSlogan = moderateFamilyText(params.slogan, 'Slogan', {
      min: 2,
      max: FAMILY_CONFIG.sloganMaxLength,
    });
    fam.slogan = cleanSlogan;
    fam.description = cleanSlogan;
    changes.push('updated slogan');
  }
  if (typeof params.introduction === 'string') {
    fam.introduction = moderateFamilyText(params.introduction, 'Introduction', {
      min: 2,
      max: FAMILY_CONFIG.introMaxLength,
    });
    changes.push('updated introduction');
  }
  if (typeof params.countryTag === 'string') {
    const validCountries = new Set<string>(FAMILY_COUNTRY_TAGS.map((c) => c.code));
    const code = params.countryTag.toUpperCase();
    if (validCountries.has(code)) {
      fam.countryTag = code;
      changes.push(`set country ${code}`);
    }
  }
  if (typeof params.selectedTagTier === 'number' && Number.isFinite(params.selectedTagTier)) {
    const requestedTier = Math.floor(params.selectedTagTier);
    const tierCfg = FAMILY_TAG_TIERS.find((t) => t.tier === requestedTier);
    if (!tierCfg) {
      throw new Error('Invalid Family tag tier selected.');
    }
    if ((fam.level || 1) < tierCfg.minFamilyLevel) {
      throw new Error(
        `${tierCfg.name} Family Tag unlocks at Family Lv.${tierCfg.minFamilyLevel} (current: Lv.${fam.level || 1}).`
      );
    }
    fam.selectedTagTier = tierCfg.tier;
    changes.push(`selected ${tierCfg.name} tag tier`);
  }
  if (params.customTagLabel !== undefined) {
    const cleanTag = moderateFamilyText(params.customTagLabel ?? '', 'Family tag label', {
      min: 1,
      max: FAMILY_CONFIG.profileTagMaxLength,
      allowEmpty: true,
    });
    if (!cleanTag) {
      fam.customTagLabel = null;
      fam.tag = fam.name.slice(0, FAMILY_CONFIG.profileTagMaxLength);
    } else {
      fam.customTagLabel = cleanTag;
      fam.tag = cleanTag;
    }
    changes.push(cleanTag ? `updated tag "${cleanTag}"` : 'reset tag label');
  }

  fam.updatedAt = nowIso;
  if (changes.length > 0) {
    recordFamilyAudit(
      fam,
      {
        actorUid: params.actorUid,
        actorName,
        actorRole,
        action: 'EDIT_INFO',
        summary: `Updated family info: ${changes.join(', ')}`,
      },
      nowIso
    );
  }
  persistStore();
  return fam;
}

export function updateFamilyAnnouncement(params: {
  actorUid: string;
  familyId: string;
  announcement: string;
}): RivoFamilyRecord {
  const store = getStore();
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const fam = (store.families || []).find((f) => f.id === params.familyId);
  if (!fam) throw new Error('Family not found.');
  ensureFamilyNormalized(fam, nowMs);

  const actorRole = getFamilyRole(fam, params.actorUid);
  if (actorRole !== 'OWNER' && actorRole !== 'ADMIN') {
    throw new Error('Only the Family Owner or Admins can update the announcement.');
  }

  const cleanAnn = moderateFamilyText(params.announcement, 'Announcement', {
    max: FAMILY_CONFIG.announcementMaxLength,
    allowEmpty: true,
  });
  const actorName = store.users[params.actorUid]?.username || 'Admin';
  fam.announcement = cleanAnn;
  fam.announcementUpdatedAt = nowIso;
  fam.announcementUpdatedBy = actorName;
  fam.updatedAt = nowIso;

  if (cleanAnn) {
    pushFamilyChatSystemLine(fam, `Pinned announcement updated by ${actorName}: ${cleanAnn}`, nowIso);
  }
  recordFamilyAudit(
    fam,
    {
      actorUid: params.actorUid,
      actorName,
      actorRole,
      action: 'UPDATE_ANNOUNCEMENT',
      summary: cleanAnn ? 'Updated pinned announcement' : 'Cleared pinned announcement',
    },
    nowIso
  );
  persistStore();
  return fam;
}

export function updateFamilyApplicationSettings(params: {
  actorUid: string;
  familyId: string;
  joinMode: FamilyJoinMode;
  freeJoin: boolean;
  requiredCharm: number;
}): RivoFamilyRecord {
  const store = getStore();
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const fam = (store.families || []).find((f) => f.id === params.familyId);
  if (!fam) throw new Error('Family not found.');
  ensureFamilyNormalized(fam, nowMs);

  const actorRole = getFamilyRole(fam, params.actorUid);
  if (actorRole !== 'OWNER' && actorRole !== 'ADMIN') {
    throw new Error('Only the Family Owner or Admins can change application settings.');
  }

  const validMode: FamilyJoinMode =
    params.joinMode === 'OPEN' || params.joinMode === 'CHARM' ? params.joinMode : 'APPROVAL';
  fam.joinMode = validMode;
  fam.freeJoin = validMode === 'OPEN' ? true : Boolean(params.freeJoin);
  fam.requiredCharm =
    validMode === 'CHARM'
      ? Math.max(0, Math.min(50_000_000, Math.floor(Number(params.requiredCharm) || 0)))
      : 0;
  fam.updatedAt = nowIso;

  const actorName = store.users[params.actorUid]?.username || 'Admin';
  recordFamilyAudit(
    fam,
    {
      actorUid: params.actorUid,
      actorName,
      actorRole,
      action: 'UPDATE_SETTINGS',
      summary: `Set join mode to ${validMode} (freeJoin=${fam.freeJoin}, requiredCharm=${fam.requiredCharm})`,
    },
    nowIso
  );
  persistStore();
  return fam;
}

export function setFamilyMemberRole(params: {
  actorUid: string;
  familyId: string;
  targetUid: string;
  role: 'ADMIN' | 'MEMBER';
}): RivoFamilyRecord {
  const store = getStore();
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const fam = (store.families || []).find((f) => f.id === params.familyId);
  if (!fam) throw new Error('Family not found.');
  ensureFamilyNormalized(fam, nowMs);

  if (getFamilyRole(fam, params.actorUid) !== 'OWNER') {
    throw new Error('Only the Family Owner can promote or demote Admins.');
  }
  if (params.targetUid === fam.ownerUid) {
    throw new Error('Cannot change the Owner role here. Use Transfer Ownership instead.');
  }
  if (!fam.memberIds.includes(params.targetUid)) {
    throw new Error('Target user is not a member of this Family.');
  }

  const lvlCfg = getFamilyLevelConfig(fam.level || 1);
  const maxAdmins = Math.min(FAMILY_CONFIG.maxAdminsHardCap, lvlCfg.maxAdmins);
  const currentAdmins = fam.memberIds.filter((uid) => fam.roles?.[uid] === 'ADMIN');

  if (params.role === 'ADMIN' && fam.roles?.[params.targetUid] !== 'ADMIN') {
    if (currentAdmins.length >= maxAdmins) {
      throw new Error(
        `This Family can have at most ${maxAdmins} Admin${maxAdmins > 1 ? 's' : ''} at Level ${fam.level} (max ${FAMILY_CONFIG.maxAdminsHardCap}).`
      );
    }
  }

  fam.roles = fam.roles || {};
  fam.roles[params.targetUid] = params.role;
  fam.updatedAt = nowIso;

  const actorName = store.users[params.actorUid]?.username || 'Owner';
  const targetName = store.users[params.targetUid]?.username || 'Member';
  const actionLabel = params.role === 'ADMIN' ? 'promoted to Admin' : 'changed to Member';

  pushFamilyNews(
    fam,
    {
      type: 'ROLE',
      title: `${targetName} ${actionLabel}`,
      body: `${actorName} ${actionLabel} ${targetName}.`,
      actorUid: params.actorUid,
      actorName,
    },
    nowIso
  );
  recordFamilyAudit(
    fam,
    {
      actorUid: params.actorUid,
      actorName,
      actorRole: 'OWNER',
      action: params.role === 'ADMIN' ? 'PROMOTE_ADMIN' : 'DEMOTE_ADMIN',
      targetUid: params.targetUid,
      targetName,
      summary: `${targetName} ${actionLabel}`,
    },
    nowIso
  );
  persistStore();
  return fam;
}

export function muteFamilyMember(params: {
  actorUid: string;
  familyId: string;
  targetUid: string;
  muted: boolean;
  durationMinutes?: number;
}): RivoFamilyRecord {
  const store = getStore();
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const fam = (store.families || []).find((f) => f.id === params.familyId);
  if (!fam) throw new Error('Family not found.');
  ensureFamilyNormalized(fam, nowMs);

  const actorRole = getFamilyRole(fam, params.actorUid);
  const targetRole = getFamilyRole(fam, params.targetUid);
  if (!targetRole) throw new Error('Member not found in this Family.');
  if (actorRole !== 'OWNER' && actorRole !== 'ADMIN') {
    throw new Error('Only Owners and Admins can mute members.');
  }
  if (targetRole === 'OWNER' || (actorRole === 'ADMIN' && targetRole === 'ADMIN')) {
    throw new Error('You do not have permission to mute this member.');
  }

  fam.mutedMembers = fam.mutedMembers || {};
  const actorName = store.users[params.actorUid]?.username || 'Admin';
  const targetName = store.users[params.targetUid]?.username || 'Member';

  if (params.muted) {
    const mins = Math.max(5, Math.min(10_080, Math.floor(Number(params.durationMinutes) || 60)));
    fam.mutedMembers[params.targetUid] = {
      mutedAt: nowIso,
      mutedUntilMs: nowMs + mins * 60_000,
      mutedByUid: params.actorUid,
    };
  } else {
    delete fam.mutedMembers[params.targetUid];
  }

  recordFamilyAudit(
    fam,
    {
      actorUid: params.actorUid,
      actorName,
      actorRole,
      action: params.muted ? 'MUTE_MEMBER' : 'UNMUTE_MEMBER',
      targetUid: params.targetUid,
      targetName,
      summary: params.muted ? `Muted ${targetName} in Family chat` : `Unmuted ${targetName}`,
    },
    nowIso
  );
  persistStore();
  return fam;
}

export function kickOrBanFamilyMember(params: {
  actorUid: string;
  familyId: string;
  targetUid: string;
  ban: boolean;
}): RivoFamilyRecord {
  const store = getStore();
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const fam = (store.families || []).find((f) => f.id === params.familyId);
  if (!fam) throw new Error('Family not found.');
  ensureFamilyNormalized(fam, nowMs);

  const actorRole = getFamilyRole(fam, params.actorUid);
  const targetRole = getFamilyRole(fam, params.targetUid);
  if (!targetRole) throw new Error('Target user is not a member of this Family.');
  if (actorRole !== 'OWNER' && actorRole !== 'ADMIN') {
    throw new Error('Only Owners and Admins can remove members.');
  }
  if (targetRole === 'OWNER' || (actorRole === 'ADMIN' && targetRole === 'ADMIN')) {
    throw new Error('You do not have permission to remove this member.');
  }

  const actorName = store.users[params.actorUid]?.username || 'Admin';
  const targetName = store.users[params.targetUid]?.username || 'Member';

  fam.memberIds = fam.memberIds.filter((uid) => uid !== params.targetUid);
  fam.memberUids = [...fam.memberIds];
  fam.memberCount = fam.memberIds.length;
  fam.membersCount = fam.memberIds.length;
  if (fam.roles) delete fam.roles[params.targetUid];
  if (fam.mutedMembers) delete fam.mutedMembers[params.targetUid];

  if (params.ban) {
    fam.bannedUids = fam.bannedUids || [];
    if (!fam.bannedUids.includes(params.targetUid)) {
      fam.bannedUids.push(params.targetUid);
    }
  }

  pushFamilyNews(
    fam,
    {
      type: 'LEAVE',
      title: `${targetName} was ${params.ban ? 'banned' : 'removed'}`,
      body: `${actorName} ${params.ban ? 'banned' : 'removed'} ${targetName} from ${fam.name}.`,
      actorUid: params.actorUid,
      actorName,
    },
    nowIso
  );
  sendOfficialMessage({
    userId: params.targetUid,
    title: params.ban ? 'Banned from Family' : 'Removed from Family',
    body: `You were ${params.ban ? 'banned' : 'removed'} from ${fam.name} by ${actorName}.`,
    category: 'SYSTEM',
    referenceId: fam.id,
  });
  recordFamilyAudit(
    fam,
    {
      actorUid: params.actorUid,
      actorName,
      actorRole,
      action: params.ban ? 'BAN_MEMBER' : 'KICK_MEMBER',
      targetUid: params.targetUid,
      targetName,
      summary: `${params.ban ? 'Banned' : 'Kicked'} ${targetName}`,
    },
    nowIso
  );
  fam.updatedAt = nowIso;
  persistStore();
  return fam;
}

export function unbanFamilyMember(params: {
  actorUid: string;
  familyId: string;
  targetUid: string;
}): RivoFamilyRecord {
  const store = getStore();
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const fam = (store.families || []).find((f) => f.id === params.familyId);
  if (!fam) throw new Error('Family not found.');
  ensureFamilyNormalized(fam, nowMs);

  const actorRole = getFamilyRole(fam, params.actorUid);
  if (actorRole !== 'OWNER' && actorRole !== 'ADMIN') {
    throw new Error('Only Owners and Admins can unban users.');
  }

  fam.bannedUids = (fam.bannedUids || []).filter((uid) => uid !== params.targetUid);
  const actorName = store.users[params.actorUid]?.username || 'Admin';
  const targetName = store.users[params.targetUid]?.username || params.targetUid;
  recordFamilyAudit(
    fam,
    {
      actorUid: params.actorUid,
      actorName,
      actorRole,
      action: 'UNBAN_MEMBER',
      targetUid: params.targetUid,
      targetName,
      summary: `Unbanned ${targetName}`,
    },
    nowIso
  );
  persistStore();
  return fam;
}

export function transferFamilyOwnership(params: {
  actorUid: string;
  familyId: string;
  newOwnerUid: string;
}): RivoFamilyRecord {
  const store = getStore();
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const fam = (store.families || []).find((f) => f.id === params.familyId);
  if (!fam) throw new Error('Family not found.');
  ensureFamilyNormalized(fam, nowMs);

  if (getFamilyRole(fam, params.actorUid) !== 'OWNER') {
    throw new Error('Only the current Family Owner can transfer ownership.');
  }
  if (params.newOwnerUid === params.actorUid) {
    throw new Error('Select another member to transfer ownership to.');
  }
  if (!fam.memberIds.includes(params.newOwnerUid)) {
    throw new Error('The new owner must be a current member of this Family.');
  }

  const oldOwnerName = store.users[params.actorUid]?.username || 'Owner';
  const newOwner = store.users[params.newOwnerUid];
  const newOwnerName = newOwner?.username || 'Member';

  fam.ownerUid = params.newOwnerUid;
  fam.ownerName = newOwnerName;
  fam.ownerAvatar = newOwner?.avatarUrl || '';
  fam.roles = fam.roles || {};
  fam.roles[params.newOwnerUid] = 'OWNER';
  fam.roles[params.actorUid] = 'MEMBER';
  fam.updatedAt = nowIso;

  pushFamilyNews(
    fam,
    {
      type: 'ROLE',
      title: `Ownership transferred to ${newOwnerName}`,
      body: `${oldOwnerName} transferred ownership of ${fam.name} to ${newOwnerName}.`,
      actorUid: params.actorUid,
      actorName: oldOwnerName,
    },
    nowIso
  );
  pushFamilyChatSystemLine(
    fam,
    `${oldOwnerName} transferred ownership of ${fam.name} to ${newOwnerName}.`,
    nowIso
  );
  sendOfficialMessage({
    userId: params.newOwnerUid,
    title: 'You are now the Family Owner',
    body: `${oldOwnerName} transferred ownership of ${fam.name} to you.`,
    category: 'SYSTEM',
    referenceId: fam.id,
  });
  recordFamilyAudit(
    fam,
    {
      actorUid: params.actorUid,
      actorName: oldOwnerName,
      actorRole: 'OWNER',
      action: 'TRANSFER_OWNERSHIP',
      targetUid: params.newOwnerUid,
      targetName: newOwnerName,
      summary: `Transferred ownership to ${newOwnerName}`,
    },
    nowIso
  );
  persistStore();
  return fam;
}

export function leaveFamily(params: {
  actorUid: string;
  familyId: string;
}): { cooldownUntilMs: number } {
  const store = getStore();
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const fam = (store.families || []).find((f) => f.id === params.familyId);
  if (!fam) throw new Error('Family not found.');
  ensureFamilyNormalized(fam, nowMs);

  const role = getFamilyRole(fam, params.actorUid);
  if (!role) throw new Error('You are not a member of this Family.');

  // SAFETY RULE: Owner cannot leave without transferring ownership
  if (role === 'OWNER') {
    throw new Error(
      'As the Family Owner, you must transfer ownership to another member (or disband the Family) before leaving.'
    );
  }

  const username = store.users[params.actorUid]?.username || 'Member';
  fam.memberIds = fam.memberIds.filter((uid) => uid !== params.actorUid);
  fam.memberUids = [...fam.memberIds];
  fam.memberCount = fam.memberIds.length;
  fam.membersCount = fam.memberIds.length;
  if (fam.roles) delete fam.roles[params.actorUid];
  if (fam.mutedMembers) delete fam.mutedMembers[params.actorUid];
  fam.updatedAt = nowIso;

  // Enforce 24-hour rejoin cooldown
  const cooldownUntilMs = nowMs + FAMILY_CONFIG.leaveRejoinCooldownHours * 3_600_000;
  store.familyLeaveCooldownUntilMs = store.familyLeaveCooldownUntilMs || {};
  store.familyLeaveCooldownUntilMs[params.actorUid] = cooldownUntilMs;

  pushFamilyNews(
    fam,
    {
      type: 'LEAVE',
      title: `${username} left the family`,
      body: `${username} left ${fam.name}.`,
      actorUid: params.actorUid,
      actorName: username,
    },
    nowIso
  );
  pushFamilyChatSystemLine(fam, `${username} left the family.`, nowIso);
  persistStore();

  return { cooldownUntilMs };
}

export function disbandFamily(params: {
  actorUid: string;
  familyId: string;
  confirmName: string;
}): { disbandedFamilyName: string } {
  const store = getStore();
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const idx = (store.families || []).findIndex((f) => f.id === params.familyId);
  if (idx === -1) throw new Error('Family not found.');
  const fam = ensureFamilyNormalized(store.families[idx], nowMs);

  if (getFamilyRole(fam, params.actorUid) !== 'OWNER') {
    throw new Error('Only the Family Owner can disband the Family.');
  }
  if (String(params.confirmName || '').trim().toLowerCase() !== fam.name.toLowerCase()) {
    throw new Error(`Type the exact Family name "${fam.name}" to confirm disbanding.`);
  }

  const ownerName = store.users[params.actorUid]?.username || 'Owner';
  const memberUids = [...fam.memberIds];
  const disbandedFamilyName = fam.name;

  // Refunds nothing (creation fee & treasury are non-refundable)
  store.families.splice(idx, 1);

  for (const uid of memberUids) {
    if (uid === params.actorUid) continue;
    sendOfficialMessage({
      userId: uid,
      title: 'Family Disbanded',
      body: `${disbandedFamilyName} was disbanded by ${ownerName}.`,
      category: 'SYSTEM',
      referenceId: fam.id,
    });
  }

  store.auditLogs.unshift({
    id: `aud_${crypto.randomBytes(5).toString('hex')}`,
    actorUid: params.actorUid,
    actorEmail: store.users[params.actorUid]?.email || '',
    actorRole: store.users[params.actorUid]?.adminRole || 'MODERATOR',
    action: 'FAMILY_DISBAND',
    targetType: 'USER',
    targetId: fam.id,
    details: { familyName: disbandedFamilyName, memberCount: memberUids.length, refundedCoins: 0 },
    createdAt: nowIso,
  });

  persistStore();
  return { disbandedFamilyName };
}

export function reportFamily(params: {
  actorUid: string;
  familyId: string;
  reason: string;
  details?: string;
}): { reportId: string } {
  const store = getStore();
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  assertFamilyRateLimit(
    `report_fam:${params.actorUid}`,
    5,
    3_600_000,
    'Too many reports submitted. Please try again later.'
  );

  const fam = (store.families || []).find((f) => f.id === params.familyId);
  if (!fam) throw new Error('Family not found.');
  ensureFamilyNormalized(fam, nowMs);

  const cleanReason = moderateFamilyText(params.reason, 'Report reason', { min: 3, max: 80 });
  const cleanDetails = moderateFamilyText(params.details || '', 'Report details', {
    max: 300,
    allowEmpty: true,
  });
  const reporterName = store.users[params.actorUid]?.username || 'User';
  const reportId = `frep_${crypto.randomBytes(5).toString('hex')}`;

  fam.reports = fam.reports || [];
  fam.reports.unshift({
    id: reportId,
    familyId: fam.id,
    reporterUid: params.actorUid,
    reporterName,
    reason: cleanReason,
    details: cleanDetails,
    createdAt: nowIso,
  });

  store.auditLogs.unshift({
    id: `aud_${crypto.randomBytes(5).toString('hex')}`,
    actorUid: params.actorUid,
    actorEmail: store.users[params.actorUid]?.email || '',
    actorRole: 'MODERATOR',
    action: 'FAMILY_REPORTED',
    targetType: 'USER',
    targetId: fam.id,
    details: { familyName: fam.name, reason: cleanReason, details: cleanDetails },
    createdAt: nowIso,
  });
  persistStore();
  return { reportId };
}

// ----------------------------------------------------------------------------
// 9. WEEKLY FAMILY RANKING SETTLEMENT (MONDAY 00:00 IST, TOP 3 MEMBER REWARDS)
// ----------------------------------------------------------------------------
export function settleWeeklyFamilyRankingIfDue(
  options: { nowMs?: number; force?: boolean } = {}
): { settled: boolean; weekKey: string; rewardedFamilies: { familyId: string; rank: number; coinsPerMember: number }[] } {
  const store = getStore();
  const nowMs = options.nowMs ?? Date.now();
  const currentWeekKey = getIstWeekKey(nowMs);

  if (!options.force && store.lastWeeklyFamilyRankingSettlementKey === currentWeekKey) {
    return { settled: false, weekKey: currentWeekKey, rewardedFamilies: [] };
  }

  // First boot without prior week key: initialize key without prematurely resetting active week
  if (!options.force && !store.lastWeeklyFamilyRankingSettlementKey) {
    store.lastWeeklyFamilyRankingSettlementKey = currentWeekKey;
    persistStore();
    return { settled: false, weekKey: currentWeekKey, rewardedFamilies: [] };
  }

  const nowIso = new Date(nowMs).toISOString();
  // Rank families by their weekly activeness before resetting for the new week
  const ranked = (store.families || [])
    .filter((f) => (f.weeklyActiveness || 0) > 0)
    .sort((a, b) => (b.weeklyActiveness || 0) - (a.weeklyActiveness || 0))
    .slice(0, 3);

  const rewardedFamilies: { familyId: string; rank: number; coinsPerMember: number }[] = [];
  ranked.forEach((fam, idx) => {
    const rank = (idx + 1) as 1 | 2 | 3;
    const coins = FAMILY_CONFIG.weeklyTop3MemberRewards[rank] || 0;
    if (coins <= 0) return;

    const members = getFamilyMemberUids(fam);
    for (const uid of members) {
      awardServerFreeCoins({
        uid,
        requestedCoins: coins,
        ledgerType: 'TASK_REWARD',
        walletTxType: 'TASK_REWARD',
        source: 'FAMILY_WEEKLY_RANK',
        referenceId: `${fam.id}:${currentWeekKey}:rank${rank}`,
        idempotencyKey: `fam_wreward:${currentWeekKey}:${fam.id}:${uid}`,
        description: `${fam.name} Weekly Ranking #${rank} Reward`,
        nowMs,
      });
      sendOfficialMessage({
        userId: uid,
        title: `Family Weekly Rank #${rank}!`,
        body: `${fam.name} finished #${rank} in the Weekly Family Ranking! You earned +${coins} RIVO Coins.`,
        category: 'ACHIEVEMENT',
        referenceId: fam.id,
      });
    }

    pushFamilyNews(
      fam,
      {
        type: 'ACHIEVEMENT',
        title: `Ranked #${rank} in Weekly Family Ranking!`,
        body: `${fam.name} placed #${rank} this week with ${(fam.weeklyActiveness || 0).toLocaleString()} activeness. Every member earned +${coins} Coins.`,
      },
      nowIso
    );
    pushWorldFamilyNews(
      fam,
      'TOP_RANK',
      `#${rank} Weekly Family: ${fam.name}`,
      `${fam.name} finished #${rank} on the weekly leaderboard with ${(fam.weeklyActiveness || 0).toLocaleString()} activeness!`,
      nowIso
    );
    rewardedFamilies.push({ familyId: fam.id, rank, coinsPerMember: coins });
  });

  // Reset weekly activeness/donations/contributions on every family for the new week
  for (const fam of store.families || []) {
    fam.weeklyResetKeyIst = currentWeekKey;
    fam.weeklyActiveness = 0;
    fam.weeklyDonationsByUid = {};
    fam.weeklyContributionByUid = {};
  }

  store.lastWeeklyFamilyRankingSettlementKey = currentWeekKey;
  persistStore();
  return { settled: true, weekKey: currentWeekKey, rewardedFamilies };
}

// ----------------------------------------------------------------------------
// 10. FULL FAMILY DETAIL PAYLOAD (FOR ALL 5 TABS + GROUP CHAT)
// ----------------------------------------------------------------------------
export function getFamilyDetail(params: {
  viewerUid: string;
  familyId: string;
  onlineUids?: Set<string>;
}): FamilyDetailResponse {
  const store = getStore();
  const nowMs = Date.now();
  const todayIst = getIstDateKey(nowMs);
  const fam = (store.families || []).find((f) => f.id === params.familyId);
  if (!fam) throw new Error('Family not found.');
  ensureFamilyNormalized(fam, nowMs);

  const viewer = store.users[params.viewerUid];
  const viewerCharm = Math.max(0, Number(viewer?.charmPoints) || 0);
  const viewerRole = getFamilyRole(fam, params.viewerUid);
  const isMember = Boolean(viewerRole);
  const canManage = viewerRole === 'OWNER' || viewerRole === 'ADMIN';

  const lvlInfo = resolveFamilyLevelFromActiveness(fam.cumulativeActiveness || 0);
  const lvlCfg = lvlInfo.currentConfig;

  const renameCooldownMs = FAMILY_CONFIG.nameChangeCooldownDays * 86_400_000;
  let canRenameNow = true;
  let nextRenameAvailableAt: string | null = null;
  if (fam.lastNameChangedAt) {
    const lastMs = new Date(fam.lastNameChangedAt).getTime();
    if (Number.isFinite(lastMs) && nowMs - lastMs < renameCooldownMs) {
      canRenameNow = false;
      nextRenameAvailableAt = new Date(lastMs + renameCooldownMs).toISOString();
    }
  }

  const members: FamilyMemberDetailView[] = fam.memberIds
    .map((uid) => {
      const u = store.users[uid];
      const role = getFamilyRole(fam, uid) || 'MEMBER';
      const muteRec = fam.mutedMembers?.[uid];
      const isMuted = Boolean(muteRec && (!muteRec.mutedUntilMs || muteRec.mutedUntilMs > nowMs));
      const isOnline = Boolean(
        params.onlineUids ? params.onlineUids.has(uid) : u?.isOnline
      );
      return {
        uid,
        rivoId: u?.rivoId || '',
        username: u?.username || 'RIVO Member',
        avatarUrl: u?.avatarUrl || '',
        frameId: u?.frameId || null,
        vipLevel: u?.vipLevel || 0,
        userLevel: u?.userLevel || 1,
        charmPoints: u?.charmPoints || 0,
        role,
        weeklyContribution: fam.weeklyContributionByUid?.[uid] || 0,
        totalContribution: fam.totalContributionByUid?.[uid] || 0,
        weeklyDonation: fam.weeklyDonationsByUid?.[uid] || 0,
        isOnline,
        isMuted,
        mutedUntilMs: isMuted ? muteRec?.mutedUntilMs ?? null : null,
        joinedAt: fam.memberJoinedAt?.[uid] || fam.createdAt,
      };
    })
    .sort((a, b) => {
      const roleOrder = { OWNER: 0, ADMIN: 1, MEMBER: 2 };
      return (
        roleOrder[a.role] - roleOrder[b.role] ||
        b.weeklyContribution - a.weeklyContribution ||
        b.totalContribution - a.totalContribution
      );
    });

  const weeklyDonors = Object.entries(fam.weeklyDonationsByUid || {})
    .filter(([, amt]) => amt > 0)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 12)
    .map(([uid, amountCoins]) => {
      const u = store.users[uid];
      return {
        uid,
        username: u?.username || 'Member',
        avatarUrl: u?.avatarUrl || '',
        amountCoins,
      };
    });

  const topContributors = [...members]
    .sort((a, b) => b.weeklyContribution - a.weeklyContribution || b.totalContribution - a.totalContribution)
    .slice(0, 8)
    .map((m) => ({
      uid: m.uid,
      username: m.username,
      avatarUrl: m.avatarUrl,
      role: m.role,
      weeklyContribution: m.weeklyContribution,
      totalContribution: m.totalContribution,
    }));

  const viewerTasksDone = fam.dailyTaskCompletions?.[todayIst]?.[params.viewerUid] || [];
  const tasks = FAMILY_DAILY_TASKS.map((t) => ({
    ...t,
    completedToday: viewerTasksDone.includes(t.id),
  }));

  const viewerChestsClaimed = fam.dailyChestClaims?.[todayIst]?.[params.viewerUid] || [];
  const chests = FAMILY_DAILY_CHESTS.map((c) => ({
    ...c,
    unlocked: (fam.dailyActiveness || 0) >= c.requiredActiveness,
    claimedToday: viewerChestsClaimed.includes(c.id),
  }));

  const pendingApps = canManage
    ? (fam.applications || []).filter((a) => a.status === 'PENDING')
    : [];

  const bannedUsers = canManage
    ? (fam.bannedUids || []).map((uid) => {
        const u = store.users[uid];
        return {
          uid,
          username: u?.username || 'User',
          rivoId: u?.rivoId || '',
          avatarUrl: u?.avatarUrl || '',
        };
      })
    : [];

  const viewerMuteRec = fam.mutedMembers?.[params.viewerUid];
  const viewerMuted = Boolean(
    viewerMuteRec && (!viewerMuteRec.mutedUntilMs || viewerMuteRec.mutedUntilMs > nowMs)
  );

  return {
    family: {
      id: fam.id,
      numericId: fam.numericId || fam.id.slice(-6),
      name: fam.name,
      emblemId: fam.emblemId || FAMILY_EMBLEM_PRESETS[0].id,
      emblemImageUrl: fam.emblemImageUrl || null,
      level: fam.level || 1,
      memberCount: fam.memberIds.length,
      memberLimit: lvlCfg.memberLimit,
      maxAdmins: Math.min(FAMILY_CONFIG.maxAdminsHardCap, lvlCfg.maxAdmins),
      slogan: fam.slogan || fam.description || '',
      introduction: fam.introduction || fam.description || '',
      announcement: fam.announcement || '',
      announcementUpdatedAt: fam.announcementUpdatedAt || null,
      announcementUpdatedBy: fam.announcementUpdatedBy || null,
      countryTag: fam.countryTag || 'GLOBAL',
      joinMode: fam.joinMode || 'APPROVAL',
      requiredCharm: fam.requiredCharm || 0,
      freeJoin: Boolean(fam.freeJoin),
      weeklyActiveness: fam.weeklyActiveness || 0,
      cumulativeActiveness: fam.cumulativeActiveness || 0,
      dailyActiveness: fam.dailyActiveness || 0,
      nextLevelActiveness: lvlInfo.nextConfig?.minCumulativeActiveness ?? null,
      levelProgressPercent: lvlInfo.progressPercent,
      activenessToNextLevel: lvlInfo.activenessToNext,
      bannerFrameClass: lvlCfg.bannerFrameClass,
      bannerFrameName: lvlCfg.bannerFrameName,
      perkSummary: lvlCfg.perkSummary,
      tagBg: lvlCfg.tagBg,
      tagBorder: lvlCfg.tagBorder,
      tagText: lvlCfg.tagText,
      tag: (fam.customTagLabel || fam.tag || fam.name).slice(0, FAMILY_CONFIG.profileTagMaxLength),
      tagTier: resolveEffectiveFamilyTagTier(fam.level || 1, fam.selectedTagTier),
      selectedTagTier: fam.selectedTagTier ?? null,
      customTagLabel: fam.customTagLabel ?? null,
      treasuryBalanceCoins: fam.treasuryBalanceCoins || 0,
      treasuryTotalDonatedCoins: fam.treasuryTotalDonatedCoins || 0,
      voiceRoomId: fam.voiceRoomId || null,
      ownerUid: fam.ownerUid || fam.founderId,
      ownerName: fam.ownerName || fam.founderName,
      ownerAvatar: fam.ownerAvatar || '',
      lastNameChangedAt: fam.lastNameChangedAt || null,
      canRenameNow,
      nextRenameAvailableAt,
      createdAt: fam.createdAt,
    },
    viewer: {
      isMember,
      role: viewerRole,
      hasPendingApplication: (fam.applications || []).some(
        (a) => a.uid === params.viewerUid && a.status === 'PENDING'
      ),
      pendingApplicationsCount: countUserPendingApplications(params.viewerUid),
      leaveCooldownUntilMs: getUserLeaveCooldownUntilMs(params.viewerUid, nowMs),
      isMuted: viewerMuted,
      isBanned: (fam.bannedUids || []).includes(params.viewerUid),
      canManage,
      canDirectJoin: canUserDirectJoinFamily(fam, viewerCharm),
      myWeeklyContribution: fam.weeklyContributionByUid?.[params.viewerUid] || 0,
      myTotalContribution: fam.totalContributionByUid?.[params.viewerUid] || 0,
    },
    weeklyDonors,
    topContributors,
    tasks,
    chests,
    members,
    familyNews: (fam.news || []).slice(0, 60),
    worldNews: (store.worldFamilyNews || []).slice(0, 40),
    applications: pendingApps,
    bannedUsers,
    auditLogs: canManage ? (fam.auditLogs || []).slice(0, 80) : [],
    chatMessages: isMember ? (fam.chatMessages || []).slice(-120) : [],
  };
}
