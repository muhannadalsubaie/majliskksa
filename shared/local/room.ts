// الطاولة بدون نت: نفس قوانين الخادم (TableRoom) تشتغل داخل الجوال، للاعب واحد والباقي روبوتات.
// التطبيق يرسل نفس رسائل الطاولة (JSON)، ويستلم نفس الردود (state / events / error)، فشاشات اللعب نفسها تشتغل.
// ما فيه عملات ولا نقاط ولا صوت ولا دردشة. التطبيق يستدعي tick() عند nextAt() (مواعيد الروبوتات والمؤقتات).
import { parseAction } from '../baloot/parse';
import { IllegalAction } from '../baloot/game';
import { chessDeadline, chessFlag, newChessClock, refreshChessClock, validChessMins } from '../chessClock';
import { lonoDeadline, lonoTick, refreshLonoTimer } from '../lonoTimer';
import { CardsError } from '../cards/types';
import { DominoError } from '../domino/engine';
import { setOpt, optText } from '../gameopts';
import {
  type GameKind, type GameVariant, GAME_NAMES, VARIANTS, applyOther, queueSeven, gameTitle, kindOf, otherActive, parseCards, parseDomino, parseJackaroo, parseLudo,
} from '../games';
import { quickSize } from '../quick';
import { JackarooError } from '../jackaroo/engine';
import { LudoError } from '../ludo/engine';
import { personalize as personalizeLudo } from '../ludo/labels';
import {
  type TableData, TableError, addBot, applyWithEvents, assignSeat, changeGame, daqWalad, DRAW_KINDS, drawAnnouncement, gameOptions, holding, newTable,
  nextAutoStep, runAutoStep, seatBot, seatOf, setGameOptions, stampMatchOptions, startAny, stopGame, vacateSeat, viewFor, validQaidSecs,
} from '../table';
import { refreshClock, timeoutAction, validTurnLimit } from '../turnClock';

const ERRORS: Record<string, string> = {
  'need-four': 'اختر أربعة لاعبين أو أكثر',
  'need-two': 'اختر لاعبين اثنين أو أكثر',
  'game-started': 'اللعبة بدأت بالفعل',
  'seat-taken': 'المقعد محجوز',
  'not-full': 'يجب أن تكتمل المقاعد الأربعة',
  'konkan-teams-seats': 'الكنكان فرق: املأ مقاعد الفريقين (1 إلى 4) بس، وانقل اللي في المقاعد الثانية',
  'bad-count': 'عدد اللاعبين لا يناسب هذه اللعبة',
  'not-a-member': 'هذا الشخص لم يعد في الطاولة',
};

const rngDefault = () => Math.random();
const seatIn = (t: TableData, n: unknown): n is number => typeof n === 'number' && Number.isInteger(n) && n >= 0 && n < t.seats.length;

export interface LocalUser { uid: string; username: string; pro?: boolean }

type Msg = { type?: string; [k: string]: unknown };

// (بدون Object.hasOwn: مكون الويب القديم في بعض جوالات الأندرويد ما يعرفها، فما تفتح ولا طاولة)
const isKind = (k: string) => Object.prototype.hasOwnProperty.call(GAME_NAMES, k);

export class LocalRoom {
  t: TableData;
  private user: LocalUser;
  private out: string[] = [];
  private botAt: number | null = null;
  private botKey = '';
  private now: () => number;
  private rng: () => number;
  /** الطاولة انقفلت (غادرها اللاعب) */
  closed = false;

  constructor(user: LocalUser, kind: GameKind, variant: GameVariant, opts: { quick?: boolean; now?: () => number; rng?: () => number } = {}) {
    this.user = user;
    this.now = opts.now ?? (() => Date.now());
    this.rng = opts.rng ?? rngDefault;
    if (!isKind(kind)) kind = 'baloot';
    const v = (VARIANTS[kind].includes(variant) ? variant : 'classic') as GameVariant;
    this.t = this.stamp(newTable(`local-${this.now()}`, user, true, this.now(), kind, v));
    if (opts.quick) this.quick();
    this.schedule();
  }

  /** اللعب السريع بدون نت: الروبوتات تجلس وتبدأ اللعبة على طول، بدون عداد ولا وقت للدور */
  private quick() {
    let t = this.t;
    for (let i = 0; i < quickSize(kindOf(t)); i++) if (!t.seats[i]) t = seatBot(t, i as never, this.rng);
    this.save(t);
    this.handle({ type: 'start', turnLimit: 0, chessClock: 0 });
  }

  /** كل اللي ينرسل للتطبيق من آخر استدعاء (نصوص JSON بالترتيب) */
  drain(): string[] {
    const o = this.out;
    this.out = [];
    return o;
  }

  /** الحالة الحالية (أول ما تنفتح الطاولة، أو طلب sync) */
  sync() { this.out.push(JSON.stringify({ type: 'state', view: viewFor(this.t, this.user.uid) })); }

  private stamp(t: TableData): TableData { return refreshLonoTimer(refreshChessClock(refreshClock(stampMatchOptions(t))), this.now()); }
  private save(t: TableData) { this.t = this.stamp(t); }

  private broadcast(events: string[], voices?: string[]) {
    const t = this.t;
    const names = t.seats.map((m, i) => m?.username ?? `المقعد ${i + 1}`);
    const mine = t.ludo || t.cards ? events.map((e) => personalizeLudo(e, names, seatOf(t, this.user.uid) ?? -1)) : events;
    if (events.length || voices?.length) this.out.push(JSON.stringify({ type: 'events', events: mine, ...(voices?.length ? { voices } : {}) }));
    this.out.push(JSON.stringify({ type: 'state', view: viewFor(t, this.user.uid) }));
  }

  /** رسالة من التطبيق (نفس رسائل الطاولة على الخادم) */
  message(raw: string) {
    let msg: Msg;
    try { msg = JSON.parse(raw) as Msg; } catch { return; }
    if (!msg || typeof msg !== 'object') return;
    const mid = typeof msg.mid === 'string' ? msg.mid.slice(0, 40) : null;
    if (msg.type === 'sync') { this.sync(); return; }
    if (msg.type === 'chat' || msg.type === 'chatPref' || msg.type === 'caps' || msg.type === 'report' || msg.type === 'ping') return;
    try {
      this.handle(msg);
      if (mid) this.out.push(JSON.stringify({ type: 'ack', mid }));
    } catch (e) {
      const code = (e as Error).message;
      const known = e instanceof IllegalAction || e instanceof DominoError || e instanceof JackarooError || e instanceof LudoError || e instanceof CardsError;
      this.out.push(JSON.stringify({ type: 'error', message: known ? code : ERRORS[code] ?? 'تعذّر تنفيذ الطلب', ...(mid ? { mid } : {}) }));
    }
    this.schedule();
  }

  private handle(msg: Msg) {
    const t = this.t;
    const uid = this.user.uid;
    const rng = this.rng;
    switch (msg.type) {
      case 'action': {
        const seat = seatOf(t, uid);
        if (seat === null || !t.game) throw new Error('not-a-player');
        const action = parseAction(msg.action, seat);
        if (!action) throw new Error('bad-action');
        if ((holding(t, this.now()) || t.sawa || t.pick || t.game.lastHand) && action.type !== 'qaid' && action.type !== 'qaidOpen') break;
        const r = applyWithEvents(t, action, rng, this.now());
        this.save(r.table);
        this.broadcast(r.events, r.voices);
        break;
      }
      case 'domino':
      case 'jackaroo':
      case 'ludo': {
        const seat = seatOf(t, uid);
        if (seat === null || !t[msg.type]) throw new Error('not-a-player');
        const action = msg.type === 'domino' ? parseDomino(msg.action, seat) : msg.type === 'jackaroo' ? parseJackaroo(msg.action, seat) : parseLudo(msg.action, seat);
        if (!action) throw new Error('bad-action');
        if (holding(t, this.now())) {
          const q = msg.type === 'jackaroo' ? queueSeven(t, action) : null;
          if (q) { this.save(q); this.broadcast([]); }
          break;
        }
        const r = applyOther(this.lockCaps(t), action, rng);
        this.save(r.table);
        this.broadcast(r.events);
        break;
      }
      case 'cards': {
        const seat = seatOf(t, uid);
        if (seat === null || !t.cards) throw new Error('not-a-player');
        const move = parseCards(msg.action, seat);
        if (!move) throw new Error('bad-action');
        const r = applyOther(t, move, rng);
        this.save(r.table);
        this.broadcast(r.events);
        break;
      }
      case 'addBot': {
        if (!seatIn(t, msg.seat)) throw new Error('bad-seat');
        const next = addBot(t, msg.seat as never, rng);
        this.save(next);
        this.broadcast([`أُضيف ${next.seats[msg.seat as number]!.username}`]);
        break;
      }
      case 'start': {
        const kind = kindOf(t);
        if (kind === 'baloot' && !t.seats.every(Boolean)) throw new TableError('not-full');
        const chessMins = kind === 'chess' ? (validChessMins(msg.chessClock) ?? 0) : 0;
        const limit = kind === 'chess' ? 0 : validTurnLimit(msg.turnLimit);
        // خيارات الباقة في البلوت: اللاعب لحاله مع روبوتات، فتتفعل لو هو مشترك
        const pro = kind === 'baloot' && this.user.pro === true;
        const pickProject = pro && msg.qaid === true && msg.freeQaid === true && msg.pickProject === true;
        const manualProjects = pro && (msg.manualProjects === true || pickProject);
        const qaid = pro && msg.qaid === true;
        const freeQaid = qaid && msg.freeQaid === true;
        const qaidSecs = validQaidSecs(msg.qaidSecs);
        const sawaOff = pro && msg.sawa === false;
        const autoLastOff = pro && msg.autoLast === false;
        const mySeat = seatOf(t, uid);
        const proSeats = pro && mySeat !== null ? [mySeat] : [];
        const twos = kind === 'trix' && typeof msg.twos === 'boolean' ? { trixTwos: msg.twos } : {};
        const started = startAny({ ...t, ...twos, ...(limit === null ? {} : { turnLimit: limit }), manualProjects, qaid, freeQaid, qaidSecs, pickProject, sawaOff, autoLastOff, proSeats }, rng);
        const { events, voices } = started;
        if (limit) events.push(`وقت كل دور ${limit} ثانية`);
        if (chessMins) events.push(`ساعة الشطرنج: ${chessMins} دقيقة لكل لاعب`);
        if (manualProjects) events.push('إعلان المشاريع يدوي');
        if (qaid) events.push('القيد والقطع مفعّل: اللعب حر، والغلط يتسجّل');
        if (freeQaid) events.push('القيد الحر مفعّل: المسجّل يحدد الورقة بنفسه', `مؤقت التسجيل ${qaidSecs} ثانية`);
        if (pickProject) events.push('تحديد المشروع يدوي: كل لاعب يحدد أوراق مشروعه بنفسه');
        if (sawaOff) events.push('زر سوا مقفل');
        if (autoLastOff) events.push('السحب التلقائي للورقة الأخيرة مقفل');
        const stamped = stampMatchOptions(started.table);
        const { chessClock: _old, ...noClock } = stamped;
        void _old;
        const clock = newChessClock(chessMins, this.now());
        this.save(clock ? { ...noClock, chessClock: clock } : noClock);
        this.broadcast(events, voices);
        break;
      }
      case 'turnLimit': {
        const limit = validTurnLimit(msg.turnLimit);
        if (limit === null || this.user.pro !== true) throw new Error('bad-request');
        const { clock: _c, ...rest } = t;
        void _c;
        this.save({ ...rest, turnLimit: limit } as TableData);
        this.broadcast([limit ? `وقت كل دور ${limit} ثانية` : 'أُوقف مؤقت الدور']);
        break;
      }
      case 'replace': {
        if (!seatIn(t, msg.seat) || typeof msg.uid !== 'string') throw new Error('bad-request');
        const seat = msg.seat as number;
        const before = t.seats[seat];
        if (msg.uid === 'bot') {
          if (before?.isBot) break;
          const next = seatBot(t, seat as never, rng);
          this.save(next);
          const bot = next.seats[seat]!.username;
          this.broadcast([before ? `${bot} جلس مكان ${before.username}` : `أُضيف ${bot}`]);
          break;
        }
        // اللاعب نفسه ينتقل لمقعد ثاني
        if (msg.uid !== uid) throw new Error('not-a-member');
        const next = assignSeat(t, seat as never, uid);
        this.save(next);
        this.broadcast([before ? `${this.user.username} جلس مكان ${before.username}` : `${this.user.username} جلس في المقعد ${seat + 1}`]);
        break;
      }
      case 'vacate': {
        if (!seatIn(t, msg.seat)) throw new Error('bad-request');
        const who = t.seats[msg.seat as number];
        const next = vacateSeat(t, msg.seat as never);
        this.save(next);
        if (who) this.broadcast([who.isBot ? `أُزيل ${who.username}` : `${who.username} أصبح مشاهداً`]);
        break;
      }
      case 'changeGame': {
        const kind = msg.kind as GameKind;
        if (!isKind(kind)) throw new Error('bad-request');
        const variant = (VARIANTS[kind].includes(msg.variant as GameVariant) ? msg.variant : 'classic') as GameVariant;
        this.save(changeGame(t, kind, variant));
        this.broadcast([`غيّرت اللعبة إلى ${gameTitle(kind, variant)}`]);
        break;
      }
      case 'setOptions': {
        if (t.game || otherActive(t)) throw new Error('game-running');
        const next = typeof msg.key === 'string' ? setOpt(t, msg.key, msg.value)
          : setGameOptions(t, { teams: msg.teams as boolean | undefined, complex: msg.complex as boolean | undefined, target: typeof msg.target === 'number' ? msg.target : undefined, level: typeof msg.level === 'number' ? msg.level : undefined });
        if (next === t) break;
        this.save(next);
        this.broadcast([`اللعبة: ${gameTitle(kindOf(next), next.variant)}${optText(next) ? `، ${optText(next)}` : ''}${next.kind === 'domino' && gameOptions(next).target !== gameOptions(t).target ? `، نهاية المباراة: ${gameOptions(next).target}` : ''}`]);
        break;
      }
      case 'stop': {
        this.save(stopGame(t));
        this.broadcast(['أوقفت اللعبة. المقاعد فارغة، واختر من يلعب']);
        break;
      }
      case 'daqWalad': {
        if (!(DRAW_KINDS as readonly string[]).includes(kindOf(t))) throw new Error('bad-request');
        const next = daqWalad(t, [uid], rng);
        this.save(next);
        this.broadcast([drawAnnouncement(next)]);
        break;
      }
      case 'leave': {
        this.closed = true;
        this.out.push(JSON.stringify({ type: 'closed' }));
        break;
      }
      default:
        break;
    }
  }

  /** الدومينو: التطبيق يفهم قفل اللعب (مثل الخادم مع التطبيق الحديث) */
  private lockCaps(t: TableData): TableData {
    return t.domino ? { ...t, domino: { ...t.domino, noLockSeats: [] } } : t;
  }

  private stepKey(step: { kind: string; seat?: number }): string {
    return `${this.t.matchNo}|${step.kind}|${step.seat ?? ''}|${JSON.stringify(viewFor(this.t, '')).length}`;
  }

  /** موعد الروبوت الجاي والمؤقتات */
  private schedule() {
    if (this.closed) { this.botAt = null; return; }
    const t = this.t;
    const now = this.now();
    const step = nextAutoStep(t, this.rng, now);
    const holdUntil = holding(t, now) ? t.hold!.until : 0;
    if (!step) { this.botAt = null; this.botKey = ''; return; }
    const key = this.stepKey(step);
    const fresh = Math.max(now + step.delayMs, holdUntil ? holdUntil + 400 : 0);
    this.botAt = key === this.botKey && this.botAt ? Math.max(this.botAt, holdUntil ? holdUntil + 400 : 0) : fresh;
    this.botKey = key;
  }

  /** متى يحتاج التطبيق يستدعي tick (ملي ثانية، أو null لو ما فيه شي ينتظر) */
  nextAt(): number | null {
    if (this.closed) return null;
    const t = this.t;
    const at = Math.min(t.hold && holding(t, this.now()) ? t.hold.until : Infinity, this.botAt ?? Infinity, t.clock?.deadline ?? Infinity, chessDeadline(t) ?? Infinity, lonoDeadline(t) ?? Infinity);
    return Number.isFinite(at) ? at : null;
  }

  /** وصل الموعد: المهلة تخلص، أو الوقت يخلص، أو الروبوت يلعب */
  tick() {
    if (this.closed) return;
    const now = this.now();
    let cur = this.t;
    if (cur.hold && !holding(cur, now + 50)) {
      const { hold: _h, ...rest } = cur;
      void _h;
      cur = rest;
      this.save(cur);
      this.broadcast([]);
    }
    const lono = lonoTick(cur, now);
    if (lono) {
      this.save(lono);
      this.broadcast([]);
      this.schedule();
      return;
    }
    const flag = chessFlag(cur, now);
    if (flag) {
      this.save(flag.table);
      this.broadcast(flag.events);
      this.schedule();
      return;
    }
    const timeout = timeoutAction(cur, now);
    if (timeout) {
      const seat = cur.clock!.seat;
      const name = cur.seats[seat]?.username ?? 'اللاعب';
      let r: { table: TableData; events: string[]; voices?: string[] };
      try {
        r = timeout.game === 'baloot'
          ? applyWithEvents(cur, timeout.action as Parameters<typeof applyWithEvents>[1], this.rng, now)
          : applyOther(this.lockCaps(cur), timeout.action as Parameters<typeof applyOther>[1], this.rng);
      } catch {
        r = { table: { ...cur, clock: { ...cur.clock!, deadline: Infinity } }, events: [] };
      }
      this.save(r.table);
      this.broadcast(r.events.length ? [`خلص وقت ${name}`, ...r.events] : [], r.voices);
      this.schedule();
      return;
    }
    if (this.botAt !== null && this.botAt <= now + 50) {
      const step = nextAutoStep(cur, this.rng, now);
      this.botAt = null;
      this.botKey = '';
      if (step) {
        const r = runAutoStep(this.lockCaps(cur), step, this.rng);
        this.save(r.table);
        this.broadcast(r.events, r.voices);
      }
    }
    this.schedule();
  }
}

/** للتطبيق (محرك JavaScript في الجوال): طاولة وحدة بس في نفس الوقت */
let room: LocalRoom | null = null;
export const MajliskLocal = {
  /** طاولة جديدة (quick = تبدأ على طول مع الروبوتات): user = {uid, username, pro}، ويرجع الرسائل الأولى */
  create(userJson: string, kind: string, variant: string, quick = false): string {
    const user = JSON.parse(userJson) as LocalUser;
    room = new LocalRoom(user, kind as GameKind, variant as GameVariant, { quick });
    room.sync();
    return JSON.stringify(room.drain());
  },
  message(raw: string): string {
    if (!room) return '[]';
    room.message(raw);
    return JSON.stringify(room.drain());
  },
  tick(): string {
    if (!room) return '[]';
    room.tick();
    return JSON.stringify(room.drain());
  },
  /** ملي ثانية من الحين لين الموعد الجاي، أو -1 */
  nextIn(): number {
    const at = room?.nextAt() ?? null;
    return at === null ? -1 : Math.max(0, at - Date.now());
  },
  close(): void { room = null; },
};
