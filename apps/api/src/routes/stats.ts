import { Hono } from 'hono';
import { requireAuth } from '../auth';
import { requireMembership } from '../guards';
import { ensureCurrentRound } from '../engine';
import { MODE_LIST } from '../modes';
import type { Env, UserRow } from '../types';

export const statsRoutes = new Hono<{
  Bindings: Env;
  Variables: { user: UserRow };
}>();

statsRoutes.use('*', requireAuth);

statsRoutes.get('/modes', (c) => {
  return c.json({ modes: MODE_LIST });
});

statsRoutes.get('/me', async (c) => {
  const user = c.get('user');
  const { results } = await c.env.DB.prepare(
    'SELECT * FROM stats WHERE user_id = ?',
  )
    .bind(user.id)
    .all();
  return c.json({ stats: results });
});

statsRoutes.get('/groups/:id/leaderboard', async (c) => {
  const groupId = c.req.param('id');
  const auth = await requireMembership(c, groupId);
  if (!auth.ok) return auth.response;
  const { results } = await c.env.DB.prepare(
    `SELECT s.*, u.handle, u.avatar_color
     FROM stats s JOIN users u ON u.id = s.user_id
     WHERE s.group_id = ? AND s.rounds_played > 0
     ORDER BY s.points DESC, s.hits DESC, u.handle ASC`,
  )
    .bind(groupId)
    .all();
  return c.json({
    leaderboard: results.map((r, index) => ({
      rank: index + 1,
      userId: r.user_id,
      handle: r.handle,
      avatarColor: r.avatar_color,
      points: r.points,
      hits: r.hits,
      photosSubmitted: r.photos_submitted,
      photosRejected: r.photos_rejected,
      daysSurvived: r.days_survived,
      timesCaught: r.times_caught,
      catchesMade: r.catches_made,
      currentStreak: r.current_streak,
      bestStreak: r.best_streak,
      roundsPlayed: r.rounds_played,
    })),
  });
});

statsRoutes.get('/groups/:id/history', async (c) => {
  const groupId = c.req.param('id');
  const auth = await requireMembership(c, groupId);
  if (!auth.ok) return auth.response;
  const { results } = await c.env.DB.prepare(
    'SELECT * FROM rounds WHERE group_id = ? ORDER BY day_key DESC LIMIT 30',
  )
    .bind(groupId)
    .all<import('../types').RoundRow>();
  const { results: events } = await c.env.DB.prepare(
    "SELECT id, type, actor_id, payload_json, created_at FROM events WHERE group_id = ? AND type LIKE 'round.%' ORDER BY id DESC LIMIT 40",
  )
    .bind(groupId)
    .all();
  return c.json({
    rounds: results.map((r) => ({
      id: r.id,
      dayKey: r.day_key,
      mode: r.mode,
      phase: r.phase,
      startedAt: r.started_at,
      reviewAt: r.review_at,
      closedAt: r.closed_at,
      targetIds: JSON.parse(r.target_ids_json || '[]'),
      selectionNote: r.selection_note,
      summary: JSON.parse(r.summary_json || '{}'),
    })),
    events: events.map((e) => ({
      id: e.id,
      type: e.type,
      actorId: e.actor_id,
      payload: JSON.parse((e.payload_json as string) || '{}'),
      createdAt: e.created_at,
    })),
  });
});

statsRoutes.get('/groups/:id/my-submissions', async (c) => {
  const groupId = c.req.param('id');
  const auth = await requireMembership(c, groupId);
  if (!auth.ok) return auth.response;
  const round = await ensureCurrentRound(c.env, auth.group);
  const { results } = await c.env.DB.prepare(
    `SELECT id, target_id, photo_key, circle_json, distance_m, gps_within_radius, status, verdict_note, created_at, reviewed_at
     FROM submissions WHERE group_id = ? AND hitman_id = ? ORDER BY created_at DESC LIMIT 30`,
  )
    .bind(groupId, auth.user.id)
    .all();
  return c.json({
    roundId: round.id,
    submissions: results.map((s) => ({
      id: s.id,
      targetId: s.target_id,
      photoUrl: `/api/photos/${s.id}`,
      circle: JSON.parse(String(s.circle_json)),
      distanceM: Math.round(Number(s.distance_m)),
      gpsWithinRadius: Boolean(s.gps_within_radius),
      status: s.status,
      verdictNote: s.verdict_note,
      createdAt: Number(s.created_at),
      reviewedAt: s.reviewed_at == null ? null : Number(s.reviewed_at),
    })),
  });
});
