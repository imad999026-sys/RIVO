import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Crown,
  Film,
  Flag,
  Image as ImageIcon,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  User as UserIcon,
  XCircle,
} from 'lucide-react';
import { apiRequest } from '../lib/api';
import { COMMUNITY_GIFT_CONFIG } from '../config/communityGiftsConfig';
import { CoinIcon } from './CoinIcon';
import type { AdminRole, GiftItem } from '../types/rivo';

interface AdminCommunityGiftItem extends GiftItem {
  creator: {
    uid: string;
    rivoId: string;
    username: string;
    avatarUrl: string;
    vipLevel: number;
    createdAt: string | null;
  };
  creatorHistory: {
    totalSubmitted: number;
    approvedCount: number;
    rejectedCount: number;
    changesRequestedCount: number;
    takenDownCount: number;
    pendingCount: number;
    recent: {
      id: string;
      name: string;
      status: GiftItem['status'];
      price: number;
      createdAt: string;
    }[];
  };
}

type ReviewQueueTab = 'PENDING' | 'APPROVED' | 'REJECTED';

const CHECKERBOARD_STYLE: React.CSSProperties = {
  backgroundImage:
    'linear-gradient(45deg, #273244 25%, transparent 25%), linear-gradient(-45deg, #273244 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #273244 75%), linear-gradient(-45deg, transparent 75%, #273244 75%)',
  backgroundSize: '14px 14px',
  backgroundPosition: '0 0, 0 7px, 7px -7px, -7px 0',
  backgroundColor: '#161E2E',
};

function formatBytes(bytes?: number | null): string {
  if (!bytes || bytes <= 0) return '—';
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

export function AdminCommunityGiftReview({ adminRole }: { adminRole: AdminRole }) {
  const [items, setItems] = useState<AdminCommunityGiftItem[]>([]);
  const [allowedPrices, setAllowedPrices] = useState<readonly number[]>(
    COMMUNITY_GIFT_CONFIG.adminAllowedPrices
  );
  const [activeTab, setActiveTab] = useState<ReviewQueueTab>('PENDING');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Preview mode toggle (animation vs static)
  const [showStaticPreview, setShowStaticPreview] = useState(false);

  // Review action inputs for the currently selected item
  const [approvePrice, setApprovePrice] = useState<number>(100);
  const [approveCategory, setApproveCategory] = useState<'Gift'>('Gift');
  const [approveMinVip, setApproveMinVip] = useState<number>(0);
  const [approveNote, setApproveNote] = useState<string>('');
  const [rejectReason, setRejectReason] = useState<string>('');
  const [changesNote, setChangesNote] = useState<string>('');
  const [takedownReason, setTakedownReason] = useState<string>('');

  const loadQueue = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiRequest<{
        items: AdminCommunityGiftItem[];
        allowedPrices: number[];
      }>('/api/admin/community-gifts');
      setItems(res.items || []);
      if (Array.isArray(res.allowedPrices) && res.allowedPrices.length > 0) {
        setAllowedPrices(res.allowedPrices);
      }
    } catch (err: any) {
      setError(err?.message || 'Could not load community gift review queue.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadQueue();
  }, [loadQueue]);

  const tabBuckets = useMemo(() => {
    const pending = items.filter(
      (i) => i.status === 'PENDING' || i.status === 'CHANGES_REQUESTED'
    );
    const approved = items.filter((i) => i.status === 'APPROVED' && i.isActive !== false);
    const rejected = items.filter(
      (i) => i.status === 'REJECTED' || i.status === 'TAKEN_DOWN'
    );
    return { PENDING: pending, APPROVED: approved, REJECTED: rejected };
  }, [items]);

  const filteredItems = tabBuckets[activeTab];

  const selectedItem = useMemo(() => {
    if (!filteredItems.length) return null;
    const found = filteredItems.find((i) => i.id === selectedId);
    return found || filteredItems[0];
  }, [filteredItems, selectedId]);

  useEffect(() => {
    if (!selectedItem) return;
    setSelectedId(selectedItem.id);
    const defaultPrice = allowedPrices.includes(selectedItem.suggestedPrice ?? selectedItem.price)
      ? (selectedItem.suggestedPrice ?? selectedItem.price)
      : allowedPrices[0] || 100;
    setApprovePrice(defaultPrice);
    setApproveCategory('Gift');
    setApproveMinVip(Math.max(0, Math.min(15, selectedItem.minVipLevel || 0)));
    setApproveNote('');
    setRejectReason('');
    setChangesNote('');
    setTakedownReason('');
    setShowStaticPreview(false);
  }, [selectedItem?.id, allowedPrices]);

  const submitReviewAction = async (
    action: 'APPROVE' | 'REJECT' | 'REQUEST_CHANGES' | 'TAKEDOWN'
  ) => {
    if (!selectedItem) return;
    setError(null);
    setNotice(null);

    if (action === 'REJECT' && rejectReason.trim().length < 3) {
      setError('Please enter a clear rejection reason before rejecting.');
      return;
    }
    if (action === 'REQUEST_CHANGES' && changesNote.trim().length < 3) {
      setError('Please enter a feedback note explaining the changes required.');
      return;
    }

    setBusy(true);
    try {
      const body: Record<string, unknown> = { action };
      if (action === 'APPROVE') {
        body.finalPrice = approvePrice;
        body.category = approveCategory;
        body.minVipLevel = approveMinVip;
        if (approveNote.trim()) body.note = approveNote.trim();
      } else if (action === 'REJECT') {
        body.reason = rejectReason.trim();
      } else if (action === 'REQUEST_CHANGES') {
        body.reason = changesNote.trim();
      } else if (action === 'TAKEDOWN') {
        body.reason =
          takedownReason.trim() || 'Removed by RIVO moderation team after review.';
      }

      await apiRequest(`/api/admin/community-gifts/${encodeURIComponent(selectedItem.id)}/review`, {
        method: 'POST',
        body,
      });

      const actionLabels: Record<typeof action, string> = {
        APPROVE: `Approved "${selectedItem.name}" at ${approvePrice.toLocaleString()} coins (${approveCategory}).`,
        REJECT: `Rejected "${selectedItem.name}" and notified the creator.`,
        REQUEST_CHANGES: `Requested changes for "${selectedItem.name}" and notified the creator.`,
        TAKEDOWN: `Took down "${selectedItem.name}". It has been removed from the Gift Store.`,
      };
      setNotice(actionLabels[action]);
      await loadQueue();
    } catch (err: any) {
      setError(err?.message || 'Could not complete review action.');
    } finally {
      setBusy(false);
    }
  };

  const renderArtworkBox = (item: AdminCommunityGiftItem, sizeClass = 'w-20 h-20') => {
    const hasAnim = Boolean(item.animationUrl) && !showStaticPreview;
    if (hasAnim && item.animationUrl) {
      if (item.animationMimeType === 'video/webm' || item.animationUrl.includes('.webm')) {
        return (
          <video
            key={`${item.id}-webm`}
            src={item.animationUrl}
            autoPlay
            loop
            muted
            playsInline
            className={`${sizeClass} object-contain bg-transparent`}
          />
        );
      }
      return (
        <img
          src={item.animationUrl}
          alt={item.name}
          className={`${sizeClass} object-contain`}
        />
      );
    }
    if (item.imageUrl) {
      return <img src={item.imageUrl} alt={item.name} className={`${sizeClass} object-contain`} />;
    }
    return <Sparkles className="w-7 h-7 text-[#38B6FF]" />;
  };

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-xl sm:text-2xl font-bold text-white flex items-center gap-2">
            <Sparkles className="w-5 h-5 text-[#FF6BAA]" />
            Gift Review (Community Gifts)
          </h1>
          <p className="text-xs text-[#91A1B5] mt-0.5">
            Inspect transparency, animations, and creator history · Role: {adminRole} · Max price 9,999 coins
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadQueue()}
          disabled={loading}
          className="h-9 px-3.5 rounded-xl bg-[#111A28] border border-[#24364A] text-xs font-semibold text-[#C7D0DA] hover:text-white inline-flex items-center gap-1.5 cursor-pointer"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh Queue
        </button>
      </div>

      {/* Queue Tabs */}
      <div className="flex flex-wrap gap-2">
        {(
          [
            { id: 'PENDING', label: 'Pending', count: tabBuckets.PENDING.length, tone: 'text-amber-300' },
            { id: 'APPROVED', label: 'Approved', count: tabBuckets.APPROVED.length, tone: 'text-emerald-300' },
            { id: 'REJECTED', label: 'Rejected / Taken Down', count: tabBuckets.REJECTED.length, tone: 'text-rose-300' },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setActiveTab(tab.id)}
            className={`px-4 py-2 rounded-xl text-xs font-bold border transition cursor-pointer inline-flex items-center gap-2 ${
              activeTab === tab.id
                ? 'bg-[#087FFF]/20 border-[#087FFF] text-white'
                : 'bg-[#111A28] border-[#24364A] text-[#91A1B5] hover:text-white'
            }`}
          >
            <span>{tab.label}</span>
            <span className={`font-mono-num ${tab.tone}`}>({tab.count})</span>
          </button>
        ))}
      </div>

      {error && (
        <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-xs text-rose-200">
          {error}
        </div>
      )}
      {notice && (
        <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-4 py-3 text-xs text-emerald-200">
          {notice}
        </div>
      )}

      {loading && items.length === 0 ? (
        <div className="rounded-2xl bg-[#111A28] border border-[#24364A] p-8 text-center text-sm text-[#91A1B5]">
          Loading community gift queue...
        </div>
      ) : filteredItems.length === 0 ? (
        <div className="rounded-2xl bg-[#111A28] border border-[#24364A] p-10 text-center space-y-2">
          <Sparkles className="w-8 h-8 text-[#6B7E95] mx-auto" />
          <p className="text-sm font-semibold text-white">No gifts in this queue</p>
          <p className="text-xs text-[#91A1B5]">
            {activeTab === 'PENDING'
              ? 'All community gift submissions have been reviewed.'
              : activeTab === 'APPROVED'
                ? 'No approved community gifts yet.'
                : 'No rejected or taken-down community gifts.'}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
          {/* Left Queue List */}
          <div className="xl:col-span-4 space-y-2 max-h-[760px] overflow-y-auto pr-1">
            {filteredItems.map((item) => {
              const isSelected = selectedItem?.id === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setSelectedId(item.id)}
                  className={`w-full text-left rounded-2xl border p-3 flex items-center gap-3 transition cursor-pointer ${
                    isSelected
                      ? 'bg-[#15243A] border-[#38B6FF] shadow-[0_0_0_1px_rgba(56,182,255,0.3)]'
                      : 'bg-[#111A28] border-[#24364A] hover:border-[#38B6FF]/40'
                  }`}
                >
                  <div
                    style={CHECKERBOARD_STYLE}
                    className="w-14 h-14 rounded-xl border border-white/10 flex items-center justify-center shrink-0 overflow-hidden p-1"
                  >
                    {item.imageUrl ? (
                      <img src={item.imageUrl} alt={item.name} className="w-12 h-12 object-contain" />
                    ) : (
                      <Sparkles className="w-5 h-5 text-[#38B6FF]" />
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-sm font-bold text-white truncate">{item.name}</p>
                      {(item.reportCount || 0) > 0 && (
                        <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-rose-500/20 text-rose-300 text-[10px] font-bold shrink-0">
                          <Flag className="w-2.5 h-2.5" />
                          {item.reportCount}
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-[#91A1B5] truncate">
                      by {item.creator.username} · {item.communityCategory === 'Gift' ? 'Gift' : (item.storeCategory && String(item.storeCategory) !== 'Meme' ? item.storeCategory : 'Community')}
                    </p>
                    <div className="flex items-center gap-2 mt-1 text-[10px] font-mono-num">
                      <span className="text-[#F5C451] font-bold">
                        {item.price.toLocaleString()} coins
                      </span>
                      {item.animationUrl && <span className="text-[#B48BFF]">• Animated</span>}
                      {item.status === 'CHANGES_REQUESTED' && (
                        <span className="text-orange-300">• Changes Req</span>
                      )}
                      {item.status === 'TAKEN_DOWN' && (
                        <span className="text-slate-300">• Taken Down</span>
                      )}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>

          {/* Right Detailed Inspector & Actions */}
          {selectedItem && (
            <div className="xl:col-span-8 rounded-2xl bg-[#111A28] border border-[#24364A] p-4 sm:p-5 space-y-5">
              {/* Top Title + Creator Strip */}
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#24364A] pb-4">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-lg font-bold text-white">{selectedItem.name}</h2>
                    <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-[#9B6BFF]/20 text-[#D8B4FE] border border-[#9B6BFF]/40">
                      {selectedItem.communityCategory === 'Gift' ? 'Gift' : (selectedItem.storeCategory && String(selectedItem.storeCategory) !== 'Meme' ? selectedItem.storeCategory : 'Community')}
                    </span>
                    <span
                      className={`px-2 py-0.5 rounded-full text-[11px] font-bold border ${
                        selectedItem.status === 'APPROVED'
                          ? 'bg-emerald-500/15 text-emerald-300 border-emerald-400/40'
                          : selectedItem.status === 'REJECTED' || selectedItem.status === 'TAKEN_DOWN'
                            ? 'bg-rose-500/15 text-rose-300 border-rose-400/40'
                            : 'bg-amber-500/15 text-amber-300 border-amber-400/40'
                      }`}
                    >
                      {selectedItem.status}
                    </span>
                    {(selectedItem.reportCount || 0) > 0 && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-rose-500/20 text-rose-300 border border-rose-500/40 text-[11px] font-bold">
                        <Flag className="w-3 h-3" />
                        {selectedItem.reportCount} report(s)
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-[#91A1B5] mt-1">
                    Suggested price:{' '}
                    <strong className="text-[#F5C451] font-mono-num">
                      {(selectedItem.suggestedPrice ?? selectedItem.price).toLocaleString()} coins
                    </strong>{' '}
                    · Submitted {new Date(selectedItem.createdAt).toLocaleString()}
                  </p>
                </div>

                {selectedItem.animationUrl && (
                  <div className="inline-flex rounded-lg bg-[#070A10] border border-[#24364A] p-0.5 text-[11px] font-bold">
                    <button
                      type="button"
                      onClick={() => setShowStaticPreview(false)}
                      className={`px-2.5 py-1 rounded cursor-pointer ${
                        !showStaticPreview ? 'bg-[#9B6BFF] text-white' : 'text-[#91A1B5]'
                      }`}
                    >
                      Looping Animation
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowStaticPreview(true)}
                      className={`px-2.5 py-1 rounded cursor-pointer ${
                        showStaticPreview ? 'bg-[#38B6FF] text-white' : 'text-[#91A1B5]'
                      }`}
                    >
                      Preview Image
                    </button>
                  </div>
                )}
              </div>

              {/* 3-Background Transparency & Animation Preview */}
              <div className="grid grid-cols-3 gap-3">
                <div className="space-y-1.5">
                  <div
                    style={CHECKERBOARD_STYLE}
                    className="h-32 rounded-xl border border-[#24364A] flex items-center justify-center p-2 overflow-hidden"
                  >
                    {renderArtworkBox(selectedItem, 'w-24 h-24')}
                  </div>
                  <p className="text-[11px] text-center font-semibold text-[#91A1B5]">
                    Checkerboard
                  </p>
                </div>
                <div className="space-y-1.5">
                  <div className="h-32 rounded-xl border border-slate-300 bg-[#F4F6FA] flex items-center justify-center p-2 overflow-hidden">
                    {renderArtworkBox(selectedItem, 'w-24 h-24')}
                  </div>
                  <p className="text-[11px] text-center font-semibold text-[#91A1B5]">Light</p>
                </div>
                <div className="space-y-1.5">
                  <div className="h-32 rounded-xl border border-[#24364A] bg-[#070A10] flex items-center justify-center p-2 overflow-hidden">
                    {renderArtworkBox(selectedItem, 'w-24 h-24')}
                  </div>
                  <p className="text-[11px] text-center font-semibold text-[#91A1B5]">Dark</p>
                </div>
              </div>

              {/* Metadata + Automatic Check Results + Creator History */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {/* Automated Checks & File Metadata */}
                <div className="rounded-xl bg-[#070A10] border border-[#24364A] p-3.5 space-y-2 text-xs">
                  <div className="flex items-center gap-1.5 font-bold text-white">
                    <ShieldCheck className="w-4 h-4 text-emerald-400" />
                    <span>Files &amp; Automatic Checks</span>
                  </div>
                  {selectedItem.autoChecks ? (
                    <div className="space-y-1.5 text-[11px] text-[#C7D0DA]">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[#91A1B5] inline-flex items-center gap-1">
                          <ImageIcon className="w-3.5 h-3.5 text-[#38B6FF]" />
                          Preview
                        </span>
                        <span className="font-mono-num">
                          {selectedItem.autoChecks.previewWidth}×{selectedItem.autoChecks.previewHeight} ·{' '}
                          {formatBytes(selectedItem.autoChecks.previewSizeBytes)} · {selectedItem.autoChecks.previewMime}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[#91A1B5]">Preview Alpha</span>
                        <span className="text-emerald-300 font-semibold">
                          {selectedItem.autoChecks.previewTransparentPct}% clear · corners [
                          {selectedItem.autoChecks.previewCornerAlphas.join(',')}]
                        </span>
                      </div>
                      {selectedItem.autoChecks.animationMime ? (
                        <>
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[#91A1B5] inline-flex items-center gap-1">
                              <Film className="w-3.5 h-3.5 text-[#B48BFF]" />
                              Animation
                            </span>
                            <span className="font-mono-num">
                              {selectedItem.autoChecks.animationWidth}×{selectedItem.autoChecks.animationHeight} ·{' '}
                              {formatBytes(selectedItem.autoChecks.animationSizeBytes)} ·{' '}
                              {selectedItem.autoChecks.animationDurationSec}s @ {selectedItem.autoChecks.animationFps}fps
                            </span>
                          </div>
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[#91A1B5]">Animation Alpha</span>
                            <span className="text-emerald-300 font-semibold">
                              {selectedItem.autoChecks.animationTransparentPct}% clear · 4 corners OK
                            </span>
                          </div>
                        </>
                      ) : (
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[#91A1B5]">Animation</span>
                          <span className="text-[#6B7E95]">Static preview only</span>
                        </div>
                      )}
                      <div className="flex items-center justify-between gap-2 pt-1 border-t border-[#24364A]/70">
                        <span className="text-[#91A1B5]">Safety Moderation</span>
                        <span className="text-emerald-300 font-semibold">
                          {selectedItem.autoChecks.moderationPassed ? 'Passed' : 'Flagged'}
                        </span>
                      </div>
                    </div>
                  ) : (
                    <p className="text-[11px] text-[#91A1B5]">No automated metadata recorded.</p>
                  )}
                </div>

                {/* Creator Info & Submission History */}
                <div className="rounded-xl bg-[#070A10] border border-[#24364A] p-3.5 space-y-2.5 text-xs">
                  <div className="flex items-center gap-2.5">
                    {selectedItem.creator.avatarUrl ? (
                      <img
                        src={selectedItem.creator.avatarUrl}
                        alt={selectedItem.creator.username}
                        className="w-9 h-9 rounded-full object-cover border border-[#24364A]"
                      />
                    ) : (
                      <div className="w-9 h-9 rounded-full bg-[#152133] flex items-center justify-center">
                        <UserIcon className="w-4 h-4 text-[#91A1B5]" />
                      </div>
                    )}
                    <div className="min-w-0">
                      <p className="font-bold text-white truncate">
                        {selectedItem.creator.username}
                        {selectedItem.creator.vipLevel > 0 ? ` · VIP ${selectedItem.creator.vipLevel}` : ''}
                      </p>
                      <p className="text-[11px] font-mono-num text-[#91A1B5]">
                        ID: {selectedItem.creator.rivoId || selectedItem.creator.uid.slice(0, 10)}
                      </p>
                    </div>
                  </div>

                  <div className="grid grid-cols-4 gap-1.5 text-center text-[10px] font-mono-num">
                    <div className="rounded-lg bg-[#111A28] border border-[#24364A] py-1.5">
                      <p className="font-bold text-white">{selectedItem.creatorHistory.totalSubmitted}</p>
                      <p className="text-[#91A1B5]">Total</p>
                    </div>
                    <div className="rounded-lg bg-emerald-500/10 border border-emerald-500/25 py-1.5">
                      <p className="font-bold text-emerald-300">{selectedItem.creatorHistory.approvedCount}</p>
                      <p className="text-[#91A1B5]">Approved</p>
                    </div>
                    <div className="rounded-lg bg-rose-500/10 border border-rose-500/25 py-1.5">
                      <p className="font-bold text-rose-300">{selectedItem.creatorHistory.rejectedCount}</p>
                      <p className="text-[#91A1B5]">Rejected</p>
                    </div>
                    <div className="rounded-lg bg-slate-500/10 border border-slate-500/25 py-1.5">
                      <p className="font-bold text-slate-200">{selectedItem.creatorHistory.takenDownCount}</p>
                      <p className="text-[#91A1B5]">Removed</p>
                    </div>
                  </div>

                  {selectedItem.creatorHistory.recent.length > 0 && (
                    <div className="space-y-1">
                      <p className="text-[10px] uppercase tracking-wider text-[#6B7E95] font-bold">
                        Creator History
                      </p>
                      <div className="space-y-1 max-h-20 overflow-y-auto">
                        {selectedItem.creatorHistory.recent.map((r) => (
                          <div
                            key={r.id}
                            className="flex items-center justify-between text-[11px] text-[#C7D0DA]"
                          >
                            <span className="truncate">{r.name}</span>
                            <span className="text-[10px] font-mono-num text-[#91A1B5] shrink-0">
                              {r.status} · {r.price.toLocaleString()}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              </div>

              {/* Action Controls */}
              {selectedItem.status === 'APPROVED' && selectedItem.isActive !== false ? (
                /* Approved Item -> Take Down Control */
                <div className="rounded-xl border border-rose-500/35 bg-rose-500/5 p-4 space-y-3">
                  <div className="flex items-center gap-2 text-xs font-bold text-rose-200">
                    <ShieldAlert className="w-4 h-4 text-rose-400" />
                    <span>Take Down Live Community Gift</span>
                  </div>
                  <p className="text-xs text-[#91A1B5]">
                    Soft-removes this gift from the Gift Store immediately. Existing chat messages keep a clean placeholder.
                  </p>
                  <input
                    type="text"
                    value={takedownReason}
                    onChange={(e) => setTakedownReason(e.target.value)}
                    placeholder="Reason for takedown (sent to creator via RIVO Official)..."
                    className="w-full h-10 rounded-xl bg-[#070A10] border border-[#24364A] px-3 text-xs text-white focus:outline-none focus:border-rose-400"
                  />
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void submitReviewAction('TAKEDOWN')}
                    className="h-10 px-4 rounded-xl bg-rose-600 hover:bg-rose-500 disabled:opacity-50 text-white text-xs font-bold cursor-pointer inline-flex items-center gap-1.5"
                  >
                    <ShieldAlert className="w-4 h-4" />
                    {busy ? 'Taking Down...' : 'Take Down Gift'}
                  </button>
                </div>
              ) : (
                /* Pending / Rejected / Changes Requested -> Approve, Request Changes, Reject */
                <div className="space-y-4">
                  {/* APPROVE BOX */}
                  <div className="rounded-xl border border-emerald-500/35 bg-emerald-500/5 p-4 space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-emerald-300 flex items-center gap-1.5">
                        <CheckCircle2 className="w-4 h-4" />
                        Approve &amp; Publish to Gift Store
                      </span>
                      <span className="text-[11px] text-[#91A1B5]">
                        Capped at {COMMUNITY_GIFT_CONFIG.maxFinalPrice.toLocaleString()} coins (no server banner)
                      </span>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div>
                        <label className="block text-[11px] text-[#91A1B5] mb-1">Final Price *</label>
                        <select
                          value={approvePrice}
                          onChange={(e) => setApprovePrice(Number(e.target.value))}
                          className="w-full h-10 rounded-xl bg-[#070A10] border border-[#24364A] px-3 text-xs font-mono-num text-white"
                        >
                          {allowedPrices.map((p) => (
                            <option key={p} value={p}>
                              {p.toLocaleString()} coins
                            </option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <label className="block text-[11px] text-[#91A1B5] mb-1">Category *</label>
                        <select
                          value={approveCategory}
                          onChange={() => setApproveCategory('Gift')}
                          className="w-full h-10 rounded-xl bg-[#070A10] border border-[#24364A] px-3 text-xs text-white"
                        >
                          <option value="Gift">Gift (Community tab)</option>
                        </select>
                      </div>

                      <div>
                        <label className="block text-[11px] text-[#91A1B5] mb-1 flex items-center gap-1">
                          <Crown className="w-3 h-3 text-[#F5C451]" />
                          Optional VIP Level
                        </label>
                        <select
                          value={approveMinVip}
                          onChange={(e) => setApproveMinVip(Number(e.target.value))}
                          className="w-full h-10 rounded-xl bg-[#070A10] border border-[#24364A] px-3 text-xs font-mono-num text-white"
                        >
                          <option value={0}>Everyone (VIP 0)</option>
                          {Array.from({ length: 15 }, (_, idx) => idx + 1).map((lvl) => (
                            <option key={lvl} value={lvl}>
                              VIP {lvl}+
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>

                    <div className="flex flex-col sm:flex-row gap-2">
                      <input
                        type="text"
                        value={approveNote}
                        onChange={(e) => setApproveNote(e.target.value)}
                        placeholder="Optional approval note for creator..."
                        className="flex-1 h-10 rounded-xl bg-[#070A10] border border-[#24364A] px-3 text-xs text-white"
                      />
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void submitReviewAction('APPROVE')}
                        className="h-10 px-5 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer shrink-0"
                      >
                        <CoinIcon size="xs" />
                        <span>Approve ({approvePrice.toLocaleString()})</span>
                      </button>
                    </div>
                  </div>

                  {/* REQUEST CHANGES + REJECT */}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    <div className="rounded-xl border border-orange-500/35 bg-orange-500/5 p-3.5 space-y-2.5">
                      <p className="text-xs font-bold text-orange-300 flex items-center gap-1.5">
                        <AlertCircle className="w-4 h-4" />
                        Request Changes
                      </p>
                      <input
                        type="text"
                        value={changesNote}
                        onChange={(e) => setChangesNote(e.target.value)}
                        placeholder="Required note (e.g. Clean rough edges around top)..."
                        className="w-full h-10 rounded-xl bg-[#070A10] border border-[#24364A] px-3 text-xs text-white"
                      />
                      <button
                        type="button"
                        disabled={busy || changesNote.trim().length < 3}
                        onClick={() => void submitReviewAction('REQUEST_CHANGES')}
                        className="w-full h-9 rounded-xl bg-orange-600 hover:bg-orange-500 disabled:opacity-45 text-white text-xs font-bold cursor-pointer"
                      >
                        Send Change Request
                      </button>
                    </div>

                    <div className="rounded-xl border border-rose-500/35 bg-rose-500/5 p-3.5 space-y-2.5">
                      <p className="text-xs font-bold text-rose-300 flex items-center gap-1.5">
                        <XCircle className="w-4 h-4" />
                        Reject Submission
                      </p>
                      <input
                        type="text"
                        value={rejectReason}
                        onChange={(e) => setRejectReason(e.target.value)}
                        placeholder="Required rejection reason (sent to creator)..."
                        className="w-full h-10 rounded-xl bg-[#070A10] border border-[#24364A] px-3 text-xs text-white"
                      />
                      <button
                        type="button"
                        disabled={busy || rejectReason.trim().length < 3}
                        onClick={() => void submitReviewAction('REJECT')}
                        className="w-full h-9 rounded-xl bg-rose-600 hover:bg-rose-500 disabled:opacity-45 text-white text-xs font-bold cursor-pointer"
                      >
                        Reject Gift
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {selectedItem.reviewNote && (
                <div className="rounded-xl bg-[#070A10] border border-[#24364A] p-3 text-xs text-[#C7D0DA] flex items-start gap-2">
                  <Clock className="w-4 h-4 text-[#91A1B5] shrink-0 mt-0.5" />
                  <div>
                    <p className="text-[11px] font-bold text-[#91A1B5]">Last Review Note</p>
                    <p className="mt-0.5">{selectedItem.reviewNote}</p>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
