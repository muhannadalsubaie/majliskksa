import { DurableObject } from 'cloudflare:workers';
import type { Env } from './env';
import { type Card, FULL, applyResult, bowlingTotal, knocked, newCard, nextTurn } from './bowling-rules';

/**
 * مباراة بولينج وحدة في طاولة (الخادم التجريبي بس). الطاولة (TableRoom) هي اللي فيها المقاعد والدعوات
 * والمشاهدين والصوت؛ لما يبدأ المالك المباراة تنشئ هذي الغرفة باسم «t:<الطاولة>:<رقم المباراة>».
 * السيرفر يرتب الأدوار بقوانين البولينج ويتأكد إن اللي يرمي هو صاحب الدور، وينقل رسائل الرمية
 * (throw ثم steer ثم done ثم result) لكل الأجهزة بالترتيب برقم q. كل جوال يعيد الرمية بنفس الفيزياء،
 * ونتيجة الرامي (الدبابيس الواقفة) هي المعتمدة.
 * الروبوت: يرمي عنه جوال لاعب متصل (driver) بنفس ذكاء الروبوت في اللعب المحلي، والباقين يشوفون رميته.
 * اللي يتأخر بدوره (أو ينقطع) يرمي عنه السيرفر رمية في القناة (auto) عشان اللعبة ما توقف.
 */

/** كم واحد يقدر يتفرج على المباراة (مشاهدين الطاولة) */
const MAX_WATCHERS = 40;
/** مهلة الدور: لو ما رمى خلالها يرمي عنه السيرفر */
export const AFK_MS = 70_000;
/** لو انقطع اتصاله: مهلة أقصر */
export const DROPPED_MS = 20_000;
/** أول المباراة: وقت يفتح فيه الكل اللعبة */
export const START_GRACE_MS = 60_000;
/** الغرفة تنمسح بعد ما تخلص المباراة */
const CLEANUP_MS = 15 * 60_000;
/** أقصى انتظار لنتيجة رمية صاحبها متصل (بعدها السيرفر يحسمها) */
export const ROLL_MAX_MS = 3 * 60_000;
/** رمية السيرفر عن الغايب: كورة بطيئة على الطرف (قناة) */
export const AUTO_THROW = { a: 420, g: 4000, w: 400, s: 0 };

export interface Seat { uid: string; name: string; ball: string; on: boolean; left?: boolean; bot?: boolean }
export interface Watcher { uid: string; name: string }
export interface MatchPlayer { uid: string; name: string; ball?: string; bot?: boolean }
export interface RoomState {
  tableId: string;
  /** اسم غرفة المباراة في الطاولة */
  room: string;
  no: number;
  phase: 'playing' | 'over';
  theme: string;
  /** اللاعبين بترتيب مقاعد الطاولة (هذا ترتيب الأدوار) */
  seats: Seat[];
  watchers?: Watcher[];
  cards: Card[];
  /** الدبابيس اللي طاحت في كل رمية (لكل لاعب): منها المجموع */
  rolls: number[][];
  turn: number;
  /** الرمية الحالية: idle = ما رمى، rolling = رمى وننتظر النتيجة */
  roll: 'idle' | 'rolling';
  lastK: number;
  /** متى بدأت الرمية الحالية تتدحرج */
  rollAt?: number;
  /** الجهاز (مقعد لاعب متصل) اللي يرمي عن الروبوتات، -1 = ما فيه، -2 = مشاهد (du) */
  driver: number;
  /** صاحب الجهاز اللي يرمي عن الروبوتات (لاعب أو مشاهد): الروبوتات تلعب لحالها والمالك يتفرج */
  du?: string;
  q: number;
  createdAt: number;
}

/** حدث للطاولة: مجموع كل لاعب، وهل خلصت */
export interface BowlingProgress { room: string; no: number; totals: number[]; over: boolean; aborted?: boolean }

export class BowlingRoom extends DurableObject<Env> {
  private s: RoomState | null = null;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
  }

  private async state(): Promise<RoomState | null> {
    if (!this.s) this.s = (await this.ctx.storage.get<RoomState>('s')) ?? null;
    return this.s;
  }
  private async save() { if (this.s) await this.ctx.storage.put('s', this.s); }

  /** الطاولة تبدأ المباراة (مرة وحدة لكل رقم مباراة) */
  async startTable(o: { tableId: string; room: string; no: number; players: MatchPlayer[]; theme: string }): Promise<boolean> {
    if (await this.state()) return false;
    if (o.players.length < 2 || o.players.length > 4) return false;
    const seats: Seat[] = o.players.map((p) => ({
      uid: p.uid, name: [...p.name].slice(0, 24).join('') || 'لاعب', ball: cleanBall(p.ball), on: !!p.bot, ...(p.bot ? { bot: true } : {}),
    }));
    this.s = {
      tableId: o.tableId, room: o.room, no: o.no, phase: 'playing', theme: cleanTheme(o.theme), seats, watchers: [],
      cards: seats.map(() => newCard()), rolls: seats.map(() => []), turn: 0, roll: 'idle', lastK: 0, driver: -1, q: 0, createdAt: Date.now(),
    };
    await this.save();
    await this.armTurnAlarm();
    return true;
  }

  /** الطاولة حطت روبوت مكان لاعب (غادر، أو انتهت مهلته): يكمل الروبوت عنه برمي جهاز ثاني */
  async toBot(uid: string, name: string): Promise<void> {
    const s = await this.state();
    if (!s || s.phase !== 'playing') return;
    const seat = this.seatOf(uid);
    if (seat < 0) return;
    const p = s.seats[seat];
    p.bot = true; p.on = true; p.left = false;
    p.uid = `bot:${uid}`; p.name = [...name].slice(0, 24).join('') || p.name;
    await this.save();
    await this.relay({ t: 'bot', p: seat, name: p.name });
    // كان هو اللي يرمي عن الروبوتات
    if (s.driver === seat) s.driver = -1;
    await this.pickDriver();
    await this.armTurnAlarm();
  }

  /** الطاولة أوقفت المباراة (المالك أوقف اللعبة أو انحذفت الطاولة) */
  async abort(): Promise<void> {
    const s = await this.state();
    if (!s || s.phase === 'over') return;
    s.phase = 'over';
    await this.save();
    await this.relay({ t: 'over', p: 0, aborted: 1 });
    await this.ctx.storage.setAlarm(Date.now() + CLEANUP_MS);
  }

  async fetch(request: Request): Promise<Response> {
    const s = await this.state();
    if (!s) return new Response('not-found', { status: 404 });
    if (request.headers.get('Upgrade') !== 'websocket') return new Response('expected websocket', { status: 426 });
    const uid = request.headers.get('X-Uid') ?? '';
    let name = request.headers.get('X-Name') ?? '';
    try { name = decodeURIComponent(name); } catch { /* اسم قديم بلا ترميز */ }
    name = [...name].slice(0, 24).join('') || 'لاعب';
    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);
    this.ctx.acceptWebSocket(server, [uid]);
    server.serializeAttachment({ uid, name });
    return new Response(null, { status: 101, webSocket: client });
  }

  private seatOf(uid: string): number { return this.s ? this.s.seats.findIndex((p) => !p.bot && p.uid === uid) : -1; }

  private socketsOf(uid: string): WebSocket[] { return this.ctx.getWebSockets(uid); }

  private sendTo(ws: WebSocket, o: unknown) { try { ws.send(JSON.stringify(o)); } catch { /* انقطع */ } }

  private watcherOf(uid: string): number { return (this.s?.watchers ?? []).findIndex((w) => w.uid === uid); }

  private startFor(uid: string) {
    const s = this.s!;
    // المشاهد: you = -1 (كل الرميات تجيه من القناة)
    return {
      t: 'start', names: s.seats.map((p) => p.name), balls: s.seats.map((p) => p.ball), bots: s.seats.map((p) => (p.bot ? 1 : 0)),
      theme: s.theme, you: this.seatOf(uid), uid, driver: s.driver, no: s.no, over: s.phase === 'over' ? 1 : 0, q: 0,
    };
  }

  /** يرسل للي دخل الحين بداية المباراة واللي فاته منها */
  private async catchUp(ws: WebSocket, uid: string, since: number) {
    this.sendTo(ws, this.startFor(uid));
    const log = await this.ctx.storage.list<string>({ prefix: 'l:', start: `l:${String(since + 1).padStart(8, '0')}` });
    for (const text of log.values()) { try { ws.send(text); } catch { return; } }
  }

  /** رسالة لعب: رقم تسلسل، تنحفظ (للي يرجع بعد انقطاع) وتوصل للكل */
  private async relay(msg: Record<string, unknown>) {
    const s = this.s!;
    s.q++;
    const out = { ...msg, q: s.q };
    const text = JSON.stringify(out);
    // الحالة (ومعها q) والسجل في كتابة وحدة: ما يرجع الرقم بعد إعادة تشغيل الغرفة
    await this.ctx.storage.put({ s, [`l:${String(s.q).padStart(8, '0')}`]: text });
    for (const ws of this.ctx.getWebSockets()) { try { ws.send(text); } catch { /* */ } }
  }

  /** مشاهد متصل يقدر يرمي عن الروبوتات (لو ما فيه لاعب متصل) */
  private watching(uid: string | undefined): boolean {
    return !!uid && this.watcherOf(uid) >= 0;
  }

  /**
   * يختار جهاز يرمي عن الروبوتات: يبقى نفسه لو متصل، وإلا أول لاعب متصل،
   * وإلا مشاهد متصل (الروبوتات تلعب لحالها والمالك يتفرج)
   */
  private async pickDriver() {
    const s = this.s!;
    if (s.phase !== 'playing' || !s.seats.some((p) => p.bot)) return;
    const ok = (i: number) => i >= 0 && !s.seats[i].bot && s.seats[i].on;
    if (ok(s.driver)) return;
    const next = s.seats.findIndex((_, i) => ok(i));
    let driver = next, du = next >= 0 ? s.seats[next].uid : '';
    if (next < 0) {
      // ما فيه لاعب متصل: نفس المشاهد لو باقي، وإلا أول مشاهد
      const w = s.driver === -2 && this.watching(s.du) ? s.du! : (s.watchers ?? [])[0]?.uid;
      if (w) { driver = -2; du = w; } else { driver = -1; du = ''; }
    }
    if (driver === s.driver && du === (s.du ?? '')) return;
    s.driver = driver; s.du = du;
    // d = المقعد (القديم يقارنه بمقعده)، u = صاحب الجهاز (الجديد يقارنه بنفسه، والمشاهد كذلك)
    await this.relay({ t: 'driver', p: Math.max(0, next), d: next, u: du });
  }

  /** صاحب الدور حاضر؟ (الروبوت حاضر لو فيه جهاز يرمي عنه) */
  private present(seat: number): boolean {
    const s = this.s!;
    const p = s.seats[seat];
    return p.bot ? s.driver >= 0 || (s.driver === -2 && this.watching(s.du)) : p.on;
  }

  private async armTurnAlarm() {
    const s = this.s!;
    if (s.phase !== 'playing') return;
    const now = Date.now();
    const grace = s.createdAt + START_GRACE_MS;
    // يتدحرج وصاحبه حاضر: نعطيه وقت يكمل (لين الحد الأقصى) بدل ما نحسمها عنه
    const wait = !this.present(s.turn) ? Math.max(DROPPED_MS, grace - now)
      : s.roll === 'rolling' ? Math.max(1000, Math.min(AFK_MS, (s.rollAt ?? 0) + ROLL_MAX_MS - now))
      : AFK_MS;
    await this.ctx.storage.setAlarm(now + wait);
  }

  /** يرسل التقدم للطاولة (المجموع، ونهاية المباراة) */
  private async report(over: boolean, aborted = false) {
    const s = this.s!;
    const p: BowlingProgress = { room: s.room, no: s.no, totals: s.rolls.map(bowlingTotal), over, ...(aborted ? { aborted } : {}) };
    try {
      const tables = this.env.TABLES;
      await tables.get(tables.idFromString(s.tableId)).bowlingProgress(p);
    } catch (e) { console.log('bowling progress failed', String(e)); }
  }

  async webSocketMessage(ws: WebSocket, raw: string | ArrayBuffer) {
    if (typeof raw !== 'string' || raw.length > 16_384) return;
    const s = await this.state();
    if (!s) return;
    const me = ws.deserializeAttachment() as { uid: string; name: string } | null;
    if (!me) return;
    let m: Record<string, unknown>;
    try { m = JSON.parse(raw); } catch { return; }
    const t = String(m.t ?? '');
    const seat = this.seatOf(me.uid);

    if (t === 'hello') {
      const since = Math.max(0, Number(m.since) || 0);
      if (seat < 0) {
        // مشاهد من الطاولة
        s.watchers = s.watchers ?? [];
        if (this.watcherOf(me.uid) < 0) {
          if (s.watchers.length >= MAX_WATCHERS) { this.sendTo(ws, { t: 'error', e: 'full' }); ws.close(4000, 'full'); return; }
          s.watchers.push({ uid: me.uid, name: me.name });
        }
        await this.save();
        await this.catchUp(ws, me.uid, since);
        // الروبوتات لحالها: المشاهد يرمي عنها
        if (s.phase === 'playing' && s.driver === -1) { await this.pickDriver(); await this.armTurnAlarm(); }
        return;
      }
      const p = s.seats[seat];
      const was = p.on;
      p.on = true; p.left = false;
      await this.save();
      // المباراة شغالة: نرسل له البداية واللي فاته
      await this.catchUp(ws, me.uid, since);
      if (!was && s.phase === 'playing') {
        await this.relayConn(seat, true);
        await this.pickDriver();
        await this.armTurnAlarm();
      }
      return;
    }

    if (seat < 0) {
      const w = this.watcherOf(me.uid);
      if (t === 'leave' && w >= 0) {
        s.watchers!.splice(w, 1);
        await this.save();
        ws.close(1000, 'left');
        if (s.du === me.uid) { await this.pickDriver(); await this.armTurnAlarm(); }
        return;
      }
      // المشاهد اللي يرمي عن الروبوتات (ما فيه لاعب متصل)
      if (s.phase === 'playing' && s.driver === -2 && s.du === me.uid && w >= 0 && s.seats[s.turn].bot) await this.play(t, m, s.turn);
      return;
    }

    if (t === 'leave') {
      // يرجع للطاولة: مقعده باقي، والسيرفر يرمي عنه لين يرجع
      s.seats[seat].on = false; s.seats[seat].left = true;
      await this.save();
      ws.close(1000, 'left');
      if (s.phase === 'playing') await this.dropped(seat);
      return;
    }

    if (s.phase !== 'playing') return;
    // يرمي عن نفسه، أو عن الروبوت لو هو الجهاز اللي يرمي عن الروبوتات
    const actor = seat === s.turn ? seat : s.seats[s.turn].bot && seat === s.driver ? s.turn : -1;
    if (actor < 0) return;
    await this.play(t, m, actor);
  }

  /** رسالة رمية من صاحب الدور (أو الجهاز اللي يرمي عن الروبوت) */
  private async play(t: string, m: Record<string, unknown>, actor: number) {
    const s = this.s!;
    if (t === 'throw') {
      if (s.roll !== 'idle') return;
      const n = (k: string, lo: number, hi: number, d: number) => { const v = Math.round(Number(m[k])); return Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d; };
      s.roll = 'rolling'; s.lastK = 0; s.rollAt = Date.now();
      await this.relay({ t: 'throw', p: actor, a: n('a', -420, 420, 0), g: n('g', -4000, 4000, 0), w: n('w', 0, 1000, 650), s: n('s', -1000, 1000, 0) });
      await this.save();
      await this.armTurnAlarm();
    } else if (t === 'steer') {
      if (s.roll !== 'rolling') return;
      const k = Math.max(0, Math.floor(Number(m.k) || 0));
      const v = Array.isArray(m.v) ? m.v.slice(0, 480).map((x) => Math.max(-100_000, Math.min(100_000, Math.round(Number(x) || 0)))) : [];
      if (!v.length) return;
      s.lastK = Math.max(s.lastK, k + v.length);
      await this.relay({ t: 'steer', p: actor, k, v });
    } else if (t === 'done') {
      if (s.roll !== 'rolling') return;
      await this.relay({ t: 'done', p: actor, n: Math.max(0, Math.min(120 * 60, Math.floor(Number(m.n) || 0))) });
    } else if (t === 'result') {
      if (s.roll !== 'rolling') return;
      await this.finishThrow(actor, Math.floor(Number(m.m)) & FULL);
    }
  }

  private async relayConn(seat: number, on: boolean) {
    await this.relay({ t: 'conn', p: seat, on: on ? 1 : 0, name: this.s!.seats[seat].name });
  }

  /** لاعب انقطع أو طلع: نخبر الكل، ونختار جهاز ثاني للروبوتات لو كان هو */
  private async dropped(seat: number) {
    await this.relayConn(seat, false);
    await this.pickDriver();
    await this.armTurnAlarm();
  }

  private async finishThrow(seat: number, standing: number) {
    const s = this.s!;
    await this.relay({ t: 'result', p: seat, m: standing });
    s.rolls[seat].push(knocked(s.cards[seat].standing, standing));
    const { frameOver } = applyResult(s.cards[seat], standing);
    s.roll = 'idle'; s.lastK = 0;
    if (frameOver) {
      const next = nextTurn(s.cards, seat);
      if (next < 0) {
        s.phase = 'over';
        await this.save();
        await this.ctx.storage.setAlarm(Date.now() + CLEANUP_MS);
        await this.report(true);
        return;
      }
      s.turn = next;
    }
    await this.save();
    await this.armTurnAlarm();
    if (frameOver) await this.report(false);
  }

  async alarm() {
    const s = await this.state();
    if (!s) return;
    if (s.phase !== 'playing') {
      for (const ws of this.ctx.getWebSockets()) { try { ws.close(4000, 'closed'); } catch { /* */ } }
      await this.ctx.storage.deleteAll();
      this.s = null;
      return;
    }
    // ما أحد من اللاعبين متصل أبد (بعد وقت البداية): نوقف المباراة وترجع الطاولة للانتظار
    if (s.seats.every((p) => p.bot || !p.on) && !(s.driver === -2 && this.watching(s.du)) && Date.now() >= s.createdAt + START_GRACE_MS) {
      s.phase = 'over'; await this.save();
      await this.relay({ t: 'over', p: 0, aborted: 1 });
      await this.ctx.storage.setAlarm(Date.now() + CLEANUP_MS);
      await this.report(true, true);
      return;
    }
    const seat = s.turn;
    const standing = s.cards[seat].standing;
    // صاحب الرمية حاضر وما خلص الوقت الأقصى: ننتظره
    if (s.roll === 'rolling' && this.present(seat) && Date.now() < (s.rollAt ?? 0) + ROLL_MAX_MS) {
      await this.armTurnAlarm();
      return;
    }
    if (s.roll === 'idle') {
      // تأخر بدوره: نرمي عنه في القناة
      s.roll = 'rolling'; s.rollAt = Date.now();
      await this.relay({ t: 'throw', p: seat, ...AUTO_THROW, auto: 1 });
      await this.relay({ t: 'done', p: seat, n: 0 });
    } else {
      // رمى وانقطع قبل النتيجة: نكمل الرمية بلا توجيه ونعتبرها ما طيحت شي
      await this.relay({ t: 'done', p: seat, n: s.lastK });
    }
    await this.finishThrow(seat, standing);
  }

  async webSocketClose(ws: WebSocket) { await this.gone(ws); }
  async webSocketError(ws: WebSocket) { await this.gone(ws); }

  private async gone(ws: WebSocket) {
    const s = await this.state();
    if (!s) return;
    const me = ws.deserializeAttachment() as { uid: string } | null;
    if (!me) return;
    const seat = this.seatOf(me.uid);
    // عنده اتصال ثاني مفتوح (رجع قبل ما يتسكر القديم)
    if (this.socketsOf(me.uid).some((w) => w !== ws && w.readyState === WebSocket.OPEN)) return;
    if (seat < 0) {
      // مشاهد طلع: يرجع لو اتصل من جديد
      const w = this.watcherOf(me.uid);
      if (w >= 0) { s.watchers!.splice(w, 1); await this.save(); }
      if (s.du === me.uid && s.phase === 'playing') { await this.pickDriver(); await this.armTurnAlarm(); }
      return;
    }
    if (!s.seats[seat].on) return;
    s.seats[seat].on = false;
    await this.save();
    if (s.phase === 'playing') await this.dropped(seat);
  }
}

function cleanTheme(x: unknown): string {
  const t = String(x ?? '');
  return ['dark', 'violet', 'desert'].includes(t) ? t : 'dark';
}

function cleanBall(x: unknown): string {
  return String(x ?? '').replace(/[^a-z_]/g, '').slice(0, 32) || 'black_gold_marble';
}

export { cleanTheme as bowlingTheme };
