export const BIG_GIFT_CONFIG = {
  /** Single gift unit price must be strictly above this value (price > 49,000) */
  bigGiftUnitPrice: 49_000,
  /** Rolling combo window in milliseconds (same sender + gift + receiver) */
  comboWindowMs: 3_000,
  /** Maximum new server-wide big-gift notifications per sender per minute */
  senderMaxPerMinute: 20,
  /** Rate limit window duration in milliseconds (1 minute) */
  senderRateLimitWindowMs: 60_000,
  /** Duration the banner holds on screen after sliding in (restarts on each combo update) */
  bannerHoldMs: 6_000,
  /** Slide-in duration in ms */
  bannerSlideInMs: 500,
  /** Slide-out duration in ms */
  bannerSlideOutMs: 400,
  /** Maximum number of banners waiting behind the currently displayed banner */
  maxQueuedBanners: 10,
  /** Maximum character length for the optional big-gift public message */
  customMessageMaxChars: 30,
} as const;

export interface GlobalGiftNotificationRecord {
  id: string;
  comboKey?: string;
  comboIdempotencyKey: string;
  senderUid: string;
  senderName: string;
  senderAvatar: string;
  senderVipLevel: number;
  receiverUid: string;
  receiverName: string;
  recipientMode: 'SINGLE' | 'ALL_ON_MIC';
  giftId: string;
  giftName: string;
  giftImageUrl?: string | null;
  giftIconKey?: string | null;
  giftPrice: number;
  quantity: number;
  totalCoins: number;
  roomId: string | null;
  roomTitle: string | null;
  roomIsPrivate: boolean;
  roomHasPassword: boolean;
  roomStatus: 'OPEN' | 'CLOSED' | null;
  invitedUids: string[];
  targetType: 'ROOM' | 'PROFILE';
  customMessage?: string | null;
  createdAt: string;
  updatedAt: string;
  lastSendAtMs: number;
  updateSeq: number;
  appliedTransactionIds?: string[];
  comboTriggered?: boolean;
  isTest?: boolean;
}

export interface BigGiftDebugEvent {
  status: 'CREATED' | 'UPDATED' | 'DELIVERED' | 'SKIPPED';
  notificationId?: string | null;
  comboIdempotencyKey?: string | null;
  senderUid: string;
  senderName: string;
  receiverName?: string;
  giftName: string;
  giftUnitPrice?: number;
  quantity?: number;
  totalCoins: number;
  deliveredCount?: number;
  reason?: string;
  comboTriggered?: boolean;
  isTest?: boolean;
  timestamp: string;
}
