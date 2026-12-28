import type { Env, TeamId } from './types';

export interface LivePosition {
  userId: string;
  lat: number;
  lng: number;
  accuracy: number;
  zone: 'inside' | 'excluded' | 'outside';
  ts: number;
  team: TeamId;
  status: 'active' | 'caught' | 'excluded';
  masked: boolean;
}

interface SocketMeta {
  userId: string;
  team: TeamId;
  mode: string;
  targetSeesHunters: boolean;
}

interface StoredSocket {
  ws: WebSocket;
  meta: SocketMeta;
}

const HUNTER_TEAMS = new Set<TeamId>(['hitman', 'terrorist', 'interceptor']);
const POSITION_TTL_MS = 180_000;

export class GroupRoom implements DurableObject {
  private sockets = new Map<WebSocket, SocketMeta>();
  private positions = new Map<string, LivePosition>();

  constructor(
    private state: DurableObjectState,
    private env: Env,
  ) {
    this.state.setWebSocketAutoResponse(
      new WebSocketRequestResponsePair('ping', 'pong'),
    );
  }

  private async loadState() {
    if (this.positions.size > 0) return;
    const saved = await this.state.storage.get<Record<string, LivePosition>>('positions');
    if (saved) {
      for (const [id, pos] of Object.entries(saved)) this.positions.set(id, pos);
    }
  }

  private async saveState() {
    await this.state.storage.put('positions', Object.fromEntries(this.positions));
  }

  private authorized(request: Request): boolean {
    const secret = this.env.INTERNAL_SECRET;
    return !!secret && request.headers.get('X-Internal-Secret') === secret;
  }

  private prune() {
    const cutoff = Date.now() - POSITION_TTL_MS;
    for (const [id, pos] of this.positions) {
      if (pos.ts < cutoff) this.positions.delete(id);
    }
  }

  private visibleFor(recipient: SocketMeta): LivePosition[] {
    this.prune();
    const recipientIsTarget =
      recipient.team === 'target' ||
      recipient.team === 'counter_terrorist' ||
      recipient.team === 'protector';

    return Array.from(this.positions.values()).map((pos) => {
      const out: LivePosition = { ...pos };
      if (out.masked) {
        return {
          userId: out.userId,
          accuracy: 0,
          zone: out.zone,
          ts: out.ts,
          team: out.team,
          status: out.status,
          masked: true,
          lat: 0,
          lng: 0,
        };
      }
      if (recipientIsTarget && !recipient.targetSeesHunters && HUNTER_TEAMS.has(out.team)) {
        return {
          userId: out.userId,
          accuracy: 0,
          zone: out.zone,
          ts: out.ts,
          team: out.team,
          status: out.status,
          masked: true,
          lat: 0,
          lng: 0,
        };
      }
      return out;
    });
  }

  private broadcastEvent(event: Record<string, unknown>) {
    const message = JSON.stringify({ type: 'event', event, ts: Date.now() });
    for (const ws of this.sockets.keys()) {
      try {
        ws.send(message);
      } catch {
        this.sockets.delete(ws);
      }
    }
  }

  private broadcastPositions() {
    for (const [ws, meta] of this.sockets) {
      try {
        ws.send(
          JSON.stringify({
            type: 'positions',
            ts: Date.now(),
            positions: this.visibleFor(meta),
          }),
        );
      } catch {
        this.sockets.delete(ws);
      }
    }
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    await this.loadState();

    if (url.pathname === '/ws') {
      if (!this.authorized(request)) {
        return new Response('Forbidden', { status: 403 });
      }
      const userId = url.searchParams.get('userId');
      const team = url.searchParams.get('team') as TeamId | null;
      const mode = url.searchParams.get('mode') || 'classic';
      const targetSeesHunters = url.searchParams.get('targetSeesHunters') === '1';
      if (!userId || !team) return new Response('Bad request', { status: 400 });

      const pair = new WebSocketPair();
      const [client, server] = Object.values(pair);
      const tag = crypto.randomUUID();
      this.state.acceptWebSocket(server, [tag]);
      const meta: SocketMeta = { userId, team, mode, targetSeesHunters };
      this.sockets.set(server, meta);
      server.send(
        JSON.stringify({
          type: 'snapshot',
          ts: Date.now(),
          positions: this.visibleFor(meta),
          mode,
        }),
      );
      await this.saveState();
      return new Response(null, { status: 101, webSocket: client });
    }

    if (!this.authorized(request)) return new Response('Forbidden', { status: 403 });

    if (url.pathname === '/update' && request.method === 'POST') {
      const body = (await request.json()) as {
        positions?: LivePosition[];
        event?: Record<string, unknown>;
      };
      if (Array.isArray(body.positions)) {
        for (const pos of body.positions) {
          if (pos && typeof pos.userId === 'string') this.positions.set(pos.userId, pos);
        }
        this.broadcastPositions();
      }
      if (body.event) this.broadcastEvent(body.event);
      await this.saveState();
      return Response.json({ ok: true });
    }

    if (url.pathname === '/publish' && request.method === 'POST') {
      const body = (await request.json()) as { event: Record<string, unknown> };
      this.broadcastEvent(body.event);
      return Response.json({ ok: true });
    }

    if (url.pathname === '/state' && request.method === 'GET') {
      return Response.json({ positions: Array.from(this.positions.values()) });
    }

    return new Response('Not found', { status: 404 });
  }

  async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer) {
    if (typeof message === 'string' && message === 'ping') {
      ws.send('pong');
    }
  }

  async webSocketClose(ws: WebSocket) {
    this.sockets.delete(ws);
    await this.saveState();
  }

  async webSocketError(ws: WebSocket) {
    this.sockets.delete(ws);
  }
}
