/**
 * Pure Per-Unit Gift Animation Queue & 3-Second Combo Engine
 *
 * Rules:
 * - Every sent gift plays ONCE PER UNIT (`x10` -> 10 plays, `x99` -> 99 plays) in queue.
 * - Deduplicates by base transactionId so optimistic client trigger + WebSocket broadcast
 *   NEVER double-enqueue the same send.
 * - Same gift + same sender + same receiver within 3,000ms increments comboCount (COMBO xN).
 * - Small gifts (< 100 coins per unit) can overlap with 250ms stagger in the overlay;
 *   >= 100 coin gifts play strictly sequentially.
 * - "All on mic" plays once per unit with recipientMode = 'ALL_ON_MIC' ("to all").
 */

import type { ActiveGiftVisual } from '../components/GiftAnimationOverlay';

export const GIFT_COMBO_WINDOW_MS = 3_000;
export const GIFT_SMALL_STAGGER_MS = 250;
export const GIFT_MAX_CONCURRENT_SMALL = 6;
export const GIFT_MAX_UNIT_EXPANSION = 999;

export interface ComboTrackerEntry {
  count: number;
  lastSentAt: number;
  hasPlayedFull: boolean;
  seenIds: string[];
}

export type ComboTrackerMap = Map<string, ComboTrackerEntry>;

export function buildComboKey(visual: {
  gift: { id: string };
  senderName?: string;
  receiverName?: string;
  recipientMode?: 'SINGLE' | 'ALL_ON_MIC';
}): string {
  const sender = (visual.senderName || 'anon').trim().toLowerCase();
  const receiver =
    visual.recipientMode === 'ALL_ON_MIC'
      ? '__all__'
      : (visual.receiverName || 'room').trim().toLowerCase();
  return `${sender}::${receiver}::${visual.gift.id}`;
}

export function enqueueGiftVisualUnits(
  prevQueue: ActiveGiftVisual[],
  incoming: ActiveGiftVisual,
  comboTracker: ComboTrackerMap,
  seenTransactionIds?: Set<string>,
  nowMs = Date.now()
): ActiveGiftVisual[] {
  const baseTxId = (incoming.baseTransactionId || incoming.id || '').trim();
  if (!baseTxId) return prevQueue;

  if (seenTransactionIds?.has(baseTxId)) {
    return prevQueue;
  }
  if (
    prevQueue.some(
      (item) => item.id === baseTxId || item.baseTransactionId === baseTxId
    )
  ) {
    seenTransactionIds?.add(baseTxId);
    return prevQueue;
  }

  // Prune stale combo keys older than 12s
  for (const [k, v] of comboTracker.entries()) {
    if (nowMs - v.lastSentAt > GIFT_COMBO_WINDOW_MS * 4) {
      comboTracker.delete(k);
    }
  }

  const key = buildComboKey(incoming);
  const prevCombo = comboTracker.get(key);
  if (prevCombo && prevCombo.seenIds.includes(baseTxId)) {
    seenTransactionIds?.add(baseTxId);
    return prevQueue;
  }

  let comboCount = Math.max(1, incoming.comboCount || 1);
  let isShortCombo = Boolean(incoming.isShortCombo);

  if (prevCombo && nowMs - prevCombo.lastSentAt <= GIFT_COMBO_WINDOW_MS) {
    comboCount = prevCombo.count + 1;
    isShortCombo = prevCombo.hasPlayedFull;
    comboTracker.set(key, {
      count: comboCount,
      lastSentAt: nowMs,
      hasPlayedFull: true,
      seenIds: [...prevCombo.seenIds.slice(-32), baseTxId],
    });
  } else {
    comboTracker.set(key, {
      count: comboCount,
      lastSentAt: nowMs,
      hasPlayedFull: true,
      seenIds: [baseTxId],
    });
  }

  if (seenTransactionIds) {
    seenTransactionIds.add(baseTxId);
    if (seenTransactionIds.size > 300) {
      const oldest = seenTransactionIds.values().next().value;
      if (oldest) seenTransactionIds.delete(oldest);
    }
  }

  const unitCount = Math.max(
    1,
    Math.min(GIFT_MAX_UNIT_EXPANSION, Math.floor(incoming.quantity || 1))
  );
  const unitPrice = Math.max(0, Number(incoming.gift?.price || 0));
  const totalSendCoins = unitPrice * unitCount;

  const expandedUnits: ActiveGiftVisual[] = [];
  for (let i = 1; i <= unitCount; i++) {
    expandedUnits.push({
      ...incoming,
      id: unitCount === 1 ? baseTxId : `${baseTxId}::unit_${i}`,
      baseTransactionId: baseTxId,
      quantity: 1,
      unitIndex: i,
      totalUnits: unitCount,
      sendTotalCoins: totalSendCoins,
      comboCount,
      // Keep multi-unit sequences crisp after the first unit while still playing every single unit
      isShortCombo: isShortCombo || (unitCount > 1 && i > 1 && unitPrice >= 100),
    });
  }

  return [...prevQueue, ...expandedUnits];
}

// Backwards-compatible alias
export function enqueueGiftVisualWithCombo(
  prevQueue: ActiveGiftVisual[],
  incoming: ActiveGiftVisual,
  comboTracker: ComboTrackerMap,
  nowMs = Date.now()
): ActiveGiftVisual[] {
  return enqueueGiftVisualUnits(prevQueue, incoming, comboTracker, undefined, nowMs);
}
