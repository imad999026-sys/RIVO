import React, { useState } from 'react';
import { Check, Shuffle, Sparkles, X } from 'lucide-react';
import {
  DEFAULT_VOXEL_PRESETS,
  VOXEL_ACCENT_PALETTE,
  VOXEL_HAIR_PALETTE,
  VOXEL_OUTFIT_PALETTE,
  VOXEL_SKIN_PALETTE,
  type VoxelCharacterConfig,
  type VoxelFaceStyle,
  type VoxelHairStyle,
  type VoxelHatType,
} from '../../config/gamesConfig';
import VoxelCharacterCanvas from './VoxelCharacterCanvas';

const HAIR_OPTIONS: { id: VoxelHairStyle; label: string }[] = [
  { id: 'spiky', label: 'Spiky' },
  { id: 'bob', label: 'Bob' },
  { id: 'mohawk', label: 'Mohawk' },
  { id: 'visor', label: 'Visor' },
  { id: 'crown_locks', label: 'Locks' },
];

const HAT_OPTIONS: { id: VoxelHatType; label: string }[] = [
  { id: 'none', label: 'None' },
  { id: 'crown', label: 'Crown' },
  { id: 'cap', label: 'Cap' },
  { id: 'helmet', label: 'Helmet' },
  { id: 'astro', label: 'Astro' },
  { id: 'halo', label: 'Halo' },
];

const FACE_OPTIONS: { id: VoxelFaceStyle; label: string }[] = [
  { id: 'happy', label: 'Happy' },
  { id: 'cool', label: 'Cool' },
  { id: 'focused', label: 'Focused' },
  { id: 'wink', label: 'Wink' },
  { id: 'star', label: 'Star' },
];

function pickRandom<T>(arr: readonly T[]): T {
  return arr[Math.floor(Math.random() * arr.length)];
}

export default function VoxelCharacterEditor({
  initialConfig,
  saving = false,
  onSave,
  onClose,
}: {
  initialConfig: VoxelCharacterConfig;
  saving?: boolean;
  onSave: (cfg: VoxelCharacterConfig) => Promise<void> | void;
  onClose: () => void;
}) {
  const [draft, setDraft] = useState<VoxelCharacterConfig>({ ...initialConfig });

  const handleRandomize = () => {
    setDraft({
      skinColor: pickRandom(VOXEL_SKIN_PALETTE),
      hairStyle: pickRandom(HAIR_OPTIONS).id,
      hairColor: pickRandom(VOXEL_HAIR_PALETTE),
      outfitColor: pickRandom(VOXEL_OUTFIT_PALETTE),
      accentColor: pickRandom(VOXEL_ACCENT_PALETTE),
      hat: pickRandom(HAT_OPTIONS).id,
      face: pickRandom(FACE_OPTIONS).id,
    });
  };

  return (
    <div
      className="fixed inset-0 z-50 h-[100dvh] bg-black/80 flex items-end sm:items-center justify-center p-2.5 sm:p-4"
      style={{
        paddingTop: 'calc(env(safe-area-inset-top) + 10px)',
        paddingBottom: 'calc(env(safe-area-inset-bottom) + 10px)',
      }}
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md max-h-[88dvh] flex flex-col min-h-0 rounded-[24px] bg-[#111A28] border border-[#24364A] shadow-2xl overflow-hidden"
      >
        {/* Fixed Sheet Header */}
        <div className="shrink-0 flex items-center justify-between gap-2 px-4 pt-4 pb-3 border-b border-[#1E2E44]">
          <div className="min-w-0">
            <h3 className="text-base font-display font-black text-white flex items-center gap-1.5">
              <Sparkles className="w-4 h-4 text-[#F5C542] shrink-0" />
              <span className="break-words">3D Game Character</span>
            </h3>
            <p className="text-[11px] text-[#91A1B5]">Drag to rotate · Shown across all 8 3D games</p>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={handleRandomize}
              className="min-h-[44px] px-3 rounded-xl bg-[#0B1220] hover:bg-[#17253B] border border-[#24364A] text-xs font-bold text-[#38B6FF] inline-flex items-center gap-1 cursor-pointer"
            >
              <Shuffle className="w-3.5 h-3.5" />
              <span>Random</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close character editor"
              className="min-w-[44px] min-h-[44px] rounded-xl bg-[#0B1220] hover:bg-[#17253B] border border-[#24364A] text-[#C7D0DA] flex items-center justify-center cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Scrollable Sheet Body */}
        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-4 space-y-4">
          {/* Live 3D Character Preview */}
          <VoxelCharacterCanvas config={draft} heightClass="h-44 sm:h-52" />

          {/* Quick Presets (snap horizontal scroll with edge fade) */}
          <div className="space-y-1.5">
            <p className="text-[11px] font-bold text-[#91A1B5] uppercase tracking-wider">Presets</p>
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar snap-x snap-mandatory rivo-scroll-fade-x pb-0.5 px-1">
              {DEFAULT_VOXEL_PRESETS.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setDraft({ ...p.config })}
                  className="snap-start shrink-0 min-h-[44px] px-3.5 rounded-xl bg-[#0B1220] hover:bg-[#17253B] border border-[#24364A] text-xs font-bold text-[#E2E8F0] cursor-pointer"
                >
                  {p.label}
                </button>
              ))}
            </div>
          </div>

          {/* Skin Tone */}
          <div className="space-y-1.5">
            <p className="text-[11px] font-bold text-[#91A1B5] uppercase tracking-wider">Skin Tone</p>
            <div className="flex flex-wrap gap-2">
              {VOXEL_SKIN_PALETTE.map((hex) => (
                <button
                  key={hex}
                  type="button"
                  onClick={() => setDraft((prev) => ({ ...prev, skinColor: hex }))}
                  style={{ backgroundColor: hex }}
                  className={`w-11 h-11 rounded-full border-2 cursor-pointer transition-transform ${
                    draft.skinColor === hex ? 'border-[#38B6FF] scale-105' : 'border-white/20'
                  }`}
                  aria-label={`Skin color ${hex}`}
                />
              ))}
            </div>
          </div>

          {/* Outfit & Accent */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <p className="text-[11px] font-bold text-[#91A1B5] uppercase tracking-wider">Suit</p>
              <div className="flex flex-wrap gap-2">
                {VOXEL_OUTFIT_PALETTE.map((hex) => (
                  <button
                    key={hex}
                    type="button"
                    onClick={() => setDraft((prev) => ({ ...prev, outfitColor: hex }))}
                    style={{ backgroundColor: hex }}
                    className={`w-11 h-11 rounded-xl border-2 cursor-pointer ${
                      draft.outfitColor === hex ? 'border-white scale-105' : 'border-white/15'
                    }`}
                    aria-label={`Outfit color ${hex}`}
                  />
                ))}
              </div>
            </div>
            <div className="space-y-1.5">
              <p className="text-[11px] font-bold text-[#91A1B5] uppercase tracking-wider">Glow Core</p>
              <div className="flex flex-wrap gap-2">
                {VOXEL_ACCENT_PALETTE.map((hex) => (
                  <button
                    key={hex}
                    type="button"
                    onClick={() => setDraft((prev) => ({ ...prev, accentColor: hex }))}
                    style={{ backgroundColor: hex }}
                    className={`w-11 h-11 rounded-xl border-2 cursor-pointer ${
                      draft.accentColor === hex ? 'border-white scale-105' : 'border-white/15'
                    }`}
                    aria-label={`Accent color ${hex}`}
                  />
                ))}
              </div>
            </div>
          </div>

          {/* Hair Style + Color */}
          <div className="space-y-1.5">
            <p className="text-[11px] font-bold text-[#91A1B5] uppercase tracking-wider">Hair</p>
            <div className="flex flex-wrap gap-1.5">
              {HAIR_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setDraft((prev) => ({ ...prev, hairStyle: opt.id }))}
                  className={`min-h-[44px] px-3 rounded-xl text-xs font-bold border cursor-pointer ${
                    draft.hairStyle === opt.id
                      ? 'bg-[#087FFF] border-[#38B6FF] text-white'
                      : 'bg-[#0B1220] border-[#24364A] text-[#CBD5E1]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
            <div className="flex flex-wrap gap-2 pt-1">
              {VOXEL_HAIR_PALETTE.map((hex) => (
                <button
                  key={hex}
                  type="button"
                  onClick={() => setDraft((prev) => ({ ...prev, hairColor: hex }))}
                  style={{ backgroundColor: hex }}
                  className={`w-11 h-11 rounded-full border-2 cursor-pointer ${
                    draft.hairColor === hex ? 'border-[#38B6FF] scale-105' : 'border-white/20'
                  }`}
                  aria-label={`Hair color ${hex}`}
                />
              ))}
            </div>
          </div>

          {/* Headgear & Expression */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <p className="text-[11px] font-bold text-[#91A1B5] uppercase tracking-wider">Headgear</p>
              <div className="flex flex-wrap gap-1.5">
                {HAT_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setDraft((prev) => ({ ...prev, hat: opt.id }))}
                    className={`min-h-[44px] px-3 rounded-xl text-xs font-bold border cursor-pointer ${
                      draft.hat === opt.id
                        ? 'bg-[#F5C542] border-[#FFE07D] text-[#070A10]'
                        : 'bg-[#0B1220] border-[#24364A] text-[#CBD5E1]'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
            <div className="space-y-1.5">
              <p className="text-[11px] font-bold text-[#91A1B5] uppercase tracking-wider">Expression</p>
              <div className="flex flex-wrap gap-1.5">
                {FACE_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setDraft((prev) => ({ ...prev, face: opt.id }))}
                    className={`min-h-[44px] px-3 rounded-xl text-xs font-bold border cursor-pointer ${
                      draft.face === opt.id
                        ? 'bg-[#087FFF] border-[#38B6FF] text-white'
                        : 'bg-[#0B1220] border-[#24364A] text-[#CBD5E1]'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>

        {/* Sticky Safe-Area Footer */}
        <div
          className="shrink-0 px-4 pt-3 border-t border-[#1E2E44] bg-[#0D1524]"
          style={{ paddingBottom: 'calc(env(safe-area-inset-bottom) + 12px)' }}
        >
          <button
            type="button"
            disabled={saving}
            onClick={() => void onSave(draft)}
            className="w-full min-h-[48px] rounded-2xl rivo-electric-gradient hover:brightness-110 active:scale-[0.98] disabled:opacity-50 text-white text-sm font-extrabold inline-flex items-center justify-center gap-2 shadow-lg cursor-pointer"
          >
            <Check className="w-4 h-4" />
            <span>{saving ? 'Saving Character...' : 'Save 3D Character'}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
