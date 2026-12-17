import { createVercelRouteHandler } from '../../../server/vercelAdapter.ts';

export default createVercelRouteHandler({
  forcedApiPath: '/api/auth/session/sign-out-others',
  allowedMethods: ['POST'],
});
