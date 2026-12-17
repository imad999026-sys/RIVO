import { createVercelRouteHandler } from '../../server/vercelAdapter.ts';

export default createVercelRouteHandler({
  forcedApiPath: '/api/voice/token',
  allowedMethods: ['POST'],
});
