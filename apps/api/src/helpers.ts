import type { Context } from 'hono';
import { z } from 'zod';
import type { Env, UserRow } from './types';

export const coordSchema = z.object({
  lat: z.number().finite().min(-90).max(90),
  lng: z.number().finite().min(-180).max(180),
  accuracy: z.number().finite().min(0).max(5000).optional().default(30),
});

export async function parseBody<T extends z.ZodTypeAny>(
  c: Context<{ Bindings: Env; Variables: { user: UserRow } }>,
  schema: T,
): Promise<{ ok: true; data: z.infer<T> } | { ok: false; response: Response }> {
  let raw: unknown;
  try {
    raw = await c.req.json();
  } catch {
    return { ok: false, response: c.json({ error: 'Invalid JSON body' }, 400) };
  }
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    return {
      ok: false,
      response: c.json(
        { error: 'Validation failed', details: parsed.error.flatten().fieldErrors },
        400,
      ),
    };
  }
  return { ok: true, data: parsed.data };
}

export function genId(): string {
  return crypto.randomUUID();
}

const INVITE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export function genInviteCode(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(6));
  return Array.from(bytes, (b) => INVITE_ALPHABET[b % INVITE_ALPHABET.length]).join('');
}

export const AVATAR_COLORS = [
  '#D9382E',
  '#D9A441',
  '#6F8266',
  '#4A7A8C',
  '#A85D45',
  '#7D6E8A',
  '#B06A2C',
  '#5B7A5E',
] as const;

export function pickAvatarColor(seed: string): string {
  let h = 0;
  for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) >>> 0;
  return AVATAR_COLORS[h % AVATAR_COLORS.length];
}
