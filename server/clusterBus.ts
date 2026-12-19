/**
 * Multi-Instance Realtime Event Bus & Deduplication Layer for RIVO.
 *
 * - Single-instance mode (default when no Redis URL is configured): delivers locally only.
 * - Multi-instance mode (when REDIS_URL or UPSTASH_REDIS_REST_URL is configured):
 *   publishes compact event envelopes across Render backend instances with:
 *     * Unique `instanceId` to suppress self-echoes
 *     * Bounded TTL deduplication cache (`eventId`) to prevent duplicate events during reconnects
 *     * Optional pluggable transport adapter (for native Redis Pub/Sub or Upstash Redis)
 *
 * Never exposes Redis URLs, tokens, or secrets in logs.
 */
import crypto from 'crypto';
import os from 'os';

export interface ClusterBusEnvelope {
  eventId: string;
  originInstanceId: string;
  scope: 'room' | 'user' | 'game_voice' | 'global' | 'presence';
  targetId?: string;
  excludeUid?: string;
  payload: Record<string, unknown>;
  tsMs: number;
}

export interface ClusterBusTransport {
  name: string;
  publish: (channel: string, rawJson: string) => Promise<void> | void;
  subscribe: (channel: string, onMessage: (rawJson: string) => void) => Promise<() => void> | (() => void);
  ping?: () => Promise<boolean>;
  close?: () => Promise<void> | void;
}

export interface RedisClientLike {
  publish: (channel: string, message: string) => Promise<number>;
  subscribe: (channel: string) => Promise<unknown>;
  unsubscribe?: (channel: string) => Promise<unknown>;
  ping?: () => Promise<string>;
  quit?: () => Promise<unknown>;
  disconnect?: () => void;
  on: (event: string, listener: (...args: unknown[]) => void) => unknown;
  removeListener?: (event: string, listener: (...args: unknown[]) => void) => unknown;
}

export type RedisConnectionState =
  | 'NOT_CONFIGURED'
  | 'DRIVER_MISSING'
  | 'REST_ONLY_NO_PUBSUB'
  | 'CONNECTION_FAILED'
  | 'CONNECTED'
  | 'LOCAL_ONLY';

export interface RedisHealthReport {
  configured: boolean;
  connected: boolean;
  mode: string;
  state: RedisConnectionState;
  latencyMs: number | null;
  reason: string | null;
  channel: string;
  publishedCount: number;
  receivedRemoteCount: number;
  dedupedCount: number;
}

const DEFAULT_CHANNEL = 'rivo:realtime:v1';
const DEDUPE_TTL_MS = 60_000;
const DEDUPE_MAX_ENTRIES = 10_000;

function sanitizeRedisError(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err || 'Unknown Redis error');
  return raw
    .replace(/rediss?:\/\/[^\s'"]+/gi, 'redis://[REDACTED]')
    .replace(/(password|token|auth)=[^\s&;'"]+/gi, '$1=[REDACTED]')
    .slice(0, 200);
}

/**
 * Builds a real Redis Pub/Sub transport from dedicated publisher & subscriber clients
 * (never shares one client between publish and subscribe).
 */
export function createRedisPubSubTransport(params: {
  pubClient: RedisClientLike;
  subClient: RedisClientLike;
  name?: string;
}): ClusterBusTransport {
  const { pubClient, subClient, name = 'redis-pubsub' } = params;
  return {
    name,
    publish: async (channel: string, rawJson: string) => {
      await pubClient.publish(channel, rawJson);
    },
    subscribe: async (channel: string, onMessage: (rawJson: string) => void) => {
      const listener = (...args: unknown[]) => {
        const msgChannel = String(args[0] ?? '');
        const message = String(args[1] ?? '');
        if (msgChannel === channel && message) {
          onMessage(message);
        }
      };
      subClient.on('message', listener);
      await subClient.subscribe(channel);
      return () => {
        try {
          subClient.removeListener?.('message', listener);
        } catch {
          // ignore
        }
        try {
          void subClient.unsubscribe?.(channel);
        } catch {
          // ignore
        }
      };
    },
    ping: async () => {
      if (typeof pubClient.ping !== 'function') return false;
      const res = await pubClient.ping();
      return String(res || '').toUpperCase() === 'PONG';
    },
    close: async () => {
      try {
        await Promise.allSettled([
          typeof pubClient.quit === 'function' ? pubClient.quit() : Promise.resolve(),
          typeof subClient.quit === 'function' ? subClient.quit() : Promise.resolve(),
        ]);
      } catch {
        // ignore
      }
      try {
        pubClient.disconnect?.();
        subClient.disconnect?.();
      } catch {
        // ignore
      }
    },
  };
}

export class RivoClusterBus {
  public readonly instanceId: string;
  private readonly channel: string;
  private readonly seenEvents = new Map<string, number>();
  private readonly handlers = new Set<(env: ClusterBusEnvelope) => void>();
  private transport: ClusterBusTransport | null = null;
  private unsubscribeTransport: (() => void) | null = null;
  private connectionState: RedisConnectionState = 'LOCAL_ONLY';
  private lastErrorReason: string | null = null;
  private publishedCount = 0;
  private receivedRemoteCount = 0;
  private dedupedCount = 0;
  private publishErrorCount = 0;
  private cleanupTimer: ReturnType<typeof setInterval>;

  constructor(options?: { instanceId?: string; channel?: string }) {
    this.instanceId =
      options?.instanceId ||
      `${os.hostname().slice(0, 16)}:${process.pid}:${crypto.randomBytes(4).toString('hex')}`;
    this.channel = options?.channel || DEFAULT_CHANNEL;
    this.cleanupTimer = setInterval(() => this.pruneSeenEvents(), 30_000);
    if (typeof this.cleanupTimer.unref === 'function') {
      this.cleanupTimer.unref();
    }
  }

  private pruneSeenEvents() {
    const cutoff = Date.now() - DEDUPE_TTL_MS;
    for (const [id, ts] of this.seenEvents.entries()) {
      if (ts < cutoff) this.seenEvents.delete(id);
    }
    if (this.seenEvents.size > DEDUPE_MAX_ENTRIES) {
      const overflow = this.seenEvents.size - Math.floor(DEDUPE_MAX_ENTRIES * 0.8);
      let removed = 0;
      for (const k of this.seenEvents.keys()) {
        this.seenEvents.delete(k);
        if (++removed >= overflow) break;
      }
    }
  }

  public isDuplicateOrRecord(eventId: string, nowMs = Date.now()): boolean {
    if (!eventId) return false;
    const prev = this.seenEvents.get(eventId);
    if (prev !== undefined && nowMs - prev <= DEDUPE_TTL_MS) {
      this.dedupedCount += 1;
      return true;
    }
    this.seenEvents.set(eventId, nowMs);
    if (this.seenEvents.size > DEDUPE_MAX_ENTRIES) {
      this.pruneSeenEvents();
    }
    return false;
  }

  public onRemoteEvent(handler: (env: ClusterBusEnvelope) => void): () => void {
    this.handlers.add(handler);
    return () => this.handlers.delete(handler);
  }

  public async attachTransport(transport: ClusterBusTransport): Promise<void> {
    await this.detachTransport();
    this.transport = transport;
    this.unsubscribeTransport = await transport.subscribe(this.channel, (rawJson) => {
      this.handleIncomingRaw(rawJson);
    });
    this.connectionState = 'CONNECTED';
    this.lastErrorReason = null;
  }

  public async detachTransport(): Promise<void> {
    const prevTransport = this.transport;
    if (this.unsubscribeTransport) {
      try {
        this.unsubscribeTransport();
      } catch {
        // ignore
      }
      this.unsubscribeTransport = null;
    }
    this.transport = null;
    if (prevTransport?.close) {
      try {
        await prevTransport.close();
      } catch {
        // ignore
      }
    }
    this.connectionState = 'LOCAL_ONLY';
  }

  /**
   * Connects to real Redis Pub/Sub when REDIS_URL is configured and `ioredis` is installed.
   * Never simulates or fakes a connected Redis bus.
   */
  public async autoConnectRedisIfConfigured(): Promise<RedisHealthReport> {
    if (this.transport) {
      return this.checkHealth();
    }
    const redisUrl = String(process.env.REDIS_URL || '').trim();
    const hasUpstashRest = Boolean(
      String(process.env.UPSTASH_REDIS_REST_URL || '').trim() &&
        String(process.env.UPSTASH_REDIS_REST_TOKEN || '').trim()
    );

    if (!redisUrl) {
      if (hasUpstashRest) {
        this.connectionState = 'REST_ONLY_NO_PUBSUB';
        this.lastErrorReason =
          'UPSTASH_REDIS_REST_URL supports HTTP state sync only; set REDIS_URL for true WebSocket Pub/Sub.';
      } else {
        this.connectionState = 'NOT_CONFIGURED';
        this.lastErrorReason = 'REDIS_URL is not configured.';
      }
      return this.checkHealth();
    }

    let IoRedisCtor: (new (url: string, opts: Record<string, unknown>) => RedisClientLike) | null = null;
    try {
      const modName = 'ioredis';
      const mod = (await import(/* @vite-ignore */ modName)) as {
        default?: new (url: string, opts: Record<string, unknown>) => RedisClientLike;
        Redis?: new (url: string, opts: Record<string, unknown>) => RedisClientLike;
      };
      IoRedisCtor = mod.default || mod.Redis || null;
    } catch {
      this.connectionState = 'DRIVER_MISSING';
      this.lastErrorReason =
        'The "ioredis" package is not installed in this runtime (run npm install ioredis on Render).';
      return this.checkHealth();
    }

    if (!IoRedisCtor) {
      this.connectionState = 'DRIVER_MISSING';
      this.lastErrorReason = 'Loaded "ioredis" module did not expose a Redis constructor.';
      return this.checkHealth();
    }

    const clientOpts: Record<string, unknown> = {
      maxRetriesPerRequest: 2,
      enableReadyCheck: true,
      lazyConnect: false,
      retryStrategy: (times: number) => Math.min(times * 250 + Math.floor(Math.random() * 100), 5_000),
      tls: redisUrl.startsWith('rediss://') ? { rejectUnauthorized: false } : undefined,
    };

    const pubClient = new IoRedisCtor(redisUrl, clientOpts);
    const subClient = new IoRedisCtor(redisUrl, clientOpts);

    pubClient.on('error', (err) => {
      this.lastErrorReason = sanitizeRedisError(err);
      console.error('[RIVO REDIS PUB] Connection error:', this.lastErrorReason);
    });
    subClient.on('error', (err) => {
      this.lastErrorReason = sanitizeRedisError(err);
      console.error('[RIVO REDIS SUB] Connection error:', this.lastErrorReason);
    });

    try {
      const transport = createRedisPubSubTransport({
        pubClient,
        subClient,
        name: 'redis-pubsub',
      });
      const pongOk = await transport.ping?.();
      if (!pongOk) {
        await transport.close?.();
        this.connectionState = 'CONNECTION_FAILED';
        this.lastErrorReason = 'Redis PING did not return PONG.';
        return this.checkHealth();
      }
      await this.attachTransport(transport);
      return this.checkHealth();
    } catch (err) {
      try {
        pubClient.disconnect?.();
        subClient.disconnect?.();
      } catch {
        // ignore
      }
      this.connectionState = 'CONNECTION_FAILED';
      this.lastErrorReason = sanitizeRedisError(err);
      return this.checkHealth();
    }
  }

  public async checkHealth(): Promise<RedisHealthReport> {
    const redisEnvConfigured = Boolean(
      String(process.env.REDIS_URL || '').trim() ||
        (String(process.env.UPSTASH_REDIS_REST_URL || '').trim() &&
          String(process.env.UPSTASH_REDIS_REST_TOKEN || '').trim())
    );
    const base: RedisHealthReport = {
      configured: redisEnvConfigured || Boolean(this.transport),
      connected: false,
      mode: this.transport ? this.transport.name : 'local-only',
      state: this.connectionState,
      latencyMs: null,
      reason: this.lastErrorReason,
      channel: this.channel,
      publishedCount: this.publishedCount,
      receivedRemoteCount: this.receivedRemoteCount,
      dedupedCount: this.dedupedCount,
    };

    if (!this.transport) {
      return base;
    }

    if (typeof this.transport.ping === 'function') {
      const startNs = process.hrtime.bigint();
      try {
        const ok = await this.transport.ping();
        const latencyMs = Number(((Number(process.hrtime.bigint() - startNs)) / 1_000_000).toFixed(2));
        return {
          ...base,
          connected: ok,
          state: ok ? 'CONNECTED' : 'CONNECTION_FAILED',
          latencyMs: ok ? latencyMs : null,
          reason: ok ? null : 'Redis transport ping returned false.',
        };
      } catch (err) {
        this.lastErrorReason = sanitizeRedisError(err);
        return {
          ...base,
          connected: false,
          state: 'CONNECTION_FAILED',
          reason: this.lastErrorReason,
        };
      }
    }

    // External custom transport without ping (e.g. unit test bus)
    return {
      ...base,
      connected: this.connectionState === 'CONNECTED',
      state: this.connectionState,
      latencyMs: null,
      reason: null,
    };
  }

  public handleIncomingRaw(rawJson: string): boolean {
    try {
      const env = JSON.parse(rawJson) as ClusterBusEnvelope;
      if (!env || typeof env.eventId !== 'string' || typeof env.scope !== 'string') {
        return false;
      }
      // Suppress self-echoes from this same backend instance
      if (env.originInstanceId === this.instanceId) {
        return false;
      }
      // Suppress duplicate events arriving across reconnects / multiple subscriptions
      if (this.isDuplicateOrRecord(env.eventId)) {
        return false;
      }
      this.receivedRemoteCount += 1;
      for (const fn of this.handlers) {
        fn(env);
      }
      return true;
    } catch {
      return false;
    }
  }

  public publish(
    event: Omit<ClusterBusEnvelope, 'eventId' | 'originInstanceId' | 'tsMs'> & { eventId?: string }
  ): string {
    const eventId = event.eventId || `evt_${crypto.randomBytes(10).toString('hex')}`;
    if (!this.transport) {
      return eventId;
    }
    const env: ClusterBusEnvelope = {
      eventId,
      originInstanceId: this.instanceId,
      scope: event.scope,
      targetId: event.targetId,
      excludeUid: event.excludeUid,
      payload: event.payload,
      tsMs: Date.now(),
    };
    this.isDuplicateOrRecord(eventId, env.tsMs);
    this.publishedCount += 1;
    try {
      const maybePromise = this.transport.publish(this.channel, JSON.stringify(env));
      if (maybePromise && typeof (maybePromise as Promise<void>).catch === 'function') {
        (maybePromise as Promise<void>).catch((err) => {
          this.publishErrorCount += 1;
          this.lastErrorReason = sanitizeRedisError(err);
        });
      }
    } catch (err) {
      this.publishErrorCount += 1;
      this.lastErrorReason = sanitizeRedisError(err);
      // Never break local WebSocket delivery if external bus is transiently unavailable
    }
    return eventId;
  }

  public getStats() {
    const redisConfigured = Boolean(
      String(process.env.REDIS_URL || '').trim() ||
        (String(process.env.UPSTASH_REDIS_REST_URL || '').trim() &&
          String(process.env.UPSTASH_REDIS_REST_TOKEN || '').trim())
    );
    return {
      mode: this.transport ? this.transport.name : 'local-only',
      state: this.connectionState,
      redisEnvConfigured: redisConfigured,
      channel: this.channel,
      publishedCount: this.publishedCount,
      receivedRemoteCount: this.receivedRemoteCount,
      dedupedCount: this.dedupedCount,
      publishErrorCount: this.publishErrorCount,
      seenCacheSize: this.seenEvents.size,
      lastError: this.lastErrorReason,
    };
  }

  public close() {
    clearInterval(this.cleanupTimer);
    void this.detachTransport();
    this.handlers.clear();
    this.seenEvents.clear();
  }
}

export const clusterBus = new RivoClusterBus();
