import { beforeEach, describe, expect, it, vi } from 'vitest';

/** تغيير اللعبة بين القديمة والجديدة على السيرفر العام (STAGING = false): القائمة، واللي اتصاله مفصول، وقفل الطاولة */
vi.mock('cloudflare:workers', () => ({ DurableObject: class { ctx: unknown; env: unknown; constructor(ctx: unknown, env: unknown) { this.ctx = ctx; this.env = env; } } }));
vi.mock('./staging', async (orig) => ({ ...(await orig<object>()), STAGING: false, coll: (c: string) => c, canWrite: () => true }));
const DB = new Map<string, Record<string, unknown>>();
const LOG: string[] = [];
/** كم ياخذ كل طلب (بالترتيب): الأول بطيء، والثاني سريع */
let delays: number[] = [];
const net = () => new Promise((r) => setTimeout(r, delays.shift() ?? 1));
vi.mock('./firestore', () => ({
  Firestore: class {
    async get() { return null; }
    async charge() { return true; }
    async adjustCoins() { return 0; }
    async set(c: string, id: string, d: Record<string, unknown>) { await net(); LOG.push(`set ${c}`); DB.set(`${c}/${id}`, d); }
    async remove(c: string, id: string) { await net(); LOG.push(`remove ${c}`); DB.delete(`${c}/${id}`); }
    async update() {}
  },
}));
vi.mock('./stats', () => ({ recordMatch: async () => {}, ensureChampions: async () => [], pushTo: async () => {} }));
(globalThis as Record<string, unknown>).WebSocketRequestResponsePair = class {};
(globalThis as Record<string, unknown>).WebSocket = { OPEN: 1 };
const { TableRoom } = await import('./table-room');

const ID = 'a'.repeat(64);
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function room(gens: Record<string, number>) {
  const store = new Map<string, unknown>();
  const sockets: any[] = [];
  const hub = (uid: string) => new Proxy({}, { get: (_t, n: string) => (n === 'then' ? undefined : async () => (n === 'appGen' ? gens[uid] ?? 0 : n === 'banGet' ? {} : n === 'pushTokens' ? [] : undefined)) });
  const ns = { idFromName: (n: string) => n, idFromString: (n: string) => n, get: hub };
  const obj = new (TableRoom as any)({
    id: { toString: () => ID },
    storage: {
      get: async (k: string) => structuredClone(store.get(k)), put: async (k: string, v: unknown) => { store.set(k, structuredClone(v)); },
      delete: async () => true, list: async () => new Map(), setAlarm: async () => {}, getAlarm: async () => null, deleteAlarm: async () => {}, deleteAll: async () => { store.clear(); },
    },
    getWebSockets: () => sockets, acceptWebSocket: () => {}, setWebSocketAutoResponse: () => {}, getWebSocketAutoResponseTimestamp: () => undefined, waitUntil: () => {},
  }, { FIREBASE_PROJECT_ID: 'p', FIREBASE_SERVICE_ACCOUNT: '', HIDE_NEW: '1', HUBS: ns, VOICES: ns, PRESENCE: ns });
  await obj.create(ID, { uid: 'own', username: 'سعد' }, false, 'baloot');
  const connect = (uid: string) => { const w = { sent: [] as any[], readyState: 1, send(t: string) { this.sent.push(JSON.parse(t)); }, close() {}, deserializeAttachment: () => ({ uid, gen: gens[uid] }), serializeAttachment() {} }; sockets.push(w); return w; };
  const own = connect('own');
  const game = async (kind: string) => { await obj.webSocketMessage(own, JSON.stringify({ type: 'changeGame', kind })); };
  return { obj, own, connect, game, errors: () => own.sent.filter((m) => m.type === 'error').map((m) => m.message), kind: () => (store.get('table') as any)?.kind };
}
const where = () => [...DB.entries()].map(([k, d]) => `${k.split('/')[0]}:${d.kind}`);

beforeEach(() => { DB.clear(); LOG.length = 0; delays = []; });

describe('تغيير اللعبة بين القديمة والجديدة', () => {
  it('الطاولة تبقى في القائمة العادية، وبدون حذف وإضافة كل مرة', async () => {
    const r = await room({ own: 3 });
    await wait(30);
    LOG.length = 0;
    for (const k of ['pool', 'baloot', 'chess', 'ludo']) { await r.game(k); await wait(15); expect(where().filter((x) => x.startsWith('tables'))).toEqual([`tables:${k}`]); }
    expect(r.errors()).toEqual([]);
    expect(LOG).not.toContain('remove tables');
  });
  it('اللعبة الجديدة مخفية عن القديم (locked) ومعها نسخة للي تدعمها، والقديمة ظاهرة للكل', async () => {
    const r = await room({ own: 4 });
    await r.game('pool'); await wait(30);
    expect(DB.get(`tables/${ID}`)).toMatchObject({ kind: 'pool', locked: true, gen: 3 });
    expect(DB.get(`newTables/${ID}`)).toMatchObject({ kind: 'pool', locked: false, gen: 3, copy: true });
    await r.game('scopa'); await wait(30);
    expect(DB.get(`tables/${ID}`)).toMatchObject({ kind: 'scopa', locked: true, gen: 2 });
    await r.game('baloot'); await wait(30);
    expect(DB.get(`tables/${ID}`)).toMatchObject({ kind: 'baloot', locked: false });
    expect(DB.get(`tables/${ID}`)).not.toHaveProperty('gen');
    expect(DB.has(`newTables/${ID}`)).toBe(false);
  });
  it('تغيير سريع ورا بعض والطلب الأول بطيء: تبقى آخر لعبة، مرة وحدة', async () => {
    const r = await room({ own: 3 });
    await wait(30);
    delays = [60, 1, 1, 1];
    for (const k of ['lono', 'domino', 'scopa', 'baloot']) await r.game(k);
    await wait(120);
    expect(where()).toEqual(['tables:baloot']);
  });
  it('متفرج محدّث وجواله مقفل ما يمنع اللعبة، والقديم يمنعها ويطلع اسمه', async () => {
    const r = await room({ own: 3, a: 3, b: 0 });
    await r.obj.joinTable({ uid: 'a', username: 'فهد' });
    await r.game('pool');
    expect([r.errors(), r.kind()]).toEqual([[], 'pool']);
    await r.game('baloot');
    await r.obj.joinTable({ uid: 'b', username: 'خالد' });
    await r.game('chess');
    expect(r.kind()).toBe('baloot');
    expect(r.errors()).toEqual([]);
    expect(r.own.sent.filter((m) => m.type === 'notice').map((m) => m.message)).toEqual(['خالد لم يحدث التطبيق، لا يمكنك الانتقال للعبة']);
  });
  it('الجيل ٤: رسالة خفيفة لصاحب الطلب بس، بكل الأسماء، والحركة ما تنعاد', async () => {
    const r = await room({ own: 4, a: 0, b: 2 });
    await r.obj.joinTable({ uid: 'a', username: 'فهد' });
    await r.obj.joinTable({ uid: 'b', username: 'خالد' });
    const b = r.connect('b');
    r.own.sent.length = 0;
    await r.obj.webSocketMessage(r.own, JSON.stringify({ type: 'changeGame', kind: 'pool', mid: 'm1' }));
    expect(r.own.sent).toEqual([{ type: 'tip', message: 'فهد وخالد لم يحدثوا التطبيق، لا يمكنك الانتقال للعبة' }, { type: 'ack', mid: 'm1' }]);
    expect(b.sent).toEqual([]);
    expect(r.kind()).toBe('baloot');
  });
  it('قفل الطاولة والنشر في الطريق: ما تبقى طاولة وهمية', async () => {
    const r = await room({ own: 3 });
    await wait(30);
    delays = [50];
    await r.game('pool');
    await r.obj.closeTable();
    await wait(80);
    expect(where()).toEqual([]);
  });
});
