import type { Env, StatsRow } from './types';

export async function getZones(env: Env, groupId: string) {
  const { results } = await env.DB.prepare(
    'SELECT * FROM exclude_zones WHERE group_id = ? ORDER BY created_at ASC',
  )
    .bind(groupId)
    .all<import('./types').ExcludeZoneRow>();
  return results;
}

export async function addEvent(
  env: Env,
  groupId: string,
  type: string,
  actorId: string | null = null,
  payload: Record<string, unknown> = {},
  roundId: string | null = null,
) {
  await env.DB.prepare(
    'INSERT INTO events (group_id, round_id, actor_id, type, payload_json, created_at) VALUES (?, ?, ?, ?, ?, ?)',
  )
    .bind(groupId, roundId, actorId, type, JSON.stringify(payload), Date.now())
    .run();
}

export async function ensureStats(
  env: Env,
  userId: string,
  groupId: string,
): Promise<StatsRow> {
  const existing = await env.DB.prepare(
    'SELECT * FROM stats WHERE user_id = ? AND group_id = ?',
  )
    .bind(userId, groupId)
    .first<StatsRow>();
  if (existing) return existing;
  const now = Date.now();
  await env.DB.prepare(
    'INSERT OR IGNORE INTO stats (user_id, group_id, updated_at) VALUES (?, ?, ?)',
  )
    .bind(userId, groupId, now)
    .run();
  return {
    user_id: userId,
    group_id: groupId,
    rounds_played: 0,
    rounds_as_target: 0,
    hits: 0,
    photos_submitted: 0,
    photos_rejected: 0,
    times_caught: 0,
    catches_made: 0,
    days_survived: 0,
    points: 0,
    current_streak: 0,
    best_streak: 0,
    updated_at: now,
  };
}

export async function adjustStats(
  env: Env,
  userId: string,
  groupId: string,
  deltas: Partial<
    Pick<
      StatsRow,
      | 'rounds_played'
      | 'rounds_as_target'
      | 'hits'
      | 'photos_submitted'
      | 'photos_rejected'
      | 'times_caught'
      | 'catches_made'
      | 'days_survived'
      | 'points'
      | 'current_streak'
      | 'best_streak'
    >
  >,
) {
  await ensureStats(env, userId, groupId);
  const sets: string[] = [];
  const binds: Array<string | number> = [];
  for (const [key, value] of Object.entries(deltas)) {
    if (typeof value === 'number') {
      // Streaks are set to an absolute value (0 on break), not incremented.
      sets.push(key === 'current_streak' ? 'current_streak = ?' : `${key} = MAX(0, ${key} + ?)`);
      binds.push(value);
    }
  }
  sets.push('updated_at = ?');
  binds.push(Date.now(), userId, groupId);
  await env.DB.prepare(
    `UPDATE stats SET ${sets.join(', ')} WHERE user_id = ? AND group_id = ?`,
  )
    .bind(...binds)
    .run();
  // Keep the global rollup in sync for points and core counters.
  const globalDeltas: Record<string, number> = {};
  for (const key of [
    'rounds_played',
    'rounds_as_target',
    'hits',
    'photos_submitted',
    'photos_rejected',
    'times_caught',
    'catches_made',
    'days_survived',
    'points',
  ]) {
    if (typeof deltas[key as keyof typeof deltas] === 'number') {
      globalDeltas[key] = deltas[key as keyof typeof deltas] as number;
    }
  }
  if (Object.keys(globalDeltas).length > 0) {
    await adjustGlobalStats(env, userId, globalDeltas);
  }
}

async function adjustGlobalStats(
  env: Env,
  userId: string,
  deltas: Record<string, number>,
) {
  await ensureStats(env, userId, '*');
  const sets: string[] = [];
  const binds: number[] = [];
  for (const [key, value] of Object.entries(deltas)) {
    sets.push(`${key} = MAX(0, ${key} + ?)`);
    binds.push(value);
  }
  sets.push('updated_at = ?');
  binds.push(Date.now());
  await env.DB.prepare(
    `UPDATE stats SET ${sets.join(', ')} WHERE user_id = ? AND group_id = '*'`,
  )
    .bind(...binds, userId)
    .run();
}
