import React, { useCallback, useEffect, useRef, useState } from 'react';
import { CoinIcon } from './CoinIcon';

export interface CoinFlyRequest {
  amount: number;
  sourcePoint?: { x: number; y: number };
  sourceElement?: HTMLElement | null;
  coinCount?: number;
}

interface ActiveCoinFlight {
  id: number;
  amount: number;
  startX: number;
  startY: number;
  targetX: number;
  targetY: number;
  coins: Array<{
    index: number;
    delayMs: number;
    durationMs: number;
    arcX: number;
    arcY: number;
    spinDeg: number;
    scale: number;
  }>;
}

type FlyListener = (req: CoinFlyRequest) => void;
type PulseListener = (amount: number) => void;

const flyListeners = new Set<FlyListener>();
const pulseListeners = new Set<PulseListener>();
let lastFlightTimestamp = 0;

function emitBalancePulse(amount: number) {
  pulseListeners.forEach((cb) => {
    try {
      cb(amount);
    } catch {
      // ignore listener error
    }
  });
}

/**
 * Trigger the flying gold coins animation (5-8 small gold coins using rivo_coin_tilt.webp)
 * from a source point/element to the visible balance chip in the top bar.
 * Capped at one animation at a time; safe to call from any screen.
 */
export function triggerCoinFly(request: CoinFlyRequest): void {
  if (!request || !Number.isFinite(request.amount) || request.amount <= 0) return;

  // Throttle duplicate triggers within 300ms (e.g. gift:received + wallet:updated arriving together)
  const now = Date.now();
  if (now - lastFlightTimestamp < 300) return;
  lastFlightTimestamp = now;

  if (typeof window === 'undefined' || flyListeners.size === 0) {
    window.setTimeout(() => emitBalancePulse(request.amount), 0);
    return;
  }

  // Respect prefers-reduced-motion
  const prefersReducedMotion =
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  if (prefersReducedMotion) {
    window.setTimeout(() => emitBalancePulse(request.amount), 0);
    return;
  }

  window.setTimeout(() => {
    flyListeners.forEach((cb) => cb(request));
  }, 0);
}

function findBalanceTargetPoint(): { x: number; y: number } {
  if (typeof document === 'undefined' || typeof window === 'undefined') {
    return { x: 280, y: 28 };
  }
  const candidates = Array.from(
    document.querySelectorAll<HTMLElement>('[data-rivo-coin-target="balance"]')
  );
  for (const el of candidates) {
    const rect = el.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0 && rect.top >= -10 && rect.top < window.innerHeight) {
      return {
        x: rect.left + Math.min(24, rect.width * 0.25),
        y: rect.top + rect.height / 2,
      };
    }
  }
  return {
    x: Math.max(40, window.innerWidth - 96),
    y: 28,
  };
}

function resolveSourcePoint(req: CoinFlyRequest): { x: number; y: number } {
  if (req.sourceElement) {
    const rect = req.sourceElement.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) {
      return {
        x: rect.left + rect.width / 2,
        y: rect.top + rect.height / 2,
      };
    }
  }
  if (req.sourcePoint) {
    return req.sourcePoint;
  }
  if (typeof window !== 'undefined') {
    return {
      x: window.innerWidth * 0.5,
      y: window.innerHeight * 0.54,
    };
  }
  return { x: 195, y: 380 };
}

const FlyingCoinSprite: React.FC<{
  startX: number;
  startY: number;
  targetX: number;
  targetY: number;
  arcX: number;
  arcY: number;
  spinDeg: number;
  scale: number;
  delayMs: number;
  durationMs: number;
  onArrive: () => void;
}> = ({
  startX,
  startY,
  targetX,
  targetY,
  arcX,
  arcY,
  spinDeg,
  scale,
  delayMs,
  durationMs,
  onArrive,
}) => {
  const ref = useRef<HTMLDivElement | null>(null);
  const onArriveRef = useRef(onArrive);
  onArriveRef.current = onArrive;

  useEffect(() => {
    const el = ref.current;
    if (!el || typeof el.animate !== 'function') {
      const timer = window.setTimeout(() => onArriveRef.current(), delayMs + durationMs);
      return () => window.clearTimeout(timer);
    }

    const midX = (startX + targetX) * 0.5 + arcX;
    const midY = (startY + targetY) * 0.5 + arcY;
    const halfOffset = 9; // half of 18px coin

    const anim = el.animate(
      [
        {
          transform: `translate3d(${startX - halfOffset}px, ${startY - halfOffset}px, 0) scale(0.45) rotate(0deg)`,
          opacity: 0,
        },
        {
          transform: `translate3d(${startX - halfOffset + arcX * 0.28}px, ${startY - halfOffset + arcY * 0.25}px, 0) scale(${scale}) rotate(${Math.round(spinDeg * 0.25)}deg)`,
          opacity: 1,
          offset: 0.16,
        },
        {
          transform: `translate3d(${midX - halfOffset}px, ${midY - halfOffset}px, 0) scale(${(scale * 1.08).toFixed(2)}) rotate(${Math.round(spinDeg * 0.62)}deg)`,
          opacity: 1,
          offset: 0.56,
        },
        {
          transform: `translate3d(${targetX - halfOffset}px, ${targetY - halfOffset}px, 0) scale(0.68) rotate(${spinDeg}deg)`,
          opacity: 0.92,
          offset: 0.9,
        },
        {
          transform: `translate3d(${targetX - halfOffset}px, ${targetY - halfOffset}px, 0) scale(0.35) rotate(${spinDeg}deg)`,
          opacity: 0,
        },
      ],
      {
        duration: durationMs,
        delay: delayMs,
        easing: 'cubic-bezier(0.22, 0.85, 0.32, 1)',
        fill: 'both',
      }
    );

    let finished = false;
    const handleFinish = () => {
      if (finished) return;
      finished = true;
      onArriveRef.current();
    };
    anim.onfinish = handleFinish;
    anim.oncancel = () => {
      finished = true;
    };

    return () => {
      try {
        anim.cancel();
      } catch {
        // ignore cancel errors
      }
    };
  }, [startX, startY, targetX, targetY, arcX, arcY, spinDeg, scale, delayMs, durationMs]);

  return (
    <div
      ref={ref}
      className="fixed top-0 left-0 pointer-events-none will-change-transform opacity-0"
      aria-hidden="true"
    >
      <CoinIcon
        size="sm"
        variant="tilt"
        alt=""
        className="drop-shadow-[0_2px_6px_rgba(245,197,66,0.65)]"
      />
    </div>
  );
};

/**
 * Global skippable overlay rendering flying gold coins (capped at one flight at a time).
 * Uses transform & opacity only. Tap/click or Escape skips immediately.
 */
export const CoinFlyOverlay: React.FC = () => {
  const [flight, setFlight] = useState<ActiveCoinFlight | null>(null);
  const activeRef = useRef(false);
  const pulseFiredRef = useRef(false);
  const arrivedCountRef = useRef(0);
  const flightIdRef = useRef(0);

  const finishFlight = useCallback((amount: number) => {
    if (!pulseFiredRef.current) {
      pulseFiredRef.current = true;
      emitBalancePulse(amount);
    }
    activeRef.current = false;
    setFlight(null);
  }, []);

  useEffect(() => {
    const handleRequest: FlyListener = (req) => {
      // Cap at ONE animation at a time
      if (activeRef.current) {
        return;
      }

      const start = resolveSourcePoint(req);
      const target = findBalanceTargetPoint();
      const count = Math.min(
        8,
        Math.max(5, req.coinCount ?? (req.amount >= 500 ? 8 : req.amount >= 100 ? 7 : 6))
      );

      const coins = Array.from({ length: count }, (_, index) => {
        const spread = index - (count - 1) / 2;
        return {
          index,
          delayMs: index * 45,
          durationMs: 640 + (index % 3) * 45,
          arcX: spread * 22 + (index % 2 === 0 ? -12 : 14),
          arcY: -34 - Math.abs(spread) * 10 - (index % 2) * 14,
          spinDeg: (index % 2 === 0 ? 1 : -1) * (150 + index * 24),
          scale: 0.92 + (index % 3) * 0.08,
        };
      });

      flightIdRef.current += 1;
      activeRef.current = true;
      pulseFiredRef.current = false;
      arrivedCountRef.current = 0;

      setFlight({
        id: flightIdRef.current,
        amount: req.amount,
        startX: start.x,
        startY: start.y,
        targetX: target.x,
        targetY: target.y,
        coins,
      });
    };

    flyListeners.add(handleRequest);
    return () => {
      flyListeners.delete(handleRequest);
    };
  }, []);

  // Keyboard Escape skip
  useEffect(() => {
    if (!flight) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        finishFlight(flight.amount);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [flight, finishFlight]);

  if (!flight) return null;

  const handleCoinArrive = () => {
    arrivedCountRef.current += 1;
    // Trigger balance pulse as the first coin arrives at the balance pill
    if (!pulseFiredRef.current) {
      pulseFiredRef.current = true;
      emitBalancePulse(flight.amount);
    }
    if (arrivedCountRef.current >= flight.coins.length) {
      activeRef.current = false;
      setFlight(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[130] pointer-events-auto cursor-pointer"
      onClick={() => finishFlight(flight.amount)}
      role="presentation"
      aria-label="Skip coin animation"
    >
      {flight.coins.map((coin) => (
        <FlyingCoinSprite
          key={`${flight.id}-${coin.index}`}
          startX={flight.startX}
          startY={flight.startY}
          targetX={flight.targetX}
          targetY={flight.targetY}
          arcX={coin.arcX}
          arcY={coin.arcY}
          spinDeg={coin.spinDeg}
          scale={coin.scale}
          delayMs={coin.delayMs}
          durationMs={coin.durationMs}
          onArrive={handleCoinArrive}
        />
      ))}
    </div>
  );
};

/**
 * Smoothly counts up the displayed balance and emits a brief pulse state
 * whenever coins are earned or a coin flight arrives.
 */
export function useAnimatedCoinBalance(actualBalance: number): {
  displayBalance: number;
  isPulsing: boolean;
} {
  const safeActual = Number.isFinite(actualBalance) ? Math.max(0, Math.round(actualBalance)) : 0;
  const [displayBalance, setDisplayBalance] = useState(safeActual);
  const [isPulsing, setIsPulsing] = useState(false);

  const prevBalanceRef = useRef(safeActual);
  const displayedRef = useRef(safeActual);
  const rafRef = useRef<number | null>(null);
  const pulseTimerRef = useRef<number | null>(null);

  const triggerPulse = useCallback(() => {
    setIsPulsing(true);
    if (pulseTimerRef.current !== null) {
      window.clearTimeout(pulseTimerRef.current);
    }
    pulseTimerRef.current = window.setTimeout(() => {
      setIsPulsing(false);
      pulseTimerRef.current = null;
    }, 520);
  }, []);

  useEffect(() => {
    const onPulse: PulseListener = () => {
      triggerPulse();
    };
    pulseListeners.add(onPulse);
    return () => {
      pulseListeners.delete(onPulse);
    };
  }, [triggerPulse]);

  useEffect(() => {
    const prev = prevBalanceRef.current;
    prevBalanceRef.current = safeActual;

    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }

    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    if (safeActual <= prev || prefersReducedMotion) {
      displayedRef.current = safeActual;
      setDisplayBalance(safeActual);
      return;
    }

    // Smooth count-up when coins increase
    const from = displayedRef.current;
    const to = safeActual;
    const duration = 480;
    const startTime = performance.now();
    triggerPulse();

    const step = (now: number) => {
      const progress = Math.min(1, (now - startTime) / duration);
      const eased = 1 - Math.pow(1 - progress, 3);
      const nextVal = Math.round(from + (to - from) * eased);
      displayedRef.current = nextVal;
      setDisplayBalance(nextVal);
      if (progress < 1) {
        rafRef.current = requestAnimationFrame(step);
      } else {
        displayedRef.current = to;
        setDisplayBalance(to);
        rafRef.current = null;
      }
    };

    rafRef.current = requestAnimationFrame(step);

    return () => {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, [safeActual, triggerPulse]);

  useEffect(() => {
    return () => {
      if (pulseTimerRef.current !== null) {
        window.clearTimeout(pulseTimerRef.current);
      }
    };
  }, []);

  return { displayBalance, isPulsing };
}
