import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  Check,
  CheckCircle2,
  Clock,
  Image as ImageIcon,
  Loader2,
  Move,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Upload,
  X,
  ZoomIn,
} from 'lucide-react';
import { apiRequest, createIdempotencyKey } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import type { RivoUserRecord } from '../types/rivo';

interface ProfileMediaCropModalProps {
  kind: 'avatar' | 'cover';
  currentUrl: string;
  hasCustomAsset?: boolean;
  onClose: () => void;
  onUpdated: () => Promise<void> | void;
}

type EditorStatus =
  | 'idle'
  | 'uploading'
  | 'pending_retry'
  | 'rejected'
  | 'success'
  | 'error';

/**
 * Cleans any raw JSON / upstream HTTP status noise so the user only ever sees clear plain-language copy.
 */
function sanitizeUserFacingMediaError(raw: unknown): string {
  const msg = String(raw || '').trim();
  if (!msg) return 'Unable to complete the photo update right now. Please try again.';
  const looksLikeRawJson = msg.startsWith('{') || msg.includes('"error":') || msg.includes('"status":');
  if (looksLikeRawJson || /\b503\b/.test(msg) || /high demand|unavailable|overloaded/i.test(msg)) {
    return 'Safety verification is temporarily busy. Your photo is kept safely — tap Retry in a moment.';
  }
  return msg.slice(0, 220);
}

/**
 * Renders the user's selected image with exact pan & zoom framing onto an output canvas
 * (512x512 for DP, 1280x640 for Cover) encoded as compressed WebP/JPEG.
 */
async function renderCroppedCanvasDataUrl(params: {
  imageSrc: string;
  kind: 'avatar' | 'cover';
  zoom: number;
  offsetX: number; // -50..50 (%)
  offsetY: number; // -50..50 (%)
}): Promise<string> {
  const { imageSrc, kind, zoom, offsetX, offsetY } = params;
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.crossOrigin = 'anonymous';
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('Could not decode the selected image.'));
    el.src = imageSrc;
  });

  const outW = kind === 'avatar' ? 512 : 1280;
  const outH = kind === 'avatar' ? 512 : 640;
  const canvas = document.createElement('canvas');
  canvas.width = outW;
  canvas.height = outH;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Image cropping canvas is unavailable in this browser.');

  ctx.fillStyle = '#070A10';
  ctx.fillRect(0, 0, outW, outH);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  const natW = img.naturalWidth || img.width;
  const natH = img.naturalHeight || img.height;
  if (natW < 64 || natH < 64) {
    throw new Error('Please choose an image at least 64×64 pixels.');
  }

  const baseScale = Math.max(outW / natW, outH / natH);
  const drawW = natW * baseScale * zoom;
  const drawH = natH * baseScale * zoom;

  const maxPanX = Math.max(0, (drawW - outW) / 2);
  const maxPanY = Math.max(0, (drawH - outH) / 2);
  const dx = (outW - drawW) / 2 + (offsetX / 50) * maxPanX;
  const dy = (outH - drawH) / 2 + (offsetY / 50) * maxPanY;

  ctx.drawImage(img, dx, dy, drawW, drawH);

  let dataUrl = canvas.toDataURL('image/webp', 0.84);
  if (!dataUrl.startsWith('data:image/webp')) {
    dataUrl = canvas.toDataURL('image/jpeg', 0.86);
  }
  if (dataUrl.length > 2_200_000) {
    dataUrl = canvas.toDataURL('image/jpeg', 0.74);
  }
  return dataUrl;
}

export function ProfileMediaCropModal({
  kind,
  currentUrl,
  hasCustomAsset,
  onClose,
  onUpdated,
}: ProfileMediaCropModalProps) {
  const { refreshAccount, applyUserUpdate } = useAuth();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const inFlightRef = useRef(false);
  const dragRef = useRef<{ active: boolean; startX: number; startY: number; origX: number; origY: number }>({
    active: false,
    startX: 0,
    startY: 0,
    origX: 0,
    origY: 0,
  });

  const [sourceUrl, setSourceUrl] = useState<string | null>(null);
  const [zoom, setZoom] = useState(1.1);
  const [offsetX, setOffsetX] = useState(0);
  const [offsetY, setOffsetY] = useState(0);
  const [status, setStatus] = useState<EditorStatus>('idle');
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [pendingUploadId, setPendingUploadId] = useState<string | null>(null);
  const [retryCountdown, setRetryCountdown] = useState<number>(0);
  const [removing, setRemoving] = useState(false);

  useEffect(() => {
    return () => {
      if (sourceUrl && sourceUrl.startsWith('blob:')) {
        URL.revokeObjectURL(sourceUrl);
      }
    };
  }, [sourceUrl]);

  useEffect(() => {
    if (retryCountdown <= 0) return;
    const t = window.setInterval(() => {
      setRetryCountdown((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(t);
  }, [retryCountdown]);

  const handleFilePick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setStatus('idle');
    setStatusMessage(null);
    setPendingUploadId(null);
    setRetryCountdown(0);

    if (!file.type.startsWith('image/')) {
      setStatus('error');
      setStatusMessage('Please select a valid JPG, PNG, or WebP image.');
      return;
    }
    if (file.size > 15 * 1024 * 1024) {
      setStatus('error');
      setStatusMessage('Image must be under 15 MB before cropping.');
      return;
    }
    if (sourceUrl && sourceUrl.startsWith('blob:')) {
      URL.revokeObjectURL(sourceUrl);
    }
    const nextBlob = URL.createObjectURL(file);
    setSourceUrl(nextBlob);
    setZoom(1.1);
    setOffsetX(0);
    setOffsetY(0);
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!sourceUrl || status === 'uploading') return;
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = {
      active: true,
      startX: e.clientX,
      startY: e.clientY,
      origX: offsetX,
      origY: offsetY,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragRef.current.active) return;
    const dx = e.clientX - dragRef.current.startX;
    const dy = e.clientY - dragRef.current.startY;
    const nextX = Math.max(-50, Math.min(50, dragRef.current.origX + dx * 0.35));
    const nextY = Math.max(-50, Math.min(50, dragRef.current.origY + dy * 0.35));
    setOffsetX(Math.round(nextX));
    setOffsetY(Math.round(nextY));
  };

  const handlePointerUp = () => {
    dragRef.current.active = false;
  };

  const handleSaveCropped = async () => {
    if (inFlightRef.current || status === 'uploading') return;
    if (!sourceUrl) {
      setStatus('error');
      setStatusMessage('Please choose an image from your device first.');
      return;
    }

    inFlightRef.current = true;
    setStatus('uploading');
    setStatusMessage('Compressing photo and running RIVO safety verification...');

    try {
      const croppedDataUrl = await renderCroppedCanvasDataUrl({
        imageSrc: sourceUrl,
        kind,
        zoom,
        offsetX,
        offsetY,
      });

      const res = await apiRequest<{ user?: RivoUserRecord }>('/api/profile/media', {
        method: 'POST',
        idempotencyKey: createIdempotencyKey(`media_${kind}`),
        body: {
          kind,
          imageDataUrl: croppedDataUrl,
        },
      });

      if (res?.user) {
        await applyUserUpdate(res.user);
      }
      setPendingUploadId(null);
      setStatus('success');
      setStatusMessage('Safety check passed! Your new photo is now live.');
      await refreshAccount();
      await onUpdated();
      window.setTimeout(() => {
        onClose();
      }, 650);
    } catch (err: any) {
      const data = err?.data || {};
      const httpStatus = Number(err?.status || 0);

      if (httpStatus === 422 || data?.blockedCategory) {
        setPendingUploadId(null);
        setStatus('rejected');
        setStatusMessage(
          sanitizeUserFacingMediaError(
            data?.error || 'This image cannot be published because it violates RIVO safety guidelines.'
          )
        );
      } else if (httpStatus === 503 || data?.code === 'MODERATION_TEMPORARILY_UNAVAILABLE') {
        if (data?.pendingUploadId) {
          setPendingUploadId(String(data.pendingUploadId));
        }
        setRetryCountdown(Math.max(3, Math.min(20, Number(data?.retryAfterSeconds || 8))));
        setStatus('pending_retry');
        setStatusMessage(
          sanitizeUserFacingMediaError(
            data?.error ||
              'Safety verification is temporarily busy. Your current photo stays active while your new crop waits as a pending upload.'
          )
        );
      } else {
        setStatus('error');
        setStatusMessage(sanitizeUserFacingMediaError(err?.message));
      }
    } finally {
      inFlightRef.current = false;
    }
  };

  const handleRetryPending = async () => {
    if (inFlightRef.current || status === 'uploading') return;
    if (!pendingUploadId) {
      await handleSaveCropped();
      return;
    }

    inFlightRef.current = true;
    setStatus('uploading');
    setStatusMessage('Retrying safety verification on your saved pending photo...');

    try {
      const res = await apiRequest<{ user?: RivoUserRecord }>('/api/profile/media/retry', {
        method: 'POST',
        body: { pendingUploadId },
      });

      if (res?.user) {
        await applyUserUpdate(res.user);
      }
      setPendingUploadId(null);
      setStatus('success');
      setStatusMessage('Safety check passed! Your new photo is now live.');
      await refreshAccount();
      await onUpdated();
      window.setTimeout(() => {
        onClose();
      }, 650);
    } catch (err: any) {
      const data = err?.data || {};
      const httpStatus = Number(err?.status || 0);

      if (httpStatus === 422 || data?.blockedCategory) {
        setPendingUploadId(null);
        setStatus('rejected');
        setStatusMessage(
          sanitizeUserFacingMediaError(
            data?.error || 'This image was rejected by RIVO safety guidelines. Your existing photo remains unchanged.'
          )
        );
      } else if (httpStatus === 503 || data?.code === 'MODERATION_TEMPORARILY_UNAVAILABLE') {
        setRetryCountdown(Math.max(4, Math.min(20, Number(data?.retryAfterSeconds || 8))));
        setStatus('pending_retry');
        setStatusMessage(
          sanitizeUserFacingMediaError(
            data?.error || 'Safety review is still busy. Your pending upload is safe — please retry again shortly.'
          )
        );
      } else if (httpStatus === 404) {
        setPendingUploadId(null);
        // Pending file expired; re-submit the still-preserved cropped source directly
        inFlightRef.current = false;
        await handleSaveCropped();
        return;
      } else {
        setStatus('error');
        setStatusMessage(sanitizeUserFacingMediaError(err?.message));
      }
    } finally {
      inFlightRef.current = false;
    }
  };

  const handleRemoveImage = async () => {
    if (removing || status === 'uploading') return;
    setRemoving(true);
    setStatus('idle');
    setStatusMessage(null);
    try {
      const res = await apiRequest<{ user?: RivoUserRecord }>(`/api/profile/media/${kind}`, {
        method: 'DELETE',
      });
      if (res?.user) {
        await applyUserUpdate(res.user);
      }
      await refreshAccount();
      await onUpdated();
      onClose();
    } catch (err: any) {
      setStatus('error');
      setStatusMessage(sanitizeUserFacingMediaError(err?.message));
    } finally {
      setRemoving(false);
    }
  };

  const previewUrl = sourceUrl || currentUrl;
  const title = kind === 'avatar' ? 'Customize Profile Picture' : 'Customize Cover Image';
  const busy = status === 'uploading' || status === 'success';

  return (
    <div className="fixed inset-0 z-[80] bg-black/80 backdrop-blur-md flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
      <div className="w-full max-w-lg max-h-[92dvh] flex flex-col rounded-3xl bg-[#0F1726] border border-[#24364A] shadow-2xl overflow-hidden my-auto">
        {/* Header */}
        <div className="px-4 sm:px-5 py-3.5 sm:py-4 border-b border-[#24364A] flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-[#087FFF]/15 border border-[#087FFF]/40 flex items-center justify-center shrink-0">
              <ImageIcon className="w-4 h-4 text-[#38B6FF]" />
            </div>
            <div className="min-w-0">
              <h2 className="text-base font-bold text-white truncate">{title}</h2>
              <p className="text-[11px] text-[#91A1B5] truncate">
                Crop, compress &amp; verify · Existing photo stays protected
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={busy || removing}
            aria-label="Close media editor"
            className="min-h-[44px] min-w-[44px] rounded-xl bg-[#070A10] border border-[#24364A] text-[#C7D0DA] hover:text-white flex items-center justify-center cursor-pointer shrink-0 disabled:opacity-45"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="p-4 sm:p-5 space-y-4 overflow-y-auto flex-1">
          {/* Interactive Crop & Live Preview Stage */}
          <div className="flex flex-col items-center gap-2.5">
            <div
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp}
              onPointerCancel={handlePointerUp}
              className={`relative overflow-hidden bg-[#070A10] border-2 border-[#38B6FF]/55 select-none touch-none ${
                kind === 'avatar'
                  ? 'w-48 h-48 sm:w-56 sm:h-56 rounded-full'
                  : 'w-full aspect-[2/1] rounded-2xl'
              } ${sourceUrl && !busy ? 'cursor-grab active:cursor-grabbing' : ''}`}
            >
              {previewUrl ? (
                <img
                  src={previewUrl}
                  alt={title}
                  draggable={false}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover pointer-events-none"
                  style={
                    sourceUrl
                      ? {
                          transform: `translate(${offsetX * 0.45}%, ${offsetY * 0.45}%) scale(${zoom})`,
                          transformOrigin: 'center center',
                        }
                      : undefined
                  }
                />
              ) : (
                <div className="w-full h-full flex flex-col items-center justify-center text-[#91A1B5] gap-2 p-4 text-center">
                  <ImageIcon className="w-8 h-8 text-[#38B6FF]/70" />
                  <span className="text-xs">No custom image uploaded yet</span>
                </div>
              )}

              {status === 'uploading' && (
                <div className="absolute inset-0 bg-[#070A10]/65 backdrop-blur-[2px] flex flex-col items-center justify-center gap-2 text-white">
                  <Loader2 className="w-7 h-7 text-[#38B6FF] animate-spin" />
                  <span className="text-[11px] font-semibold">Checking safety...</span>
                </div>
              )}

              <div className="absolute inset-0 pointer-events-none border border-white/15" />
            </div>

            {sourceUrl && (
              <p className="text-[11px] text-[#91A1B5] inline-flex items-center gap-1.5 text-center">
                <Move className="w-3.5 h-3.5 text-[#38B6FF] shrink-0" />
                <span>Drag photo to reposition · Adjust zoom slider below</span>
              </p>
            )}
          </div>

          {/* Crop Zoom Control */}
          {sourceUrl && (
            <div className="rounded-2xl bg-[#070A10] border border-[#24364A] p-3.5 space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="text-[#C7D0DA] inline-flex items-center gap-1.5 font-medium">
                  <ZoomIn className="w-3.5 h-3.5 text-[#38B6FF]" />
                  <span>Crop Zoom</span>
                </span>
                <span className="font-mono-num text-[#38B6FF] font-semibold">{zoom.toFixed(2)}×</span>
              </div>
              <input
                type="range"
                min={1}
                max={3}
                step={0.05}
                value={zoom}
                disabled={busy}
                onChange={(e) => {
                  setZoom(Number(e.target.value));
                  setPendingUploadId(null);
                }}
                className="w-full accent-[#087FFF] cursor-pointer h-6"
              />
              <div className="flex justify-end">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    setZoom(1.1);
                    setOffsetX(0);
                    setOffsetY(0);
                    setPendingUploadId(null);
                  }}
                  className="text-[11px] text-[#91A1B5] hover:text-white inline-flex items-center gap-1 cursor-pointer disabled:opacity-45"
                >
                  <RefreshCw className="w-3 h-3" />
                  <span>Reset crop</span>
                </button>
              </div>
            </div>
          )}

          {/* File Pickers (Gallery / Camera) */}
          <div className="grid grid-cols-2 gap-3">
            <input
              ref={fileInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              onChange={handleFilePick}
              className="hidden"
            />
            <input
              ref={cameraInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              capture="user"
              onChange={handleFilePick}
              className="hidden"
            />
            <button
              type="button"
              disabled={busy}
              onClick={() => fileInputRef.current?.click()}
              className="min-h-[44px] px-3.5 rounded-xl bg-[#111A28] hover:bg-[#162336] border border-[#24364A] hover:border-[#38B6FF]/60 text-xs font-semibold text-white inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-45"
            >
              <Upload className="w-4 h-4 text-[#38B6FF] shrink-0" />
              <span className="truncate">{sourceUrl ? 'Replace Photo' : 'Choose Photo'}</span>
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => cameraInputRef.current?.click()}
              className="min-h-[44px] px-3.5 rounded-xl bg-[#111A28] hover:bg-[#162336] border border-[#24364A] hover:border-[#38B6FF]/60 text-xs font-semibold text-white inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-45"
            >
              <Camera className="w-4 h-4 text-[#38B6FF] shrink-0" />
              <span className="truncate">Use Camera</span>
            </button>
          </div>

          {/* Safety Policy Notice */}
          <div className="flex items-start gap-2.5 text-[11px] text-[#91A1B5] rounded-xl bg-[#070A10]/70 border border-[#24364A]/70 p-3">
            <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
            <span>
              Every uploaded {kind === 'avatar' ? 'profile picture' : 'cover image'} must pass RIVO automated safety verification before going live. Your existing photo stays untouched until the new upload is approved.
            </span>
          </div>

          {/* Explicit Status Feedback Panels */}
          {status === 'uploading' && statusMessage && (
            <div className="p-3 rounded-xl bg-[#087FFF]/15 border border-[#087FFF]/40 text-xs text-[#D6E6FF] flex items-center gap-2.5">
              <Loader2 className="w-4 h-4 text-[#38B6FF] animate-spin shrink-0" />
              <span>{statusMessage}</span>
            </div>
          )}

          {status === 'success' && statusMessage && (
            <div className="p-3 rounded-xl bg-emerald-500/15 border border-emerald-500/40 text-xs text-emerald-200 flex items-center gap-2.5">
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
              <span>{statusMessage}</span>
            </div>
          )}

          {status === 'pending_retry' && statusMessage && (
            <div className="p-3.5 rounded-xl bg-amber-500/12 border border-amber-400/40 text-xs text-amber-100 space-y-2.5">
              <div className="flex items-start gap-2.5">
                <Clock className="w-4 h-4 text-amber-300 shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <p className="font-semibold text-amber-200">Pending Safety Verification</p>
                  <p className="text-amber-100/90 leading-relaxed">{statusMessage}</p>
                </div>
              </div>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleRetryPending()}
                className="w-full min-h-[40px] rounded-xl bg-amber-400/20 hover:bg-amber-400/30 border border-amber-400/50 text-amber-100 text-xs font-bold inline-flex items-center justify-center gap-2 cursor-pointer transition"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>
                  {retryCountdown > 0
                    ? `Retry Safety Check (ready now · suggested ${retryCountdown}s)`
                    : 'Retry Safety Check Now'}
                </span>
              </button>
            </div>
          )}

          {status === 'rejected' && statusMessage && (
            <div className="p-3.5 rounded-xl bg-red-500/12 border border-red-500/40 text-xs text-red-100 flex items-start gap-2.5">
              <ShieldAlert className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <p className="font-semibold text-red-200">Photo Rejected by Safety Policy</p>
                <p className="text-red-100/90 leading-relaxed">{statusMessage}</p>
              </div>
            </div>
          )}

          {status === 'error' && statusMessage && (
            <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/35 text-xs text-red-200 flex items-start gap-2.5">
              <AlertTriangle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
              <span>{statusMessage}</span>
            </div>
          )}
        </div>

        {/* Sticky Action Footer */}
        <div className="px-4 sm:px-5 py-3.5 border-t border-[#24364A] bg-[#0B1220] flex items-center justify-between gap-2.5 shrink-0">
          {hasCustomAsset || Boolean(currentUrl) ? (
            <button
              type="button"
              disabled={busy || removing}
              onClick={() => void handleRemoveImage()}
              className="min-h-[44px] px-3.5 rounded-xl bg-red-500/10 hover:bg-red-500/20 border border-red-500/35 text-xs font-semibold text-red-200 inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-45 whitespace-nowrap shrink-0"
            >
              <Trash2 className="w-4 h-4" />
              <span>{removing ? 'Removing...' : 'Remove'}</span>
            </button>
          ) : (
            <span />
          )}

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              disabled={busy || removing}
              className="min-h-[44px] px-3.5 sm:px-4 rounded-xl bg-[#070A10] border border-[#24364A] text-xs font-semibold text-[#C7D0DA] hover:text-white cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-45"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={!sourceUrl || busy || removing}
              onClick={() =>
                void (status === 'pending_retry' && pendingUploadId
                  ? handleRetryPending()
                  : handleSaveCropped())
              }
              className="min-h-[44px] px-4 sm:px-5 rounded-xl rivo-electric-gradient text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-45 whitespace-nowrap shrink-0"
            >
              {status === 'uploading' ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : status === 'pending_retry' ? (
                <RefreshCw className="w-4 h-4" />
              ) : (
                <Check className="w-4 h-4" />
              )}
              <span>
                {status === 'uploading'
                  ? 'Verifying...'
                  : status === 'pending_retry'
                    ? 'Retry Save'
                    : 'Save Photo'}
              </span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
