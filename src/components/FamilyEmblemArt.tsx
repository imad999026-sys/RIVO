import React, { useEffect, useId, useState } from 'react';
import {
  FAMILY_EMBLEM_BY_ID,
  FAMILY_EMBLEM_PRESETS,
  formatFamilyProfileTagName,
  getFamilyTagTierConfig,
  resolveEffectiveFamilyTagTier,
  type FamilyEmblemPreset,
  type FamilyTagTier,
} from '../config/familyConfig';

function EmblemCenterSymbol({
  symbol,
  color,
}: {
  symbol: FamilyEmblemPreset['symbol'];
  color: string;
}) {
  switch (symbol) {
    case 'crown':
      return (
        <path
          d="M28 62L24 38L38 48L50 32L62 48L76 38L72 62H28ZM28 66H72V71H28V66Z"
          fill={color}
        />
      );
    case 'phoenix':
      return (
        <path
          d="M50 28C44 36 32 38 24 34C27 46 35 53 45 55L38 69L50 62L62 69L55 55C65 53 73 46 76 34C68 38 56 36 50 28Z"
          fill={color}
        />
      );
    case 'dragon':
      return (
        <path
          d="M34 68C32 54 40 42 54 38L49 30L64 33L69 44L58 46C55 54 61 60 66 64C56 71 42 72 34 68Z"
          fill={color}
        />
      );
    case 'wolf':
      return (
        <path
          d="M32 32L42 42H58L68 32L66 56L50 70L34 56L32 32ZM41 50L46 53L41 55V50ZM59 50V55L54 53L59 50Z"
          fill={color}
        />
      );
    case 'lion':
      return (
        <path
          d="M50 29L58 34L68 34L66 44L72 52L64 60L62 69L50 65L38 69L36 60L28 52L34 44L32 34L42 34L50 29ZM50 42C44 42 40 46 40 52C40 57 44 60 50 60C56 60 60 57 60 52C60 46 56 42 50 42Z"
          fill={color}
        />
      );
    case 'star':
      return (
        <path
          d="M50 27L56.5 42.5L73 44L60.5 55L64.5 71L50 62.5L35.5 71L39.5 55L27 44L43.5 42.5L50 27Z"
          fill={color}
        />
      );
    case 'bolt':
      return <path d="M55 26L33 53H48L44 74L67 47H52L55 26Z" fill={color} />;
    case 'lotus':
      return (
        <path
          d="M50 30C44 40 43 50 50 60C57 50 56 40 50 30ZM32 42C32 54 38 61 48 64C43 55 39 47 32 42ZM68 42C61 47 57 55 52 64C62 61 68 54 68 42ZM34 67H66V71H34V67Z"
          fill={color}
        />
      );
    case 'moon':
      return (
        <path
          d="M58 31C46 31 36 40 36 52C36 64 46 72 58 72C63 72 67 70 70 67C60 68 50 61 50 51C50 42 57 35 66 34C63 32 61 31 58 31Z"
          fill={color}
        />
      );
    case 'sun':
      return (
        <g fill={color}>
          <circle cx="50" cy="50" r="12" />
          <path d="M50 26L53 34H47L50 26ZM50 74L53 66H47L50 74ZM26 50L34 47V53L26 50ZM74 50L66 47V53L74 50ZM33 33L40 37L37 40L33 33ZM67 67L60 63L63 60L67 67ZM67 33L63 40L60 37L67 33ZM33 67L37 60L40 63L33 67Z" />
        </g>
      );
    case 'eagle':
      return (
        <path
          d="M24 38L44 43L50 33L56 43L76 38L66 53L56 54L50 70L44 54L34 53L24 38Z"
          fill={color}
        />
      );
    case 'sword':
      return (
        <path
          d="M50 25L56 36V56H65V61H54V72H46V61H35V56H44V36L50 25Z"
          fill={color}
        />
      );
    case 'trident':
      return (
        <path
          d="M47 27H53V54H60V34L66 39V59H53V73H47V59H34V39L40 34V54H47V27Z"
          fill={color}
        />
      );
    case 'falcon':
      return (
        <path
          d="M27 46C34 36 44 33 56 33L73 39L60 48L66 64L50 56L35 67L40 51L27 46Z"
          fill={color}
        />
      );
    case 'stag':
      return (
        <path
          d="M34 30L42 42L46 34L48 44H52L54 34L58 42L66 30L62 48L55 56L50 70L45 56L38 48L34 30Z"
          fill={color}
        />
      );
    case 'rose':
      return (
        <path
          d="M50 31C42 31 36 37 36 45C36 53 42 58 48 59V71H52V59C58 58 64 53 64 45C64 37 58 31 50 31ZM50 39C53 39 56 42 56 45C56 49 53 51 50 51C47 51 44 49 44 45C44 42 47 39 50 39Z"
          fill={color}
        />
      );
    case 'owl':
      return (
        <path
          d="M34 33L43 40H57L66 33L65 59L50 70L35 59L34 33ZM43 47A4 4 0 1 0 43 55A4 4 0 1 0 43 47ZM57 47A4 4 0 1 0 57 55A4 4 0 1 0 57 47Z"
          fill={color}
        />
      );
    case 'bear':
      return (
        <path
          d="M34 34A6 6 0 1 1 42 40H58A6 6 0 1 1 66 34C68 41 69 50 64 59L50 69L36 59C31 50 32 41 34 34Z"
          fill={color}
        />
      );
    case 'tiger':
      return (
        <path
          d="M31 35L42 38L50 32L58 38L69 35L65 58L50 70L35 58L31 35ZM40 46H47V50H40V46ZM53 46H60V50H53V46ZM45 57H55V60H45V57Z"
          fill={color}
        />
      );
    case 'butterfly':
      return (
        <path
          d="M47 34H53V68H47V34ZM46 47C34 32 25 38 27 49C29 57 38 60 46 54V47ZM54 47C66 32 75 38 73 49C71 57 62 60 54 54V47Z"
          fill={color}
        />
      );
    case 'anchor':
      return (
        <path
          d="M50 28A5 5 0 1 1 50 38A5 5 0 1 1 50 28ZM47 39H53V44H62V49H53V65C59 64 64 60 66 54L71 57C67 66 59 71 50 71C41 71 33 66 29 57L34 54C36 60 41 64 47 65V49H38V44H47V39Z"
          fill={color}
        />
      );
    case 'griffin':
      return (
        <path
          d="M27 36L45 40L52 29L65 36L58 47L73 50L60 60L50 71L40 60L27 52L37 47L27 36Z"
          fill={color}
        />
      );
    case 'compass':
      return (
        <path
          d="M50 26L56 44L74 50L56 56L50 74L44 56L26 50L44 44L50 26ZM50 45A5 5 0 1 0 50 55A5 5 0 1 0 50 45Z"
          fill={color}
        />
      );
    case 'prism':
    default:
      return (
        <path
          d="M50 26L72 50L50 74L28 50L50 26ZM50 37L39 50L50 63L61 50L50 37Z"
          fill={color}
        />
      );
  }
}

function getShapePath(shape: FamilyEmblemPreset['shape']): string {
  switch (shape) {
    case 'crest':
      return 'M50 6 L88 20 L84 62 Q76 84 50 95 Q24 84 16 62 L12 20 Z';
    case 'hex':
      return 'M50 5 L89 27.5 L89 72.5 L50 95 L11 72.5 L11 27.5 Z';
    case 'diamond':
      return 'M50 4 L93 50 L50 96 L7 50 Z';
    case 'shield':
    default:
      return 'M50 6 L86 18 V52 C86 73 70 86 50 95 C30 86 14 73 14 52 V18 Z';
  }
}

export function FamilyEmblemArt({
  emblemId,
  imageUrl,
  name,
  size = 48,
  className = '',
}: {
  emblemId?: string | null;
  imageUrl?: string | null;
  name?: string;
  size?: number;
  className?: string;
}) {
  const uid = useId().replace(/[^a-zA-Z0-9]/g, '');
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [imageUrl]);

  const preset =
    (emblemId && FAMILY_EMBLEM_BY_ID[emblemId]) || FAMILY_EMBLEM_PRESETS[0];

  if (imageUrl && !imgFailed) {
    return (
      <div
        style={{ width: size, height: size }}
        className={`relative rounded-2xl overflow-hidden shrink-0 border border-white/20 bg-[#0D1625] ${className}`}
      >
        <img
          src={imageUrl}
          alt={name ? `${name} emblem` : 'Family emblem'}
          referrerPolicy="no-referrer"
          draggable={false}
          onError={() => setImgFailed(true)}
          className="w-full h-full object-cover"
        />
      </div>
    );
  }

  const shapePath = getShapePath(preset.shape);

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 100 100"
      role="img"
      aria-label={name ? `${name} family emblem` : preset.name}
      className={`shrink-0 select-none ${className}`}
    >
      <defs>
        <linearGradient id={`famBg_${uid}`} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor={preset.primaryHex} />
          <stop offset="100%" stopColor={preset.secondaryHex} />
        </linearGradient>
        <linearGradient id={`famRim_${uid}`} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor={preset.accentHex} />
          <stop offset="50%" stopColor={preset.primaryHex} />
          <stop offset="100%" stopColor={preset.accentHex} />
        </linearGradient>
        <linearGradient id={`famGloss_${uid}`} x1="0%" y1="0%" x2="0%" y2="100%">
          <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.32" />
          <stop offset="52%" stopColor="#FFFFFF" stopOpacity="0" />
        </linearGradient>
      </defs>

      <path
        d={shapePath}
        fill={`url(#famBg_${uid})`}
        stroke={`url(#famRim_${uid})`}
        strokeWidth="4.5"
        strokeLinejoin="round"
      />
      <path d={shapePath} fill={`url(#famGloss_${uid})`} />
      <EmblemCenterSymbol symbol={preset.symbol} color={preset.accentHex} />
    </svg>
  );
}

function FamilyTierCrestMark({ tier }: { tier: FamilyTagTier }) {
  switch (tier) {
    case 5: // Royal Crown + Celestial Wing Accent
      return (
        <svg
          width="15"
          height="15"
          viewBox="0 0 24 24"
          aria-hidden="true"
          className="shrink-0 drop-shadow-[0_1px_4px_rgba(192,132,252,0.7)]"
        >
          <path
            d="M3 17L5 8L9.5 12L12 5L14.5 12L19 8L21 17H3ZM4 19H20V21H4V19Z"
            fill="url(#rivoRoyalGrad)"
          />
          <defs>
            <linearGradient id="rivoRoyalGrad" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#FEF08A" />
              <stop offset="52%" stopColor="#F472B6" />
              <stop offset="100%" stopColor="#C084FC" />
            </linearGradient>
          </defs>
        </svg>
      );
    case 4: // Diamond Faceted Jewel
      return (
        <svg
          width="14"
          height="14"
          viewBox="0 0 24 24"
          aria-hidden="true"
          className="shrink-0 drop-shadow-[0_1px_4px_rgba(103,232,249,0.75)]"
        >
          <path
            d="M6 4H18L22 10L12 21L2 10L6 4Z"
            fill="url(#rivoDiamondGrad)"
          />
          <path d="M2 10H22M8 4L12 10L16 4M12 10V21" stroke="#E0F2FE" strokeWidth="1.2" opacity="0.8" fill="none" />
          <defs>
            <linearGradient id="rivoDiamondGrad" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#E0F2FE" />
              <stop offset="50%" stopColor="#67E8F9" />
              <stop offset="100%" stopColor="#0284C7" />
            </linearGradient>
          </defs>
        </svg>
      );
    case 3: // Gold Laurel Crest
      return (
        <svg
          width="14"
          height="14"
          viewBox="0 0 24 24"
          aria-hidden="true"
          className="shrink-0 drop-shadow-[0_1px_4px_rgba(250,204,21,0.65)]"
        >
          <path
            d="M12 3L14.8 8.6L21 9.5L16.5 13.8L17.6 20L12 17L6.4 20L7.5 13.8L3 9.5L9.2 8.6L12 3Z"
            fill="url(#rivoGoldGrad)"
          />
          <defs>
            <linearGradient id="rivoGoldGrad" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#FEF08A" />
              <stop offset="55%" stopColor="#F59E0B" />
              <stop offset="100%" stopColor="#D97706" />
            </linearGradient>
          </defs>
        </svg>
      );
    case 2: // Silver Wing Accent
      return (
        <svg
          width="14"
          height="14"
          viewBox="0 0 24 24"
          aria-hidden="true"
          className="shrink-0 drop-shadow-[0_1px_3px_rgba(226,232,240,0.55)]"
        >
          <path
            d="M4 15C6 9 11 5 20 5C17 8 15.5 10 15 12C17 11.5 18.5 11.5 20 12C16 15.5 12 18 6 19L4 15Z"
            fill="url(#rivoSilverGrad)"
          />
          <defs>
            <linearGradient id="rivoSilverGrad" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#FFFFFF" />
              <stop offset="100%" stopColor="#94A3B8" />
            </linearGradient>
          </defs>
        </svg>
      );
    case 1:
    default: // Bronze Filigree Shield Mark
      return (
        <svg
          width="13"
          height="13"
          viewBox="0 0 24 24"
          aria-hidden="true"
          className="shrink-0 drop-shadow-[0_1px_3px_rgba(229,154,84,0.5)]"
        >
          <path
            d="M12 3L19 6.5V12.5C19 16.8 16 19.8 12 21.5C8 19.8 5 16.8 5 12.5V6.5L12 3Z"
            fill="none"
            stroke="#E59A54"
            strokeWidth="2.2"
          />
          <circle cx="12" cy="12" r="2.6" fill="#F6C18B" />
        </svg>
      );
  }
}

/**
 * Compact tappable transparent 5-tier Family Tag rendered beside the Charm badge on Profile headers
 * and Family screens. Zero opaque pill or box fill — uses transparent backdrop + SVG crest + tier typography.
 */
export function FamilyProfileTag({
  familyId,
  name,
  customTagLabel,
  emblemId,
  emblemImageUrl,
  level = 1,
  tagTier,
  onClick,
  className = '',
}: {
  familyId: string;
  name: string;
  customTagLabel?: string | null;
  emblemId?: string | null;
  emblemImageUrl?: string | null;
  level?: number;
  tagTier?: number | null;
  tagBg?: string;
  tagBorder?: string;
  tagText?: string;
  onClick?: (familyId: string) => void;
  className?: string;
}) {
  const effectiveTier = resolveEffectiveFamilyTagTier(level, tagTier);
  const tierCfg = getFamilyTagTierConfig(effectiveTier);
  const shortName = formatFamilyProfileTagName(customTagLabel || name);

  return (
    <button
      type="button"
      onClick={() => onClick?.(familyId)}
      title={`${name} · Lv.${level} (${tierCfg.name} Tier)`}
      style={{
        background: 'transparent',
        filter: `drop-shadow(0 1px 6px ${tierCfg.glowColor})`,
      }}
      className={`h-10 min-w-0 max-w-[168px] px-1 border-0 bg-transparent text-[13px] font-extrabold inline-flex items-center gap-1.5 hover:brightness-115 active:scale-[0.98] transition-all cursor-pointer overflow-hidden ${className}`}
    >
      <FamilyEmblemArt
        emblemId={emblemId}
        imageUrl={emblemImageUrl}
        name={name}
        size={22}
        className="drop-shadow-[0_1px_4px_rgba(0,0,0,0.45)]"
      />
      <FamilyTierCrestMark tier={effectiveTier} />
      <span
        style={{
          backgroundImage: tierCfg.textGradient,
          WebkitBackgroundClip: 'text',
          backgroundClip: 'text',
          color: 'transparent',
        }}
        className="truncate leading-none tracking-tight font-extrabold"
      >
        {shortName}
      </span>
    </button>
  );
}
