import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Clock,
  Film,
  Gift,
  Image as ImageIcon,
  Info,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  Trash2,
  Upload,
  XCircle,
} from 'lucide-react';
import { apiRequest, resolveApiUrl } from '../lib/api';
import { auth } from '../lib/firebase';
import { COMMUNITY_GIFT_CONFIG } from '../config/communityGiftsConfig';
import {
  validateCommunityAnimation,
  validateCommunityPreviewImage,
  type ClientAnimationValidationResult,
  type ClientPreviewValidationResult,
} from '../lib/communityGiftCheck';
import { CoinIcon } from './CoinIcon';
import type { GiftItem } from '../types/rivo';

interface CommunityLimits {
  dailyUsed: number;
  dailyMax: number;
  pendingCount: number;
  pendingMax: number;
  cooldownRemainingSec: number;
  submissionFeeCoins: number;
  creatorSharePct: number;
}

const OWNERSHIP_STATEMENT =
  'I own this artwork or have permission to use it. It has no copyrighted characters or logos, no sexual, hateful or violent content.';

const CHECKERBOARD_STYLE: React.CSSProperties = {
  backgroundImage:
    'linear-gradient(45deg, #273244 25%, transparent 25%), linear-gradient(-45deg, #273244 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #273244 75%), linear-gradient(-45deg, transparent 75%, #273244 75%)',
  backgroundSize: '14px 14px',
  backgroundPosition: '0 0, 0 7px, 7px -7px, -7px 0',
  backgroundColor: '#161E2E',
};

function formatFileSize(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

function getStatusBadge(status: GiftItem['status']) {
  switch (status) {
    case 'APPROVED':
      return {
        label: 'Approved',
        cls: 'bg-emerald-500/15 text-emerald-300 border-emerald-400/40',
        icon: CheckCircle2,
      };
    case 'REJECTED':
      return {
        label: 'Rejected',
        cls: 'bg-rose-500/15 text-rose-300 border-rose-400/40',
        icon: XCircle,
      };
    case 'CHANGES_REQUESTED':
      return {
        label: 'Changes Requested',
        cls: 'bg-orange-500/15 text-orange-300 border-orange-400/40',
        icon: AlertCircle,
      };
    case 'TAKEN_DOWN':
      return {
        label: 'Taken Down',
        cls: 'bg-slate-500/20 text-slate-300 border-slate-400/35',
        icon: ShieldAlert,
      };
    default:
      return {
        label: 'Pending Review',
        cls: 'bg-amber-500/15 text-amber-300 border-amber-400/40',
        icon: Clock,
      };
  }
}

async function uploadFileViaSignedUrl(kind: 'preview' | 'animation', file: File): Promise<string> {
  const user = auth.currentUser;
  if (!user) throw new Error('Please sign in to upload your gift artwork.');

  // 1) Request single-use signed upload URL from server
  const ticket = await apiRequest<{
    uploadId: string;
    uploadUrl: string;
    maxBytes: number;
    expiresAt: string;
  }>('/api/gifts/community/upload-url', {
    method: 'POST',
    body: {
      kind,
      contentType: file.type || (file.name.toLowerCase().endsWith('.webm') ? 'video/webm' : 'image/png'),
      sizeBytes: file.size,
    },
  });

  // 2) PUT raw binary directly to the signed URL
  const idToken = await user.getIdToken();
  const putRes = await fetch(resolveApiUrl(ticket.uploadUrl), {
    method: 'PUT',
    headers: {
      Authorization: `Bearer ${idToken}`,
      'Content-Type': file.type || 'application/octet-stream',
    },
    body: file,
  });
  const putData = await putRes.json().catch(() => ({}));
  if (!putRes.ok) {
    throw new Error(putData?.error || 'Could not upload file to signed storage URL.');
  }
  return ticket.uploadId;
}

export function CreateGiftScreen({
  onBack,
  initialTab = 'CREATE',
}: {
  onBack: () => void;
  initialTab?: 'CREATE' | 'MY_GIFTS';
}) {
  const [activeTab, setActiveTab] = useState<'CREATE' | 'MY_GIFTS'>(initialTab);
  const [name, setName] = useState('');
  const [category, setCategory] = useState<'Gift'>('Gift');
  const [suggestedPrice, setSuggestedPrice] = useState<number>(100);
  const [ownershipConfirmed, setOwnershipConfirmed] = useState(false);

  const [previewFile, setPreviewFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [previewCheck, setPreviewCheck] = useState<ClientPreviewValidationResult | null>(null);
  const [previewError, setPreviewError] = useState<{ message: string; tip?: string } | null>(null);
  const [checkingPreview, setCheckingPreview] = useState(false);

  const [animationFile, setAnimationFile] = useState<File | null>(null);
  const [animationUrl, setAnimationUrl] = useState<string | null>(null);
  const [animationCheck, setAnimationCheck] = useState<ClientAnimationValidationResult | null>(null);
  const [animationError, setAnimationError] = useState<{ message: string; tip?: string } | null>(
    null
  );
  const [checkingAnimation, setCheckingAnimation] = useState(false);

  const [previewMode, setPreviewMode] = useState<'AUTO' | 'STATIC' | 'ANIMATION'>('AUTO');

  const [submitting, setSubmitting] = useState(false);
  const [submitStage, setSubmitStage] = useState<string>('');
  const [formError, setFormError] = useState<string | null>(null);
  const [formSuccess, setFormSuccess] = useState<string | null>(null);

  const [mySubmissions, setMySubmissions] = useState<GiftItem[]>([]);
  const [limits, setLimits] = useState<CommunityLimits | null>(null);
  const [loadingMine, setLoadingMine] = useState(false);

  useEffect(() => {
    setActiveTab(initialTab);
  }, [initialTab]);

  // Clean up object URLs on unmount or change
  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  useEffect(() => {
    return () => {
      if (animationUrl) URL.revokeObjectURL(animationUrl);
    };
  }, [animationUrl]);

  const loadMyGifts = async () => {
    setLoadingMine(true);
    try {
      const res = await apiRequest<{
        submissions: GiftItem[];
        limits: CommunityLimits;
      }>('/api/gifts/community/mine');
      setMySubmissions(res.submissions || []);
      setLimits(res.limits || null);
    } catch {
      // non-fatal initial load
    } finally {
      setLoadingMine(false);
    }
  };

  useEffect(() => {
    void loadMyGifts();
  }, []);

  const clearPreview = () => {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setPreviewFile(null);
    setPreviewUrl(null);
    setPreviewCheck(null);
    setPreviewError(null);
  };

  const clearAnimation = () => {
    if (animationUrl) URL.revokeObjectURL(animationUrl);
    setAnimationFile(null);
    setAnimationUrl(null);
    setAnimationCheck(null);
    setAnimationError(null);
  };

  const handlePreviewPick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setFormError(null);
    setFormSuccess(null);
    setPreviewError(null);
    setCheckingPreview(true);
    try {
      const result = await validateCommunityPreviewImage(file);
      if (!result.ok) {
        clearPreview();
        setPreviewError({
          message: result.error || 'Preview image failed transparency check.',
          tip: result.tip,
        });
        return;
      }
      if (previewUrl) URL.revokeObjectURL(previewUrl);
      const nextUrl = URL.createObjectURL(file);
      setPreviewFile(file);
      setPreviewUrl(nextUrl);
      setPreviewCheck(result);
    } catch (err: any) {
      clearPreview();
      setPreviewError({
        message: err?.message || 'Could not inspect preview image.',
        tip: 'Upload a transparent PNG or WebP image (max 1 MB, max 1024×1024).',
      });
    } finally {
      setCheckingPreview(false);
    }
  };

  const handleAnimationPick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setFormError(null);
    setFormSuccess(null);
    setAnimationError(null);
    setCheckingAnimation(true);
    try {
      const result = await validateCommunityAnimation(file);
      if (!result.ok) {
        clearAnimation();
        setAnimationError({
          message: result.error || 'Animation failed validation.',
          tip: result.tip,
        });
        return;
      }
      if (animationUrl) URL.revokeObjectURL(animationUrl);
      const nextUrl = URL.createObjectURL(file);
      setAnimationFile(file);
      setAnimationUrl(nextUrl);
      setAnimationCheck(result);
      setPreviewMode('AUTO');
    } catch (err: any) {
      clearAnimation();
      setAnimationError({
        message: err?.message || 'Could not inspect animation file.',
        tip: 'Allowed: animated WebP, APNG, or WebM (VP9 with alpha), max 3 MB, 5s, 720×720, 30 fps.',
      });
    } finally {
      setCheckingAnimation(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setFormSuccess(null);

    const trimmedName = name.trim();
    if (
      trimmedName.length < COMMUNITY_GIFT_CONFIG.nameMinLength ||
      trimmedName.length > COMMUNITY_GIFT_CONFIG.nameMaxLength
    ) {
      setFormError(
        `Gift name must be ${COMMUNITY_GIFT_CONFIG.nameMinLength}–${COMMUNITY_GIFT_CONFIG.nameMaxLength} characters.`
      );
      return;
    }
    if (!previewFile || !previewCheck?.ok) {
      setFormError('Please upload a transparent PNG or WebP preview image that passes the transparency check.');
      return;
    }
    if (animationFile && !animationCheck?.ok) {
      setFormError('Your animation file did not pass validation. Remove it or upload a valid file.');
      return;
    }
    if (!ownershipConfirmed) {
      setFormError('Please confirm the ownership and content safety checkbox before submitting.');
      return;
    }

    setSubmitting(true);
    try {
      setSubmitStage('Uploading preview image...');
      const previewUploadId = await uploadFileViaSignedUrl('preview', previewFile);

      let animationUploadId: string | null = null;
      if (animationFile) {
        setSubmitStage('Uploading animation...');
        animationUploadId = await uploadFileViaSignedUrl('animation', animationFile);
      }

      setSubmitStage('Verifying transparency & safety...');
      await apiRequest('/api/gifts/community/submit', {
        method: 'POST',
        body: {
          name: trimmedName,
          category,
          suggestedPrice,
          ownershipConfirmed: true,
          previewUploadId,
          animationUploadId,
        },
      });

      setFormSuccess(
        `"${trimmedName}" was submitted! It is now Pending review and will appear in the Gift Store once approved by the RIVO team.`
      );
      setName('');
      setCategory('Gift');
      setSuggestedPrice(100);
      setOwnershipConfirmed(false);
      clearPreview();
      clearAnimation();
      await loadMyGifts();
      setActiveTab('MY_GIFTS');
    } catch (err: any) {
      setFormError(err?.message || 'Could not submit your gift. Please check your files and try again.');
    } finally {
      setSubmitting(false);
      setSubmitStage('');
    }
  };

  const showAnimInPreview =
    Boolean(animationUrl) && (previewMode === 'ANIMATION' || previewMode === 'AUTO');
  const isWebmAnim = animationCheck?.kind === 'webm' || animationFile?.type === 'video/webm';

  const renderPreviewArtwork = (sizeClass = 'w-20 h-20') => {
    if (showAnimInPreview && animationUrl) {
      if (isWebmAnim) {
        return (
          <video
            src={animationUrl}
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
          src={animationUrl}
          alt="Animated gift preview"
          className={`${sizeClass} object-contain`}
        />
      );
    }
    if (previewUrl) {
      return (
        <img
          src={previewUrl}
          alt="Gift preview"
          className={`${sizeClass} object-contain`}
        />
      );
    }
    return <ImageIcon className="w-7 h-7 text-[#6B7E95]" />;
  };

  return (
    <div className="w-full max-w-[430px] sm:max-w-3xl mx-auto space-y-4 pb-8">
      {/* Header */}
      <div className="flex items-center justify-between gap-3 pb-3 border-b border-[#24364A]/80">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onBack}
            aria-label="Back to Me"
            className="w-10 h-10 rounded-xl bg-[#111A28] hover:bg-[#17253B] border border-[#24364A] text-[#C7D0DA] hover:text-white flex items-center justify-center shrink-0 cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <div className="min-w-0">
            <h1 className="font-display text-lg sm:text-xl font-bold text-white truncate">
              {activeTab === 'MY_GIFTS' ? 'My Gifts' : 'Create a Gift'}
            </h1>
            <p className="text-xs text-[#91A1B5] truncate">
              {activeTab === 'MY_GIFTS'
                ? 'Track your community gift submissions and review updates'
                : 'Design a transparent gift for RIVO voice rooms'}
            </p>
          </div>
        </div>
      </div>

      {/* Tab Switcher + Daily Limits Summary */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex rounded-xl bg-[#111A28] border border-[#24364A] p-1">
          <button
            type="button"
            onClick={() => setActiveTab('CREATE')}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer flex items-center gap-1.5 ${
              activeTab === 'CREATE'
                ? 'bg-gradient-to-r from-[#FF6BAA] to-[#9B6BFF] text-white shadow'
                : 'text-[#91A1B5] hover:text-white'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5" />
            Create a Gift
          </button>
          <button
            type="button"
            onClick={() => {
              setActiveTab('MY_GIFTS');
              void loadMyGifts();
            }}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer flex items-center gap-1.5 ${
              activeTab === 'MY_GIFTS'
                ? 'bg-gradient-to-r from-[#FF6BAA] to-[#9B6BFF] text-white shadow'
                : 'text-[#91A1B5] hover:text-white'
            }`}
          >
            <Gift className="w-3.5 h-3.5" />
            My Gifts ({mySubmissions.length})
          </button>
        </div>

        {limits && (
          <div className="flex items-center gap-2 text-[11px] font-mono-num text-[#91A1B5]">
            <span className="px-2.5 py-1 rounded-lg bg-[#111A28] border border-[#24364A]">
              Today: <strong className="text-white">{limits.dailyUsed}/{limits.dailyMax}</strong>
            </span>
            <span className="px-2.5 py-1 rounded-lg bg-[#111A28] border border-[#24364A]">
              Pending: <strong className="text-white">{limits.pendingCount}/{limits.pendingMax}</strong>
            </span>
            {limits.submissionFeeCoins > 0 && (
              <span className="px-2.5 py-1 rounded-lg bg-amber-500/10 border border-amber-400/30 text-amber-200">
                Fee: {limits.submissionFeeCoins.toLocaleString()} coins
              </span>
            )}
          </div>
        )}
      </div>

      {formSuccess && (
        <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-4 py-3 text-xs text-emerald-200 flex items-start gap-2.5">
          <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
          <span>{formSuccess}</span>
        </div>
      )}

      {activeTab === 'CREATE' ? (
        <div className="grid grid-cols-1 lg:grid-cols-5 gap-4">
          {/* Submission Form */}
          <form
            onSubmit={handleSubmit}
            className="lg:col-span-3 rounded-2xl border border-[#24364A] bg-[#111A28] p-4 sm:p-5 space-y-4"
          >
            {/* Gift Name */}
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className="text-xs font-bold uppercase tracking-wider text-[#91A1B5]">
                  Gift Name *
                </label>
                <span
                  className={`text-[11px] font-mono-num ${
                    name.trim().length >= 3 && name.trim().length <= 20
                      ? 'text-emerald-400'
                      : 'text-[#6B7E95]'
                  }`}
                >
                  {name.trim().length}/20
                </span>
              </div>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value.slice(0, 20))}
                minLength={3}
                maxLength={20}
                placeholder="3–20 characters (e.g. Neon Star)"
                className="w-full h-11 rounded-xl bg-[#070A10] border border-[#24364A] px-3.5 text-sm text-white placeholder:text-[#60738C] focus:outline-none focus:border-[#FF6BAA]"
                required
              />
            </div>

            {/* Category */}
            <div>
              <label className="block text-xs font-bold uppercase tracking-wider text-[#91A1B5] mb-1.5">
                Store Placement
              </label>
              <div className="h-10 rounded-xl bg-gradient-to-r from-[#FF6BAA]/15 to-[#9B6BFF]/15 border border-[#FF6BAA]/60 px-3.5 flex items-center text-xs font-bold text-white">
                Gift (Community tab)
              </div>
            </div>

            {/* Suggested Price */}
            <div>
              <div className="flex items-center justify-between gap-2 mb-1.5">
                <label className="text-xs font-bold uppercase tracking-wider text-[#91A1B5]">
                  Suggested Price *
                </label>
                <span className="text-[11px] text-[#6B7E95]">Admin sets the final price</span>
              </div>
              <div className="grid grid-cols-3 gap-2">
                {COMMUNITY_GIFT_CONFIG.suggestedPrices.map((tier) => {
                  const selected = suggestedPrice === tier;
                  return (
                    <button
                      key={tier}
                      type="button"
                      onClick={() => setSuggestedPrice(tier)}
                      className={`h-10 rounded-xl border text-xs font-bold font-mono-num flex items-center justify-center gap-1.5 transition cursor-pointer ${
                        selected
                          ? 'bg-[#F5C451]/15 border-[#F5C451] text-[#F5C451]'
                          : 'bg-[#070A10] border-[#24364A] text-[#C7D0DA] hover:text-white'
                      }`}
                    >
                      <CoinIcon size="xs" />
                      <span>{tier.toLocaleString()}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Preview Image Upload (Required) */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <label className="text-xs font-bold uppercase tracking-wider text-[#91A1B5]">
                  Preview Image (Required) *
                </label>
                {previewFile && (
                  <button
                    type="button"
                    onClick={clearPreview}
                    className="text-[11px] font-semibold text-rose-300 hover:text-rose-200 inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Trash2 className="w-3 h-3" />
                    Remove
                  </button>
                )}
              </div>
              <label className="block rounded-2xl border border-dashed border-[#38B6FF]/55 bg-[#070A10] hover:bg-[#0D1628] p-3.5 cursor-pointer transition">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs font-bold text-white">
                    <ImageIcon className="w-4 h-4 text-[#38B6FF]" />
                    <span>
                      {checkingPreview
                        ? 'Checking transparency...'
                        : previewFile
                          ? previewFile.name
                          : 'Select transparent PNG or WebP'}
                    </span>
                  </div>
                  <span className="text-[10px] font-mono-num text-[#6B7E95] shrink-0">
                    Max 1 MB · ≤1024px
                  </span>
                </div>
                <p className="text-[11px] text-[#8B9BB2] mt-1">
                  Transparent background required (all 4 corners alpha &lt; 10, at least 15% transparent). No GIF or SVG.
                </p>
                {previewCheck?.ok && (
                  <div className="mt-2 flex flex-wrap gap-1.5 text-[10px] font-semibold text-emerald-300">
                    <span className="px-2 py-0.5 rounded bg-emerald-500/15 border border-emerald-400/30">
                      ✓ {previewCheck.width}×{previewCheck.height}px
                    </span>
                    <span className="px-2 py-0.5 rounded bg-emerald-500/15 border border-emerald-400/30">
                      ✓ {formatFileSize(previewCheck.sizeBytes)}
                    </span>
                    <span className="px-2 py-0.5 rounded bg-emerald-500/15 border border-emerald-400/30">
                      ✓ {previewCheck.transparentPct}% transparent · 4 corners clear
                    </span>
                  </div>
                )}
                <input
                  type="file"
                  accept="image/png,image/webp"
                  onChange={handlePreviewPick}
                  className="hidden"
                />
              </label>

              {previewError && (
                <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 p-3 space-y-1 text-xs">
                  <p className="font-semibold text-rose-200">{previewError.message}</p>
                  {previewError.tip && (
                    <p className="text-[11px] text-rose-200/80">Tip: {previewError.tip}</p>
                  )}
                </div>
              )}
            </div>

            {/* Optional Animation Upload */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <label className="text-xs font-bold uppercase tracking-wider text-[#91A1B5]">
                  Animation (Optional)
                </label>
                {animationFile && (
                  <button
                    type="button"
                    onClick={clearAnimation}
                    className="text-[11px] font-semibold text-rose-300 hover:text-rose-200 inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Trash2 className="w-3 h-3" />
                    Remove
                  </button>
                )}
              </div>
              <label className="block rounded-2xl border border-dashed border-[#9B6BFF]/55 bg-[#070A10] hover:bg-[#100D24] p-3.5 cursor-pointer transition">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs font-bold text-white min-w-0">
                    <Film className="w-4 h-4 text-[#B48BFF] shrink-0" />
                    <span className="truncate">
                      {checkingAnimation
                        ? 'Checking animation frames & alpha...'
                        : animationFile
                          ? animationFile.name
                          : 'Upload animated WebP, APNG, or WebM (VP9 alpha)'}
                    </span>
                  </div>
                  <span className="text-[10px] font-mono-num text-[#6B7E95] shrink-0">
                    Max 3 MB · ≤5s
                  </span>
                </div>
                <p className="text-[11px] text-[#8B9BB2] mt-1">
                  Max 720×720px, max 30 fps, transparent background on start, middle &amp; end frames. No GIF, SVG, or MP4.
                </p>
                {animationCheck?.ok && (
                  <div className="mt-2 flex flex-wrap gap-1.5 text-[10px] font-semibold text-emerald-300">
                    <span className="px-2 py-0.5 rounded bg-emerald-500/15 border border-emerald-400/30">
                      ✓ {animationCheck.kind?.toUpperCase()}
                    </span>
                    <span className="px-2 py-0.5 rounded bg-emerald-500/15 border border-emerald-400/30">
                      ✓ {animationCheck.width}×{animationCheck.height}px
                    </span>
                    <span className="px-2 py-0.5 rounded bg-emerald-500/15 border border-emerald-400/30">
                      ✓ {formatFileSize(animationCheck.sizeBytes)}
                      {animationCheck.durationSec ? ` · ${animationCheck.durationSec}s` : ''}
                    </span>
                    {typeof animationCheck.transparentPct === 'number' && (
                      <span className="px-2 py-0.5 rounded bg-emerald-500/15 border border-emerald-400/30">
                        ✓ {animationCheck.transparentPct}% transparent · 4 corners clear
                      </span>
                    )}
                  </div>
                )}
                <input
                  type="file"
                  accept="image/webp,image/png,image/apng,video/webm"
                  onChange={handleAnimationPick}
                  className="hidden"
                />
              </label>

              {animationError && (
                <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 p-3 space-y-1 text-xs">
                  <p className="font-semibold text-rose-200">{animationError.message}</p>
                  {animationError.tip && (
                    <p className="text-[11px] text-rose-200/80">Tip: {animationError.tip}</p>
                  )}
                </div>
              )}
            </div>

            {/* Required Ownership & Safety Checkbox */}
            <label className="flex items-start gap-2.5 rounded-xl bg-[#070A10] border border-[#24364A] p-3 cursor-pointer">
              <input
                type="checkbox"
                checked={ownershipConfirmed}
                onChange={(e) => setOwnershipConfirmed(e.target.checked)}
                className="mt-0.5 w-4 h-4 rounded accent-[#FF6BAA] shrink-0 cursor-pointer"
              />
              <span className="text-xs text-[#C7D0DA] leading-relaxed">{OWNERSHIP_STATEMENT}</span>
            </label>

            {formError && (
              <div className="rounded-xl border border-rose-500/45 bg-rose-500/15 px-3.5 py-2.5 text-xs font-semibold text-rose-200">
                {formError}
              </div>
            )}

            <button
              type="submit"
              disabled={
                submitting ||
                checkingPreview ||
                checkingAnimation ||
                !previewCheck?.ok ||
                !ownershipConfirmed ||
                name.trim().length < 3
              }
              className="w-full h-12 rounded-xl bg-gradient-to-r from-[#FF6BAA] to-[#9B6BFF] hover:brightness-110 disabled:opacity-45 text-white text-sm font-bold flex items-center justify-center gap-2 shadow-[0_8px_24px_rgba(255,107,170,0.3)] cursor-pointer transition"
            >
              <Upload className="w-4 h-4" />
              <span>{submitting ? submitStage || 'Submitting...' : 'Submit for Review'}</span>
            </button>
          </form>

          {/* Live 3-Background Transparency & Animation Preview */}
          <div className="lg:col-span-2 rounded-2xl border border-[#24364A] bg-[#111A28] p-4 sm:p-5 flex flex-col justify-between space-y-4">
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-[#F5C451]">
                  <Sparkles className="w-4 h-4" />
                  <span>Live Preview</span>
                </div>
                {animationUrl && previewUrl && (
                  <div className="inline-flex rounded-lg bg-[#070A10] border border-[#24364A] p-0.5 text-[10px] font-bold">
                    <button
                      type="button"
                      onClick={() => setPreviewMode('ANIMATION')}
                      className={`px-2 py-1 rounded cursor-pointer ${
                        showAnimInPreview ? 'bg-[#9B6BFF] text-white' : 'text-[#91A1B5]'
                      }`}
                    >
                      Animation
                    </button>
                    <button
                      type="button"
                      onClick={() => setPreviewMode('STATIC')}
                      className={`px-2 py-1 rounded cursor-pointer ${
                        !showAnimInPreview ? 'bg-[#38B6FF] text-white' : 'text-[#91A1B5]'
                      }`}
                    >
                      Static
                    </button>
                  </div>
                )}
              </div>

              {/* Three Backgrounds: Checkerboard, Light, Dark */}
              <div className="grid grid-cols-3 gap-2">
                <div className="space-y-1">
                  <div
                    style={CHECKERBOARD_STYLE}
                    className="h-24 rounded-xl border border-[#24364A] flex items-center justify-center overflow-hidden p-1.5"
                  >
                    {renderPreviewArtwork('w-16 h-16')}
                  </div>
                  <p className="text-[10px] text-center font-semibold text-[#91A1B5]">
                    Checkerboard
                  </p>
                </div>

                <div className="space-y-1">
                  <div className="h-24 rounded-xl border border-slate-300 bg-[#F4F6FA] flex items-center justify-center overflow-hidden p-1.5">
                    {renderPreviewArtwork('w-16 h-16')}
                  </div>
                  <p className="text-[10px] text-center font-semibold text-[#91A1B5]">Light</p>
                </div>

                <div className="space-y-1">
                  <div className="h-24 rounded-xl border border-[#24364A] bg-[#070A10] flex items-center justify-center overflow-hidden p-1.5">
                    {renderPreviewArtwork('w-16 h-16')}
                  </div>
                  <p className="text-[10px] text-center font-semibold text-[#91A1B5]">Dark</p>
                </div>
              </div>

              {/* Store Tile Preview */}
              <div className="rounded-xl border border-[#24364A] bg-[#070A10] p-3 flex items-center gap-3">
                <div
                  style={CHECKERBOARD_STYLE}
                  className="w-16 h-16 rounded-xl border border-white/10 flex items-center justify-center shrink-0 overflow-hidden p-1"
                >
                  {renderPreviewArtwork('w-14 h-14')}
                </div>
                <div className="min-w-0 flex-1">
                  <span className="inline-block text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded bg-[#9B6BFF]/20 text-[#D8B4FE]">
                    Community
                  </span>
                  <p className="text-sm font-bold text-white truncate mt-1">
                    {name.trim() || 'Your Gift Name'}
                  </p>
                  <div className="flex items-center gap-1 mt-0.5">
                    <CoinIcon size="xs" />
                    <span className="text-xs font-mono-num font-bold text-[#F5C451]">
                      {suggestedPrice.toLocaleString()}
                    </span>
                    <span className="text-[10px] text-[#6B7E95] ml-1">suggested</span>
                  </div>
                </div>
              </div>
            </div>

            <div className="rounded-xl bg-[#070A10] border border-[#24364A] p-3 text-[11px] text-[#91A1B5] space-y-1.5">
              <div className="flex items-center gap-1.5 text-white font-semibold">
                <Info className="w-3.5 h-3.5 text-[#38B6FF]" />
                <span>Review &amp; Safety Rules</span>
              </div>
              <p>• Hidden from everyone until approved by the RIVO admin team.</p>
              <p>• Community gifts are capped at 9,999 coins and play smoothly inside rooms.</p>
              <p>• You will receive an official message from RIVO Official at every review step.</p>
            </div>
          </div>
        </div>
      ) : (
        /* MY GIFTS TAB */
        <div className="rounded-2xl border border-[#24364A] bg-[#111A28] p-4 sm:p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-bold text-white">
              My Submissions ({mySubmissions.length})
            </h2>
            <button
              type="button"
              onClick={() => void loadMyGifts()}
              disabled={loadingMine}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#070A10] border border-[#24364A] text-xs font-semibold text-[#C7D0DA] hover:text-white cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loadingMine ? 'animate-spin' : ''}`} />
              Refresh
            </button>
          </div>

          {mySubmissions.length === 0 ? (
            <div className="rounded-xl border border-dashed border-[#24364A] bg-[#070A10] p-8 text-center space-y-2">
              <Gift className="w-8 h-8 text-[#6B7E95] mx-auto" />
              <p className="text-sm font-semibold text-white">No community gifts yet</p>
              <p className="text-xs text-[#91A1B5]">
                Upload transparent artwork to design a gift for RIVO voice rooms.
              </p>
              <button
                type="button"
                onClick={() => setActiveTab('CREATE')}
                className="mt-2 px-4 py-2 rounded-xl bg-gradient-to-r from-[#FF6BAA] to-[#9B6BFF] text-white text-xs font-bold cursor-pointer"
              >
                Create Your First Gift
              </button>
            </div>
          ) : (
            <div className="space-y-2.5">
              {mySubmissions.map((gift) => {
                const badge = getStatusBadge(gift.status);
                const BadgeIcon = badge.icon;
                const noteText =
                  gift.status === 'TAKEN_DOWN'
                    ? gift.takenDownReason || gift.reviewNote
                    : gift.status === 'REJECTED'
                      ? gift.rejectionReason || gift.reviewNote
                      : gift.reviewNote;
                return (
                  <div
                    key={gift.id}
                    className="rounded-xl border border-[#24364A] bg-[#070A10] p-3 flex items-start gap-3"
                  >
                    <div
                      style={CHECKERBOARD_STYLE}
                      className="w-16 h-16 rounded-xl border border-white/10 flex items-center justify-center shrink-0 overflow-hidden p-1"
                    >
                      {gift.animationUrl && gift.animationMimeType === 'video/webm' ? (
                        <video
                          src={gift.animationUrl}
                          autoPlay
                          loop
                          muted
                          playsInline
                          className="w-14 h-14 object-contain bg-transparent"
                        />
                      ) : gift.animationUrl ? (
                        <img
                          src={gift.animationUrl}
                          alt={gift.name}
                          className="w-14 h-14 object-contain"
                        />
                      ) : gift.imageUrl ? (
                        <img
                          src={gift.imageUrl}
                          alt={gift.name}
                          className="w-14 h-14 object-contain"
                        />
                      ) : (
                        <Sparkles className="w-6 h-6 text-[#38B6FF]" />
                      )}
                    </div>

                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-sm font-bold text-white truncate">{gift.name}</p>
                        <span
                          className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full border text-[11px] font-bold shrink-0 ${badge.cls}`}
                        >
                          <BadgeIcon className="w-3 h-3" />
                          {badge.label}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 text-xs text-[#91A1B5]">
                        <span>{gift.communityCategory === 'Gift' ? 'Gift' : (gift.communityCategory || (gift.storeCategory && String(gift.storeCategory) !== 'Meme' ? gift.storeCategory : 'Community'))}</span>
                        <span>·</span>
                        <span className="inline-flex items-center gap-1 font-mono-num text-[#F5C451] font-semibold">
                          <CoinIcon size="xs" />
                          {gift.status === 'APPROVED'
                            ? `${gift.price.toLocaleString()} coins`
                            : `${(gift.suggestedPrice ?? gift.price).toLocaleString()} suggested`}
                        </span>
                        {gift.animationUrl && (
                          <>
                            <span>·</span>
                            <span className="text-[#B48BFF]">Animated</span>
                          </>
                        )}
                      </div>

                      {noteText && (
                        <p
                          className={`text-xs rounded-lg px-2.5 py-1.5 mt-1 ${
                            gift.status === 'REJECTED' || gift.status === 'TAKEN_DOWN'
                              ? 'bg-rose-500/10 border border-rose-500/25 text-rose-200'
                              : gift.status === 'CHANGES_REQUESTED'
                                ? 'bg-orange-500/10 border border-orange-500/25 text-orange-200'
                                : 'bg-white/5 text-[#C7D0DA]'
                          }`}
                        >
                          {noteText}
                        </p>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
