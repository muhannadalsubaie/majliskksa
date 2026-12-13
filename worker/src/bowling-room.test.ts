import { describe, expect, it, vi } from 'vitest';

// غرفة البولينج بدون Cloudflare: تخزين وهمي ومقابس وهمية
vi.mock('cloudflare:workers', () => ({ DurableObject: class { ctx: unknown; env: unknown; constructor(ctx: unknown, env: unknown) { this.ctx = ctx; this.env = env; } } }));
(globalThis as Record<string, unknown>).WebSocketRequestResponsePair = class { constructor(public a: string, public b: string) {} };
(globalThis as Record<string, unknown>).WebSocket = { OPEN: 1 };

const { BowlingRoom } = await import('./bowling-room');

class FakeWs {
  sent: Record<string, unknown>[] = [];
  readyState = 1;
  closed = false;
  constructor(public uid: string, public name: string) {}
  send(t: string) { this.sent.push(JSON.parse(t)); }
  close() { this.closed = true; this.readyState = 3; }
  deserializeAttachment() { return { uid: this.uid, name: this.name }; }
  last(t: string) { return [...this.sent].reverse().find((m) => m.t === t) as Record<string, any> | undefined; }
}

function room() {
  const store = new Map<string, unknown>();
  const sockets: FakeWs[] = [];
  const ctx = {
    storage: {
      get: async (k: string) => store.get(k),
      put: async (k: string | Record<string, unknown>, v?: unknown) => {
        if (typeof k === 'string') store.set(k, structuredClone(v)); else for (const [a, b] of Object.entries(k)) store.set(a, structuredClone(b));
      },
      list: async ({ prefix, start }: { prefix: string; start: string }) =>
        new Map([...store.entries()].filter(([k]) => k.startsWith(prefix) && k >= start).sort()),
      setAlarm: async () => {},
      deleteAll: async () => store.clear(),
    },
    getWebSockets: (tag?: string) => sockets.filter((w) => !w.closed && (!tag || w.uid === tag)),
    setWebSocketAutoResponse: () => {},
  };
  const r = new BowlingRoom(ctx as never, {} as never);
  const join = async (uid: string, extra: Record<string, unknown> = {}) => {
    const ws = new FakeWs(uid, uid.toUpperCase());
    sockets.push(ws);
    await r.webSocketMessage(ws as never, JSON.stringify({ t: 'hello', ball: 'red', ...extra }));
    return ws;
  };
  const say = (ws: FakeWs, m: Record<string, unknown>) => r.webSocketMessage(ws as never, JSON.stringify(m));
  return { r, join, say };
}

describe('BowlingRoom seats, invites and watchers', () => {
  it('reserves the invited seat, orders turns by seat, and lets watchers follow', async () => {
    const { r, join, say } = room();
    await r.init('ABCDE');
    const host = await join('host');
    expect(host.last('lobby')?.you).toBe(0);
    expect(await r.invite('host', 'sara', 'سارة', 2, false)).toEqual({ ok: true });
    expect(await r.invite('host', 'omar', 'عمر', 2, false)).toEqual({ error: 'seat-taken' });
    expect(await r.invite('stranger', 'omar', 'عمر', 1, false)).toEqual({ error: 'not-in-room' });
    expect(host.last('lobby')?.invites).toEqual([{ slot: 2, name: 'سارة', watch: 0 }]);
    // someone else with the code takes the first free seat (1), not Sara's
    const ali = await join('ali');
    const sara = await join('sara');
    const lobby = sara.last('lobby')!;
    expect(lobby.players.map((p: any) => [p.name, p.slot])).toEqual([['HOST', 0], ['ALI', 1], ['SARA', 2]]);
    expect(lobby.invites).toEqual([]);
    expect(lobby.host).toBe(0);
    // a watcher by invitation
    expect(await r.invite('ali', 'noor', 'نور', -1, true)).toEqual({ ok: true });
    const noor = await join('noor');
    expect(noor.last('lobby')?.watching).toBe(1);
    expect(noor.last('lobby')?.you).toBe(-1);
    expect(host.last('lobby')?.watchers).toEqual(['NOOR']);
    // a watcher can't start or throw
    await say(noor, { t: 'start' });
    expect(noor.last('start')).toBeUndefined();
    await say(host, { t: 'start', theme: 'dark' });
    expect(host.last('start')?.names).toEqual(['HOST', 'ALI', 'SARA']);
    expect(sara.last('start')?.you).toBe(2);
    expect(noor.last('start')?.you).toBe(-1);
    await say(noor, { t: 'throw', a: 0, g: 0, w: 500, s: 0 });
    expect(host.last('throw')).toBeUndefined();
    await say(host, { t: 'throw', a: 0, g: 0, w: 500, s: 0 });
    expect(noor.last('throw')?.p).toBe(0);
    // joining after the start: watcher who catches up from the log
    const late = await join('late');
    expect(late.last('start')?.you).toBe(-1);
    expect(late.last('throw')?.p).toBe(0);
  });

  it('host can cancel a seat invite, and leaving hands the room over', async () => {
    const { r, join, say } = room();
    await r.init('FGHJK');
    const host = await join('host');
    const ali = await join('ali');
    await r.invite('host', 'sara', 'سارة', 3, false);
    await say(ali, { t: 'uninvite', slot: 3 });  // not the host: ignored
    expect(host.last('lobby')?.invites).toHaveLength(1);
    await say(host, { t: 'uninvite', slot: 3 });
    expect(host.last('lobby')?.invites).toHaveLength(0);
    await say(host, { t: 'leave' });
    const l = ali.last('lobby')!;
    expect(l.players.map((p: any) => p.name)).toEqual(['ALI']);
    expect(l.host).toBe(0);
    expect(l.you).toBe(0);
  });
});
