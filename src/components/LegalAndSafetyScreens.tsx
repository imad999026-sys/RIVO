import React from 'react';
import { ArrowLeft, BookOpen, FileText, ShieldAlert, ShieldCheck, X } from 'lucide-react';
import { TERMS_CURRENCY_CLAUSE } from '../config/economyConfig';

export type LegalDocTab = 'PRIVACY' | 'TERMS' | 'GUIDELINES' | 'SAFETY';
export type LegalDocKind = LegalDocTab | 'AGE_SAFETY';

function normalizeLegalTab(kind?: LegalDocKind | null): LegalDocTab {
  if (kind === 'TERMS') return 'TERMS';
  if (kind === 'GUIDELINES') return 'GUIDELINES';
  if (kind === 'SAFETY' || kind === 'AGE_SAFETY') return 'SAFETY';
  return 'PRIVACY';
}

export function LegalAndSafetyModal({
  open,
  initialTab = 'PRIVACY',
  docKind,
  onClose,
}: {
  open?: boolean;
  initialTab?: LegalDocTab;
  docKind?: LegalDocKind | null;
  onClose: () => void;
}) {
  const isOpen = typeof open === 'boolean' ? open : Boolean(docKind);
  const resolvedInitialTab = docKind ? normalizeLegalTab(docKind) : initialTab;
  const [tab, setTab] = React.useState<LegalDocTab>(resolvedInitialTab);

  React.useEffect(() => {
    if (isOpen) setTab(resolvedInitialTab);
  }, [isOpen, resolvedInitialTab]);

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-[90] bg-black/80 backdrop-blur-md flex items-center justify-center p-4">
      <div className="w-full max-w-2xl max-h-[88vh] flex flex-col rounded-3xl bg-[#0B111C] border border-[#24364A] shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="px-4 sm:px-6 py-4 bg-[#0F1726] border-b border-[#24364A] flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={onClose}
              aria-label="Back"
              className="w-9 h-9 rounded-xl bg-[#111A28] border border-[#24364A] text-[#C7D0DA] hover:text-white flex items-center justify-center shrink-0 cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
            <div className="min-w-0">
              <h2 className="text-base sm:text-lg font-bold text-white truncate">
                Legal, Privacy &amp; Community Safety
              </h2>
              <p className="text-[11px] text-[#91A1B5] truncate">
                RIVO Play Store Compliance &amp; User Protections
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="w-9 h-9 rounded-xl bg-[#111A28] border border-[#24364A] text-[#91A1B5] hover:text-white flex items-center justify-center shrink-0 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Tabs */}
        <div className="px-4 sm:px-6 py-2.5 bg-[#090F1A] border-b border-[#24364A] flex items-center gap-2 overflow-x-auto shrink-0">
          {(
            [
              { id: 'PRIVACY', label: 'Privacy Policy', icon: ShieldCheck },
              { id: 'TERMS', label: 'Terms of Service', icon: FileText },
              { id: 'GUIDELINES', label: 'Community Guidelines', icon: BookOpen },
              { id: 'SAFETY', label: 'Age & Content Notice', icon: ShieldAlert },
            ] as const
          ).map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`min-h-[36px] px-3.5 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap transition cursor-pointer ${
                  active
                    ? 'bg-[#087FFF] text-white shadow'
                    : 'bg-[#111A28] border border-[#24364A] text-[#91A1B5] hover:text-white'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-5 space-y-5 text-xs sm:text-sm text-[#C7D0DA] leading-relaxed">
          {tab === 'PRIVACY' && (
            <>
              <div>
                <h3 className="text-base font-bold text-white mb-1">RIVO Privacy Policy</h3>
                <p className="text-[11px] text-[#91A1B5]">Last updated: November 2026</p>
              </div>
              <section className="space-y-1.5">
                <h4 className="font-semibold text-white">1. Information We Collect</h4>
                <p>
                  We collect your authentication identity (Google Sign-In or email via Firebase Authentication),
                  your chosen display name, profile avatar, cover photo, voice room participation, direct
                  messages, gift transactions, and moderation reports needed to operate RIVO safely.
                </p>
              </section>
              <section className="space-y-1.5">
                <h4 className="font-semibold text-white">2. Permissions &amp; Device Access</h4>
                <p>
                  Microphone and optional camera permissions are used strictly while you actively sit on a voice
                  or video room seat. Audio streams are not recorded or sold to third parties.
                </p>
              </section>
              <section className="space-y-1.5">
                <h4 className="font-semibold text-white">3. Payments &amp; Billing</h4>
                <p>
                  RIVO Coin packs and VIP plans are verified server-side. On Android Play Store builds, purchases
                  are processed via Google Play Billing. RIVO does not store your card or banking credentials;
                  only verified payment references and RIVO Coin ledger entries are retained for fraud prevention
                  and support.
                </p>
              </section>
              <section className="space-y-1.5">
                <h4 className="font-semibold text-white">4. Account &amp; Data Deletion</h4>
                <p>
                  You can permanently delete your RIVO account and personal data at any time from{' '}
                  <strong className="text-white">Profile &rarr; Settings &rarr; Delete Account</strong>.
                  Deletion removes your profile, private settings, uploaded media, and Firebase Auth identity.
                </p>
              </section>
              <section className="space-y-1.5">
                <h4 className="font-semibold text-white">5. Contact</h4>
                <p>
                  For privacy inquiries or data deletion assistance, contact{' '}
                  <span className="text-[#38B6FF] font-mono">support@rivo.app</span>.
                </p>
              </section>
            </>
          )}

          {tab === 'TERMS' && (
            <>
              <div>
                <h3 className="text-base font-bold text-white mb-1">RIVO Terms of Service</h3>
                <p className="text-[11px] text-[#91A1B5]">Last updated: November 2026</p>
              </div>
              <section className="space-y-1.5">
                <h4 className="font-semibold text-white">1. RIVO Coins, Gifts &amp; Charm</h4>
                <p>
                  {TERMS_CURRENCY_CLAUSE} Gifts, Charm points, User Levels (1–100), and VIP tiers (1–15) are
                  in-app features governed by server-side records. All verified RIVO Coin and VIP purchases are
                  final subject to applicable store refund policies.
                </p>
              </section>
              <section className="space-y-1.5">
                <h4 className="font-semibold text-white">2. Fair Play &amp; Account Integrity</h4>
                <p>
                  Attempting to tamper with RIVO Coin balances, Charm totals, gift transactions, or level progression
                  is strictly prohibited and results in permanent suspension. All economy balances are verified
                  atomically on the server.
                </p>
              </section>
              <section className="space-y-1.5">
                <h4 className="font-semibold text-white">3. Community Conduct</h4>
                <p>
                  Harassment, hate speech, explicit imagery, impersonation, spam, or illegal content in voice
                  rooms, profiles, or chats is strictly forbidden. Users can report or block abusive accounts
                  instantly from any profile, room, or chat thread.
                </p>
              </section>
            </>
          )}

          {tab === 'GUIDELINES' && (
            <>
              <div>
                <h3 className="text-base font-bold text-white mb-1">RIVO Community Guidelines</h3>
                <p className="text-[11px] text-[#91A1B5]">Applies to all voice rooms, video rooms, games, chats, and profiles</p>
              </div>
              <section className="space-y-1.5">
                <h4 className="font-semibold text-white">1. Respect Everyone on Voice &amp; Chat</h4>
                <p>
                  Hate speech, slurs, harassment, bullying, doxxing, or threats in voice rooms, private chats,
                  moments, or game lobbies are strictly prohibited. Room hosts and moderators may mute, kick, or
                  report disruptive participants immediately.
                </p>
              </section>
              <section className="space-y-1.5">
                <h4 className="font-semibold text-white">2. Safe Imagery &amp; Zero Exploitation</h4>
                <p>
                  Sexually explicit images, graphic violence, self-harm promotion, or any form of child
                  exploitation (CSAE) will result in immediate permanent account termination and reporting to
                  relevant authorities. All uploaded avatars, covers, and room backgrounds pass automated safety
                  screening.
                </p>
              </section>
              <section className="space-y-1.5">
                <h4 className="font-semibold text-white">3. No Scams, Spam, or Unfair Play</h4>
                <p>
                  Do not impersonate RIVO staff, solicit off-platform payments, spam links, or exploit bugs in
                  games or gifting. RIVO Coins are an in-app virtual currency with no cash-out value and are
                  never used for real-money gambling or wagering.
                </p>
              </section>
              <section className="space-y-1.5">
                <h4 className="font-semibold text-white">4. Enforcement &amp; Reporting</h4>
                <p>
                  Use the built-in Report and Block actions on any profile, chat thread, or voice room seat.
                  Violations may lead to warnings, temporary mutes, feature restrictions, or permanent bans.
                </p>
              </section>
            </>
          )}

          {tab === 'SAFETY' && (
            <>
              <div className="p-4 rounded-2xl bg-amber-500/10 border border-amber-500/35 space-y-1.5">
                <p className="text-xs font-bold uppercase tracking-wider text-amber-300">
                  Age &amp; Content Rating Notice · 16+ / Teen
                </p>
                <p className="text-xs text-amber-100 leading-relaxed">
                  RIVO is intended for users aged 16 and older (or the minimum digital consent age in your
                  country). RIVO features live voice/video social rooms, user-generated text and profile media,
                  and optional in-app RIVO Coin purchases.
                </p>
              </div>
              <section className="space-y-1.5">
                <h4 className="font-semibold text-white">User-Generated Content (UGC) Safeguards</h4>
                <ul className="list-disc pl-5 space-y-1">
                  <li>Automated image safety moderation on uploaded profile avatars and cover photos.</li>
                  <li>One-tap Block User and Report User tools on every Public Profile, Chat, and Voice Room.</li>
                  <li>Parental Control PIN mode available in Profile &rarr; Settings.</li>
                  <li>Zero tolerance for CSAE, harassment, or non-consensual content.</li>
                </ul>
              </section>
            </>
          )}
        </div>

        {/* Footer */}
        <div className="px-4 sm:px-6 py-3.5 bg-[#0F1726] border-t border-[#24364A] flex justify-end shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[40px] px-5 rounded-xl rivo-electric-gradient text-white text-xs font-bold cursor-pointer"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
