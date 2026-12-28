import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { authRoutes } from './routes/auth';
import { groupRoutes } from './routes/groups';
import { playRoutes } from './routes/play';
import { statsRoutes } from './routes/stats';
import { settleRounds } from './engine';
import type { Env, UserRow } from './types';

export { GroupRoom } from './live';

const app = new Hono<{ Bindings: Env; Variables: { user: UserRow } }>();

app.use(
  '/api/*',
  cors({
    origin: (origin) => {
      if (!origin) return '*';
      // Allow the Pages site, local dev, and Capacitor native shells.
      if (
        origin.startsWith('http://localhost') ||
        origin.startsWith('http://127.0.0.1') ||
        origin === 'capacitor://localhost' ||
        origin === 'ionic://localhost' ||
        origin === 'https://hitman.pages.dev' ||
        origin === 'https://hitman-519.pages.dev' ||
        origin === 'https://hitman.jacoblevy.co.uk' ||
        origin.endsWith('.hitman.pages.dev')
      ) {
        return origin;
      }
      return 'https://hitman.pages.dev';
    },
    credentials: true,
    allowMethods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowHeaders: ['Content-Type', 'Authorization'],
    maxAge: 600,
  }),
);

app.get('/api/health', (c) =>
  c.json({
    ok: true,
    service: 'hitman-api',
    time: Date.now(),
  }),
);

app.route('/api/auth', authRoutes);
app.route('/api/groups', groupRoutes);
app.route('/api', playRoutes);
app.route('/api', statsRoutes);

app.notFound((c) => c.json({ error: 'Not found' }, 404));

app.onError((err, c) => {
  console.error('Unhandled API error', err);
  return c.json({ error: 'Internal server error' }, 500);
});

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext) {
    const pathname = new URL(request.url).pathname;
    if (!pathname.startsWith('/api/') && pathname !== '/api' && env.ASSETS) {
      return env.ASSETS.fetch(request);
    }
    return app.fetch(request, env, ctx);
  },
  async scheduled(_event: ScheduledController, env: Env, ctx: ExecutionContext) {
    ctx.waitUntil(settleRounds(env, Date.now()));
  },
} satisfies ExportedHandler<Env>;
