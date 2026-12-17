import React from 'react';
import { Smartphone } from 'lucide-react';

/**
 * Portrait lock overlay for Games on Android phones.
 * Uses CSS @media (orientation: landscape) and (max-height: 540px) via `.rivo-portrait-lock`
 * so desktop monitors are never blocked, while phones rotated to landscape see a friendly prompt.
 */
export function PortraitLockOverlay() {
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Please rotate your phone"
      className="rivo-portrait-lock fixed inset-0 z-[90] h-[100dvh] w-full bg-[#070A10]/96 flex-col items-center justify-center p-6 text-center"
      style={{
        paddingTop: 'calc(env(safe-area-inset-top) + 16px)',
        paddingBottom: 'calc(env(safe-area-inset-bottom) + 16px)',
      }}
    >
      <div className="max-w-xs w-full rounded-3xl bg-[#111A28] border border-[#24364A] p-6 space-y-3 shadow-2xl">
        <div className="w-14 h-14 mx-auto rounded-2xl bg-[#087FFF]/15 border border-[#38B6FF]/40 flex items-center justify-center text-[#38B6FF]">
          <Smartphone className="w-7 h-7" />
        </div>
        <h2 className="text-base font-display font-black text-white">
          Please rotate your phone
        </h2>
        <p className="text-xs text-[#91A1B5] leading-relaxed">
          RIVO Games are designed for portrait mode so every control stays easy to reach.
        </p>
      </div>
    </div>
  );
}
