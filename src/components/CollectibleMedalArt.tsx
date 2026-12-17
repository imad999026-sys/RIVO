import React, { useId, useState } from 'react';
import {
  Award,
  Camera,
  CircleDot,
  Crown,
  Dices,
  Fish,
  Flag,
  Flame,
  Gift,
  Heart,
  HelpCircle,
  Lock,
  Mic,
  Radio,
  Search,
  Shield,
  Sparkles,
  Star,
  Target,
  TrendingUp,
  Users,
} from 'lucide-react';
import {
  getCollectibleBadgeAssetUrl,
  type CollectibleBadgeTierNumber,
} from '../config/collectibleBadgesConfig';

export interface MedalTierPalette {
  rimLight: string;
  rimMid: string;
  rimDark: string;
  faceTop: string;
  faceBottom: string;
  glowRgba: string;
  iconColor: string;
  dotColor: string;
  label: string;
}

export const MEDAL_TIER_PALETTES: Record<CollectibleBadgeTierNumber | 'event', MedalTierPalette> = {
  1: {
    rimLight: '#F7C699',
    rimMid: '#C6743D',
    rimDark: '#6A3313',
    faceTop: '#3A2116',
    faceBottom: '#1B0E0A',
    glowRgba: 'rgba(217, 130, 68, 0.42)',
    iconColor: '#F5BA86',
    dotColor: '#D98A4E',
    label: 'Tier 1 · Bronze',
  },
  2: {
    rimLight: '#FFFFFF',
    rimMid: '#BCCCE0',
    rimDark: '#5B6E87',
    faceTop: '#243247',
    faceBottom: '#101724',
    glowRgba: 'rgba(186, 212, 245, 0.45)',
    iconColor: '#E5F0FF',
    dotColor: '#C5D6EB',
    label: 'Tier 2 · Silver',
  },
  3: {
    rimLight: '#FFF7C4',
    rimMid: '#F5C451',
    rimDark: '#965D08',
    faceTop: '#3B2C10',
    faceBottom: '#171108',
    glowRgba: 'rgba(245, 196, 81, 0.54)',
    iconColor: '#FFE58F',
    dotColor: '#F5C451',
    label: 'Tier 3 · Gold',
  },
  event: {
    rimLight: '#FFF5BA',
    rimMid: '#E2A9FF',
    rimDark: '#4F46E5',
    faceTop: '#2D1A4A',
    faceBottom: '#0F1326',
    glowRgba: 'rgba(192, 132, 252, 0.55)',
    iconColor: '#FFE699',
    dotColor: '#E2A9FF',
    label: 'Limited Event',
  },
};

export function CollectibleBadgeIcon({
  iconKey,
  className = 'w-5 h-5',
  style,
}: {
  iconKey?: string;
  className?: string;
  style?: React.CSSProperties;
}) {
  switch (iconKey) {
    case 'mic':
      return <Mic className={className} style={style} />;
    case 'flame':
      return <Flame className={className} style={style} />;
    case 'gift':
      return <Gift className={className} style={style} />;
    case 'star':
      return <Star className={className} style={style} />;
    case 'users':
      return <Users className={className} style={style} />;
    case 'camera':
      return <Camera className={className} style={style} />;
    case 'trending':
      return <TrendingUp className={className} style={style} />;
    case 'sparkles':
      return <Sparkles className={className} style={style} />;
    case 'heart':
      return <Heart className={className} style={style} />;
    case 'shield':
      return <Shield className={className} style={style} />;
    case 'radio':
      return <Radio className={className} style={style} />;
    case 'ludo':
      return <Dices className={className} style={style} />;
    case 'carrom':
      return <Target className={className} style={style} />;
    case 'pool':
      return <CircleDot className={className} style={style} />;
    case 'chess':
      return <Crown className={className} style={style} />;
    case 'quiz':
      return <HelpCircle className={className} style={style} />;
    case 'angler':
      return <Fish className={className} style={style} />;
    case 'racer':
      return <Flag className={className} style={style} />;
    case 'detective':
      return <Search className={className} style={style} />;
    default:
      return <Award className={className} style={style} />;
  }
}

export interface CollectibleMedalArtProps {
  badgeId: string;
  name: string;
  tier: CollectibleBadgeTierNumber;
  isLit: boolean;
  isEventBadge?: boolean;
  iconKey?: string;
  accentHex?: string;
  imageUrl?: string | null;
  size?: number;
  showLockWhenUnlit?: boolean;
  showGlow?: boolean;
  className?: string;
}

/**
 * Loads /assets/badges/{id}_{tier}.webp (or custom event imageUrl).
 * If missing or unavailable, renders a polished metallic hexagon medal in SVG
 * (bronze, silver, gold, or event prism) — never a broken image.
 * Unlit state applies grayscale + 50% opacity + a small lock badge.
 */
export function CollectibleMedalArt({
  badgeId,
  name,
  tier,
  isLit,
  isEventBadge = false,
  iconKey = 'star',
  accentHex,
  imageUrl,
  size = 76,
  showLockWhenUnlit = true,
  showGlow = true,
  className = '',
}: CollectibleMedalArtProps) {
  const uid = useId().replace(/:/g, '');
  const resolvedSrc = imageUrl || getCollectibleBadgeAssetUrl(badgeId, tier);
  const [imgState, setImgState] = useState<'loading' | 'loaded' | 'fallback'>('loading');

  // Reset image attempt when badgeId/tier/src changes
  React.useEffect(() => {
    setImgState('loading');
  }, [resolvedSrc]);

  const palette = isEventBadge
    ? MEDAL_TIER_PALETTES.event
    : MEDAL_TIER_PALETTES[tier] || MEDAL_TIER_PALETTES[1];

  const iconSize = Math.max(12, Math.round(size * 0.34));
  const lockSize = Math.max(14, Math.round(size * 0.25));

  return (
    <div
      style={{ width: size, height: size }}
      className={`relative inline-flex items-center justify-center shrink-0 select-none ${className}`}
      aria-label={`${name}${isLit ? ' (Lit)' : ' (Not lit up)'}`}
    >
      {/* Soft radial glow behind lit medals */}
      {isLit && showGlow && (
        <span
          aria-hidden="true"
          style={{
            background: `radial-gradient(circle, ${palette.glowRgba} 0%, transparent 70%)`,
          }}
          className="pointer-events-none absolute -inset-2 rounded-full blur-md"
        />
      )}

      {/* Visual body (grayscale + 50% opacity when unlit) */}
      <div
        className={`relative w-full h-full flex items-center justify-center transition-all duration-200 ${
          isLit ? 'opacity-100' : 'grayscale opacity-50'
        }`}
      >
        {imgState !== 'fallback' && (
          <img
            src={resolvedSrc}
            alt={name}
            referrerPolicy="no-referrer"
            draggable={false}
            onLoad={() => setImgState('loaded')}
            onError={() => setImgState('fallback')}
            className={`w-full h-full object-contain drop-shadow-[0_6px_14px_rgba(0,0,0,0.45)] ${
              imgState === 'loaded' ? 'block' : 'hidden'
            }`}
          />
        )}

        {imgState !== 'loaded' && (
          <div className="relative w-full h-full flex items-center justify-center">
            <svg
              viewBox="0 0 120 120"
              className="w-full h-full overflow-visible drop-shadow-[0_6px_14px_rgba(0,0,0,0.5)]"
              aria-hidden="true"
            >
              <defs>
                <linearGradient id={`rim_${uid}`} x1="12%" y1="6%" x2="88%" y2="94%">
                  <stop offset="0%" stopColor={palette.rimLight} />
                  <stop offset="48%" stopColor={palette.rimMid} />
                  <stop offset="100%" stopColor={palette.rimDark} />
                </linearGradient>
                <linearGradient id={`bevel_${uid}`} x1="85%" y1="10%" x2="15%" y2="92%">
                  <stop offset="0%" stopColor={palette.rimDark} />
                  <stop offset="55%" stopColor={palette.rimMid} />
                  <stop offset="100%" stopColor={palette.rimLight} />
                </linearGradient>
                <radialGradient id={`face_${uid}`} cx="50%" cy="32%" r="68%">
                  <stop offset="0%" stopColor={palette.faceTop} />
                  <stop offset="100%" stopColor={palette.faceBottom} />
                </radialGradient>
                <linearGradient id={`sheen_${uid}`} x1="0%" y1="0%" x2="100%" y2="100%">
                  <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.48" />
                  <stop offset="38%" stopColor="#FFFFFF" stopOpacity="0.06" />
                  <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0" />
                </linearGradient>
                <clipPath id={`innerHex_${uid}`}>
                  <polygon points="60,14 100,37 100,83 60,106 20,83 20,37" />
                </clipPath>
              </defs>

              {/* Outer metallic hexagon rim */}
              <polygon
                points="60,4 109,32 109,88 60,116 11,88 11,32"
                fill={`url(#rim_${uid})`}
              />

              {/* Secondary chamfered metallic bevel */}
              <polygon
                points="60,10 104,35 104,85 60,110 16,85 16,35"
                fill={`url(#bevel_${uid})`}
              />

              {/* Inner recessed medallion face */}
              <polygon
                points="60,14 100,37 100,83 60,106 20,83 20,37"
                fill={`url(#face_${uid})`}
              />

              {/* Subtle thematic radial accent glow inside the face */}
              {accentHex && (
                <circle
                  cx="60"
                  cy="58"
                  r="30"
                  fill={accentHex}
                  fillOpacity="0.16"
                  clipPath={`url(#innerHex_${uid})`}
                />
              )}

              {/* Fine engraved inner ring */}
              <polygon
                points="60,21 94,40.5 94,79.5 60,99 26,79.5 26,40.5"
                fill="none"
                stroke={palette.rimLight}
                strokeOpacity="0.34"
                strokeWidth="1.2"
              />

              {/* Diagonal metallic gloss sheen */}
              <polygon
                points="15,24 85,4 105,36 28,74"
                fill={`url(#sheen_${uid})`}
                clipPath={`url(#innerHex_${uid})`}
              />

              {/* Corner metallic rivets (top & bottom vertices) */}
              <circle cx="60" cy="11" r="2.2" fill={palette.rimLight} fillOpacity="0.85" />
              <circle cx="60" cy="109" r="2.2" fill={palette.rimLight} fillOpacity="0.65" />

              {/* Bottom tier pips inside the hexagon */}
              {!isEventBadge ? (
                <g>
                  {[1, 2, 3].map((p) => {
                    const cx = p === 1 ? 51 : p === 2 ? 60 : 69;
                    const activePip = p <= tier;
                    return (
                      <circle
                        key={p}
                        cx={cx}
                        cy="90"
                        r={activePip ? 2.6 : 1.9}
                        fill={activePip ? palette.rimLight : '#475569'}
                        fillOpacity={activePip ? 0.95 : 0.45}
                      />
                    );
                  })}
                </g>
              ) : (
                <polygon
                  points="60,85 62.4,89.8 67.6,90.5 63.8,94 64.8,99.2 60,96.6 55.2,99.2 56.2,94 52.4,90.5 57.6,89.8"
                  fill="#FFE699"
                />
              )}
            </svg>

            {/* Centered crisp emblem icon */}
            <span
              className="pointer-events-none absolute inset-0 flex items-center justify-center"
              style={{ transform: 'translateY(-3%)' }}
            >
              <CollectibleBadgeIcon
                iconKey={isEventBadge ? 'event' : iconKey}
                style={{
                  width: iconSize,
                  height: iconSize,
                  color: palette.iconColor,
                  filter: isLit ? `drop-shadow(0 2px 6px ${palette.glowRgba})` : undefined,
                }}
              />
            </span>
          </div>
        )}
      </div>

      {/* Small lock indicator on unlit medals */}
      {!isLit && showLockWhenUnlit && (
        <span
          style={{ width: lockSize, height: lockSize }}
          className="absolute bottom-0 right-0 rounded-full bg-[#0C121E]/95 border border-[#33465E] flex items-center justify-center text-[#94A3B8] shadow-md"
          aria-hidden="true"
        >
          <Lock style={{ width: Math.max(8, lockSize * 0.56), height: Math.max(8, lockSize * 0.56) }} />
        </span>
      )}
    </div>
  );
}

/**
 * Renders a shareable spotlight badge card onto an HTMLCanvasElement (1080x1350)
 * containing the spotlight backdrop, hexagonal medal (custom WebP if available,
 * otherwise metallic bronze/silver/gold canvas artwork), badge name, status,
 * user's name, and the RIVO logo.
 */
export async function renderBadgeShareCardBlob(params: {
  badgeId: string;
  badgeName: string;
  tier: CollectibleBadgeTierNumber;
  tierLabel: string;
  isEventBadge?: boolean;
  isLit: boolean;
  description: string;
  statusLine: string;
  username: string;
  rivoId?: string;
  imageUrl?: string | null;
}): Promise<Blob> {
  const W = 1080;
  const H = 1350;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Canvas unavailable for sharing.');
  }

  const palette = params.isEventBadge
    ? MEDAL_TIER_PALETTES.event
    : MEDAL_TIER_PALETTES[params.tier] || MEDAL_TIER_PALETTES[1];

  // 1. Deep spotlight obsidian backdrop
  const bgGrad = ctx.createLinearGradient(0, 0, 0, H);
  bgGrad.addColorStop(0, '#070B14');
  bgGrad.addColorStop(0.45, '#0D1322');
  bgGrad.addColorStop(1, '#05070D');
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, W, H);

  // 2. Volumetric light rays from top center
  ctx.save();
  const rayOriginX = W / 2;
  const rayOriginY = -80;
  for (let i = -3; i <= 3; i++) {
    ctx.beginPath();
    const spread = 140;
    const baseAngle = Math.PI / 2 + i * 0.16;
    ctx.moveTo(rayOriginX, rayOriginY);
    ctx.lineTo(rayOriginX + Math.cos(baseAngle - 0.055) * 1400, rayOriginY + Math.sin(baseAngle - 0.055) * 1400);
    ctx.lineTo(rayOriginX + Math.cos(baseAngle + 0.055) * 1400, rayOriginY + Math.sin(baseAngle + 0.055) * 1400);
    ctx.closePath();
    const rayGrad = ctx.createLinearGradient(rayOriginX, 0, rayOriginX, H * 0.85);
    rayGrad.addColorStop(0, params.isLit ? palette.glowRgba : 'rgba(148,163,184,0.12)');
    rayGrad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = rayGrad;
    ctx.globalAlpha = 0.22 - Math.abs(i) * 0.025 + spread * 0;
    ctx.fill();
  }
  ctx.restore();

  // 3. Soft spotlight halo behind medal
  const cx = W / 2;
  const cy = 500;
  const halo = ctx.createRadialGradient(cx, cy, 40, cx, cy, 340);
  halo.addColorStop(0, params.isLit ? palette.glowRgba : 'rgba(148,163,184,0.16)');
  halo.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = halo;
  ctx.beginPath();
  ctx.arc(cx, cy, 340, 0, Math.PI * 2);
  ctx.fill();

  // 4. Subtle floating dust motes
  ctx.save();
  for (let i = 0; i < 36; i++) {
    const px = ((i * 197 + 83) % (W - 120)) + 60;
    const py = ((i * 313 + 110) % 760) + 90;
    const r = (i % 3) + 1.5;
    ctx.fillStyle = params.isLit ? palette.rimLight : '#94A3B8';
    ctx.globalAlpha = 0.14 + (i % 4) * 0.07;
    ctx.beginPath();
    ctx.arc(px, py, r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();

  // 5. Try loading medal WebP artwork first; otherwise draw high-res metallic hexagon medal
  const assetSrc = params.imageUrl || getCollectibleBadgeAssetUrl(params.badgeId, params.tier);
  let loadedImg: HTMLImageElement | null = null;
  try {
    loadedImg = await new Promise<HTMLImageElement | null>((resolve) => {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.referrerPolicy = 'no-referrer';
      img.onload = () => resolve(img);
      img.onerror = () => resolve(null);
      img.src = assetSrc;
    });
  } catch {
    loadedImg = null;
  }

  ctx.save();
  if (!params.isLit) {
    ctx.filter = 'grayscale(100%) opacity(55%)';
  }
  if (loadedImg) {
    const drawSize = 420;
    ctx.drawImage(loadedImg, cx - drawSize / 2, cy - drawSize / 2, drawSize, drawSize);
  } else {
    const drawHex = (radius: number) => {
      ctx.beginPath();
      for (let i = 0; i < 6; i++) {
        const angle = (Math.PI / 3) * i - Math.PI / 2;
        const x = cx + radius * Math.cos(angle);
        const y = cy + radius * Math.sin(angle);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.closePath();
    };

    // Outer metallic rim
    drawHex(210);
    const rimGrad = ctx.createLinearGradient(cx - 190, cy - 190, cx + 190, cy + 190);
    rimGrad.addColorStop(0, palette.rimLight);
    rimGrad.addColorStop(0.5, palette.rimMid);
    rimGrad.addColorStop(1, palette.rimDark);
    ctx.fillStyle = rimGrad;
    ctx.fill();

    // Inner bevel
    drawHex(188);
    const bevelGrad = ctx.createLinearGradient(cx + 160, cy - 160, cx - 160, cy + 160);
    bevelGrad.addColorStop(0, palette.rimDark);
    bevelGrad.addColorStop(0.5, palette.rimMid);
    bevelGrad.addColorStop(1, palette.rimLight);
    ctx.fillStyle = bevelGrad;
    ctx.fill();

    // Recessed face
    drawHex(172);
    const faceGrad = ctx.createRadialGradient(cx, cy - 45, 18, cx, cy, 180);
    faceGrad.addColorStop(0, palette.faceTop);
    faceGrad.addColorStop(1, palette.faceBottom);
    ctx.fillStyle = faceGrad;
    ctx.fill();

    // Engraved inner stroke
    drawHex(148);
    ctx.strokeStyle = palette.rimLight;
    ctx.globalAlpha = 0.4;
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.globalAlpha = 1;

    // Center star emblem + monogram
    ctx.fillStyle = palette.iconColor;
    ctx.beginPath();
    for (let i = 0; i < 10; i++) {
      const r = i % 2 === 0 ? 64 : 28;
      const a = (Math.PI / 5) * i - Math.PI / 2;
      const sx = cx + r * Math.cos(a);
      const sy = cy - 14 + r * Math.sin(a);
      if (i === 0) ctx.moveTo(sx, sy);
      else ctx.lineTo(sx, sy);
    }
    ctx.closePath();
    ctx.fill();

    // Tier pips
    if (!params.isEventBadge) {
      [1, 2, 3].forEach((p) => {
        const px = cx + (p - 2) * 32;
        ctx.beginPath();
        ctx.arc(px, cy + 94, p <= params.tier ? 9 : 6, 0, Math.PI * 2);
        ctx.fillStyle = p <= params.tier ? palette.rimLight : '#475569';
        ctx.fill();
      });
    }
  }
  ctx.restore();

  // 6. Top RIVO Brand Header
  ctx.fillStyle = '#38B6FF';
  ctx.font = '700 32px system-ui, -apple-system, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('RIVO', cx, 118);

  ctx.fillStyle = '#91A1B5';
  ctx.font = '500 22px system-ui, -apple-system, sans-serif';
  ctx.fillText('COLLECTIBLE BADGE', cx, 156);

  // 7. Badge Title, Tier & Description
  ctx.fillStyle = '#FFFFFF';
  ctx.font = '700 58px system-ui, -apple-system, sans-serif';
  ctx.fillText(params.badgeName, cx, 815, W - 140);

  ctx.fillStyle = palette.rimLight;
  ctx.font = '600 28px system-ui, -apple-system, sans-serif';
  ctx.fillText(params.isEventBadge ? 'Limited Event Badge' : params.tierLabel, cx, 868);

  ctx.fillStyle = '#C7D0DA';
  ctx.font = '400 28px system-ui, -apple-system, sans-serif';
  ctx.fillText(params.description, cx, 932, W - 160);

  // 8. Status divider & line
  ctx.strokeStyle = 'rgba(255,255,255,0.12)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(220, 1005);
  ctx.lineTo(W - 220, 1005);
  ctx.stroke();

  ctx.fillStyle = params.isLit ? '#34D399' : '#91A1B5';
  ctx.font = '600 28px system-ui, -apple-system, sans-serif';
  ctx.fillText(params.statusLine, cx, 1068);

  // 9. User Attribution Footer + RIVO mark
  ctx.fillStyle = '#FFFFFF';
  ctx.font = '700 34px system-ui, -apple-system, sans-serif';
  ctx.fillText(params.username, cx, 1190, W - 180);

  ctx.fillStyle = '#91A1B5';
  ctx.font = '500 22px system-ui, -apple-system, sans-serif';
  ctx.fillText(
    params.rivoId ? `${params.rivoId}  ·  RIVO` : 'Earned on RIVO',
    cx,
    1234
  );

  return await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) resolve(blob);
        else reject(new Error('Could not generate badge share image.'));
      },
      'image/png',
      0.95
    );
  });
}
