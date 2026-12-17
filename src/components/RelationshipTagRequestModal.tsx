import React, { useState } from 'react';
import { Check, Heart, Loader2, X } from 'lucide-react';
import { RivoAvatar } from './RivoBrand';
import { RelationshipTagIconSvg } from './RelationshipTagIconSvg';
import type { RelationshipTagRequestRecord } from '../types/rivo';

export function RelationshipTagRequestModal({
  request,
  onRespond,
  onDismiss,
}: {
  request: RelationshipTagRequestRecord;
  onRespond: (decision: 'ACCEPT' | 'REJECT') => Promise<void>;
  onDismiss: () => void;
}) {
  const [submitting, setSubmitting] = useState<'ACCEPT' | 'REJECT' | null>(null);

  const handleAction = async (decision: 'ACCEPT' | 'REJECT') => {
    if (submitting) return;
    setSubmitting(decision);
    try {
      await onRespond(decision);
    } finally {
      setSubmitting(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[85] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={onDismiss}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-sm rounded-3xl bg-gradient-to-b from-[#1B0D2E] via-[#130B24] to-[#0B0F1E] border border-[#F5C451]/45 shadow-[0_24px_60px_rgba(0,0,0,0.85)] p-5 space-y-4"
      >
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-[#FCE3A1]">
            <Heart className="w-3.5 h-3.5 text-pink-400 fill-pink-400" />
            <span>Relationship Tag Request</span>
          </span>
          <button
            type="button"
            onClick={onDismiss}
            aria-label="Close tag request"
            className="w-7 h-7 rounded-full bg-white/10 hover:bg-white/15 text-[#E8EEF5] flex items-center justify-center cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Sender & Tag Visual */}
        <div className="flex flex-col items-center text-center gap-3 py-2">
          <div className="relative flex items-center justify-center gap-3">
            <RivoAvatar
              src={request.senderAvatar}
              name={request.senderName}
              size="lg"
            />
            <div className="relative w-14 h-14 flex items-center justify-center bg-transparent">
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 rounded-full blur-lg bg-amber-300/30"
              />
              <RelationshipTagIconSvg
                tagId={request.tagId}
                size={46}
                className="relative drop-shadow-[0_6px_14px_rgba(245,196,81,0.45)]"
              />
            </div>
          </div>

          <div className="space-y-1">
            <h3 className="font-display text-base font-bold text-white">
              {request.senderName} sent you a{' '}
              <span className="text-[#FCE3A1]">{request.tagLabel}</span> tag!
            </h3>
            <p className="text-xs text-[#C7D0DA] leading-relaxed">
              Accept to link the <strong className="text-white">{request.tagLabel}</strong> tag on
              both of your profiles and show your connection when seated side by side.
            </p>
          </div>
        </div>

        {/* Accept / Reject Actions */}
        <div className="grid grid-cols-2 gap-2.5 pt-1">
          <button
            type="button"
            disabled={Boolean(submitting)}
            onClick={() => void handleAction('REJECT')}
            className="min-h-[44px] rounded-xl bg-white/5 hover:bg-red-500/15 border border-white/15 hover:border-red-400/50 text-xs font-bold text-[#E4D5E8] hover:text-red-200 inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            {submitting === 'REJECT' ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <>
                <X className="w-4 h-4" />
                <span>Reject</span>
              </>
            )}
          </button>
          <button
            type="button"
            disabled={Boolean(submitting)}
            onClick={() => void handleAction('ACCEPT')}
            className="min-h-[44px] rounded-xl bg-gradient-to-r from-[#FF4F9A] via-[#EC4899] to-[#DB2777] text-xs font-extrabold text-white shadow-[0_4px_18px_rgba(236,72,153,0.45)] hover:brightness-110 inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            {submitting === 'ACCEPT' ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <>
                <Check className="w-4 h-4" />
                <span>Accept</span>
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
