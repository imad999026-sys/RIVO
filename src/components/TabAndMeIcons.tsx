import React, { useState } from 'react';
import {
  Home,
  Mic,
  MessageCircle,
  Compass,
  User,
  Crown,
  ShoppingBag,
  Wallet,
  Heart,
} from 'lucide-react';

export type BottomTabIconId = 'home' | 'rooms' | 'chats' | 'discover' | 'me';
export type MeShortcutIconId = 'vip' | 'shop' | 'wallet' | 'home';

export const TAB_ICON_PATHS: Record<BottomTabIconId, string> = {
  home: '/assets/tabs/tab_home.webp',
  rooms: '/assets/tabs/tab_rooms.webp',
  chats: '/assets/tabs/tab_chats.webp',
  discover: '/assets/tabs/tab_discover.webp',
  me: '/assets/tabs/tab_me.webp',
};

export const ME_SHORTCUT_ICON_PATHS: Record<MeShortcutIconId, string> = {
  vip: '/assets/me/me_vip.webp',
  shop: '/assets/me/me_shop.webp',
  wallet: '/assets/me/me_wallet.webp',
  home: '/assets/me/me_home.webp',
};

const TAB_FALLBACK_STYLE: Record<
  BottomTabIconId,
  { Icon: React.ComponentType<{ className?: string }>; gradient: string; glow: string }
> = {
  home: {
    Icon: Home,
    gradient: 'from-[#38B6FF] to-[#087FFF]',
    glow: 'shadow-[0_4px_12px_rgba(8,127,255,0.45)]',
  },
  rooms: {
    Icon: Mic,
    gradient: 'from-[#BC7AFF] to-[#6630EB]',
    glow: 'shadow-[0_4px_12px_rgba(139,92,246,0.45)]',
  },
  chats: {
    Icon: MessageCircle,
    gradient: 'from-[#48E0FF] to-[#0C7AFF]',
    glow: 'shadow-[0_4px_12px_rgba(56,182,255,0.45)]',
  },
  discover: {
    Icon: Compass,
    gradient: 'from-[#FFA848] to-[#E83E76]',
    glow: 'shadow-[0_4px_12px_rgba(244,63,94,0.45)]',
  },
  me: {
    Icon: User,
    gradient: 'from-[#48E6C6] to-[#0E86E0]',
    glow: 'shadow-[0_4px_12px_rgba(20,184,166,0.45)]',
  },
};

const ME_FALLBACK_STYLE: Record<
  MeShortcutIconId,
  { Icon: React.ComponentType<{ className?: string }>; gradient: string; glow: string }
> = {
  vip: {
    Icon: Crown,
    gradient: 'from-[#FFE870] to-[#E08410]',
    glow: 'shadow-[0_6px_16px_rgba(245,196,81,0.4)]',
  },
  shop: {
    Icon: ShoppingBag,
    gradient: 'from-[#FF8660] to-[#E23066]',
    glow: 'shadow-[0_6px_16px_rgba(244,63,94,0.38)]',
  },
  wallet: {
    Icon: Wallet,
    gradient: 'from-[#36E0AC] to-[#0A8A86]',
    glow: 'shadow-[0_6px_16px_rgba(16,185,129,0.38)]',
  },
  home: {
    Icon: Heart,
    gradient: 'from-[#FF9ED4] to-[#7634E8]',
    glow: 'shadow-[0_6px_16px_rgba(192,132,252,0.38)]',
  },
};

interface TabIcon3DProps {
  id: BottomTabIconId;
  size?: number;
  active?: boolean;
  className?: string;
}

export function TabIcon3D({ id, size = 32, active = false, className = '' }: TabIcon3DProps) {
  const [failed, setFailed] = useState(false);

  if (failed) {
    const fb = TAB_FALLBACK_STYLE[id];
    const FallbackIcon = fb.Icon;
    return (
      <span
        style={{ width: size, height: size }}
        className={`inline-flex items-center justify-center rounded-xl bg-gradient-to-br ${fb.gradient} ${
          active ? fb.glow : ''
        } text-white shrink-0 ${className}`}
        aria-hidden="true"
      >
        <FallbackIcon className="w-[58%] h-[58%] drop-shadow-sm" />
      </span>
    );
  }

  return (
    <img
      src={TAB_ICON_PATHS[id]}
      alt=""
      aria-hidden="true"
      width={size}
      height={size}
      draggable={false}
      onError={() => setFailed(true)}
      className={`object-contain select-none pointer-events-none shrink-0 ${className}`}
      style={{ width: size, height: size }}
    />
  );
}

interface MeShortcutIcon3DProps {
  id: MeShortcutIconId;
  size?: number;
  className?: string;
}

export function MeShortcutIcon3D({ id, size = 42, className = '' }: MeShortcutIcon3DProps) {
  const [failed, setFailed] = useState(false);

  if (failed) {
    const fb = ME_FALLBACK_STYLE[id];
    const FallbackIcon = fb.Icon;
    return (
      <span
        style={{ width: size, height: size }}
        className={`inline-flex items-center justify-center rounded-2xl bg-gradient-to-br ${fb.gradient} ${fb.glow} text-white shrink-0 ${className}`}
        aria-hidden="true"
      >
        <FallbackIcon className="w-[54%] h-[54%] drop-shadow-sm" />
      </span>
    );
  }

  return (
    <img
      src={ME_SHORTCUT_ICON_PATHS[id]}
      alt=""
      aria-hidden="true"
      width={size}
      height={size}
      draggable={false}
      onError={() => setFailed(true)}
      className={`object-contain select-none pointer-events-none shrink-0 drop-shadow-[0_6px_12px_rgba(0,0,0,0.42)] ${className}`}
      style={{ width: size, height: size }}
    />
  );
}
