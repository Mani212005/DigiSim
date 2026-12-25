/**
 * @file index.ts
 * @description The DigiSim Worker: the API on the same origin as the built site.
 */

import { Hono } from 'hono';
import { HTTPException } from 'hono/http-exception';
import type { ContentfulStatusCode } from 'hono/utils/http-status';
import { auth } from './auth';
import type { AppEnv } from './env';
import { ApiError, clientIp, enforceLimit, sameOriginOnly } from './http';
import { inventory } from './inventory';
import { library } from './library';
import { projects } from './projects';
import { requireUser } from './session';

const app = new Hono<AppEnv>();

app.use(async (c, next) => {
  if ((c.env.SESSION_SECRET ?? '').length < 32) {
    console.error('SESSION_SECRET is missing or shorter than 32 characters');
    throw new ApiError(500, 'The server is not set up yet');
  }
  await next();
  c.res.headers.set('x-content-type-options', 'nosniff');
  if (!c.res.headers.has('cache-control')) c.res.headers.set('cache-control', 'no-store');
});
app.use(sameOriginOnly);

app.get('/health', (c) =>
  c.json({
    status: 'ok',
    model: { name: 'digisim-circuit', state: 'missing', ready: false, version: null, classes: [] },
  })
);

app.route('/auth', auth);

app.use('/projects/*', requireUser, async (c, next) => {
  await enforceLimit(c.env.API_LIMIT, `user:${c.var.user.id}`);
  await next();
});
app.route('/projects', inventory);
app.route('/projects', projects);

app.use('/library/*', async (c, next) => {
  await enforceLimit(c.env.API_LIMIT, `ip:${clientIp(c)}`);
  await next();
});
app.route('/library', library);

// Photo recognition is step 2 (docs/photo-recognition-plan.md). These routes
// answer honestly, and already carry the sign-in check and the rate limit that
// anything put behind them will need.
app.on(
  'POST',
  ['/detect_v2', '/detect_circuit', '/api/detect-circuit', '/detect_gates', '/api/circuit/photo-to-subcircuit'],
  requireUser,
  async (c) => {
    await enforceLimit(c.env.AI_LIMIT, `user:${c.var.user.id}`);
    const message = 'Turning photos into circuits is not available yet';
    return c.json({ status: 'pipeline_not_ready', message, error: message }, 503);
  }
);

app.notFound((c) => c.json({ error: 'Not found' }, 404));

app.onError((error, c) => {
  if (error instanceof ApiError) {
    return c.json({ error: error.message, ...error.details }, error.status as ContentfulStatusCode);
  }
  if (error instanceof HTTPException) return c.json({ error: error.message }, error.status as ContentfulStatusCode);
  console.error(error);
  return c.json({ error: 'Something went wrong. Try again in a moment.' }, 500);
});

export default app;
