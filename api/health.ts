import { createVercelRouteHandler } from '../server/vercelAdapter.ts';

export default createVercelRouteHandler({
  forcedApiPath: '/api/health',
  allowedMethods: ['GET'],
});
