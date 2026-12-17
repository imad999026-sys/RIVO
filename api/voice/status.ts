import { createVercelRouteHandler } from '../../server/vercelAdapter.ts';

export default createVercelRouteHandler({
  forcedApiPath: '/api/voice/status',
  allowedMethods: ['GET'],
});
