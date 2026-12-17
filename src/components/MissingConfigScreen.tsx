import React from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';
import { RivoLogo } from './RivoBrand';

/**
 * Production-safe fallback screen rendered when required runtime environment variables
 * or Firebase configuration keys are missing. Deliberately never names environment variables
 * on screen — missing variable names are written to the admin Debug Log only.
 */
export function MissingConfigScreen() {
  return (
    <div className="min-h-[100dvh] bg-[#070A10] text-white flex flex-col items-center justify-center p-6">
      <div className="w-full max-w-md rounded-3xl bg-[#111A28] border border-[#24364A] p-7 text-center space-y-5 shadow-2xl">
        <div className="flex justify-center">
          <RivoLogo size="md" showWordmark />
        </div>
        <div className="w-12 h-12 mx-auto rounded-2xl bg-amber-500/15 border border-amber-400/35 flex items-center justify-center text-amber-300">
          <AlertTriangle className="w-6 h-6" />
        </div>
        <div className="space-y-2">
          <h1 className="text-xl font-bold text-white">App configuration is missing</h1>
          <p className="text-xs text-[#91A1B5] leading-relaxed">
            This deployment is missing required startup settings and cannot connect right now.
            Administrators can inspect the Debug Log for configuration details.
          </p>
        </div>
        <button
          type="button"
          onClick={() => window.location.reload()}
          className="inline-flex items-center justify-center gap-2 w-full min-h-[46px] rounded-xl rivo-electric-gradient hover:brightness-110 text-white text-sm font-semibold cursor-pointer transition-all"
        >
          <RotateCcw className="w-4 h-4" />
          <span>Retry</span>
        </button>
      </div>
    </div>
  );
}
