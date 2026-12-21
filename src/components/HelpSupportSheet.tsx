import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  Clock,
  HelpCircle,
  ImagePlus,
  LifeBuoy,
  MessageSquare,
  Paperclip,
  RefreshCw,
  Search,
  Send,
  ShieldAlert,
  Sparkles,
  Ticket,
  Trash2,
  UserCheck,
  X,
} from 'lucide-react';
import { auth } from '../lib/firebase';
import { apiRequest, resolveApiUrl, rivoSocket } from '../lib/api';
import type {
  SupportTicketCategory,
  SupportTicketRecord,
  SupportTicketStatus,
} from '../types/rivo';

export const SUPPORT_CATEGORY_META: Record<
  SupportTicketCategory,
  {
    label: string;
    shortDesc: string;
    accent: string;
  }
> = {
  CANT_SIGN_IN: {
    label: "Can't sign in",
    shortDesc: 'Google Sign-In, popups & login issues',
    accent: 'text-[#38B6FF] bg-[#087FFF]/15 border-[#087FFF]/35',
  },
  SIGN_UP_PROBLEM: {
    label: 'Sign-up problem',
    shortDesc: 'First-time Google Sign-In & existing account linking',
    accent: 'text-indigo-300 bg-indigo-500/15 border-indigo-400/35',
  },
  PAYMENT_COINS: {
    label: 'Payment / coins',
    shortDesc: 'Coin recharges, UTR verification & VIP purchases',
    accent: 'text-[#F5C451] bg-[#F5C451]/15 border-[#F5C451]/35',
  },
  SOMETHING_BROKEN: {
    label: 'Something is broken',
    shortDesc: 'Microphone permissions, voice room audio & glitches',
    accent: 'text-rose-300 bg-rose-500/15 border-rose-400/35',
  },
  MY_ACCOUNT: {
    label: 'My account',
    shortDesc: 'Profile picture, RIVO ID, privacy & account deletion',
    accent: 'text-emerald-300 bg-emerald-500/15 border-emerald-400/35',
  },
  SOMETHING_ELSE: {
    label: 'Something else',
    shortDesc: 'Safety reports, harassment & other questions',
    accent: 'text-purple-300 bg-purple-500/15 border-purple-400/35',
  },
};

export const SUPPORT_STATUS_META: Record<
  SupportTicketStatus,
  { label: string; badgeClass: string }
> = {
  OPEN: {
    label: 'Open',
    badgeClass: 'bg-[#087FFF]/20 text-[#38B6FF] border-[#38B6FF]/40',
  },
  IN_PROGRESS: {
    label: 'In Progress',
    badgeClass: 'bg-amber-500/20 text-amber-300 border-amber-400/40',
  },
  WAITING_USER: {
    label: 'Waiting for You',
    badgeClass: 'bg-purple-500/20 text-purple-300 border-purple-400/40',
  },
  RESOLVED: {
    label: 'Resolved',
    badgeClass: 'bg-emerald-500/20 text-emerald-300 border-emerald-400/40',
  },
  CLOSED: {
    label: 'Closed',
    badgeClass: 'bg-slate-600/25 text-slate-300 border-slate-500/40',
  },
};

interface FaqItem {
  id: string;
  question: string;
  answer: string[];
}

interface FaqCategoryGroup {
  category: SupportTicketCategory;
  items: FaqItem[];
}

const FAQ_GROUPS: FaqCategoryGroup[] = [
  {
    category: 'CANT_SIGN_IN',
    items: [
      {
        id: 'signin-code',
        question: 'Google Sign-In popup closed or blocked.',
        answer: [
          'Tap "Continue with Google" and select your Google (Gmail) account to sign in.',
          'If your browser blocks popups, allow popups for RIVO or use Chrome/Safari on mobile where RIVO automatically redirects to Google Sign-In.',
          'RIVO allows one active device at a time — signing in on a new device automatically signs out your previous device.',
        ],
      },
      {
        id: 'google-account-access',
        question: 'Can I sign in with a RIVO ID or password?',
        answer: [
          'RIVO uses Google (Gmail) Sign-In exclusively for stronger account security.',
          'Your RIVO ID (RV-xxxxxx) is your public identifier for searching and adding friends, never a login credential.',
          'If you previously used an email address with RIVO, simply tap "Continue with Google" with that same Gmail address and your account will link automatically.',
        ],
      },
    ],
  },
  {
    category: 'SIGN_UP_PROBLEM',
    items: [
      {
        id: 'signup-code',
        question: 'How do I create a new RIVO account?',
        answer: [
          'Tap "Continue with Google" on the sign-in screen and pick your Gmail / Google account.',
          'RIVO automatically creates your profile and assigns your unique RIVO ID (RV-xxxxxx) on your first sign-in.',
        ],
      },
      {
        id: 'signup-account-exists',
        question: 'Will I keep my existing RIVO profile when I sign in with Google?',
        answer: [
          'Yes. If an existing RIVO account already matches your verified Google email, RIVO links it automatically so your RIVO ID, coins, VIP, and friends stay intact.',
        ],
      },
    ],
  },
  {
    category: 'PAYMENT_COINS',
    items: [
      {
        id: 'paid-no-coins',
        question: "I paid but the coins didn't come.",
        answer: [
          'Manual UPI / QR coin orders require UTR verification by our Finance team. Open Wallet → Recharge History to check whether your order is Pending Verification or Approved.',
          'Make sure you entered the exact 12-digit UTR / Reference Number from your UPI payment receipt.',
          'If it has been more than 15 minutes since you submitted your UTR, submit a support ticket in this category and attach your payment receipt screenshot.',
        ],
      },
      {
        id: 'vip-pending',
        question: 'My VIP purchase is pending.',
        answer: [
          'VIP subscription orders paid via UPI/INR are activated automatically as soon as your UTR payment reference is verified by RIVO Finance.',
          'Note: VIP subscription plans activate VIP status perks, while VIP Level points (VIP 1–15) are earned through sending eligible gifts (50 coins = 1 VIP point).',
          'If your VIP order stays pending longer than 15 minutes, attach your payment screenshot in a Support Ticket for priority review.',
        ],
      },
    ],
  },
  {
    category: 'SOMETHING_BROKEN',
    items: [
      {
        id: 'mic-blocked',
        question: 'My microphone is blocked / the Allow box never shows.',
        answer: [
          'Tap the lock or site-settings icon in your browser address bar, set Microphone to "Allow", and reload RIVO.',
          'On Android Chrome, also check Android Settings → Apps → Chrome → Permissions → Microphone is set to "Allow only while using the app".',
          'Close any other app (such as phone calls, screen recorders, or another voice app) that may be holding the microphone.',
        ],
      },
      {
        id: 'others-cant-hear',
        question: "Others can't hear me in a voice room.",
        answer: [
          'Make sure you are seated on an open speaker seat (Seats 1–10) and your mic button is unmuted (blue/live).',
          'In Advanced Voice Rooms, if the room shows "This Voice Room is Closed", speaker seats and microphones are paused until the Owner, Co-Owner, or a Room Admin returns.',
          'Tap the mic toggle off and back on, or leave and rejoin the room to refresh your WebRTC audio stream.',
        ],
      },
      {
        id: 'background-disconnect',
        question: 'Voice room disconnects in the background.',
        answer: [
          'Use the Minimize button inside the Voice Room to keep your voice session active while browsing Home, Profiles, Chats, Gift Store, or Games.',
          'Keep battery saver / strict background tab suspension disabled for your browser so the OS does not pause active audio.',
          'If your network switches between Wi-Fi and mobile data, RIVO automatically attempts to reconnect your live voice audio.',
        ],
      },
    ],
  },
  {
    category: 'MY_ACCOUNT',
    items: [
      {
        id: 'change-dp',
        question: 'How do I change my profile picture?',
        answer: [
          'Open the Profile tab and tap the camera icon on your avatar (or open Settings → Profile Picture & Cover Photo).',
          'Upload a JPG, PNG, or WebP photo, drag to adjust framing, and tap Save.',
          'All profile photos pass automated safety moderation before going live across Voice Rooms, Chats, and Rankings.',
        ],
      },
      {
        id: 'delete-account',
        question: 'How do I delete my account?',
        answer: [
          'Open the Me tab and tap "Delete account" (or open Settings → Security Center → Delete account).',
          'Type DELETE to confirm permanent removal of your RIVO profile, coins, uploaded media, and active session.',
          'If you need assistance before deleting your account, you can also submit a Support Ticket below.',
        ],
      },
    ],
  },
  {
    category: 'SOMETHING_ELSE',
    items: [
      {
        id: 'harassment-report',
        question: 'Someone is bothering me.',
        answer: [
          'You can immediately block a user from their Public Profile or report abusive messages, moments, or custom room backgrounds directly in the app.',
          'If you are in a Voice Room, the Room Owner, Co-Owner, or Room Admin can mute, remove from seat, or kick disruptive users immediately.',
          'For urgent safety or harassment cases, submit a Support Ticket below with the user’s RIVO ID and a screenshot so our Moderation team can act quickly.',
        ],
      },
    ],
  },
];

/**
 * Loads an authenticated private support attachment (`/api/media/support/:assetId`)
 * using the current Firebase user's Bearer ID token and safely revokes the blob URL.
 */
export function ProtectedSupportImage({
  url,
  alt = 'Support screenshot',
  className = 'max-h-56 w-auto rounded-xl border border-[#24364A] object-contain bg-[#070A10]',
}: {
  url: string;
  alt?: string;
  className?: string;
}) {
  const [blobUrl, setBlobUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let active = true;
    let objectUrl: string | null = null;
    setFailed(false);
    setBlobUrl(null);

    const load = async () => {
      try {
        const token = auth.currentUser ? await auth.currentUser.getIdToken() : '';
        const res = await fetch(resolveApiUrl(url), {
          headers: token ? { Authorization: `Bearer ${token}` } : {},
        });
        if (!res.ok) throw new Error('Unable to load attachment');
        const blob = await res.blob();
        objectUrl = URL.createObjectURL(blob);
        if (active) {
          setBlobUrl(objectUrl);
        }
      } catch {
        if (active) setFailed(true);
      }
    };

    void load();
    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [url]);

  if (failed) {
    return (
      <div className="rounded-xl bg-[#070A10] border border-[#24364A] px-3 py-2 text-[11px] text-[#91A1B5] inline-flex items-center gap-1.5">
        <Paperclip className="w-3.5 h-3.5 text-[#38B6FF]" />
        <span>Screenshot unavailable</span>
      </div>
    );
  }

  if (!blobUrl) {
    return (
      <div className="h-24 w-40 rounded-xl bg-[#0B1220] border border-[#24364A] animate-pulse flex items-center justify-center text-[11px] text-[#91A1B5]">
        Loading screenshot...
      </div>
    );
  }

  return (
    <a href={blobUrl} target="_blank" rel="noopener noreferrer" className="inline-block">
      <img src={blobUrl} alt={alt} className={className} />
    </a>
  );
}

async function optimizeSupportScreenshot(file: File): Promise<string> {
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
    throw new Error('Please upload a JPG, PNG, or WebP screenshot.');
  }
  if (file.size > 8 * 1024 * 1024) {
    throw new Error('Screenshot must be 8 MB or smaller.');
  }

  const rawDataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Could not read the selected image.'));
    reader.readAsDataURL(file);
  });

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('Invalid screenshot image file.'));
    el.src = rawDataUrl;
  });

  const maxDim = 1400;
  const scale = Math.min(1, maxDim / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
  const width = Math.max(1, Math.round(img.naturalWidth * scale));
  const height = Math.max(1, Math.round(img.naturalHeight * scale));

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return rawDataUrl;
  ctx.drawImage(img, 0, 0, width, height);

  const webp = canvas.toDataURL('image/webp', 0.84);
  if (webp.startsWith('data:image/webp')) return webp;
  return canvas.toDataURL('image/jpeg', 0.86);
}

type SupportSheetTab = 'FAQ' | 'SUBMIT' | 'TICKETS';

export function HelpSupportSheet({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const [activeTab, setActiveTab] = useState<SupportSheetTab>('FAQ');
  const [searchQuery, setSearchQuery] = useState('');
  const [openCategory, setOpenCategory] = useState<SupportTicketCategory | null>('CANT_SIGN_IN');
  const [openFaqId, setOpenFaqId] = useState<string | null>('signin-code');

  // Ticket submission form
  const [category, setCategory] = useState<SupportTicketCategory>('PAYMENT_COINS');
  const [subject, setSubject] = useState('');
  const [description, setDescription] = useState('');
  const [screenshotDataUrl, setScreenshotDataUrl] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // My tickets state
  const [tickets, setTickets] = useState<SupportTicketRecord[]>([]);
  const [loadingTickets, setLoadingTickets] = useState(false);
  const [selectedTicketId, setSelectedTicketId] = useState<string | null>(null);
  const [replyText, setReplyText] = useState('');
  const [replyScreenshot, setReplyScreenshot] = useState<string | null>(null);
  const [sendingReply, setSendingReply] = useState(false);
  const replyFileInputRef = useRef<HTMLInputElement | null>(null);

  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadTickets = useCallback(async () => {
    setLoadingTickets(true);
    try {
      const res = await apiRequest<{ tickets: SupportTicketRecord[] }>('/api/support/tickets');
      setTickets(res.tickets || []);
    } catch (err: any) {
      setError(err.message || 'Could not load your support tickets.');
    } finally {
      setLoadingTickets(false);
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    void loadTickets();
    const unsub = rivoSocket.subscribe((msg) => {
      if (msg.type === 'system:notification' && msg.notification?.type === 'SUPPORT') {
        void loadTickets();
      }
    });
    return unsub;
  }, [open, loadTickets]);

  const filteredFaqGroups = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return FAQ_GROUPS;
    return FAQ_GROUPS.map((group) => {
      const meta = SUPPORT_CATEGORY_META[group.category];
      const catMatches =
        meta.label.toLowerCase().includes(q) || meta.shortDesc.toLowerCase().includes(q);
      const matchedItems = catMatches
        ? group.items
        : group.items.filter(
            (item) =>
              item.question.toLowerCase().includes(q) ||
              item.answer.some((line) => line.toLowerCase().includes(q))
          );
      return { ...group, items: matchedItems };
    }).filter((g) => g.items.length > 0);
  }, [searchQuery]);

  const selectedTicket = useMemo(
    () => tickets.find((t) => t.id === selectedTicketId) || null,
    [tickets, selectedTicketId]
  );

  const handleOpenSubmitWithCategory = (cat: SupportTicketCategory, suggestedSubject?: string) => {
    setCategory(cat);
    if (suggestedSubject) {
      setSubject(suggestedSubject.slice(0, 100));
    }
    setError(null);
    setNotice(null);
    setActiveTab('SUBMIT');
  };

  const handlePickScreenshot = async (
    e: React.ChangeEvent<HTMLInputElement>,
    target: 'new' | 'reply'
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setError(null);
    try {
      const optimized = await optimizeSupportScreenshot(file);
      if (target === 'new') {
        setScreenshotDataUrl(optimized);
      } else {
        setReplyScreenshot(optimized);
      }
    } catch (err: any) {
      setError(err.message || 'Could not attach screenshot.');
    }
  };

  const handleCreateTicket = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    if (subject.trim().length < 3) {
      setError('Please enter a short subject (at least 3 characters).');
      return;
    }
    if (description.trim().length < 10) {
      setError('Please describe your issue in at least 10 characters.');
      return;
    }
    setSubmitting(true);
    try {
      const res = await apiRequest<{ ticket: SupportTicketRecord }>('/api/support/tickets', {
        method: 'POST',
        body: {
          category,
          subject: subject.trim(),
          description: description.trim(),
          screenshotDataUrl: screenshotDataUrl || undefined,
        },
      });
      setTickets((prev) => [res.ticket, ...prev]);
      setSelectedTicketId(res.ticket.id);
      setSubject('');
      setDescription('');
      setScreenshotDataUrl(null);
      setNotice(`Ticket ${res.ticket.ticketCode} submitted. Our support team will reply here.`);
      setActiveTab('TICKETS');
    } catch (err: any) {
      setError(err.message || 'Could not submit support ticket.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSendUserReply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedTicket) return;
    if (replyText.trim().length < 2 && !replyScreenshot) {
      setError('Write a reply or attach a screenshot.');
      return;
    }
    setSendingReply(true);
    setError(null);
    try {
      const res = await apiRequest<{ ticket: SupportTicketRecord }>(
        `/api/support/tickets/${encodeURIComponent(selectedTicket.id)}/reply`,
        {
          method: 'POST',
          body: {
            message: replyText.trim(),
            screenshotDataUrl: replyScreenshot || undefined,
          },
        }
      );
      setTickets((prev) => prev.map((t) => (t.id === res.ticket.id ? res.ticket : t)));
      setReplyText('');
      setReplyScreenshot(null);
      setNotice('Your reply has been sent to RIVO Support.');
    } catch (err: any) {
      setError(err.message || 'Could not send reply.');
    } finally {
      setSendingReply(false);
    }
  };

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[70] bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="RIVO Help and Support"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-2xl max-h-[90dvh] sm:max-h-[86dvh] rounded-t-[28px] sm:rounded-[28px] bg-gradient-to-b from-[#111B2E] via-[#0B1220] to-[#070A10] border-t sm:border border-[#24364A] shadow-[0_-18px_65px_rgba(0,0,0,0.8)] flex flex-col overflow-hidden"
      >
        {/* Top Handle & Header */}
        <div className="px-5 pt-3 pb-4 border-b border-[#24364A] bg-[#0B1220]/95 shrink-0">
          <div className="w-11 h-1 rounded-full bg-white/20 mx-auto mb-3 sm:hidden" />
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-10 h-10 rounded-2xl bg-gradient-to-br from-[#087FFF]/25 to-[#7C3AED]/30 border border-[#38B6FF]/45 flex items-center justify-center shrink-0">
                <LifeBuoy className="w-5 h-5 text-[#38B6FF]" />
              </div>
              <div className="min-w-0">
                <h2 className="font-display text-lg font-bold text-white leading-tight truncate">
                  Help &amp; Support
                </h2>
                <p className="text-xs text-[#91A1B5] truncate">
                  Instant troubleshooting, FAQs &amp; direct RIVO Support tickets
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close Help and Support"
              className="w-9 h-9 rounded-xl bg-[#111A28] hover:bg-[#19283F] border border-[#24364A] text-[#C7D0DA] hover:text-white flex items-center justify-center cursor-pointer shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Segmented Sheet Tabs */}
          <div className="mt-4 grid grid-cols-3 gap-2">
            <button
              type="button"
              onClick={() => {
                setActiveTab('FAQ');
                setError(null);
              }}
              className={`min-h-[40px] px-3 rounded-xl text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                activeTab === 'FAQ'
                  ? 'rivo-electric-gradient text-white shadow-[0_4px_16px_rgba(8,127,255,0.35)]'
                  : 'bg-[#111A28] border border-[#24364A] text-[#A9B7C9] hover:text-white'
              }`}
            >
              <HelpCircle className="w-3.5 h-3.5" />
              <span>FAQs</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setActiveTab('SUBMIT');
                setError(null);
              }}
              className={`min-h-[40px] px-3 rounded-xl text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                activeTab === 'SUBMIT'
                  ? 'rivo-electric-gradient text-white shadow-[0_4px_16px_rgba(8,127,255,0.35)]'
                  : 'bg-[#111A28] border border-[#24364A] text-[#A9B7C9] hover:text-white'
              }`}
            >
              <MessageSquare className="w-3.5 h-3.5" />
              <span>Contact Support</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setActiveTab('TICKETS');
                setError(null);
                void loadTickets();
              }}
              className={`min-h-[40px] px-3 rounded-xl text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                activeTab === 'TICKETS'
                  ? 'rivo-electric-gradient text-white shadow-[0_4px_16px_rgba(8,127,255,0.35)]'
                  : 'bg-[#111A28] border border-[#24364A] text-[#A9B7C9] hover:text-white'
              }`}
            >
              <Ticket className="w-3.5 h-3.5" />
              <span>My Tickets</span>
              {tickets.length > 0 && (
                <span className="px-1.5 py-0.5 rounded-md bg-black/30 font-mono-num text-[10px]">
                  {tickets.length}
                </span>
              )}
            </button>
          </div>
        </div>

        {/* Scrollable Sheet Content */}
        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4 pb-[max(1.25rem,env(safe-area-inset-bottom))]">
          {(error || notice) && (
            <div
              className={`p-3 rounded-xl border text-xs flex items-center justify-between gap-2 ${
                error
                  ? 'bg-red-500/12 border-red-500/40 text-red-200'
                  : 'bg-emerald-500/12 border-emerald-500/35 text-emerald-200'
              }`}
            >
              <span>{error || notice}</span>
              <button
                type="button"
                onClick={() => {
                  setError(null);
                  setNotice(null);
                }}
                className="text-current opacity-70 hover:opacity-100 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {/* ============================================================== */}
          {/* TAB 1: EXPANDABLE FAQ CATEGORIES                               */}
          {/* ============================================================== */}
          {activeTab === 'FAQ' && (
            <div className="space-y-3.5">
              {/* Search Help */}
              <div className="relative">
                <Search className="w-4 h-4 text-[#91A1B5] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search sign-in, coins, VIP, mic, account..."
                  className="w-full h-11 pl-10 pr-4 rounded-xl bg-[#070A10] border border-[#24364A] focus:border-[#087FFF] focus:outline-none text-xs sm:text-sm text-white placeholder-[#7F91A8]"
                />
              </div>

              {filteredFaqGroups.length === 0 ? (
                <div className="rounded-2xl bg-[#111A28] border border-[#24364A] p-6 text-center space-y-3">
                  <Sparkles className="w-6 h-6 text-[#38B6FF] mx-auto" />
                  <p className="text-sm font-semibold text-white">No matching FAQ found</p>
                  <p className="text-xs text-[#91A1B5]">
                    Send our team a message with details or a screenshot and we will help right away.
                  </p>
                  <button
                    type="button"
                    onClick={() => handleOpenSubmitWithCategory('SOMETHING_ELSE', searchQuery)}
                    className="min-h-[40px] px-4 rounded-xl rivo-electric-gradient text-xs font-bold text-white cursor-pointer"
                  >
                    Submit a Support Ticket
                  </button>
                </div>
              ) : (
                <div className="space-y-2.5">
                  {filteredFaqGroups.map((group) => {
                    const meta = SUPPORT_CATEGORY_META[group.category];
                    const isCatExpanded =
                      Boolean(searchQuery.trim()) || openCategory === group.category;
                    return (
                      <div
                        key={group.category}
                        className="rounded-2xl bg-[#111A28] border border-[#24364A] overflow-hidden"
                      >
                        <button
                          type="button"
                          onClick={() =>
                            setOpenCategory((prev) =>
                              prev === group.category ? null : group.category
                            )
                          }
                          className="w-full px-4 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-[#162338]/80 transition-colors cursor-pointer"
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <span
                              className={`w-8 h-8 rounded-xl border flex items-center justify-center shrink-0 text-xs font-bold ${meta.accent}`}
                            >
                              {group.items.length}
                            </span>
                            <div className="min-w-0">
                              <p className="text-sm font-bold text-white truncate">{meta.label}</p>
                              <p className="text-[11px] text-[#91A1B5] truncate">{meta.shortDesc}</p>
                            </div>
                          </div>
                          <ChevronDown
                            className={`w-4 h-4 text-[#91A1B5] shrink-0 transition-transform ${
                              isCatExpanded ? 'rotate-180 text-[#38B6FF]' : ''
                            }`}
                          />
                        </button>

                        {isCatExpanded && (
                          <div className="border-t border-[#24364A]/80 divide-y divide-[#24364A]/60 bg-[#0B1220]/70">
                            {group.items.map((item) => {
                              const isFaqOpen =
                                Boolean(searchQuery.trim()) || openFaqId === item.id;
                              return (
                                <div key={item.id}>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setOpenFaqId((prev) => (prev === item.id ? null : item.id))
                                    }
                                    className="w-full px-4 py-3 flex items-center justify-between gap-3 text-left hover:bg-[#131F33]/70 cursor-pointer"
                                  >
                                    <span className="text-xs sm:text-[13px] font-semibold text-[#E6EEF8]">
                                      {item.question}
                                    </span>
                                    <ChevronDown
                                      className={`w-3.5 h-3.5 text-[#91A1B5] shrink-0 transition-transform ${
                                        isFaqOpen ? 'rotate-180 text-[#38B6FF]' : ''
                                      }`}
                                    />
                                  </button>

                                  {isFaqOpen && (
                                    <div className="px-4 pb-4 pt-1 space-y-2.5">
                                      <ul className="space-y-1.5 text-xs text-[#B6C5D8] leading-relaxed list-disc pl-4">
                                        {item.answer.map((step, idx) => (
                                          <li key={idx}>{step}</li>
                                        ))}
                                      </ul>
                                      <div className="pt-1 flex items-center justify-between gap-2 flex-wrap">
                                        <span className="text-[11px] text-[#91A1B5]">
                                          Still need help with this?
                                        </span>
                                        <button
                                          type="button"
                                          onClick={() =>
                                            handleOpenSubmitWithCategory(
                                              group.category,
                                              item.question
                                            )
                                          }
                                          className="px-3 py-1.5 rounded-lg bg-[#087FFF]/15 hover:bg-[#087FFF]/25 border border-[#38B6FF]/40 text-[11px] font-bold text-[#38B6FF] cursor-pointer"
                                        >
                                          Submit a Support Ticket
                                        </button>
                                      </div>
                                    </div>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Direct Contact Support CTA Footer */}
              <div className="rounded-2xl bg-gradient-to-r from-[#0F213B] via-[#151A36] to-[#1D1230] border border-[#38B6FF]/30 p-4 flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-sm font-bold text-white">Need personal assistance?</p>
                  <p className="text-xs text-[#A9B7C9]">
                    Open a tracked ticket with screenshots and receive replies from RIVO Support.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => handleOpenSubmitWithCategory('SOMETHING_ELSE')}
                  className="min-h-[40px] px-4 rounded-xl rivo-electric-gradient text-xs font-bold text-white cursor-pointer shrink-0"
                >
                  Contact Support
                </button>
              </div>
            </div>
          )}

          {/* ============================================================== */}
          {/* TAB 2: SUBMIT A SUPPORT TICKET                                 */}
          {/* ============================================================== */}
          {activeTab === 'SUBMIT' && (
            <form onSubmit={handleCreateTicket} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-[#C7D0DA] mb-1.5">
                  Issue Category
                </label>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {(Object.keys(SUPPORT_CATEGORY_META) as SupportTicketCategory[]).map((cat) => {
                    const meta = SUPPORT_CATEGORY_META[cat];
                    const selected = category === cat;
                    return (
                      <button
                        key={cat}
                        type="button"
                        onClick={() => setCategory(cat)}
                        className={`px-3 py-2.5 rounded-xl border text-left text-xs font-semibold transition-all cursor-pointer ${
                          selected
                            ? 'bg-[#087FFF]/20 border-[#38B6FF] text-white shadow-[0_0_12px_rgba(8,127,255,0.25)]'
                            : 'bg-[#111A28] border-[#24364A] text-[#A9B7C9] hover:border-[#38B6FF]/40'
                        }`}
                      >
                        {meta.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#C7D0DA] mb-1.5">
                  Subject
                </label>
                <input
                  type="text"
                  required
                  maxLength={120}
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                  placeholder="Brief summary (e.g., Paid via UPI, coins not credited)"
                  className="w-full h-11 px-3.5 rounded-xl bg-[#070A10] border border-[#24364A] focus:border-[#087FFF] focus:outline-none text-sm text-white placeholder-[#7F91A8]"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#C7D0DA] mb-1.5">
                  Description
                </label>
                <textarea
                  rows={4}
                  required
                  maxLength={2000}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Describe what happened, include any UTR number, room ID, or exact error message..."
                  className="w-full p-3.5 rounded-xl bg-[#070A10] border border-[#24364A] focus:border-[#087FFF] focus:outline-none text-sm text-white placeholder-[#7F91A8] resize-none"
                />
                <p className="text-[11px] text-[#7F91A8] mt-1 text-right font-mono-num">
                  {description.length}/2000
                </p>
              </div>

              {/* Screenshot Attachment */}
              <div className="rounded-2xl bg-[#111A28] border border-[#24364A] p-3.5 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <p className="text-xs font-semibold text-white">Attach Screenshot (Optional)</p>
                    <p className="text-[11px] text-[#91A1B5]">
                      JPG, PNG, or WebP · Private and visible only to you and RIVO Support
                    </p>
                  </div>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    onChange={(e) => void handlePickScreenshot(e, 'new')}
                    className="hidden"
                  />
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="min-h-[36px] px-3 rounded-xl bg-[#17253B] hover:bg-[#1E314E] border border-[#38B6FF]/40 text-xs font-semibold text-[#38B6FF] inline-flex items-center gap-1.5 cursor-pointer shrink-0"
                  >
                    <ImagePlus className="w-3.5 h-3.5" />
                    <span>{screenshotDataUrl ? 'Change' : 'Attach Screenshot'}</span>
                  </button>
                </div>

                {screenshotDataUrl && (
                  <div className="relative inline-block">
                    <img
                      src={screenshotDataUrl}
                      alt="Selected screenshot preview"
                      className="max-h-44 rounded-xl border border-[#38B6FF]/40 object-contain bg-[#070A10]"
                    />
                    <button
                      type="button"
                      onClick={() => setScreenshotDataUrl(null)}
                      aria-label="Remove screenshot"
                      className="absolute -top-2 -right-2 w-7 h-7 rounded-full bg-red-600 text-white flex items-center justify-center shadow-lg cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="w-full min-h-[46px] rounded-xl rivo-electric-gradient hover:brightness-110 disabled:opacity-50 text-sm font-bold text-white inline-flex items-center justify-center gap-2 shadow-[0_6px_22px_rgba(8,127,255,0.35)] cursor-pointer"
              >
                {submitting ? (
                  <>
                    <RefreshCw className="w-4 h-4 animate-spin" />
                    <span>Submitting Ticket...</span>
                  </>
                ) : (
                  <>
                    <Send className="w-4 h-4" />
                    <span>Submit Support Ticket</span>
                  </>
                )}
              </button>
            </form>
          )}

          {/* ============================================================== */}
          {/* TAB 3: MY SUPPORT TICKETS & THREAD VIEW                        */}
          {/* ============================================================== */}
          {activeTab === 'TICKETS' && (
            <div className="space-y-3.5">
              {selectedTicket ? (
                <div className="space-y-4">
                  <div className="flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => setSelectedTicketId(null)}
                      className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#38B6FF] hover:text-white cursor-pointer"
                    >
                      <ChevronLeft className="w-4 h-4" />
                      <span>All My Tickets</span>
                    </button>
                    <span
                      className={`px-2.5 py-1 rounded-lg border text-[10px] font-bold uppercase tracking-wider ${
                        SUPPORT_STATUS_META[selectedTicket.status]?.badgeClass || ''
                      }`}
                    >
                      {SUPPORT_STATUS_META[selectedTicket.status]?.label || selectedTicket.status}
                    </span>
                  </div>

                  {/* Ticket Summary Card */}
                  <div className="rounded-2xl bg-[#111A28] border border-[#24364A] p-4 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-mono-num text-xs font-bold text-[#38B6FF] px-2 py-0.5 rounded-md bg-[#087FFF]/15 border border-[#087FFF]/35">
                        {selectedTicket.ticketCode}
                      </span>
                      <span className="text-[11px] text-[#91A1B5] inline-flex items-center gap-1">
                        <Clock className="w-3 h-3" />
                        {new Date(selectedTicket.createdAt).toLocaleString()}
                      </span>
                    </div>

                    <div>
                      <p className="text-[11px] font-semibold text-[#91A1B5]">
                        {SUPPORT_CATEGORY_META[selectedTicket.category]?.label ||
                          selectedTicket.category}
                      </p>
                      <h3 className="text-sm sm:text-base font-bold text-white mt-0.5">
                        {selectedTicket.subject}
                      </h3>
                      <p className="text-xs text-[#C7D0DA] mt-2 whitespace-pre-wrap leading-relaxed">
                        {selectedTicket.description}
                      </p>
                    </div>

                    {selectedTicket.assignedAgentName && (
                      <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-[11px] text-emerald-300">
                        <UserCheck className="w-3.5 h-3.5" />
                        <span>Assigned Agent: {selectedTicket.assignedAgentName}</span>
                      </div>
                    )}

                    {selectedTicket.attachmentUrl && (
                      <div className="pt-1">
                        <p className="text-[10px] uppercase tracking-wider text-[#91A1B5] mb-1.5">
                          Attached Screenshot
                        </p>
                        <ProtectedSupportImage url={selectedTicket.attachmentUrl} />
                      </div>
                    )}
                  </div>

                  {/* Conversation Thread */}
                  <div className="space-y-2.5">
                    <h4 className="text-xs font-bold uppercase tracking-wider text-[#91A1B5]">
                      Support Replies ({selectedTicket.replies.length})
                    </h4>
                    {selectedTicket.replies.length === 0 ? (
                      <div className="rounded-xl bg-[#0B1220] border border-[#24364A] p-4 text-xs text-[#91A1B5] text-center">
                        Your ticket is in our queue. You will receive an in-app notification as soon as a RIVO Support agent replies.
                      </div>
                    ) : (
                      selectedTicket.replies.map((rep) => {
                        const isAgent = rep.senderRole === 'SUPPORT_AGENT';
                        return (
                          <div
                            key={rep.id}
                            className={`rounded-2xl p-3.5 border space-y-2 ${
                              isAgent
                                ? 'bg-[#0F213B]/90 border-[#38B6FF]/40'
                                : 'bg-[#111A28] border-[#24364A]'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2 text-[11px]">
                              <span
                                className={`font-bold inline-flex items-center gap-1.5 ${
                                  isAgent ? 'text-[#38B6FF]' : 'text-white'
                                }`}
                              >
                                {isAgent && <CheckCircle2 className="w-3.5 h-3.5" />}
                                <span>{rep.senderName}</span>
                                {isAgent && (
                                  <span className="px-1.5 py-0.5 rounded bg-[#087FFF]/25 text-[9px] uppercase">
                                    RIVO Support
                                  </span>
                                )}
                              </span>
                              <span className="text-[#7F91A8]">
                                {new Date(rep.createdAt).toLocaleString()}
                              </span>
                            </div>
                            <p className="text-xs text-[#E3ECF7] whitespace-pre-wrap leading-relaxed">
                              {rep.message}
                            </p>
                            {rep.attachmentUrl && (
                              <ProtectedSupportImage
                                url={rep.attachmentUrl}
                                className="max-h-44 w-auto rounded-xl border border-[#24364A] object-contain bg-[#070A10]"
                              />
                            )}
                          </div>
                        );
                      })
                    )}
                  </div>

                  {/* User Reply Composer */}
                  {selectedTicket.status !== 'CLOSED' ? (
                    <form
                      onSubmit={handleSendUserReply}
                      className="rounded-2xl bg-[#111A28] border border-[#24364A] p-3.5 space-y-2.5"
                    >
                      <textarea
                        rows={2}
                        maxLength={1500}
                        value={replyText}
                        onChange={(e) => setReplyText(e.target.value)}
                        placeholder="Add a follow-up message for RIVO Support..."
                        className="w-full p-2.5 rounded-xl bg-[#070A10] border border-[#24364A] focus:border-[#087FFF] focus:outline-none text-xs text-white placeholder-[#7F91A8] resize-none"
                      />
                      {replyScreenshot && (
                        <div className="relative inline-block">
                          <img
                            src={replyScreenshot}
                            alt="Reply screenshot preview"
                            className="max-h-28 rounded-lg border border-[#38B6FF]/40 object-contain"
                          />
                          <button
                            type="button"
                            onClick={() => setReplyScreenshot(null)}
                            className="absolute -top-2 -right-2 w-6 h-6 rounded-full bg-red-600 text-white flex items-center justify-center cursor-pointer"
                          >
                            <X className="w-3 h-3" />
                          </button>
                        </div>
                      )}
                      <div className="flex items-center justify-between gap-2">
                        <input
                          ref={replyFileInputRef}
                          type="file"
                          accept="image/jpeg,image/png,image/webp"
                          onChange={(e) => void handlePickScreenshot(e, 'reply')}
                          className="hidden"
                        />
                        <button
                          type="button"
                          onClick={() => replyFileInputRef.current?.click()}
                          className="min-h-[36px] px-3 rounded-xl bg-[#0B1220] border border-[#24364A] hover:border-[#38B6FF]/40 text-xs text-[#C7D0DA] inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          <Paperclip className="w-3.5 h-3.5 text-[#38B6FF]" />
                          <span>Attach Screenshot</span>
                        </button>
                        <button
                          type="submit"
                          disabled={sendingReply}
                          className="min-h-[36px] px-4 rounded-xl rivo-electric-gradient text-xs font-bold text-white inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                        >
                          <Send className="w-3.5 h-3.5" />
                          <span>{sendingReply ? 'Sending...' : 'Send Reply'}</span>
                        </button>
                      </div>
                    </form>
                  ) : (
                    <div className="rounded-xl bg-[#0B1220] border border-[#24364A] p-3 text-xs text-[#91A1B5] flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5">
                        <ShieldAlert className="w-4 h-4 text-[#91A1B5]" />
                        This ticket is closed.
                      </span>
                      <button
                        type="button"
                        onClick={() => handleOpenSubmitWithCategory(selectedTicket.category)}
                        className="text-[#38B6FF] font-semibold hover:underline cursor-pointer"
                      >
                        Open New Ticket
                      </button>
                    </div>
                  )}
                </div>
              ) : (
                <>
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs font-semibold text-[#91A1B5]">
                      {tickets.length} {tickets.length === 1 ? 'ticket' : 'tickets'} found
                    </p>
                    <button
                      type="button"
                      onClick={() => void loadTickets()}
                      className="text-xs text-[#38B6FF] hover:text-white inline-flex items-center gap-1 cursor-pointer"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${loadingTickets ? 'animate-spin' : ''}`} />
                      <span>Refresh</span>
                    </button>
                  </div>

                  {loadingTickets && tickets.length === 0 ? (
                    <div className="space-y-2.5">
                      {Array.from({ length: 3 }).map((_, i) => (
                        <div
                          key={i}
                          className="h-20 rounded-2xl bg-[#111A28] border border-[#24364A] animate-pulse"
                        />
                      ))}
                    </div>
                  ) : tickets.length === 0 ? (
                    <div className="rounded-2xl bg-[#111A28] border border-[#24364A] p-7 text-center space-y-3">
                      <Ticket className="w-8 h-8 text-[#38B6FF]/75 mx-auto" />
                      <p className="text-sm font-bold text-white">No support tickets yet</p>
                      <p className="text-xs text-[#91A1B5] max-w-sm mx-auto">
                        Have a question about coins, VIP, voice rooms, or your account? Submit a ticket and track replies right here.
                      </p>
                      <button
                        type="button"
                        onClick={() => setActiveTab('SUBMIT')}
                        className="min-h-[40px] px-4 rounded-xl rivo-electric-gradient text-xs font-bold text-white cursor-pointer"
                      >
                        Create Support Ticket
                      </button>
                    </div>
                  ) : (
                    <div className="space-y-2.5">
                      {tickets.map((t) => {
                        const statusMeta = SUPPORT_STATUS_META[t.status] || SUPPORT_STATUS_META.OPEN;
                        const catMeta = SUPPORT_CATEGORY_META[t.category];
                        return (
                          <button
                            key={t.id}
                            type="button"
                            onClick={() => setSelectedTicketId(t.id)}
                            className="w-full rounded-2xl bg-[#111A28] hover:bg-[#162338] border border-[#24364A] hover:border-[#38B6FF]/50 p-4 text-left transition-all cursor-pointer space-y-2"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-mono-num text-[11px] font-bold text-[#38B6FF]">
                                {t.ticketCode}
                              </span>
                              <span
                                className={`px-2 py-0.5 rounded-md border text-[10px] font-bold uppercase ${statusMeta.badgeClass}`}
                              >
                                {statusMeta.label}
                              </span>
                            </div>
                            <p className="text-sm font-bold text-white line-clamp-1">{t.subject}</p>
                            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#91A1B5]">
                              <span>{catMeta?.label || t.category}</span>
                              <span>
                                {t.replies.length} {t.replies.length === 1 ? 'reply' : 'replies'} ·{' '}
                                {new Date(t.updatedAt).toLocaleDateString()}
                              </span>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
