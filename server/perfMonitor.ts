/**
 * Lightweight, bounded-memory runtime performance & stability monitor for RIVO.
 * Tracks HTTP latency percentiles (avg/P50/P95/P99), active concurrency, error rates,
 * event-loop lag, CPU & RAM usage, store write performance, and failed transactions.
 * Strictly avoids logging or exposing tokens, passwords, emails, or personal data.
 */

const LATENCY_RING_SIZE = 1024;
const RPS_BUCKET_SECONDS = 60;
const MAX_ROUTE_BUCKETS = 120;

const latencyRing = new Float64Array(LATENCY_RING_SIZE);
let latencyWriteIdx = 0;
let latencyFilled = false;

const rpsBuckets = new Int32Array(RPS_BUCKET_SECONDS);
const rpsBucketSecond = new Int32Array(RPS_BUCKET_SECONDS);

let totalRequests = 0;
let totalErrors4xx = 0;
let totalErrors5xx = 0;
let totalRateLimited429 = 0;
let totalOverloaded503 = 0;
let totalFailedTransactions = 0;
let inFlightRequests = 0;
let peakInFlightRequests = 0;
let peakRps = 0;

let lastEventLoopLagMs = 0;
let maxEventLoopLagMs = 0;
let lastCpuUsage = process.cpuUsage();
let lastCpuSampleAtMs = Date.now();
let lastCpuPercent = 0;

let storeWriteCount = 0;
let storeLastWriteMs = 0;
let storeMaxWriteMs = 0;
let storeTotalWriteMs = 0;
let storeLastBytes = 0;

const routeStats = new Map<string, { count: number; totalMs: number; maxMs: number; errors: number }>();

const STARTED_AT_MS = Date.now();

function normalizeRoutePath(rawPath: string): string {
  const pathOnly = String(rawPath || '/').split('?')[0];
  return pathOnly
    .replace(/\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, '/:uuid')
    .replace(/\/[a-zA-Z0-9_-]{20,}/g, '/:id')
    .replace(/\/\d+/g, '/:num')
    .slice(0, 80);
}

// Event-loop lag sampler (unref'd so tests and clean shutdown never hang)
const LAG_INTERVAL_MS = 500;
let expectedLagTickMs = Date.now() + LAG_INTERVAL_MS;
const lagTimer = setInterval(() => {
  const now = Date.now();
  const lag = Math.max(0, now - expectedLagTickMs);
  lastEventLoopLagMs = lag;
  if (lag > maxEventLoopLagMs) maxEventLoopLagMs = lag;
  expectedLagTickMs = now + LAG_INTERVAL_MS;

  // Sample CPU delta cleanly
  const elapsedMs = Math.max(1, now - lastCpuSampleAtMs);
  const delta = process.cpuUsage(lastCpuUsage);
  const totalCpuMs = (delta.user + delta.system) / 1000;
  lastCpuPercent = Math.min(800, Number(((totalCpuMs / elapsedMs) * 100).toFixed(1)));
  lastCpuUsage = process.cpuUsage();
  lastCpuSampleAtMs = now;
}, LAG_INTERVAL_MS);
if (typeof lagTimer.unref === 'function') {
  lagTimer.unref();
}

export function stopPerfMonitor() {
  clearInterval(lagTimer);
}

export function recordRequestStart(): number {
  inFlightRequests += 1;
  if (inFlightRequests > peakInFlightRequests) {
    peakInFlightRequests = inFlightRequests;
  }
  const nowSec = Math.floor(Date.now() / 1000);
  const idx = nowSec % RPS_BUCKET_SECONDS;
  if (rpsBucketSecond[idx] !== nowSec) {
    rpsBucketSecond[idx] = nowSec;
    rpsBuckets[idx] = 1;
  } else {
    rpsBuckets[idx] += 1;
  }
  if (rpsBuckets[idx] > peakRps) peakRps = rpsBuckets[idx];
  return Number(process.hrtime.bigint());
}

export function recordRequestEnd(
  startNs: number,
  method: string,
  rawPath: string,
  statusCode: number
): void {
  inFlightRequests = Math.max(0, inFlightRequests - 1);
  totalRequests += 1;

  const durationMs = Math.max(0, (Number(process.hrtime.bigint()) - startNs) / 1_000_000);
  latencyRing[latencyWriteIdx] = durationMs;
  latencyWriteIdx = (latencyWriteIdx + 1) % LATENCY_RING_SIZE;
  if (latencyWriteIdx === 0) latencyFilled = true;

  if (statusCode === 429) totalRateLimited429 += 1;
  else if (statusCode === 503) totalOverloaded503 += 1;
  if (statusCode >= 500) totalErrors5xx += 1;
  else if (statusCode >= 400) totalErrors4xx += 1;

  if (routeStats.size < MAX_ROUTE_BUCKETS || routeStats.has(`${method} ${normalizeRoutePath(rawPath)}`)) {
    const key = `${method} ${normalizeRoutePath(rawPath)}`;
    const prev = routeStats.get(key);
    if (prev) {
      prev.count += 1;
      prev.totalMs += durationMs;
      if (durationMs > prev.maxMs) prev.maxMs = durationMs;
      if (statusCode >= 500) prev.errors += 1;
    } else {
      routeStats.set(key, {
        count: 1,
        totalMs: durationMs,
        maxMs: durationMs,
        errors: statusCode >= 500 ? 1 : 0,
      });
    }
  }
}

export function recordOverloadReject(): void {
  totalOverloaded503 += 1;
  totalErrors5xx += 1;
  totalRequests += 1;
}

export function recordFailedTransaction(): void {
  totalFailedTransactions += 1;
}

export function recordStoreWrite(durationMs: number, bytes: number): void {
  storeWriteCount += 1;
  storeLastWriteMs = durationMs;
  storeTotalWriteMs += durationMs;
  if (durationMs > storeMaxWriteMs) storeMaxWriteMs = durationMs;
  storeLastBytes = bytes;
}

export function getInFlightRequests(): number {
  return inFlightRequests;
}

function computeLatencyPercentiles() {
  const count = latencyFilled ? LATENCY_RING_SIZE : latencyWriteIdx;
  if (count === 0) {
    return { sampleCount: 0, avgMs: 0, p50Ms: 0, p95Ms: 0, p99Ms: 0, maxMs: 0 };
  }
  const copy = Array.from(latencyRing.subarray(0, count)).sort((a, b) => a - b);
  let sum = 0;
  for (let i = 0; i < count; i++) sum += copy[i];
  const pick = (p: number) => copy[Math.min(count - 1, Math.floor((count - 1) * p))];
  return {
    sampleCount: count,
    avgMs: Number((sum / count).toFixed(2)),
    p50Ms: Number(pick(0.5).toFixed(2)),
    p95Ms: Number(pick(0.95).toFixed(2)),
    p99Ms: Number(pick(0.99).toFixed(2)),
    maxMs: Number(copy[count - 1].toFixed(2)),
  };
}

function computeCurrentRps(): number {
  const nowSec = Math.floor(Date.now() / 1000);
  let sum = 0;
  let activeSecs = 0;
  for (let i = 0; i < RPS_BUCKET_SECONDS; i++) {
    const age = nowSec - rpsBucketSecond[i];
    if (age >= 0 && age < 10) {
      sum += rpsBuckets[i];
      activeSecs += 1;
    }
  }
  return activeSecs > 0 ? Number((sum / Math.min(10, Math.max(1, activeSecs))).toFixed(2)) : 0;
}

export function getPerfSnapshot(extra?: Record<string, unknown>) {
  const mem = process.memoryUsage();
  const topSlowRoutes = Array.from(routeStats.entries())
    .map(([route, stat]) => ({
      route,
      count: stat.count,
      avgMs: Number((stat.totalMs / stat.count).toFixed(2)),
      maxMs: Number(stat.maxMs.toFixed(2)),
      errors5xx: stat.errors,
    }))
    .sort((a, b) => b.avgMs - a.avgMs)
    .slice(0, 10);

  const errorRatePct =
    totalRequests > 0 ? Number((((totalErrors5xx) / totalRequests) * 100).toFixed(2)) : 0;

  return {
    uptimeSec: Math.floor((Date.now() - STARTED_AT_MS) / 1000),
    requests: {
      total: totalRequests,
      inFlight: inFlightRequests,
      peakInFlight: peakInFlightRequests,
      rps10s: computeCurrentRps(),
      peakRps,
      errors4xx: totalErrors4xx,
      errors5xx: totalErrors5xx,
      rateLimited429: totalRateLimited429,
      overloaded503: totalOverloaded503,
      errorRate5xxPct: errorRatePct,
      failedTransactions: totalFailedTransactions,
    },
    latency: computeLatencyPercentiles(),
    eventLoop: {
      lastLagMs: lastEventLoopLagMs,
      maxLagMs: maxEventLoopLagMs,
    },
    process: {
      nodeVersion: process.version,
      cpuPercent: lastCpuPercent,
      rssMb: Number((mem.rss / (1024 * 1024)).toFixed(1)),
      heapUsedMb: Number((mem.heapUsed / (1024 * 1024)).toFixed(1)),
      heapTotalMb: Number((mem.heapTotal / (1024 * 1024)).toFixed(1)),
      externalMb: Number((mem.external / (1024 * 1024)).toFixed(1)),
    },
    store: {
      writeCount: storeWriteCount,
      lastWriteMs: Number(storeLastWriteMs.toFixed(2)),
      avgWriteMs: storeWriteCount > 0 ? Number((storeTotalWriteMs / storeWriteCount).toFixed(2)) : 0,
      maxWriteMs: Number(storeMaxWriteMs.toFixed(2)),
      lastPayloadKb: Number((storeLastBytes / 1024).toFixed(1)),
    },
    topSlowRoutes,
    ...(extra || {}),
  };
}
