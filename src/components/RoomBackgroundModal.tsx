import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  Check,
  Clock,
  Crown,
  Flag,
  Image as ImageIcon,
  Lock,
  Move,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
  X,
  ZoomIn,
} from 'lucide-react';
import { apiRequest } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { ROOM_BACKGROUND_PRESETS } from './LuxuryRoomBackdrop';
import { formatShopTimeLeft, getShopWallpaperById } from '../config/shopCatalog';
import type {
  OwnedShopWallpaperRecord,
  RoomBackgroundPreset,
  RoomRole,
  VoiceRoom,
} from '../types/rivo';

/**
 * Optimizes an uploaded File on the client for fast Android rendering:
 * - Preserves original aspect ratio (never stretches or distorts)
 * - Caps max dimension at 1440px
 * - Encodes compressed WebP (or JPEG fallback) <= ~400 KB typical
 */
async function optimizeImageFileForAndroid(file: File): Promise<string> {
  if (!file.type.startsWith('image/')) {
    throw new Error('Please choose a valid image file (JPG, PNG, or WebP).');
  }
  if (file.size > 18 * 1024 * 1024) {
    throw new Error('Selected photo is too large (max 18 MB before optimization).');
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Could not decode the selected image.'));
      el.src = objectUrl;
    });

    const maxSide = 1440;
    let width = img.naturalWidth || img.width;
    let height = img.naturalHeight || img.height;
    if (width < 64 || height < 64) {
      throw new Error('Image resolution is too small. Please choose an image at least 64×64 pixels.');
    }

    const scale = Math.min(1, maxSide / Math.max(width, height));
    width = Math.max(64, Math.round(width * scale));
    height = Math.max(64, Math.round(height * scale));

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas image optimization is unavailable in this browser.');
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, 0, 0, width, height);

    // Prefer WebP for Android efficiency, gracefully fall back to JPEG if unsupported
    let dataUrl = canvas.toDataURL('image/webp', 0.84);
    if (!dataUrl.startsWith('data:image/webp')) {
      dataUrl = canvas.toDataURL('image/jpeg', 0.85);
    }

    // If still larger than ~2.2MB base64 (~1.65MB binary), reduce quality slightly
    if (dataUrl.length > 2_800_000) {
      dataUrl = canvas.toDataURL('image/jpeg', 0.74);
    }

    return dataUrl;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

const REPORT_REASONS = [
  'Nudity or pornography',
  'Sexually explicit or suggestive content',
  'Dangerous or illegal content',
  'Graphic violence or hate symbols',
  'Other safety violation',
];

export function RoomBackgroundModal({
  room,
  myRole,
  onClose,
  onRoomUpdated,
  onOpenLevelProgress,
}: {
  room: VoiceRoom;
  myRole: RoomRole;
  onClose: () => void;
  onRoomUpdated: (updated: VoiceRoom) => void;
  onOpenLevelProgress?: () => void;
}) {
  const { rivoUser, adminRole } = useAuth();
  const bg = room.background;
  const isAdvanced = room.roomType === 'ADVANCED';
  const isLevel10 = isAdvanced && room.roomLevel >= 10;
  const isOwner = Boolean(rivoUser && room.ownerUid === rivoUser.uid);
  const isRoomLeadership = myRole === 'OWNER' || myRole === 'CO_OWNER' || myRole === 'ADMIN';
  const canSelectPresets = isAdvanced ? isRoomLeadership : isOwner;
  const leadershipDelegated = Boolean(bg?.allowLeadershipManageCustom);
  const canManageCustom =
    isLevel10 && (isOwner || (leadershipDelegated && (myRole === 'CO_OWNER' || myRole === 'ADMIN')));
  const isPlatformModerator = Boolean(
    adminRole === 'SUPER_ADMIN' || adminRole === 'ADMIN' || adminRole === 'MODERATOR'
  );
  const canManageCover =
    isOwner || (isAdvanced && leadershipDelegated && (myRole === 'CO_OWNER' || myRole === 'ADMIN'));

  const [appearanceTab, setAppearanceTab] = useState<'BACKGROUND' | 'COVER'>('BACKGROUND');

  // Background Editor state (works for both newly picked local image and existing saved custom image)
  const [stagedImageDataUrl, setStagedImageDataUrl] = useState<string | null>(null);
  const [cropX, setCropX] = useState<number>(bg?.cropPositionX ?? 50);
  const [cropY, setCropY] = useState<number>(bg?.cropPositionY ?? 50);
  const [cropZoom, setCropZoom] = useState<number>(bg?.cropZoom ?? 1);

  // Room Cover Editor state
  const [stagedCoverDataUrl, setStagedCoverDataUrl] = useState<string | null>(null);
  const [coverCropX, setCoverCropX] = useState<number>(room.coverCropX ?? 50);
  const [coverCropY, setCoverCropY] = useState<number>(room.coverCropY ?? 50);
  const [coverCropZoom, setCoverCropZoom] = useState<number>(room.coverCropZoom ?? 1);
  const coverInputRef = useRef<HTMLInputElement | null>(null);
  const coverDragRef = useRef<{
    active: boolean;
    startClientX: number;
    startClientY: number;
    startCropX: number;
    startCropY: number;
  }>({ active: false, startClientX: 0, startClientY: 0, startCropX: 50, startCropY: 50 });

  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Owned Shop Wallpapers (Room Owner items)
  const [ownedWallpapers, setOwnedWallpapers] = useState<
    (OwnedShopWallpaperRecord & { isActive?: boolean })[]
  >([]);
  const [loadingWallpapers, setLoadingWallpapers] = useState(false);

  // Report sub-panel state
  const [showReportForm, setShowReportForm] = useState(false);
  const [reportReason, setReportReason] = useState(REPORT_REASONS[0]);
  const [reportDetails, setReportDetails] = useState('');

  const galleryInputRef = useRef<HTMLInputElement | null>(null);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const dragStateRef = useRef<{
    active: boolean;
    startClientX: number;
    startClientY: number;
    startCropX: number;
    startCropY: number;
  }>({ active: false, startClientX: 0, startClientY: 0, startCropX: 50, startCropY: 50 });

  useEffect(() => {
    if (!stagedImageDataUrl) {
      setCropX(bg?.cropPositionX ?? 50);
      setCropY(bg?.cropPositionY ?? 50);
      setCropZoom(bg?.cropZoom ?? 1);
    }
  }, [bg?.cropPositionX, bg?.cropPositionY, bg?.cropZoom, stagedImageDataUrl]);

  useEffect(() => {
    if (!stagedCoverDataUrl) {
      setCoverCropX(room.coverCropX ?? 50);
      setCoverCropY(room.coverCropY ?? 50);
      setCoverCropZoom(room.coverCropZoom ?? 1);
    }
  }, [room.coverCropX, room.coverCropY, room.coverCropZoom, stagedCoverDataUrl]);

  useEffect(() => {
    if (!isOwner || !rivoUser?.uid) return;
    let cancelled = false;
    setLoadingWallpapers(true);
    apiRequest<{
      ownedWallpapers: (OwnedShopWallpaperRecord & { isActive?: boolean })[];
    }>('/api/shop/wallpapers/catalog', { suppressDebugLogOn404: true })
      .then((res) => {
        if (cancelled) return;
        const active = (res.ownedWallpapers || []).filter(
          (w) =>
            w.isActive !== false &&
            Number.isFinite(new Date(w.expiresAt).getTime()) &&
            new Date(w.expiresAt).getTime() > Date.now()
        );
        setOwnedWallpapers(active);
      })
      .catch(() => {
        // Non-blocking
      })
      .finally(() => {
        if (!cancelled) setLoadingWallpapers(false);
      });
    return () => {
      cancelled = true;
    };
  }, [isOwner, rivoUser?.uid]);

  const activePreviewUrl = stagedImageDataUrl || bg?.customAssetUrl || null;
  const hasSavedCustom = Boolean(bg?.customAssetUrl && bg?.customAssetId);
  const activeCoverPreviewUrl = stagedCoverDataUrl || room.coverImage;
  const hasSavedCustomCover = Boolean(room.coverAssetId);

  const handleCoverFilePicked = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setError(null);
    setNotice(null);
    setBusyAction('cover:prepare');
    try {
      const optimized = await optimizeImageFileForAndroid(file);
      setStagedCoverDataUrl(optimized);
      setCoverCropX(50);
      setCoverCropY(50);
      setCoverCropZoom(1);
    } catch (err: any) {
      setError(err.message || 'Could not prepare room cover image.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleSaveCustomCover = async () => {
    if (!canManageCover) return;
    setError(null);
    setNotice(null);
    if (stagedCoverDataUrl) {
      setBusyAction('cover:upload');
      try {
        const res = await apiRequest<{ room: VoiceRoom }>(`/api/rooms/${room.id}/cover/custom`, {
          method: 'POST',
          body: {
            imageDataUrl: stagedCoverDataUrl,
            cropPositionX: coverCropX,
            cropPositionY: coverCropY,
            cropZoom: coverCropZoom,
          },
        });
        setStagedCoverDataUrl(null);
        onRoomUpdated(res.room);
        setNotice('Custom room cover passed safety moderation and is now live across all room cards.');
      } catch (err: any) {
        setError(err.message || 'Could not upload room cover image.');
      } finally {
        setBusyAction(null);
      }
      return;
    }

    setBusyAction('cover:framing');
    try {
      const res = await apiRequest<{ room: VoiceRoom }>(`/api/rooms/${room.id}/cover/framing`, {
        method: 'PATCH',
        body: {
          cropPositionX: coverCropX,
          cropPositionY: coverCropY,
          cropZoom: coverCropZoom,
        },
      });
      onRoomUpdated(res.room);
      setNotice('Room cover framing saved.');
    } catch (err: any) {
      setError(err.message || 'Could not update room cover framing.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleResetCustomCover = async () => {
    if (!canManageCover && !isPlatformModerator) return;
    setError(null);
    setNotice(null);
    setBusyAction('cover:remove');
    try {
      const res = await apiRequest<{ room: VoiceRoom }>(`/api/rooms/${room.id}/cover/custom`, {
        method: 'DELETE',
      });
      setStagedCoverDataUrl(null);
      onRoomUpdated(res.room);
      setNotice('Room cover image reset to default.');
    } catch (err: any) {
      setError(err.message || 'Could not reset room cover image.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleSelectPreset = async (preset: RoomBackgroundPreset) => {
    if (!canSelectPresets) return;
    setError(null);
    setNotice(null);
    setBusyAction(`preset:${preset}`);
    try {
      const res = await apiRequest<{ room: VoiceRoom }>(`/api/rooms/${room.id}/background/preset`, {
        method: 'POST',
        body: { preset },
      });
      setStagedImageDataUrl(null);
      onRoomUpdated(res.room);
      setNotice('Room background theme updated for all participants.');
    } catch (err: any) {
      setError(err.message || 'Unable to update room theme.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleSelectShopWallpaper = async (wallpaperId: string) => {
    if (!isOwner) return;
    setError(null);
    setNotice(null);
    setBusyAction(`wallpaper:${wallpaperId}`);
    try {
      const res = await apiRequest<{ room: VoiceRoom }>(
        `/api/rooms/${room.id}/background/wallpaper`,
        {
          method: 'POST',
          body: { wallpaperId },
        }
      );
      setStagedImageDataUrl(null);
      onRoomUpdated(res.room);
      setNotice('Shop wallpaper applied! Everyone in the room sees it live.');
    } catch (err: any) {
      setError(err.message || 'Unable to apply room wallpaper.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleFilePicked = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setError(null);
    setNotice(null);
    setBusyAction('optimize');
    try {
      const optimizedDataUrl = await optimizeImageFileForAndroid(file);
      setStagedImageDataUrl(optimizedDataUrl);
      setCropX(50);
      setCropY(50);
      setCropZoom(1);
    } catch (err: any) {
      setError(err.message || 'Could not prepare image.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleSaveCustomUpload = async () => {
    if (!canManageCustom) return;
    setError(null);
    setNotice(null);

    if (stagedImageDataUrl) {
      setBusyAction('upload');
      try {
        const res = await apiRequest<{ room: VoiceRoom; moderation?: { reason?: string } }>(
          `/api/rooms/${room.id}/background/custom`,
          {
            method: 'POST',
            body: {
              imageDataUrl: stagedImageDataUrl,
              cropPositionX: cropX,
              cropPositionY: cropY,
              cropZoom,
            },
          }
        );
        setStagedImageDataUrl(null);
        onRoomUpdated(res.room);
        setNotice('Safety check passed! Custom Level 10 background saved and synced to all participants.');
      } catch (err: any) {
        setError(err.message || 'Upload blocked or failed.');
      } finally {
        setBusyAction(null);
      }
      return;
    }

    if (hasSavedCustom) {
      setBusyAction('framing');
      try {
        const res = await apiRequest<{ room: VoiceRoom }>(`/api/rooms/${room.id}/background/framing`, {
          method: 'PATCH',
          body: {
            cropPositionX: cropX,
            cropPositionY: cropY,
            cropZoom,
          },
        });
        onRoomUpdated(res.room);
        setNotice('Custom background position & zoom saved for everyone in the room.');
      } catch (err: any) {
        setError(err.message || 'Could not save framing.');
      } finally {
        setBusyAction(null);
      }
    }
  };

  const handleRemoveCustom = async () => {
    setError(null);
    setNotice(null);
    setBusyAction('remove');
    try {
      const res = await apiRequest<{ room: VoiceRoom }>(`/api/rooms/${room.id}/background/custom`, {
        method: 'DELETE',
        body: isPlatformModerator && !canManageCustom ? { reason: 'Removed by platform safety moderation' } : {},
      });
      setStagedImageDataUrl(null);
      onRoomUpdated(res.room);
      setNotice('Custom background removed and restored to preset theme.');
    } catch (err: any) {
      setError(err.message || 'Unable to remove custom background.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleToggleDelegation = async () => {
    if (!isOwner || !isLevel10) return;
    setError(null);
    setNotice(null);
    setBusyAction('auth');
    try {
      const res = await apiRequest<{ room: VoiceRoom }>(
        `/api/rooms/${room.id}/background/authorization`,
        {
          method: 'POST',
          body: { allowLeadershipManageCustom: !leadershipDelegated },
        }
      );
      onRoomUpdated(res.room);
      setNotice(
        !leadershipDelegated
          ? 'Admins & Co-Owners are now authorized to manage the custom background.'
          : 'Custom background management is now restricted to Room Owner only.'
      );
    } catch (err: any) {
      setError(err.message || 'Unable to update authorization setting.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleSubmitReport = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setBusyAction('report');
    try {
      await apiRequest(`/api/rooms/${room.id}/background/report`, {
        method: 'POST',
        body: { reason: reportReason, details: reportDetails.trim() },
      });
      setShowReportForm(false);
      setReportDetails('');
      setNotice('Report submitted to RIVO Safety Moderation.');
    } catch (err: any) {
      setError(err.message || 'Could not submit report.');
    } finally {
      setBusyAction(null);
    }
  };

  // Drag-to-reposition handlers for touch & mouse
  const onPointerDownPreview = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!canManageCustom || !activePreviewUrl) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    dragStateRef.current = {
      active: true,
      startClientX: e.clientX,
      startClientY: e.clientY,
      startCropX: cropX,
      startCropY: cropY,
    };
  };

  const onPointerMovePreview = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragStateRef.current.active) return;
    const dx = e.clientX - dragStateRef.current.startClientX;
    const dy = e.clientY - dragStateRef.current.startClientY;
    // Dragging right moves image right -> shifts focal point left (smaller X%)
    const sensitivity = 0.42 / Math.max(1, cropZoom * 0.7);
    const nextX = Math.max(0, Math.min(100, dragStateRef.current.startCropX - dx * sensitivity));
    const nextY = Math.max(0, Math.min(100, dragStateRef.current.startCropY - dy * sensitivity));
    setCropX(Math.round(nextX * 10) / 10);
    setCropY(Math.round(nextY * 10) / 10);
  };

  const onPointerUpPreview = () => {
    dragStateRef.current.active = false;
  };

  return (
    <div
      className="fixed inset-0 z-[70] bg-black/75 backdrop-blur-md flex items-end sm:items-center justify-center p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Room Background Settings"
    >
      <div className="w-full sm:max-w-xl max-h-[92vh] rounded-t-3xl sm:rounded-3xl bg-[#0B101A] border border-[#24364A] shadow-2xl flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-5 py-4 border-b border-[#24364A] space-y-3 shrink-0 bg-[#111A28]/80">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-[#087FFF] to-[#38B6FF] flex items-center justify-center shrink-0">
                <ImageIcon className="w-5 h-5 text-white" />
              </div>
              <div className="min-w-0">
                <h2 className="text-base font-bold text-white truncate">Room Appearance</h2>
                <p className="text-xs text-[#91A1B5] truncate">
                  {isAdvanced
                    ? `Advanced Room Level ${room.roomLevel} · Syncs live to all participants`
                    : 'Customize room cover image & background theme'}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close room appearance settings"
              className="min-h-[40px] min-w-[40px] rounded-xl bg-[#111A28] border border-[#24364A] text-[#C7D0DA] hover:text-white flex items-center justify-center cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Two clean tabs: Room Background & Room Cover Image */}
          <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-[#070A10] border border-[#24364A]">
            <button
              type="button"
              onClick={() => {
                setError(null);
                setNotice(null);
                setAppearanceTab('BACKGROUND');
              }}
              className={`min-h-[36px] rounded-lg text-xs font-semibold transition cursor-pointer ${
                appearanceTab === 'BACKGROUND'
                  ? 'bg-[#087FFF] text-white shadow'
                  : 'text-[#C7D0DA] hover:text-white'
              }`}
            >
              Room Background
            </button>
            <button
              type="button"
              onClick={() => {
                setError(null);
                setNotice(null);
                setAppearanceTab('COVER');
              }}
              className={`min-h-[36px] rounded-lg text-xs font-semibold transition cursor-pointer ${
                appearanceTab === 'COVER'
                  ? 'bg-[#087FFF] text-white shadow'
                  : 'text-[#C7D0DA] hover:text-white'
              }`}
            >
              Room Cover Image
            </button>
          </div>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {error && (
            <div className="rounded-xl bg-red-500/12 border border-red-500/40 p-3.5 text-xs text-red-200 flex items-start gap-2.5">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-red-400" />
              <span>{error}</span>
            </div>
          )}

          {notice && (
            <div className="rounded-xl bg-emerald-500/12 border border-emerald-500/40 p-3.5 text-xs text-emerald-200 flex items-start gap-2.5">
              <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5 text-emerald-400" />
              <span>{notice}</span>
            </div>
          )}

          {appearanceTab === 'COVER' ? (
            <section className="space-y-4">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold text-white">Custom Room Cover Image</h3>
                  <p className="text-[11px] text-[#91A1B5]">
                    Displayed in Voice Rooms lobby, search results, and Mini Voice Player.
                  </p>
                </div>
                {!canManageCover && (
                  <span className="text-[11px] text-[#91A1B5]">Owner only</span>
                )}
              </div>

              {/* Interactive Cover Preview with Drag-to-Reposition & Zoom */}
              <div
                onPointerDown={(e) => {
                  if (!canManageCover) return;
                  e.currentTarget.setPointerCapture(e.pointerId);
                  coverDragRef.current = {
                    active: true,
                    startClientX: e.clientX,
                    startClientY: e.clientY,
                    startCropX: coverCropX,
                    startCropY: coverCropY,
                  };
                }}
                onPointerMove={(e) => {
                  if (!coverDragRef.current.active) return;
                  const dx = e.clientX - coverDragRef.current.startClientX;
                  const dy = e.clientY - coverDragRef.current.startClientY;
                  const sensitivity = 0.42 / Math.max(1, coverCropZoom * 0.7);
                  setCoverCropX(
                    Math.round(
                      Math.max(0, Math.min(100, coverDragRef.current.startCropX - dx * sensitivity)) *
                        10
                    ) / 10
                  );
                  setCoverCropY(
                    Math.round(
                      Math.max(0, Math.min(100, coverDragRef.current.startCropY - dy * sensitivity)) *
                        10
                    ) / 10
                  );
                }}
                onPointerUp={() => {
                  coverDragRef.current.active = false;
                }}
                className={`relative aspect-[16/9] w-full rounded-2xl overflow-hidden border border-[#24364A] bg-[#070A10] select-none ${
                  canManageCover ? 'cursor-grab active:cursor-grabbing' : ''
                }`}
              >
                <img
                  src={activeCoverPreviewUrl}
                  alt="Room cover preview"
                  draggable={false}
                  className="w-full h-full object-cover pointer-events-none"
                  style={{
                    objectPosition: `${coverCropX}% ${coverCropY}%`,
                    transform: `scale(${coverCropZoom})`,
                    transformOrigin: `${coverCropX}% ${coverCropY}%`,
                  }}
                />
                <div className="absolute inset-0 bg-gradient-to-t from-[#070A10]/85 via-transparent to-transparent pointer-events-none" />
                <div className="absolute top-3 left-3 px-2.5 py-1 rounded-lg bg-[#070A10]/80 border border-[#24364A] text-[10px] font-semibold text-[#C7D0DA] inline-flex items-center gap-1.5">
                  <Move className="w-3 h-3 text-[#38B6FF]" />
                  <span>{canManageCover ? 'Drag to reposition' : 'Current room cover'}</span>
                </div>
                <div className="absolute bottom-3 left-3 right-3">
                  <p className="font-display text-sm font-bold text-white truncate">{room.title}</p>
                  <p className="text-[11px] font-mono-num text-[#C7D0DA]">
                    {room.permanentRoomId || `#${room.roomCode}`} · {room.category}
                  </p>
                </div>
              </div>

              {canManageCover && (
                <>
                  <div className="space-y-2 rounded-xl bg-[#111A28] border border-[#24364A] p-3.5">
                    <div className="flex items-center justify-between text-xs text-[#C7D0DA]">
                      <span className="inline-flex items-center gap-1.5">
                        <ZoomIn className="w-3.5 h-3.5 text-[#38B6FF]" />
                        Zoom & Framing
                      </span>
                      <span className="font-mono-num text-[#38B6FF]">{coverCropZoom.toFixed(2)}×</span>
                    </div>
                    <input
                      type="range"
                      min={1}
                      max={2.2}
                      step={0.05}
                      value={coverCropZoom}
                      onChange={(e) => setCoverCropZoom(Number(e.target.value))}
                      className="w-full accent-[#087FFF]"
                    />
                  </div>

                  <input
                    ref={coverInputRef}
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    onChange={handleCoverFilePicked}
                    className="hidden"
                  />

                  <div className="grid sm:grid-cols-2 gap-2.5">
                    <button
                      type="button"
                      disabled={Boolean(busyAction)}
                      onClick={() => coverInputRef.current?.click()}
                      className="min-h-[44px] px-4 rounded-xl bg-[#111A28] hover:bg-[#17253B] border border-[#38B6FF]/55 text-xs font-semibold text-white inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                    >
                      <Upload className="w-4 h-4 text-[#38B6FF]" />
                      <span>{hasSavedCustomCover || stagedCoverDataUrl ? 'Replace Image' : 'Upload Room Cover'}</span>
                    </button>

                    <button
                      type="button"
                      disabled={Boolean(busyAction)}
                      onClick={() => void handleSaveCustomCover()}
                      className="min-h-[44px] px-4 rounded-xl rivo-electric-gradient hover:brightness-110 text-xs font-bold text-white inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                    >
                      {busyAction === 'cover:upload' || busyAction === 'cover:framing' ? (
                        <>
                          <RefreshCw className="w-4 h-4 animate-spin" />
                          <span>Moderating & Saving...</span>
                        </>
                      ) : (
                        <>
                          <Check className="w-4 h-4" />
                          <span>{stagedCoverDataUrl ? 'Save Custom Cover' : 'Save Framing'}</span>
                        </>
                      )}
                    </button>
                  </div>

                  {(hasSavedCustomCover || stagedCoverDataUrl) && (
                    <div className="flex items-center justify-between gap-2 pt-1">
                      {stagedCoverDataUrl && (
                        <button
                          type="button"
                          onClick={() => setStagedCoverDataUrl(null)}
                          className="text-xs text-[#91A1B5] hover:text-white cursor-pointer"
                        >
                          Cancel new image
                        </button>
                      )}
                      {hasSavedCustomCover && (
                        <button
                          type="button"
                          disabled={Boolean(busyAction)}
                          onClick={() => void handleResetCustomCover()}
                          className="ml-auto text-xs font-semibold text-red-300 hover:text-red-200 inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>Remove & Reset to Default</span>
                        </button>
                      )}
                    </div>
                  )}

                  <p className="text-[11px] text-[#91A1B5] leading-relaxed">
                    Every uploaded cover image is scanned by RIVO automated safety moderation before saving. Inappropriate, adult, or abusive imagery is automatically rejected.
                  </p>
                </>
              )}
            </section>
          ) : (
            <>
          {/* SECTION 0: PURCHASED SHOP WALLPAPERS (ROOM OWNER) */}
          {(isOwner || bg?.mode === 'SHOP_WALLPAPER') && (
            <section className="rounded-2xl bg-[#111A28] border border-[#24364A] p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold text-white flex items-center gap-1.5">
                    <Sparkles className="w-4 h-4 text-[#F5C451]" />
                    <span>Purchased Room Wallpapers</span>
                  </h3>
                  <p className="text-[11px] text-[#91A1B5]">
                    {isOwner
                      ? 'Apply any active Shop wallpaper to this room. Automatically reverts to your previous theme when expired.'
                      : 'Active Shop wallpaper chosen by the Room Owner.'}
                  </p>
                </div>
                {bg?.mode === 'SHOP_WALLPAPER' && bg.shopWallpaperExpiresAt && (
                  <span className="shrink-0 inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-[#070A10] border border-[#F5C451]/45 text-[10px] font-mono-num text-[#FCE3A1]">
                    <Clock className="w-3 h-3 text-[#F5C451]" />
                    {formatShopTimeLeft(bg.shopWallpaperExpiresAt)}
                  </span>
                )}
              </div>

              {isOwner ? (
                loadingWallpapers ? (
                  <p className="text-xs text-[#91A1B5]">Loading your owned wallpapers...</p>
                ) : ownedWallpapers.length === 0 ? (
                  <div className="rounded-xl bg-[#070A10]/80 border border-[#24364A] p-3 text-xs text-[#91A1B5]">
                    You have no active Shop wallpapers yet. Buy wallpapers from{' '}
                    <strong className="text-white">Shop → Backgrounds</strong> (3 days) to apply them here.
                  </div>
                ) : (
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                    {ownedWallpapers.map((item) => {
                      const cfg = getShopWallpaperById(item.wallpaperId);
                      const imageUrl = cfg?.image || `/assets/wallpapers/${item.wallpaperId}.webp`;
                      const name = cfg?.name || item.wallpaperId;
                      const isApplied =
                        bg?.mode === 'SHOP_WALLPAPER' && bg.shopWallpaperId === item.wallpaperId;
                      const isBusy = busyAction === `wallpaper:${item.wallpaperId}`;

                      return (
                        <button
                          key={item.wallpaperId}
                          type="button"
                          disabled={Boolean(busyAction)}
                          onClick={() => void handleSelectShopWallpaper(item.wallpaperId)}
                          className={`group text-left rounded-2xl overflow-hidden border transition-all flex flex-col cursor-pointer ${
                            isApplied
                              ? 'border-[#F5C451] ring-2 ring-[#F5C451]/40 bg-[#1B1810]'
                              : 'border-[#24364A] bg-[#0B101A] hover:border-[#38B6FF]/60'
                          }`}
                        >
                          <div className="relative h-24 w-full bg-[#070A10] overflow-hidden">
                            <img
                              src={imageUrl}
                              alt={name}
                              loading="lazy"
                              className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-200"
                            />
                            <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-transparent to-black/25" />
                            {isApplied && (
                              <span className="absolute top-2 right-2 w-6 h-6 rounded-full bg-[#F5C451] text-[#070A10] flex items-center justify-center shadow">
                                <Check className="w-3.5 h-3.5" />
                              </span>
                            )}
                            {isBusy && (
                              <span className="absolute inset-0 bg-black/55 flex items-center justify-center">
                                <RefreshCw className="w-4 h-4 text-[#F5C451] animate-spin" />
                              </span>
                            )}
                            <span className="absolute bottom-1.5 left-1.5 inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-black/65 text-[9px] font-mono-num text-emerald-300">
                              <Clock className="w-2.5 h-2.5" />
                              {formatShopTimeLeft(item.expiresAt)}
                            </span>
                          </div>
                          <div className="p-2 space-y-0.5">
                            <p className="text-xs font-semibold text-white truncate">{name}</p>
                            <p className="text-[10px] text-[#91A1B5]">
                              {isApplied ? 'Active in room' : 'Tap to apply'}
                            </p>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )
              ) : bg?.mode === 'SHOP_WALLPAPER' && bg.shopWallpaperUrl ? (
                <div className="flex items-center gap-3 rounded-xl bg-[#070A10]/80 border border-[#24364A] p-2.5">
                  <img
                    src={bg.shopWallpaperUrl}
                    alt={bg.shopWallpaperName || 'Room wallpaper'}
                    className="w-12 h-16 rounded-lg object-cover shrink-0 border border-[#24364A]"
                  />
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-white truncate">
                      {bg.shopWallpaperName || 'Shop Room Wallpaper'}
                    </p>
                    <p className="text-[11px] text-[#91A1B5]">
                      Applied by Room Owner · Visible to all participants
                    </p>
                  </div>
                </div>
              ) : null}
            </section>
          )}

          {/* SECTION 1: PREDEFINED ROOM BACKGROUNDS (LEVELS 1-10) */}
          <section className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-white">Predefined Room Themes</h3>
                <p className="text-[11px] text-[#91A1B5]">
                  Free default themes for Room Levels 1–10 · Instant sync
                </p>
              </div>
              {!canSelectPresets && (
                <span className="text-[11px] text-[#91A1B5]">View only</span>
              )}
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 sm:gap-3">
              {ROOM_BACKGROUND_PRESETS.map((theme) => {
                const isSelected =
                  (bg?.mode || 'PRESET') === 'PRESET' &&
                  (bg?.preset || 'NEON_NIGHT_LOUNGE') === theme.id;
                const isBusy = busyAction === `preset:${theme.id}`;

                return (
                  <button
                    key={theme.id}
                    type="button"
                    disabled={!canSelectPresets || Boolean(busyAction)}
                    onClick={() => handleSelectPreset(theme.id)}
                    className={`group text-left rounded-2xl overflow-hidden border transition-all flex flex-col ${
                      isSelected
                        ? 'border-[#38B6FF] ring-2 ring-[#087FFF]/40 bg-[#142033]'
                        : 'border-[#24364A] bg-[#111A28] hover:border-[#38B6FF]/50'
                    } ${canSelectPresets ? 'cursor-pointer' : 'cursor-default opacity-85'}`}
                  >
                    <div
                      className="relative h-20 sm:h-24 w-full"
                      style={{ background: theme.previewGradient }}
                    >
                      <span
                        className="absolute bottom-2 left-2 w-2.5 h-2.5 rounded-full"
                        style={{ backgroundColor: theme.accentHex }}
                      />
                      {isSelected && (
                        <span className="absolute top-2 right-2 w-6 h-6 rounded-full bg-[#087FFF] text-white flex items-center justify-center shadow">
                          <Check className="w-3.5 h-3.5" />
                        </span>
                      )}
                      {isBusy && (
                        <span className="absolute inset-0 bg-black/50 flex items-center justify-center">
                          <RefreshCw className="w-4 h-4 text-[#38B6FF] animate-spin" />
                        </span>
                      )}
                    </div>
                    <div className="p-2.5 space-y-0.5">
                      <p className="text-xs font-semibold text-white truncate">{theme.name}</p>
                      <p className="text-[10px] text-[#91A1B5] line-clamp-2 leading-snug">
                        {theme.subtitle}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
          </section>

          {/* SECTION 2: LEVEL 10 EXCLUSIVE CUSTOM BACKGROUND */}
          <section className="rounded-2xl bg-[#111A28] border border-[#24364A] p-4 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-2.5 min-w-0">
                <div
                  className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                    isLevel10
                      ? 'bg-gradient-to-br from-[#F4C96B] to-[#C88D2A] text-[#120D05]'
                      : 'bg-[#0B101A] border border-[#24364A] text-[#91A1B5]'
                  }`}
                >
                  {isLevel10 ? <Crown className="w-4 h-4" /> : <Lock className="w-4 h-4" />}
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <h3 className="text-sm font-bold text-white">Custom Background</h3>
                    <span
                      className={`text-[10px] font-bold px-2 py-0.5 rounded-md ${
                        isLevel10
                          ? 'bg-[#F4C96B]/20 text-[#FCE3A1] border border-[#F4C96B]/40'
                          : 'bg-[#0B101A] text-[#91A1B5] border border-[#24364A]'
                      }`}
                    >
                      LEVEL 10 EXCLUSIVE
                    </span>
                  </div>
                  <p className="text-xs text-[#91A1B5] mt-0.5">
                    {isLevel10
                      ? 'Upload, crop, reposition, and sync a verified custom background for your permanent lounge.'
                      : 'Unlocked exclusively at Advanced Room Level 10. Levels 1–9 use predefined luxury themes.'}
                  </p>
                </div>
              </div>
            </div>

            {!isLevel10 ? (
              <div className="rounded-xl bg-[#070A10]/80 border border-[#24364A] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="space-y-1">
                  <p className="text-xs font-semibold text-white">
                    {isAdvanced
                      ? `Current Room Level: Lv.${room.roomLevel} (Lv.10+ required)`
                      : 'Requires a Permanent Advanced Room (Level 10+)'}
                  </p>
                  <p className="text-[11px] text-[#91A1B5]">
                    Custom image uploads unlock at Advanced Room Level 10+. Send gifts or spend time in voice rooms to level up.
                  </p>
                </div>
                {onOpenLevelProgress && (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenLevelProgress();
                    }}
                    className="min-h-[38px] px-3.5 py-2 rounded-xl rivo-electric-gradient text-xs font-semibold text-white whitespace-nowrap cursor-pointer shrink-0"
                  >
                    View Level Progress
                  </button>
                )}
              </div>
            ) : (
              <div className="space-y-4">
                {/* Verified Level 10 Owner Permission Toggle */}
                {isOwner && (
                  <div className="rounded-xl bg-[#070A10]/80 border border-[#24364A] p-3.5 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-white">
                        Authorize Admins & Co-Owners
                      </p>
                      <p className="text-[11px] text-[#91A1B5] mt-0.5">
                        By default only you (Level 10 Owner) can upload or replace the custom background.
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={busyAction === 'auth'}
                      onClick={handleToggleDelegation}
                      className={`min-h-[34px] px-3 rounded-lg text-[11px] font-bold transition-colors cursor-pointer shrink-0 ${
                        leadershipDelegated
                          ? 'bg-[#087FFF] text-white'
                          : 'bg-[#111A28] border border-[#24364A] text-[#C7D0DA]'
                      }`}
                    >
                      {leadershipDelegated ? 'AUTHORIZED' : 'OWNER ONLY'}
                    </button>
                  </div>
                )}

                {!canManageCustom ? (
                  <div className="rounded-xl bg-[#070A10]/80 border border-[#24364A] p-4 text-xs text-[#C7D0DA] flex items-start gap-2.5">
                    <Lock className="w-4 h-4 text-[#38B6FF] shrink-0 mt-0.5" />
                    <span>
                      Only the verified Level 10 Room Owner can upload, crop, replace, or remove the custom background
                      {isRoomLeadership ? ' unless explicitly authorized by the owner.' : '.'}
                    </span>
                  </div>
                ) : (
                  <>
                    {/* Hidden Gallery & Camera File Inputs */}
                    <input
                      ref={galleryInputRef}
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      onChange={handleFilePicked}
                      className="hidden"
                    />
                    <input
                      ref={cameraInputRef}
                      type="file"
                      accept="image/*"
                      capture="environment"
                      onChange={handleFilePicked}
                      className="hidden"
                    />

                    {/* Upload Buttons: Gallery & Camera */}
                    <div className="grid grid-cols-2 gap-2.5">
                      <button
                        type="button"
                        disabled={Boolean(busyAction)}
                        onClick={() => galleryInputRef.current?.click()}
                        className="min-h-[44px] px-3.5 py-2.5 rounded-xl bg-[#162336] hover:bg-[#1D2E47] border border-[#24364A] hover:border-[#38B6FF]/60 text-xs font-semibold text-white inline-flex items-center justify-center gap-2 cursor-pointer"
                      >
                        <Upload className="w-4 h-4 text-[#38B6FF]" />
                        <span>{activePreviewUrl ? 'Replace from Gallery' : 'Upload from Gallery'}</span>
                      </button>

                      <button
                        type="button"
                        disabled={Boolean(busyAction)}
                        onClick={() => cameraInputRef.current?.click()}
                        className="min-h-[44px] px-3.5 py-2.5 rounded-xl bg-[#162336] hover:bg-[#1D2E47] border border-[#24364A] hover:border-[#38B6FF]/60 text-xs font-semibold text-white inline-flex items-center justify-center gap-2 cursor-pointer"
                      >
                        <Camera className="w-4 h-4 text-[#38B6FF]" />
                        <span>Take Photo</span>
                      </button>
                    </div>

                    {/* Interactive Preview, Crop & Reposition Canvas */}
                    {activePreviewUrl && (
                      <div className="space-y-3">
                        <div className="flex items-center justify-between text-[11px] text-[#91A1B5]">
                          <span className="inline-flex items-center gap-1.5 text-[#C7D0DA] font-medium">
                            <Move className="w-3.5 h-3.5 text-[#38B6FF]" />
                            Drag preview to reposition · Pinch/Slide to crop
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              setCropX(50);
                              setCropY(50);
                              setCropZoom(1);
                            }}
                            className="text-[#38B6FF] hover:text-white cursor-pointer"
                          >
                            Reset
                          </button>
                        </div>

                        <div
                          onPointerDown={onPointerDownPreview}
                          onPointerMove={onPointerMovePreview}
                          onPointerUp={onPointerUpPreview}
                          onPointerCancel={onPointerUpPreview}
                          className="relative mx-auto w-full max-w-[260px] aspect-[9/16] rounded-2xl overflow-hidden border-2 border-[#38B6FF]/60 bg-[#070A10] touch-none select-none cursor-grab active:cursor-grabbing shadow-xl"
                        >
                          <img
                            src={activePreviewUrl}
                            alt="Custom background preview"
                            draggable={false}
                            className="absolute inset-0 w-full h-full object-cover pointer-events-none"
                            style={{
                              objectPosition: `${cropX}% ${cropY}%`,
                              transform: cropZoom > 1 ? `scale(${cropZoom})` : undefined,
                              transformOrigin: `${cropX}% ${cropY}%`,
                            }}
                          />
                          {/* Scrim & non-blocking seat guide overlay to preview layout proportions */}
                          <div
                            className="absolute inset-0 pointer-events-none"
                            style={{
                              background:
                                'radial-gradient(ellipse 80% 62% at 50% 38%, rgba(7,10,16,0.22) 0%, rgba(7,10,16,0.52) 72%, rgba(7,10,16,0.78) 100%)',
                            }}
                          />
                          <div className="absolute inset-x-3 top-3 flex items-center justify-between pointer-events-none">
                            <span className="px-2 py-0.5 rounded-md bg-black/55 border border-white/15 text-[9px] font-semibold text-white">
                              Room Header
                            </span>
                            <span className="px-2 py-0.5 rounded-md bg-black/55 border border-white/15 text-[9px] font-mono-num text-[#38B6FF]">
                              {Math.round(cropZoom * 100)}%
                            </span>
                          </div>
                          {/* 10-Seat Framing Guide */}
                          <div className="absolute inset-x-4 top-12 flex flex-col items-center gap-2.5 pointer-events-none opacity-80">
                            <div className="w-9 h-9 rounded-full border-2 border-[#F4C96B]/85 bg-black/35" />
                            <div className="grid grid-cols-5 gap-2">
                              {Array.from({ length: 5 }).map((_, i) => (
                                <div
                                  key={`r1_${i}`}
                                  className="w-7 h-7 rounded-full border border-[#F4C96B]/70 bg-black/35"
                                />
                              ))}
                            </div>
                            <div className="grid grid-cols-4 gap-2">
                              {Array.from({ length: 4 }).map((_, i) => (
                                <div
                                  key={`r2_${i}`}
                                  className="w-7 h-7 rounded-full border border-[#F4C96B]/70 bg-black/35"
                                />
                              ))}
                            </div>
                          </div>
                          <div className="absolute inset-x-3 bottom-3 h-7 rounded-xl bg-black/60 border border-white/15 flex items-center justify-center text-[9px] text-[#C7D0DA] pointer-events-none">
                            Chat & Controls Zone
                          </div>
                        </div>

                        {/* Zoom / Crop Control */}
                        <div className="space-y-2 rounded-xl bg-[#070A10]/70 border border-[#24364A] p-3">
                          <label className="flex items-center justify-between text-xs text-[#C7D0DA]">
                            <span className="inline-flex items-center gap-1.5">
                              <ZoomIn className="w-3.5 h-3.5 text-[#38B6FF]" />
                              Crop / Zoom
                            </span>
                            <span className="font-mono-num text-[#38B6FF]">{cropZoom.toFixed(2)}×</span>
                          </label>
                          <input
                            type="range"
                            min={1}
                            max={2.5}
                            step={0.05}
                            value={cropZoom}
                            onChange={(e) => setCropZoom(Number(e.target.value))}
                            className="w-full accent-[#087FFF]"
                          />
                        </div>

                        {/* Save & Remove Buttons */}
                        <div className="flex flex-wrap items-center gap-2.5">
                          <button
                            type="button"
                            disabled={Boolean(busyAction)}
                            onClick={handleSaveCustomUpload}
                            className="flex-1 min-h-[44px] px-4 py-2.5 rounded-xl rivo-electric-gradient hover:brightness-110 text-xs font-bold text-white inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
                          >
                            {busyAction === 'upload' || busyAction === 'framing' ? (
                              <>
                                <RefreshCw className="w-4 h-4 animate-spin" />
                                <span>
                                  {busyAction === 'upload'
                                    ? 'Moderating & Saving...'
                                    : 'Saving Framing...'}
                                </span>
                              </>
                            ) : (
                              <>
                                <ShieldCheck className="w-4 h-4" />
                                <span>
                                  {stagedImageDataUrl
                                    ? 'Verify Safety & Save Background'
                                    : 'Save Position & Apply'}
                                </span>
                              </>
                            )}
                          </button>

                          {stagedImageDataUrl && (
                            <button
                              type="button"
                              disabled={Boolean(busyAction)}
                              onClick={() => setStagedImageDataUrl(null)}
                              className="min-h-[44px] px-3.5 py-2.5 rounded-xl bg-[#162336] border border-[#24364A] text-xs font-semibold text-[#C7D0DA] hover:text-white cursor-pointer"
                            >
                              Cancel
                            </button>
                          )}

                          {hasSavedCustom && !stagedImageDataUrl && (
                            <button
                              type="button"
                              disabled={Boolean(busyAction)}
                              onClick={handleRemoveCustom}
                              className="min-h-[44px] px-3.5 py-2.5 rounded-xl bg-red-500/12 hover:bg-red-500/20 border border-red-500/35 text-xs font-semibold text-red-300 inline-flex items-center gap-1.5 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              <span>Remove</span>
                            </button>
                          )}
                        </div>
                      </div>
                    )}

                    {/* Safety Policy Disclosure */}
                    <div className="rounded-xl bg-[#070A10]/60 border border-[#24364A]/80 p-3 text-[11px] text-[#91A1B5] flex items-start gap-2">
                      <ShieldCheck className="w-4 h-4 text-[#38B6FF] shrink-0 mt-0.5" />
                      <span>
                        Every custom background is automatically scanned on our server before saving. Nudity, sexually explicit content, and dangerous or illegal imagery are strictly blocked. Images are optimized for smooth Android playback.
                      </span>
                    </div>
                  </>
                )}
              </div>
            )}
          </section>

          {/* SECTION 3: PARTICIPANT REPORTING & PLATFORM MODERATION REMOVAL */}
          {bg?.mode === 'CUSTOM' && hasSavedCustom && (
            <section className="rounded-2xl bg-[#111A28] border border-[#24364A] p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs text-[#C7D0DA]">
                  <ShieldAlert className="w-4 h-4 text-amber-400 shrink-0" />
                  <span>See something unsafe in this custom background?</span>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setShowReportForm((v) => !v)}
                    className="min-h-[34px] px-3 rounded-lg bg-[#162336] hover:bg-[#1E2E47] border border-[#24364A] text-xs font-semibold text-amber-300 inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Flag className="w-3.5 h-3.5" />
                    <span>Report Background</span>
                  </button>

                  {isPlatformModerator && !canManageCustom && (
                    <button
                      type="button"
                      disabled={Boolean(busyAction)}
                      onClick={handleRemoveCustom}
                      className="min-h-[34px] px-3 rounded-lg bg-red-500/15 hover:bg-red-500/25 border border-red-500/40 text-xs font-semibold text-red-300 inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Mod Remove</span>
                    </button>
                  )}
                </div>
              </div>

              {showReportForm && (
                <form onSubmit={handleSubmitReport} className="space-y-3 pt-2 border-t border-[#24364A]">
                  <select
                    value={reportReason}
                    onChange={(e) => setReportReason(e.target.value)}
                    className="w-full h-10 px-3 rounded-xl bg-[#070A10] border border-[#24364A] text-xs text-white focus:outline-none focus:border-[#087FFF]"
                  >
                    {REPORT_REASONS.map((r) => (
                      <option key={r} value={r}>
                        {r}
                      </option>
                    ))}
                  </select>
                  <textarea
                    rows={2}
                    maxLength={400}
                    value={reportDetails}
                    onChange={(e) => setReportDetails(e.target.value)}
                    placeholder="Optional details for RIVO Moderation..."
                    className="w-full p-3 rounded-xl bg-[#070A10] border border-[#24364A] text-xs text-white placeholder-[#91A1B5]/60 focus:outline-none focus:border-[#087FFF]"
                  />
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setShowReportForm(false)}
                      className="min-h-[36px] px-3 rounded-xl bg-[#0B101A] border border-[#24364A] text-xs text-[#91A1B5] cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={busyAction === 'report'}
                      className="min-h-[36px] px-4 rounded-xl bg-amber-500 hover:bg-amber-400 text-[#120D05] text-xs font-bold cursor-pointer"
                    >
                      {busyAction === 'report' ? 'Submitting...' : 'Submit Safety Report'}
                    </button>
                  </div>
                </form>
              )}
            </section>
          )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
