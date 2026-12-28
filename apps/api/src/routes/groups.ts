import { Hono } from 'hono';
import { z } from 'zod';
import { requireAuth } from '../auth';
import { addEvent } from '../db';
import { ensureCurrentRound, getMembers, roomStub } from '../engine';
import { AREA_PRESETS, classifyPosition } from '../geo';
import { genInviteCode, genId, parseBody } from '../helpers';
import { isGameMode, MODES } from '../modes';
import { requireMembership } from '../guards';
import { getZones } from '../db';
import type { Env, GroupRow, UserRow } from '../types';

const createGroupSchema = z.object({
  name: z.string().trim().min(2).max(40),
  mode: z.string().default('classic').refine(isGameMode, 'Unknown game mode'),
  areaName: z.string().trim().min(1).max(60).default('Manchester'),
  areaCenterLat: z.number().min(-90).max(90).optional(),
  areaCenterLng: z.number().min(-180).max(180).optional(),
  areaRadiusM: z.number().int().min(500).max(2_000_000).optional(),
  areaPolygon: z.array(z.tuple([z.number(), z.number()])).min(3).max(100).nullable().optional(),
  locationIntervalS: z.number().int().min(5).max(300).default(5),
  dayStartHour: z.number().int().min(0).max(23).default(0),
});

const updateGroupSchema = createGroupSchema.partial().extend({
  verificationRadiusM: z.number().int().min(25).max(1000).optional(),
  catchRadiusM: z.number().int().min(10).max(1000).optional(),
});

const circleZoneSchema = z.object({
  kind: z.literal('circle'),
  label: z.string().trim().min(1).max(60),
  centerLat: z.number().min(-90).max(90),
  centerLng: z.number().min(-180).max(180),
  radiusM: z.number().min(20).max(5000),
});

const polygonZoneSchema = z.object({
  kind: z.literal('polygon'),
  label: z.string().trim().min(1).max(60),
  polygon: z.array(z.tuple([z.number(), z.number()])).min(3).max(40),
});

export const groupRoutes = new Hono<{
  Bindings: Env;
  Variables: { user: UserRow };
}>();

groupRoutes.use('*', requireAuth);

groupRoutes.get('/', async (c) => {
  const user = c.get('user');
  const { results: rows } = await c.env.DB.prepare(
    `SELECT g.*, m.role, m.last_zone,
            (SELECT COUNT(*) FROM memberships mm WHERE mm.group_id = g.id) AS member_count,
            (SELECT phase FROM rounds r WHERE r.group_id = g.id ORDER BY r.day_key DESC LIMIT 1) AS round_phase
     FROM memberships m JOIN groups g ON g.id = m.group_id
     WHERE m.user_id = ? ORDER BY g.created_at DESC`,
  )
    .bind(user.id)
    .all<GroupRow & { role: string; last_zone: string; member_count: number; round_phase: string | null }>();

  const groups = await Promise.all(
    rows.map(async (r) => {
      const round = await ensureCurrentRound(c.env, r);
      return {
        id: r.id,
        name: r.name,
        inviteCode: r.invite_code,
        mode: r.mode,
        areaName: r.area_name,
        areaCenterLat: r.area_center_lat,
        areaCenterLng: r.area_center_lng,
        areaRadiusM: r.area_radius_m,
        areaPolygon: r.area_polygon_json ? JSON.parse(r.area_polygon_json) : null,
        memberCount: r.member_count,
        role: r.role,
        roundId: round.id,
        roundPhase: round.phase,
        roundDayKey: round.day_key,
        targets: JSON.parse(round.target_ids_json) as string[],
      };
    }),
  );
  return c.json({ groups });
});

groupRoutes.post('/', async (c) => {
  const parsed = await parseBody(c, createGroupSchema);
  if (!parsed.ok) return parsed.response;
  const input = parsed.data;
  const user = c.get('user');
  const preset = AREA_PRESETS.find((p) => p.name === input.areaName);

  const id = genId();
  let inviteCode = genInviteCode();
  for (let i = 0; i < 5; i++) {
    const exists = await c.env.DB.prepare('SELECT id FROM groups WHERE invite_code = ?')
      .bind(inviteCode)
      .first();
    if (!exists) break;
    inviteCode = genInviteCode();
  }

  await c.env.DB.prepare(
    `INSERT INTO groups (id, name, invite_code, mode, area_name, area_center_lat, area_center_lng,
                         area_radius_m, area_polygon_json, location_interval_s, day_start_hour, created_by, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  )
    .bind(
      id,
      input.name,
      inviteCode,
      input.mode,
      input.areaName,
      input.areaCenterLat ?? preset?.lat ?? 53.4808,
       input.areaCenterLng ?? preset?.lng ?? -2.2426,
       input.areaRadiusM ?? preset?.radius_m ?? 12000,
       input.areaPolygon ? JSON.stringify(input.areaPolygon) : null,
      input.locationIntervalS,
      input.dayStartHour,
      user.id,
      Date.now(),
    )
    .run();

  await c.env.DB.prepare(
    "INSERT INTO memberships (group_id, user_id, role, joined_at) VALUES (?, ?, 'owner', ?)",
  )
    .bind(id, user.id, Date.now())
    .run();

  await addEvent(c.env, id, 'group.created', user.id, { name: input.name, mode: input.mode });
  return c.json({ id, inviteCode }, 201);
});

groupRoutes.post('/join', async (c) => {
  const parsed = await parseBody(c, z.object({ inviteCode: z.string().trim().toUpperCase().min(4).max(12) }));
  if (!parsed.ok) return parsed.response;
  const user = c.get('user');
  const group = await c.env.DB.prepare('SELECT * FROM groups WHERE invite_code = ?')
    .bind(parsed.data.inviteCode)
    .first<GroupRow>();
  if (!group) return c.json({ error: 'Invite code not found' }, 404);

  const existing = await c.env.DB.prepare(
    'SELECT user_id FROM memberships WHERE group_id = ? AND user_id = ?',
  )
    .bind(group.id, user.id)
    .first();
  if (!existing) {
    await c.env.DB.prepare(
      "INSERT INTO memberships (group_id, user_id, role, joined_at) VALUES (?, ?, 'player', ?)",
    )
      .bind(group.id, user.id, Date.now())
      .run();
    await addEvent(c.env, group.id, 'member.joined', user.id, { handle: user.handle });
  }
  return c.json({ id: group.id, name: group.name });
});

groupRoutes.get('/:id', async (c) => {
  const groupId = c.req.param('id');
  const auth = await requireMembership(c, groupId);
  if (!auth.ok) return auth.response;
  const { group, user, membership } = auth;
  const round = await ensureCurrentRound(c.env, group);
  const [members, zones] = await Promise.all([getMembers(c.env, groupId), getZones(c.env, groupId)]);
  const { results: statsRows } = await c.env.DB.prepare(
    'SELECT user_id, points, hits, days_survived, times_caught, catches_made FROM stats WHERE group_id = ?',
  )
    .bind(groupId)
    .all<{ user_id: string; points: number; hits: number; days_survived: number; times_caught: number; catches_made: number }>();
  const statsMap = new Map(statsRows.map((s) => [s.user_id, s]));

  return c.json({
    group: {
      id: group.id,
      name: group.name,
      inviteCode: group.invite_code,
      mode: group.mode,
      areaName: group.area_name,
      areaCenterLat: group.area_center_lat,
      areaCenterLng: group.area_center_lng,
      areaRadiusM: group.area_radius_m,
      areaPolygon: group.area_polygon_json ? JSON.parse(group.area_polygon_json) : null,
      locationIntervalS: Math.max(MODES[group.mode].locationIntervalOverride ?? 5, group.location_interval_s),
      verificationRadiusM: group.verification_radius_m,
      catchRadiusM: group.catch_radius_m,
      dayStartHour: group.day_start_hour,
      createdBy: group.created_by,
    },
    myRole: membership.role,
    me: { id: user.id, handle: user.handle, avatarColor: user.avatar_color },
    members: members.map((m) => ({
      id: m.user_id,
      handle: m.handle,
      avatarColor: m.avatar_color,
      role: m.role,
      zone: m.last_zone,
      lastLocationAt: m.last_location_at,
      hasHome: m.home_lat !== null && m.home_lng !== null,
      stats: statsMap.get(m.user_id) || {
        points: 0,
        hits: 0,
        days_survived: 0,
        times_caught: 0,
        catches_made: 0,
      },
    })),
    zones: zones.map((z) => ({
      id: z.id,
      label: z.label,
      kind: z.kind,
      centerLat: z.center_lat,
      centerLng: z.center_lng,
      radiusM: z.radius_m,
      polygon: z.polygon_json ? JSON.parse(z.polygon_json) : null,
    })),
    roundId: round.id,
  });
});

groupRoutes.patch('/:id', async (c) => {
  const groupId = c.req.param('id');
  const auth = await requireMembership(c, groupId);
  if (!auth.ok) return auth.response;
  if (auth.membership.role !== 'owner') return c.json({ error: 'Owner only' }, 403);
  const parsed = await parseBody(c, updateGroupSchema);
  if (!parsed.ok) return parsed.response;
  const input = parsed.data;

  const fields: string[] = [];
  const values: Array<string | number> = [];
  const map: Record<string, unknown> = {
    name: input.name,
    mode: input.mode,
    area_name: input.areaName,
     area_radius_m: input.areaRadiusM,
     area_polygon_json: input.areaPolygon === undefined ? undefined : input.areaPolygon ? JSON.stringify(input.areaPolygon) : null,
    location_interval_s: input.locationIntervalS,
    day_start_hour: input.dayStartHour,
    verification_radius_m: input.verificationRadiusM,
    catch_radius_m: input.catchRadiusM,
  };
  for (const [column, value] of Object.entries(map)) {
    if (value !== undefined) {
      fields.push(`${column} = ?`);
      values.push(value as string | number);
    }
  }
  if (input.areaCenterLat !== undefined && input.areaCenterLng !== undefined) {
    fields.push('area_center_lat = ?', 'area_center_lng = ?');
    values.push(input.areaCenterLat, input.areaCenterLng);
  } else if (input.areaName) {
    const preset = AREA_PRESETS.find((p) => p.name === input.areaName);
    if (preset) {
      fields.push('area_center_lat = ?', 'area_center_lng = ?');
      values.push(preset.lat, preset.lng);
      if (input.areaRadiusM === undefined) {
        fields.push('area_radius_m = ?');
        values.push(preset.radius_m);
      }
    }
  }
  if (fields.length === 0) return c.json({ error: 'Nothing to update' }, 400);
  await c.env.DB.prepare(`UPDATE groups SET ${fields.join(', ')} WHERE id = ?`)
    .bind(...values, groupId)
    .run();
  return c.json({ ok: true });
});

groupRoutes.delete('/:id', async (c) => {
  const groupId = c.req.param('id');
  const auth = await requireMembership(c, groupId);
  if (!auth.ok) return auth.response;
  if (auth.membership.role !== 'owner') return c.json({ error: 'Owner only' }, 403);
  await c.env.DB.prepare('DELETE FROM groups WHERE id = ?').bind(groupId).run();
  return c.json({ ok: true });
});

groupRoutes.post('/:id/zones', async (c) => {
  const groupId = c.req.param('id');
  const auth = await requireMembership(c, groupId);
  if (!auth.ok) return auth.response;
  if (auth.membership.role !== 'owner') return c.json({ error: 'Owner only' }, 403);
  const parsed = await parseBody(c, z.discriminatedUnion('kind', [circleZoneSchema, polygonZoneSchema]));
  if (!parsed.ok) return parsed.response;
  const input = parsed.data;
  const id = genId();
  await c.env.DB.prepare(
    `INSERT INTO exclude_zones (id, group_id, label, kind, center_lat, center_lng, radius_m, polygon_json, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  )
    .bind(
      id,
      groupId,
      input.label,
      input.kind,
      input.kind === 'circle' ? input.centerLat : null,
      input.kind === 'circle' ? input.centerLng : null,
      input.kind === 'circle' ? input.radiusM : null,
      input.kind === 'polygon' ? JSON.stringify(input.polygon) : null,
      Date.now(),
    )
    .run();
  await addEvent(c.env, groupId, 'zone.created', auth.user.id, { label: input.label, kind: input.kind });
  return c.json({ id }, 201);
});

groupRoutes.delete('/:id/zones/:zoneId', async (c) => {
  const groupId = c.req.param('id');
  const auth = await requireMembership(c, groupId);
  if (!auth.ok) return auth.response;
  if (auth.membership.role !== 'owner') return c.json({ error: 'Owner only' }, 403);
  await c.env.DB.prepare('DELETE FROM exclude_zones WHERE id = ? AND group_id = ?')
    .bind(c.req.param('zoneId'), groupId)
    .run();
  return c.json({ ok: true });
});

groupRoutes.put('/:id/home', async (c) => {
  const groupId = c.req.param('id');
  const auth = await requireMembership(c, groupId);
  if (!auth.ok) return auth.response;
  const parsed = await parseBody(c, z.object({ lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180) }));
  if (!parsed.ok) return parsed.response;
  const zone = classifyPosition(parsed.data.lat, parsed.data.lng, auth.group, await getZones(c.env, groupId));
  await c.env.DB.prepare(
    'UPDATE memberships SET home_lat = ?, home_lng = ? WHERE group_id = ? AND user_id = ?',
  )
    .bind(parsed.data.lat, parsed.data.lng, groupId, auth.user.id)
    .run();
  return c.json({ ok: true, zone });
});

groupRoutes.delete('/:id/members/me', async (c) => {
  const groupId = c.req.param('id');
  const auth = await requireMembership(c, groupId);
  if (!auth.ok) return auth.response;
  await c.env.DB.prepare('DELETE FROM memberships WHERE group_id = ? AND user_id = ?')
    .bind(groupId, auth.user.id)
    .run();
  if (auth.membership.role === 'owner') {
    const next = await c.env.DB.prepare(
      "SELECT user_id FROM memberships WHERE group_id = ? AND role = 'player' LIMIT 1",
    )
      .bind(groupId)
      .first<{ user_id: string }>();
    if (next) {
      await c.env.DB.prepare("UPDATE memberships SET role = 'owner' WHERE group_id = ? AND user_id = ?")
        .bind(groupId, next.user_id)
        .run();
    } else {
      await c.env.DB.prepare('DELETE FROM groups WHERE id = ?').bind(groupId).run();
    }
  }
  return c.json({ ok: true });
});

groupRoutes.get('/:id/live', async (c) => {
  const groupId = c.req.param('id');
  const auth = await requireMembership(c, groupId);
  if (!auth.ok) return auth.response;
  const round = await ensureCurrentRound(c.env, auth.group);
  const { results: assignments } = await c.env.DB.prepare(
    'SELECT * FROM round_assignments WHERE round_id = ? AND user_id = ?',
  )
    .bind(round.id, auth.user.id)
    .all<{ team: string }>();
  const team = assignments[0]?.team || 'hitman';
  const url = new URL('https://room/ws');
  url.searchParams.set('userId', auth.user.id);
  url.searchParams.set('team', team);
  url.searchParams.set('mode', auth.group.mode);
  url.searchParams.set('targetSeesHunters', MODES[auth.group.mode].targetSeesHunters ? '1' : '0');
  return roomStub(c.env, groupId).fetch(url.toString(), {
    headers: {
      'X-Internal-Secret': c.env.INTERNAL_SECRET,
      Upgrade: 'websocket',
    },
  });
});

groupRoutes.get('/:id/events', async (c) => {
  const groupId = c.req.param('id');
  const auth = await requireMembership(c, groupId);
  if (!auth.ok) return auth.response;
  const { results } = await c.env.DB.prepare(
    'SELECT id, type, actor_id, payload_json, created_at FROM events WHERE group_id = ? ORDER BY id DESC LIMIT 50',
  )
    .bind(groupId)
    .all();
  return c.json({
    events: results.map((r) => ({
      id: r.id,
      type: r.type,
      actorId: r.actor_id,
      payload: JSON.parse((r.payload_json as string) || '{}'),
      createdAt: r.created_at,
    })),
  });
});
