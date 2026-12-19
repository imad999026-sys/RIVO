import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Crown,
  Film,
  Gem,
  Gift,
  Image as ImageIcon,
  Lock,
  Music,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  Trash2,
  Upload,
  XCircle,
} from 'lucide-react';
import { apiRequest } from '../lib/api';
import { GiftAnimationOverlay, type ActiveGiftVisual } from './GiftAnimationOverlay';
import { getGiftArtwork } from './RivoBrand';
import { CoinIcon } from './CoinIcon';
import type {
  AdminRole,
  GiftItem,
  GiftReturnRewardRecord,
  GiftStoreCategory,
  GiftTransaction,
} from '../types/rivo';

const STORE_CATEGORIES: GiftStoreCategory[] = [
  'Package',
  'Gift',
  'Special',
  'Member',
  'VIP',
];

const MAX_IMAGE_BYTES = 2 * 1024 * 1024;
const MAX_VIDEO_BYTES = 3 * 1024 * 1024;
const MAX_SOUND_BYTES = 2 * 1024 * 1024;

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Could not read file.'));
    reader.readAsDataURL(file);
  });
}

function inspectTransparentPngOrWebp(dataUrl: string): Promise<{
  width: number;
  height: number;
  hasTransparency: boolean;
}> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const w = img.naturalWidth;
      const h = img.naturalHeight;
      const canvas = document.createElement('canvas');
      canvas.width = Math.min(w, 256);
      canvas.height = Math.min(h, 256);
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        resolve({ width: w, height: h, hasTransparency: true });
        return;
      }
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
      let hasTransparent = false;
      for (let i = 3; i < data.length; i += 4) {
        if (data[i] < 250) {
          hasTransparent = true;
          break;
        }
      }
      resolve({ width: w, height: h, hasTransparency: hasTransparent });
    };
    img.onerror = () => reject(new Error('Could not decode uploaded image.'));
    img.src = dataUrl;
  });
}

function inspectVideoDuration(file: File): Promise<number> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const v = document.createElement('video');
    v.preload = 'metadata';
    v.onloadedmetadata = () => {
      const d = v.duration;
      URL.revokeObjectURL(url);
      resolve(Math.round(d * 10) / 10);
    };
    v.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Unsupported or unreadable video file.'));
    };
    v.src = url;
  });
}

interface GiftEditDraft {
  name: string;
  description: string;
  price: string;
  minVipLevel: string;
  storeCategory: GiftStoreCategory;
  sortOrder: string;
  charmReward: string;
  coinRewardEnabled: boolean;
  coinRewardMin: string;
  coinRewardMax: string;
  rewardProbability: string;
  isActive: boolean;
  rejectionReason: string;
  imageDataUrl: string | null;
  animationDataUrl: string | null;
  animationDurationSec: number | null;
  clearAnimation: boolean;
  soundDataUrl: string | null;
  clearSound: boolean;
}

function buildDraftFromGift(g: GiftItem): GiftEditDraft {
  return {
    name: g.name,
    description: g.description || '',
    price: String(g.price),
    minVipLevel: String(Math.max(0, Math.floor(g.minVipLevel || 0))),
    storeCategory: (STORE_CATEGORIES.includes(g.storeCategory as GiftStoreCategory)
      ? g.storeCategory
      : 'Gift') as GiftStoreCategory,
    sortOrder: String(g.sortOrder ?? 100),
    charmReward: String(
      typeof g.charmReward === 'number' ? g.charmReward : Math.round(g.price * 0.2)
    ),
    coinRewardEnabled: Boolean(g.coinRewardEnabled),
    coinRewardMin:
      typeof g.coinRewardMin === 'number' ? String(g.coinRewardMin) : '',
    coinRewardMax:
      typeof g.coinRewardMax === 'number' ? String(g.coinRewardMax) : '',
    rewardProbability:
      typeof g.rewardProbability === 'number' ? String(g.rewardProbability) : '',
    isActive: g.isActive !== false,
    rejectionReason: g.rejectionReason || '',
    imageDataUrl: null,
    animationDataUrl: null,
    animationDurationSec: g.animationDurationSec ?? null,
    clearAnimation: false,
    soundDataUrl: null,
    clearSound: false,
  };
}

function getTierBadge(price: number): { label: string; className: string } {
  if (price >= 10_001) {
    return {
      label: 'Full-Screen (10,001+)',
      className: 'bg-[#F5C451]/20 text-[#FCE3A1] border border-[#F5C451]/50',
    };
  }
  if (price >= 5_000) {
    return {
      label: 'Intermediate (5K–10K)',
      className: 'bg-[#A855F7]/20 text-[#E9D5FF] border border-[#A855F7]/50',
    };
  }
  return {
    label: 'Basic (50–4,999)',
    className: 'bg-[#087FFF]/20 text-[#38B6FF] border border-[#38B6FF]/40',
  };
}

export function AdminGiftManagement({ adminRole }: { adminRole: AdminRole }) {
  const [gifts, setGifts] = useState<GiftItem[]>([]);
  const [transactions, setTransactions] = useState<GiftTransaction[]>([]);
  const [rewardHistory, setRewardHistory] = useState<GiftReturnRewardRecord[]>([]);
  const [drafts, setDrafts] = useState<Record<string, GiftEditDraft>>({});
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [tab, setTab] = useState<'CATALOGUE' | 'PENDING' | 'CREATE' | 'TRANSACTIONS'>('CATALOGUE');
  const [categoryFilter, setCategoryFilter] = useState<'ALL' | GiftStoreCategory>('ALL');
  const [showInactive, setShowInactive] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [previewVisual, setPreviewVisual] = useState<ActiveGiftVisual | null>(null);

  // Add New Gift Form State
  const [newName, setNewName] = useState('');
  const [newDescription, setNewDescription] = useState('');
  const [newPrice, setNewPrice] = useState('1000');
  const [newMinVipLevel, setNewMinVipLevel] = useState('0');
  const [newCategory, setNewCategory] = useState<GiftStoreCategory>('Gift');
  const [newSortOrder, setNewSortOrder] = useState('33');
  const [newCharm, setNewCharm] = useState('200');
  const [newCoinRewardEnabled, setNewCoinRewardEnabled] = useState(true);
  const [newCoinRewardMin, setNewCoinRewardMin] = useState('200');
  const [newCoinRewardMax, setNewCoinRewardMax] = useState('2000');
  const [newCoinRewardProb, setNewCoinRewardProb] = useState('35');
  const [newImageDataUrl, setNewImageDataUrl] = useState<string | null>(null);
  const [newVideoDataUrl, setNewVideoDataUrl] = useState<string | null>(null);
  const [newVideoDuration, setNewVideoDuration] = useState<number | null>(null);
  const [newSoundDataUrl, setNewSoundDataUrl] = useState<string | null>(null);
  const [newSoundFileName, setNewSoundFileName] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  const loadGiftsData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiRequest<{
        gifts: GiftItem[];
        recentTransactions?: GiftTransaction[];
        rewardHistory?: GiftReturnRewardRecord[];
      }>('/api/admin/gifts');
      const list = res.gifts || [];
      setGifts(list);
      setTransactions(res.recentTransactions || []);
      setRewardHistory(res.rewardHistory || []);
      const nextDrafts: Record<string, GiftEditDraft> = {};
      for (const g of list) {
        nextDrafts[g.id] = buildDraftFromGift(g);
      }
      setDrafts(nextDrafts);
      setNewSortOrder(String(list.filter((x) => x.isActive !== false && x.status === 'APPROVED').length + 1));
    } catch (err: any) {
      setError(err.message || 'Could not load Gift Management data.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadGiftsData();
  }, [loadGiftsData]);

  const pendingGifts = useMemo(
    () => gifts.filter((g) => g.status === 'PENDING'),
    [gifts]
  );

  const activeApprovedCount = useMemo(
    () => gifts.filter((g) => g.status === 'APPROVED' && g.isActive !== false).length,
    [gifts]
  );

  const catalogueGifts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return gifts.filter((g) => {
      if (g.status === 'PENDING') return false;
      if (!showInactive && (g.isActive === false || g.status === 'REJECTED')) return false;
      if (categoryFilter !== 'ALL' && g.storeCategory !== categoryFilter) return false;
      if (q && !g.name.toLowerCase().includes(q) && !g.id.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [gifts, showInactive, categoryFilter, searchQuery]);

  const updateDraft = (id: string, patch: Partial<GiftEditDraft>) => {
    setDrafts((prev) => {
      const base = prev[id] || buildDraftFromGift(gifts.find((g) => g.id === id)!);
      return { ...prev, [id]: { ...base, ...patch } };
    });
  };

  const handlePickReplacementImage = async (
    file: File | undefined,
    onValid: (dataUrl: string) => void
  ) => {
    if (!file) return;
    setError(null);
    if (file.type !== 'image/png' && file.type !== 'image/webp') {
      setError('Only transparent PNG or WebP images are allowed.');
      return;
    }
    if (file.size > MAX_IMAGE_BYTES) {
      setError('Gift image exceeds the 2 MB maximum file size.');
      return;
    }
    try {
      const dataUrl = await readFileAsDataUrl(file);
      const info = await inspectTransparentPngOrWebp(dataUrl);
      if (info.width < 64 || info.height < 64 || info.width > 1024 || info.height > 1024) {
        setError(`Image size (${info.width}×${info.height}px) must be between 64×64 and 1024×1024px.`);
        return;
      }
      if (!info.hasTransparency) {
        setError('Uploaded gift image must have a genuine transparent background (PNG/WebP alpha channel).');
        return;
      }
      onValid(dataUrl);
    } catch (err: any) {
      setError(err.message || 'Could not validate transparent gift image.');
    }
  };

  const handlePickAnimationVideo = async (
    file: File | undefined,
    onValid: (dataUrl: string, durationSec: number) => void
  ) => {
    if (!file) return;
    setError(null);
    if (file.type !== 'video/mp4' && file.type !== 'video/webm') {
      setError('Only MP4 or WebM video files are allowed for gift animations.');
      return;
    }
    if (file.size > MAX_VIDEO_BYTES) {
      setError('Animation video exceeds strict 3 MB maximum.');
      return;
    }
    try {
      const duration = await inspectVideoDuration(file);
      if (!Number.isFinite(duration) || duration <= 0 || duration > 15) {
        setError('Animation duration must be 15 seconds or shorter.');
        return;
      }
      const dataUrl = await readFileAsDataUrl(file);
      onValid(dataUrl, duration);
    } catch (err: any) {
      setError(err.message || 'Could not validate animation video.');
    }
  };

  const handlePickSoundFile = async (
    file: File | undefined,
    onValid: (dataUrl: string, fileName: string) => void
  ) => {
    if (!file) return;
    setError(null);
    const allowedAudio = [
      'audio/mpeg',
      'audio/mp3',
      'audio/wav',
      'audio/x-wav',
      'audio/wave',
      'audio/ogg',
      'audio/webm',
    ];
    if (!allowedAudio.includes(file.type)) {
      setError('Only MP3, WAV, OGG, or WebM audio files are allowed for gift sound effects.');
      return;
    }
    if (file.size > MAX_SOUND_BYTES) {
      setError('Gift sound file exceeds the 2 MB maximum file size.');
      return;
    }
    try {
      const dataUrl = await readFileAsDataUrl(file);
      onValid(dataUrl, file.name);
    } catch (err: any) {
      setError(err.message || 'Could not read gift sound file.');
    }
  };

  const handleSaveGift = async (g: GiftItem) => {
    const d = drafts[g.id];
    if (!d) return;
    setBusyId(g.id);
    setError(null);
    setNotice(null);
    try {
      await apiRequest(`/api/admin/gifts/${g.id}`, {
        method: 'PATCH',
        body: {
          name: d.name.trim(),
          description: d.description.trim(),
          price: Number(d.price),
          minVipLevel: Math.max(0, Math.min(15, Math.floor(Number(d.minVipLevel) || 0))),
          storeCategory: d.storeCategory,
          sortOrder: Number(d.sortOrder),
          charmReward: Number(d.charmReward),
          coinRewardEnabled: d.coinRewardEnabled,
          coinRewardMin: d.coinRewardMin === '' ? null : Number(d.coinRewardMin),
          coinRewardMax: d.coinRewardMax === '' ? null : Number(d.coinRewardMax),
          rewardProbability: d.rewardProbability === '' ? null : Number(d.rewardProbability),
          isActive: d.isActive,
          imageDataUrl: d.imageDataUrl || undefined,
          animationDataUrl: d.animationDataUrl || undefined,
          animationDurationSec: d.animationDurationSec,
          clearAnimation: d.clearAnimation || undefined,
          soundDataUrl: d.soundDataUrl || undefined,
          clearSound: d.clearSound || undefined,
        },
      });
      setNotice(`Saved changes for "${d.name.trim()}".`);
      await loadGiftsData();
    } catch (err: any) {
      setError(err.message || 'Could not update gift.');
    } finally {
      setBusyId(null);
    }
  };

  const handleReviewGift = async (g: GiftItem, decision: 'APPROVE' | 'REJECT') => {
    const d = drafts[g.id] || buildDraftFromGift(g);
    setBusyId(g.id);
    setError(null);
    setNotice(null);
    try {
      await apiRequest(`/api/admin/gifts/${g.id}/review`, {
        method: 'POST',
        body: {
          decision,
          price: Number(d.price),
          minVipLevel: Math.max(0, Math.min(15, Math.floor(Number(d.minVipLevel) || 0))),
          storeCategory: d.storeCategory,
          charmReward: Number(d.charmReward),
          rejectionReason:
            decision === 'REJECT'
              ? d.rejectionReason.trim() || 'Did not meet RIVO Gift Store quality guidelines.'
              : undefined,
        },
      });
      setNotice(
        decision === 'APPROVE'
          ? `Approved and published "${g.name}" to Voice Room & Private Chat Gift Stores.`
          : `Rejected "${g.name}".`
      );
      await loadGiftsData();
    } catch (err: any) {
      setError(err.message || 'Could not review gift.');
    } finally {
      setBusyId(null);
    }
  };

  const handleCreateOfficialGift = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    if (!newImageDataUrl) {
      setError('Upload a genuine transparent PNG or WebP image for the new gift.');
      return;
    }
    setCreating(true);
    try {
      await apiRequest('/api/admin/gifts', {
        method: 'POST',
        body: {
          name: newName.trim(),
          description: newDescription.trim(),
          price: Number(newPrice),
          minVipLevel: Math.max(0, Math.min(15, Math.floor(Number(newMinVipLevel) || 0))),
          storeCategory: newCategory,
          sortOrder: Number(newSortOrder) || undefined,
          charmReward: Number(newCharm),
          coinRewardEnabled: newCoinRewardEnabled,
          coinRewardMin: newCoinRewardMin === '' ? null : Number(newCoinRewardMin),
          coinRewardMax: newCoinRewardMax === '' ? null : Number(newCoinRewardMax),
          rewardProbability: newCoinRewardProb === '' ? null : Number(newCoinRewardProb),
          imageDataUrl: newImageDataUrl,
          animationDataUrl: newVideoDataUrl || undefined,
          animationDurationSec: newVideoDuration,
          soundDataUrl: newSoundDataUrl || undefined,
          isActive: true,
        },
      });
      setNotice(`Added "${newName.trim()}" to the live RIVO Gift Store!`);
      setNewName('');
      setNewDescription('');
      setNewPrice('1000');
      setNewMinVipLevel('0');
      setNewCharm('200');
      setNewImageDataUrl(null);
      setNewVideoDataUrl(null);
      setNewVideoDuration(null);
      setNewSoundDataUrl(null);
      setNewSoundFileName(null);
      setTab('CATALOGUE');
      await loadGiftsData();
    } catch (err: any) {
      setError(err.message || 'Could not add new gift.');
    } finally {
      setCreating(false);
    }
  };

  const handleRefundTransaction = async (tx: GiftTransaction) => {
    setBusyId(tx.id);
    setError(null);
    setNotice(null);
    try {
      await apiRequest(`/api/admin/gifts/transactions/${tx.id}/refund`, {
        method: 'POST',
        body: { reason: 'Admin Gift Store refund & reward reversal' },
      });
      setNotice(`Refunded ${tx.giftName} (${tx.totalCoins.toLocaleString()} RIVO Coins) and revoked Charm/RIVO Coins.`);
      await loadGiftsData();
    } catch (err: any) {
      setError(err.message || 'Refund failed.');
    } finally {
      setBusyId(null);
    }
  };

  const triggerAnimationPreview = (g: GiftItem, draft?: GiftEditDraft) => {
    const effectivePrice = draft ? Number(draft.price) || g.price : g.price;
    const effectiveMinVip = draft
      ? Math.max(0, Math.min(15, Math.floor(Number(draft.minVipLevel) || 0)))
      : g.minVipLevel ?? 0;
    const effectiveTier =
      effectivePrice >= 10_001 ? 'CINEMATIC' : effectivePrice >= 5_000 ? 'PREMIUM' : 'NORMAL';
    const effectiveCharm = draft
      ? Number(draft.charmReward) || Math.round(effectivePrice * 0.2)
      : g.charmReward ?? Math.round(g.price * 0.2);

    setPreviewVisual({
      id: `admin_preview_${g.id}_${Date.now()}`,
      gift: {
        ...g,
        name: draft?.name || g.name,
        price: effectivePrice,
        minVipLevel: effectiveMinVip,
        imageUrl: draft?.imageDataUrl || g.imageUrl,
        animationUrl: draft?.clearAnimation ? null : draft?.animationDataUrl || g.animationUrl,
        soundUrl: draft?.clearSound ? null : draft?.soundDataUrl || g.soundUrl,
        charmReward: effectiveCharm,
      },
      isCinematic: effectiveTier === 'CINEMATIC',
      animationTier: effectiveTier,
      senderName: 'Admin Preview',
      receiverName: 'RIVO Star',
      quantity: 1,
      charmAwarded: effectiveCharm,
      rivoCoinsAwarded:
        (draft ? draft.coinRewardEnabled : g.coinRewardEnabled)
          ? Number(draft?.coinRewardMax || g.coinRewardMax || 0)
          : 0,
    });
  };

  return (
    <div className="space-y-4">
      {/* Top Summary Metrics */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-2xl bg-[#111A28] border border-[#24364A] p-3.5">
          <p className="text-[11px] text-[#91A1B5]">Live Approved Gifts</p>
          <p className="text-xl font-black font-mono-num text-white mt-0.5">{activeApprovedCount}</p>
        </div>
        <div className="rounded-2xl bg-[#111A28] border border-[#24364A] p-3.5">
          <p className="text-[11px] text-[#91A1B5]">Pending User Submissions</p>
          <p className="text-xl font-black font-mono-num text-amber-300 mt-0.5">{pendingGifts.length}</p>
        </div>
        <div className="rounded-2xl bg-[#111A28] border border-[#24364A] p-3.5">
          <p className="text-[11px] text-[#91A1B5]">Recent Gift Transactions</p>
          <p className="text-xl font-black font-mono-num text-[#38B6FF] mt-0.5">{transactions.length}</p>
        </div>
        <div className="rounded-2xl bg-[#111A28] border border-[#24364A] p-3.5">
          <p className="text-[11px] text-[#91A1B5]">Max RIVO Coin Reward</p>
          <p className="text-xl font-black font-mono-num text-[#F5C451] mt-0.5">
            {gifts
              .filter((g) => g.status === 'APPROVED' && g.isActive !== false && g.coinRewardEnabled)
              .reduce((m, g) => Math.max(m, g.coinRewardMax || 0), 0)
              .toLocaleString()}
          </p>
        </div>
      </div>

      {/* Sub-Navigation Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          {(
            [
              ['CATALOGUE', `Catalogue (${activeApprovedCount})`],
              ['PENDING', `Pending Approvals (${pendingGifts.length})`],
              ['CREATE', '+ Add New Gift'],
              ['TRANSACTIONS', `Transactions (${transactions.length})`],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => {
                setTab(id);
                setError(null);
              }}
              className={`min-h-[38px] px-3.5 rounded-xl text-xs font-bold border cursor-pointer transition ${
                tab === id
                  ? 'bg-[#087FFF] border-[#38B6FF] text-white'
                  : 'bg-[#111A28] border-[#24364A] text-[#91A1B5] hover:text-white'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={() => void loadGiftsData()}
          className="min-h-[36px] px-3 rounded-xl bg-[#111A28] border border-[#24364A] text-xs font-semibold text-[#C7D0DA] hover:text-white inline-flex items-center gap-1.5 cursor-pointer"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>Refresh</span>
        </button>
      </div>

      {error && (
        <div className="rounded-xl bg-rose-500/15 border border-rose-400/45 px-4 py-2.5 text-xs font-semibold text-rose-200">
          {error}
        </div>
      )}
      {notice && (
        <div className="rounded-xl bg-emerald-500/15 border border-emerald-400/45 px-4 py-2.5 text-xs font-semibold text-emerald-200">
          {notice}
        </div>
      )}

      {/* TAB 1: CATALOGUE MANAGEMENT & TAB 2: PENDING USER SUBMISSIONS */}
      {(tab === 'CATALOGUE' || tab === 'PENDING') && (
        <div className="space-y-4">
          {tab === 'CATALOGUE' && (
            <div className="flex flex-wrap items-center gap-2.5 bg-[#0E1524] border border-[#24364A] rounded-2xl p-3">
              <div className="relative flex-1 min-w-[180px]">
                <Search className="w-3.5 h-3.5 text-[#7F91A8] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search gifts by name or ID..."
                  className="w-full h-9 pl-8 pr-3 rounded-xl bg-[#070A10] border border-[#24364A] text-xs text-white focus:outline-none focus:border-[#087FFF]"
                />
              </div>

              <div className="flex flex-wrap items-center gap-1">
                {(['ALL', ...STORE_CATEGORIES] as const).map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setCategoryFilter(cat)}
                    className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold cursor-pointer ${
                      categoryFilter === cat
                        ? 'bg-[#7C3AED] text-white'
                        : 'bg-[#111A28] text-[#91A1B5] hover:text-white'
                    }`}
                  >
                    {cat}
                  </button>
                ))}
              </div>

              <label className="inline-flex items-center gap-1.5 text-[11px] text-[#C7D0DA] cursor-pointer ml-auto">
                <input
                  type="checkbox"
                  checked={showInactive}
                  onChange={(e) => setShowInactive(e.target.checked)}
                  className="rounded"
                />
                <span>Show Disabled / Legacy</span>
              </label>
            </div>
          )}

          {(tab === 'PENDING' ? pendingGifts : catalogueGifts).length === 0 ? (
            <div className="rounded-2xl bg-[#111A28] border border-[#24364A] p-8 text-center text-xs text-[#91A1B5]">
              {tab === 'PENDING'
                ? 'No user-created gifts awaiting approval.'
                : 'No gifts match the current search or category filter.'}
            </div>
          ) : (
            <div className="space-y-3.5">
              {(tab === 'PENDING' ? pendingGifts : catalogueGifts).map((g) => {
                const d = drafts[g.id] || buildDraftFromGift(g);
                const draftPriceNum = Number(d.price) || g.price;
                const tierBadge = getTierBadge(draftPriceNum);
                const previewImg = d.imageDataUrl || g.imageUrl || getGiftArtwork(g.iconKey, g.name);
                const isBusy = busyId === g.id;

                return (
                  <div
                    key={g.id}
                    className={`rounded-2xl border p-4 space-y-3.5 text-xs ${
                      d.isActive
                        ? 'bg-[#111A28] border-[#24364A]'
                        : 'bg-[#0C121D] border-rose-500/30 opacity-85'
                    }`}
                  >
                    <div className="flex flex-col xl:flex-row gap-4">
                      {/* Left Column: Actual Mobile Card Preview + Media Upload + Live Preview */}
                      <div className="flex items-start gap-3 shrink-0">
                        {/* Actual Mobile Gift Store Card Size Preview */}
                        <div className="flex flex-col items-center gap-1 shrink-0">
                          <div className="relative w-[90px] rounded-xl px-1.5 pt-2 pb-1.5 flex flex-col items-center text-center border border-[#F5C451]/55 bg-gradient-to-b from-[#251044] to-[#140A26] shadow-lg overflow-hidden">
                            {Number(d.minVipLevel) > 0 && (
                              <span className="absolute top-1 left-1 px-1 py-[1px] rounded bg-gradient-to-r from-[#D97706] to-[#F5C451] text-[#1A092B] text-[8px] font-black leading-tight">
                                VIP {Number(d.minVipLevel)}
                              </span>
                            )}
                            {Number(d.minVipLevel) > 0 && (
                              <span className="absolute top-1 right-1 w-3.5 h-3.5 rounded-full bg-[#0E071D]/90 border border-white/20 flex items-center justify-center">
                                <Lock className="w-2 h-2 text-[#FCE3A1]" />
                              </span>
                            )}
                            <div className="w-12 h-12 mt-2 flex items-center justify-center shrink-0">
                              <img
                                src={previewImg}
                                alt={d.name}
                                className="w-full h-full object-contain drop-shadow-[0_4px_10px_rgba(0,0,0,0.55)]"
                              />
                            </div>
                            <p className="mt-1 text-[10px] font-bold text-white truncate w-full leading-tight">
                              {d.name}
                            </p>
                            <div className="mt-0.5 inline-flex items-center justify-center gap-0.5 max-w-full">
                              <CoinIcon size="xs" />
                              <span className="text-[10px] font-extrabold font-mono-num tabular-nums text-[#F5C542] truncate">
                                {draftPriceNum.toLocaleString()}
                              </span>
                            </div>
                          </div>
                          <span className="text-[9px] text-[#8FA0B6]">Mobile Card Size</span>
                        </div>

                        <div className="space-y-1.5 min-w-[148px]">
                          <div className="flex items-center gap-1 flex-wrap">
                            <span className="font-mono-num text-[10px] px-1.5 py-0.5 rounded bg-white/10 text-[#C7D0DA]">
                              #{d.sortOrder}
                            </span>
                            {Number(d.minVipLevel) > 0 && (
                              <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-[#F5C451]/20 text-[#FCE3A1] border border-[#F5C451]/50 inline-flex items-center gap-0.5">
                                <Crown className="w-2.5 h-2.5" /> VIP {d.minVipLevel}+
                              </span>
                            )}
                            <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded ${tierBadge.className}`}>
                              {tierBadge.label}
                            </span>
                          </div>

                          <div className="flex flex-col gap-1.5 pt-0.5">
                            <button
                              type="button"
                              onClick={() => triggerAnimationPreview(g, d)}
                              className="px-2.5 py-1.5 rounded-lg bg-[#7C3AED]/25 hover:bg-[#7C3AED]/40 border border-[#A855F7]/50 text-[#E9D5FF] text-[11px] font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                            >
                              <Play className="w-3 h-3" />
                              <span>Preview Anim + Sound</span>
                            </button>

                            <label className="px-2.5 py-1.5 rounded-lg bg-[#087FFF]/15 hover:bg-[#087FFF]/30 border border-[#38B6FF]/40 text-[#38B6FF] text-[11px] font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer">
                              <ImageIcon className="w-3 h-3" />
                              <span>{d.imageDataUrl ? 'New PNG Ready' : 'Replace PNG/WebP'}</span>
                              <input
                                type="file"
                                accept="image/png,image/webp"
                                className="hidden"
                                onChange={(e) => {
                                  const f = e.target.files?.[0];
                                  e.target.value = '';
                                  void handlePickReplacementImage(f, (dataUrl) =>
                                    updateDraft(g.id, { imageDataUrl: dataUrl })
                                  );
                                }}
                              />
                            </label>

                            <label className="px-2.5 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-white/15 text-[#C7D0DA] text-[11px] font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer">
                              <Film className="w-3 h-3 text-[#C084FC]" />
                              <span>
                                {d.animationDataUrl
                                  ? 'New Video Ready'
                                  : g.animationUrl && !d.clearAnimation
                                    ? 'Replace Animation'
                                    : 'Upload Animation'}
                              </span>
                              <input
                                type="file"
                                accept="video/mp4,video/webm"
                                className="hidden"
                                onChange={(e) => {
                                  const f = e.target.files?.[0];
                                  e.target.value = '';
                                  void handlePickAnimationVideo(f, (dataUrl, dur) =>
                                    updateDraft(g.id, {
                                      animationDataUrl: dataUrl,
                                      animationDurationSec: dur,
                                      clearAnimation: false,
                                    })
                                  );
                                }}
                              />
                            </label>

                            <label className="px-2.5 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-white/15 text-[#C7D0DA] text-[11px] font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer">
                              <Music className="w-3 h-3 text-[#F5C451]" />
                              <span>
                                {d.soundDataUrl
                                  ? 'New Sound Ready'
                                  : g.soundUrl && !d.clearSound
                                    ? 'Replace Sound'
                                    : 'Upload Sound (MP3/WAV)'}
                              </span>
                              <input
                                type="file"
                                accept="audio/mpeg,audio/mp3,audio/wav,audio/ogg,audio/webm"
                                className="hidden"
                                onChange={(e) => {
                                  const f = e.target.files?.[0];
                                  e.target.value = '';
                                  void handlePickSoundFile(f, (dataUrl) =>
                                    updateDraft(g.id, {
                                      soundDataUrl: dataUrl,
                                      clearSound: false,
                                    })
                                  );
                                }}
                              />
                            </label>

                            <div className="flex flex-wrap gap-2">
                              {g.animationUrl && !d.clearAnimation && (
                                <button
                                  type="button"
                                  onClick={() => updateDraft(g.id, { clearAnimation: true, animationDataUrl: null })}
                                  className="text-[10px] text-rose-300 hover:underline inline-flex items-center gap-1 cursor-pointer"
                                >
                                  <Trash2 className="w-3 h-3" />
                                  <span>Remove video</span>
                                </button>
                              )}
                              {g.soundUrl && !d.clearSound && (
                                <button
                                  type="button"
                                  onClick={() => updateDraft(g.id, { clearSound: true, soundDataUrl: null })}
                                  className="text-[10px] text-amber-300 hover:underline inline-flex items-center gap-1 cursor-pointer"
                                >
                                  <Trash2 className="w-3 h-3" />
                                  <span>Remove sound</span>
                                </button>
                              )}
                            </div>
                          </div>
                        </div>
                      </div>

                      {/* Right Column: Full Field Editor */}
                      <div className="flex-1 space-y-3">
                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
                          <div>
                            <label className="block text-[10px] font-bold text-[#91A1B5] mb-1">Gift Name</label>
                            <input
                              type="text"
                              value={d.name}
                              onChange={(e) => updateDraft(g.id, { name: e.target.value })}
                              maxLength={48}
                              className="w-full h-9 px-2.5 rounded-lg bg-[#070A10] border border-[#24364A] text-xs text-white"
                            />
                          </div>

                          <div>
                            <label className="block text-[10px] font-bold text-[#91A1B5] mb-1">
                              Price (Coins)
                            </label>
                            <input
                              type="number"
                              min={10}
                              max={20000000}
                              value={d.price}
                              onChange={(e) => {
                                const val = e.target.value;
                                const num = Number(val);
                                updateDraft(g.id, {
                                  price: val,
                                  charmReward: Number.isFinite(num) && num >= 0 ? String(Math.round(num * 0.2)) : d.charmReward,
                                });
                              }}
                              className="w-full h-9 px-2.5 rounded-lg bg-[#070A10] border border-[#24364A] text-xs font-mono-num text-[#FCE3A1]"
                            />
                          </div>

                          <div>
                            <label className="block text-[10px] font-bold text-[#91A1B5] mb-1">
                              Min VIP (0–15)
                            </label>
                            <input
                              type="number"
                              min={0}
                              max={15}
                              value={d.minVipLevel}
                              onChange={(e) => updateDraft(g.id, { minVipLevel: e.target.value })}
                              className="w-full h-9 px-2.5 rounded-lg bg-[#070A10] border border-[#F5C451]/40 text-xs font-mono-num text-[#FCE3A1]"
                            />
                          </div>

                          <div>
                            <label className="block text-[10px] font-bold text-[#91A1B5] mb-1">Category</label>
                            <select
                              value={d.storeCategory}
                              onChange={(e) =>
                                updateDraft(g.id, { storeCategory: e.target.value as GiftStoreCategory })
                              }
                              className="w-full h-9 px-2.5 rounded-lg bg-[#070A10] border border-[#24364A] text-xs text-white"
                            >
                              {STORE_CATEGORIES.map((c) => (
                                <option key={c} value={c}>
                                  {c}
                                </option>
                              ))}
                            </select>
                          </div>

                          <div className="grid grid-cols-2 gap-1.5">
                            <div>
                              <label className="block text-[10px] font-bold text-[#91A1B5] mb-1">Order</label>
                              <input
                                type="number"
                                min={1}
                                max={9999}
                                value={d.sortOrder}
                                onChange={(e) => updateDraft(g.id, { sortOrder: e.target.value })}
                                className="w-full h-9 px-2 rounded-lg bg-[#070A10] border border-[#24364A] text-xs font-mono-num text-white"
                              />
                            </div>
                            <div>
                              <label className="block text-[10px] font-bold text-[#91A1B5] mb-1">
                                Charm
                              </label>
                              <input
                                type="number"
                                min={0}
                                value={d.charmReward}
                                onChange={(e) => updateDraft(g.id, { charmReward: e.target.value })}
                                className="w-full h-9 px-2 rounded-lg bg-[#070A10] border border-[#24364A] text-xs font-mono-num text-[#D8B4FE]"
                              />
                            </div>
                          </div>
                        </div>

                        {/* RIVO Coin Reward Configuration Strip */}
                        <div className="rounded-xl bg-[#090E1A] border border-[#F5C451]/25 p-2.5 grid grid-cols-2 sm:grid-cols-4 gap-2.5 items-end">
                          <label className="flex items-center gap-2 h-9 px-2.5 rounded-lg bg-[#111A28] border border-[#24364A] cursor-pointer">
                            <input
                              type="checkbox"
                              checked={d.coinRewardEnabled}
                              onChange={(e) =>
                                updateDraft(g.id, { coinRewardEnabled: e.target.checked })
                              }
                            />
                            <span className="text-[11px] font-bold text-[#F5C451]">RIVO Coins On</span>
                          </label>

                          <div>
                            <label className="block text-[10px] text-[#91A1B5] mb-1">Min RIVO Coins</label>
                            <input
                              type="number"
                              min={0}
                              disabled={!d.coinRewardEnabled}
                              value={d.coinRewardMin}
                              onChange={(e) => updateDraft(g.id, { coinRewardMin: e.target.value })}
                              placeholder="0"
                              className="w-full h-9 px-2.5 rounded-lg bg-[#070A10] border border-[#24364A] text-xs font-mono-num text-white disabled:opacity-40"
                            />
                          </div>

                          <div>
                            <label className="block text-[10px] text-[#91A1B5] mb-1">Max RIVO Coins</label>
                            <input
                              type="number"
                              min={0}
                              disabled={!d.coinRewardEnabled}
                              value={d.coinRewardMax}
                              onChange={(e) => updateDraft(g.id, { coinRewardMax: e.target.value })}
                              placeholder="0"
                              className="w-full h-9 px-2.5 rounded-lg bg-[#070A10] border border-[#24364A] text-xs font-mono-num text-[#FCE3A1] disabled:opacity-40"
                            />
                          </div>

                          <div>
                            <label className="block text-[10px] text-[#91A1B5] mb-1">Probability %</label>
                            <input
                              type="number"
                              min={0}
                              max={100}
                              step="0.5"
                              disabled={!d.coinRewardEnabled}
                              value={d.rewardProbability}
                              onChange={(e) => updateDraft(g.id, { rewardProbability: e.target.value })}
                              placeholder="0..100"
                              className="w-full h-9 px-2.5 rounded-lg bg-[#070A10] border border-[#24364A] text-xs font-mono-num text-white disabled:opacity-40"
                            />
                          </div>
                        </div>

                        {g.status === 'PENDING' && (
                          <input
                            type="text"
                            value={d.rejectionReason}
                            onChange={(e) => updateDraft(g.id, { rejectionReason: e.target.value })}
                            placeholder="Optional rejection reason if rejecting this user-created gift..."
                            className="w-full h-9 px-3 rounded-lg bg-[#070A10] border border-[#24364A] text-xs text-white"
                          />
                        )}

                        {/* Footer Controls */}
                        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                          <div className="flex items-center gap-3 text-[11px] text-[#91A1B5]">
                            <span>
                              ID: <code className="text-[#C7D0DA]">{g.id}</code>
                            </span>
                            <span>
                              By: <strong className="text-white">{g.submittedByName || g.submittedBy}</strong>
                            </span>
                            <label className="inline-flex items-center gap-1.5 cursor-pointer text-white font-semibold">
                              <input
                                type="checkbox"
                                checked={d.isActive}
                                onChange={(e) => updateDraft(g.id, { isActive: e.target.checked })}
                              />
                              <span>{d.isActive ? 'Active in Store' : 'Disabled'}</span>
                            </label>
                          </div>

                          <div className="flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void handleSaveGift(g)}
                              className="px-3.5 py-1.5 rounded-lg bg-[#087FFF] hover:bg-[#1E90FF] disabled:opacity-50 text-white font-bold inline-flex items-center gap-1.5 cursor-pointer"
                            >
                              <Save className="w-3.5 h-3.5" />
                              <span>{isBusy ? 'Saving...' : 'Save Changes'}</span>
                            </button>

                            {g.status !== 'APPROVED' && (
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => void handleReviewGift(g, 'APPROVE')}
                                className="px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-bold inline-flex items-center gap-1.5 cursor-pointer"
                              >
                                <CheckCircle2 className="w-3.5 h-3.5" />
                                <span>Approve &amp; Publish</span>
                              </button>
                            )}

                            {g.status === 'PENDING' && (
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => void handleReviewGift(g, 'REJECT')}
                                className="px-3.5 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 disabled:opacity-50 text-white font-bold inline-flex items-center gap-1.5 cursor-pointer"
                              >
                                <XCircle className="w-3.5 h-3.5" />
                                <span>Reject</span>
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* TAB 3: ADD NEW OFFICIAL GIFT */}
      {tab === 'CREATE' && (
        <form
          onSubmit={handleCreateOfficialGift}
          className="rounded-2xl bg-[#111A28] border border-[#24364A] p-5 space-y-4 text-xs"
        >
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="text-base font-bold text-white flex items-center gap-2">
                <Plus className="w-4 h-4 text-[#F5C451]" />
                <span>Add New Gift to RIVO Gift Store</span>
              </h3>
              <p className="text-[#91A1B5] mt-0.5">
                Requires a genuine transparent PNG or WebP image (no solid backgrounds or baked-in labels).
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
            <div>
              <label className="block text-[10px] font-bold uppercase text-[#91A1B5] mb-1">
                Gift Name *
              </label>
              <input
                type="text"
                required
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                maxLength={48}
                placeholder="e.g. Emerald Crown"
                className="w-full h-10 px-3 rounded-xl bg-[#070A10] border border-[#24364A] text-white"
              />
            </div>

            <div>
              <label className="block text-[10px] font-bold uppercase text-[#91A1B5] mb-1">
                Price (RIVO Coins) *
              </label>
              <input
                type="number"
                required
                min={10}
                max={20000000}
                value={newPrice}
                onChange={(e) => {
                  setNewPrice(e.target.value);
                  const n = Number(e.target.value);
                  if (Number.isFinite(n) && n >= 0) {
                    setNewCharm(String(Math.round(n * 0.2)));
                  }
                }}
                className="w-full h-10 px-3 rounded-xl bg-[#070A10] border border-[#24364A] font-mono-num text-[#FCE3A1]"
              />
            </div>

            <div>
              <label className="block text-[10px] font-bold uppercase text-[#91A1B5] mb-1">
                Min VIP Level (0–15)
              </label>
              <input
                type="number"
                min={0}
                max={15}
                value={newMinVipLevel}
                onChange={(e) => setNewMinVipLevel(e.target.value)}
                className="w-full h-10 px-3 rounded-xl bg-[#070A10] border border-[#F5C451]/45 font-mono-num text-[#FCE3A1]"
              />
            </div>

            <div>
              <label className="block text-[10px] font-bold uppercase text-[#91A1B5] mb-1">
                Store Category *
              </label>
              <select
                value={newCategory}
                onChange={(e) => setNewCategory(e.target.value as GiftStoreCategory)}
                className="w-full h-10 px-3 rounded-xl bg-[#070A10] border border-[#24364A] text-white"
              >
                {STORE_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-[10px] font-bold uppercase text-[#91A1B5] mb-1">
                  Charm (0.2×)
                </label>
                <input
                  type="number"
                  min={0}
                  value={newCharm}
                  onChange={(e) => setNewCharm(e.target.value)}
                  className="w-full h-10 px-2.5 rounded-xl bg-[#070A10] border border-[#24364A] font-mono-num text-[#D8B4FE]"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold uppercase text-[#91A1B5] mb-1">
                  Sort Order
                </label>
                <input
                  type="number"
                  min={1}
                  value={newSortOrder}
                  onChange={(e) => setNewSortOrder(e.target.value)}
                  className="w-full h-10 px-2.5 rounded-xl bg-[#070A10] border border-[#24364A] font-mono-num text-white"
                />
              </div>
            </div>
          </div>

          <div>
            <label className="block text-[10px] font-bold uppercase text-[#91A1B5] mb-1">
              Description
            </label>
            <input
              type="text"
              value={newDescription}
              onChange={(e) => setNewDescription(e.target.value)}
              maxLength={200}
              placeholder="Short description of this gift..."
              className="w-full h-10 px-3 rounded-xl bg-[#070A10] border border-[#24364A] text-white"
            />
          </div>

          {/* RIVO Coin Reward Config */}
          <div className="rounded-xl bg-[#090E1A] border border-[#F5C451]/30 p-3 grid grid-cols-2 sm:grid-cols-4 gap-3 items-end">
            <label className="flex items-center gap-2 h-10 px-3 rounded-xl bg-[#111A28] border border-[#24364A] cursor-pointer">
              <input
                type="checkbox"
                checked={newCoinRewardEnabled}
                onChange={(e) => setNewCoinRewardEnabled(e.target.checked)}
              />
              <span className="font-bold text-[#F5C451]">Enable RIVO Coins</span>
            </label>
            <div>
              <label className="block text-[10px] text-[#91A1B5] mb-1">Min RIVO Coins</label>
              <input
                type="number"
                min={0}
                disabled={!newCoinRewardEnabled}
                value={newCoinRewardMin}
                onChange={(e) => setNewCoinRewardMin(e.target.value)}
                className="w-full h-10 px-3 rounded-xl bg-[#070A10] border border-[#24364A] font-mono-num text-white disabled:opacity-40"
              />
            </div>
            <div>
              <label className="block text-[10px] text-[#91A1B5] mb-1">Max RIVO Coins</label>
              <input
                type="number"
                min={0}
                disabled={!newCoinRewardEnabled}
                value={newCoinRewardMax}
                onChange={(e) => setNewCoinRewardMax(e.target.value)}
                className="w-full h-10 px-3 rounded-xl bg-[#070A10] border border-[#24364A] font-mono-num text-[#FCE3A1] disabled:opacity-40"
              />
            </div>
            <div>
              <label className="block text-[10px] text-[#91A1B5] mb-1">Probability %</label>
              <input
                type="number"
                min={0}
                max={100}
                step="0.5"
                disabled={!newCoinRewardEnabled}
                value={newCoinRewardProb}
                onChange={(e) => setNewCoinRewardProb(e.target.value)}
                className="w-full h-10 px-3 rounded-xl bg-[#070A10] border border-[#24364A] font-mono-num text-white disabled:opacity-40"
              />
            </div>
          </div>

          {/* Transparent Image + Optional Animation Video + Optional Sound File Uploads */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <label className="rounded-2xl border border-dashed border-[#38B6FF]/55 bg-[#080D18] p-3.5 flex items-center gap-3 cursor-pointer hover:bg-[#0D1628]">
              <div className="w-16 h-16 rounded-xl border border-[#24364A] bg-gradient-to-b from-[#251044] to-[#140A26] flex items-center justify-center shrink-0 overflow-hidden p-1.5">
                {newImageDataUrl ? (
                  <img src={newImageDataUrl} alt="New gift" className="w-full h-full object-contain" />
                ) : (
                  <ImageIcon className="w-6 h-6 text-[#38B6FF]" />
                )}
              </div>
              <div className="min-w-0">
                <p className="font-bold text-white">Transparent Artwork *</p>
                <p className="text-[11px] text-[#91A1B5] mt-0.5">
                  PNG/WebP alpha (64–1024px, ≤2 MB)
                </p>
              </div>
              <input
                type="file"
                accept="image/png,image/webp"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  e.target.value = '';
                  void handlePickReplacementImage(f, (dataUrl) => setNewImageDataUrl(dataUrl));
                }}
              />
            </label>

            <label className="rounded-2xl border border-dashed border-[#A855F7]/55 bg-[#080D18] p-3.5 flex items-center gap-3 cursor-pointer hover:bg-[#130D24]">
              <div className="w-16 h-16 rounded-xl border border-[#A855F7]/40 bg-[#150C26] flex items-center justify-center shrink-0">
                <Film className="w-6 h-6 text-[#C084FC]" />
              </div>
              <div className="min-w-0">
                <p className="font-bold text-white">Animation File</p>
                <p className="text-[11px] text-[#91A1B5] mt-0.5 truncate">
                  {newVideoDataUrl
                    ? `Loaded (${newVideoDuration ?? '?'}s)`
                    : 'MP4/WebM · ≤3 MB · ≤15s'}
                </p>
              </div>
              <input
                type="file"
                accept="video/mp4,video/webm"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  e.target.value = '';
                  void handlePickAnimationVideo(f, (dataUrl, dur) => {
                    setNewVideoDataUrl(dataUrl);
                    setNewVideoDuration(dur);
                  });
                }}
              />
            </label>

            <label className="rounded-2xl border border-dashed border-[#F5C451]/55 bg-[#080D18] p-3.5 flex items-center gap-3 cursor-pointer hover:bg-[#1B1326]">
              <div className="w-16 h-16 rounded-xl border border-[#F5C451]/40 bg-[#1E142B] flex items-center justify-center shrink-0">
                <Music className="w-6 h-6 text-[#F5C451]" />
              </div>
              <div className="min-w-0">
                <p className="font-bold text-white">Sound Effect File</p>
                <p className="text-[11px] text-[#91A1B5] mt-0.5 truncate">
                  {newSoundFileName ? newSoundFileName : 'MP3/WAV/OGG · ≤2 MB'}
                </p>
              </div>
              <input
                type="file"
                accept="audio/mpeg,audio/mp3,audio/wav,audio/ogg,audio/webm"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  e.target.value = '';
                  void handlePickSoundFile(f, (dataUrl, fileName) => {
                    setNewSoundDataUrl(dataUrl);
                    setNewSoundFileName(fileName);
                  });
                }}
              />
            </label>
          </div>

          <button
            type="submit"
            disabled={creating}
            className="h-11 px-6 rounded-xl bg-gradient-to-r from-[#087FFF] to-[#7C3AED] hover:brightness-110 disabled:opacity-50 text-white font-extrabold inline-flex items-center gap-2 cursor-pointer"
          >
            <Upload className="w-4 h-4" />
            <span>{creating ? 'Publishing Gift...' : 'Create & Publish Official Gift'}</span>
          </button>
        </form>
      )}

      {/* TAB 4: GIFT TRANSACTIONS & RIVO COIN REWARDS */}
      {tab === 'TRANSACTIONS' && (
        <div className="grid lg:grid-cols-2 gap-4 text-xs">
          <div className="rounded-2xl bg-[#111A28] border border-[#24364A] p-4 space-y-3">
            <h3 className="text-sm font-bold text-white flex items-center gap-2">
              <Gift className="w-4 h-4 text-[#38B6FF]" />
              <span>Recent Gift Transactions ({transactions.length})</span>
            </h3>
            {transactions.length === 0 ? (
              <p className="text-[#91A1B5]">No gift transactions recorded yet.</p>
            ) : (
              <div className="space-y-2 max-h-[480px] overflow-y-auto pr-1">
                {transactions.map((tx) => (
                  <div
                    key={tx.id}
                    className="rounded-xl bg-[#070A10] border border-[#24364A] p-3 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <p className="font-bold text-white truncate">
                        {tx.quantity}× {tx.giftName}{' '}
                        {tx.status === 'REFUNDED' && (
                          <span className="text-[10px] px-1.5 py-0.5 rounded bg-rose-500/20 text-rose-300 ml-1">
                            REFUNDED
                          </span>
                        )}
                      </p>
                      <p className="text-[11px] text-[#91A1B5] truncate">
                        {tx.senderName} → {tx.receiverName} ·{' '}
                        {new Date(tx.createdAt).toLocaleString()}
                      </p>
                      <p className="text-[11px] font-mono-num tabular-nums mt-0.5 flex items-center gap-2 flex-wrap">
                        <span className="text-[#F5C542] inline-flex items-center gap-1 font-bold">
                          <CoinIcon size="xs" />
                          <span>{tx.totalCoins.toLocaleString()}</span>
                        </span>
                        <span className="text-[#D8B4FE] inline-flex items-center gap-0.5">
                          <Gem className="w-3 h-3" />+{(tx.charmAwarded ?? Math.floor(tx.totalCoins * 0.2)).toLocaleString()} Charm
                        </span>
                        {tx.rivoCoinsAwarded && tx.rivoCoinsAwarded > 0 ? (
                          <span className="text-[#F5C542] inline-flex items-center gap-1 font-semibold">
                            <CoinIcon size="xs" />
                            <span>+{tx.rivoCoinsAwarded.toLocaleString()} RIVO Coins</span>
                          </span>
                        ) : null}
                      </p>
                    </div>
                    {tx.status !== 'REFUNDED' &&
                      (adminRole === 'SUPER_ADMIN' || adminRole === 'ADMIN' || adminRole === 'FINANCE_ADMIN') && (
                        <button
                          type="button"
                          disabled={busyId === tx.id}
                          onClick={() => void handleRefundTransaction(tx)}
                          className="px-2.5 py-1.5 rounded-lg bg-rose-500/20 hover:bg-rose-500/35 border border-rose-400/40 text-rose-200 font-semibold inline-flex items-center gap-1 shrink-0 cursor-pointer"
                        >
                          <RotateCcw className="w-3 h-3" />
                          <span>Refund</span>
                        </button>
                      )}
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="rounded-2xl bg-[#111A28] border border-[#24364A] p-4 space-y-3">
            <h3 className="text-sm font-bold text-white flex items-center gap-2">
              <CoinIcon size="sm" />
              <span>RIVO Coin Return Reward Ledger ({rewardHistory.length})</span>
            </h3>
            {rewardHistory.length === 0 ? (
              <p className="text-[#91A1B5]">No RIVO Coin reward records yet.</p>
            ) : (
              <div className="space-y-2 max-h-[480px] overflow-y-auto pr-1">
                {rewardHistory.map((rw) => {
                  const rewardCoins = rw.coinsAwarded ?? 0;
                  return (
                    <div
                      key={rw.id}
                      className="rounded-xl bg-[#070A10] border border-[#24364A] p-3 flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <p className="font-bold text-white truncate">
                          {rw.giftName} · {rw.senderName} → {rw.receiverName}
                        </p>
                        <p className="text-[11px] text-[#91A1B5] truncate">
                          {rw.matchedRuleLabel} · {new Date(rw.createdAt).toLocaleString()}
                        </p>
                        {rw.skipReason && (
                          <p className="text-[10px] text-[#8E9DB3] truncate mt-0.5">{rw.skipReason}</p>
                        )}
                      </div>
                      <div className="text-right font-mono-num shrink-0">
                        <span
                          className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                            rw.status === 'CREDITED'
                              ? 'bg-emerald-500/20 text-emerald-300'
                              : rw.status === 'REVOKED'
                                ? 'bg-rose-500/20 text-rose-300'
                                : 'bg-white/10 text-[#91A1B5]'
                          }`}
                        >
                          {rw.status}
                        </span>
                        {rewardCoins > 0 && (
                          <p className="text-[#F5C451] font-bold mt-1">
                            +{rewardCoins.toLocaleString()} RIVO Coins
                          </p>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Live Admin Gift Animation Preview Overlay */}
      <GiftAnimationOverlay
        activeGift={previewVisual}
        onComplete={() => setPreviewVisual(null)}
      />
    </div>
  );
}
