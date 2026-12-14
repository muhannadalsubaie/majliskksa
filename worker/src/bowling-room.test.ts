import { describe, expect, it, vi } from 'vitest';

// غرفة البولينج بدون Cloudflare: تخزين وهمي ومقابس وهمية
vi.mock('cloudflare:workers', () => ({ DurableObject: class { ctx: unknown; env: unknown; constructor(ctx: unknown, env: unknown) { this.ctx = ctx; this.env = env; } } }));
(globalThis as Record<string, unknown>).WebSocketRequestResponsePair = class { constructor(public a: string, public b: string) {} };
(globalThis as Record<string, unknown>).WebSocket = { OPEN: 1 };

const { BowlingRoom } = await import('./bowling-room');
const { bowlingTotal, knocked } = await import('./bowling-rules');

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
  const progress: any[] = [];
  const ctx = {
    id: { toString: () => 'room' },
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
  const env = { TABLES: { idFromString: (x: string) => x, get: () => ({ bowlingProgress: async (p: unknown) => { progress.push(p); } }) } };
  const r = new BowlingRoom(ctx as never, env as never);
  const join = async (uid: string) => {
    const ws = new FakeWs(uid, uid.toUpperCase());
    sockets.push(ws);
    await r.webSocketMessage(ws as never, JSON.stringify({ t: 'hello' }));
    return ws;
  };
  const say = (ws: FakeWs, m: Record<string, unknown>) => r.webSocketMessage(ws as never, JSON.stringify(m));
  const start = (players: { uid: string; name: string; bot?: boolean }[]) =>
    r.startTable({ tableId: 'a'.repeat(64), room: 'm1', no: 1, players: players.map((p) => ({ ...p, ball: 'red_ball' })), theme: 'violet' });
  return { r, join, say, start, progress };
}

/** رمية كاملة: throw ثم done ثم result */
async function bowl(say: (ws: FakeWs, m: Record<string, unknown>) => Promise<void>, ws: FakeWs, standing: number) {
  await say(ws, { t: 'throw', a: 0, g: 0, w: 600, s: 0 });
  await say(ws, { t: 'done', n: 10 });
  await say(ws, { t: 'result', m: standing });
}

describe('BowlingRoom inside a table', () => {
  it('seats table players in order, lets members watch, and only the turn holder throws', async () => {
    const { join, say, start } = room();
    expect(await start([{ uid: 'host', name: 'هوست' }, { uid: 'ali', name: 'علي' }])).toBe(true);
    expect(await start([{ uid: 'x', name: 'x' }, { uid: 'y', name: 'y' }])).toBe(false);
    const host = await join('host');
    const ali = await join('ali');
    const noor = await join('noor');
    expect(host.last('start')).toMatchObject({ you: 0, names: ['هوست', 'علي'], theme: 'violet', balls: ['red_ball', 'red_ball'], bots: [0, 0] });
    expect(ali.last('start')?.you).toBe(1);
    expect(noor.last('start')?.you).toBe(-1);
    await say(noor, { t: 'throw', a: 0, g: 0, w: 500, s: 0 });
    await say(ali, { t: 'throw', a: 0, g: 0, w: 500, s: 0 });
    expect(host.last('throw')).toBeUndefined();
    await say(host, { t: 'throw', a: 0, g: 0, w: 500, s: 0 });
    expect(noor.last('throw')?.p).toBe(0);
    const late = await join('late');
    expect(late.last('start')?.you).toBe(-1);
    expect(late.last('throw')?.p).toBe(0);
  });

  it('a connected player throws for the bot, and the table gets totals', async () => {
    const { join, say, start, progress } = room();
    await start([{ uid: 'host', name: 'هوست' }, { uid: 'bot-1', name: 'روبوت', bot: true }]);
    const host = await join('host');
    expect(host.last('driver')?.d).toBe(0);
    // strike for the host, then the bot's throw comes from the host's phone
    await bowl(say, host, 0);
    expect(progress.at(-1)).toMatchObject({ room: 'm1', totals: [10, 0], over: false });
    await bowl(say, host, 0b1111111000);
    expect(host.last('result')?.p).toBe(1);
    await bowl(say, host, 0);
    expect(progress.at(-1)).toMatchObject({ totals: [10, 10], over: false });
  });

  it('bots play alone: a watching phone throws for them, and the match is not stopped', async () => {
    const { r, join, say, start, progress } = room();
    await start([{ uid: 'b1', name: 'روبوت ١', bot: true }, { uid: 'b2', name: 'روبوت ٢', bot: true }, { uid: 'b3', name: 'روبوت ٣', bot: true }]);
    const host = await join('host');
    expect(host.last('start')?.you).toBe(-1);
    expect(host.last('driver')).toMatchObject({ d: -1, u: 'host' });
    await bowl(say, host, 0);
    expect(host.last('result')?.p).toBe(0);
    await bowl(say, host, 0);
    expect(host.last('result')?.p).toBe(1);
    // another watcher can't throw for the bots
    const noor = await join('noor');
    const before = noor.sent.length;
    await say(noor, { t: 'throw', a: 0, g: 0, w: 500, s: 0 });
    expect(noor.sent.length).toBe(before);
    // the time passes with nobody seated: the watcher keeps it going
    const real = Date.now();
    const clock = vi.spyOn(Date, 'now').mockReturnValue(real + 120_000);
    await r.alarm();
    clock.mockRestore();
    expect(host.last('over')).toBeUndefined();
    // the watcher leaves: the other watcher takes over
    await say(host, { t: 'leave' });
    expect(noor.last('driver')).toMatchObject({ u: 'noor' });
    await bowl(say, noor, 0);
    expect(progress.at(-1)?.totals?.length).toBe(3);
  });

  it('a player who leaves the table turns into a bot that another phone throws for', async () => {
    const { r, join, say, start } = room();
    await start([{ uid: 'host', name: 'هوست' }, { uid: 'ali', name: 'علي' }]);
    const host = await join('host');
    const ali = await join('ali');
    await r.toBot('host', 'روبوت');
    expect(ali.last('bot')).toMatchObject({ p: 0, name: 'روبوت' });
    expect(ali.last('driver')?.d).toBe(1);
    // the old player can't throw any more; Ali throws for the bot
    await say(host, { t: 'throw', a: 0, g: 0, w: 500, s: 0 });
    expect(ali.last('throw')).toBeUndefined();
    await say(ali, { t: 'throw', a: 0, g: 0, w: 500, s: 0 });
    expect(ali.last('throw')?.p).toBe(0);
  });

  it('scores strikes and spares like ten-pin bowling', () => {
    expect(bowlingTotal(Array(12).fill(10))).toBe(300);
    expect(bowlingTotal(Array(21).fill(5))).toBe(150);
    expect(bowlingTotal([10, 3, 4])).toBe(24);
    expect(bowlingTotal([7, 3, 4])).toBe(18);
    expect(knocked(0x3ff, 0)).toBe(10);
    expect(knocked(0b111, 0b100)).toBe(2);
  });
});
