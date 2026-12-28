import type {
  AssignmentRow,
  Env,
  ExcludeZoneRow,
  GroupRow,
  MembershipRow,
  RoundRow,
  SubmissionRow,
  TeamId,
  UserRow,
} from './types';
import { dayBounds, dayKeyFor, classifyPosition, hashString, pickDeterministic } from './geo';
import { MODES, isHunterTeam, isTargetTeam } from './modes';
import { addEvent, adjustStats, ensureStats, getZones } from './db';

export function roomStub(env: Env, groupId: string) {
  return env.GROUP_ROOM.get(env.GROUP_ROOM.idFromName(groupId));
}

export async function publishEvent(
  env: Env,
  groupId: string,
  event: Record<string, unknown>,
) {
  try {
    await roomStub(env, groupId).fetch('https://room/publish', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Internal-Secret': env.INTERNAL_SECRET,
      },
      body: JSON.stringify({ event }),
    });
  } catch {
    // Realtime is best-effort; HTTP state remains authoritative.
  }
}

export async function publishPositions(
  env: Env,
  groupId: string,
  positions: Array<import('./live').LivePosition>,
  event?: Record<string, unknown>,
) {
  try {
    await roomStub(env, groupId).fetch('https://room/update', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Internal-Secret': env.INTERNAL_SECRET,
      },
      body: JSON.stringify({ positions, event }),
    });
  } catch {
    // Realtime is best-effort.
  }
}

export async function getGroup(env: Env, groupId: string): Promise<GroupRow | null> {
  return env.DB.prepare('SELECT * FROM groups WHERE id = ?')
    .bind(groupId)
    .first<GroupRow>();
}

export async function getMembers(env: Env, groupId: string) {
  const { results } = await env.DB.prepare(
    `SELECT m.*, u.handle, u.avatar_color
     FROM memberships m JOIN users u ON u.id = m.user_id
     WHERE m.group_id = ? ORDER BY u.handle ASC`,
  )
    .bind(groupId)
    .all<MembershipRow & { handle: string; avatar_color: string }>();
  return results;
}

export async function getMembership(
  env: Env,
  groupId: string,
  userId: string,
): Promise<MembershipRow | null> {
  return env.DB.prepare('SELECT * FROM memberships WHERE group_id = ? AND user_id = ?')
    .bind(groupId, userId)
    .first<MembershipRow>();
}

export async function getAssignments(env: Env, roundId: string) {
  const { results } = await env.DB.prepare(
    'SELECT * FROM round_assignments WHERE round_id = ?',
  )
    .bind(roundId)
    .all<AssignmentRow>();
  return results;
}

export async function getRound(env: Env, roundId: string): Promise<RoundRow | null> {
  return env.DB.prepare('SELECT * FROM rounds WHERE id = ?')
    .bind(roundId)
    .first<RoundRow>();
}

function findEligible(
  members: MembershipRow[],
  group: GroupRow,
  zones: ExcludeZoneRow[],
  now: number,
): MembershipRow[] {
  const freshCutoff = now - 36 * 3_600_000;
  return members.filter((m) => {
    if (m.last_zone === 'excluded' || m.last_zone === 'outside') return false;
    const hasFreshLive =
      m.last_zone === 'inside' &&
      m.last_lat !== null &&
      m.last_lng !== null &&
      m.last_location_at !== null &&
      m.last_location_at >= freshCutoff;
    const neverShared = m.last_location_at === null && m.last_zone === 'unknown';
    const point = hasFreshLive
      ? ([m.last_lat!, m.last_lng!] as [number, number])
      : neverShared && m.home_lat !== null && m.home_lng !== null
        ? ([m.home_lat, m.home_lng] as [number, number])
        : null;
    if (!point) return false;
    return classifyPosition(point[0], point[1], group, zones) === 'inside';
  });
}

function buildTeams(
  group: GroupRow,
  targets: string[],
  allIds: string[],
  dayKey: string,
): Map<string, TeamId> {
  const mode = MODES[group.mode];
  const teams = new Map<string, TeamId>();
  const targetSet = new Set(targets);
  const others = allIds.filter((id) => !targetSet.has(id));

  for (const id of targets) teams.set(id, mode.targetTeam);

  if (group.mode === 'csgo') {
    // Split non-VIP players deterministically into roughly equal CT / T squads.
    const sorted = [...others].sort(
      (a, b) => hashString(`${group.id}:${dayKey}:team:${a}`) - hashString(`${group.id}:${dayKey}:team:${b}`),
    );
    const terroristCount = Math.max(1, Math.floor(sorted.length / 2));
    sorted.forEach((id, index) => {
      teams.set(id, index < terroristCount ? 'terrorist' : 'counter_terrorist');
    });
  } else {
    for (const id of others) teams.set(id, mode.hunterTeam);
  }
  return teams;
}

async function createRoundForDay(
  env: Env,
  group: GroupRow,
  dayKey: string,
  now: number,
): Promise<RoundRow> {
  const mode = MODES[group.mode];
  const bounds = dayBounds(dayKey, group.day_start_hour);
  const members = await getMembers(env, group.id);
  const zones = await getZones(env, group.id);
  const eligible = findEligible(members, group, zones, now);

  // Avoid repeating yesterday's targets when other eligible players exist.
  const previous = await env.DB.prepare(
    'SELECT target_ids_json FROM rounds WHERE group_id = ? AND day_key < ? ORDER BY day_key DESC LIMIT 1',
  )
    .bind(group.id, dayKey)
    .first<{ target_ids_json: string }>();
  let recent: string[] = [];
  try {
    recent = previous ? JSON.parse(previous.target_ids_json) : [];
  } catch {
    recent = [];
  }

  const targets: string[] = [];
  const count = Math.min(mode.targetCount, eligible.length);
  for (let i = 0; i < count; i++) {
    const chosen = pickDeterministic(
      eligible.filter((m) => !targets.includes(m.user_id)).map((m) => ({ id: m.user_id })),
      `${group.id}:${dayKey}:${i}:${group.mode}`,
      i === 0 ? recent : [],
    );
    if (chosen) targets.push(chosen.id);
  }

  const id = crypto.randomUUID();
  const teams = buildTeams(
    group,
    targets,
    members.map((m) => m.user_id),
    dayKey,
  );
  const note =
    targets.length === 0
      ? 'No eligible players within the play area. Location sharing required for selection.'
      : `${targets.length} of ${eligible.length} in-area player${eligible.length === 1 ? '' : 's'} eligible`;

  const batch: D1PreparedStatement[] = [
    env.DB.prepare(
      `INSERT INTO rounds (id, group_id, day_key, mode, phase, started_at, review_at, closed_at, target_ids_json, selection_note)
       VALUES (?, ?, ?, ?, 'active', ?, ?, ?, ?, ?)`,
    ).bind(
      id,
      group.id,
      dayKey,
      group.mode,
      bounds.startedAt,
      bounds.reviewAt,
      bounds.closedAt,
      JSON.stringify(targets),
      note,
    ),
  ];

  for (const member of members) {
    const team = teams.get(member.user_id) || mode.hunterTeam;
    batch.push(
      env.DB.prepare(
        'INSERT OR REPLACE INTO round_assignments (round_id, user_id, team, status) VALUES (?, ?, ?, ?)',
      ).bind(id, member.user_id, team, 'active'),
    );
  }

  await env.DB.batch(batch);
  for (const member of members) {
    await adjustStats(env, member.user_id, group.id, {
      rounds_played: 1,
      rounds_as_target: targets.includes(member.user_id) ? 1 : 0,
    });
  }
  await addEvent(
    env,
    group.id,
    targets.length ? 'round.started' : 'round.no_target',
    null,
    { dayKey, targets, note },
    id,
  );
  await publishEvent(env, group.id, {
    type: 'round.started',
    roundId: id,
    dayKey,
    targets,
  });

  const stored = await getRound(env, id);
  return stored!;
}

export async function settleRounds(env: Env, now: number): Promise<void> {
  const toReview = await env.DB.prepare(
    "SELECT * FROM rounds WHERE phase = 'active' AND review_at <= ?",
  )
    .bind(now)
    .all<RoundRow>();

  for (const round of toReview.results) {
    await env.DB.prepare("UPDATE rounds SET phase = 'review' WHERE id = ?")
      .bind(round.id)
      .run();
    await addEvent(env, round.group_id, 'round.review_opened', null, { dayKey: round.day_key }, round.id);
    await publishEvent(env, round.group_id, {
      type: 'round.review_opened',
      roundId: round.id,
    });
  }

  const toClose = await env.DB.prepare(
    "SELECT * FROM rounds WHERE phase = 'review' AND closed_at <= ?",
  )
    .bind(now)
    .all<RoundRow>();

  for (const round of toClose.results) {
    await finalizeRound(env, round);
  }
}

async function finalizeRound(env: Env, round: RoundRow) {
  const group = await getGroup(env, round.group_id);
  if (!group) return;
  const mode = MODES[round.mode];
  const assignments = await getAssignments(env, round.id);
  const { results: submissions } = await env.DB.prepare(
    'SELECT * FROM submissions WHERE round_id = ?',
  )
    .bind(round.id)
    .all<SubmissionRow>();

  await env.DB.prepare(
    "UPDATE submissions SET status = 'rejected', verdict_note = 'Review window expired', reviewed_at = ? WHERE round_id = ? AND status = 'pending'",
  )
    .bind(Date.now(), round.id)
    .run();

  const approved = submissions.filter((s) => s.status === 'approved');
  const approvedTargets = new Set(approved.map((s) => s.target_id));
  let targetIds: string[] = [];
  try {
    targetIds = JSON.parse(round.target_ids_json);
  } catch {
    targetIds = [];
  }
  const summary = {
    approvedPhotos: approved.length,
    targetsHit: approvedTargets.size,
    targetsTotal: targetIds.length,
    outcome:
      targetIds.length > 0 && approvedTargets.size === targetIds.length
        ? 'hunters_win'
        : approved.length > 0
          ? 'partial_hit'
          : 'targets_win',
    catches: assignments.filter((a) => a.status === 'caught').length,
  };

  await env.DB.prepare(
    "UPDATE rounds SET phase = 'closed', summary_json = ? WHERE id = ?",
  )
    .bind(JSON.stringify(summary), round.id)
    .run();

  // Award survival / defence points and update streaks.
  for (const assignment of assignments) {
    const isWinnerSide = isTargetTeam(assignment.team);
    const survived = isWinnerSide && assignment.status === 'active';
    const targetWasHit =
      targetIds.includes(assignment.user_id) && approvedTargets.has(assignment.user_id);

    if (survived) {
      const survivalAward =
        group.mode === 'csgo' || group.mode === 'hostage'
          ? Math.round(mode.survivalPoints / Math.max(1, assignments.filter((a) => isTargetTeam(a.team)).length))
          : mode.survivalPoints;
      await adjustStats(env, assignment.user_id, group.id, {
        days_survived: 1,
        points: survivalAward,
      });
    }
    if (isWinnerSide && !targetWasHit) {
      const current = await ensureStats(env, assignment.user_id, group.id);
      const streak = current.current_streak + 1;
      await env.DB.prepare(
        'UPDATE stats SET current_streak = ?, best_streak = MAX(best_streak, ?), updated_at = ? WHERE user_id = ? AND group_id = ?',
      )
        .bind(streak, streak, Date.now(), assignment.user_id, group.id)
        .run();
    }
    if (isHunterTeam(assignment.team) || targetIds.includes(assignment.user_id)) {
      const current = await ensureStats(env, assignment.user_id, group.id);
      if (current.current_streak > 0) {
        await env.DB.prepare(
          'UPDATE stats SET current_streak = 0, updated_at = ? WHERE user_id = ? AND group_id = ?',
        )
          .bind(Date.now(), assignment.user_id, group.id)
          .run();
      }
    }
  }

  // Most Wanted sweep bonus: one hit on each of the three targets.
  if (group.mode === 'most_wanted' && targetIds.length > 0 && approvedTargets.size === targetIds.length) {
    const byHunter = new Map<string, number>();
    for (const s of approved) byHunter.set(s.hitman_id, (byHunter.get(s.hitman_id) || 0) + 1);
    for (const [hitmanId, count] of byHunter) {
      if (count >= targetIds.length) {
        await adjustStats(env, hitmanId, group.id, { points: 150 });
      }
    }
  }

  await addEvent(env, round.group_id, 'round.closed', null, summary, round.id);
  await publishEvent(env, round.group_id, { type: 'round.closed', roundId: round.id, summary });
}

export async function ensureCurrentRound(
  env: Env,
  group: GroupRow,
  now = Date.now(),
): Promise<RoundRow> {
  await settleRounds(env, now);
  const dayKey = dayKeyFor(now, group.day_start_hour);
  const existing = await env.DB.prepare(
    'SELECT * FROM rounds WHERE group_id = ? AND day_key = ?',
  )
    .bind(group.id, dayKey)
    .first<RoundRow>();
  if (existing) return existing;
  return createRoundForDay(env, group, dayKey, now);
}

export function assignmentFor(
  assignments: AssignmentRow[],
  userId: string,
): AssignmentRow | undefined {
  return assignments.find((a) => a.user_id === userId);
}

export function roundPayload(
  round: RoundRow,
  assignments: AssignmentRow[],
  users: Array<Pick<UserRow, 'id' | 'handle' | 'avatar_color'>>,
  mode: GroupRow['mode'],
) {
  const userMap = new Map(users.map((u) => [u.id, u]));
  let targetIds: string[] = [];
  try {
    targetIds = JSON.parse(round.target_ids_json);
  } catch {
    targetIds = [];
  }
  let summary: Record<string, unknown> = {};
  try {
    summary = JSON.parse(round.summary_json);
  } catch {
    summary = {};
  }
  return {
    id: round.id,
    groupId: round.group_id,
    dayKey: round.day_key,
    mode,
    phase: round.phase,
    startedAt: round.started_at,
    reviewAt: round.review_at,
    closedAt: round.closed_at,
    targetIds,
    selectionNote: round.selection_note,
    summary,
    assignments: assignments.map((a) => ({
      userId: a.user_id,
      handle: userMap.get(a.user_id)?.handle || 'Unknown',
      avatarColor: userMap.get(a.user_id)?.avatar_color || '#6F8266',
      team: a.team,
      status: a.status,
      caughtAt: a.caught_at,
      caughtBy: a.caught_by,
      isTarget: targetIds.includes(a.user_id),
    })),
  };
}
