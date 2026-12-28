import type { Context } from 'hono';
import type { Env, GroupRow, MembershipRow, UserRow } from './types';
import { getGroup, getMembership } from './engine';

export type AuthContext = Context<{
  Bindings: Env;
  Variables: { user: UserRow };
}>;

export async function requireMembership(
  c: AuthContext,
  groupId: string,
): Promise<
  | { ok: true; user: UserRow; group: GroupRow; membership: MembershipRow }
  | { ok: false; response: Response }
> {
  const user = c.get('user');
  const group = await getGroup(c.env, groupId);
  if (!group) return { ok: false, response: c.json({ error: 'Group not found' }, 404) };
  const membership = await getMembership(c.env, groupId, user.id);
  if (!membership) {
    return { ok: false, response: c.json({ error: 'Not a member of this group' }, 403) };
  }
  return { ok: true, user, group, membership };
}
