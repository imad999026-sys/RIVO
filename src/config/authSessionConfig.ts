/**
 * Central Single-Device Session Policy & Security Configuration.
 *
 * Enforced authoritatively on the server for ALL accounts (regular users AND admins).
 */
export type SingleDeviceLoginPolicy = 'latest_wins' | 'block_new';

export const AUTH_SESSION_CONFIG = {
  /**
   * 'latest_wins': newest login wins and immediately signs out the older device.
   * 'block_new': refuses a second login from a different device while a session is active.
   */
  loginPolicy: 'latest_wins' as SingleDeviceLoginPolicy,

  /** Sessions expire automatically after 30 days of inactivity. */
  sessionInactivityTtlMs: 30 * 24 * 60 * 60 * 1000,

  /** Failed login protection: 5 failures within 10 minutes triggers a 15-minute lock. */
  loginRateLimit: {
    maxFailures: 5,
    windowMs: 10 * 60 * 1000,
    lockDurationMs: 15 * 60 * 1000,
  },
} as const;

export const SESSION_REPLACED_MESSAGE = 'Your account was signed in on another device';
export const SESSION_BLOCKED_MESSAGE =
  'This account is already signed in on another device. Sign out there first to sign in here.';
export const SESSION_EXPIRED_MESSAGE =
  'Your session expired after 30 days of inactivity. Please sign in again.';
