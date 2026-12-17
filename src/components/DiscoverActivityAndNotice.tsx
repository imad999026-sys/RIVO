import React, { useCallback, useEffect, useState } from 'react';
import { Bell, Sparkles } from 'lucide-react';
import { apiRequest } from '../lib/api';
import type {
  MarriageProposalRecord,
  OfficialMessageRecord,
  RivoEvent,
  WeddingRingItem,
} from '../types/rivo';
import { RivoAvatar } from './RivoBrand';
import { RingCollectionArtwork } from './RingCollectionArtwork';

interface DiscoverNoticeTabProps {
  incomingProposals: MarriageProposalRecord[];
  proposalRings: WeddingRingItem[];
  onOpenProposal: (proposal: MarriageProposalRecord) => void;
  onOpenUserProfile: (uid: string) => void;
}

export const DiscoverNoticeTab: React.FC<DiscoverNoticeTabProps> = ({
  incomingProposals,
  proposalRings,
  onOpenProposal,
}) => {
  const [officialMessages, setOfficialMessages] = useState<OfficialMessageRecord[]>([]);
  const [events, setEvents] = useState<RivoEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [markingRead, setMarkingRead] = useState(false);

  const loadNotices = useCallback(async () => {
    setLoading(true);
    try {
      const [msgRes, evRes] = await Promise.all([
        apiRequest<{ messages: OfficialMessageRecord[] }>('/api/official-messages').catch(() => ({
          messages: [],
        })),
        apiRequest<{ events: RivoEvent[] }>('/api/events').catch(() => ({ events: [] })),
      ]);
      setOfficialMessages(Array.isArray(msgRes.messages) ? msgRes.messages : []);
      setEvents(Array.isArray(evRes.events) ? evRes.events : []);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadNotices();
  }, [loadNotices]);

  const handleMarkAllRead = async () => {
    if (markingRead) return;
    setMarkingRead(true);
    try {
      await apiRequest('/api/official-messages/read', { method: 'POST' });
      setOfficialMessages((prev) => prev.map((m) => ({ ...m, read: true })));
    } finally {
      setMarkingRead(false);
    }
  };

  const unreadCount = officialMessages.filter((m) => !m.read).length;

  return (
    <div className="space-y-4">
      {/* Pending Marriage Proposals */}
      {incomingProposals.length > 0 && (
        <section className="rounded-2xl bg-gradient-to-r from-[#3B0764]/85 via-[#261142] to-[#111A28] border border-pink-400/50 p-4 space-y-3">
          <div className="flex items-center gap-2 text-xs font-extrabold uppercase tracking-wider text-pink-200">
            <Sparkles className="w-4 h-4 text-[#F5C451]" />
            <span>Pending Proposals ({incomingProposals.length})</span>
          </div>
          {incomingProposals.map((p) => {
            const ring = proposalRings.find((r) => r.ringId === p.ringId) || null;
            return (
              <div
                key={p.proposalId}
                className="rounded-xl bg-black/35 border border-white/10 p-3 flex flex-wrap items-center justify-between gap-3"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <RivoAvatar src={p.senderAvatar} name={p.senderName} size="md" />
                  {ring && <RingCollectionArtwork ring={ring} size="xs" />}
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-white truncate">
                      {p.senderName} proposed to you!
                    </p>
                    <p className="text-xs text-pink-200/85 truncate">
                      “{p.message || 'Will you be my CP on RIVO?'}”
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => onOpenProposal(p)}
                  className="min-h-[40px] px-4 rounded-xl bg-gradient-to-r from-pink-500 to-amber-500 text-white text-xs font-extrabold cursor-pointer shrink-0"
                >
                  Open
                </button>
              </div>
            );
          })}
        </section>
      )}

      {/* Official RIVO Notices */}
      <section className="rounded-2xl bg-[#111A28] border border-[#24364A] overflow-hidden">
        <div className="px-4 py-3 border-b border-[#24364A]/80 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Bell className="w-4 h-4 text-[#38B6FF]" />
            <h2 className="text-sm font-bold text-white">RIVO Official Notices</h2>
            {unreadCount > 0 && (
              <span className="px-2 py-0.5 rounded-full bg-[#087FFF] text-white text-[10px] font-bold font-mono-num">
                {unreadCount}
              </span>
            )}
          </div>
          {unreadCount > 0 && (
            <button
              type="button"
              disabled={markingRead}
              onClick={() => void handleMarkAllRead()}
              className="text-xs font-semibold text-[#38B6FF] hover:text-white cursor-pointer"
            >
              Mark all read
            </button>
          )}
        </div>

        {loading ? (
          <div className="p-4 space-y-2.5">
            {[0, 1, 2].map((i) => (
              <div key={i} className="h-16 rounded-xl bg-[#0C1420] animate-pulse" />
            ))}
          </div>
        ) : officialMessages.length === 0 ? (
          <div className="p-8 text-center text-xs text-[#91A1B5]">
            No official notices yet. Daily login receipts, reward notices, and system updates appear here.
          </div>
        ) : (
          <div className="divide-y divide-[#24364A]/60">
            {officialMessages.slice(0, 25).map((msg) => (
              <div
                key={msg.id}
                className={`px-4 py-3.5 space-y-1 ${!msg.read ? 'bg-[#087FFF]/8' : ''}`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    {!msg.read && <span className="w-2 h-2 rounded-full bg-[#38B6FF] shrink-0" />}
                    <p className="text-sm font-semibold text-white truncate">{msg.title}</p>
                  </div>
                  <span className="text-[10px] font-mono-num text-[#91A1B5] shrink-0">
                    {new Date(msg.createdAt).toLocaleDateString(undefined, {
                      month: 'short',
                      day: 'numeric',
                    })}
                  </span>
                </div>
                <p className="text-xs text-[#C7D0DA] leading-relaxed">{msg.body}</p>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Live Events & Announcements */}
      {events.length > 0 && (
        <section className="rounded-2xl bg-[#111A28] border border-[#24364A] p-4 space-y-3">
          <h3 className="text-sm font-bold text-white">Live Events &amp; Announcements</h3>
          <div className="space-y-2.5">
            {events.slice(0, 5).map((ev) => (
              <div
                key={ev.id}
                className="rounded-xl bg-[#0B121E] border border-[#24364A]/80 p-3 space-y-1"
              >
                <div className="flex items-center justify-between gap-2">
                  <p className="text-sm font-semibold text-white truncate">{ev.title}</p>
                  <span className="text-[10px] font-bold uppercase tracking-wider text-[#38B6FF] shrink-0">
                    {ev.category || 'LIVE'}
                  </span>
                </div>
                {ev.description && (
                  <p className="text-xs text-[#91A1B5] line-clamp-2">{ev.description}</p>
                )}
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
};
