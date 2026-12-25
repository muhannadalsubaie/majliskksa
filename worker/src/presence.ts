import { DurableObject } from 'cloudflare:workers';
import { configureStaging } from './staging';
import type { Env } from './env';
import { Firestore } from './firestore';
import type { GameKind } from '../../shared/games';
import { type Ban, type BanType, type Seen, active, addBan, banOf, noteSeen, removeBan, spread } from '../../shared/ban';

/**
 * المتصلون في التطبيق كله: غرفة وحدة يتصل فيها كل جوال مفتوح على التطبيق.
 * ترسل للكل عدد المتصلين (يتحدث على طول)، وتعطي قائمة أسمائهم لما أحد يطلبها.
 */

/** التطبيق ينبض كل 15 ثانية: اللي انقطعت نبضته أكثر من هذا ما ينحسب (انقطع نته بلا إغلاق) */
const STALE_MS = 45_000;
/** نجمع التغييرات القريبة في رسالة وحدة (ما نرسل لكل دخول وطلوع لحاله) */
const BATCH_MS = 1_500;
/**
 * فحص دوري للي انقطعوا بصمت (اللي يقفل التطبيق ينحسب فوراً). كل دقيقتين بدل 30 ثانية:
 * الغرفة كانت تصحى طول الوقت وتاخذ ربع مدة التشغيل كلها عشان رقم المتصلين.
 */
const SWEEP_MS = 120_000;
const MAX_LIST = 1000;
/** فحص اللي اتصلوا عن طريق مركزهم (كل نسخ التطبيق): هل باقين متصلين؟ (كل 5 دقايق) */
const HUB_SWEEP_MS = 300_000;

/** watch: فاتح قائمة المتصلين الحين — يوصله اللي دخل واللي طلع بس (onlineDelta) بدل ما يطلب القائمة كاملة */
/** hidden: مشترك أخفى ظهوره — ينحسب في العدد، بس ما يطلع في قائمة المتصلين */
interface Who { uid: string; name: string; at: number; hidden?: boolean; watch?: boolean }

export class Presence extends DurableObject<Env> {
  private lastSent = -1;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    configureStaging(env);
    // النبضة يرد عليها النظام مباشرة دون إيقاظ الغرفة
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
  }

  private live(except?: WebSocket): { ws: WebSocket; who: Who }[] {
    const now = Date.now();
    const out: { ws: WebSocket; who: Who }[] = [];
    for (const ws of this.ctx.getWebSockets()) {
      if (ws === except) continue;
      const who = ws.deserializeAttachment() as Who | null;
      if (!who) continue;
      const beat = this.ctx.getWebSocketAutoResponseTimestamp(ws)?.getTime() ?? who.at;
      if (now - Math.max(beat, who.at) < STALE_MS) out.push({ ws, who });
    }
    return out;
  }

  /**
   * المتصلون عن طريق مركز اللاعب (/me/ws): كل نسخ التطبيق، حتى القديمة اللي ما تتصل بهالغرفة.
   * uid ← الاسم (فاضي لين نحتاجه في القائمة)
   */
  private hubs: Record<string, string> | null = null;
  private async hubMap(): Promise<Record<string, string>> {
    if (!this.hubs) this.hubs = (await this.ctx.storage.get<Record<string, string>>('hubs')) ?? {};
    return this.hubs;
  }
  private async saveHubs() { await this.ctx.storage.put('hubs', this.hubs ?? {}); }

  async hubOnline(uid: string) {
    const m = await this.hubMap();
    if (uid in m) return;
    m[uid] = '';
    await this.saveHubs();
    await this.soon();
  }

  /** أخفى ظهوره أو رجّعه: اتصالاته الحالية تنحسب في العدد، وتطلع في القائمة أو لا */
  async markHidden(uid: string, hidden: boolean) {
    for (const ws of this.ctx.getWebSockets()) {
      const who = ws.deserializeAttachment() as Who | null;
      if (who?.uid === uid) ws.serializeAttachment({ ...who, hidden });
    }
    await this.soon();
  }

  /** غيّر اسمه: القائمة تاخذ الاسم الجديد على طول (كان الاسم القديم يبقى محفوظ ويطلع اسمين مثل بعض) */
  async rename(uid: string, name: string) {
    const m = await this.hubMap();
    if (uid in m) { m[uid] = name; await this.saveHubs(); }
    for (const ws of this.ctx.getWebSockets()) {
      const who = ws.deserializeAttachment() as Who | null;
      if (who?.uid === uid) ws.serializeAttachment({ ...who, name });
    }
  }

  /** الأسماء المحفوظة: تنمسح كل يوم وتنجاب من جديد (احتياط لو تغيّر اسم أحد بطريقة ثانية) */
  async refreshNames() {
    const m = await this.hubMap();
    for (const u of Object.keys(m)) m[u] = '';
    await this.saveHubs();
  }

  async hubOffline(uid: string) {
    const m = await this.hubMap();
    if (!(uid in m)) return;
    delete m[uid];
    await this.saveHubs();
    await this.soon();
  }

  /** عدد اللاعبين المتصلين (اللاعب المفتوح على جهازين ينحسب مرة) */
  private async total(except?: WebSocket): Promise<number> {
    const set = new Set(this.live(except).map((l) => l.who.uid).filter(Boolean));
    for (const u of Object.keys(await this.hubMap())) set.add(u);
    return set.size;
  }

  private async broadcast(except?: WebSocket) {
    const n = await this.total(except);
    this.lastSent = n;
    const msg = JSON.stringify({ type: 'online', count: n });
    for (const { ws } of this.live(except)) { try { ws.send(msg); } catch { /* مغلق */ } }
  }

  private async soon() {
    const cur = await this.ctx.storage.getAlarm();
    const at = Date.now() + BATCH_MS;
    if (cur === null || cur > at) await this.ctx.storage.setAlarm(at);
  }

  /** المتصلون الآن (كل لاعب مرة، واللي بدون اسم ما يطلع) — للقائمة مع طاولة كل واحد */
  async players(): Promise<{ uid: string; username: string }[]> {
    const seen = new Map<string, string>();
    for (const { who } of this.live()) if (who.name && !who.hidden && !seen.has(who.uid)) seen.set(who.uid, who.name);
    // المتصلون بنسخ قديمة: نجيب أسماءهم من ملفاتهم مرة وحدة ونحفظها
    const m = await this.hubMap();
    const missing = Object.keys(m).filter((u) => !seen.has(u) && !m[u]).slice(0, 200);
    if (missing.length) {
      const db = new Firestore(this.env.FIREBASE_PROJECT_ID, this.env.FIREBASE_SERVICE_ACCOUNT);
      await Promise.all(missing.map(async (u) => { try { m[u] = String((await db.get('users', u))?.username ?? ''); } catch { /* بدون اسم */ } }));
      await this.saveHubs();
    }
    for (const [u, name] of Object.entries(m)) if (name && !seen.has(u)) seen.set(u, name);
    return [...seen].slice(0, MAX_LIST).map(([uid, username]) => ({ uid, username }));
  }

  async alarm() {
    // كل 5 دقايق: اللي اتصلوا عن طريق مركزهم، هل باقين متصلين؟ (لو انقطع نتهم بدون إغلاق)
    const lastSweep = (await this.ctx.storage.get<number>('hubSweep')) ?? 0;
    const m = await this.hubMap();
    if (Date.now() - lastSweep >= HUB_SWEEP_MS && Object.keys(m).length) {
      await this.ctx.storage.put('hubSweep', Date.now());
      const gone = (await Promise.all(Object.keys(m).map(async (u) => {
        const on = await this.env.HUBS.get(this.env.HUBS.idFromName(u)).isOnline().catch(() => true);
        return on ? null : u;
      }))).filter((u): u is string => !!u);
      if (gone.length) { for (const u of gone) delete m[u]; await this.saveHubs(); }
    }
    // مرة باليوم: الأسماء المحفوظة تنجاب من جديد
    const namesAt = (await this.ctx.storage.get<number>('namesAt')) ?? 0;
    if (Date.now() - namesAt >= 86_400_000) { await this.ctx.storage.put('namesAt', Date.now()); await this.refreshNames(); }
    const n = await this.total();
    if (n !== this.lastSent) await this.broadcast();
    await this.sendDeltas();
    // انقطعت النبضة عند أحد: نحذف اتصاله
    const alive = new Set(this.live().map((l) => l.ws));
    for (const ws of this.ctx.getWebSockets()) if (!alive.has(ws)) { try { ws.close(4000, 'stale'); } catch { /* مغلق */ } }
    if (this.ctx.getWebSockets().length || Object.keys(m).length) await this.ctx.storage.setAlarm(Date.now() + SWEEP_MS);
  }

  /**
   * قائمة المتصلين للي فاتحينها: آخر نسخة أرسلناها (uid ← الاسم)، ونرسل الفرق بس (اللي دخل واللي طلع)
   * محفوظة عشان لو نامت الغرفة ما يضيع الفرق. ما نحسبها أبداً لو ما فيه أحد فاتح القائمة
   */
  private snap: Record<string, string> | null | undefined;
  private async snapshot(): Promise<Record<string, string> | null> {
    if (this.snap === undefined) this.snap = (await this.ctx.storage.get<Record<string, string>>('listSnap')) ?? null;
    return this.snap;
  }
  private async saveSnap(v: Record<string, string> | null) {
    this.snap = v;
    if (v) await this.ctx.storage.put('listSnap', v); else await this.ctx.storage.delete('listSnap');
  }
  private async current(): Promise<Record<string, string>> {
    return Object.fromEntries((await this.players()).map((p) => [p.uid, p.username]));
  }
  private async sendDeltas() {
    const watchers = this.live().filter((l) => l.who.watch);
    if (!watchers.length) { if (await this.snapshot()) await this.saveSnap(null); return; }
    const prev = await this.snapshot();
    const cur = await this.current();
    if (!prev) { await this.saveSnap(cur); return; }
    const add = Object.keys(cur).filter((u) => !(u in prev)).map((uid) => ({ uid, username: cur[uid] }));
    const remove = Object.keys(prev).filter((u) => !(u in cur));
    if (!add.length && !remove.length) return;
    await this.saveSnap(cur);
    const msg = JSON.stringify({ type: 'onlineDelta', add, remove });
    for (const { ws } of watchers) { try { ws.send(msg); } catch { /* مغلق */ } }
  }

  /** التطبيق يتصل (بعد التحقق من الدخول في الخادم الرئيسي) */
  async fetch(request: Request): Promise<Response> {
    if (request.headers.get('Upgrade') !== 'websocket') return new Response('bad request', { status: 400 });
    const url = new URL(request.url);
    const uid = url.searchParams.get('uid') ?? '';
    const name = url.searchParams.get('name') ?? '';
    const hidden = url.searchParams.get('hidden') === '1';
    const pair = new WebSocketPair();
    this.ctx.acceptWebSocket(pair[1]);
    pair[1].serializeAttachment({ uid, name, at: Date.now(), ...(hidden ? { hidden } : {}) } satisfies Who);
    pair[1].send(JSON.stringify({ type: 'online', count: await this.total() }));
    await this.soon();
    return new Response(null, { status: 101, webSocket: pair[0] });
  }

  /** إعلان المطور: يوصل الحين لكل اللي فاتحين التطبيق (واللي مو فاتحين يجيهم أول ما يفتحون من /me/announce) */
  /** حدث لكل المتصلين بالتطبيق الحين (مثل: بطولة عامة جديدة) */
  async event(e: Record<string, unknown>) {
    const msg = JSON.stringify(e);
    for (const ws of this.ctx.getWebSockets()) { try { ws.send(msg); } catch { /* مغلق */ } }
  }

  async announce(a: { id: number; text: string }) {
    const msg = JSON.stringify({ type: 'announce', id: a.id, text: a.text });
    for (const ws of this.ctx.getWebSockets()) { try { ws.send(msg); } catch { /* مغلق */ } }
  }

  async webSocketMessage(ws: WebSocket, raw: string | ArrayBuffer) {
    if (raw === 'ping') { ws.send('pong'); return; }
    let msg: { type?: string };
    try { msg = JSON.parse(typeof raw === 'string' ? raw : new TextDecoder().decode(raw)); } catch { return; }
    // النسخ القديمة تطلب القائمة من هنا: العدد بس، وأسماء المتصلين ما تطلع لأحد
    // فتح قائمة المتصلين وقفلها: من الحين يوصله الفرق بس (اللي دخل واللي طلع)
    if (msg.type === 'watch' || msg.type === 'unwatch') {
      const who = ws.deserializeAttachment() as Who | null;
      if (!who) return;
      const watch = msg.type === 'watch';
      ws.serializeAttachment({ ...who, watch: watch || undefined });
      if (watch && !(await this.snapshot())) await this.saveSnap(await this.current());
      return;
    }
    if (msg.type === 'list') ws.send(JSON.stringify({ type: 'onlineList', count: await this.total(), players: [] }));
  }

  async webSocketClose(ws: WebSocket) {
    try { ws.close(); } catch { /* مغلق */ }
    await this.soon();
  }

  async webSocketError(ws: WebSocket) {
    await this.webSocketClose(ws);
  }

  // ───── حظر المطوّر (الدردشة، الصوت، القيد): الحظورات وآخر أجهزة كل حساب ─────
  private banList: Ban[] | null = null;
  private async bans(): Promise<Ban[]> {
    if (!this.banList) this.banList = (await this.ctx.storage.get<Ban[]>('bans')) ?? [];
    return this.banList;
  }
  private async saveBans(b: Ban[]) { this.banList = b; await this.ctx.storage.put('bans', b); }

  /** كل ما فتح أحد التطبيق: نحفظ جهازه والـIP، ولو الجهاز أو الـIP محظور ينحظر هالحساب بعد */
  /**
   * دخول جديد: نحفظ جهازه. يرجع true لو هالجوال محظور (أو الحساب نفسه في حظر)، وعندها المركز يتأكد إنه
   * مو حساب المطوّر قبل ما ينضاف للحظر (banSpread)، ولو كان المطوّر ينشال منه (banForget)
   */
  async banSeen(uid: string, device: string, ip: string): Promise<boolean> {
    const prev = await this.ctx.storage.get<Seen>(`seen:${uid}`);
    const next = noteSeen(prev, device, ip);
    if (JSON.stringify(prev) !== JSON.stringify(next)) await this.ctx.storage.put(`seen:${uid}`, next);
    const list = await this.bans();
    if (!list.length) return false;
    const now = Date.now();
    return list.some((b) => active(b, now) && b.uids.includes(uid)) || spread(list, uid, [device], [ip], now).changed;
  }

  /** الجوال محظور: هالحساب ينضاف للحظر */
  async banSpread(uid: string, devices: string[]) {
    const r = spread(await this.bans(), uid, devices, [], Date.now());
    if (r.changed) await this.saveBans(r.bans);
  }

  /** حساب المطوّر ما ينحظر أبداً (لو جرّب الحظر على حساب ثاني في نفس جواله) */
  async banForget(uid: string) {
    const list = await this.bans();
    if (!list.some((b) => b.uids.includes(uid))) return;
    await this.saveBans(list.map((b) => ({ ...b, uids: b.uids.filter((u) => u !== uid) })).filter((b) => b.uids.length));
  }

  async banSet(uid: string, name: string, types: BanType[], days: number) {
    const seen = await this.ctx.storage.get<Seen>(`seen:${uid}`);
    const now = Date.now();
    await this.saveBans(addBan(await this.bans(), uid, name, seen, types, days, now, now.toString(36)));
  }

  /** حذف الحساب: آخر أجهزته تنحذف (لو عليه عقوبة سارية، أجهزته محفوظة داخلها وتبقى لين تخلص) */
  async seenForget(uid: string) { await this.ctx.storage.delete(`seen:${uid}`); }

  async banRemove(uid: string) { await this.saveBans(removeBan(await this.bans(), uid, Date.now())); }

  async banGet(uid: string): Promise<Partial<Record<BanType, number>>> {
    return banOf(await this.bans(), uid, Date.now());
  }

  /** من هالقائمة: مين محظور الحين من نوع معيّن (للمحادثة الصوتية: ما أحد يسمعه) */
  async bannedFrom(type: BanType, uids: string[]): Promise<string[]> {
    const list = await this.bans();
    if (!list.length) return [];
    const now = Date.now();
    return uids.filter((u) => banOf(list, u, now)[type] !== undefined);
  }

  // ───── اللعب السريع (نسخة لحالها اسمها «quick»، ما تصحّي غرفة المتصلين) ─────

  private quickLine: Promise<unknown> = Promise.resolve();

  /** واحد واحد: اثنين يضغطون بنفس اللحظة يجلسون في طاولة وحدة. يرجع رقم الطاولة */
  quickMatch(user: { uid: string; username: string }, kind: GameKind): Promise<{ id: string; back?: boolean }> {
    const run = this.quickLine.then(() => this.quickMatchInner(user, kind));
    this.quickLine = run.catch(() => {});
    return run;
  }

  private async quickMatchInner(user: { uid: string; username: string }, kind: GameKind): Promise<{ id: string; back?: boolean }> {
    const key = `quick:${kind}`;
    const ids = (await this.ctx.storage.get<string[]>(key)) ?? [];
    const keep: string[] = [];
    let found: string | null = null;
    // أول شي طاولة تنتظر لاعبين، وبعدها طاولة فيها روبوت أول اللعبة
    const states = await Promise.all(ids.map(async (id) => ({ id, st: await this.env.TABLES.get(this.env.TABLES.idFromString(id)).quickState(user.uid).catch(() => null) })));
    const mine = states.find((s) => s.st === 'mine');
    if (mine) return { id: mine.id, back: true };
    for (const want of ['wait', 'play'] as const) {
      for (const { id, st } of states) {
        if (!st || found) continue;
        if ((st === 'wait') !== (want === 'wait')) continue;
        if (st === 'busy') continue;
        const r = await this.env.TABLES.get(this.env.TABLES.idFromString(id)).quickJoin(user).catch(() => false);
        if (r) found = id;
      }
    }
    for (const { id, st } of states) if (st) keep.push(id);
    if (!found) {
      const id = this.env.TABLES.newUniqueId();
      await this.env.TABLES.get(id).createQuick(id.toString(), user, kind);
      found = id.toString();
      keep.push(found);
    }
    await this.ctx.storage.put(key, keep.slice(-200));
    return { id: found };
  }
}
