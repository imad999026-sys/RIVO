import React from 'react';
import { Check, Hand, X } from 'lucide-react';
import {
  VOXEL_HAIR_PALETTE,
  VOXEL_OUTFIT_PALETTE,
  VOXEL_SKIN_PALETTE,
  type VoxelCharacterConfig,
  type VoxelHairStyle,
} from '../../config/gamesConfig';

const HAIR_STYLES: { id: VoxelHairStyle; label: string }[] = [
  { id: 'spiky', label: 'Spiky' },
  { id: 'bob', label: 'Bob' },
  { id: 'mohawk', label: 'Mohawk' },
  { id: 'visor', label: 'Swept' },
  { id: 'crown_locks', label: 'Long' },
];

interface LobbyAvatarQuickEditorProps {
  draft: VoxelCharacterConfig;
  saving?: boolean;
  onChange: (next: VoxelCharacterConfig) => void;
  onWavePreview: () => void;
  onSave: () => void;
  onClose: () => void;
}

/**
 * Compact live avatar customizer drawer shown over the 3D lobby
 * for skin tone, hair style & color, and outfit customization.
 */
export const LobbyAvatarQuickEditor: React.FC<LobbyAvatarQuickEditorProps> = ({
  draft,
  saving = false,
  onChange,
  onWavePreview,
  onSave,
  onClose,
}) => {
  return (
    <div
      className="absolute inset-x-2.5 bottom-2.5 z-40 max-h-[72%] flex flex-col min-h-0 rounded-2xl bg-[#0D1524] border border-[#2C425E] shadow-2xl overflow-hidden"
      onPointerDown={(e) => e.stopPropagation()}
    >
      <div className="shrink-0 flex items-center justify-between gap-2 px-3.5 py-2.5 border-b border-[#1E2E44]">
        <span className="text-xs font-extrabold text-white">Customize 3D Avatar</span>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={onWavePreview}
            className="min-h-[44px] px-3 rounded-xl bg-[#162336] hover:bg-[#1E2F47] border border-[#2C425E] text-[11px] font-bold text-[#F5C542] inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Hand className="w-3.5 h-3.5" />
            <span>Wave</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close avatar customizer"
            className="min-w-[44px] min-h-[44px] rounded-xl bg-[#111A28] hover:bg-[#1A273B] border border-[#24364A] text-[#CBD5E1] flex items-center justify-center cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-3.5 space-y-3">
        {/* Skin Tone */}
        <div className="space-y-1.5">
          <p className="text-[10px] font-bold uppercase tracking-wider text-[#91A1B5]">Skin Tone</p>
          <div className="flex flex-wrap gap-2">
            {VOXEL_SKIN_PALETTE.map((hex) => (
              <button
                key={hex}
                type="button"
                onClick={() => onChange({ ...draft, skinColor: hex })}
                style={{ backgroundColor: hex }}
                aria-label={`Skin tone ${hex}`}
                className={`w-11 h-11 rounded-full border-2 cursor-pointer ${
                  draft.skinColor === hex ? 'border-[#F5C542] scale-105' : 'border-white/25'
                }`}
              />
            ))}
          </div>
        </div>

        {/* Hair Style & Color */}
        <div className="space-y-1.5">
          <p className="text-[10px] font-bold uppercase tracking-wider text-[#91A1B5]">Hair Style</p>
          <div className="flex flex-wrap gap-1.5">
            {HAIR_STYLES.map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => onChange({ ...draft, hairStyle: opt.id })}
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
                onClick={() => onChange({ ...draft, hairColor: hex })}
                style={{ backgroundColor: hex }}
                aria-label={`Hair color ${hex}`}
                className={`w-11 h-11 rounded-full border-2 cursor-pointer ${
                  draft.hairColor === hex ? 'border-[#38B6FF] scale-105' : 'border-white/25'
                }`}
              />
            ))}
          </div>
        </div>

        {/* Outfit Color */}
        <div className="space-y-1.5">
          <p className="text-[10px] font-bold uppercase tracking-wider text-[#91A1B5]">Outfit</p>
          <div className="flex flex-wrap gap-2">
            {VOXEL_OUTFIT_PALETTE.map((hex) => (
              <button
                key={hex}
                type="button"
                onClick={() => onChange({ ...draft, outfitColor: hex })}
                style={{ backgroundColor: hex }}
                aria-label={`Outfit color ${hex}`}
                className={`w-11 h-11 rounded-xl border-2 cursor-pointer ${
                  draft.outfitColor === hex ? 'border-white scale-105' : 'border-white/20'
                }`}
              />
            ))}
          </div>
        </div>
      </div>

      <div
        className="shrink-0 px-3.5 pt-2.5 border-t border-[#1E2E44] bg-[#0B1220]"
        style={{ paddingBottom: 'calc(env(safe-area-inset-bottom) + 12px)' }}
      >
        <button
          type="button"
          disabled={saving}
          onClick={onSave}
          className="w-full min-h-[44px] rounded-xl bg-gradient-to-r from-[#F5C542] via-[#F59E0B] to-[#F5C542] hover:brightness-105 disabled:opacity-50 text-[#070A10] text-xs font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer"
        >
          <Check className="w-4 h-4" />
          <span>{saving ? 'Saving...' : 'Save Avatar'}</span>
        </button>
      </div>
    </div>
  );
};
