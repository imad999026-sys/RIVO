import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Award,
  Calendar,
  CheckCircle2,
  Image as ImageIcon,
  MessageSquare,
  RefreshCw,
  Sparkles,
  Upload,
  UserCheck,
  X,
} from 'lucide-react';
import { apiRequest } from '../lib/api';
import { prepareUploadImageDataUrl } from '../lib/imageUploadHelper';
import { CHAT_BUBBLE_SKINS, getChatBubbleSkin } from '../config/chatBubbles';
import { CollectibleMedalArt } from './CollectibleMedalArt';
import { ChatBubbleMessage } from './ChatBubbleMessage';
import type {
  AdminRole,
  ChatBubbleGrantLogRecord,
  CollectibleEventBadgeGrant,
} from '../types/rivo';

interface GrantBadgeResponse {
  grant: CollectibleEventBadgeGrant;
  targetUser?: {
    uid: string;
    username: string;
    rivoId: string;
  };
}

interface GrantBubbleResponse {
  ok: boolean;
  grant: ChatBubbleGrantLogRecord;
}

function getTodayDateString(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

const ORDERED_GRANT_BUBBLES = [
  ...CHAT_BUBBLE_SKINS.filter((s) => s.source === 'event'),
  ...CHAT_BUBBLE_SKINS.filter((s) => s.source !== 'event'),
];

export function AdminGrantEventBadge({ adminRole }: { adminRole: AdminRole }) {
  const canGrant = adminRole === 'SUPER_ADMIN' || adminRole === 'ADMIN' || adminRole === 'EVENT_MANAGER';
  const [itemTab, setItemTab] = useState<'BUBBLE' | 'BADGE'>('BUBBLE');

  // Event Badge Grant state
  const [targetIdentifier, setTargetIdentifier] = useState('');
  const [name, setName] = useState('');
  const [imageUrl, setImageUrl] = useState('');
  const [eventDate, setEventDate] = useState<string>(() => getTodayDateString());
  const [reason, setReason] = useState('');
  const [uploadingBadgeArt, setUploadingBadgeArt] = useState(false);
  const badgeFileInputRef = useRef<HTMLInputElement | null>(null);

  const [submitting, setSubmitting] = useState(false);
  const [loadingGrants, setLoadingGrants] = useState(true);
  const [grants, setGrants] = useState<CollectibleEventBadgeGrant[]>([]);

  // Chat Bubble Grant state
  const [bubbleTarget, setBubbleTarget] = useState('');
  const [selectedBubbleId, setSelectedBubbleId] = useState<string>(
    ORDERED_GRANT_BUBBLES[0]?.id || 'bubble_14'
  );
  const [bubbleDurationDays, setBubbleDurationDays] = useState<number>(0); // 0 = permanent
  const [bubbleReason, setBubbleReason] = useState('');
  const [bubbleSubmitting, setBubbleSubmitting] = useState(false);
  const [bubbleGrants, setBubbleGrants] = useState<ChatBubbleGrantLogRecord[]>([]);
  const [loadingBubbleGrants, setLoadingBubbleGrants] = useState(true);

  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadGrants = useCallback(async () => {
    setLoadingGrants(true);
    try {
      const res = await apiRequest<{ grants: CollectibleEventBadgeGrant[] }>(
        '/api/admin/badges/events'
      );
      setGrants(res.grants || []);
    } catch (err: any) {
      setError(err?.message || 'Unable to load granted event badges.');
    } finally {
      setLoadingGrants(false);
    }
  }, []);

  const loadBubbleGrants = useCallback(async () => {
    setLoadingBubbleGrants(true);
    try {
      const res = await apiRequest<{ grants: ChatBubbleGrantLogRecord[] }>(
        '/api/admin/bubbles/grants'
      );
      setBubbleGrants(res.grants || []);
    } catch (err: any) {
      setError(err?.message || 'Unable to load granted chat bubble skins.');
    } finally {
      setLoadingBubbleGrants(false);
    }
  }, []);

  useEffect(() => {
    void loadGrants();
    void loadBubbleGrants();
  }, [loadGrants, loadBubbleGrants]);

  const handleSubmitBadge = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canGrant) return;
    setError(null);
    setNotice(null);

    const cleanTarget = targetIdentifier.trim();
    const cleanName = name.trim();
    const cleanReason = reason.trim();
    const cleanImage = imageUrl.trim();

    if (!cleanTarget) {
      setError('Enter a target user UID, RIVO ID, or email.');
      return;
    }
    if (cleanName.length < 2 || cleanName.length > 40) {
      setError('Event badge name must be 2–40 characters.');
      return;
    }
    if (cleanReason.length < 3) {
      setError('Please enter a short reason for granting this event badge.');
      return;
    }
    if (cleanImage && !/^(\/|https:\/\/)/i.test(cleanImage)) {
      setError('Uploaded badge artwork path is invalid.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await apiRequest<GrantBadgeResponse>('/api/admin/badges/grant-event', {
        method: 'POST',
        body: {
          targetIdentifier: cleanTarget,
          name: cleanName,
          imageUrl: cleanImage || null,
          eventDate: eventDate || getTodayDateString(),
          reason: cleanReason,
        },
      });
      const recipientLabel = res.targetUser
        ? `${res.targetUser.username} (${res.targetUser.rivoId})`
        : cleanTarget;
      setNotice(`Granted "${res.grant.name}" event badge to ${recipientLabel}.`);
      setTargetIdentifier('');
      setName('');
      setImageUrl('');
      setReason('');
      await loadGrants();
    } catch (err: any) {
      setError(err?.message || 'Failed to grant event badge.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmitBubble = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canGrant) return;
    setError(null);
    setNotice(null);

    const cleanTarget = bubbleTarget.trim();
    const cleanReason = bubbleReason.trim();
    if (!cleanTarget) {
      setError('Enter a target user UID, RIVO ID, or email.');
      return;
    }
    if (cleanReason.length < 3) {
      setError('Please enter a short reason (at least 3 characters).');
      return;
    }

    setBubbleSubmitting(true);
    try {
      const res = await apiRequest<GrantBubbleResponse>('/api/admin/bubbles/grant', {
        method: 'POST',
        body: {
          targetIdentifier: cleanTarget,
          bubbleId: selectedBubbleId,
          durationDays: bubbleDurationDays,
          reason: cleanReason,
        },
      });
      const durText = res.grant.durationDays ? `${res.grant.durationDays} days` : 'permanent';
      setNotice(
        `Granted "${res.grant.bubbleName}" (${durText}) to ${res.grant.username} (${res.grant.rivoId}).`
      );
      setBubbleTarget('');
      setBubbleReason('');
      await loadBubbleGrants();
    } catch (err: any) {
      setError(err?.message || 'Failed to grant chat bubble skin.');
    } finally {
      setBubbleSubmitting(false);
    }
  };

  const handleUploadBadgeArtwork = async (file: File | undefined) => {
    if (!file || !canGrant) return;
    setError(null);
    setUploadingBadgeArt(true);
    try {
      const imageDataUrl = await prepareUploadImageDataUrl(file, { maxDimension: 512 });
      const res = await apiRequest<{ url: string }>('/api/admin/badges/event/upload', {
        method: 'POST',
        body: { imageDataUrl },
      });
      setImageUrl(res.url);
    } catch (err: any) {
      setError(err?.message || 'Failed to upload badge artwork.');
    } finally {
      setUploadingBadgeArt(false);
    }
  };

  const selectedBubbleSkin = getChatBubbleSkin(selectedBubbleId) || ORDERED_GRANT_BUBBLES[0];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-white flex items-center gap-2">
            <Award className="w-5 h-5 text-[#F5C451]" />
            Grant Item (Event Bubbles &amp; Badges)
          </h2>
          <p className="text-xs text-[#91A1B5] mt-0.5">
            Grant Event Chat Bubble Skins or limited-time Event Badges to verified users. Every grant is logged in Audit Logs.
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            void loadGrants();
            void loadBubbleGrants();
          }}
          disabled={loadingGrants || loadingBubbleGrants}
          className="min-h-[40px] px-3.5 rounded-xl bg-[#111A28] hover:bg-[#17253B] border border-[#24364A] text-xs font-semibold text-[#C7D0DA] hover:text-white inline-flex items-center gap-2 cursor-pointer disabled:opacity-50"
        >
          <RefreshCw
            className={`w-3.5 h-3.5 ${loadingGrants || loadingBubbleGrants ? 'animate-spin' : ''}`}
          />
          Refresh
        </button>
      </div>

      {/* Item Type Switch */}
      <div className="inline-flex items-center gap-1.5 bg-[#111A28] border border-[#24364A] p-1 rounded-xl">
        <button
          type="button"
          onClick={() => {
            setItemTab('BUBBLE');
            setError(null);
            setNotice(null);
          }}
          className={`min-h-[38px] px-4 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
            itemTab === 'BUBBLE'
              ? 'bg-[#087FFF] text-white'
              : 'text-[#91A1B5] hover:text-white'
          }`}
        >
          <MessageSquare className="w-3.5 h-3.5" />
          Chat Bubble Skin
        </button>
        <button
          type="button"
          onClick={() => {
            setItemTab('BADGE');
            setError(null);
            setNotice(null);
          }}
          className={`min-h-[38px] px-4 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
            itemTab === 'BADGE'
              ? 'bg-[#087FFF] text-white'
              : 'text-[#91A1B5] hover:text-white'
          }`}
        >
          <Award className="w-3.5 h-3.5" />
          Event Badge
        </button>
      </div>

      {error && (
        <div className="rounded-xl bg-red-500/10 border border-red-500/35 px-4 py-3 text-xs text-red-200">
          {error}
        </div>
      )}
      {notice && (
        <div className="rounded-xl bg-emerald-500/10 border border-emerald-500/35 px-4 py-3 text-xs text-emerald-200 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      {/* ================================================================== */}
      {/* TAB 1: GRANT CHAT BUBBLE SKIN (EVENT / CUSTOM)                     */}
      {/* ================================================================== */}
      {itemTab === 'BUBBLE' && (
        <>
          <div className="grid lg:grid-cols-[1fr_290px] gap-5">
            <form
              onSubmit={handleSubmitBubble}
              className="rounded-2xl bg-[#111A28] border border-[#24364A] p-5 space-y-4"
            >
              <div className="grid sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-[#C7D0DA] mb-1.5">
                    Target User (UID, RIVO ID, or Email)
                  </label>
                  <input
                    type="text"
                    value={bubbleTarget}
                    onChange={(e) => setBubbleTarget(e.target.value)}
                    placeholder="e.g. RV-104920 or user@example.com"
                    disabled={!canGrant || bubbleSubmitting}
                    className="w-full h-11 px-3.5 rounded-xl bg-[#070A10] border border-[#24364A] text-sm text-white placeholder-[#6B7E95] focus:outline-none focus:border-[#087FFF]"
                    required
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#C7D0DA] mb-1.5">
                    Chat Bubble Skin
                  </label>
                  <select
                    value={selectedBubbleId}
                    onChange={(e) => setSelectedBubbleId(e.target.value)}
                    disabled={!canGrant || bubbleSubmitting}
                    className="w-full h-11 px-3.5 rounded-xl bg-[#070A10] border border-[#24364A] text-sm text-white focus:outline-none focus:border-[#087FFF]"
                  >
                    {ORDERED_GRANT_BUBBLES.map((skin) => (
                      <option key={skin.id} value={skin.id}>
                        {skin.name} ({skin.source.toUpperCase()})
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-[#C7D0DA] mb-1.5">
                    Duration (Days · 0 = Permanent)
                  </label>
                  <div className="flex items-center gap-2">
                    <select
                      value={
                        [0, 3, 7, 15, 30, 90].includes(bubbleDurationDays)
                          ? bubbleDurationDays
                          : -1
                      }
                      onChange={(e) => {
                        const v = Number(e.target.value);
                        if (v >= 0) setBubbleDurationDays(v);
                      }}
                      disabled={!canGrant || bubbleSubmitting}
                      className="flex-1 h-11 px-3 rounded-xl bg-[#070A10] border border-[#24364A] text-sm text-white focus:outline-none focus:border-[#087FFF]"
                    >
                      <option value={0}>Permanent</option>
                      <option value={3}>3 Days</option>
                      <option value={7}>7 Days</option>
                      <option value={15}>15 Days</option>
                      <option value={30}>30 Days</option>
                      <option value={90}>90 Days</option>
                    </select>
                    <input
                      type="number"
                      min={0}
                      max={365}
                      value={bubbleDurationDays}
                      onChange={(e) =>
                        setBubbleDurationDays(Math.max(0, Math.min(365, Number(e.target.value) || 0)))
                      }
                      disabled={!canGrant || bubbleSubmitting}
                      aria-label="Custom duration in days"
                      className="w-20 h-11 px-2.5 rounded-xl bg-[#070A10] border border-[#24364A] text-sm font-mono-num text-white text-center focus:outline-none focus:border-[#087FFF]"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#C7D0DA] mb-1.5">
                    Reason / Event Note
                  </label>
                  <input
                    type="text"
                    value={bubbleReason}
                    onChange={(e) => setBubbleReason(e.target.value)}
                    maxLength={220}
                    placeholder="e.g. Winner of RIVO Voice Tournament"
                    disabled={!canGrant || bubbleSubmitting}
                    className="w-full h-11 px-3.5 rounded-xl bg-[#070A10] border border-[#24364A] text-sm text-white placeholder-[#6B7E95] focus:outline-none focus:border-[#087FFF]"
                    required
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <p className="text-[11px] text-[#91A1B5]">
                  {canGrant
                    ? 'Appears immediately in Shop > Bubbles > My Items & sends an Official Message.'
                    : 'Read-only: only Super Admin or Event Manager can grant chat bubble skins.'}
                </p>
                <button
                  type="submit"
                  disabled={!canGrant || bubbleSubmitting}
                  className="min-h-[44px] px-5 rounded-xl rivo-electric-gradient hover:brightness-110 text-white text-xs font-bold inline-flex items-center gap-2 cursor-pointer disabled:opacity-45"
                >
                  <Sparkles className="w-4 h-4" />
                  {bubbleSubmitting ? 'Granting...' : 'Grant Bubble Skin'}
                </button>
              </div>
            </form>

            {/* Live 9-slice bubble preview */}
            <div className="rounded-2xl bg-[#070B13] border border-[#24364A] p-5 flex flex-col items-center justify-center gap-3 text-center">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-[#91A1B5]">
                Live Bubble Preview
              </p>
              {selectedBubbleSkin && (
                <div className="w-full rounded-xl bg-[#05080F] border border-[#1B283C] p-3.5 flex flex-col items-start gap-1 text-left">
                  <span className="text-[10px] font-semibold text-[#9ECDFC] pl-1">
                    RIVO Winner
                  </span>
                  <ChatBubbleMessage
                    skinOverride={selectedBubbleSkin}
                    align="left"
                    eager
                    maxWidthClass="max-w-full"
                  >
                    <span className="text-xs font-semibold">Hello RIVO! 🎉</span>
                  </ChatBubbleMessage>
                </div>
              )}
              <div className="space-y-0.5">
                <p className="text-sm font-bold text-white">{selectedBubbleSkin?.name}</p>
                <p className="text-[11px] font-mono-num text-[#91A1B5]">
                  {selectedBubbleSkin?.source.toUpperCase()} ·{' '}
                  {bubbleDurationDays > 0 ? `${bubbleDurationDays} days` : 'Permanent'}
                </p>
              </div>
            </div>
          </div>

          {/* Recently Granted Chat Bubble Skins */}
          <div className="rounded-2xl bg-[#111A28] border border-[#24364A] overflow-hidden">
            <div className="px-5 py-3.5 border-b border-[#24364A] flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <UserCheck className="w-4 h-4 text-[#38B6FF]" />
                <h3 className="text-sm font-semibold text-white">Granted Chat Bubble Skins</h3>
              </div>
              <span className="text-xs font-mono-num text-[#91A1B5] tabular-nums">
                {bubbleGrants.length} total
              </span>
            </div>

            {loadingBubbleGrants && bubbleGrants.length === 0 ? (
              <div className="p-8 text-center text-xs text-[#91A1B5]">
                Loading granted bubble skins...
              </div>
            ) : bubbleGrants.length === 0 ? (
              <div className="p-8 text-center text-xs text-[#91A1B5]">
                No chat bubble skins have been granted yet.
              </div>
            ) : (
              <div className="divide-y divide-[#24364A]/65">
                {bubbleGrants.map((g) => (
                  <div
                    key={g.id}
                    className="px-5 py-3.5 flex items-center justify-between gap-3 hover:bg-[#152133]/60"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-white truncate">
                        {g.bubbleName}{' '}
                        <span className="text-xs font-mono-num text-[#38B6FF]">
                          ({g.durationDays ? `${g.durationDays}d` : 'Permanent'})
                        </span>
                      </p>
                      <p className="text-xs text-[#91A1B5] truncate">{g.reason}</p>
                    </div>
                    <div className="text-right shrink-0 space-y-0.5">
                      <p className="text-xs font-mono-num text-[#38B6FF]">
                        {g.username} ({g.rivoId})
                      </p>
                      <p className="text-[11px] font-mono-num text-[#91A1B5]">
                        by {g.grantedByName}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </>
      )}

      {/* ================================================================== */}
      {/* TAB 2: GRANT EVENT BADGE                                           */}
      {/* ================================================================== */}
      {itemTab === 'BADGE' && (
        <>
          <div className="grid lg:grid-cols-[1fr_280px] gap-5">
            <form
              onSubmit={handleSubmitBadge}
              className="rounded-2xl bg-[#111A28] border border-[#24364A] p-5 space-y-4"
            >
              <div className="grid sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-[#C7D0DA] mb-1.5">
                    Target User (UID, RIVO ID, or Email)
                  </label>
                  <input
                    type="text"
                    value={targetIdentifier}
                    onChange={(e) => setTargetIdentifier(e.target.value)}
                    placeholder="e.g. RIVO-104920 or user@example.com"
                    disabled={!canGrant || submitting}
                    className="w-full h-11 px-3.5 rounded-xl bg-[#070A10] border border-[#24364A] text-sm text-white placeholder-[#6B7E95] focus:outline-none focus:border-[#087FFF]"
                    required
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#C7D0DA] mb-1.5">
                    Event Badge Name
                  </label>
                  <input
                    type="text"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    maxLength={40}
                    placeholder="e.g. RIVO Summer Fest 2026"
                    disabled={!canGrant || submitting}
                    className="w-full h-11 px-3.5 rounded-xl bg-[#070A10] border border-[#24364A] text-sm text-white placeholder-[#6B7E95] focus:outline-none focus:border-[#087FFF]"
                    required
                  />
                </div>
              </div>

              <div className="grid sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-[#C7D0DA] mb-1.5">
                    Event Date
                  </label>
                  <div className="relative">
                    <Calendar className="w-4 h-4 text-[#6B7E95] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="date"
                      value={eventDate}
                      onChange={(e) => setEventDate(e.target.value)}
                      disabled={!canGrant || submitting}
                      className="w-full h-11 pl-10 pr-3.5 rounded-xl bg-[#070A10] border border-[#24364A] text-sm text-white focus:outline-none focus:border-[#087FFF]"
                      required
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#C7D0DA] mb-1.5">
                    Optional Badge Artwork (.webp / .png / .jpg)
                  </label>
                  <input
                    ref={badgeFileInputRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      e.currentTarget.value = '';
                      void handleUploadBadgeArtwork(f);
                    }}
                  />
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={!canGrant || submitting || uploadingBadgeArt}
                      onClick={() => badgeFileInputRef.current?.click()}
                      className="flex-1 h-11 px-3.5 rounded-xl bg-[#070A10] hover:bg-[#132033] border border-[#24364A] text-xs font-semibold text-[#C7D0DA] hover:text-white inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-45"
                    >
                      {imageUrl ? (
                        <ImageIcon className="w-4 h-4 text-[#38B6FF] shrink-0" />
                      ) : (
                        <Upload className="w-4 h-4 text-[#38B6FF] shrink-0" />
                      )}
                      <span className="truncate">
                        {uploadingBadgeArt
                          ? 'Uploading artwork...'
                          : imageUrl
                            ? 'Replace Badge Image'
                            : 'Upload Badge Artwork'}
                      </span>
                    </button>
                    {imageUrl && (
                      <button
                        type="button"
                        disabled={!canGrant || submitting}
                        onClick={() => setImageUrl('')}
                        aria-label="Remove uploaded badge artwork"
                        className="w-11 h-11 rounded-xl bg-rose-500/10 border border-rose-500/35 text-rose-200 hover:bg-rose-500/20 flex items-center justify-center cursor-pointer"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#C7D0DA] mb-1.5">
                  Reason / Award Note
                </label>
                <textarea
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  maxLength={220}
                  rows={2}
                  placeholder="e.g. Top 10 finisher in the RIVO Live Singing Gala"
                  disabled={!canGrant || submitting}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#070A10] border border-[#24364A] text-sm text-white placeholder-[#6B7E95] focus:outline-none focus:border-[#087FFF] resize-none"
                  required
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <p className="text-[11px] text-[#91A1B5]">
                  {canGrant
                    ? 'Permanent collectible event medal (+50 Badge Points). Logged in Audit Logs.'
                    : 'Read-only: only Super Admin or Event Manager can grant event badges.'}
                </p>
                <button
                  type="submit"
                  disabled={!canGrant || submitting}
                  className="min-h-[44px] px-5 rounded-xl rivo-electric-gradient hover:brightness-110 text-white text-xs font-bold inline-flex items-center gap-2 cursor-pointer disabled:opacity-45"
                >
                  <Sparkles className="w-4 h-4" />
                  {submitting ? 'Granting...' : 'Grant Event Badge'}
                </button>
              </div>
            </form>

            {/* Live Medal Preview */}
            <div className="rounded-2xl bg-gradient-to-b from-[#141E30] via-[#0C1320] to-[#080C15] border border-[#24364A] p-5 flex flex-col items-center justify-center text-center gap-3">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-[#91A1B5]">
                Live Spotlight Preview
              </p>
              <CollectibleMedalArt
                badgeId="event_preview"
                name={name.trim() || 'Event Badge'}
                tier={3}
                isLit={true}
                isEventBadge={true}
                iconKey="event"
                accentHex="#FF6BAA"
                imageUrl={imageUrl.trim() || null}
                size={112}
                showLockWhenUnlit={false}
                showGlow={true}
              />
              <div className="space-y-1 max-w-full">
                <p className="text-sm font-bold text-white truncate px-2">
                  {name.trim() || 'Limited Event Medal'}
                </p>
                <p className="text-[11px] text-[#91A1B5] font-mono-num">
                  {eventDate || getTodayDateString()} · +50 pts
                </p>
                {reason.trim() && (
                  <p className="text-[11px] text-[#C7D0DA] line-clamp-2 px-2 pt-0.5">
                    {reason.trim()}
                  </p>
                )}
              </div>
            </div>
          </div>

          <div className="rounded-2xl bg-[#111A28] border border-[#24364A] overflow-hidden">
            <div className="px-5 py-3.5 border-b border-[#24364A] flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <UserCheck className="w-4 h-4 text-[#38B6FF]" />
                <h3 className="text-sm font-semibold text-white">Granted Event Badges</h3>
              </div>
              <span className="text-xs font-mono-num text-[#91A1B5] tabular-nums">
                {grants.length} total
              </span>
            </div>

            {loadingGrants && grants.length === 0 ? (
              <div className="p-8 text-center text-xs text-[#91A1B5]">Loading event badges...</div>
            ) : grants.length === 0 ? (
              <div className="p-8 text-center text-xs text-[#91A1B5]">
                No event badges have been granted yet. Use the form above to award the first one.
              </div>
            ) : (
              <div className="divide-y divide-[#24364A]/65">
                {grants.map((g) => (
                  <div
                    key={g.id}
                    className="px-5 py-3.5 flex items-center justify-between gap-3 hover:bg-[#152133]/60 transition-colors"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <CollectibleMedalArt
                        badgeId={g.id}
                        name={g.name}
                        tier={3}
                        isLit={true}
                        isEventBadge={true}
                        iconKey="event"
                        accentHex="#FF6BAA"
                        imageUrl={g.imageUrl || null}
                        size={40}
                        showLockWhenUnlit={false}
                        showGlow={false}
                      />
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-white truncate">{g.name}</p>
                        <p className="text-xs text-[#91A1B5] truncate">{g.reason}</p>
                      </div>
                    </div>

                    <div className="text-right shrink-0 space-y-0.5">
                      <p className="text-xs font-mono-num text-[#38B6FF]">
                        {g.username ? `${g.username} (${g.rivoId || g.uid})` : g.rivoId || g.uid}
                      </p>
                      <p className="text-[11px] font-mono-num text-[#91A1B5]">
                        {g.eventDate} · by {g.grantedByName}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
