/**
 * Optional shared remote state sync for Vercel Serverless Functions.
 * Supports Upstash Redis / Vercel KV REST API via env vars:
 *   UPSTASH_REDIS_REST_URL + UPSTASH_REDIS_REST_TOKEN
 *   (or KV_REST_API_URL + KV_REST_API_TOKEN)
 *
 * When configured, serverless cold starts hydrate the shared RIVO store before handling
 * requests and flush mutations back so sessions, rooms, seats, wallet, and gifts stay
 * synchronized across serverless instances.
 * When not configured, falls back cleanly to local/tmp file persistence without errors.
 */

const REMOTE_KEY = 'rivo:store:v1';

function getRestConfig(): { url: string; token: string } | null {
  const url = String(
    process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL || ''
  )
    .trim()
    .replace(/\/+$/, '');
  const token = String(
    process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN || ''
  ).trim();
  if (!url || !token) return null;
  return { url, token };
}

export function isRemoteStateStoreConfigured(): boolean {
  return Boolean(getRestConfig());
}

export async function fetchRemoteStoreJson(): Promise<string | null> {
  const cfg = getRestConfig();
  if (!cfg) return null;
  try {
    const res = await fetch(`${cfg.url}/get/${encodeURIComponent(REMOTE_KEY)}`, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${cfg.token}`,
      },
    });
    if (!res.ok) return null;
    const body = (await res.json()) as { result?: string | null };
    return typeof body?.result === 'string' && body.result.trim() ? body.result : null;
  } catch {
    return null;
  }
}

export async function saveRemoteStoreJson(serializedJson: string): Promise<boolean> {
  const cfg = getRestConfig();
  if (!cfg) return false;
  try {
    const res = await fetch(`${cfg.url}/set/${encodeURIComponent(REMOTE_KEY)}`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${cfg.token}`,
        'Content-Type': 'text/plain; charset=utf-8',
      },
      body: serializedJson,
    });
    return res.ok;
  } catch {
    return false;
  }
}
