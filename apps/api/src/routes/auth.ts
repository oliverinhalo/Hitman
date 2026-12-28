import { Hono } from 'hono';
import { z } from 'zod';
import {
  clearSessionCookie,
  createSession,
  deleteSession,
  hashPassword,
  publicUser,
  readSessionToken,
  requireAuth,
  setSessionCookie,
  verifyPassword,
} from '../auth';
import { pickAvatarColor } from '../helpers';
import type { Env, UserRow } from '../types';

const registerSchema = z.object({
  handle: z.string().trim().min(2).max(24).regex(/^[A-Za-z0-9 _.-]+$/),
  email: z.string().trim().toLowerCase().email().max(160),
  password: z.string().min(8).max(128),
});

const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email(),
  password: z.string().min(1),
});

export const authRoutes = new Hono<{
  Bindings: Env;
  Variables: { user: UserRow };
}>();

authRoutes.post('/register', async (c) => {
  const body = await c.req.json().catch(() => null);
  const parsed = registerSchema.safeParse(body);
  if (!parsed.success) {
    return c.json({ error: 'Check your details', details: parsed.error.flatten().fieldErrors }, 400);
  }
  const { handle, email, password } = parsed.data;
  const existing = await c.env.DB.prepare(
    'SELECT id FROM users WHERE email = ? OR lower(handle) = lower(?)',
  )
    .bind(email, handle)
    .first();
  if (existing) return c.json({ error: 'That email or callsign is already in use' }, 409);

  const id = crypto.randomUUID();
  const passwordHash = await hashPassword(password);
  await c.env.DB.prepare(
    'INSERT INTO users (id, handle, email, password_hash, avatar_color, created_at) VALUES (?, ?, ?, ?, ?, ?)',
  )
    .bind(id, handle, email, passwordHash, pickAvatarColor(id), Date.now())
    .run();

  const user = await c.env.DB.prepare('SELECT * FROM users WHERE id = ?')
    .bind(id)
    .first<UserRow>();
  const session = await createSession(c.env, id);
  setSessionCookie(c, session.token, session.expiresAt);
  return c.json({ user: publicUser(user!), token: session.token }, 201);
});

authRoutes.post('/login', async (c) => {
  const body = await c.req.json().catch(() => null);
  const parsed = loginSchema.safeParse(body);
  if (!parsed.success) return c.json({ error: 'Invalid credentials' }, 400);

  const user = await c.env.DB.prepare('SELECT * FROM users WHERE email = ?')
    .bind(parsed.data.email)
    .first<UserRow>();
  if (!user || !(await verifyPassword(parsed.data.password, user.password_hash))) {
    return c.json({ error: 'Invalid email or password' }, 401);
  }
  const session = await createSession(c.env, user.id);
  setSessionCookie(c, session.token, session.expiresAt);
  return c.json({ user: publicUser(user), token: session.token });
});

authRoutes.post('/logout', async (c) => {
  const token = readSessionToken(c);
  if (token) await deleteSession(c.env, token);
  clearSessionCookie(c);
  return c.json({ ok: true });
});

authRoutes.get('/me', requireAuth, (c) => {
  return c.json({ user: publicUser(c.get('user')) });
});
