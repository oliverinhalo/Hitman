import { Hono } from 'hono';
import { z } from 'zod';
import { requireAuth } from '../auth';
import { addEvent, adjustStats, ensureStats, getZones } from '../db';
import {
  assignmentFor,
  ensureCurrentRound,
  getAssignments,
  getGroup,
  getMembership,
  getRound,
  publishEvent,
  publishPositions,
  roundPayload,
} from '../engine';
import { classifyPosition, haversineMeters } from '../geo';
import { genId, parseBody } from '../helpers';
import type { LivePosition } from '../live';
import { isHunterTeam, MODES } from '../modes';
import { requireMembership } from '../guards';
import type { Env, SubmissionRow, UserRow } from '../types';

const MAX_PHOTO_BYTES = 5 * 1024 * 1024;

function detectImageMime(bytes: Uint8Array): 'image/jpeg' | 'image/png' | 'image/webp' | null {
  if (bytes.length > 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'image/jpeg';
  }
  if (
    bytes.length > 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47
  ) {
    return 'image/png';
  }
  if (
    bytes.length > 12 &&
    String.fromCharCode(...bytes.slice(0, 4)) === 'RIFF' &&
    String.fromCharCode(...bytes.slice(8, 12)) === 'WEBP'
  ) {
    return 'image/webp';
  }
  return null;
}

async function getUsersMap(env: Env, groupId: string) {
  const { results } = await env.DB.prepare(
    `SELECT u.id, u.handle, u.avatar_color FROM users u
     JOIN memberships m ON m.user_id = u.id WHERE m.group_id = ?`,
  )
    .bind(groupId)
    .all<{ id: string; handle: string; avatar_color: string }>();
  return results;
}

export const playRoutes = new Hono<{
  Bindings: Env;
  Variables: { user: UserRow };
}>();

playRoutes.use('*', requireAuth);

playRoutes.post('/groups/:id/location', async (c) => {
  const groupId = c.req.param('id');
  const auth = await requireMembership(c, groupId);
  if (!auth.ok) return auth.response;
  const parsed = await parseBody(
    c,
    z.object({
      lat: z.number().finite().min(-90).max(90),
      lng: z.number().finite().min(-180).max(180),
      accuracy: z.number().finite().min(0).max(5000).default(30),
    }),
  );
  if (!parsed.ok) return parsed.response;
  const { lat, lng, accuracy } = parsed.data;
  if (accuracy > 250) {
    return c.json({ error: 'GPS accuracy too low to share (need <= 250m)' }, 422);
  }

  const { group, user } = auth;
  const zones = await getZones(c.env, groupId);
  const zone = classifyPosition(lat, lng, group, zones);
  const round = await ensureCurrentRound(c.env, group);
  const assignments = await getAssignments(c.env, round.id);
  const assignment = assignmentFor(assignments, user.id);
  const now = Date.now();
  const team = assignment?.team || MODES[group.mode].hunterTeam;
  const status = assignment?.status || 'active';
  const isInside = zone === 'inside';

  await c.env.DB.prepare(
    `UPDATE memberships
     SET last_lat = ?, last_lng = ?, last_accuracy_m = ?, last_location_at = ?, last_zone = ?
     WHERE group_id = ? AND user_id = ?`,
  )
    .bind(
      isInside ? lat : null,
      isInside ? lng : null,
      accuracy,
      isInside ? now : null,
      zone,
      groupId,
      user.id,
    )
    .run();

  const position: LivePosition = {
    userId: user.id,
    lat,
    lng,
    accuracy,
    zone,
    ts: now,
    team,
    status,
    masked: !isInside,
  };
  await publishPositions(c.env, groupId, [position]);

  let distanceToTargetM: number | null = null;
  if (isInside) {
    let targetIds: string[] = [];
    try {
      targetIds = JSON.parse(round.target_ids_json);
    } catch {
      targetIds = [];
    }
    for (const targetId of targetIds) {
      if (targetId === user.id) continue;
      const target = await getMembership(c.env, groupId, targetId);
      if (target?.last_lat != null && target.last_lng != null) {
        const d = haversineMeters(lat, lng, target.last_lat, target.last_lng);
        if (distanceToTargetM === null || d < distanceToTargetM) distanceToTargetM = Math.round(d);
      }
    }
  }

  return c.json({
    ok: true,
    zone,
    ts: now,
    distanceToTargetM,
    intervalS: Math.max(MODES[group.mode].locationIntervalOverride ?? 5, group.location_interval_s),
  });
});

playRoutes.get('/groups/:id/round', async (c) => {
  const groupId = c.req.param('id');
  const auth = await requireMembership(c, groupId);
  if (!auth.ok) return auth.response;
  const { group, user } = auth;
  const round = await ensureCurrentRound(c.env, group);
  const [assignments, users, zones] = await Promise.all([
    getAssignments(c.env, round.id),
    getUsersMap(c.env, groupId),
    getZones(c.env, groupId),
  ]);
  const { results: submissions } = await c.env.DB.prepare(
    'SELECT id, hitman_id, target_id, distance_m, gps_within_radius, status, created_at, reviewed_at FROM submissions WHERE round_id = ? ORDER BY created_at DESC',
  )
    .bind(round.id)
    .all();
  const { results: catches } = await c.env.DB.prepare(
    'SELECT * FROM catches WHERE round_id = ? ORDER BY created_at DESC',
  )
    .bind(round.id)
    .all();

  const myAssignment = assignmentFor(assignments, user.id);
  let targetIds: string[] = [];
  try {
    targetIds = JSON.parse(round.target_ids_json);
  } catch {
    targetIds = [];
  }

  return c.json({
    serverTime: Date.now(),
    group: {
      id: group.id,
      name: group.name,
      mode: group.mode,
      areaName: group.area_name,
      areaCenterLat: group.area_center_lat,
      areaCenterLng: group.area_center_lng,
      areaRadiusM: group.area_radius_m,
      locationIntervalS: Math.max(MODES[group.mode].locationIntervalOverride ?? 5, group.location_interval_s),
      verificationRadiusM: group.verification_radius_m,
      catchRadiusM: group.catch_radius_m,
      dayStartHour: group.day_start_hour,
    },
    round: roundPayload(round, assignments, users, group.mode),
    myAssignment: myAssignment || null,
    isTarget: targetIds.includes(user.id),
    zones: zones.map((z) => ({
      id: z.id,
      label: z.label,
      kind: z.kind,
      centerLat: z.center_lat,
      centerLng: z.center_lng,
      radiusM: z.radius_m,
      polygon: z.polygon_json ? JSON.parse(z.polygon_json) : null,
    })),
    submissions: submissions.map((s) => ({
      id: s.id,
      hitmanId: s.hitman_id,
      targetId: s.target_id,
      distanceM: s.distance_m,
      gpsWithinRadius: Boolean(s.gps_within_radius),
      status: s.status,
      createdAt: s.created_at,
      reviewedAt: s.reviewed_at,
    })),
    catches: catches.map((c) => ({
      id: c.id,
      catcherId: c.catcher_id,
      caughtId: c.caught_id,
      distanceM: c.distance_m,
      createdAt: c.created_at,
    })),
    users: users.map((u) => ({ id: u.id, handle: u.handle, avatarColor: u.avatar_color })),
  });
});

playRoutes.post('/rounds/:id/close-early', async (c) => {
  const round = await getRound(c.env, c.req.param('id'));
  if (!round) return c.json({ error: 'Round not found' }, 404);
  const auth = await requireMembership(c, round.group_id);
  if (!auth.ok) return auth.response;
  if (auth.membership.role !== 'owner') return c.json({ error: 'Owner only' }, 403);
  if (round.phase !== 'active') return c.json({ error: 'Round is not active' }, 409);
  await c.env.DB.prepare(
    "UPDATE rounds SET phase = 'review', review_at = ? WHERE id = ?",
  )
    .bind(Date.now(), round.id)
    .run();
  await addEvent(c.env, round.group_id, 'round.review_opened', auth.user.id, { early: true }, round.id);
  await publishEvent(c.env, round.group_id, { type: 'round.review_opened', roundId: round.id, early: true });
  return c.json({ ok: true, phase: 'review' });
});

playRoutes.post('/rounds/:id/submissions', async (c) => {
  const round = await getRound(c.env, c.req.param('id'));
  if (!round) return c.json({ error: 'Round not found' }, 404);
  const auth = await requireMembership(c, round.group_id);
  if (!auth.ok) return auth.response;
  const { group, user } = auth;
  if (round.phase !== 'active') {
    return c.json({ error: 'Submissions are closed for this round' }, 409);
  }

  const parsed = await parseBody(
    c,
    z.object({
      photoBase64: z.string().min(100),
      circle: z.object({
        x: z.number().min(0).max(1),
        y: z.number().min(0).max(1),
        r: z.number().min(0.02).max(0.5),
      }),
      lat: z.number().finite().min(-90).max(90),
      lng: z.number().finite().min(-180).max(180),
      accuracy: z.number().finite().min(0).max(5000).default(30),
      targetId: z.string().optional(),
    }),
  );
  if (!parsed.ok) return parsed.response;
  const input = parsed.data;
  if (input.accuracy > 150) {
    return c.json({ error: 'GPS accuracy too low to submit (need <= 150m)' }, 422);
  }

  const mode = MODES[group.mode];
  const assignments = await getAssignments(c.env, round.id);
  const assignment = assignmentFor(assignments, user.id);
  if (!assignment || !isHunterTeam(assignment.team)) {
    return c.json({ error: 'Your role cannot submit photos this round' }, 403);
  }
  if (assignment.status !== 'active') {
    return c.json({ error: 'You have been caught and cannot submit photos' }, 403);
  }

  let targetIds: string[] = [];
  try {
    targetIds = JSON.parse(round.target_ids_json);
  } catch {
    targetIds = [];
  }
  const targetId = input.targetId || targetIds[0];
  if (!targetId || !targetIds.includes(targetId)) {
    return c.json({ error: 'No valid target for this mode' }, 400);
  }

  const [zones, targetMembership, photoDataUrl, pendingCount, approvedCount] = await Promise.all([
    getZones(c.env, group.id),
    getMembership(c.env, group.id, targetId),
    Promise.resolve(input.photoBase64.includes(',') ? input.photoBase64.split(',')[1] : input.photoBase64),
    c.env.DB.prepare(
      "SELECT COUNT(*) AS n FROM submissions WHERE round_id = ? AND hitman_id = ? AND status = 'pending'",
    )
      .bind(round.id, user.id)
      .first<{ n: number }>(),
    c.env.DB.prepare(
      "SELECT COUNT(*) AS n FROM submissions WHERE round_id = ? AND hitman_id = ? AND status = 'approved'",
    )
      .bind(round.id, user.id)
      .first<{ n: number }>(),
  ]);

  if ((pendingCount?.n || 0) >= 3) {
    return c.json({ error: 'You already have 3 photos awaiting review' }, 429);
  }
  if ((approvedCount?.n || 0) > 0) {
    return c.json({ error: 'You already have an approved hit this round' }, 409);
  }

  const hitmanZone = classifyPosition(input.lat, input.lng, group, zones);
  if (hitmanZone !== 'inside') {
    return c.json(
      { error: hitmanZone === 'excluded' ? 'Photos cannot be taken inside an exclude zone' : 'You are outside the play area' },
      422,
    );
  }
  if (
    !targetMembership ||
    targetMembership.last_zone !== 'inside' ||
    targetMembership.last_lat === null ||
    targetMembership.last_lng === null ||
    targetMembership.last_location_at === null ||
    Date.now() - targetMembership.last_location_at > 180_000
  ) {
    return c.json({ error: 'Target has no recent GPS fix inside the play area' }, 422);
  }

  const distanceM = haversineMeters(
    input.lat,
    input.lng,
    targetMembership.last_lat,
    targetMembership.last_lng,
  );
  const toleranceM =
    Math.min(input.accuracy, 100) +
    Math.min(targetMembership.last_accuracy_m ?? 30, 100) +
    (group.mode === 'ghost' ? 60 : 0);
  const within = distanceM <= group.verification_radius_m + toleranceM;
  if (!within) {
    return c.json(
      {
        error: `GPS check failed: ${Math.round(distanceM)}m from target (limit ${group.verification_radius_m}m + ${Math.round(toleranceM)}m tolerance)`,
        distanceM: Math.round(distanceM),
        limitM: group.verification_radius_m + Math.round(toleranceM),
      },
      422,
    );
  }

  let bytes: Uint8Array;
  try {
    bytes = Uint8Array.from(atob(photoDataUrl), (ch) => ch.charCodeAt(0));
  } catch {
    return c.json({ error: 'Invalid photo encoding' }, 400);
  }
  if (bytes.length === 0 || bytes.length > MAX_PHOTO_BYTES) {
    return c.json({ error: 'Photo must be under 5MB' }, 413);
  }
  const mime = detectImageMime(bytes);
  if (!mime) return c.json({ error: 'Photo must be JPEG, PNG or WebP' }, 400);

  const id = genId();
  const photoKey = `photos/${group.id}/${round.id}/${id}.${mime === 'image/jpeg' ? 'jpg' : mime === 'image/png' ? 'png' : 'webp'}`;
  await c.env.PHOTOS.put(photoKey, bytes, {
    httpMetadata: { contentType: mime },
    customMetadata: { groupId: group.id, roundId: round.id, hitmanId: user.id },
  });

  const now = Date.now();
  await c.env.DB.prepare(
    `INSERT INTO submissions
     (id, round_id, group_id, hitman_id, target_id, photo_key, circle_json,
      hitman_lat, hitman_lng, hitman_accuracy_m, target_lat, target_lng, target_accuracy_m,
      distance_m, gps_within_radius, status, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?)`,
  )
    .bind(
      id,
      round.id,
      group.id,
      user.id,
      targetId,
      photoKey,
      JSON.stringify(input.circle),
      input.lat,
      input.lng,
      input.accuracy,
      targetMembership.last_lat,
      targetMembership.last_lng,
      targetMembership.last_accuracy_m ?? 30,
      distanceM,
      1,
      now,
    )
    .run();

  await adjustStats(c.env, user.id, group.id, { photos_submitted: 1 });
  await addEvent(c.env, group.id, 'submission.created', user.id, { targetId, distanceM: Math.round(distanceM) }, round.id);
  await publishEvent(c.env, group.id, {
    type: 'submission.created',
    roundId: round.id,
    targetId,
    hitmanId: user.id,
    distanceM: Math.round(distanceM),
  });

  return c.json(
    {
      id,
      status: 'pending',
      distanceM: Math.round(distanceM),
      gpsWithinRadius: true,
      toleranceM: Math.round(toleranceM),
      reviewAt: round.review_at,
    },
    201,
  );
});

playRoutes.get('/rounds/:id/review-queue', async (c) => {
  const round = await getRound(c.env, c.req.param('id'));
  if (!round) return c.json({ error: 'Round not found' }, 404);
  const auth = await requireMembership(c, round.group_id);
  if (!auth.ok) return auth.response;
  let targetIds: string[] = [];
  try {
    targetIds = JSON.parse(round.target_ids_json);
  } catch {
    targetIds = [];
  }
  if (!targetIds.includes(auth.user.id)) {
    return c.json({ error: 'Only the target can review photos of themselves' }, 403);
  }
  const { results } = await c.env.DB.prepare(
    'SELECT * FROM submissions WHERE round_id = ? AND target_id = ? ORDER BY created_at DESC',
  )
    .bind(round.id, auth.user.id)
    .all<SubmissionRow>();
  const { results: users } = await c.env.DB.prepare(
    'SELECT id, handle, avatar_color FROM users',
  ).all<{ id: string; handle: string; avatar_color: string }>();
  const userMap = new Map(users.map((u) => [u.id, u]));

  return c.json({
    phase: round.phase,
    reviewAt: round.review_at,
    canVerdict: round.phase === 'review',
    submissions: results.map((s) => ({
      id: s.id,
      hitmanId: s.hitman_id,
      hitmanHandle: userMap.get(s.hitman_id)?.handle || 'Unknown',
      hitmanColor: userMap.get(s.hitman_id)?.avatar_color || '#6F8266',
      photoUrl: `/api/photos/${s.id}`,
      circle: JSON.parse(s.circle_json),
      distanceM: Math.round(s.distance_m),
      hitmanAccuracyM: Math.round(s.hitman_accuracy_m),
      targetAccuracyM: Math.round(s.target_accuracy_m),
      gpsWithinRadius: Boolean(s.gps_within_radius),
      status: s.status,
      verdictNote: s.verdict_note,
      createdAt: s.created_at,
      reviewedAt: s.reviewed_at,
    })),
  });
});

playRoutes.post('/submissions/:id/verdict', async (c) => {
  const submission = await c.env.DB.prepare('SELECT * FROM submissions WHERE id = ?')
    .bind(c.req.param('id'))
    .first<SubmissionRow>();
  if (!submission) return c.json({ error: 'Submission not found' }, 404);
  const auth = await requireMembership(c, submission.group_id);
  if (!auth.ok) return auth.response;
  if (submission.target_id !== auth.user.id) {
    return c.json({ error: 'Only the photographed target can verify this photo' }, 403);
  }
  const parsed = await parseBody(
    c,
    z.object({ approved: z.boolean(), note: z.string().trim().max(240).optional() }),
  );
  if (!parsed.ok) return parsed.response;
  if (submission.status !== 'pending') {
    return c.json({ error: 'This photo has already been reviewed' }, 409);
  }
  const round = await getRound(c.env, submission.round_id);
  if (!round || round.phase !== 'review') {
    return c.json({ error: 'Verification opens at the end of the day' }, 409);
  }

  const mode = MODES[auth.group.mode];
  const now = Date.now();
  await c.env.DB.prepare(
    "UPDATE submissions SET status = ?, verdict_note = ?, reviewed_by = ?, reviewed_at = ? WHERE id = ?",
  )
    .bind(
      parsed.data.approved ? 'approved' : 'rejected',
      parsed.data.note || null,
      auth.user.id,
      now,
      submission.id,
    )
    .run();

  if (parsed.data.approved) {
    const current = await ensureStats(c.env, submission.hitman_id, auth.group.id);
    const streak = current.current_streak + 1;
    await adjustStats(c.env, submission.hitman_id, auth.group.id, {
      hits: 1,
      points: mode.photoPoints + (submission.gps_within_radius ? 40 : 0),
    });
    await c.env.DB.prepare(
      'UPDATE stats SET current_streak = ?, best_streak = MAX(best_streak, ?), updated_at = ? WHERE user_id = ? AND group_id = ?',
    )
      .bind(streak, streak, now, submission.hitman_id, auth.group.id)
      .run();
  } else {
    await adjustStats(c.env, submission.hitman_id, auth.group.id, {
      photos_rejected: 1,
      points: -10,
      current_streak: 0,
    });
  }

  await addEvent(
    c.env,
    auth.group.id,
    parsed.data.approved ? 'submission.approved' : 'submission.rejected',
    auth.user.id,
    { submissionId: submission.id, hitmanId: submission.hitman_id, note: parsed.data.note },
    submission.round_id,
  );
  await publishEvent(c.env, auth.group.id, {
    type: parsed.data.approved ? 'submission.approved' : 'submission.rejected',
    roundId: submission.round_id,
    submissionId: submission.id,
    hitmanId: submission.hitman_id,
    approved: parsed.data.approved,
  });

  return c.json({ ok: true, status: parsed.data.approved ? 'approved' : 'rejected' });
});

playRoutes.post('/rounds/:id/catches', async (c) => {
  const round = await getRound(c.env, c.req.param('id'));
  if (!round) return c.json({ error: 'Round not found' }, 404);
  const auth = await requireMembership(c, round.group_id);
  if (!auth.ok) return auth.response;
  if (round.phase !== 'active') return c.json({ error: 'Round is not active' }, 409);

  const parsed = await parseBody(c, z.object({ hitmanId: z.string().min(1) }));
  if (!parsed.ok) return parsed.response;
  const mode = MODES[auth.group.mode];
  const assignments = await getAssignments(c.env, round.id);
  const catcher = assignmentFor(assignments, auth.user.id);
  const victim = assignmentFor(assignments, parsed.data.hitmanId);
  if (!catcher || !mode.catchers.includes(catcher.team) || catcher.status !== 'active') {
    return c.json({ error: 'Your role cannot make catches this round' }, 403);
  }
  if (!victim || !isHunterTeam(victim.team) || victim.status !== 'active') {
    return c.json({ error: 'That player is not an active hunter' }, 400);
  }

  const [catcherMembership, victimMembership] = await Promise.all([
    getMembership(c.env, auth.group.id, auth.user.id),
    getMembership(c.env, auth.group.id, parsed.data.hitmanId),
  ]);
  if (
    catcherMembership?.last_zone !== 'inside' ||
    victimMembership?.last_zone !== 'inside' ||
    catcherMembership.last_lat === null ||
    catcherMembership.last_lng === null ||
    victimMembership.last_lat === null ||
    victimMembership.last_lng === null
  ) {
    return c.json({ error: 'Both players must have a live GPS fix inside the play area' }, 422);
  }

  const distanceM = haversineMeters(
    catcherMembership.last_lat,
    catcherMembership.last_lng,
    victimMembership.last_lat,
    victimMembership.last_lng,
  );
  const toleranceM =
    Math.min(catcherMembership.last_accuracy_m ?? 30, 100) +
    Math.min(victimMembership.last_accuracy_m ?? 30, 100);
  if (distanceM > auth.group.catch_radius_m + toleranceM) {
    return c.json(
      { error: `Player is ${Math.round(distanceM)}m away (catch range ${auth.group.catch_radius_m}m)` },
      422,
    );
  }

  const now = Date.now();
  await c.env.DB.prepare(
    "UPDATE round_assignments SET status = 'caught', caught_at = ?, caught_by = ? WHERE round_id = ? AND user_id = ?",
  )
    .bind(now, auth.user.id, round.id, parsed.data.hitmanId)
    .run();
  await c.env.DB.prepare(
    'INSERT INTO catches (id, round_id, group_id, catcher_id, caught_id, distance_m, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
  )
    .bind(genId(), round.id, auth.group.id, auth.user.id, parsed.data.hitmanId, distanceM, now)
    .run();

  await adjustStats(c.env, auth.user.id, auth.group.id, {
    catches_made: 1,
    points: mode.catchPoints,
  });
  await adjustStats(c.env, parsed.data.hitmanId, auth.group.id, {
    times_caught: 1,
    points: -75,
    current_streak: 0,
  });
  await addEvent(
    c.env,
    auth.group.id,
    'player.caught',
    auth.user.id,
    { caughtId: parsed.data.hitmanId, distanceM: Math.round(distanceM) },
    round.id,
  );
  await publishEvent(c.env, auth.group.id, {
    type: 'player.caught',
    roundId: round.id,
    caughtId: parsed.data.hitmanId,
    catcherId: auth.user.id,
  });
  await publishPositions(c.env, auth.group.id, [
    {
      userId: parsed.data.hitmanId,
      lat: victimMembership.last_lat,
      lng: victimMembership.last_lng,
      accuracy: victimMembership.last_accuracy_m ?? 30,
      zone: 'inside',
      ts: now,
      team: victim.team,
      status: 'caught',
      masked: false,
    },
  ]);

  return c.json({ ok: true, distanceM: Math.round(distanceM) });
});

playRoutes.get('/photos/:id', async (c) => {
  const user = c.get('user');
  const submission = await c.env.DB.prepare('SELECT * FROM submissions WHERE id = ?')
    .bind(c.req.param('id'))
    .first<SubmissionRow>();
  if (!submission) return c.json({ error: 'Photo not found' }, 404);
  const membership = await getMembership(c.env, submission.group_id, user.id);
  if (
    !membership ||
    (submission.hitman_id !== user.id &&
      submission.target_id !== user.id &&
      membership.role !== 'owner')
  ) {
    return c.json({ error: 'Not authorized to view this photo' }, 403);
  }
  const object = await c.env.PHOTOS.get(submission.photo_key);
  if (!object) return c.json({ error: 'Photo data unavailable' }, 404);
  return new Response(object.body, {
    headers: {
      'Content-Type': object.httpMetadata?.contentType || 'image/jpeg',
      'Cache-Control': 'private, no-store',
    },
  });
});
