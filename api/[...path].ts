import { handleVercelApiRequest, type VercelNodeRequest, type VercelNodeResponse } from '../server/vercelAdapter.ts';

/**
 * Native Vercel catch-all Serverless Function for all RIVO `/api/*` endpoints
 * (such as `/api/rooms/*`, `/api/families/*`, `/api/account`, etc.)
 * without requiring any `/api/*` rewrite in vercel.json.
 */
export default async function handler(req: VercelNodeRequest, res: VercelNodeResponse) {
  await handleVercelApiRequest(req, res);
}
