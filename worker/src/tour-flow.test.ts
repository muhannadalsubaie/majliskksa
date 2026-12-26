import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';

/**
 * البطولة كاملة بدون Cloudflare: غرفة البطولة الحقيقية + طاولات حقيقية (TableRoom) بتخزين ومنبهات وهمية.
 * الوقت وهمي: نقدمه ونشغل المنبهات بالترتيب. اللاعبين «متصلين» بمقابس وهمية، ومؤقت الدور يلعب عنهم.
 */

vi.mock('cloudflare:workers', () => ({ DurableObject: class { ctx: unknown; env: unknown; constructor(ctx: unknown, env: unknown) { this.ctx = ctx; this.env = env; } } }));
const PRO = new Set<string>();
const CHARGES: [string, number][] = [];
vi.mock('./firestore', () => ({
  Firestore: class {
    async get(coll: string, id: string) { return coll === 'users' ? { proUntil: PRO.has(id) ? Date.now() + 86_400_000 : 0 } : null; }
    async adjustCoins() { return 1000; }
    async canPay() { return true; }
    async charge(uid: string, n: number) { CHARGES.push([uid, n]); return true; }
    async set() {}
    async remove() {}
    async update() {}
  },
}));
const PUSHES: { uid: string; title: string; body: string }[] = [];
vi.mock('./stats', () => ({
  recordMatch: async () => {},
  ensureChampions: async () => [],
  pushTo: async (_env: unknown, uid: string, title: string, body: string) => { PUSHES.push({ uid, title, body }); },
}));
(globalThis as Record<string, unknown>).WebSocketRequestResponsePair = class { constructor(public a: string, public b: string) {} };
(globalThis as Record<string, unknown>).WebSocket = { OPEN: 1 };
// الاتصال الحقيقي (fetch): الطرفين مقابس وهمية، والخادم ياخذ الثاني
(globalThis as Record<string, unknown>).WebSocketPair = class { 0: unknown; 1: unknown; constructor() { this[0] = new FakeWs(''); this[1] = new FakeWs(''); } };

const { TableRoom } = await import('./table-room');
const { Presence } = await import('./presence');
const { TourRoom, tourPublic, tourRow } = await import('./tour-room');
const { cleanSpec } = await import('../../shared/tour');
type Tour = import('../../shared/tour').Tour;

class FakeWs {
  sent: Record<string, any>[] = [];
  readyState = 1;
  closed = false;
  att: Record<string, unknown>;
  constructor(public uid: string) { this.att = { uid }; }
  send(t: string) { this.sent.push(JSON.parse(t)); }
  close() { this.closed = true; this.readyState = 3; }
  deserializeAttachment() { return this.att; }
  serializeAttachment(a: Record<string, unknown>) { this.att = a; }
  events() { return this.sent.filter((m) => m.type === 'events' || m.type === 'state').flatMap((m) => m.events ?? []); }
  view() { return [...this.sent].reverse().find((m) => m.type === 'state')?.view; }
}

interface Inst { obj: any; alarm: number | null; sockets: FakeWs[]; store: Map<string, unknown> }

function world() {
  const insts = new Map<string, Inst>();
  const waits: Promise<unknown>[] = [];
  const hubs = new Map<string, Record<string, any[]>>();
  let seq = 0;
  const env: Record<string, unknown> = { FIREBASE_PROJECT_ID: 'p', FIREBASE_SERVICE_ACCOUNT: '', STAGING: '1' };
  const ctxFor = (key: string, inst: Inst) => ({
    id: { toString: () => key },
    storage: {
      get: async (k: string) => structuredClone(inst.store.get(k)),
      put: async (k: string | Record<string, unknown>, v?: unknown) => {
        if (typeof k === 'string') inst.store.set(k, structuredClone(v)); else for (const [a, b] of Object.entries(k)) inst.store.set(a, structuredClone(b));
      },
      delete: async (k: string | string[]) => { for (const x of Array.isArray(k) ? k : [k]) inst.store.delete(x); return true; },
      list: async ({ prefix }: { prefix?: string } = {}) => new Map([...inst.store.entries()].filter(([k]) => !prefix || k.startsWith(prefix))),
      setAlarm: async (at: number) => { inst.alarm = at; },
      getAlarm: async () => inst.alarm,
      deleteAlarm: async () => { inst.alarm = null; },
      deleteAll: async () => { inst.store.clear(); },
    },
    getWebSockets: () => inst.sockets.filter((w) => !w.closed),
    acceptWebSocket: (ws: FakeWs) => { inst.sockets.push(ws); },
    setWebSocketAutoResponse: () => {},
    getWebSocketAutoResponseTimestamp: () => undefined,
    waitUntil: (p: Promise<unknown>) => { waits.push(p); },
  });
  const ns = (Cls: any) => {
    const get = (id: { toString(): string } | string) => {
      const key = String(id);
      let inst = insts.get(key);
      if (!inst) {
        inst = { obj: null, alarm: null, sockets: [], store: new Map() };
        insts.set(key, inst);
        inst.obj = new Cls(ctxFor(key, inst), env);
      }
      return inst.obj;
    };
    return {
      newUniqueId: () => { const s = (++seq).toString(16).padStart(64, '0'); return { toString: () => s }; },
      idFromString: (s: string) => s,
      idFromName: (n: string) => `name:${n}`,
      get,
    };
  };
  // مركز اللاعب: يسجل كل استدعاء (الإشعارات والدعوات والكؤوس)
  const hubProxy = (uid: string) => {
    if (!hubs.has(uid)) hubs.set(uid, {});
    const rec = hubs.get(uid)!;
    return new Proxy({}, {
      get: (_t, name: string) => {
        if (name === 'then') return undefined;
        return async (...args: unknown[]) => {
          (rec[name] ??= []).push(args);
          if (name === 'pushTokens') return [];
          if (name === 'isBanned' || name === 'blocksJoin') return false;
          if (name === 'bannedFrom') return [];
          if (name === 'banGet') return {};
          return undefined;
        };
      },
    });
  };
  env.TABLES = ns(TableRoom);
  env.TOURS = ns(TourRoom);
  env.HUBS = { idFromName: (n: string) => n, get: (n: string) => hubProxy(n) };
  const quickRooms = ns(Presence);
  env.PRESENCE = { idFromName: (n: string) => n, get: (n: string) => (n === 'quick' ? quickRooms.get('name:quick') : hubProxy('__presence__')) };
  env.VOICES = { idFromName: (n: string) => n, get: () => hubProxy('__voice__') };

  const settle = async () => { for (let i = 0; i < 20; i++) { const ps = waits.splice(0); await Promise.allSettled(ps); await new Promise((r) => setImmediate(r)); if (!waits.length) break; } };
  /** يقدم الوقت لين until ويشغل كل منبه جا وقته بالترتيب */
  const runUntil = async (until: number, stop?: () => boolean) => {
    for (let n = 0; n < 200_000; n++) {
      if (stop?.()) return;
      let best: [string, Inst] | null = null;
      for (const e of insts) if (e[1].alarm !== null && (!best || e[1].alarm! < best[1].alarm!)) best = e;
      if (!best) {
        // المنبه أحياناً ينضبط بعد شوي (بعد ما يخلص الحفظ): ننتظر لحظة قبل ما نوقف
        let found = false;
        for (let k = 0; k < 100 && !found; k++) { await new Promise((r) => setTimeout(r, 3)); await settle(); found = [...insts.values()].some((i) => i.alarm !== null); }
        if (found) continue;
        break;
      }
      if (best[1].alarm! > until) break;
      const at = Math.max(Date.now(), best[1].alarm!);
      vi.setSystemTime(at);
      best[1].alarm = null;
      FIRES.set(best[0], (FIRES.get(best[0]) ?? 0) + 1);
      await best[1].obj.alarm();
      await settle();
    }
    if (Date.now() < until) vi.setSystemTime(until);
  };
  const tables = () => [...insts.entries()].filter(([, i]) => i.obj instanceof TableRoom && !(i.store.get('table') as any)?.tourWait).map(([k, i]) => ({ id: k, ...i }));
  const tableData = (id: string) => insts.get(id)!.store.get('table') as any;
  /** اللاعب يدخل الطاولة (من الدعوة) ويتصل */
  const enter = async (tableId: string, uid: string, name = uid) => {
    const inst = insts.get(tableId)!;
    const r = await inst.obj.joinTable({ uid, username: name });
    if ('error' in r) return { r, ws: null as FakeWs | null };
    const before = inst.sockets.length;
    // Response بحالة 101 ما تنفع في node: الخطأ يجي بعد ما ينفتح الاتصال وتنرسل الرسائل
    await inst.obj.fetch(new Request('https://x/ws', { headers: { Upgrade: 'websocket', 'X-Uid': uid } })).catch(() => {});
    await settle();
    const ws = inst.sockets[before] ?? null;
    return { r, ws };
  };
  const say = async (tableId: string, ws: FakeWs, m: Record<string, unknown>) => { await insts.get(tableId)!.obj.webSocketMessage(ws, JSON.stringify(m)); await settle(); };
  return { env, insts, hubs, runUntil, tables, tableData, enter, say, settle, tour: (id: string) => (env.TOURS as any).get(id) as InstanceType<typeof TourRoom> };
}

export const FIRES = new Map<string, number>();
const T0 = Date.UTC(2026, 11, 20, 15, 0); // ٦ المغرب بتوقيت السعودية
const U = (i: number) => `u${i}`;

function makeTour(w: ReturnType<typeof world>, raw: Record<string, unknown>, n: number): Tour {
  const spec = cleanSpec({ name: 'كأس المجلس', dayFrom: 0, dayTo: 24, slotMins: 120, startAt: T0 + 3600_000, ...raw }, T0);
  if (typeof spec === 'string') throw new Error(spec);
  const players = Array.from({ length: n }, (_, i) => ({ uid: U(i), name: `لاعب${i}`, st: 'p' as const }));
  const teams = spec.teamSize === 2 && !spec.draw ? Array.from({ length: n / 2 }, (_, i) => [U(2 * i), U(2 * i + 1)]) : undefined;
  const id = (w.env.TOURS as any).newUniqueId().toString();
  return { id, owner: { uid: 'org', name: 'المنظم' }, spec, players, teams, entrants: [], matches: [], phase: 'invite', created: T0, inviteBy: T0 + 50 * 60_000, month: '2026-12', week: '2026-12-20' };
}

beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(T0); PRO.clear(); PUSHES.length = 0; CHARGES.length = 0; });
afterEach(() => { vi.useRealTimers(); });

describe('بطولة كاملة (بلوت، خروج المغلوب، ٤ فرق)', () => {
  it('الدعوات ← القفل ← فتح الطاولات قبل ٥ دقايق ← جاهز ← اللعب ← النتائج ← النهائي بالغياب ← الكأس والمركز الثاني', async () => {
    const w = world();
    const t = makeTour(w, { kind: 'baloot', teamSize: 2, format: 'knockout', turnLimit: 10, watch: 'players', pro: { qaid: true, sawa: true, autoLast: true } }, 8);
    const room = w.tour(t.id);
    await room.create(t);
    await w.settle();
    // الدعوات وصلت للكل (إشعار داخل التطبيق + الجوال)
    for (let i = 0; i < 8; i++) expect(w.hubs.get(U(i))?.sendEvent?.some((a: any) => a[0].type === 'tourInvite')).toBe(true);
    expect(PUSHES.filter((p) => p.title.includes('دعوة')).length).toBe(8);
    // الكل وافق: تنقفل على طول
    for (let i = 0; i < 8; i++) await room.respond(U(i), true);
    await w.settle();
    let tour = (await room.get())!;
    expect(tour.phase).toBe('run');
    expect(tour.entrants.length).toBe(4);
    // مو كل المشاركين مشتركين: خيارات المشتركين انطفت
    expect(tour.spec.pro.qaid).toBe(false);
    // الفرق اللي حددها المنظم (الشريكين مع بعض)
    for (const e of tour.entrants) expect(Number(e.uids[1].slice(1))).toBe(Number(e.uids[0].slice(1)) + 1);
    const semis = tour.matches.filter((m) => m.round === 0 && !m.bye);
    expect(semis.length).toBe(2);
    expect(semis[0].at).toBe(T0 + 3600_000);

    // تذكير قبل ساعة (البداية بعد ساعة بالضبط): ينرسل مع القفل في المنبه
    await w.runUntil(T0 + 1000);
    expect(PUSHES.some((p) => p.title === 'تذكير بالبطولة')).toBe(true);
    // قبل الموعد بست دقايق: ما فيه طاولات
    await w.runUntil(semis[0].at - 6 * 60_000);
    expect(w.tables().length).toBe(0);
    // قبل بخمس دقايق: انفتحت طاولتين، كل لاعب وصلته دعوة للطاولة
    await w.runUntil(semis[0].at - 5 * 60_000 + 1000);
    expect(w.tables().length).toBe(2);
    tour = (await room.get())!;
    // «مباشر»: المباراتين تطلع بأسماء الأربعة، والنتيجة من الطاولة
    const lives = tourRow(tour, 'غريب', new Set()).lives;
    expect(lives.length).toBe(2);
    expect(lives[0].a).toContain(' و');
    expect(typeof (await (w.env.TABLES as any).get((w.env.TABLES as any).idFromString(lives[0].table!)).liveScore())).toBe('string');
    for (const m of semis) {
      const mm = tour.matches.find((x) => x.id === m.id)!;
      expect(mm.st).toBe('open');
      const uids = [...tour.entrants.find((e) => e.id === mm.a)!.uids, ...tour.entrants.find((e) => e.id === mm.b)!.uids];
      for (const u of uids) expect(w.hubs.get(u)?.pushInvite?.some((a: any) => a[0].tableId === mm.table)).toBe(true);
      // المقاعد جاهزة: الشريكين متقابلين (٠ و٢ ضد ١ و٣)
      const td = w.tableData(mm.table!);
      expect(td.tour.sideOf).toEqual([0, 1, 0, 1]);
      expect(td.seats.map((s: any) => s.uid)).toEqual([uids[0], uids[2], uids[1], uids[3]]);
      expect(td.isPrivate).toBe(true);
    }

    // ── المباراة الأولى: الكل يدخل ويضغط جاهز ──
    const m1 = tour.matches.find((x) => x.id === semis[0].id)!;
    const m2 = tour.matches.find((x) => x.id === semis[1].id)!;
    const side = (id?: string | null) => tour.entrants.find((e) => e.id === id)!.uids;
    const p1 = [...side(m1.a), ...side(m1.b)];
    const ws1: Record<string, FakeWs> = {};
    for (const u of p1) { const { ws } = await w.enter(m1.table!, u); ws1[u] = ws!; }
    // متفرج من البطولة (لاعب المباراة الثانية): يدخل بصمت
    const watcher = side(m2.a)[0];
    const { ws: wws } = await w.enter(m1.table!, watcher);
    expect(wws).not.toBeNull();
    expect(wws!.events()).toContain('دخلت تتفرج');
    // أي أحد (حتى من برا البطولة) يتفرج بصمت
    const stranger = await w.enter(m1.table!, 'zz');
    expect('error' in stranger.r).toBe(false);
    expect(stranger.ws!.events()).toContain('دخلت تتفرج');
    // اللاعبين ما يدرون عن المتفرج: لا إعلان ولا اسم، بس العدد
    const pv = ws1[p1[0]].view();
    expect(pv.spectators).toEqual([]);
    expect(pv.tour.watchers).toBe(2);
    expect(pv.voice).toEqual([]);
    for (const u of p1) { expect(ws1[u].events().join(' ')).not.toContain(watcher); expect(ws1[u].events().join(' ')).not.toContain('zz'); }
    // الدردشة والتحكم مقفلين
    await w.say(m1.table!, ws1[p1[0]], { type: 'chat', text: 'هلا' });
    expect(ws1[p1[0]].sent.some((m) => m.type === 'error' && String(m.message ?? m.error ?? '').includes('الدردشة مقفلة'))).toBe(true);
    await w.say(m1.table!, ws1[p1[0]], { type: 'start' });
    expect(w.tableData(m1.table!).game ?? null).toBeNull();
    // ثلاثة جاهزين: ما تبدأ
    for (const u of p1.slice(0, 3)) await w.say(m1.table!, ws1[u], { type: 'tourReady' });
    expect(w.tableData(m1.table!).tour.started).toBeFalsy();
    // الرابع: تبدأ على طول
    await w.say(m1.table!, ws1[p1[3]], { type: 'tourReady' });
    expect(w.tableData(m1.table!).tour.started).toBe(true);
    expect(w.tableData(m1.table!).game).toBeTruthy();
    expect(w.tableData(m1.table!).turnLimit).toBe(10);
    expect((await room.get())!.matches.find((x) => x.id === m1.id)!.st).toBe('live');

    // ── المباراة الثانية: طرف كامل جاهز، والثاني واحد بس دخل وما ضغط ──
    const a2 = side(m2.a), b2 = side(m2.b);
    const ws2: Record<string, FakeWs> = {};
    for (const u of [...a2, b2[0]]) { const { ws } = await w.enter(m2.table!, u); ws2[u] = ws!; }
    for (const u of a2) await w.say(m2.table!, ws2[u], { type: 'tourReady' });

    // ── انقطاع في المباراة الأولى: بعد ٤ دقايق روبوت، ولما يرجع ياخذ مقعده ──
    const drop = p1[1];
    ws1[drop].close();
    await w.insts.get(m1.table!)!.obj.webSocketClose(ws1[drop], 1006);
    await w.settle();
    const t1 = Date.now();
    await w.runUntil(t1 + 3 * 60_000);
    expect(w.tableData(m1.table!).seats.find((s: any) => s?.uid === drop)).toBeTruthy();
    await w.runUntil(t1 + 4 * 60_000 + 30_000);
    const seatsNow = w.tableData(m1.table!).seats;
    expect(seatsNow.find((s: any) => s?.uid === drop)).toBeUndefined();
    expect(seatsNow.filter((s: any) => s?.isBot).length).toBe(1);
    const back = await w.enter(m1.table!, drop);
    expect('error' in back.r).toBe(false);
    expect(w.tableData(m1.table!).seats.find((s: any) => s?.uid === drop)).toBeTruthy();
    ws1[drop] = back.ws!;

    // مهلة الحضور للمباراة الثانية (الموعد + ٥ دقايق): الطرف الكامل يفوز بالغياب
    await w.runUntil(m2.at + 5 * 60_000 + 2000);
    tour = (await room.get())!;
    const r2 = tour.matches.find((x) => x.id === m2.id)!;
    expect(r2.st).toBe('done');
    expect(r2.win).toBe('a');
    expect(r2.forfeit).toBe(true);
    // الفايز ينتظر النهائي في غرفة الانتظار، وطاولته تنقفل
    await w.runUntil(Date.now() + 70_000);
    expect(w.tableData(m2.table!)).toBeUndefined();
    expect(w.tableData(tour.waitRoom!)?.tourWait).toBeTruthy();

    // ── المباراة الأولى تكمل بالمؤقت لين تخلص ──
    await w.runUntil(Date.now() + 6 * 3600_000, () => { const x = w.tableData(m1.table!); return !x || !!x.tour?.done; });
    const td1 = w.tableData(m1.table!);
    expect(td1.tour.done).toBe(true);
    tour = (await room.get())!;
    const r1 = tour.matches.find((x) => x.id === m1.id)!;
    expect(r1.st).toBe('done');
    expect(['a', 'b']).toContain(r1.win);
    // نقاط البلوت للطرف الصح: الفايز نقاطه ١٥٢ أو أكثر
    const ws = r1.win === 'a' ? r1.score![0] : r1.score![1];
    expect(ws).toBeGreaterThanOrEqual(152);
    // النتيجة وصلت إشعار لكل المشاركين
    expect(PUSHES.filter((p) => p.title === 'نتيجة البطولة').length).toBeGreaterThanOrEqual(16);

    // ── النهائي: انعرف طرفينه، وموعده الجولة الثانية (أو أول ما ينعرف لو تأخر) ──
    const fin = tour.matches.find((x) => x.stage === 'K' && x.round === 1)!;
    expect(fin.a && fin.b).toBeTruthy();
    expect(fin.a).toBe(r1.win === 'a' ? m1.a : m1.b);
    expect(fin.b).toBe(m2.a);
    // لو المباراة الأولى طوّلت، موعد النهائي صار الحين (فنمشي الوقت شوي بعده)
    await w.runUntil(Math.max(fin.at - 5 * 60_000, Date.now()) + 2000);
    tour = (await room.get())!;
    const f = tour.matches.find((x) => x.id === fin.id)!;
    expect(f.st).toBe('open');
    // الطرفين ما حضروا: خسارة للاثنين، والبطولة تخلص بدون بطل
    await w.runUntil(Math.max(f.at, Date.now()) + 5 * 60_000 + 2000);
    tour = (await room.get())!;
    expect(tour.matches.find((x) => x.id === fin.id)!.win).toBe('none');
    expect(tour.phase).toBe('done');
    expect(tour.champ).toBeUndefined();
  }, 120_000);
});

describe('الكأس والمركز الثاني', () => {
  it('البطل ياخذ كأس (مع اسم شريكه)، والثاني ميدالية ذهبية باسم البطولة', async () => {
    const w = world();
    const t = makeTour(w, { kind: 'baloot', teamSize: 2, format: 'knockout' }, 8);
    const room = w.tour(t.id);
    await room.create(t);
    for (let i = 0; i < 8; i++) await room.respond(U(i), true);
    let tour = (await room.get())!;
    const order: string[] = [];
    for (const round of [0, 1]) {
      for (const m of tour.matches.filter((x) => x.round === round && !x.bye)) {
        await room.result(m.id, { win: 'a', score: [152, 80], games: [1, 0] });
        order.push(m.id);
        tour = (await room.get())!;
      }
    }
    await w.settle();
    expect(tour.phase).toBe('done');
    const champ = tour.entrants.find((e) => e.id === tour.champ)!;
    const second = tour.entrants.find((e) => e.id === tour.second)!;
    for (const [i, u] of champ.uids.entries()) {
      const got = w.hubs.get(u)!.addTrophy.map((a: any) => a[0]);
      expect(got).toEqual([expect.objectContaining({ t: 'cup', name: 'كأس المجلس', partner: champ.names[1 - i], teams: 4, month: '2026-12' })]);
    }
    for (const u of second.uids) expect(w.hubs.get(u)!.addTrophy.map((a: any) => a[0].t)).toEqual(['silver']);
    // الثالث: فايز مباراة المركز الثالث (بين خاسرين نصف النهائي) ياخذ البرونزية
    const bronze = tour.matches.find((m) => m.stage === 'T')!;
    expect(bronze.st).toBe('done');
    const third = tour.entrants.find((e) => e.id === tour.third)!;
    expect(third.id).toBe(bronze.a);
    for (const u of third.uids) expect(w.hubs.get(u)!.addTrophy.map((a: any) => a[0].t)).toEqual(['bronze']);
    // مرة وحدة بس حتى لو جت النتيجة مرتين
    await room.result(order[order.length - 1], { win: 'b', score: [0, 0], games: [0, 1] });
    await w.settle();
    expect(w.hubs.get(champ.uids[0])!.addTrophy.length).toBe(1);
  });

  it('خيارات المشتركين تبقى لو كل المشاركين مشتركين', async () => {
    const w = world();
    for (let i = 0; i < 8; i++) PRO.add(U(i));
    const t = makeTour(w, { kind: 'baloot', teamSize: 2, format: 'league', pro: { qaid: true, manualProjects: true } }, 8);
    const room = w.tour(t.id);
    await room.create(t);
    for (let i = 0; i < 8; i++) await room.respond(U(i), true);
    const tour = (await room.get())!;
    expect(tour.spec.pro.qaid).toBe(true);
    expect(tour.spec.pro.manualProjects).toBe(true);
  });
});

describe('الدعوات والإلغاء والتأجيل', () => {
  it('اللي ما ردوا لين آخر موعد ما يدخلون، وأقل من فريقين تنلغي', async () => {
    const w = world();
    const t = makeTour(w, { kind: 'chess', teamSize: 1, format: 'league' }, 4);
    const room = w.tour(t.id);
    await room.create(t);
    await room.respond(U(0), true);
    await room.respond(U(1), false);
    await w.runUntil(t.inviteBy + 1000);
    const tour = (await room.get())!;
    expect(tour.phase).toBe('cancel');
    expect(PUSHES.some((p) => p.body.includes('ما اكتمل العدد'))).toBe(true);
  });

  it('المنظم يلغي أي وقت (حتى بعد ما وافق الكل)', async () => {
    const w = world();
    const t = makeTour(w, { kind: 'chess', teamSize: 1, format: 'league' }, 4);
    const room = w.tour(t.id);
    await room.create(t);
    expect(await room.cancel(U(0))).toEqual({ error: 'not-owner' });
    expect(await room.cancel('org')).toEqual({ ok: true, month: '2026-12' });
    const t2 = makeTour(w, { kind: 'chess', teamSize: 1, format: 'league' }, 4);
    const room2 = w.tour(t2.id);
    await room2.create(t2);
    for (let i = 0; i < 4; i++) await room2.respond(U(i), true);
    // انقفلت وما انلعبت مباراة: تنلغي وترجع له من بطولات الأسبوع
    expect(await room2.cancel('org')).toEqual({ ok: true, month: '2026-12' });
    expect((await room2.get())!.phase).toBe('cancel');
    expect(await room2.cancel('org')).toEqual({ error: 'tour-locked' });
    // بطولة من قبل العداد الأسبوعي: إلغاؤها ما يزيد له بطولة
    const t3 = { ...makeTour(w, { kind: 'chess', teamSize: 1, format: 'league' }, 4), week: undefined };
    await w.tour(t3.id).create(t3);
    expect(await w.tour(t3.id).cancel('org')).toEqual({ ok: true, month: '' });
  });
  it('حد البطولات: أسبوع يبدأ الأحد بتوقيت السعودية', async () => {
    const { weekOf, TOURS_PER_WEEK } = await import('../../shared/tour');
    expect(TOURS_PER_WEEK).toBe(3);
    // السبت ٢٦ ديسمبر ٢٠٢٦ الساعة ١١:٥٩ بالليل، وبعدها الأحد
    expect(weekOf(Date.UTC(2026, 11, 26, 20, 59))).toBe('2026-12-20');
    expect(weekOf(Date.UTC(2026, 11, 26, 21, 0))).toBe('2026-12-27');
    expect(weekOf(Date.UTC(2027, 0, 2, 12))).toBe('2026-12-27');
  });

  it('التأجيل: مقفل لو المنظم ما فعله، ومرة وحدة بموافقة الخصم', async () => {
    const w = world();
    const off = makeTour(w, { kind: 'chess', teamSize: 1, format: 'league' }, 4);
    const r0 = w.tour(off.id);
    await r0.create(off);
    for (let i = 0; i < 4; i++) await r0.respond(U(i), true);
    const m0 = (await r0.get())!.matches[0];
    const pl0 = (await r0.get())!.entrants.find((e) => e.id === m0.a)!.uids[0];
    expect(await r0.postpone(pl0, m0.id, m0.at + 30 * 60_000)).toEqual({ error: 'التأجيل مقفل في هذي البطولة' });

    const t = makeTour(w, { kind: 'chess', teamSize: 1, format: 'league', postpone: true }, 4);
    const room = w.tour(t.id);
    await room.create(t);
    for (let i = 0; i < 4; i++) await room.respond(U(i), true);
    let tour = (await room.get())!;
    const m = tour.matches.find((x) => x.round === 0)!;
    const a = tour.entrants.find((e) => e.id === m.a)!.uids[0];
    const b = tour.entrants.find((e) => e.id === m.b)!.uids[0];
    // الطرف نفسه ما يوافق على طلبه
    expect(await room.postpone(a, m.id, m.at + 30 * 60_000)).toEqual({ ok: true });
    expect(PUSHES.some((p) => p.uid === b && p.title === 'طلب تأجيل')).toBe(true);
    expect(await room.answer(a, m.id, true)).toEqual({ error: 'ما فيه طلب تأجيل' });
    expect(await room.answer(b, m.id, true)).toEqual({ ok: true });
    tour = (await room.get())!;
    expect(tour.matches.find((x) => x.id === m.id)!.at).toBe(m.at + 30 * 60_000);
    // مرة ثانية: لا
    expect(await room.postpone(b, m.id, m.at + 40 * 60_000)).toEqual({ error: 'المباراة تأجلت مرة قبل' });
    // الطاولة تنفتح على الموعد الجديد، مو القديم
    await w.runUntil(m.at - 5 * 60_000 + 1000);
    expect((await room.get())!.matches.find((x) => x.id === m.id)!.st).toBe('wait');
    await w.runUntil(m.at + 25 * 60_000 + 1000);
    expect((await room.get())!.matches.find((x) => x.id === m.id)!.st).toBe('open');
  });

  it('التأجيل: قبل المباراة بنص ساعة، طلبين بس لو انرفض، والطرف اللي تأجل له ما يأجل مباراة ثانية', async () => {
    const w = world();
    const t = makeTour(w, { kind: 'baloot', teamSize: 2, format: 'league', postpone: true, slotMins: 120 }, 8);
    const room = w.tour(t.id);
    await room.create(t);
    for (let i = 0; i < 8; i++) await room.respond(U(i), true);
    let tour = (await room.get())!;
    const m = tour.matches.find((x) => x.round === 0)!;
    const A = tour.entrants.find((e) => e.id === m.a)!.uids;
    const B = tour.entrants.find((e) => e.id === m.b)!.uids;
    PUSHES.length = 0;
    // أي واحد من الطرف الأول يطلب، وشريكه يوصله إشعار، والطرف الثاني كله
    expect(await room.postpone(A[1], m.id, m.at + 30 * 60_000)).toEqual({ ok: true });
    expect(PUSHES.filter((p) => p.title === 'طلب تأجيل').map((p) => p.uid).sort()).toEqual([A[0], ...B].sort());
    // طلب ثاني وفيه واحد ينتظر: لا
    expect(await room.postpone(A[0], m.id, m.at + 40 * 60_000)).toEqual({ error: 'فيه طلب تأجيل ينتظر الرد' });
    // أي واحد من الطرف الثاني يرفض، والكل يوصله
    PUSHES.length = 0;
    expect(await room.answer(B[1], m.id, false)).toEqual({ ok: true });
    expect(PUSHES.filter((p) => p.title === 'التأجيل').map((p) => p.uid).sort()).toEqual([...A, ...B].sort());
    expect(PUSHES[0].body).toContain('موعد ثاني');
    // الطلب الثاني بموعد ثاني (أي طرف)، والثالث ممنوع
    expect(await room.postpone(B[0], m.id, m.at + 20 * 60_000)).toEqual({ ok: true });
    expect(await room.answer(A[0], m.id, false)).toEqual({ ok: true });
    expect(await room.postpone(A[0], m.id, m.at + 20 * 60_000)).toEqual({ error: 'خلصت طلبات التأجيل لهذي المباراة' });
    // مباراة ثانية لنفس الطرف A: يطلب ويوافقون، وبعدها ما يقدر يأجل أي مباراة ثالثة
    tour = (await room.get())!;
    const ofA = tour.matches.filter((x) => x.id !== m.id && (x.a === m.a || x.b === m.a)).sort((x, y) => x.at - y.at);
    const m2 = ofA[0], m3 = ofA[1];
    const other2 = tour.entrants.find((e) => e.id === (m2.a === m.a ? m2.b : m2.a))!.uids;
    expect(await room.postpone(A[0], m2.id, m2.at + 30 * 60_000)).toEqual({ ok: true });
    expect(await room.answer(other2[0], m2.id, true)).toEqual({ ok: true });
    expect((await room.get())!.matches.find((x) => x.id === m2.id)!.at).toBe(m2.at + 30 * 60_000);
    expect(await room.postpone(A[1], m3.id, m3.at + 30 * 60_000)).toEqual({ error: 'استخدمتوا التأجيل في مباراة ثانية' });
    // الخصم اللي وافق في m2 بعد ما يقدر يأجل أي مباراة له
    tour = (await room.get())!;
    const e2 = tour.entrants.find((e) => e.uids.includes(other2[0]))!.id;
    const mo = tour.matches.find((x) => x.id !== m2.id && x.st === 'wait' && (x.a === e2 || x.b === e2))!;
    expect(await room.postpone(other2[0], mo.id, mo.at + 30 * 60_000)).toEqual({ error: 'استخدمتوا التأجيل في مباراة ثانية' });
    // قبل المباراة بأقل من نص ساعة: لا
    const m4 = tour.matches.find((x) => x.round === 0 && x.id !== m.id)!;
    const p4 = tour.entrants.find((e) => e.id === m4.a)!.uids[0];
    vi.setSystemTime(m4.at - 29 * 60_000);
    expect(await room.postpone(p4, m4.id, m4.at + 30 * 60_000)).toEqual({ error: 'التأجيل لازم يكون قبل المباراة بنص ساعة على الأقل' });
  });

  it('صفحة البطولة: مباراتي الجاية والترتيب', async () => {
    const w = world();
    const t = makeTour(w, { kind: 'chess', teamSize: 1, format: 'league' }, 4);
    const room = w.tour(t.id);
    await room.create(t);
    for (let i = 0; i < 4; i++) await room.respond(U(i), true);
    const v = tourPublic((await room.get())!, U(0));
    expect(v.next?.mine).toBe(true);
    expect(v.league?.length).toBe(4);
    expect(v.matches.length).toBe(6);
    // سطرها في صفحة البطولات
    const row = tourRow((await room.get())!, U(0), new Set([U(1)]));
    expect(row).toMatchObject({ phase: 'run', joined: true, invited: false, friend: true, live: 0, lives: [], open: null });
    expect(row.rounds.map((r) => r.label)).toEqual(['الجولة 1', 'الجولة 2', 'الجولة 3']);
    expect(row.myNext).toBeGreaterThan(0);
    expect(tourRow((await room.get())!, 'غريب', new Set())).toMatchObject({ joined: false, mine: false, friend: false, myNext: null });
  });
});

describe('كل الألعاب على طاولة البطولة الحقيقية', () => {
  const CASES: [string, Record<string, unknown>][] = [
    ['بلوت', { kind: 'baloot', teamSize: 2 }],
    ['طرنيب', { kind: 'tarneeb', teamSize: 2 }],
    ['تريكس', { kind: 'trix', teamSize: 2 }],
    ['تريكس كمبلكس', { kind: 'trix', teamSize: 2, complex: true }],
    ['دومينو فردي', { kind: 'domino', teamSize: 1 }],
    ['دومينو فرق', { kind: 'domino', teamSize: 2 }],
    ['جاكارو فردي', { kind: 'jackaroo', teamSize: 1 }],
    ['جاكارو فرق', { kind: 'jackaroo', teamSize: 2 }],
    ['لودو فردي', { kind: 'ludo', teamSize: 1 }],
    ['لودو فرق', { kind: 'ludo', teamSize: 2 }],
    ['شطرنج', { kind: 'chess', teamSize: 1, turnLimit: 5 }],
    ['لونو فردي', { kind: 'lono', teamSize: 1 }],
    ['لونو فرق', { kind: 'lono', teamSize: 2 }],
    ['٩٩', { kind: 'n99', teamSize: 1 }],
    ['فاركل', { kind: 'farkle', teamSize: 1 }],
    ['سكوبا فردي', { kind: 'scopa', teamSize: 1 }],
    ['سكوبا فرق', { kind: 'scopa', teamSize: 2 }],
    ['سكوبا إسبانية', { kind: 'scopa', teamSize: 1, spanish: true }],
    ['بلوت أفضل من ٣', { kind: 'baloot', teamSize: 2, bestOf: 3 }],
  ];
  for (const [title, raw] of CASES) {
    it(`${title}: تبدأ بالجاهزية، والانقطاع ← روبوت يكمل، والنتيجة للطرف الصح`, async () => {
      // عشوائية ثابتة: الروبوتات (خاصة الشطرنج) ممكن تتعادل مرات كثيرة ورا بعض لين تنتهي مهلة المباراة
      let seed = 12345;
      const spy = vi.spyOn(Math, 'random').mockImplementation(() => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; });
      // الطاولة تسحب عشوائيتها من مولّد التشفير (مو Math.random): نثبّته هو بعد
      const cspy = vi.spyOn(crypto, 'getRandomValues').mockImplementation(((arr: Uint32Array | Uint8Array) => {
        const size = arr instanceof Uint8Array ? 256 : 2 ** 32;
        for (let i = 0; i < arr.length; i++) arr[i] = Math.floor(Math.random() * size);
        return arr;
      }) as typeof crypto.getRandomValues);
      onTestFinished(() => { spy.mockRestore(); cspy.mockRestore(); });
      const w = world();
      const spec = cleanSpec({ name: 'كأس', format: 'knockout', dayFrom: 0, dayTo: 24, slotMins: 60, ...raw }, T0);
      if (typeof spec === 'string') throw new Error(spec);
      const n = spec.teamSize;
      const a = Array.from({ length: n }, (_, i) => U(i)), b = Array.from({ length: n }, (_, i) => U(10 + i));
      const tours = w.env.TOURS as any;
      const tid = tours.newUniqueId().toString();
      const tour: Tour = {
        id: tid, owner: { uid: 'org', name: 'م' }, spec, players: [...a, ...b].map((u) => ({ uid: u, name: u, st: 'a' as const })),
        entrants: [{ id: 'e0', name: 'أ', uids: a, names: a }, { id: 'e1', name: 'ب', uids: b, names: b }],
        matches: [{ id: 'K0-0', stage: 'K', round: 0, a: 'e0', b: 'e1', at: T0 + 5 * 60_000, bestOf: spec.bestOf, st: 'open' }],
        phase: 'run', created: T0, inviteBy: T0, month: '2026-12',
      };
      await (tours.get(tid) as InstanceType<typeof TourRoom>).create(tour);
      const tbl = (w.env.TABLES as any).newUniqueId().toString();
      await (w.env.TABLES as any).get(tbl).createTour(tbl, {
        tourId: tid, matchId: 'K0-0', tourName: 'كأس', label: 'النهائي', kind: spec.kind, teamSize: n, complex: spec.complex, spanish: spec.spanish,
        a: { name: 'أ', uids: a, names: a }, b: { name: 'ب', uids: b, names: b }, members: [...a, ...b, 'fan'], at: T0 + 5 * 60_000,
        bestOf: spec.bestOf, turnLimit: spec.turnLimit, pro: spec.pro, watch: 'players',
      });
      const socks: FakeWs[] = [];
      for (const u of [...a, ...b]) { const { ws } = await w.enter(tbl, u); expect(ws).not.toBeNull(); socks.push(ws!); }
      // متفرج يبقى متصل (الطاولة ما تنقفل وهي فاضية من اللاعبين)
      await w.enter(tbl, 'fan');
      for (const ws of socks) await w.say(tbl, ws, { type: 'tourReady' });
      const td = w.tableData(tbl);
      expect(td.tour.started).toBe(true);
      expect(td.game || td.other || td.domino || td.jackaroo || td.ludo || td.cards).toBeTruthy();
      if (spec.kind === 'chess') expect(td.chessClock).toBeTruthy();
      // الكل انقطع: بعد ٤ دقايق روبوتات، ويكملون لين النتيجة
      for (const ws of socks) { ws.close(); await w.insts.get(tbl)!.obj.webSocketClose(ws, 1006); }
      await w.settle();
      await w.runUntil(Date.now() + 48 * 3600_000, () => { const x = w.tableData(tbl); return !x || !!x.tour?.done; });
      const end = w.tableData(tbl);
      expect(end?.tour?.done).toBe(true);
      const m = (await (tours.get(tid) as InstanceType<typeof TourRoom>).get())!.matches[0];
      expect(m.st).toBe('done');
      const need = spec.bestOf === 3 ? 2 : 1;
      const wins = end.tour.wins as [number, number];
      // الفايز في البطولة = الطرف اللي وصل للعدد المطلوب في الطاولة
      expect(m.win).toBe(wins[0] >= need ? 'a' : 'b');
      expect(Math.max(...wins)).toBe(need);
      expect(m.games).toEqual(wins);
    }, 120_000);
  }
});

describe('البطولة العامة (المطور)', () => {
  function openTour(w: ReturnType<typeof world>, raw: Record<string, unknown>, max: number): Tour {
    const spec = cleanSpec({ name: 'بطولة المجلس الكبرى', format: 'knockout', dayFrom: 0, dayTo: 24, slotMins: 60, ...raw }, T0);
    if (typeof spec === 'string') throw new Error(spec);
    const id = (w.env.TOURS as any).newUniqueId().toString();
    return { id, owner: { uid: 'dev', name: 'المطور' }, spec, players: [], entrants: [], matches: [], phase: 'invite', created: T0, inviteBy: T0 + 3600_000, month: '2026-12', open: { max, closeAt: T0 + 3600_000 } };
  }

  it('فردي وفريق: دعوة الشريك، الموافقة تسجلهم فريق، الحد الأقصى، القرعة للمنفردين، والقفل بالموعد', async () => {
    const w = world();
    const t = openTour(w, { kind: 'baloot', teamSize: 2 }, 5);
    const room = w.tour(t.id);
    await room.create(t);
    // فريق: u0 يدعو u1، يوصله إشعار، يوافق
    expect(await room.partner(U(0), 'لاعب0', U(1), 'لاعب1')).toEqual({ ok: true });
    await w.settle();
    expect(PUSHES.some((p) => p.uid === U(1) && p.title.includes('شراكة'))).toBe(true);
    expect(await room.partner(U(0), 'لاعب0', U(2), 'لاعب2')).toEqual({ error: 'عندك دعوة شراكة تنتظر الرد' });
    expect(await room.partnerAnswer(U(1), U(0), true)).toEqual({ ok: true });
    let tour = (await room.get())!;
    expect(tour.teams).toEqual([[U(0), U(1)]]);
    expect(tour.players.filter((p) => p.st === 'a').length).toBe(2);
    // رفض شراكة
    await room.partner(U(2), 'لاعب2', U(3), 'لاعب3');
    expect(await room.partnerAnswer(U(3), U(2), false)).toEqual({ ok: true });
    // منفردين: ستة لاعبين (ثلاث فرق بالقرعة)
    for (let i = 2; i < 8; i++) expect(await room.register(U(i), `لاعب${i}`)).toEqual({ ok: true });
    expect(await room.register(U(2), 'لاعب2')).toEqual({ error: 'أنت مسجل' });
    // الحد ٥ فرق = ١٠ لاعبين
    expect(await room.register(U(8), 'لاعب8')).toEqual({ ok: true });
    expect(await room.register(U(9), 'لاعب9')).toEqual({ ok: true });
    expect(await room.register(U(10), 'لاعب10')).toEqual({ error: 'اكتمل العدد' });
    // انسحاب واحد يفتح مكان
    expect(await room.unregister(U(9))).toEqual({ ok: true });
    expect(await room.register(U(10), 'لاعب10')).toEqual({ ok: true });
    // ما تنقفل قبل الموعد حتى لو اكتمل
    await w.runUntil(T0 + 3599_000);
    expect((await room.get())!.phase).toBe('invite');
    await w.runUntil(T0 + 3601_000);
    tour = (await room.get())!;
    expect(tour.phase).toBe('run');
    expect(tour.entrants.length).toBe(5);
    expect(tour.entrants.some((e) => e.uids.includes(U(0)) && e.uids.includes(U(1)))).toBe(true);
    // بعد القفل: ما فيه تسجيل
    expect(await room.register(U(11), 'لاعب11')).toEqual({ error: 'التسجيل انقفل' });
  });

  it('الفورية العامة: التسجيل ساعة، قبل البداية بـ٣ دقايق غرفة الانتظار، وبعدها الطاولات، والطرف الغايب يخسر', async () => {
    const w = world();
    const t0 = openTour(w, { kind: 'chess', teamSize: 1 }, 8);
    const t: Tour = { ...t0, spec: { ...t0.spec, instant: true, seats: 8, startAt: 0 } };
    const room = w.tour(t.id);
    await room.create(t);
    for (let i = 0; i < 4; i++) await room.register(U(i), `لاعب${i}`);
    // ما تنلغي بعد ١٥ دقيقة (مو مثل الفورية الشخصية)
    await w.runUntil(T0 + 20 * 60_000);
    expect((await room.get())!.phase).toBe('invite');
    await w.runUntil(T0 + 3600_000 + 2000);
    let tour = (await room.get())!;
    expect(tour.phase).toBe('run');
    const start = tour.matches[0].at;
    expect(start).toBeGreaterThanOrEqual(T0 + 3600_000 + 4 * 60_000);
    const ev = (u: string) => w.hubs.get(u)!.sendEvent.flat().filter((x: any) => x.type === 'tourCall' || x.type === 'tourSeat').map((x: any) => x.type);
    await w.runUntil(start - 3 * 60_000 - 5000);
    for (let i = 0; i < 4; i++) expect(ev(U(i))).toEqual([]);
    await w.runUntil(start - 2 * 60_000);
    for (let i = 0; i < 4; i++) expect(ev(U(i))).toEqual(['tourCall']);
    await w.runUntil(start - 5000);
    for (let i = 0; i < 4; i++) expect(ev(U(i))).toEqual(['tourCall', 'tourSeat']);
    tour = (await room.get())!;
    const first = tour.matches.filter((m) => m.round === 0);
    expect(first.every((m) => m.st === 'open' && m.table && m.at === start)).toBe(true);
    // المباراة الأولى: الطرفين يدخلون. الثانية: طرف واحد بس
    const [m1, m2] = first;
    const ea = (id: string) => tour.entrants.find((e) => e.id === id)!.uids[0];
    await w.enter(m1.table!, ea(m1.a!));
    await w.enter(m1.table!, ea(m1.b!));
    await w.enter(m2.table!, ea(m2.a!));
    await w.runUntil(T0 + 3600_000 + 6 * 60_000);
    expect(w.tableData(m1.table!).tour.started).toBe(true);
    tour = (await room.get())!;
    const r2 = tour.matches.find((m) => m.id === m2.id)!;
    expect(r2.st).toBe('done');
    expect(r2.win).toBe('a');
    expect(r2.forfeit).toBe(true);
  }, 60_000);

  it('العامة بمواعيد: قبل الطاولة بدقيقة اللاعب ينسحب لغرفة الانتظار، وبعدها لطاولته (مرة وحدة)', async () => {
    const w = world();
    const t0 = openTour(w, { kind: 'chess', teamSize: 1 }, 4);
    const room = w.tour(t0.id);
    await room.create(t0);
    for (let i = 0; i < 4; i++) await room.register(U(i), `لاعب${i}`);
    await w.runUntil(T0 + 80 * 3600_000, () => (room as any).tour?.phase === 'run');
    const m = (await room.get())!.matches[0];
    const u = (await room.get())!.entrants.find((e) => e.id === m.a)!.uids[0];
    const ev = () => w.hubs.get(u)!.sendEvent.flat().filter((x: any) => x.type === 'tourCall' || x.type === 'tourSeat') as any[];
    await w.runUntil(m.at - 7 * 60_000);
    expect(ev()).toHaveLength(0);
    await w.runUntil(m.at - 5 * 60_000 - 5000);
    expect(ev().map((x) => x.type)).toEqual(['tourCall']);
    expect(ev()[0].table).toBe((await room.get())!.waitRoom);
    await w.runUntil(m.at - 60_000);
    expect(ev().map((x) => x.type)).toEqual(['tourCall', 'tourSeat']);
    expect(ev()[1].tableId).toBe((await room.get())!.matches[0].table);
  }, 60_000);

  it('العامة بمواعيد: غرفة الانتظار تنفتح بعد التسجيل، تبقى أيام وهي فاضية، يرجعون لها بعد المباراة، وتنقفل لما تنتهي البطولة', async () => {
    const w = world();
    const t0 = openTour(w, { kind: 'chess', teamSize: 1 }, 4);
    const room = w.tour(t0.id);
    await room.create(t0);
    for (let i = 0; i < 4; i++) await room.register(U(i), `لاعب${i}`);
    expect((await room.room(U(0))).table).toBeNull();
    expect(tourPublic((await room.get())!, U(0)).waitRoom).toBeNull();
    await w.runUntil(T0 + 80 * 3600_000, () => (room as any).tour?.phase === 'run');
    let tour = (await room.get())!;
    expect(tour.phase).toBe('run');
    const wait = tour.waitRoom!;
    expect(wait).toBeTruthy();
    expect(tourPublic(tour, U(0)).waitRoom).toBe(wait);
    expect(tourPublic(tour, 'stranger').waitRoom).toBeNull();
    expect((await w.enter(wait, U(0))).ws).not.toBeNull();
    expect((await w.enter(wait, 'stranger')).ws).toBeNull();
    // الغرفة ما لها مالك من اللاعبين مهما طالت، وما يجي أحد فيها طلب انضمام
    const roomObj = w.insts.get(wait)!;
    for (let k = 0; k < 8; k++) { vi.setSystemTime(Date.now() + 60_000); await roomObj.obj.alarm(); await w.settle(); }
    expect(w.tableData(wait)!.ownerUid).toBe(`tour:${tour.id}`);
    expect(await roomObj.obj.requestJoin({ uid: 'stranger', username: 'غريب' })).toEqual({ error: 'tour-wait', notice: 'الجولة لم تبدأ، حاول بعد قليل' });
    // اللي برا البطولة يضغط على صديقه في الغرفة: ما بدت الجولة = نفس الغرفة (تنبيه)، وبدت = طاولة المباراة الشغالة
    expect(await roomObj.obj.friendTable(U(0), 'stranger')).not.toHaveProperty('tableId');
    const m0 = tour.matches[0];
    await w.runUntil(Date.now() + 80 * 3600_000, () => !!(room as any).tour?.matches[0].table);
    const mt = (await room.get())!.matches[0].table!;
    const mo = w.insts.get(mt)!.obj;
    expect(await mo.requestJoin({ uid: 'stranger', username: 'غريب' })).toEqual({ error: 'tour-wait', notice: 'الجولة لم تبدأ، حاول بعد قليل' });
    for (const e of [m0.a, m0.b]) { const p = tour.entrants.find((x) => x.id === e)!.uids[0]; const { ws } = await w.enter(mt, p); await w.say(mt, ws!, { type: 'tourReady' }); }
    await w.settle();
    expect(w.tableData(mt).tour.started).toBe(true);
    if (!w.tableData(wait).spectators.some((m: any) => m.uid === U(0))) await w.enter(wait, U(0));
    expect(await roomObj.obj.friendTable(U(0), 'stranger')).toMatchObject({ tableId: mt, isPrivate: true, tour: 'in' });
    expect(await roomObj.obj.friendTable(U(0), U(1))).not.toHaveProperty('tableId');
    expect(await mo.requestJoin({ uid: 'stranger', username: 'غريب' })).toEqual({ ok: true, status: 'accepted' });
    expect((await w.enter(mt, 'stranger')).ws).not.toBeNull();
    expect(w.tableData(mt).spectators.some((m: any) => m.uid === 'stranger')).toBe(true);
    // قائمة الأصدقاء: اللاعب «في بطولة»، واللي دخل متفرج «يتفرج على بطولة»
    expect(await mo.friendTable(tour.entrants.find((x) => x.id === m0.a)!.uids[0], 'x')).toMatchObject({ tour: 'in' });
    expect(await mo.friendTable('stranger', 'x')).toMatchObject({ tour: 'watch' });
    expect(await roomObj.obj.requestJoin({ uid: U(1), username: 'لاعب' })).toEqual({ ok: true, status: 'accepted' });
    expect(w.tableData(wait)!.joinRequests).toBeUndefined();
    // الكل يطلع: تبقى يومين كاملة بدون أحد
    for (const s of w.insts.get(wait)!.sockets) { s.readyState = 3; s.closed = true; }
    const inst = w.insts.get(wait)!;
    inst.store.set('emptySince', Date.now());
    for (let k = 0; k < 24; k++) { vi.setSystemTime(Date.now() + 2 * 3600_000 + 1000); await inst.obj.alarm(); }
    expect(w.tableData(wait)?.tourWait).toBeTruthy();
    // نتيجة مباراة: الطرفين يوصلهم أمر الرجوع لنفس الغرفة
    const first = tour.matches.filter((m) => m.round === 0);
    await room.result(first[0].id, { win: 'a', score: [1, 0], games: [1, 0] });
    await w.settle();
    const u = tour.entrants.find((e) => e.id === first[0].b)!.uids[0];
    const go = w.hubs.get(u)!.sendEvent.flat().filter((m: any) => m.type === 'tourWatch');
    expect(go.at(-1)).toMatchObject({ table: wait });
    await room.result(first[1].id, { win: 'a', score: [1, 0], games: [1, 0] });
    const { ws } = await w.enter(wait, u);
    tour = (await room.get())!;
    for (const m of tour.matches.filter((x) => x.st !== 'done')) await room.result(m.id, { win: 'a', score: [1, 0], games: [1, 0] });
    await w.settle();
    expect((await room.get())!.phase).toBe('done');
    await w.runUntil(Date.now() + 50_000);
    expect(ws!.sent.some((m) => m.type === 'closed')).toBe(false);
    await w.runUntil(Date.now() + 16_000);
    expect(ws!.sent.some((m) => m.type === 'closed' && m.home === true)).toBe(true);
    expect(w.tableData(wait)).toBeUndefined();
  }, 60_000);

  it('موعد محدد: التسجيل ما ينفتح قبل موعد بدايته', async () => {
    const w = world();
    const t0 = openTour(w, { kind: 'chess', teamSize: 1 }, 8);
    const t: Tour = { ...t0, open: { ...t0.open!, openAt: T0 + 30 * 60_000 } };
    const room = w.tour(t.id);
    await room.create(t);
    expect(await room.register(U(0), 'لاعب0')).toEqual({ error: 'التسجيل لسا ما انفتح' });
    await w.runUntil(T0 + 31 * 60_000);
    expect(await room.register(U(0), 'لاعب0')).toEqual({ ok: true });
  });

  it('أقل من ٤ فرق لين الموعد: تنلغي ويوصلهم إشعار', async () => {
    const w = world();
    const t = openTour(w, { kind: 'chess', teamSize: 1 }, 64);
    const room = w.tour(t.id);
    await room.create(t);
    for (let i = 0; i < 3; i++) await room.register(U(i), `لاعب${i}`);
    await w.runUntil(T0 + 3601_000);
    expect((await room.get())!.phase).toBe('cancel');
    expect(PUSHES.filter((p) => p.body.includes('ما اكتمل العدد')).length).toBeGreaterThanOrEqual(3);
  });

  it('٦٤ لاعب خروج المغلوب: الشجرة كاملة ودور الـ64', async () => {
    const w = world();
    const t = openTour(w, { kind: 'chess', teamSize: 1 }, 64);
    const room = w.tour(t.id);
    await room.create(t);
    for (let i = 0; i < 64; i++) await room.register(`p${i}`, `لاعب${i}`);
    expect(await room.register('extra', 'زايد')).toEqual({ error: 'اكتمل العدد' });
    await w.runUntil(T0 + 3601_000);
    const tour = (await room.get())!;
    expect(tour.entrants.length).toBe(64);
    expect(tour.matches.length).toBe(64); // ٦٣ + مباراة المركز الثالث
    const v = tourPublic(tour, 'p0');
    expect(v.matches[0].label).toBe('دور الـ64');
  });
});

describe('البداية بدري والانتظار في الطاولة', () => {
  it('النهائي ينفتح لما يخلص نصف النهائي، واللاعبين ينسحبون لمقاعدهم، وإذا واحد قال «لا» ترجع لموعدها', async () => {
    const w = world();
    const t = makeTour(w, { kind: 'chess', teamSize: 1, format: 'knockout', voice: true, chat: true }, 4);
    const room = w.tour(t.id);
    await room.create(t);
    for (let i = 0; i < 4; i++) await room.respond(U(i), true);
    let tour = (await room.get())!;
    const semis = tour.matches.filter((m) => m.round === 0);
    await w.runUntil(semis[0].at - 5 * 60_000 + 1000);
    tour = (await room.get())!;
    const [s1, s2] = tour.matches.filter((m) => m.round === 0);
    expect(s1.st).toBe('open');
    // الصوت والكتابة وصلوا للطاولة
    expect(w.tableData(s1.table!).tour.voice).toBe(true);
    expect(w.tableData(s1.table!).tour.chat).toBe(true);
    // الأولى خلصت (الطاولة سجلت النهاية): الفايز ينتظر في غرفة الانتظار (النهائي بعد ساعتين)
    const inst = w.insts.get(s1.table!)!;
    const doneT = { ...w.tableData(s1.table!) };
    doneT.tour = { ...doneT.tour, done: true, closeAt: Date.now() + 60_000 };
    inst.store.set('table', doneT);
    (inst.obj as any).table = doneT;
    await room.result(s1.id, { win: 'a', score: [1, 0], games: [1, 0] });
    await w.settle();
    // الفايز والخاسر يرجعون لغرفة الانتظار
    for (const id of [s1.a, s1.b]) expect(w.hubs.get(tour.entrants.find((e) => e.id === id)!.uids[0])!.sendEvent.flat().some((x: any) => x.type === 'tourWatch' && x.table === tour.waitRoom)).toBe(true);
    tour = (await room.get())!;
    expect(tour.matches.find((m) => m.round === 1)!.st).toBe('wait');
    // الثانية خلصت: النهائي ينفتح الحين (بدري)، وكل لاعب يوصله «انتقل لمقعدك»
    await room.result(s2.id, { win: 'b', score: [0, 1], games: [0, 1] });
    await w.settle();
    tour = (await room.get())!;
    let fin = tour.matches.find((m) => m.round === 1)!;
    expect(fin.st).toBe('open');
    expect(fin.early).toBe(true);
    const finAt = fin.at;
    expect(finAt).toBe(semis[0].at + 2 * 3600_000);
    const players = [...tour.entrants.find((e) => e.id === fin.a)!.uids, ...tour.entrants.find((e) => e.id === fin.b)!.uids];
    for (const u of players) expect(w.hubs.get(u)?.sendEvent?.some((a: any) => a[0].type === 'tourSeat' && a[0].tableId === fin.table)).toBe(true);
    expect(w.tableData(fin.table!).tour.early).toBe(true);
    // الطاولة القديمة تنقفل بعد ما انتقلوا
    await w.runUntil(Date.now() + 40_000);
    expect(w.tableData(s1.table!)).toBeUndefined();
    // واحد جاهز والثاني «لا، في الموعد»: تنقفل وترجع لموعدها
    const ws: Record<string, FakeWs> = {};
    for (const u of players) { const { ws: x } = await w.enter(fin.table!, u); ws[u] = x!; }
    await w.say(fin.table!, ws[players[0]], { type: 'tourReady' });
    await w.say(fin.table!, ws[players[1]], { type: 'tourReady', on: false, no: true });
    expect(w.tableData(fin.table!).tour.done).toBe(true);
    await w.settle();
    tour = (await room.get())!;
    fin = tour.matches.find((m) => m.round === 1)!;
    expect(fin.st).toBe('wait');
    expect(fin.noEarly).toBe(true);
    // وفي موعده ينفتح عادي
    await w.runUntil(finAt - 5 * 60_000 + 1000);
    tour = (await room.get())!;
    fin = tour.matches.find((m) => m.round === 1)!;
    expect(fin.st).toBe('open');
    expect(fin.early).toBe(false);
  }, 60_000);

  it('الكل جاهز في الطاولة البدرية: تبدأ على طول', async () => {
    const w = world();
    const t = makeTour(w, { kind: 'chess', teamSize: 1, format: 'knockout' }, 4);
    const room = w.tour(t.id);
    await room.create(t);
    for (let i = 0; i < 4; i++) await room.respond(U(i), true);
    let tour = (await room.get())!;
    await w.runUntil(tour.matches[0].at - 5 * 60_000 + 1000);
    tour = (await room.get())!;
    for (const m of tour.matches.filter((x) => x.round === 0)) await room.result(m.id, { win: 'a', score: [1, 0], games: [1, 0] });
    await w.settle();
    tour = (await room.get())!;
    const fin = tour.matches.find((m) => m.round === 1)!;
    const players = [...tour.entrants.find((e) => e.id === fin.a)!.uids, ...tour.entrants.find((e) => e.id === fin.b)!.uids];
    for (const u of players) { const { ws } = await w.enter(fin.table!, u); await w.say(fin.table!, ws!, { type: 'tourReady' }); }
    expect(w.tableData(fin.table!).tour.started).toBe(true);
    expect(Date.now()).toBeLessThan(fin.at - 3600_000);
  }, 60_000);

  it('المنظم يلغي وهي شغالة: الطاولات تنقفل بدون نتايج', async () => {
    const w = world();
    const t = makeTour(w, { kind: 'chess', teamSize: 1, format: 'knockout' }, 4);
    const room = w.tour(t.id);
    await room.create(t);
    for (let i = 0; i < 4; i++) await room.respond(U(i), true);
    let tour = (await room.get())!;
    await w.runUntil(tour.matches[0].at - 5 * 60_000 + 1000);
    tour = (await room.get())!;
    const s1 = tour.matches[0];
    expect(s1.st).toBe('open');
    expect(await room.cancel('org')).toEqual({ ok: true, month: '' });
    await w.settle();
    expect(w.tableData(s1.table!).tour.cancelled).toBe(true);
    await w.runUntil(Date.now() + 30_000);
    expect(w.tableData(s1.table!)).toBeUndefined();
    expect((await room.get())!.phase).toBe('cancel');
  }, 60_000);
});

describe('الفورية: غرفة الانتظار بين المباريات', () => {
  const setup = async () => {
    const w = world();
    const t = makeTour(w, { kind: 'chess', teamSize: 1, format: 'knockout' }, 4);
    t.spec = { ...t.spec, instant: true };
    t.players = t.players.map((p) => ({ ...p, st: 'a' as const }));
    t.entrants = t.players.map((p, i) => ({ id: `e${i}`, name: p.name, uids: [p.uid], names: [p.name] }));
    t.matches = [
      { id: 'K0-0', stage: 'K', round: 0, a: 'e0', b: 'e1', at: T0 + 10_000, bestOf: 1, st: 'wait' },
      { id: 'K0-1', stage: 'K', round: 0, a: 'e2', b: 'e3', at: T0 + 10_000, bestOf: 1, st: 'wait' },
      { id: 'K1-0', stage: 'K', round: 1, a: '', b: '', at: T0 + 3600_000, bestOf: 1, st: 'wait' },
    ] as Tour['matches'];
    t.phase = 'run';
    const room = w.tour(t.id);
    await room.create(t);
    await w.runUntil(T0 + 11_000);
    return { w, t, room };
  };
  const connect = async (w: ReturnType<typeof world>, table: string, uid: string) => {
    const inst = w.insts.get(table)!;
    const n = inst.sockets.length;
    await inst.obj.fetch(new Request('https://x/ws', { headers: { Upgrade: 'websocket', 'X-Uid': uid } })).catch(() => {});
    await w.settle();
    return inst.sockets[n] ?? null;
  };

  it('الشخصية: أول ما يكتمل العدد ينادونهم لغرفة الانتظار مرة وحدة، والطاولة بعد ٣ دقايق، وبين الجولات يرجعون للغرفة أول', async () => {
    const w = world();
    const t = makeTour(w, { kind: 'chess', teamSize: 1, format: 'league', instant: true, seats: 4 }, 4);
    const room = w.tour(t.id);
    await room.create(t);
    for (let i = 0; i < 4; i++) await room.respond(U(i), true);
    await w.settle();
    const ev = (u: string) => (w.hubs.get(u)?.sendEvent ?? []).flat().filter((x: any) => ['tourCall', 'tourSeat', 'tourWatch'].includes(x.type)).map((x: any) => x.type);
    await w.runUntil(Date.now() + 2 * 60_000);
    for (let i = 0; i < 4; i++) expect(ev(U(i))).toEqual(['tourCall']);
    await w.runUntil(Date.now() + 55_000);
    let tour = (await room.get())!;
    const open = tour.matches.filter((m) => m.st === 'open');
    expect(open).toHaveLength(2);
    for (let i = 0; i < 4; i++) expect(ev(U(i))).toEqual(['tourCall', 'tourSeat']);
    for (const m of open) await room.result(m.id, { win: 'a', score: [1, 0], games: [1, 0] });
    await w.settle();
    for (let i = 0; i < 4; i++) expect(ev(U(i))).toEqual(['tourCall', 'tourSeat', 'tourWatch']);
    await w.runUntil(Date.now() + 8000);
    expect((await room.get())!.matches.filter((m) => m.st === 'open')).toHaveLength(0);
    await w.runUntil(Date.now() + 5000);
    tour = (await room.get())!;
    expect(tour.matches.filter((m) => m.st === 'open')).toHaveLength(2);
    for (let i = 0; i < 4; i++) expect(ev(U(i))).toEqual(['tourCall', 'tourSeat', 'tourWatch', 'tourSeat']);
  }, 60_000);

  it('الكل يلعب والغرفة فاضية ثم تخلص مباراتين مع بعض: غرفة وحدة، والمشارك يدخلها على طول، ولما تنتهي البطولة الكل يروح للرئيسية', async () => {
    const { w, t, room } = await setup();
    const first = (await room.room(U(0))).table!;
    expect(first).toBeTruthy();
    expect((await room.room('stranger')).table).toBeNull();
    // محد فيها ٢٠ دقيقة (مباريات طويلة): تبقى
    await w.insts.get(first)!.obj.checkAlive();
    vi.setSystemTime(Date.now() + 20 * 60_000);
    expect(await w.insts.get(first)!.obj.checkAlive()).toBe(true);
    // مباراتين تخلص بنفس اللحظة
    await Promise.all(['K0-0', 'K0-1'].map((id) => room.result(id, { win: 'a', score: [1, 0], games: [1, 0] })));
    await w.settle();
    expect((await room.get() as any).waitRoom).toBe(first);
    const go = w.hubs.get(U(1))!.sendEvent?.flat().filter((m: any) => m.type === 'tourWatch') ?? [];
    expect(go.at(-1)).toMatchObject({ table: first });
    const ws = await connect(w, first, U(1));
    expect(ws).not.toBeNull();
    expect(ws!.view().wait).toMatchObject({ id: t.id });
    expect(await connect(w, first, 'stranger')).toBeNull();
    // النهائي خلص: لاعبينه يرجعون للغرفة، وتبقى دقيقة وبعدها الكل للرئيسية
    await room.result('K1-0', { win: 'a', score: [1, 0], games: [1, 0] });
    await w.settle();
    expect(w.hubs.get(U(0))!.sendEvent.flat().filter((m: any) => m.type === 'tourWatch').at(-1)).toMatchObject({ table: first });
    expect((await room.room(U(0))).table).toBe(first);
    const late = await connect(w, first, U(0));
    expect(late!.view().wait.left).toBeGreaterThan(50_000);
    await w.runUntil(Date.now() + 50_000);
    expect(ws!.sent.some((m) => m.type === 'closed')).toBe(false);
    await w.runUntil(Date.now() + 16_000);
    expect(ws!.sent.some((m) => m.type === 'closed' && m.home === true)).toBe(true);
    expect((await room.room(U(0))).table).toBeNull();
  }, 60_000);

  it('طاولة البطولة ما لها مالك عند أي لاعب', async () => {
    const { w, room } = await setup();
    const m = (await room.get())!.matches[0];
    for (const u of [U(0), U(1)]) {
      const ws = await connect(w, m.table!, u);
      expect(ws!.view().ownerUid).not.toBe(u);
      expect(ws!.view().mySeat).not.toBeNull();
    }
  }, 60_000);
});

describe('الفورية فرق: تبدأ لحالها في موعدها', () => {
  for (const kind of ['baloot', 'tarneeb', 'n99', 'farkle', 'domino', 'lono', 'scopa', 'trix', 'jackaroo', 'ludo']) {
    it(kind, async () => {
      const w = world();
      const spec = cleanSpec({ name: 'كأس', format: 'knockout', dayFrom: 0, dayTo: 24, slotMins: 60, kind, teamSize: 2 }, T0);
      if (typeof spec === 'string') throw new Error(spec);
      const a = [U(0), U(1)], b = [U(10), U(11)];
      const tours = w.env.TOURS as any;
      const tid = tours.newUniqueId().toString();
      const tour: Tour = {
        id: tid, owner: { uid: 'org', name: 'م' }, spec: { ...spec, instant: true }, players: [...a, ...b].map((u) => ({ uid: u, name: u, st: 'a' as const })),
        entrants: [{ id: 'e0', name: 'أ', uids: a, names: a }, { id: 'e1', name: 'ب', uids: b, names: b }],
        matches: [{ id: 'K0-0', stage: 'K', round: 0, a: 'e0', b: 'e1', at: T0 + 10_000, bestOf: 1, st: 'open' }],
        phase: 'run', created: T0, inviteBy: T0, month: '2026-12',
      };
      await (tours.get(tid) as InstanceType<typeof TourRoom>).create(tour);
      const tbl = (w.env.TABLES as any).newUniqueId().toString();
      await (w.env.TABLES as any).get(tbl).createTour(tbl, {
        tourId: tid, matchId: 'K0-0', tourName: 'كأس', label: 'النهائي', kind, teamSize: 2, complex: false, spanish: false,
        a: { name: 'أ', uids: a, names: a }, b: { name: 'ب', uids: b, names: b }, members: [...a, ...b, 'fan'], at: T0 + 10_000,
        bestOf: 1, turnLimit: 10, pro: spec.pro, watch: 'all', instant: true,
      });
      for (const u of [...a, ...b]) { const { ws } = await w.enter(tbl, u); expect(ws).not.toBeNull(); }
      await w.enter(tbl, 'fan');
      await w.runUntil(T0 + 30_000, () => !!w.tableData(tbl)?.tour?.started);
      const td = w.tableData(tbl);
      expect(td.tour.started).toBe(true);
      // الفرق فعلاً مفعّلة في المحرك (الشريكين في فريق واحد)
      if (kind === 'n99' || kind === 'farkle') {
        const team = td.cards.state.team as Record<number, number>;
        expect(team).toBeTruthy();
        const seatOf = (u: string) => td.seats.findIndex((m: any) => m?.uid === u);
        expect(team[seatOf(U(0))]).toBe(team[seatOf(U(1))]);
        expect(team[seatOf(U(10))]).toBe(team[seatOf(U(11))]);
        expect(team[seatOf(U(0))]).not.toBe(team[seatOf(U(10))]);
      }
    }, 60_000);
  }
});

describe('عصا البلياردو وهي تتحرك', () => {
  it('توصل للخصم والمتفرج، ومن صاحب الدور بس، واللي يدخل بعدها يشوفها', async () => {
    const { startOther } = await import('../../shared/games');
    const w = world();
    const id = 'pool-live';
    (w.env.TABLES as any).get(id);
    const inst = w.insts.get(id)!;
    const socks = ['a', 'b', 'c', 'd'].map((u) => new FakeWs(u));
    const seat = (uid: string) => ({ uid, username: uid, isBot: false });
    const base = { ownerUid: 'a', kind: 'pool', variant: 'classic', seats: [seat('a'), seat('b')], spectators: [{ uid: 'c', username: 'c' }, { uid: 'd', username: 'd' }], isPrivate: false, turnLimit: 0 } as any;
    const t = startOther(base, () => 0.4, T0).table as any;
    inst.obj.table = t;
    inst.sockets.push(...socks.slice(0, 3));
    const s = t.cards.state;
    const me = socks[s.seats[s.turn]], foe = socks[1 - s.seats[s.turn]];
    const cues = (x: FakeWs) => x.sent.filter((m) => m.type === 'cue');
    const raw = (m: object) => JSON.stringify({ type: 'cue', ...m });
    await inst.obj.webSocketMessage(me, raw({ n: s.no, a: 2705, p: 40, x: 600, y: 2000 }));
    expect(cues(foe)).toEqual([{ type: 'cue', n: s.no, a: 2705, p: 40, x: 600, y: 2000 }]);
    expect(cues(socks[2]).length).toBe(1);
    expect(cues(me).length).toBe(0);
    // الخصم ما يقدر يحركها، ولا ضربة خلصت، ولا أرقام غلط
    await inst.obj.webSocketMessage(foe, raw({ n: s.no, a: 10, p: 0 }));
    await inst.obj.webSocketMessage(me, raw({ n: s.no - 1, a: 10, p: 0 }));
    await inst.obj.webSocketMessage(me, raw({ n: s.no, a: 'x', p: 0 }));
    expect(cues(socks[2]).length).toBe(1);
    // متفرج دخل بعدها
    inst.obj.sendCue(socks[3]);
    expect(cues(socks[3]).length).toBe(1);
    s.no++;
    inst.obj.sendCue(socks[3]);
    expect(cues(socks[3]).length).toBe(1);
  });
});

describe('اللعب السريع', () => {
  const quick = (w: ReturnType<typeof world>, uid: string, kind = 'ludo') => (w.env.PRESENCE as any).get('quick').quickMatch({ uid, username: uid }, kind) as Promise<{ id: string; back?: boolean }>;
  const humans = (t: any) => t.seats.filter((s: any) => s && !s.isBot).map((s: any) => s.uid);
  const bots = (t: any) => t.seats.filter((s: any) => s?.isBot).length;
  const go = async (w: ReturnType<typeof world>, uid: string, kind = 'ludo') => { const { id } = await quick(w, uid, kind); const { ws } = await w.enter(id, uid); return { id, ws: ws! }; };

  it('الضغط بنفس اللحظة يجمعهم في طاولة وحدة، والاكتمال يبدأ اللعبة، والخامس في طاولة ثانية', async () => {
    const w = world();
    const r = await Promise.all([0, 1, 2, 3, 4].map((i) => quick(w, U(i))));
    expect(new Set(r.slice(0, 4).map((x) => x.id)).size).toBe(1);
    expect(r[4].id).not.toBe(r[0].id);
    for (let i = 0; i < 4; i++) await w.enter(r[0].id, U(i));
    expect(w.tableData(r[0].id).quick.phase).toBe('wait');
    await w.runUntil(T0 + 5000);
    const t = w.tableData(r[0].id);
    expect(t.quick.phase).toBe('play');
    expect(bots(t)).toBe(0);
    expect(t.ludo.phase).toBe('roll');
  });

  it('دقيقة بدون أحد: الروبوتات تكمّل. وكل لعبة طاولتها، والشطرنج والبلياردو لاعبين بس', async () => {
    const w = world();
    const kinds = ['baloot', 'domino', 'jackaroo', 'ludo', 'tarneeb', 'trix', 'konkan', 'shayeb', 'chess', 'lono', 'n99', 'farkle', 'scopa', 'pool'];
    const ids: string[] = [];
    for (const [i, k] of kinds.entries()) ids.push((await go(w, U(i), k)).id);
    expect(new Set(ids).size).toBe(kinds.length);
    await w.runUntil(T0 + 59_000);
    for (const id of ids) expect(w.tableData(id).quick.phase).toBe('wait');
    await w.runUntil(T0 + 61_000);
    for (const [i, id] of ids.entries()) {
      const t = w.tableData(id);
      expect([kinds[i], t.quick.phase]).toEqual([kinds[i], 'play']);
      expect([kinds[i], bots(t)]).toEqual([kinds[i], ['chess', 'pool'].includes(kinds[i]) ? 1 : 3]);
      expect(t.game || t.domino || t.jackaroo || t.ludo || t.cards).toBeTruthy();
    }
  });

  it('«ابدأ الآن مع البوتات»: لحاله تبدأ على طول، ومع غيره لازم الكل يوافق', async () => {
    const w = world();
    const a = await go(w, 'a'); const b = await go(w, 'b'); const c = await go(w, 'c');
    expect(b.id).toBe(a.id);
    await w.say(a.id, a.ws, { type: 'quickYes' });
    await w.say(a.id, a.ws, { type: 'quickYes' });
    await w.say(a.id, b.ws, { type: 'quickYes' });
    expect(c.ws.view().quick).toMatchObject({ phase: 'wait', humans: 3, yes: ['a', 'b'], mine: false });
    expect(c.ws.events().some((e: string) => e.includes('2 من 3'))).toBe(true);
    await w.say(a.id, c.ws, { type: 'quickYes' });
    expect(w.tableData(a.id).quick.phase).toBe('play');
    expect(bots(w.tableData(a.id))).toBe(1);
    const d = await go(w, 'd', 'chess');
    await w.say(d.id, d.ws, { type: 'quickYes' });
    expect(w.tableData(d.id).quick.phase).toBe('play');
    expect(CHARGES).toEqual([]);
  });

  it('اللي ما وافق طلع: الباقين الموافقين تبدأ لهم', async () => {
    const w = world();
    const a = await go(w, 'a'); const b = await go(w, 'b');
    await w.say(a.id, a.ws, { type: 'quickYes' });
    await w.say(a.id, b.ws, { type: 'leave' });
    expect(w.tableData(a.id).quick.phase).toBe('play');
    expect(humans(w.tableData(a.id))).toEqual(['a']);
  });

  it('أول ٣ دقايق يدخل مكان روبوت، وبعدها طاولة جديدة', async () => {
    const w = world();
    const a = await go(w, 'a', 'chess');
    await w.say(a.id, a.ws, { type: 'quickYes' });
    vi.setSystemTime(T0 + 2 * 60_000);
    const b = await go(w, 'b', 'chess');
    expect(b.id).toBe(a.id);
    expect(humans(w.tableData(a.id)).sort()).toEqual(['a', 'b']);
    expect(a.ws.events().some((e: string) => e.includes('دخل b مكان الروبوت'))).toBe(true);
    const c = await go(w, 'c', 'chess');
    expect(c.id).not.toBe(a.id);
    await w.say(c.id, c.ws, { type: 'quickYes' });
    vi.setSystemTime(Date.now() + 3 * 60_000 + 1000);
    expect((await quick(w, 'd', 'chess')).id).not.toBe(c.id);
    // رجع لطاولته: نفسها بدون عملة
    expect(await quick(w, 'c', 'chess')).toEqual({ id: c.id, back: true });
  });

  it('من القائمة يتفرج بس، وأوامر المالك مقفلة، وما فيه تغيير لعبة', async () => {
    const w = world();
    const a = await go(w, 'a');
    const s = await w.enter(a.id, 's');
    expect(w.tableData(a.id).spectators.map((m: any) => m.uid)).toEqual(['s']);
    expect(s.ws!.view().ownerName).toBe('');
    for (const m of [{ type: 'changeGame', kind: 'domino' }, { type: 'addBot', seat: 1 }, { type: 'start' }, { type: 'kick', uid: 's' }]) await w.say(a.id, a.ws, m);
    expect(a.ws.sent.filter((m) => m.type === 'error').length).toBe(4);
    expect(w.tableData(a.id).kind).toBe('ludo');
    // المتفرج ما يوافق عن أحد
    await w.say(a.id, s.ws!, { type: 'quickYes' });
    expect(w.tableData(a.id).quick.phase).toBe('wait');
    // المتفرج ضغط اللعب السريع: يجلس في نفس الطاولة
    expect((await quick(w, 's')).id).toBe(a.id);
    expect(humans(w.tableData(a.id))).toEqual(['a', 's']);
    expect(w.tableData(a.id).spectators).toEqual([]);
  });

  const finish = async (w: ReturnType<typeof world>, id: string) => {
    const inst = w.insts.get(id)!;
    const t = w.tableData(id);
    await inst.obj.save({ ...t, ludo: { ...t.ludo, phase: 'over' } });
    await inst.obj.schedule();
    await w.settle();
  };

  it('ما فيه دعوات، ومن يطلع يكمّل عنه روبوت، وإذا ما بقى إلا الروبوتات تنقفل على طول', async () => {
    const w = world();
    const a = await go(w, 'a'); const b = await go(w, 'b');
    expect(await w.insts.get(a.id)!.obj.createInvite('a')).toHaveProperty('error');
    for (const x of [a, b]) await w.say(a.id, x.ws, { type: 'quickYes' });
    expect(w.tableData(a.id).turnLimit).toBe(30);
    await w.say(a.id, a.ws, { type: 'leave' });
    expect(humans(w.tableData(a.id))).toEqual(['b']);
    expect(bots(w.tableData(a.id))).toBe(3);
    // المتفرج ما يبقيها مفتوحة
    await w.insts.get(a.id)!.obj.joinTable({ uid: 's', username: 's' }); await w.enter(a.id, 's');
    await w.say(a.id, b.ws, { type: 'leave' });
    expect(w.tableData(a.id)).toBeFalsy();
    expect((await quick(w, 'a')).id).not.toBe(a.id);
  });

  it('خلصت اللعبة وواحد يبي يعيد والباقين طلعوا: ما تبدأ على طول، ولو طلع هو بعد تنقفل بدون جولة جديدة', async () => {
    const w = world();
    const a = await go(w, 'a'); const b = await go(w, 'b');
    for (const x of [a, b]) await w.say(a.id, x.ws, { type: 'quickYes' });
    await w.insts.get(a.id)!.obj.joinTable({ uid: 's', username: 's' });
    const s = await w.enter(a.id, 's');
    await finish(w, a.id);
    await w.say(a.id, a.ws, { type: 'quickYes' });
    await w.say(a.id, b.ws, { type: 'leave' });
    expect(w.tableData(a.id).quick).toMatchObject({ phase: 'over', hold: true });
    await w.say(a.id, a.ws, { type: 'leave' });
    expect(w.tableData(a.id)).toBeFalsy();
    expect(s.ws!.sent.find((m) => m.type === 'closed')).toMatchObject({ home: true, say: 'انتهى اللعب السريع، غادر كل اللاعبين' });
    // ما طلع: تبدأ له بعد المهلة
    const c = await go(w, 'c'); const d = await go(w, 'd');
    for (const x of [c, d]) await w.say(c.id, x.ws, { type: 'quickYes' });
    await finish(w, c.id);
    await w.say(c.id, c.ws, { type: 'quickYes' });
    await w.say(c.id, d.ws, { type: 'leave' });
    await w.runUntil(Date.now() + 9_000);
    expect(w.tableData(c.id).quick.phase).toBe('play');
    expect(humans(w.tableData(c.id))).toEqual(['c']);
  });

  it('«العب مرة ثانية» بعملة، واللي ما ضغط يصير متفرج، والنسيان يقفل الطاولة', async () => {
    const w = world();
    const a = await go(w, 'a'); const b = await go(w, 'b');
    for (const x of [a, b]) await w.say(a.id, x.ws, { type: 'quickYes' });
    await finish(w, a.id);
    expect(a.ws.view().quick).toMatchObject({ phase: 'over', yes: [] });
    await w.say(a.id, a.ws, { type: 'quickYes' });
    await w.say(a.id, a.ws, { type: 'quickYes' });
    expect(CHARGES).toEqual([['a', 1]]);
    expect(w.tableData(a.id).quick.phase).toBe('over');
    await w.runUntil(Date.now() + 31_000);
    let t = w.tableData(a.id);
    expect(t.quick.phase).toBe('play');
    expect(t.ludo.phase).toBe('roll');
    expect(humans(t)).toEqual(['a']);
    expect(bots(t)).toBe(3);
    expect(t.spectators.map((m: any) => m.uid)).toEqual(['b']);
    await finish(w, a.id);
    await w.runUntil(Date.now() + 121_000);
    expect(w.tableData(a.id)).toBeUndefined();
    // المقفلة تنشال، والضغطة الجديدة طاولة جديدة
    expect((await quick(w, 'a')).id).not.toBe(a.id);
  });
});
