import { afterEach, describe, expect, it, vi } from 'vitest';

// غرفة الصوت بدون Cloudflare: تخزين وهمي، وخدمة صوت وهمية ترد مثل الحقيقية (مجرّبة في scripts/voice-repro.mjs)
vi.mock('cloudflare:workers', () => ({ DurableObject: class { ctx: unknown; env: unknown; constructor(ctx: unknown, env: unknown) { this.ctx = ctx; this.env = env; } } }));
const { VoiceRoom } = await import('./voice-room');

type Call = { path: string; body: any };
function setup() {
  const store = new Map<string, unknown>();
  const calls: Call[] = [];
  let n = 0;
  /** متكلمين انقطع مايكهم، وجلسات تنتظر جواب، وجلسات ماتت، وإغلاق معلّق */
  const s = { noTrack: new Set<string>(), waiting: new Set<string>(), dead: new Set<string>(), spare: new Set<string>(), closeHangs: false };
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    const path = String(url).split('/apps/app')[1], body = init.body ? JSON.parse(String(init.body)) : undefined;
    calls.push({ path, body });
    const res = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status });
    if (path === '/sessions/new') return res({ sessionId: `s${++n}`, sessionDescription: { type: 'answer', sdp: 'x' } }, 201);
    const sid = path.split('/')[2];
    if (path.endsWith('/close')) return s.closeHangs ? new Promise<Response>(() => {}) : res({});
    if (s.dead.has(sid)) return res({ errorCode: 'session_error', errorDescription: 'Session appears to be disconnected.' }, 410);
    if (path.endsWith('/renegotiate')) { s.waiting.delete(sid); return res({}); }
    if (body.tracks[0].location === 'local') return res({ sessionDescription: { type: 'answer', sdp: 'x' }, tracks: [{ mid: '1' }] });
    if (s.waiting.has(sid)) { s.dead.add(sid); return res({ errorCode: 'invalid_session_description', errorDescription: 'The current signaling state is expecting a remote answer' }, 406); }
    const none = s.noTrack.has(body.tracks[0].sessionId);
    // المكان الفاضي من محاولة سابقة: الخدمة ما ترسل عرض ثاني
    if (none && s.spare.has(sid)) return res({ requiresImmediateRenegotiation: false, tracks: [{ mid: '', errorCode: 'not_found_track_error' }] });
    if (none) s.spare.add(sid);
    s.waiting.add(sid);
    return res({ requiresImmediateRenegotiation: true, sessionDescription: { type: 'offer', sdp: 'o' }, tracks: [none ? { mid: '', errorCode: 'not_found_track_error' } : { mid: '7' }] });
  });
  const ctx = { storage: {
    get: async (k: string) => store.get(k),
    put: async (k: string | Record<string, unknown>, v?: unknown) => { if (typeof k === 'string') store.set(k, structuredClone(v)); else for (const [a, b] of Object.entries(k)) store.set(a, structuredClone(b)); },
    delete: async (k: string) => store.delete(k), setAlarm: async () => {}, deleteAll: async () => store.clear(),
  }, waitUntil: () => {} };
  const env = { REALTIME_APP_ID: 'app', REALTIME_APP_SECRET: 'k',
    HUBS: { idFromName: (x: string) => x, get: () => ({ voiceUsageSeconds: async () => 0, addVoiceUsage: async () => 0 }) },
    TABLES: { idFromString: (x: string) => x, get: () => ({ voiceChanged: async () => {} }) } };
  const room = new VoiceRoom(ctx as never, env as never);
  const ask = (uid: string, r: Record<string, unknown>) => room.voice('t', uid, r as never, { name: uid, blocked: [] }) as Promise<any>;
  const offer = { type: 'offer', sdp: 'o' }, answer = { type: 'answer', sdp: 'a' };
  const join = async (uid: string) => (await ask(uid, { op: 'session', offer })).sessionId as string;
  const speak = async (uid: string) => { const sessionId = await join(uid); await ask(uid, { op: 'publish', sessionId, offer, mid: '1' }); return sessionId; };
  /** نفس منطق التطبيقات (الآيفون والأندرويد): ما تجاوب على العرض بدون رقم مكان */
  const hear = async (uid: string, sessionId: string, who: string): Promise<boolean> => {
    try {
      const r = await ask(uid, { op: 'pull', sessionId, uid: who });
      if (!r.tracks[0].mid) return false;
      if (r.sessionDescription?.type === 'offer') await ask(uid, { op: 'renegotiate', sessionId, answer });
      return true;
    } catch { return false; }
  };
  return { s, calls, ask, join, speak, hear };
}

afterEach(() => { vi.unstubAllGlobals(); });

describe('غرفة الصوت', () => {
  it('متكلم انقطع مايكه ما يقطع صوت الباقين', async () => {
    const v = setup();
    v.s.noTrack.add(await v.speak('gone'));
    await v.speak('ok');
    const me = await v.join('me');
    expect(await v.hear('me', me, 'gone')).toBe(false);
    expect(await v.hear('me', me, 'ok')).toBe(true);
    // يعيد المحاولة، وبعد الثالثة يكتفي (ما يعيد الاتصال كل شوي بسبب واحد انقطع)
    expect(await v.hear('me', me, 'gone')).toBe(false);
    v.s.noTrack.clear();
    expect(await v.hear('me', me, 'gone')).toBe(true);
  });
  it('المنقطع نهائياً: ثلاث محاولات ثم نكتفي، وإغلاقه ما يروح للخدمة', async () => {
    const v = setup();
    v.s.noTrack.add(await v.speak('gone'));
    const me = await v.join('me');
    expect([await v.hear('me', me, 'gone'), await v.hear('me', me, 'gone'), await v.hear('me', me, 'gone')]).toEqual([false, false, true]);
    v.calls.length = 0;
    await v.ask('me', { op: 'close', sessionId: me, mids: ['none'] });
    expect(v.calls).toEqual([]);
  });
  it('جلسة علقت: الطلب اللي بعدها ينرفض فوراً بدون ما نروح للخدمة', async () => {
    const v = setup();
    await v.speak('a'); await v.speak('b');
    const me = await v.join('me');
    await v.ask('me', { op: 'pull', sessionId: me, uid: 'a' }); // ضاع الجواب
    await expect(v.ask('me', { op: 'pull', sessionId: me, uid: 'b' })).rejects.toThrow();
    v.calls.length = 0;
    await expect(v.ask('me', { op: 'pull', sessionId: me, uid: 'b' })).rejects.toThrow('bad-session');
    expect(v.calls).toEqual([]);
    const again = await v.join('me');
    expect(await v.hear('me', again, 'a')).toBe(true);
  });
  it('الدخول من جديد ما ينتظر إغلاق الجلسة القديمة', async () => {
    const v = setup();
    await v.speak('a');
    const me = await v.join('me');
    expect(await v.hear('me', me, 'a')).toBe(true);
    v.s.closeHangs = true;
    expect(await v.join('me')).not.toBe(me);
    expect(v.calls.some((c) => c.path.endsWith('/close'))).toBe(true);
  });
});
