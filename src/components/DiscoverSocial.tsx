import React, { useEffect, useState } from 'react';
import { apiRequest, rivoSocket } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { MarriageHallScreen } from './MarriageHallScreen';
import { ProposalOverlayModal } from './ProposalOverlayModal';
import { DiscoverNoticeTab } from './DiscoverActivityAndNotice';
import { FamilySystemHub } from './FamilySystemHub';
import { MomentsSystem } from './MomentsSystem';
import type {
  MarriageHallOverview,
  MarriageProposalRecord,
  ServerCoupleBannerPayload,
  VoiceRoom,
  WeddingRingItem,
} from '../types/rivo';

export type DiscoverSubTab = 'NOTICE' | 'MOMENTS' | 'FAMILIES' | 'MARRIAGE';

export function DiscoverSocial({
  initialSubTab,
  onClearInitialSubTab,
  initialFamilyId,
  onClearInitialFamilyId,
  onOpenUserProfile,
  onOpenCoupleProfile,
  onOpenCoupleHome,
  onEnterWeddingRoom,
  onJoinRoom,
  onOpenRankings,
  onOpenGames,
  onOpenWallet,
  onCeremonyStarted,
}: {
  initialSubTab?: DiscoverSubTab | null;
  onClearInitialSubTab?: () => void;
  initialFamilyId?: string | null;
  onClearInitialFamilyId?: () => void;
  onOpenUserProfile: (uid: string) => void;
  onOpenCoupleProfile: (marriageId: string) => void;
  onOpenCoupleHome: () => void;
  onEnterWeddingRoom: (weddingId: string) => void;
  onJoinRoom?: (roomId: string) => void;
  onOpenRankings?: (tab?: 'GIFT' | 'CHARM' | 'VIP' | 'ROOMS' | 'FAMILY') => void;
  onOpenGames?: () => void;
  onOpenWallet: () => void;
  onCeremonyStarted?: (banner: ServerCoupleBannerPayload) => void;
}) {
  const { rivoUser, refreshAccount } = useAuth();
  const [subTab, setSubTab] = useState<DiscoverSubTab>(initialSubTab || 'NOTICE');
  const [pendingProposals, setPendingProposals] = useState<MarriageProposalRecord[]>([]);
  const [proposalRings, setProposalRings] = useState<WeddingRingItem[]>([]);
  const [activeProposalModal, setActiveProposalModal] = useState<MarriageProposalRecord | null>(
    null
  );
  const [statusNotice, setStatusNotice] = useState<string | null>(null);

  useEffect(() => {
    if (initialSubTab) {
      setSubTab(initialSubTab);
      onClearInitialSubTab?.();
    }
  }, [initialSubTab, onClearInitialSubTab]);

  useEffect(() => {
    if (initialFamilyId) {
      setSubTab('FAMILIES');
    }
  }, [initialFamilyId]);

  const flashNotice = (msg: string) => {
    setStatusNotice(msg);
    window.setTimeout(() => setStatusNotice((curr) => (curr === msg ? null : curr)), 3500);
  };

  // Fetch pending incoming proposals so they surface immediately in Notice & modal
  useEffect(() => {
    if (!rivoUser) return;
    let active = true;
    const loadProposals = async () => {
      try {
        const res = await apiRequest<MarriageHallOverview>('/api/marriage/hall');
        if (!active) return;
        setPendingProposals(res.incomingProposals || []);
        setProposalRings(res.ringCatalog || []);
      } catch {
        // Non-blocking
      }
    };
    void loadProposals();
    const unsub = rivoSocket.subscribe((msg) => {
      if (msg.type === 'marriage:proposal_received' && msg.proposal) {
        void loadProposals();
        setActiveProposalModal(msg.proposal as MarriageProposalRecord);
      } else if (msg.type === 'marriage:updated') {
        void loadProposals();
      }
    });
    return () => {
      active = false;
      unsub();
    };
  }, [rivoUser?.uid]);

  if (!rivoUser) return null;

  return (
    <div className="space-y-4">
      {/* Discover Top Tab Bar: Notice | Moments | Family | Wedding Hall */}
      <div className="rounded-2xl bg-[#111A28] border border-[#24364A] p-1 grid grid-cols-4 gap-1">
        {(
          [
            { id: 'NOTICE', label: 'Notice' },
            { id: 'MOMENTS', label: 'Moments' },
            { id: 'FAMILIES', label: 'Family' },
            { id: 'MARRIAGE', label: 'Wedding Hall' },
          ] as { id: DiscoverSubTab; label: string }[]
        ).map((tab) => {
          const active = subTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setSubTab(tab.id)}
              className={`min-h-[42px] px-1.5 rounded-xl text-[11px] sm:text-sm font-bold transition cursor-pointer whitespace-nowrap relative ${
                active
                  ? 'rivo-electric-gradient text-white shadow-sm'
                  : 'text-[#91A1B5] hover:text-white'
              }`}
            >
              {tab.label}
              {tab.id === 'NOTICE' && pendingProposals.length > 0 && (
                <span className="ml-1 inline-flex items-center justify-center min-w-[16px] h-4 px-1 rounded-full bg-pink-500 text-white text-[9px] font-extrabold align-middle">
                  {pendingProposals.length}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {statusNotice && (
        <div className="rounded-xl bg-[#087FFF]/15 border border-[#38B6FF]/40 px-3.5 py-2.5 text-xs font-semibold text-white">
          {statusNotice}
        </div>
      )}

      {/* 1. NOTICE TAB */}
      {subTab === 'NOTICE' && (
        <DiscoverNoticeTab
          incomingProposals={pendingProposals}
          proposalRings={proposalRings}
          onOpenProposal={(p) => setActiveProposalModal(p)}
          onOpenUserProfile={onOpenUserProfile}
        />
      )}

      {/* 2. MOMENTS TAB */}
      {subTab === 'MOMENTS' && (
        <MomentsSystem
          rivoUser={rivoUser}
          mode="feed"
          onOpenUserProfile={onOpenUserProfile}
        />
      )}

      {/* 3. FAMILY TAB */}
      {subTab === 'FAMILIES' && (
        <FamilySystemHub
          initialFamilyId={initialFamilyId}
          onClearInitialFamilyId={onClearInitialFamilyId}
          onOpenUserProfile={onOpenUserProfile}
          onJoinRoom={onJoinRoom}
          onOpenRankings={() => onOpenRankings?.('FAMILY')}
          onOpenGames={onOpenGames}
          onOpenWallet={onOpenWallet}
        />
      )}

      {/* 4. WEDDING HALL TAB */}
      {subTab === 'MARRIAGE' && (
        <MarriageHallScreen
          onOpenUserProfile={onOpenUserProfile}
          onOpenCoupleProfile={onOpenCoupleProfile}
          onOpenCoupleHome={onOpenCoupleHome}
          onEnterWeddingRoom={onEnterWeddingRoom}
          onOpenWallet={onOpenWallet}
          onCeremonyStarted={onCeremonyStarted}
        />
      )}

      {/* Full-Screen Proposal Modal with Accept & Reject Animations */}
      {activeProposalModal && (() => {
        const matchedRing =
          proposalRings.find((r) => r.ringId === activeProposalModal.ringId) || proposalRings[0];
        if (!matchedRing) return null;
        return (
          <ProposalOverlayModal
            proposal={activeProposalModal}
            ring={matchedRing}
            currentUid={rivoUser.uid}
            onRespond={async (decision) => {
              await apiRequest(
                `/api/marriage/proposals/${encodeURIComponent(activeProposalModal.proposalId)}/respond`,
                {
                  method: 'POST',
                  body: { decision },
                }
              );
              setPendingProposals((prev) =>
                prev.filter((item) => item.proposalId !== activeProposalModal.proposalId)
              );
              void refreshAccount();
              if (decision === 'ACCEPT') {
                flashNotice('Congratulations! Your Couple / Marriage bond is now active.');
              }
            }}
            onClose={() => setActiveProposalModal(null)}
            onAcceptedOpenCoupleHome={() => {
              setActiveProposalModal(null);
              onOpenCoupleHome();
            }}
          />
        );
      })()}
    </div>
  );
}
