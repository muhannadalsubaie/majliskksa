import { DurableObject } from 'cloudflare:workers';
import type { Env } from './env';
import { type Card, FULL, applyResult, newCard, nextTurn } from './bowling-rules';

/**
 * غرفة البولينج أونلاين (الخادم التجريبي بس): غرفة بكود من 5 حروف، من 2 إلى 4 لاعبين.
 * السيرفر يرتب الأدوار بقوانين البولينج ويتأكد إن اللي يرمي هو صاحب الدور، وينقل رسائل الرمية
 * (throw ثم steer ثم done ثم result) لكل اللاعبين بالترتيب برقم q. كل جوال يعيد الرمية بنفس الفيزياء،
 * ونتيجة الرامي (الدبابيس الواقفة) هي المعتمدة.
 * اللي يتأخر بدوره (أو ينقطع) يرمي عنه السيرفر رمية في القناة (auto) عشان اللعبة ما توقف.
 */

const MAX_PLAYERS = 4;
/** كم واحد يقدر يتفرج */
const MAX_WATCHERS = 12;
/** مهلة الدور: لو ما رمى خلالها يرمي عنه السيرفر */
export const AFK_MS = 70_000;
/** لو انقطع اتصاله: مهلة أقصر */
export const DROPPED_MS = 20_000;
/** الغرفة تنمسح بعد ما تخلص المباراة (أو لو ظلت فاضية) */
const CLEANUP_MS = 15 * 60_000;
/** أقصى عمر لغرفة الانتظار (ما بدأت المباراة) */
const LOBBY_MAX_MS = 60 * 60_000;
/** أقصى انتظار لنتيجة رمية صاحبها متصل (بعدها السيرفر يحسمها) */
export const ROLL_MAX_MS = 3 * 60_000;
/** رمية السيرفر عن الغايب: كورة بطيئة على الطرف (قناة) */
export const AUTO_THROW = { a: 420, g: 4000, w: 400, s: 0 };

export interface Seat { uid: string; name: string; ball: string; on: boolean; left?: boolean; /** مكانه بين المقاعد الأربعة (0..3) */ slot?: number }
/** دعوة صديق لمقعد (يلعب) أو للتفرج: تحجز المقعد لين يدخل أو تنتهي */
export interface RoomInvite { uid: string; name: string; slot: number; watch: boolean; at: number }
export interface Watcher { uid: string; name: string }
/** الدعوة صالحة لعشر دقائق (مثل دعوات الطاولات) */
export const INVITE_TTL_MS = 10 * 60_000;
export interface RoomState {
  code: string;
  phase: 'lobby' | 'playing' | 'over';
  host: number;
  theme: string;
  /** اللاعبين مرتبين بمقاعدهم (هذا ترتيب الأدوار) */
  seats: Seat[];
  invites?: RoomInvite[];
  watchers?: Watcher[];
  cards: Card[];
  turn: number;
  /** الرمية الحالية: idle = ما رمى، rolling = رمى وننتظر النتيجة */
  roll: 'idle' | 'rolling';
  lastK: number;
  /** متى بدأت الرمية الحالية تتدحرج */
  rollAt?: number;
  q: number;
  createdAt: number;
}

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

  /** ينشئ الغرفة بكودها (false لو الكود مستخدم) */
  async init(code: string): Promise<boolean> {
    if (await this.state()) return false;
    this.s = { code, phase: 'lobby', host: 0, theme: 'dark', seats: [], cards: [], turn: 0, roll: 'idle', lastK: 0, q: 0, createdAt: Date.now() };
    await this.save();
    await this.ctx.storage.setAlarm(Date.now() + CLEANUP_MS);
    return true;
  }

  async exists(): Promise<boolean> { return !!(await this.state()); }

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

  private seatOf(uid: string): number { return this.s ? this.s.seats.findIndex((p) => p.uid === uid) : -1; }

  private socketsOf(uid: string): WebSocket[] { return this.ctx.getWebSockets(uid); }

  private sendTo(ws: WebSocket, o: unknown) { try { ws.send(JSON.stringify(o)); } catch { /* انقطع */ } }

  private watcherOf(uid: string): number { return (this.s?.watchers ?? []).findIndex((w) => w.uid === uid); }

  /** الدعوات اللي ما انتهت */
  private liveInvites(): RoomInvite[] {
    const s = this.s!;
    s.invites = (s.invites ?? []).filter((i) => Date.now() - i.at < INVITE_TTL_MS && this.seatOf(i.uid) < 0 && this.watcherOf(i.uid) < 0);
    return s.invites;
  }

  private slotTaken(slot: number, exceptUid = ''): boolean {
    const s = this.s!;
    return s.seats.some((p) => p.slot === slot) || this.liveInvites().some((i) => !i.watch && i.slot === slot && i.uid !== exceptUid);
  }

  /** يرتب اللاعبين بمقاعدهم ويحافظ على صاحب الغرفة */
  private sortSeats() {
    const s = this.s!;
    const hostUid = s.seats[s.host]?.uid;
    s.seats.forEach((p, i) => { if (p.slot === undefined) p.slot = i; });
    s.seats.sort((a, b) => (a.slot ?? 0) - (b.slot ?? 0));
    s.host = Math.max(0, s.seats.findIndex((p) => p.uid === hostUid));
  }

  private lobbyFor(uid: string) {
    const s = this.s!;
    return { t: 'lobby', code: s.code, host: s.host, you: this.seatOf(uid), theme: s.theme, watching: this.watcherOf(uid) >= 0 ? 1 : 0,
      players: s.seats.map((p) => ({ name: p.name, ball: p.ball, on: p.on ? 1 : 0, slot: p.slot ?? 0 })),
      invites: this.liveInvites().map((i) => ({ slot: i.slot, name: i.name, watch: i.watch ? 1 : 0 })),
      watchers: (s.watchers ?? []).map((w) => w.name) };
  }

  /**
   * دعوة صديق (من index.ts بعد ما يتأكد إنهم أصدقاء): يلعب في مقعد فاضي، أو يتفرج.
   * اللي يدعو لازم يكون لاعب في الغرفة.
   */
  async invite(fromUid: string, toUid: string, toName: string, slot: number, watch: boolean): Promise<{ ok: true } | { error: string }> {
    const s = await this.state();
    if (!s || s.phase === 'over') return { error: 'not-found' };
    if (this.seatOf(fromUid) < 0) return { error: 'not-in-room' };
    if (this.seatOf(toUid) >= 0 || this.watcherOf(toUid) >= 0) return { error: 'already-in-room' };
    if (!watch) {
      if (s.phase !== 'lobby') return { error: 'started' };
      if (!Number.isInteger(slot) || slot < 0 || slot >= MAX_PLAYERS || this.slotTaken(slot, toUid)) return { error: 'seat-taken' };
    }
    const invites = this.liveInvites().filter((i) => i.uid !== toUid);
    invites.push({ uid: toUid, name: [...toName].slice(0, 24).join('') || 'لاعب', slot: watch ? -1 : slot, watch, at: Date.now() });
    s.invites = invites;
    await this.save();
    this.broadcastLobby();
    return { ok: true };
  }

  private broadcastLobby() {
    for (const ws of this.ctx.getWebSockets()) {
      const a = ws.deserializeAttachment() as { uid: string } | null;
      if (a) this.sendTo(ws, this.lobbyFor(a.uid));
    }
  }

  private startFor(uid: string) {
    const s = this.s!;
    // المشاهد: you = -1 (كل الرميات تجيه من القناة)
    return { t: 'start', names: s.seats.map((p) => p.name), balls: s.seats.map((p) => p.ball), theme: s.theme, you: this.seatOf(uid), q: 0 };
  }

  /** يرسل للي دخل الحين حالة الغرفة: الانتظار، أو البداية واللي فاته من المباراة */
  private async catchUp(ws: WebSocket, uid: string, since: number) {
    const s = this.s!;
    if (s.phase === 'lobby') { this.broadcastLobby(); return; }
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

  private async armTurnAlarm() {
    const s = this.s!;
    if (s.phase !== 'playing') return;
    const p = s.seats[s.turn];
    // يتدحرج وصاحبه متصل: نعطيه وقت يكمل (لين الحد الأقصى) بدل ما نحسمها عنه
    const wait = !p.on ? DROPPED_MS
      : s.roll === 'rolling' ? Math.max(1000, Math.min(AFK_MS, (s.rollAt ?? 0) + ROLL_MAX_MS - Date.now()))
      : AFK_MS;
    await this.ctx.storage.setAlarm(Date.now() + wait);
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
    let seat = this.seatOf(me.uid);

    if (t === 'hello') {
      const ball = String(m.ball ?? '').replace(/[^a-z_]/g, '').slice(0, 32) || 'black_gold_marble';
      const since = Math.max(0, Number(m.since) || 0);
      if (seat < 0) {
        const inv = this.liveInvites().find((i) => i.uid === me.uid);
        const watch = m.watch === 1 || m.watch === true || inv?.watch === true;
        // مقعده المحجوز بالدعوة، وإلا أول مقعد فاضي
        let slot = inv && !inv.watch && !this.slotTaken(inv.slot, me.uid) ? inv.slot : -1;
        for (let k = 0; slot < 0 && k < MAX_PLAYERS; k++) if (!this.slotTaken(k, me.uid)) slot = k;
        s.invites = (s.invites ?? []).filter((i) => i.uid !== me.uid);
        if (watch || s.phase !== 'lobby' || slot < 0) {
          // يتفرج: مدعو للتفرج، أو المباراة بدأت، أو المقاعد كلها محجوزة
          if (s.phase === 'over') { this.sendTo(ws, { t: 'error', e: 'over' }); ws.close(4000, 'over'); return; }
          s.watchers = s.watchers ?? [];
          if (this.watcherOf(me.uid) < 0) {
            if (s.watchers.length >= MAX_WATCHERS) { this.sendTo(ws, { t: 'error', e: 'full' }); ws.close(4000, 'full'); return; }
            s.watchers.push({ uid: me.uid, name: me.name });
          }
          await this.save();
          await this.catchUp(ws, me.uid, since);
          if (s.phase !== 'lobby') this.broadcastLobby();
          return;
        }
        s.seats.push({ uid: me.uid, name: me.name, ball, on: true, slot });
        this.sortSeats();
        seat = this.seatOf(me.uid);
      } else {
        const p = s.seats[seat];
        const was = p.on;
        p.on = true; p.left = false;
        if (s.phase === 'lobby') p.ball = ball;
        if (!was && s.phase === 'playing') {
          await this.relayConn(seat, true);
          if (s.turn === seat) await this.armTurnAlarm();
        }
      }
      await this.save();
      // المباراة شغالة: نرسل له البداية واللي فاته
      await this.catchUp(ws, me.uid, since);
      return;
    }

    if (seat < 0) {
      // المشاهد: يقدر يطلع بس
      const w = this.watcherOf(me.uid);
      if (t === 'leave' && w >= 0) {
        s.watchers!.splice(w, 1);
        await this.save();
        ws.close(1000, 'left');
        this.broadcastLobby();
      }
      return;
    }

    // صاحب الغرفة يلغي دعوة مقعد
    if (t === 'uninvite' && s.phase === 'lobby' && seat === s.host) {
      const slot = Number(m.slot);
      s.invites = this.liveInvites().filter((i) => i.watch || i.slot !== slot);
      await this.save(); this.broadcastLobby(); return;
    }

    if (t === 'leave') {
      if (s.phase === 'lobby') {
        const hostUid = seat === s.host ? s.seats.find((_, i) => i !== seat)?.uid : s.seats[s.host]?.uid;
        s.seats.splice(seat, 1);
        s.host = Math.max(0, s.seats.findIndex((p) => p.uid === hostUid));
        await this.save();
        ws.close(1000, 'left');
        this.broadcastLobby();
      } else {
        s.seats[seat].on = false; s.seats[seat].left = true;
        await this.save();
        ws.close(1000, 'left');
        if (s.phase === 'playing') { await this.relayConn(seat, false); if (s.turn === seat) await this.armTurnAlarm(); }
      }
      return;
    }

    if (t === 'theme' && s.phase === 'lobby' && seat === s.host) {
      s.theme = cleanTheme(m.theme);
      await this.save(); this.broadcastLobby(); return;
    }

    if (t === 'start' && s.phase === 'lobby') {
      if (seat !== s.host) return;
      if (s.seats.length < 2) { this.sendTo(ws, { t: 'error', e: 'need-two' }); return; }
      s.theme = cleanTheme(m.theme ?? s.theme);
      s.phase = 'playing';
      this.sortSeats();
      s.invites = [];
      s.cards = s.seats.map(() => newCard());
      s.turn = 0; s.roll = 'idle';
      await this.save();
      for (const w of this.ctx.getWebSockets()) {
        const a = w.deserializeAttachment() as { uid: string } | null;
        if (a) this.sendTo(w, this.startFor(a.uid));
      }
      await this.armTurnAlarm();
      return;
    }

    if (s.phase !== 'playing' || seat !== s.turn) return;
    if (t === 'throw') {
      if (s.roll !== 'idle') return;
      const n = (k: string, lo: number, hi: number, d: number) => { const v = Math.round(Number(m[k])); return Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d; };
      s.roll = 'rolling'; s.lastK = 0; s.rollAt = Date.now();
      await this.relay({ t: 'throw', p: seat, a: n('a', -420, 420, 0), g: n('g', -4000, 4000, 0), w: n('w', 0, 1000, 650), s: n('s', -1000, 1000, 0) });
      await this.save();
      await this.armTurnAlarm();
    } else if (t === 'steer') {
      if (s.roll !== 'rolling') return;
      const k = Math.max(0, Math.floor(Number(m.k) || 0));
      const v = Array.isArray(m.v) ? m.v.slice(0, 480).map((x) => Math.max(-100_000, Math.min(100_000, Math.round(Number(x) || 0)))) : [];
      if (!v.length) return;
      s.lastK = Math.max(s.lastK, k + v.length);
      await this.relay({ t: 'steer', p: seat, k, v });
    } else if (t === 'done') {
      if (s.roll !== 'rolling') return;
      await this.relay({ t: 'done', p: seat, n: Math.max(0, Math.min(120 * 60, Math.floor(Number(m.n) || 0))) });
    } else if (t === 'result') {
      if (s.roll !== 'rolling') return;
      await this.finishThrow(seat, Math.floor(Number(m.m)) & FULL);
    }
  }

  private async relayConn(seat: number, on: boolean) {
    await this.relay({ t: 'conn', p: seat, on: on ? 1 : 0, name: this.s!.seats[seat].name });
  }

  private async finishThrow(seat: number, standing: number) {
    const s = this.s!;
    await this.relay({ t: 'result', p: seat, m: standing });
    const { frameOver } = applyResult(s.cards[seat], standing);
    s.roll = 'idle'; s.lastK = 0;
    if (frameOver) {
      const next = nextTurn(s.cards, seat);
      if (next < 0) {
        s.phase = 'over';
        await this.save();
        await this.ctx.storage.setAlarm(Date.now() + CLEANUP_MS);
        return;
      }
      s.turn = next;
    }
    await this.save();
    await this.armTurnAlarm();
  }

  async alarm() {
    const s = await this.state();
    if (!s) return;
    if (s.phase !== 'playing') {
      // انتهت، أو غرفة انتظار ما فيها أحد، أو ظلت تنتظر أكثر من ساعة: نمسحها
      if (s.phase === 'over' || this.ctx.getWebSockets().length === 0 || Date.now() - s.createdAt > LOBBY_MAX_MS) {
        for (const ws of this.ctx.getWebSockets()) { try { ws.close(4000, 'closed'); } catch { /* */ } }
        await this.ctx.storage.deleteAll();
        this.s = null;
      } else await this.ctx.storage.setAlarm(Date.now() + CLEANUP_MS);
      return;
    }
    // ما أحد متصل أبد: نوقف المباراة
    if (s.seats.every((p) => !p.on)) {
      s.phase = 'over'; await this.save();
      await this.ctx.storage.setAlarm(Date.now() + CLEANUP_MS);
      return;
    }
    const seat = s.turn;
    const standing = s.cards[seat].standing;
    // صاحب الرمية متصل وما خلص الوقت الأقصى: ننتظره
    if (s.roll === 'rolling' && s.seats[seat].on && Date.now() < (s.rollAt ?? 0) + ROLL_MAX_MS) {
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
      if (w >= 0) { s.watchers!.splice(w, 1); await this.save(); this.broadcastLobby(); }
      return;
    }
    if (!s.seats[seat].on) return;
    s.seats[seat].on = false;
    await this.save();
    if (s.phase === 'lobby') this.broadcastLobby();
    else if (s.phase === 'playing') {
      await this.relayConn(seat, false);
      if (s.turn === seat) await this.armTurnAlarm();
    }
  }
}

function cleanTheme(x: unknown): string {
  const t = String(x ?? '');
  return ['dark', 'violet', 'desert'].includes(t) ? t : 'dark';
}

