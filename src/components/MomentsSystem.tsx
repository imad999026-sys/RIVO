import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Camera,
  Eye,
  EyeOff,
  Film,
  Flag,
  Globe,
  Heart,
  Image as ImageIcon,
  Lock,
  MessageCircle,
  MoreHorizontal,
  Plus,
  Send,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { collection, getDocs, limit, query, where } from 'firebase/firestore';
import { db } from '../lib/firebase';
import { apiRequest, getAuthHeaders, resolveApiUrl } from '../lib/api';
import { AvatarWithFrame } from './RivoBrand';
import { RivoVipBadge } from './RivoBadges';
import { showGlobalToast } from './ToastAndErrorBoundary';
import type {
  MomentMediaItem,
  MomentRecord,
  MomentVisibility,
  RivoUserRecord,
} from '../types/rivo';

const MAX_PHOTOS = 9;
const MAX_VIDEO_BYTES = 50 * 1024 * 1024; // 50 MB
const MAX_VIDEO_DURATION_SEC = 60; // 60 seconds

interface PendingUploadItem {
  localId: string;
  kind: 'IMAGE' | 'VIDEO';
  previewUrl: string;
  progress: number; // 0..100
  status: 'compressing' | 'uploading' | 'done' | 'error';
  error?: string;
  uploaded?: MomentMediaItem;
}

const VISIBILITY_OPTIONS: {
  value: MomentVisibility;
  label: string;
  shortLabel: string;
  icon: React.ComponentType<{ className?: string }>;
}[] = [
  { value: 'ALL', label: 'All users', shortLabel: 'All users', icon: Globe },
  { value: 'FRIENDS', label: 'Only friends', shortLabel: 'Only friends', icon: Users },
  { value: 'ONLY_ME', label: 'Only me', shortLabel: 'Only me', icon: Lock },
];

function getVisibilityMeta(v: MomentVisibility) {
  return VISIBILITY_OPTIONS.find((o) => o.value === v) || VISIBILITY_OPTIONS[0];
}

function formatRelativeTime(iso: string): string {
  const ts = new Date(iso).getTime();
  if (!Number.isFinite(ts)) return 'Just now';
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return 'Just now';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  return `${Math.floor(diffSec / 86400)}d ago`;
}

/**
 * Compresses a photo client-side (max 1600px longest side, JPEG <= ~1.8MB)
 * before uploading to the server for safety verification.
 */
async function compressMomentPhoto(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      try {
        const maxSide = 1600;
        let { width, height } = img;
        if (width > maxSide || height > maxSide) {
          if (width >= height) {
            height = Math.max(1, Math.round((height * maxSide) / width));
            width = maxSide;
          } else {
            width = Math.max(1, Math.round((width * maxSide) / height));
            height = maxSide;
          }
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          URL.revokeObjectURL(objectUrl);
          reject(new Error('Could not prepare photo for upload.'));
          return;
        }
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, width, height);
        ctx.drawImage(img, 0, 0, width, height);

        let dataUrl = canvas.toDataURL('image/jpeg', 0.82);
        if (dataUrl.length > 2_400_000) {
          dataUrl = canvas.toDataURL('image/jpeg', 0.68);
        }
        if (dataUrl.length > 2_600_000) {
          // Downscale once more if image is extraordinarily dense
          const scale = 0.72;
          canvas.width = Math.max(1, Math.round(width * scale));
          canvas.height = Math.max(1, Math.round(height * scale));
          const ctx2 = canvas.getContext('2d');
          if (ctx2) {
            ctx2.drawImage(img, 0, 0, canvas.width, canvas.height);
            dataUrl = canvas.toDataURL('image/jpeg', 0.65);
          }
        }
        URL.revokeObjectURL(objectUrl);
        resolve(dataUrl);
      } catch (err) {
        URL.revokeObjectURL(objectUrl);
        reject(err instanceof Error ? err : new Error('Photo compression failed.'));
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error('Could not read the selected photo.'));
    };
    img.src = objectUrl;
  });
}

/**
 * Reads local video duration via HTMLVideoElement metadata without uploading first.
 */
async function readLocalVideoDuration(file: File): Promise<number> {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const video = document.createElement('video');
    video.preload = 'metadata';
    video.muted = true;
    video.onloadedmetadata = () => {
      const dur = Number(video.duration);
      URL.revokeObjectURL(objectUrl);
      if (!Number.isFinite(dur) || dur <= 0) {
        reject(new Error('Could not read video duration.'));
        return;
      }
      resolve(dur);
    };
    video.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error('Unsupported video format. Please choose an MP4, MOV, or WebM video.'));
    };
    video.src = objectUrl;
  });
}

async function uploadWithProgress<T>(params: {
  path: string;
  body: string | Blob;
  contentType: string;
  extraHeaders?: Record<string, string>;
  onProgress: (pct: number) => void;
}): Promise<T> {
  const authHeaders = await getAuthHeaders();
  const url = resolveApiUrl(params.path);
  return new Promise<T>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', url, true);
    xhr.setRequestHeader('Content-Type', params.contentType);
    Object.entries(authHeaders).forEach(([k, v]) => {
      if (v && k.toLowerCase() !== 'content-type') {
        xhr.setRequestHeader(k, v);
      }
    });
    if (params.extraHeaders) {
      Object.entries(params.extraHeaders).forEach(([k, v]) => {
        xhr.setRequestHeader(k, v);
      });
    }
    xhr.upload.onprogress = (ev) => {
      if (ev.lengthComputable && ev.total > 0) {
        const pct = Math.min(92, Math.max(8, Math.round((ev.loaded / ev.total) * 90)));
        params.onProgress(pct);
      }
    };
    xhr.onload = () => {
      let data: any = {};
      try {
        data = xhr.responseText ? JSON.parse(xhr.responseText) : {};
      } catch {
        data = {};
      }
      if (xhr.status >= 200 && xhr.status < 300) {
        params.onProgress(100);
        resolve(data as T);
      } else {
        reject(new Error(data?.error || 'Upload failed. Please try again.'));
      }
    };
    xhr.onerror = () => {
      reject(new Error('Network error while uploading media.'));
    };
    xhr.send(params.body);
  });
}

function UploadProgressRing({ progress }: { progress: number }) {
  const radius = 16;
  const circumference = 2 * Math.PI * radius;
  const clamped = Math.max(0, Math.min(100, progress));
  const offset = circumference - (clamped / 100) * circumference;

  return (
    <div className="absolute inset-0 bg-slate-950/60 flex flex-col items-center justify-center">
      <svg className="w-11 h-11 -rotate-90" viewBox="0 0 40 40" aria-label={`Uploading ${clamped}%`}>
        <circle
          cx="20"
          cy="20"
          r={radius}
          fill="none"
          stroke="rgba(255,255,255,0.22)"
          strokeWidth="3.5"
        />
        <circle
          cx="20"
          cy="20"
          r={radius}
          fill="none"
          stroke="#fbbf24"
          strokeWidth="3.5"
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={offset}
          style={{ transition: 'stroke-dashoffset 140ms ease' }}
        />
      </svg>
      <span className="mt-1 text-[10px] font-bold text-white tabular-nums">{clamped}%</span>
    </div>
  );
}

export function MomentsSystem({
  rivoUser,
  mode = 'feed',
  onOpenUserProfile,
}: {
  rivoUser: RivoUserRecord;
  mode?: 'feed' | 'mine';
  onOpenUserProfile?: (uid: string) => void;
}) {
  const [moments, setMoments] = useState<MomentRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [content, setContent] = useState('');
  const [visibility, setVisibility] = useState<MomentVisibility>('ALL');
  const [isStory, setIsStory] = useState(false);
  const [attachments, setAttachments] = useState<PendingUploadItem[]>([]);
  const [posting, setPosting] = useState(false);
  const [pickerSheetOpen, setPickerSheetOpen] = useState(false);

  const [activeStory, setActiveStory] = useState<MomentRecord | null>(null);
  const [lightboxImage, setLightboxImage] = useState<string | null>(null);
  const [commentMomentId, setCommentMomentId] = useState<string | null>(null);
  const [commentText, setCommentText] = useState('');
  const [openMenuMomentId, setOpenMenuMomentId] = useState<string | null>(null);
  const [menuVisibilityMomentId, setMenuVisibilityMomentId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [reportMomentId, setReportMomentId] = useState<string | null>(null);
  const [reportReason, setReportReason] = useState('Inappropriate content');
  const [reporting, setReporting] = useState(false);

  const galleryInputRef = useRef<HTMLInputElement | null>(null);
  const cameraPhotoInputRef = useRef<HTMLInputElement | null>(null);
  const cameraVideoInputRef = useRef<HTMLInputElement | null>(null);
  const attachmentsRef = useRef<PendingUploadItem[]>([]);
  attachmentsRef.current = attachments;

  // Cleanup object URLs on unmount
  useEffect(() => {
    return () => {
      for (const item of attachmentsRef.current) {
        if (item.previewUrl.startsWith('blob:')) {
          URL.revokeObjectURL(item.previewUrl);
        }
      }
    };
  }, []);

  // Sync the user's followed UIDs once so "Only friends" visibility uses real follow relationships
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const snap = await getDocs(
          query(collection(db, 'follows'), where('followerId', '==', rivoUser.uid), limit(500))
        );
        if (!active) return;
        const followingUids = snap.docs
          .map((d) => String(d.data()?.followingId || '').trim())
          .filter(Boolean);
        await apiRequest('/api/social/sync-follows', {
          method: 'POST',
          body: { followingUids },
        }).catch(() => {});
      } catch {
        // Non-blocking: marriage & family friendships still apply
      }
    })();
    return () => {
      active = false;
    };
  }, [rivoUser.uid]);

  const loadMoments = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiRequest<{ moments: MomentRecord[] }>(
        `/api/moments?scope=${mode === 'mine' ? 'mine' : 'feed'}`
      );
      setMoments(Array.isArray(res.moments) ? res.moments : []);
    } catch (err: any) {
      showGlobalToast('error', err?.message || 'Could not load Moments.');
    } finally {
      setLoading(false);
    }
  }, [mode]);

  useEffect(() => {
    void loadMoments();
  }, [loadMoments]);

  const hasVideo = attachments.some((a) => a.kind === 'VIDEO');
  const photoCount = attachments.filter((a) => a.kind === 'IMAGE').length;
  const isUploadingAny = attachments.some(
    (a) => a.status === 'compressing' || a.status === 'uploading'
  );
  const canAddMore = !hasVideo && photoCount < MAX_PHOTOS;

  const removeAttachment = (localId: string) => {
    setAttachments((prev) => {
      const target = prev.find((i) => i.localId === localId);
      if (target && target.previewUrl.startsWith('blob:')) {
        URL.revokeObjectURL(target.previewUrl);
      }
      return prev.filter((i) => i.localId !== localId);
    });
  };

  const handleSelectedFiles = async (fileList: FileList | null) => {
    setPickerSheetOpen(false);
    if (!fileList || fileList.length === 0) return;

    const files = Array.from(fileList);
    const current = attachmentsRef.current;
    const currentHasVideo = current.some((a) => a.kind === 'VIDEO');
    const currentPhotos = current.filter((a) => a.kind === 'IMAGE').length;

    const videoFiles = files.filter((f) => f.type.startsWith('video/'));
    const imageFiles = files.filter((f) => f.type.startsWith('image/'));

    if (videoFiles.length > 0) {
      if (currentPhotos > 0 || imageFiles.length > 0) {
        showGlobalToast('error', 'Choose up to 9 photos OR 1 video per moment.');
        return;
      }
      if (currentHasVideo || videoFiles.length > 1) {
        showGlobalToast('error', 'Only 1 video can be attached per moment.');
        return;
      }
      const videoFile = videoFiles[0];
      if (videoFile.size > MAX_VIDEO_BYTES) {
        showGlobalToast('error', 'Video must be 50 MB or smaller.');
        return;
      }
      let durationSec = 0;
      try {
        durationSec = await readLocalVideoDuration(videoFile);
      } catch (err: any) {
        showGlobalToast('error', err?.message || 'Could not read video file.');
        return;
      }
      if (durationSec > MAX_VIDEO_DURATION_SEC) {
        showGlobalToast(
          'error',
          `Video is ${Math.ceil(durationSec)}s long. Maximum allowed is 60 seconds.`
        );
        return;
      }

      const localId = `vid_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      const previewUrl = URL.createObjectURL(videoFile);
      setAttachments((prev) => [
        ...prev,
        {
          localId,
          kind: 'VIDEO',
          previewUrl,
          progress: 6,
          status: 'uploading',
        },
      ]);

      try {
        const mime =
          videoFile.type === 'video/webm' || videoFile.type === 'video/quicktime'
            ? videoFile.type
            : 'video/mp4';
        const uploaded = await uploadWithProgress<{
          id: string;
          url: string;
          type: 'VIDEO';
          durationSec?: number | null;
        }>({
          path: '/api/moments/media/video',
          body: videoFile,
          contentType: mime,
          extraHeaders: {
            'X-Rivo-Video-Duration': String(Math.round(durationSec * 10) / 10),
          },
          onProgress: (pct) => {
            setAttachments((prev) =>
              prev.map((item) => (item.localId === localId ? { ...item, progress: pct } : item))
            );
          },
        });
        setAttachments((prev) =>
          prev.map((item) =>
            item.localId === localId
              ? {
                  ...item,
                  progress: 100,
                  status: 'done',
                  uploaded: {
                    id: uploaded.id,
                    url: uploaded.url,
                    type: 'VIDEO',
                    durationSec: uploaded.durationSec ?? Math.round(durationSec),
                  },
                }
              : item
          )
        );
      } catch (err: any) {
        showGlobalToast('error', err?.message || 'Video upload failed.');
        removeAttachment(localId);
      }
      return;
    }

    if (imageFiles.length === 0) {
      showGlobalToast('error', 'Please select JPG, PNG, WebP photos or an MP4/WebM/MOV video.');
      return;
    }

    if (currentHasVideo) {
      showGlobalToast('error', 'Remove the video first to attach photos.');
      return;
    }

    const remainingSlots = MAX_PHOTOS - currentPhotos;
    if (remainingSlots <= 0) {
      showGlobalToast('error', 'You can attach up to 9 photos per moment.');
      return;
    }

    const batch = imageFiles.slice(0, remainingSlots);
    if (imageFiles.length > remainingSlots) {
      showGlobalToast('info', `Added the first ${remainingSlots} photo(s) (limit is 9).`);
    }

    // Add placeholders immediately so user sees thumbnails + progress rings
    const entries = batch.map((file) => ({
      file,
      localId: `img_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      previewUrl: URL.createObjectURL(file),
    }));

    setAttachments((prev) => [
      ...prev,
      ...entries.map((e) => ({
        localId: e.localId,
        kind: 'IMAGE' as const,
        previewUrl: e.previewUrl,
        progress: 8,
        status: 'compressing' as const,
      })),
    ]);

    for (const entry of entries) {
      try {
        const compressedDataUrl = await compressMomentPhoto(entry.file);
        setAttachments((prev) =>
          prev.map((item) =>
            item.localId === entry.localId
              ? { ...item, progress: 22, status: 'uploading' }
              : item
          )
        );
        const uploaded = await uploadWithProgress<{
          id: string;
          url: string;
          type: 'IMAGE';
        }>({
          path: '/api/moments/media/photo',
          body: JSON.stringify({ imageDataUrl: compressedDataUrl }),
          contentType: 'application/json',
          onProgress: (pct) => {
            setAttachments((prev) =>
              prev.map((item) =>
                item.localId === entry.localId
                  ? { ...item, progress: Math.max(22, pct) }
                  : item
              )
            );
          },
        });
        setAttachments((prev) =>
          prev.map((item) =>
            item.localId === entry.localId
              ? {
                  ...item,
                  progress: 100,
                  status: 'done',
                  uploaded: {
                    id: uploaded.id,
                    url: uploaded.url,
                    type: 'IMAGE',
                  },
                }
              : item
          )
        );
      } catch (err: any) {
        showGlobalToast(
          'error',
          err?.message || 'This photo could not be uploaded or did not pass safety check.'
        );
        removeAttachment(entry.localId);
      }
    }
  };

  const publishMoment = async () => {
    const readyMedia = attachments
      .filter((a) => a.status === 'done' && a.uploaded)
      .map((a) => a.uploaded!);
    if (!content.trim() && readyMedia.length === 0) {
      showGlobalToast('error', 'Write a caption or add a photo or video.');
      return;
    }
    if (isUploadingAny) {
      showGlobalToast('info', 'Please wait for uploads to finish.');
      return;
    }
    setPosting(true);
    try {
      const res = await apiRequest<{ moment: MomentRecord }>('/api/moments', {
        method: 'POST',
        body: {
          content: content.trim(),
          mediaItems: readyMedia,
          visibility,
          isStory,
        },
      });
      setMoments((prev) => [res.moment, ...prev]);
      for (const a of attachments) {
        if (a.previewUrl.startsWith('blob:')) URL.revokeObjectURL(a.previewUrl);
      }
      setAttachments([]);
      setContent('');
      setIsStory(false);
      showGlobalToast('success', isStory ? '24h Story published.' : 'Moment shared.');
    } catch (err: any) {
      showGlobalToast('error', err?.message || 'Could not publish Moment.');
    } finally {
      setPosting(false);
    }
  };

  const toggleLike = async (momentId: string) => {
    try {
      const res = await apiRequest<{ moment: MomentRecord }>(`/api/moments/${momentId}/like`, {
        method: 'POST',
      });
      setMoments((prev) => prev.map((m) => (m.id === momentId ? res.moment : m)));
    } catch (err: any) {
      showGlobalToast('error', err?.message || 'Could not update like.');
    }
  };

  const submitComment = async (momentId: string) => {
    const trimmed = commentText.trim();
    if (!trimmed) return;
    try {
      const res = await apiRequest<{ moment: MomentRecord }>(`/api/moments/${momentId}/comment`, {
        method: 'POST',
        body: { text: trimmed },
      });
      setMoments((prev) => prev.map((m) => (m.id === momentId ? res.moment : m)));
      setCommentText('');
    } catch (err: any) {
      showGlobalToast('error', err?.message || 'Could not post comment.');
    }
  };

  const updateMomentSettings = async (
    momentId: string,
    patch: { visibility?: MomentVisibility; hidden?: boolean }
  ) => {
    try {
      const res = await apiRequest<{ moment: MomentRecord }>(`/api/moments/${momentId}`, {
        method: 'PATCH',
        body: patch,
      });
      setMoments((prev) => prev.map((m) => (m.id === momentId ? res.moment : m)));
      setOpenMenuMomentId(null);
      setMenuVisibilityMomentId(null);
      if (patch.hidden !== undefined) {
        showGlobalToast(
          'success',
          patch.hidden ? 'Moment hidden from others.' : 'Moment is visible again.'
        );
      } else if (patch.visibility) {
        showGlobalToast(
          'success',
          `Audience set to ${getVisibilityMeta(patch.visibility).label}.`
        );
      }
    } catch (err: any) {
      showGlobalToast('error', err?.message || 'Could not update Moment.');
    }
  };

  const deleteMoment = async (momentId: string) => {
    try {
      await apiRequest(`/api/moments/${momentId}`, { method: 'DELETE' });
      setMoments((prev) => prev.filter((m) => m.id !== momentId));
      setConfirmDeleteId(null);
      setOpenMenuMomentId(null);
      showGlobalToast('success', 'Moment deleted.');
    } catch (err: any) {
      showGlobalToast('error', err?.message || 'Could not delete Moment.');
    }
  };

  const submitReport = async () => {
    if (!reportMomentId) return;
    setReporting(true);
    try {
      await apiRequest('/api/reports', {
        method: 'POST',
        body: {
          targetType: 'MOMENT',
          targetId: reportMomentId,
          reason: reportReason,
        },
      });
      showGlobalToast('success', 'Moment reported to RIVO moderators.');
      setReportMomentId(null);
    } catch (err: any) {
      showGlobalToast('error', err?.message || 'Could not submit report.');
    } finally {
      setReporting(false);
    }
  };

  const activeStories = moments.filter((m) => {
    if (!m.isStory || m.hidden) return false;
    const ageMs = Date.now() - new Date(m.createdAt).getTime();
    return ageMs < 86_400_000;
  });

  const currentVisMeta = getVisibilityMeta(visibility);
  const CurrentVisIcon = currentVisMeta.icon;

  return (
    <div className="space-y-4">
      {/* Hidden native inputs for Gallery, Camera Photo, and Camera Video */}
      <input
        ref={galleryInputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp,video/mp4,video/webm,video/quicktime"
        multiple
        className="hidden"
        onChange={(e) => {
          void handleSelectedFiles(e.target.files);
          e.target.value = '';
        }}
      />
      <input
        ref={cameraPhotoInputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        capture="environment"
        className="hidden"
        onChange={(e) => {
          void handleSelectedFiles(e.target.files);
          e.target.value = '';
        }}
      />
      <input
        ref={cameraVideoInputRef}
        type="file"
        accept="video/mp4,video/webm,video/quicktime"
        capture="environment"
        className="hidden"
        onChange={(e) => {
          void handleSelectedFiles(e.target.files);
          e.target.value = '';
        }}
      />

      {/* 24h Stories Strip (Discover Feed mode only) */}
      {mode === 'feed' && activeStories.length > 0 && (
        <div className="bg-slate-900 border border-white/10 rounded-3xl p-4">
          <p className="text-xs font-bold uppercase tracking-wider text-slate-400 mb-3">
            24h Moments Stories
          </p>
          <div className="flex gap-3 overflow-x-auto pb-1 no-scrollbar">
            {activeStories.map((story) => (
              <button
                key={story.id}
                type="button"
                onClick={() => setActiveStory(story)}
                className="flex flex-col items-center gap-1.5 shrink-0 w-16"
              >
                <div
                  className={
                    story.authorFrameId && story.authorFrameId !== 'default' && story.authorFrameId !== 'none'
                      ? 'flex items-center justify-center overflow-visible'
                      : 'p-0.5 rounded-full bg-gradient-to-tr from-amber-500 via-pink-500 to-indigo-500'
                  }
                >
                  <AvatarWithFrame
                    src={story.authorAvatar}
                    name={story.authorName}
                    frameId={story.authorFrameId}
                    size="md"
                    reserveMargin={false}
                  />
                </div>
                <span className="text-[11px] font-medium text-slate-200 truncate w-full text-center">
                  {story.authorName}
                </span>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Share Moment Composer */}
      <div className="bg-slate-900 border border-white/10 rounded-3xl p-4 space-y-3">
        <div className="flex items-start gap-3">
          <AvatarWithFrame
            src={rivoUser.avatarUrl}
            name={rivoUser.username}
            frameId={rivoUser.frameId}
            size="md"
          />
          <textarea
            value={content}
            onChange={(e) => setContent(e.target.value)}
            maxLength={1000}
            rows={2}
            placeholder="Share a moment with your RIVO community..."
            className="flex-1 bg-slate-950/90 border border-white/10 rounded-2xl px-3.5 py-2.5 text-sm text-white placeholder-slate-500 resize-none focus:outline-none focus:border-indigo-500"
          />
        </div>

        {/* Media Grid: selected photos/video thumbnails with upload progress ring & remove 'x' + '+' tile */}
        <div className="space-y-2">
          <div className="grid grid-cols-3 gap-2">
            {attachments.map((item) => (
              <div
                key={item.localId}
                className="relative aspect-square rounded-2xl overflow-hidden bg-slate-950 border border-white/10"
              >
                {item.kind === 'VIDEO' ? (
                  <video
                    src={item.previewUrl}
                    muted
                    playsInline
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <img
                    src={item.previewUrl}
                    alt="Selected attachment"
                    className="w-full h-full object-cover"
                  />
                )}

                {item.kind === 'VIDEO' && item.status === 'done' && (
                  <div className="absolute bottom-1.5 left-1.5 px-1.5 py-0.5 rounded-md bg-slate-950/80 text-[10px] font-bold text-white flex items-center gap-1">
                    <Film className="w-3 h-3 text-amber-400" />
                    {item.uploaded?.durationSec ? `${Math.round(item.uploaded.durationSec)}s` : 'Video'}
                  </div>
                )}

                {(item.status === 'compressing' || item.status === 'uploading') && (
                  <UploadProgressRing progress={item.progress} />
                )}

                <button
                  type="button"
                  onClick={() => removeAttachment(item.localId)}
                  aria-label="Remove attachment"
                  className="absolute top-1.5 right-1.5 w-6 h-6 rounded-full bg-slate-950/80 hover:bg-rose-600 text-white flex items-center justify-center border border-white/20 transition"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}

            {canAddMore && (
              <button
                type="button"
                onClick={() => setPickerSheetOpen((v) => !v)}
                aria-label="Add photos or video"
                className="aspect-square rounded-2xl border-2 border-dashed border-white/15 hover:border-indigo-400/70 bg-slate-950/70 hover:bg-slate-800/70 flex flex-col items-center justify-center gap-1 text-slate-400 hover:text-white transition"
              >
                <Plus className="w-7 h-7" />
                <span className="text-[10px] font-semibold">
                  {photoCount > 0 ? `${photoCount}/${MAX_PHOTOS}` : 'Photo / Video'}
                </span>
              </button>
            )}
          </div>

          {pickerSheetOpen && (
            <div className="rounded-2xl bg-slate-950 border border-white/10 p-2.5 grid grid-cols-3 gap-2">
              <button
                type="button"
                onClick={() => galleryInputRef.current?.click()}
                className="min-h-[44px] rounded-xl bg-slate-900 hover:bg-slate-800 border border-white/10 px-2 py-2 flex flex-col items-center justify-center gap-1 text-[11px] font-semibold text-white"
              >
                <ImageIcon className="w-4 h-4 text-indigo-400" />
                <span className="whitespace-nowrap">Gallery</span>
              </button>
              <button
                type="button"
                onClick={() => cameraPhotoInputRef.current?.click()}
                className="min-h-[44px] rounded-xl bg-slate-900 hover:bg-slate-800 border border-white/10 px-2 py-2 flex flex-col items-center justify-center gap-1 text-[11px] font-semibold text-white"
              >
                <Camera className="w-4 h-4 text-amber-400" />
                <span className="whitespace-nowrap">Take Photo</span>
              </button>
              <button
                type="button"
                disabled={photoCount > 0}
                onClick={() => cameraVideoInputRef.current?.click()}
                className="min-h-[44px] rounded-xl bg-slate-900 hover:bg-slate-800 disabled:opacity-40 border border-white/10 px-2 py-2 flex flex-col items-center justify-center gap-1 text-[11px] font-semibold text-white"
              >
                <Film className="w-4 h-4 text-pink-400" />
                <span className="whitespace-nowrap">Record Video</span>
              </button>
            </div>
          )}

          <p className="text-[11px] text-slate-500">
            Up to 9 photos (auto-compressed & safety checked) or 1 video (max 60s, 50 MB).
          </p>
        </div>

        {/* Who can see + Story toggle + Publish CTA */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-white/5">
          <div className="flex items-center gap-2 flex-wrap">
            <label className="inline-flex items-center gap-1.5 text-xs text-slate-300 bg-slate-950 border border-white/10 rounded-xl px-2.5 min-h-[38px]">
              <CurrentVisIcon className="w-3.5 h-3.5 text-indigo-400 shrink-0" />
              <span className="text-[11px] text-slate-400 whitespace-nowrap">Who can see:</span>
              <select
                value={visibility}
                onChange={(e) => setVisibility(e.target.value as MomentVisibility)}
                aria-label="Who can see this moment"
                className="bg-transparent text-xs font-semibold text-white focus:outline-none pr-1"
              >
                {VISIBILITY_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value} className="bg-slate-900 text-white">
                    {opt.label}
                  </option>
                ))}
              </select>
            </label>

            {mode === 'feed' && (
              <label className="inline-flex items-center gap-1.5 text-xs text-slate-300 cursor-pointer select-none px-1.5 min-h-[38px]">
                <input
                  type="checkbox"
                  checked={isStory}
                  onChange={(e) => setIsStory(e.target.checked)}
                  className="rounded border-slate-600 bg-slate-950 text-indigo-500"
                />
                <span className="whitespace-nowrap">24h Story</span>
              </label>
            )}
          </div>

          <button
            type="button"
            disabled={posting || isUploadingAny}
            onClick={publishMoment}
            className="min-h-[40px] px-4 rounded-xl bg-gradient-to-r from-indigo-600 to-purple-600 hover:from-indigo-500 hover:to-purple-500 disabled:opacity-50 text-xs font-bold text-white flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <Send className="w-3.5 h-3.5" />
            {posting ? 'Posting...' : isUploadingAny ? 'Uploading...' : 'Share Moment'}
          </button>
        </div>
      </div>

      {/* Moments Feed */}
      {loading ? (
        <div className="bg-slate-900 border border-white/10 rounded-3xl p-8 text-center text-sm text-slate-400">
          Loading Moments...
        </div>
      ) : moments.length === 0 ? (
        <div className="bg-slate-900 border border-white/10 rounded-3xl p-8 text-center text-sm text-slate-400">
          {mode === 'mine'
            ? 'You have not shared any Moments yet. Tap "+" above to share photos or a video.'
            : 'No Moments yet. Be the first to share a photo or video with the community.'}
        </div>
      ) : (
        <div className="space-y-3">
          {moments.map((moment) => {
            const isOwner = moment.authorId === rivoUser.uid;
            const liked = (moment.likes || []).includes(rivoUser.uid);
            const visMeta = getVisibilityMeta(moment.visibility || 'ALL');
            const VisIcon = visMeta.icon;
            const mediaItems = moment.mediaItems || [];
            const photoItems = mediaItems.filter((m) => m.type === 'IMAGE');
            const videoItem = mediaItems.find((m) => m.type === 'VIDEO');
            const menuOpen = openMenuMomentId === moment.id;

            return (
              <div
                key={moment.id}
                className={`bg-slate-900 border rounded-3xl p-4 space-y-3 relative ${
                  moment.hidden ? 'border-amber-500/30 opacity-85' : 'border-white/10'
                }`}
              >
                {/* Header */}
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-3 min-w-0">
                    <button
                      type="button"
                      onClick={() => onOpenUserProfile?.(moment.authorId)}
                      className="shrink-0"
                    >
                      <AvatarWithFrame
                        src={moment.authorAvatar}
                        name={moment.authorName}
                        frameId={moment.authorFrameId}
                        size="md"
                      />
                    </button>
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <button
                          type="button"
                          onClick={() => onOpenUserProfile?.(moment.authorId)}
                          className="text-sm font-bold text-white truncate hover:text-indigo-300"
                        >
                          {moment.authorName}
                        </button>
                        {moment.authorVipLevel > 0 && <RivoVipBadge level={moment.authorVipLevel} />}
                      </div>
                      <div className="flex items-center gap-2 text-[11px] text-slate-400">
                        <span>{formatRelativeTime(moment.createdAt)}</span>
                        <span>·</span>
                        <span className="inline-flex items-center gap-1">
                          <VisIcon className="w-3 h-3" />
                          {visMeta.shortLabel}
                        </span>
                        {moment.hidden && (
                          <>
                            <span>·</span>
                            <span className="text-amber-400 font-semibold">Hidden</span>
                          </>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Three-dot menu for own moments, Report button for others */}
                  <div className="relative shrink-0">
                    {isOwner ? (
                      <>
                        <button
                          type="button"
                          onClick={() => {
                            setOpenMenuMomentId(menuOpen ? null : moment.id);
                            setMenuVisibilityMomentId(null);
                            setConfirmDeleteId(null);
                          }}
                          aria-label="Moment options"
                          className="w-9 h-9 rounded-xl bg-slate-950/70 hover:bg-slate-800 border border-white/10 flex items-center justify-center text-slate-300 hover:text-white transition"
                        >
                          <MoreHorizontal className="w-4 h-4" />
                        </button>

                        {menuOpen && (
                          <div className="absolute right-0 mt-1.5 w-52 rounded-2xl bg-slate-950 border border-white/15 shadow-2xl p-1.5 z-30 space-y-1">
                            <button
                              type="button"
                              onClick={() =>
                                setMenuVisibilityMomentId(
                                  menuVisibilityMomentId === moment.id ? null : moment.id
                                )
                              }
                              className="w-full min-h-[40px] px-3 rounded-xl hover:bg-slate-800 text-left text-xs font-semibold text-white flex items-center justify-between gap-2"
                            >
                              <span className="flex items-center gap-2">
                                <VisIcon className="w-3.5 h-3.5 text-indigo-400" />
                                Who can see
                              </span>
                              <span className="text-[10px] text-slate-400">{visMeta.shortLabel}</span>
                            </button>

                            {menuVisibilityMomentId === moment.id && (
                              <div className="pl-2 pr-1 py-1 space-y-1 border-l border-white/10 ml-2">
                                {VISIBILITY_OPTIONS.map((opt) => {
                                  const OptIcon = opt.icon;
                                  const active = moment.visibility === opt.value;
                                  return (
                                    <button
                                      key={opt.value}
                                      type="button"
                                      onClick={() =>
                                        updateMomentSettings(moment.id, { visibility: opt.value })
                                      }
                                      className={`w-full min-h-[34px] px-2.5 rounded-lg text-left text-xs flex items-center justify-between ${
                                        active
                                          ? 'bg-indigo-600/25 text-indigo-200 font-bold'
                                          : 'text-slate-300 hover:bg-slate-800'
                                      }`}
                                    >
                                      <span className="flex items-center gap-1.5">
                                        <OptIcon className="w-3.5 h-3.5" />
                                        {opt.label}
                                      </span>
                                      {active && <span className="text-[10px]">✓</span>}
                                    </button>
                                  );
                                })}
                              </div>
                            )}

                            <button
                              type="button"
                              onClick={() =>
                                updateMomentSettings(moment.id, { hidden: !moment.hidden })
                              }
                              className="w-full min-h-[40px] px-3 rounded-xl hover:bg-slate-800 text-left text-xs font-semibold text-white flex items-center gap-2"
                            >
                              {moment.hidden ? (
                                <>
                                  <Eye className="w-3.5 h-3.5 text-emerald-400" />
                                  Unhide moment
                                </>
                              ) : (
                                <>
                                  <EyeOff className="w-3.5 h-3.5 text-amber-400" />
                                  Hide moment
                                </>
                              )}
                            </button>

                            {confirmDeleteId === moment.id ? (
                              <div className="p-2 rounded-xl bg-rose-500/15 border border-rose-500/30 space-y-1.5">
                                <p className="text-[11px] font-semibold text-rose-200">
                                  Delete this moment?
                                </p>
                                <div className="flex gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() => deleteMoment(moment.id)}
                                    className="flex-1 min-h-[32px] rounded-lg bg-rose-600 hover:bg-rose-500 text-[11px] font-bold text-white"
                                  >
                                    Delete
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setConfirmDeleteId(null)}
                                    className="flex-1 min-h-[32px] rounded-lg bg-slate-800 text-[11px] font-semibold text-slate-300"
                                  >
                                    Cancel
                                  </button>
                                </div>
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(moment.id)}
                                className="w-full min-h-[40px] px-3 rounded-xl hover:bg-rose-500/15 text-left text-xs font-semibold text-rose-300 flex items-center gap-2"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                                Delete
                              </button>
                            )}
                          </div>
                        )}
                      </>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setReportMomentId(moment.id)}
                        title="Report moment"
                        className="w-9 h-9 rounded-xl hover:bg-slate-800 flex items-center justify-center text-slate-500 hover:text-rose-400 transition"
                      >
                        <Flag className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>

                {/* Caption */}
                {moment.content && (
                  <p className="text-sm text-slate-100 whitespace-pre-wrap break-words leading-relaxed">
                    {moment.content}
                  </p>
                )}

                {/* Video or Photo Grid */}
                {videoItem && (
                  <div className="rounded-2xl overflow-hidden bg-slate-950 border border-white/10">
                    <video
                      src={resolveApiUrl(videoItem.url)}
                      controls
                      playsInline
                      preload="metadata"
                      className="w-full max-h-96 object-contain bg-black"
                    />
                  </div>
                )}

                {photoItems.length > 0 && (
                  <div
                    className={`grid gap-1.5 ${
                      photoItems.length === 1
                        ? 'grid-cols-1'
                        : photoItems.length === 2 || photoItems.length === 4
                        ? 'grid-cols-2'
                        : 'grid-cols-3'
                    }`}
                  >
                    {photoItems.map((photo) => {
                      const src = resolveApiUrl(photo.url);
                      return (
                        <button
                          key={photo.id}
                          type="button"
                          onClick={() => setLightboxImage(src)}
                          className={`overflow-hidden rounded-2xl bg-slate-950 border border-white/10 ${
                            photoItems.length === 1 ? 'max-h-96' : 'aspect-square'
                          }`}
                        >
                          <img
                            src={src}
                            alt="Moment photo"
                            loading="lazy"
                            referrerPolicy="no-referrer"
                            className={`w-full h-full ${
                              photoItems.length === 1 ? 'object-cover max-h-96' : 'object-cover'
                            }`}
                          />
                        </button>
                      );
                    })}
                  </div>
                )}

                {/* Actions */}
                <div className="flex items-center gap-5 pt-2 border-t border-white/5 text-xs text-slate-400">
                  <button
                    type="button"
                    onClick={() => toggleLike(moment.id)}
                    className={`min-h-[36px] inline-flex items-center gap-1.5 font-semibold transition ${
                      liked ? 'text-rose-400' : 'hover:text-white'
                    }`}
                  >
                    <Heart className={`w-4 h-4 ${liked ? 'fill-rose-400' : ''}`} />
                    <span className="tabular-nums">{(moment.likes || []).length}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setCommentMomentId(commentMomentId === moment.id ? null : moment.id)
                    }
                    className="min-h-[36px] inline-flex items-center gap-1.5 font-semibold hover:text-white transition"
                  >
                    <MessageCircle className="w-4 h-4" />
                    <span className="tabular-nums">{(moment.comments || []).length}</span>
                  </button>
                </div>

                {/* Comments Drawer */}
                {commentMomentId === moment.id && (
                  <div className="pt-2 border-t border-white/5 space-y-2.5">
                    {(moment.comments || []).length > 0 && (
                      <div className="space-y-1.5 max-h-48 overflow-y-auto pr-1">
                        {moment.comments.map((c) => (
                          <div
                            key={c.id}
                            className="bg-slate-950/75 rounded-xl px-3 py-2 text-xs text-slate-200"
                          >
                            <span className="font-bold text-indigo-300 mr-1.5">
                              {c.authorName}:
                            </span>
                            <span className="break-words">{c.text}</span>
                          </div>
                        ))}
                      </div>
                    )}
                    <div className="flex gap-2">
                      <input
                        value={commentText}
                        onChange={(e) => setCommentText(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') void submitComment(moment.id);
                        }}
                        maxLength={300}
                        placeholder="Write a comment..."
                        className="flex-1 min-h-[38px] bg-slate-950 border border-white/10 rounded-xl px-3 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-indigo-500"
                      />
                      <button
                        type="button"
                        onClick={() => submitComment(moment.id)}
                        className="min-h-[38px] px-3.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-xs font-bold text-white whitespace-nowrap shrink-0"
                      >
                        Send
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Story Modal */}
      {activeStory && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/90 backdrop-blur-md flex items-center justify-center p-4"
          onClick={() => setActiveStory(null)}
        >
          <div
            className="w-full max-w-md bg-slate-900 border border-white/15 rounded-3xl overflow-hidden shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-4 py-3 border-b border-white/10">
              <div className="flex items-center gap-2.5 min-w-0">
                <AvatarWithFrame
                  src={activeStory.authorAvatar}
                  name={activeStory.authorName}
                  frameId={activeStory.authorFrameId}
                  size="sm"
                />
                <div className="min-w-0">
                  <p className="text-sm font-bold text-white truncate">{activeStory.authorName}</p>
                  <p className="text-[11px] text-slate-400">
                    {formatRelativeTime(activeStory.createdAt)}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setActiveStory(null)}
                className="w-8 h-8 rounded-full bg-slate-800 text-slate-300 hover:text-white flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 space-y-3">
              {activeStory.mediaItems?.[0]?.type === 'VIDEO' ? (
                <video
                  src={resolveApiUrl(activeStory.mediaItems[0].url)}
                  controls
                  autoPlay
                  playsInline
                  className="w-full max-h-96 rounded-2xl bg-black"
                />
              ) : activeStory.mediaItems?.[0]?.url ? (
                <img
                  src={resolveApiUrl(activeStory.mediaItems[0].url)}
                  alt="Story"
                  className="w-full max-h-96 object-cover rounded-2xl"
                />
              ) : null}
              {activeStory.content && (
                <p className="text-sm text-white whitespace-pre-wrap">{activeStory.content}</p>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Photo Lightbox */}
      {lightboxImage && (
        <div
          className="fixed inset-0 z-50 bg-black/90 flex items-center justify-center p-4"
          onClick={() => setLightboxImage(null)}
        >
          <button
            type="button"
            onClick={() => setLightboxImage(null)}
            aria-label="Close photo"
            className="absolute top-4 right-4 w-10 h-10 rounded-full bg-white/15 hover:bg-white/25 text-white flex items-center justify-center"
          >
            <X className="w-5 h-5" />
          </button>
          <img
            src={lightboxImage}
            alt="Full size moment photo"
            className="max-w-full max-h-[85vh] object-contain rounded-2xl"
            onClick={(e) => e.stopPropagation()}
          />
        </div>
      )}

      {/* Report Modal */}
      {reportMomentId && (
        <div className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-sm bg-slate-900 border border-white/15 rounded-3xl p-5 space-y-3">
            <h4 className="text-base font-bold text-white">Report Moment</h4>
            <select
              value={reportReason}
              onChange={(e) => setReportReason(e.target.value)}
              className="w-full min-h-[42px] bg-slate-950 border border-white/10 rounded-xl px-3 text-xs text-white"
            >
              <option value="Inappropriate content">Inappropriate content</option>
              <option value="Harassment or abuse">Harassment or abuse</option>
              <option value="Spam or scam">Spam or scam</option>
              <option value="Violence or unsafe media">Violence or unsafe media</option>
            </select>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setReportMomentId(null)}
                className="flex-1 min-h-[40px] rounded-xl bg-slate-800 text-xs font-semibold text-slate-200"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={reporting}
                onClick={submitReport}
                className="flex-1 min-h-[40px] rounded-xl bg-rose-600 hover:bg-rose-500 text-xs font-bold text-white"
              >
                {reporting ? 'Sending...' : 'Submit Report'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
