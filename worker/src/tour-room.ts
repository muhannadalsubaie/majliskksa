import { DurableObject } from 'cloudflare:workers';
import type { Env } from './env';
import { configureStaging } from './staging';
import { Firestore } from './firestore';
import { pushTo } from './stats';
import { isPro } from '../../shared/pro';
import { GAME_NAMES } from '../../shared/games';
import {
  type Tour, type TourMatch, OPEN_BEFORE_MS, POSTPONE_BEFORE_MS, POSTPONE_TRIES, answerPostpone, dueMatches, earlyMatches, EARLY_MS, roundKey, setRoundTime, groupName, lockTour, matchLabel,
  recordTourResult, requestPostpone, sideOfUid, standings, registerOpen, unregisterOpen, requestPartner, answerPartner, openCount, TOUR_MIN,
  INSTANT_NEXT_MS, INSTANT_FILL_MS, INSTANT_OPEN_MS, INSTANT_ROOM_MS, INSTANT_START_MS, openBefore, instantCount, instantMin, isBotUid,
  pickInit, pickRequest, pickAnswer, pickCancel, pickDrop, pickFill, pickOpen, pickSingles, filledId,
} from '../../shared/tour';
import type { TourReport, TourTableInfo } from '../../shared/tourTable';
import { publicNote, userNote } from './notes';
import type { Note } from './user-hub';

/**
 * بطولة وحدة (الخادم التجريبي بس). المنظّم يختار الإعدادات والمدعوين، والباقي على السيرفر:
 * الدعوات، القفل والقرعة والجدول، التذكيرات (قبل بيوم وبساعة)، فتح طاولة كل مباراة قبل موعدها
 * بخمس دقايق ودعوة لاعبينها، تسجيل النتائج وتأهيل الفايزين، وأخيراً الكأس والمركز الثاني.
 */

const HOUR = 3600_000;
const DAY = 24 * HOUR;
/** المباراة اللي انفتحت طاولتها وما رجعت نتيجتها (الطاولة ماتت): تنحسب بعد هالمدة */
const STUCK_MS = 6 * HOUR;
/** قبل ما تنفتح طاولة المباراة بدقيقة: اللاعب ينسحب من أي مكان ويدخل غرفة الانتظار */
const CALL_BEFORE_MS = OPEN_BEFORE_MS + 60_000;
/** البطولة تنمسح بعد ما تخلص بشهرين */
const KEEP_MS = 60 * DAY;

/** cup: البطل (الكأس والميدالية الذهبية)، silver: الثاني، bronze: الثالث. second: سجلات قديمة (الثاني بميدالية ذهبية) */
export interface TourAward { t: 'cup' | 'second' | 'silver' | 'bronze'; id: string; name: string; kind: string; at: number; month: string; teams: number; partner?: string }

export class TourRoom extends DurableObject<Env> {
  private tour: Tour | null = null;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    configureStaging(env);
  }

  private async load(): Promise<Tour | null> {
    if (!this.tour) this.tour = (await this.ctx.storage.get<Tour>('tour')) ?? null;
    return this.tour;
  }

  private async save(t0: Tour) {
    const t = (t0.phase === 'done' || t0.phase === 'cancel') && !t0.endedAt ? { ...t0, endedAt: Date.now() } : t0;
    this.tour = t;
    await this.ctx.storage.put('tour', t);
    await this.schedule();
  }

  private hub(uid: string) { return this.env.HUBS.get(this.env.HUBS.idFromName(uid)); }
  private db() { return new Firestore(this.env.FIREBASE_PROJECT_ID, this.env.FIREBASE_SERVICE_ACCOUNT); }

  /** إشعار داخل التطبيق + تنبيه الجوال، وتحديث صفحة البطولة عند الكل */
  private tell(uids: string[], title: string, body: string) {
    for (const u of new Set(uids)) {
      this.ctx.waitUntil(this.hub(u).notify(body).catch(() => {}));
      this.ctx.waitUntil(pushTo(this.env, u, title, body, 'tour').catch(() => {}));
    }
  }

  private changed(t: Tour) {
    const uids = new Set([t.owner.uid, ...t.players.filter((p) => p.st !== 'd').map((p) => p.uid)]);
    for (const u of uids) this.ctx.waitUntil(this.hub(u).sendEvent({ type: 'tour', id: t.id }).catch(() => {}));
  }

  /** اللاعبين (بدون الروبوتات) */
  private everyone(t: Tour) { return t.entrants.flatMap((e) => e.uids).filter((u) => !isBotUid(u)); }

  /**
   * صفحة التنبيهات: البطولة العامة لكل اللي في التطبيق،
   * والشخصية للمشاركين فيها والمنظم وأصدقاء المنظم
   */
  private feed(t: Tour, kind: Note['kind'], text: string) {
    if (t.open) { this.ctx.waitUntil(publicNote(this.env, { kind, text, tourId: t.id }).catch(() => {})); return; }
    this.ctx.waitUntil((async () => {
      const friends = (await this.hub(t.owner.uid).getState().catch(() => null))?.friends.map((f) => f.uid) ?? [];
      const uids = [t.owner.uid, ...t.players.filter((p) => p.st !== 'd').map((p) => p.uid), ...this.everyone(t), ...friends];
      await userNote(this.env, uids, { kind, text, tourId: t.id });
    })().catch(() => {}));
  }
  private entrant(t: Tour, id?: string | null) { return t.entrants.find((e) => e.id === id); }

  // ───── من الخادم الرئيسي ─────

  async create(t0: Tour): Promise<void> {
    const t = t0.spec.pick ? pickInit(t0, Date.now()) : t0;
    await this.save(t);
    if (t.spec.instant) await this.waitRoom(t).catch((e) => console.log('wait room', String(e)));
    const gameName = GAME_NAMES[t.spec.kind] ?? t.spec.kind;
    // البطولة العامة (المطور): الدعوة توصل لكل اللي في التطبيق (تطلع فوق أي شاشة، وتنحفظ في التنبيهات)
    if (t.open) {
      this.ctx.waitUntil(publicNote(this.env, { kind: 'invite', text: `${t.owner.name} فتح التسجيل في بطولة «${t.spec.name}» (${gameName})`, tourId: t.id }).catch(() => {}));
    } else {
      this.ctx.waitUntil(userNote(this.env, t.players.filter((p) => p.uid !== t.owner.uid).map((p) => p.uid),
        { kind: 'invite', text: `${t.owner.name} دعاك لبطولة «${t.spec.name}» (${gameName})`, tourId: t.id }).catch(() => {}));
    }
    for (const p of t.players) {
      if (p.uid === t.owner.uid) continue;
      this.ctx.waitUntil(this.hub(p.uid).sendEvent({ type: 'tourInvite', id: t.id, name: t.spec.name, from: t.owner.name, game: GAME_NAMES[t.spec.kind] ?? t.spec.kind }).catch(() => {}));
    }
    this.tell(t.players.filter((p) => p.uid !== t.owner.uid).map((p) => p.uid), 'دعوة لبطولة 🏆',
      `${t.owner.name} يدعوك لبطولة «${t.spec.name}» في ${GAME_NAMES[t.spec.kind] ?? t.spec.kind}. افتح البطولات ووافق أو ارفض`);
  }

  async get(): Promise<Tour | null> { return this.load(); }

  /** المدعو يوافق أو يرفض */
  async respond(uid: string, ok: boolean): Promise<{ ok: true; wait?: string; pick?: boolean } | { error: string }> {
    const t = await this.load();
    if (!t) return { error: 'not-found' };
    if (t.spec.pick ? !pickOpen(t) : t.phase !== 'invite') return { error: 'tour-locked' };
    const p = t.players.find((x) => x.uid === uid);
    if (!p) return { error: 'not-invited' };
    let next: Tour = { ...t, players: t.players.map((x) => (x.uid === uid ? { ...x, st: ok ? 'a' : 'd' } : x)) };
    if (!ok && t.spec.pick) next = pickDrop(next, uid);
    await this.save(next);
    this.changed(next);
    if (!ok) this.tell([t.owner.uid], 'البطولة', `${p.name} اعتذر عن بطولة «${t.spec.name}»`);
    // الفورية: اللي وافق ينتقل لغرفة الانتظار
    const wait = ok && next.spec.instant ? await this.waitRoom(next).catch(() => undefined) : undefined;
    if (next.spec.pick) return { ok: true, ...(wait ? { wait } : {}), ...(ok ? { pick: true } : {}) };
    // الفورية: أول ما يكتمل العدد تبدأ على طول (ولو ما اكتمل، المنظم يختار بعد ٥ دقايق)
    if (next.spec.instant) { if (ok && instantCount(next) >= (next.spec.seats ?? 4)) await this.lock(); return { ok: true, ...(wait ? { wait } : {}) }; }
    // الكل رد: تنقفل الحين
    if (!next.open && next.players.every((x) => x.st !== 'p')) await this.lock();
    return { ok: true };
  }

  // ───── البطولة العامة (المطور): التسجيل ─────

  async register(uid: string, name: string): Promise<{ ok: true } | { error: string }> {
    const t = await this.load();
    if (!t) return { error: 'not-found' };
    const r = registerOpen(t, uid, name, Date.now());
    if (typeof r === 'string') return { error: r };
    await this.save(r);
    this.waitMembers(r);
    this.changed(r);
    return { ok: true };
  }

  async unregister(uid: string): Promise<{ ok: true } | { error: string }> {
    const t = await this.load();
    if (!t) return { error: 'not-found' };
    const partner = (t.teams ?? []).find((x) => x.includes(uid))?.find((u) => u !== uid);
    const r = unregisterOpen(t, uid, Date.now());
    if (typeof r === 'string') return { error: r };
    await this.save(r);
    this.waitMembers(r);
    this.changed(r);
    const name = t.players.find((p) => p.uid === uid)?.name ?? '';
    if (partner) this.tell([partner], 'البطولة', `${name} ألغى تسجيله في «${t.spec.name}». أنت باقي مسجل لحالك، وتقدر تدعو شريك ثاني`);
    return { ok: true };
  }

  async partner(uid: string, name: string, to: string, toName: string): Promise<{ ok: true } | { error: string }> {
    const t = await this.load();
    if (!t) return { error: 'not-found' };
    const r = requestPartner(t, uid, name, to, toName, Date.now());
    if (typeof r === 'string') return { error: r };
    await this.save(r);
    this.changed(r);
    this.ctx.waitUntil(this.hub(to).addTour(t.id).catch(() => {}));
    this.ctx.waitUntil(this.hub(to).sendEvent({ type: 'tour', id: t.id }).catch(() => {}));
    this.tell([to], 'دعوة شراكة 🏆', `${name} يبغاك شريكه في بطولة «${t.spec.name}». افتح البطولات ووافق أو ارفض`);
    return { ok: true };
  }

  async partnerAnswer(uid: string, from: string, ok: boolean): Promise<{ ok: true } | { error: string }> {
    const t = await this.load();
    if (!t) return { error: 'not-found' };
    const req = (t.teamReqs ?? []).find((x) => x.from === from && x.to === uid);
    const r = answerPartner(t, uid, from, ok, Date.now());
    if (typeof r === 'string') return { error: r };
    await this.save(r);
    this.waitMembers(r);
    this.changed(r);
    if (req) this.tell([from], 'دعوة الشراكة', ok ? `${req.toName} وافق، وتسجلتوا فريق في «${t.spec.name}»` : `${req.toName} اعتذر عن الشراكة في «${t.spec.name}»`);
    if (ok && req) this.tell([uid], 'البطولة', `تسجلت مع ${req.fromName} فريق في «${t.spec.name}»`);
    return { ok: true };
  }

  // ───── الفورية باختيار الشركاء ─────

  /** طلب شراكة: يوصل الثاني إشعار ونافذة (موافق / رفض) */
  async pick(uid: string, to: string): Promise<{ ok: true; team?: boolean } | { error: string }> {
    const t = await this.load();
    if (!t) return { error: 'not-found' };
    const r = pickRequest(t, uid, to, Date.now());
    if (typeof r === 'string') return { error: r };
    const team = (r.teams ?? []).length > (t.teams ?? []).length;
    await this.pickSaved(t, r);
    const me = t.players.find((p) => p.uid === uid)?.name ?? '';
    if (team) this.tell([to, uid], 'صرتوا فريق 🤝', `${me} و${t.players.find((p) => p.uid === to)?.name ?? ''} صاروا فريق في «${t.spec.name}»`);
    else {
      const game = GAME_NAMES[t.spec.kind] ?? t.spec.kind;
      this.ctx.waitUntil(this.hub(to).addTour(t.id).catch(() => {}));
      this.ctx.waitUntil(this.hub(to).sendEvent({ type: 'tourPartner', id: t.id, from: uid, fromName: me, name: t.spec.name, game }).catch(() => {}));
      this.tell([to], 'طلب شراكة 🤝', `${me} يبغاك شريكه في «${t.spec.name}» (${game})`);
    }
    return { ok: true, ...(team ? { team: true } : {}) };
  }

  /** الرد: الموافقة تدخله البطولة وغرفة الانتظار، والرفض يرجّع الطالب يختار غيره */
  async pickAnswer(uid: string, from: string, ok: boolean): Promise<{ ok: true; wait?: string } | { error: string }> {
    const t = await this.load();
    if (!t) return { error: 'not-found' };
    const req = (t.teamReqs ?? []).find((x) => x.from === from && x.to === uid);
    const r = pickAnswer(t, uid, from, ok, Date.now());
    if (typeof r === 'string') return { error: r };
    await this.pickSaved(t, r);
    if (req) {
      if (ok) this.tell([from], 'صرتوا فريق 🤝', `${req.toName} وافق، وصرتوا فريق في «${t.spec.name}»`);
      else {
        this.tell([from], 'رفض الشراكة', `${req.toName} رفض الشراكة في «${t.spec.name}». اختر شريك ثاني`);
        this.ctx.waitUntil(this.hub(from).sendEvent({ type: 'tourPartnerNo', id: t.id, name: req.toName }).catch(() => {}));
      }
      // الطلبات الثانية اللي انلغت لأنهم صاروا فريق: أصحابها يختارون غيرهم
      if (ok) for (const x of (t.teamReqs ?? []).filter((y) => y !== req && [from, uid].some((u) => y.from === u || y.to === u))) {
        const other = [from, uid].includes(x.from) ? x.to : x.from;
        this.tell([other], 'الشراكة', `${[from, uid].includes(x.to) ? x.toName : x.fromName} صار عنده شريك في «${t.spec.name}». اختر غيره`);
      }
    }
    const wait = ok ? await this.waitRoom(r).catch(() => undefined) : undefined;
    return { ok: true, ...(wait ? { wait } : {}) };
  }

  async pickUndo(uid: string): Promise<{ ok: true } | { error: string }> {
    const t = await this.load();
    if (!t) return { error: 'not-found' };
    const r = pickCancel(t, uid);
    if (typeof r === 'string') return { error: r };
    await this.save(r);
    this.changed(r);
    return { ok: true };
  }

  /** بعد أي تغيير في الشركاء: نحفظ، ونحدث الغرفة، ونفتح المباريات اللي اكتملت */
  private async pickSaved(prev: Tour, t: Tour) {
    await this.save(t);
    this.changed(t);
    this.waitMembers(t);
    for (const e of t.entrants) {
      if (!e.uids.length || prev.entrants.find((x) => x.id === e.id)?.uids.length) continue;
      this.feed(t, 'tour', `${e.name} صاروا فريق في «${t.spec.name}»`);
    }
    if (t.phase === 'cancel') return;
    await this.schedule();
  }

  /** غرفة الانتظار: لو ما فيه أو انقفلت (فضت) نفتح وحدة جديدة */
  private async waitRoom(t: Tour): Promise<string | undefined> {
    if (t.phase === 'cancel') return undefined;
    // خلصت: الغرفة تبقى دقيقة، يرجع لها اللي توه خلص مباراته (وما نفتح غيرها)
    if (t.phase === 'done') return t.waitRoom && await this.env.TABLES.get(this.env.TABLES.idFromString(t.waitRoom)).waitAlive().catch(() => false) ? t.waitRoom : undefined;
    // اللي بمواعيد: الغرفة تنفتح أول ما يقفل التسجيل
    if (!t.spec.instant && t.phase !== 'run') return undefined;
    if (t.waitRoom && await this.env.TABLES.get(this.env.TABLES.idFromString(t.waitRoom)).waitAlive().catch(() => false)) {
      // ننتظر تحديث العضوية قبل ما ينتقل (كان ينتقل قبلها ويعلق على «جاري التحميل»)
      await this.env.TABLES.get(this.env.TABLES.idFromString(t.waitRoom)).waitSet(this.waitList(t), this.waitNames(t)).catch(() => {});
      return t.waitRoom;
    }
    const id = this.env.TABLES.newUniqueId();
    const tableId = id.toString();
    await this.env.TABLES.get(id).createWait(tableId, { tourId: t.id, name: t.spec.name, kind: t.spec.kind, members: this.waitList(t), names: this.waitNames(t) });
    const cur = (await this.load()) ?? t;
    await this.save({ ...cur, waitRoom: tableId });
    return tableId;
  }

  /** اللي يدخلون الغرفة: اللي وافقوا بس (والمنظم لو مشارك) */
  private waitList(t: Tour) { return [...new Set([...t.players.filter((p) => p.st === 'a').map((p) => p.uid), ...this.everyone(t)])]; }
  private waitNames(t: Tour): Record<string, string> {
    return Object.fromEntries([...t.players.map((p) => [p.uid, p.name]), ...t.entrants.flatMap((e) => e.uids.map((u, i) => [u, e.names[i]]))].filter(([u, n]) => u && n && !isBotUid(u)));
  }
  /** التطبيق: طاولته انقفلت وهو في بطولة فورية. يرجع لغرفة الانتظار، أو فاضي = البطولة خلصت (للرئيسية) */
  async room(uid: string): Promise<{ table: string | null }> {
    return this.locked(async () => {
      const t = await this.load();
      if (!t || !this.waitList(t).includes(uid)) return { table: null };
      return { table: (await this.waitRoom(t).catch(() => undefined)) ?? null };
    });
  }
  /** النتائج والمنبه واحد ورا الثاني: مباراتين تخلص مع بعض كانت تفتح غرفتين انتظار وتضيع وحدة */
  private chain: Promise<unknown> = Promise.resolve();
  private locked<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.chain.then(fn, fn);
    this.chain = run.catch(() => {});
    return run;
  }
  private waitMembers(t: Tour) {
    if (t.waitRoom) this.ctx.waitUntil(this.env.TABLES.get(this.env.TABLES.idFromString(t.waitRoom)).waitSet(this.waitList(t), this.waitNames(t)).catch(() => {}));
  }
  private waitClose(t: Tour, text: string, afterMs = 1500) {
    if (t.waitRoom) this.ctx.waitUntil(this.env.TABLES.get(this.env.TABLES.idFromString(t.waitRoom)).waitEnd(text, afterMs).catch(() => {}));
  }

  /** المنظّم يلغي قبل البداية (ما تنحسب من بطولات الشهر) */
  /**
   * الفورية وما اكتمل العدد (بعد ٥ دقايق): المنظم يختار
   * bots يكمل الأماكن بروبوتات، draw قرعة (خروج المغلوب: ناس يتأهلون مباشرة)، start يبدأ بالموجودين (الدوري والمجموعات)
   */
  async fill(uid: string, mode: string): Promise<{ ok: true } | { error: string }> {
    const t = await this.load();
    if (!t) return { error: 'not-found' };
    if (t.owner.uid !== uid) return { error: 'not-owner' };
    if (!t.spec.instant || t.spec.pick || t.open || t.phase !== 'invite') return { error: 'tour-locked' };
    if (Date.now() < t.created + INSTANT_FILL_MS) return { error: 'الخيارات تطلع بعد ٥ دقايق من إنشاء البطولة' };
    if (mode === 'bots') {
      if (instantCount(t) < 1) return { error: 'ما فيه أحد وافق للحين' };
      await this.save({ ...t, bots: true });
    } else if (mode === 'draw' || mode === 'start') {
      if (instantCount(t) < instantMin(t)) return { error: t.spec.teamSize === 2 ? 'أقل شي فريقين' : 'أقل شي ٤ لاعبين' };
    } else return { error: 'bad-request' };
    await this.lock();
    return { ok: true };
  }

  /** انلغت قبل أي مباراة: ما تنحسب من بطولات الشهر، والعملات ترجع. يرجع الشهر، أو فاضي لو انحسبت */
  private giveBack(t: Tour): string {
    if (!t.counted || t.matches.some((m) => m.st !== 'wait')) return '';
    const uid = t.owner.uid;
    this.ctx.waitUntil((async () => {
      await this.env.HUBS.get(this.env.HUBS.idFromName(uid)).addTourMade(t.month, -1, t.extra === true);
      if (t.paid) await this.db().adjustCoins(uid, t.paid);
    })().catch((e) => console.log('tour refund', String(e))));
    return t.month;
  }

  async cancel(uid: string): Promise<{ ok: true; month: string } | { error: string }> {
    const t = await this.load();
    if (!t) return { error: 'not-found' };
    if (t.owner.uid !== uid) return { error: 'not-owner' };
    // يقدر يلغيها أي وقت قبل ما تخلص (حتى بعد ما وافق الكل وانقفلت): الطاولات المفتوحة تنقفل بدون نتايج
    if (t.phase !== 'invite' && t.phase !== 'run') return { error: 'tour-locked' };
    const tables = t.matches.filter((m) => (m.st === 'open' || m.st === 'live') && m.table).map((m) => m.table!);
    const next: Tour = { ...t, phase: 'cancel' };
    await this.save(next);
    this.changed(next);
    for (const id of tables) this.ctx.waitUntil(this.env.TABLES.get(this.env.TABLES.idFromString(id)).tourCancel().catch(() => {}));
    this.waitClose(t, 'المنظّم لغى البطولة. الغرفة تنقفل بعد ١٠ ثواني');
    const told = new Set([...t.players.filter((p) => p.st === 'a').map((p) => p.uid), ...this.everyone(t)]);
    told.delete(uid);
    this.tell([...told], 'البطولة', `انلغت بطولة «${t.spec.name}»`);
    return { ok: true, month: this.giveBack(t) };
  }

  async postpone(uid: string, matchId: string, at: number): Promise<{ ok: true } | { error: string }> {
    const t = await this.load();
    const m = t?.matches.find((x) => x.id === matchId);
    if (!t || !m) return { error: 'not-found' };
    const side = sideOfUid(t, m, uid);
    if (!side) return { error: 'not-player' };
    const r = requestPostpone(t, matchId, side, at, Date.now());
    if (typeof r === 'string') return { error: r };
    await this.save(r);
    this.changed(r);
    const mine = this.entrant(t, side === 'a' ? m.a : m.b);
    const other = this.entrant(t, side === 'a' ? m.b : m.a);
    const when = new Date(at + 3 * HOUR).toISOString().slice(5, 16).replace('T', ' ');
    this.tell(other?.uids ?? [], 'طلب تأجيل', `${mine?.name} يطلبون تأجيل مباراتكم في «${t.spec.name}» إلى ${when}. افتح البطولة ووافق أو ارفض`);
    this.tell((mine?.uids ?? []).filter((u) => u !== uid), 'طلب تأجيل', `شريكك طلب تأجيل مباراتكم في «${t.spec.name}» إلى ${when}، ننتظر رد ${other?.name}`);
    return { ok: true };
  }

  async answer(uid: string, matchId: string, ok: boolean): Promise<{ ok: true } | { error: string }> {
    const t = await this.load();
    const m = t?.matches.find((x) => x.id === matchId);
    if (!t || !m) return { error: 'not-found' };
    const side = sideOfUid(t, m, uid);
    if (!side) return { error: 'not-player' };
    const r = answerPostpone(t, matchId, side, ok, Date.now());
    if (typeof r === 'string') return { error: r };
    await this.save(r);
    this.changed(r);
    const uids = [...(this.entrant(t, m.a)?.uids ?? []), ...(this.entrant(t, m.b)?.uids ?? [])];
    const left = POSTPONE_TRIES - (m.posts ?? 1);
    const when = new Date(m.post!.at + 3 * HOUR).toISOString().slice(5, 16).replace('T', ' ');
    this.tell(uids, 'التأجيل', ok
      ? `تأجلت مباراتكم في «${t.spec.name}» إلى ${when}`
      : `انرفض طلب التأجيل في «${t.spec.name}»، المباراة في موعدها${left > 0 ? '. تقدرون تطلبون موعد ثاني مرة وحدة' : ''}`);
    return { ok: true };
  }

  /** الطاولة بدأت اللعب */
  async live(matchId: string, tableId: string): Promise<void> {
    return this.locked(() => this.liveInner(matchId, tableId));
  }
  private async liveInner(matchId: string, tableId: string): Promise<void> {
    const t = await this.load();
    if (!t) return;
    const next: Tour = { ...t, matches: t.matches.map((m) => (m.id === matchId && m.st !== 'done' ? { ...m, st: 'live', table: tableId } : m)) };
    await this.save(next);
    this.changed(next);
  }

  /** نتيجة مباراة من الطاولة */
  async result(matchId: string, r: TourReport): Promise<void> {
    return this.locked(() => this.resultInner(matchId, r));
  }
  private async resultInner(matchId: string, r: TourReport): Promise<void> {
    const t = await this.load();
    const m = t?.matches.find((x) => x.id === matchId);
    if (!t || !m || m.st === 'done' || t.phase !== 'run') return;
    const next = recordTourResult(t, matchId, r);
    await this.save(next);
    this.changed(next);
    const a = this.entrant(t, m.a);
    const b = this.entrant(t, m.b);
    const label = matchLabel(t, m);
    const text = r.win === 'none'
      ? `${label} في «${t.spec.name}»: ${a?.name} و${b?.name}، خسارة للطرفين`
      : `${label} في «${t.spec.name}»: فاز ${(r.win === 'a' ? a : b)?.name}${r.forfeit ? ' بالغياب' : ''}${r.score[0] || r.score[1] ? ` (${r.score[0]}–${r.score[1]})` : ''}`;
    this.tell(this.everyone(t), 'نتيجة البطولة', text);
    this.feed(t, 'result', text);
    // الفورية: الخاسر يتحول لشاشة المتفرجين (صفحة البطولة)، والفايز يتفرج لين تنفتح مباراته الجاية
    // الفورية: الكل يرجع لغرفة الانتظار (والخاسر يقدر يتفرج من هناك)
    {
      const wait = await this.waitRoom(next).catch(() => undefined);
      for (const side of ['a', 'b'] as const) {
        const e = side === 'a' ? a : b;
        const won = r.win === side;
        for (const u of (e?.uids ?? []).filter((x) => !isBotUid(x))) this.ctx.waitUntil(this.hub(u).sendEvent({ type: 'tourWatch', id: t.id, ...(won ? { won: true } : {}), ...(wait ? { table: wait } : {}), ...(!t.spec.instant && m.table ? { from: m.table } : {}) }).catch(() => {}));
      }
    }
    // خروج المغلوب: الفايز تأهل للدور اللي بعده
    const won = r.win === 'a' ? a : r.win === 'b' ? b : null;
    const up = won && m.stage === 'K' && next.matches.find((x) => x.stage === 'K' && x.round > m.round && (x.a === won.id || x.b === won.id));
    if (won && up) this.feed(t, 'qualify', `${won.name} تأهل إلى ${matchLabel(next, up)} في «${t.spec.name}»`);
    if (next.phase === 'done') {
      // الفورية: آخر مباراة خلصت، لاعبينها يشوفون النتيجة شوي ثم للرئيسية (واللي في غرفة الانتظار مع waitEnd)
      if (m.table) this.ctx.waitUntil(this.env.TABLES.get(this.env.TABLES.idFromString(m.table)).tourMoved(8000).catch(() => {}));
      await this.finish(next);
      return;
    }
    // الفورية: المباريات اللي فضى لها طرفينها تنفتح الحين
    // (بعد شوي: يرجعون لغرفة الانتظار أول، وبعدها ينتقلون لطاولتهم)
    if (t.spec.instant) {
      const free = [m.a, m.b];
      const at = Date.now() + INSTANT_ROOM_MS;
      const later: Tour = { ...next, matches: next.matches.map((x) => (x.st === 'wait' && x.a && x.b && (free.includes(x.a) || free.includes(x.b)) ? { ...x, at: Math.max(x.at, at) } : x)) };
      await this.save(later);
      await this.alarmInner();
      return;
    }
    // البداية بدري: لو انعرف طرفين مباراة وموعدها قريب، تنفتح طاولتهم الحين
    let cur = next;
    const now = Date.now();
    for (const em of earlyMatches(cur, now)) {
      try { cur = await this.open(cur, em, true); } catch (e) { console.log('tour early', String(e)); }
    }
    if (cur !== next) { await this.save(cur); this.changed(cur); }
    await this.schedule();
  }

  /** البداية بدري ما اتفقوا عليها: المباراة ترجع لموعدها (تنفتح قبله بخمس دقايق كالعادة) */
  async earlyNo(matchId: string): Promise<void> {
    return this.locked(() => this.earlyNoInner(matchId));
  }
  private async earlyNoInner(matchId: string): Promise<void> {
    const t = await this.load();
    if (!t || t.phase !== 'run') return;
    const next: Tour = { ...t, matches: t.matches.map((m) => (m.id === matchId && m.st === 'open' && m.early ? { ...m, st: 'wait', table: undefined, early: false, noEarly: true } : m)) };
    await this.save(next);
    this.changed(next);
    await this.schedule();
  }

  /** المنظّم يغيّر موعد جولة */
  async roundTime(uid: string, key: string, at: number): Promise<{ ok: true } | { error: string }> {
    const t = await this.load();
    if (!t) return { error: 'not-found' };
    if (t.owner.uid !== uid) return { error: 'not-owner' };
    const next = setRoundTime(t, key, at, Date.now());
    if (typeof next === 'string') return { error: next };
    await this.save(next);
    this.changed(next);
    if (next.phase === 'run') {
      const ms = next.matches.filter((m) => roundKey(next, m) === key && m.st === 'wait' && m.a && m.b);
      const uids = ms.flatMap((m) => [...(this.entrant(next, m.a)?.uids ?? []), ...(this.entrant(next, m.b)?.uids ?? [])]);
      const when = new Date(at + 3 * HOUR).toISOString().slice(5, 16).replace('T', ' ');
      if (ms.length) this.tell(uids, 'تغيّر موعد مباراتك', `${matchLabel(next, ms[0])} في «${t.spec.name}» صار ${when}`);
    }
    await this.schedule();
    return { ok: true };
  }

  /** أول مباراة شغالة الحين (اللي برا البطولة يضغط على صديقه وهو في غرفة الانتظار: يتفرج عليها) */
  async liveTable(): Promise<string | null> {
    return (await this.load())?.matches.find((m) => m.st === 'live' && m.table)?.table ?? null;
  }

  /** وين أتفرج: الطاولة الشغالة للمباراة */
  async tableOf(matchId: string): Promise<string | null> {
    const t = await this.load();
    const m = t?.matches.find((x) => x.id === matchId);
    return m && (m.st === 'open' || m.st === 'live') ? m.table ?? null : null;
  }

  // ───── المنبه ─────

  private async lock() {
    const t = await this.load();
    if (!t || t.phase !== 'invite') return;
    let locked = lockTour(t, Date.now(), Math.random);
    // البطولة العامة: أقل من ٤ فرق تنلغي
    if (t.open && locked.phase === 'run' && locked.entrants.length < TOUR_MIN) locked = { ...t, phase: 'cancel', entrants: [], matches: [] };
    if (locked.phase === 'cancel') {
      await this.save(locked);
      this.changed(locked);
      this.giveBack(t);
      this.waitClose(t, 'انلغت البطولة: ما اكتمل العدد');
      this.tell([t.owner.uid, ...t.players.filter((p) => p.st === 'a').map((p) => p.uid)], 'البطولة', `انلغت بطولة «${t.spec.name}»: ما اكتمل العدد`);
      this.feed(t, 'tour', `انلغت بطولة «${t.spec.name}»: ما اكتمل العدد`);
      return;
    }
    // خيارات المشتركين: تتفعل بس لو كل المشاركين مشتركين
    const pro = t.spec.pro;
    if (pro.manualProjects || pro.qaid || !pro.sawa || !pro.autoLast) {
      const all = await this.allPro(this.everyone(locked)).catch(() => false);
      if (!all) locked = { ...locked, spec: { ...locked.spec, pro: { manualProjects: false, qaid: false, sawa: true, autoLast: true } } };
    }
    await this.save(locked);
    await this.waitRoom(locked).catch((e) => console.log('wait room', String(e)));
    this.changed(locked);
    const first = Math.min(...locked.matches.map((m) => m.at));
    const when = new Date(first + 3 * HOUR).toISOString().slice(5, 16).replace('T', ' ');
    this.tell([...this.everyone(locked), t.owner.uid], 'البطولة جاهزة 🏆', `اكتملت بطولة «${t.spec.name}» (${locked.entrants.length} ${t.spec.teamSize === 2 ? 'فرق' : 'لاعبين'}). ${t.open && t.spec.instant ? 'المباريات تبدأ بعد ٥ دقايق، وقبلها بـ٣ دقايق تدخل غرفة الانتظار تلقائياً' : t.spec.instant ? 'تبدأ بعد ٣ دقايق، وتدخل غرفة الانتظار تلقائياً' : `أول مباراة ${when}`}. الجدول في صفحة البطولة`);
    for (const m of locked.matches.filter((x) => x.a && x.b).sort((x, y) => x.at - y.at).slice(0, 16)) {
      const ea = this.entrant(locked, m.a), eb = this.entrant(locked, m.b);
      if (ea && eb) this.feed(locked, 'match', `${matchLabel(locked, m)} في «${t.spec.name}»: ${ea.name} ضد ${eb.name}، ${whenText(m.at)}`);
    }
    // الفورية: طاولات المباريات تنفتح الحين (بدون انتظار المنبه)، فينتقلون لها على طول
    if (locked.spec.instant && locked.phase === 'run') await this.alarmInner();
  }

  private async allPro(uids: string[]): Promise<boolean> {
    const db = this.db();
    for (const u of uids) if (!isPro((await db.get('users', u))?.proUntil)) return false;
    return true;
  }

  /** يفتح طاولة المباراة ويدعو لاعبينها */
  private async open(t: Tour, m0: TourMatch, early = false): Promise<Tour> {
    // تأخرت الجولة اللي قبلها (ما انعرف الطرفين إلا الحين): الموعد يصير بعد ٥ دقايق من فتح الطاولة،
    // عشان ما ينحسبون غايبين قبل ما يلحقون يدخلون. والبداية بدري: الموعد يبقى نفسه
    const m = { ...m0, at: Math.max(m0.at, Date.now() + (t.spec.instant ? INSTANT_NEXT_MS : OPEN_BEFORE_MS)) };
    const a = this.entrant(t, m.a)!;
    const b = this.entrant(t, m.b)!;
    // روبوت ضد روبوت (الفورية): النتيجة على طول بدون طاولة
    if ([...a.uids, ...b.uids].every(isBotUid)) {
      const win = Math.random() < 0.5 ? 'a' : 'b';
      const next = recordTourResult(t, m.id, { win, score: [0, 0], games: [0, 0] });
      this.feed(t, 'result', `${matchLabel(t, m)} في «${t.spec.name}»: فاز ${(win === 'a' ? a : b).name}`);
      return next;
    }
    const label = matchLabel(t, m);
    // اختيار الشركاء: خيارات المشتركين تتفعل لو كل لاعبين المباراة مشتركين
    let pro = t.spec.pro;
    if (t.spec.pick && (pro.manualProjects || pro.qaid || !pro.sawa || !pro.autoLast)) {
      const all = await this.allPro([...a.uids, ...b.uids].filter((u) => !isBotUid(u))).catch(() => false);
      if (!all) pro = { manualProjects: false, qaid: false, sawa: true, autoLast: true };
    }
    const info: TourTableInfo = {
      tourId: t.id, matchId: m.id, tourName: t.spec.name, label, kind: t.spec.kind, teamSize: t.spec.teamSize,
      complex: t.spec.complex, spanish: t.spec.spanish,
      a: { name: a.name, uids: a.uids, names: a.names }, b: { name: b.name, uids: b.uids, names: b.names },
      members: this.everyone(t), at: m.at, bestOf: m.bestOf, turnLimit: t.spec.turnLimit, pro, watch: 'all',
      voice: !!t.spec.voice, chat: !!t.spec.chat, early, ...(t.spec.gameOpts ? { gameOpts: t.spec.gameOpts } : {}),
      room: true,
      ...(t.spec.instant ? { instant: true, ...(t.open ? { strict: true } : {}) } : {}),
    };
    const id = this.env.TABLES.newUniqueId();
    const tableId = id.toString();
    await this.env.TABLES.get(id).createTour(tableId, info);
    const game = GAME_NAMES[t.spec.kind] ?? t.spec.kind;
    // اللاعب داخل التطبيق ينتقل لمقعده على طول (حتى لو كان في طاولة ثانية)، واللي برا يجيه إشعار ودعوة
    const when = new Date(m.at + 3 * HOUR).toISOString().slice(11, 16);
    const text = t.spec.instant
      ? `${label} في «${t.spec.name}»: ${a.name} ضد ${b.name}. ${m.at - Date.now() > 90_000 ? `تبدأ بعد ${Math.round((m.at - Date.now()) / 60_000)} دقايق` : `تبدأ بعد ${Math.max(1, Math.round((m.at - Date.now()) / 1000))} ثواني`}`
      : early
      ? `${label} في «${t.spec.name}»: ${a.name} ضد ${b.name}. موعدها ${when}، تبون تبدون الحين؟ اضغطوا «جاهز» كلكم`
      : `${label} في «${t.spec.name}»: ${a.name} ضد ${b.name}. الطاولة مفتوحة، ادخل واضغط «جاهز»`;
    for (const u of [...a.uids, ...b.uids]) {
      this.ctx.waitUntil(this.hub(u).pushInvite({ tableId, code: '', fromUid: t.owner.uid, fromName: t.spec.name, at: Date.now(), game, tour: true }).catch(() => {}));
      this.ctx.waitUntil(this.hub(u).sendEvent({ type: 'tourSeat', tableId, id: t.id, text, ...(early ? { early: true } : {}) }, early ? 0 : m.at + 60_000).catch(() => {}));
    }
    this.tell([...a.uids, ...b.uids], early ? 'مباراتكم جاهزة الحين 🏆' : t.spec.instant ? 'مباراتك الحين 🏆' : 'مباراتك بعد ٥ دقايق ⏰', text);
    this.feed(t, 'match', `${label} في «${t.spec.name}»: ${a.name} ضد ${b.name}، ${whenText(m.at)}`);
    // الطاولات القديمة اللي ينتظرون فيها تنقفل (انتقلوا للجديدة)
    const prev = new Set([m.sa, m.sb].flatMap((src) => (src && 'w' in src ? [src.w] : [])));
    for (const x of t.matches) {
      if (x.st === 'done' && x.table && prev.has(x.id)) {
        this.ctx.waitUntil(this.env.TABLES.get(this.env.TABLES.idFromString(x.table)).tourMoved().catch(() => {}));
      }
    }
    return { ...t, matches: t.matches.map((x) => (x.id === m.id ? { ...x, at: m.at, st: 'open', table: tableId, early } : x)) };
  }

  private remind(t: Tour, now: number): Tour {
    if (t.spec.instant) return t;
    let out = t;
    for (const m of t.matches) {
      if (m.st !== 'wait' || !m.a || !m.b) continue;
      const left = m.at - now;
      const rem = m.rem ?? '';
      const key = left <= HOUR ? 'h' : left <= DAY ? 'd' : '';
      if (!key || rem.includes(key)) continue;
      const uids = [...(this.entrant(t, m.a)?.uids ?? []), ...(this.entrant(t, m.b)?.uids ?? [])];
      const vs = `${this.entrant(t, m.a)?.name} ضد ${this.entrant(t, m.b)?.name}`;
      this.tell(uids, 'تذكير بالبطولة', `${matchLabel(t, m)} في «${t.spec.name}» ${key === 'h' ? 'بعد ساعة' : 'بكرة'}: ${vs}`);
      // التذكير بساعة يغني عن تذكير اليوم (لو تأخر القفل)
      out = { ...out, matches: out.matches.map((x) => (x.id === m.id ? { ...x, rem: `${key === 'h' ? 'dh' : 'd'}${rem.replace(/[dh]/g, '')}` } : x)) };
    }
    return out;
  }

  /**
   * البطولة اللي بمواعيد: قرب موعد المباراة. اللاعب ينسحب من أي طاولة أو صفحة لغرفة الانتظار،
   * ولو طاولته انفتحت بدري وما دخلها (كان يلعب في مكان ثاني) ينتقل لها في موعدها
   */
  private async call(t0: Tour, now: number): Promise<Tour> {
    let t = t0;
    if (t.spec.instant) return this.callInstant(t, now);
    for (const m of t0.matches) {
      if (!m.a || !m.b || now < m.at - CALL_BEFORE_MS || now >= m.at) continue;
      const rem = m.rem ?? '';
      const uids = [...(this.entrant(t, m.a)?.uids ?? []), ...(this.entrant(t, m.b)?.uids ?? [])].filter((u) => !isBotUid(u));
      const text = `${matchLabel(t, m)} في «${t.spec.name}» قربت`;
      let mark = '';
      if (m.st === 'open' && m.table && now >= m.at - OPEN_BEFORE_MS) {
        if (!m.early || rem.includes('s')) continue;
        mark = 's';
        for (const u of uids) this.ctx.waitUntil(this.hub(u).sendEvent({ type: 'tourSeat', tableId: m.table, id: t.id, text }, m.at + 60_000).catch(() => {}));
      } else if (!rem.includes('r') && (m.st === 'wait' || m.st === 'open') && now < m.at - OPEN_BEFORE_MS) {
        const table = await this.waitRoom(t).catch(() => undefined);
        if (!table) continue;
        t = { ...t, waitRoom: table };
        mark = 'r';
        for (const u of uids) this.ctx.waitUntil(this.hub(u).sendEvent({ type: 'tourCall', id: t.id, table, text: `${text}. انتقلت لغرفة الانتظار` }, m.at - OPEN_BEFORE_MS).catch(() => {}));
      }
      if (mark) t = { ...t, matches: t.matches.map((x) => (x.id === m.id ? { ...x, rem: `${x.rem ?? ''}${mark}` } : x)) };
    }
    return t;
  }

  /** الفورية: قبل أول مباراة لكل واحد بـ٣ دقايق ينسحب من أي مكان لغرفة الانتظار (بعدها يرجع لها بعد كل مباراة) */
  private async callInstant(t0: Tour, now: number): Promise<Tour> {
    const near = t0.matches.filter((m) => m.st === 'wait' && m.a && m.b && !m.rem?.includes('r') && now >= m.at - INSTANT_START_MS && now < m.at - INSTANT_OPEN_MS
      && this.entrant(t0, m.a)?.uids.length && this.entrant(t0, m.b)?.uids.length);
    if (!near.length) return t0;
    const table = await this.waitRoom(t0).catch(() => undefined);
    if (!table) return t0;
    // اللي لعب أو انسحب قبل: يعرف طريقه
    const seen = new Set(t0.matches.filter((m) => m.rem?.includes('r') || (m.st !== 'wait' && !m.bye)).flatMap((m) => [m.a, m.b]));
    for (const m of near) for (const id of [m.a, m.b]) {
      if (seen.has(id)) continue;
      seen.add(id);
      const mins = Math.round((m.at - now) / 60_000);
      const text = `مباراتك الأولى في «${t0.spec.name}» ${mins > 2 ? `بعد ${mins} دقايق` : 'قربت'}. أنت في غرفة الانتظار`;
      for (const u of this.entrant(t0, id)!.uids.filter((x) => !isBotUid(x))) this.ctx.waitUntil(this.hub(u).sendEvent({ type: 'tourCall', id: t0.id, table, text }, m.at - INSTANT_OPEN_MS).catch(() => {}));
    }
    const ids = new Set(near.map((m) => m.id));
    return { ...t0, waitRoom: table, matches: t0.matches.map((m) => (ids.has(m.id) ? { ...m, rem: `${m.rem ?? ''}r` } : m)) };
  }

  async alarm(): Promise<void> {
    return this.locked(() => this.alarmInner());
  }
  private async alarmInner(): Promise<void> {
    let t = await this.load();
    if (!t) return;
    const now = Date.now();
    if ((t.phase === 'done' || t.phase === 'cancel') && now - t.created > KEEP_MS) { await this.ctx.storage.deleteAll(); this.tour = null; return; }
    // الفورية: بعد ٥ دقايق وما اكتمل العدد تطلع الخيارات للمنظم، وبعد ١٥ دقيقة تنلغي
    // البطولة العامة: التسجيل انفتح في موعده (إشعار داخل التطبيق للكل)
    if (t.phase === 'invite' && t.open?.openAt && now >= t.open.openAt && !(await this.ctx.storage.get<boolean>('openTold'))) {
      await this.ctx.storage.put('openTold', true);
      const gameName = GAME_NAMES[t.spec.kind] ?? t.spec.kind;
      this.ctx.waitUntil(publicNote(this.env, { kind: 'invite', text: `انفتح التسجيل في بطولة «${t.spec.name}» (${gameName})`, tourId: t.id }).catch(() => {}));
      this.changed(t);
    }
    if (t.phase === 'invite' && t.spec.instant && !t.open) {
      if (now >= t.inviteBy) {
        const next: Tour = { ...t, phase: 'cancel' };
        await this.save(next);
        this.changed(next);
        this.giveBack(t);
        this.waitClose(t, 'انلغت البطولة: ما اكتمل العدد');
        this.tell([t.owner.uid, ...t.players.filter((p) => p.st === 'a').map((p) => p.uid)], 'البطولة', `انلغت بطولة «${t.spec.name}»: ما اكتمل العدد`);
        this.feed(t, 'tour', `انلغت بطولة «${t.spec.name}»: ما اكتمل العدد`);
        return;
      }
      if (now >= t.created + INSTANT_FILL_MS && !(await this.ctx.storage.get<boolean>('fillTold'))) {
        await this.ctx.storage.put('fillTold', true);
        this.tell([t.owner.uid], 'البطولة ما اكتملت', `بطولة «${t.spec.name}» ما اكتمل عددها. افتحها واختر: تكمل بروبوتات، أو قرعة، أو تلغيها`);
        this.changed(t);
      }
      await this.schedule();
      return;
    }
    // اختيار الشركاء: بعد ٥ دقايق الباقين قرعة أو روبوت (وما وافق أحد: تنلغي)
    if (pickOpen(t) && now >= t.created + INSTANT_FILL_MS) {
      const prev = t;
      t = pickFill(t, now, Math.random);
      if (t.phase === 'cancel') {
        await this.save(t);
        this.changed(t);
        this.giveBack(t);
        this.waitClose(t, 'انلغت البطولة: ما وافق أحد');
        this.tell([t.owner.uid], 'البطولة', `انلغت بطولة «${t.spec.name}»: ما وافق أحد`);
        return;
      }
      this.waitMembers(t);
      const paired = t.entrants.filter((e) => e.uids.some((u) => !isBotUid(u)) && !prev.entrants.find((x) => x.id === e.id)?.uids.length);
      for (const e of paired) this.tell(e.uids.filter((u) => !isBotUid(u)), 'البطولة', `انتهى وقت اختيار الشركاء: فريقك ${e.name}`);
    }
    if (t.phase === 'invite' && now >= t.inviteBy) { await this.lock(); t = await this.load(); if (!t) return; }
    if (t.phase !== 'run') { await this.schedule(); return; }
    t = this.remind(t, now);
    t = await this.call(t, now);
    for (const m of dueMatches(t, now)) {
      try { t = await this.open(t, m); } catch (e) { console.log('tour open', String(e)); }
    }
    for (const m of earlyMatches(t, now)) {
      try { t = await this.open(t, m, true); } catch (e) { console.log('tour early', String(e)); }
    }
    // طاولة ماتت بدون نتيجة: تنحسب حسب ما فيه (خسارة للطرفين)
    for (const m of t.matches) {
      if ((m.st === 'open' || m.st === 'live') && now > m.at + STUCK_MS) t = recordTourResult(t, m.id, { win: 'none', score: [0, 0], games: [0, 0], forfeit: true });
    }
    await this.save(t);
    this.changed(t);
    if (t.phase === 'done') await this.finish(t);
  }

  private async schedule() {
    const t = this.tour;
    if (!t) return;
    const now = Date.now();
    let at = Infinity;
    if (t.phase === 'invite') {
      at = t.spec.instant && !t.open && now < t.created + INSTANT_FILL_MS ? t.created + INSTANT_FILL_MS : t.inviteBy;
      if (t.open?.openAt && t.open.openAt > now) at = Math.min(at, t.open.openAt);
    }
    else if (t.phase === 'run') {
      if (pickOpen(t)) at = t.created + INSTANT_FILL_MS;
      for (const m of t.matches) {
        if (m.st === 'wait' && m.a && m.b && filledId(t, m.a) && filledId(t, m.b)) {
          at = Math.min(at, m.at - openBefore(t));
          if (t.spec.instant) { if (!m.rem?.includes('r') && now < m.at - INSTANT_START_MS) at = Math.min(at, m.at - INSTANT_START_MS); else if (!m.rem?.includes('r') && now < m.at - INSTANT_OPEN_MS) at = now; continue; }
          if (!m.noEarly && m.at - EARLY_MS > now) at = Math.min(at, m.at - EARLY_MS);
          const rem = m.rem ?? '';
          if (!rem.includes('r') && now < m.at - OPEN_BEFORE_MS) at = Math.min(at, m.at - CALL_BEFORE_MS);
          if (!rem.includes('d')) at = Math.min(at, m.at - DAY);
          if (!rem.includes('h')) at = Math.min(at, m.at - HOUR);
        }
        // انفتحت بدري: نناديهم قبل الموعد
        if (m.st === 'open' && m.early && !t.spec.instant && now < m.at) {
          const rem = m.rem ?? '';
          if (!rem.includes('r') && now < m.at - OPEN_BEFORE_MS) at = Math.min(at, m.at - CALL_BEFORE_MS);
          if (!rem.includes('s')) at = Math.min(at, m.at - OPEN_BEFORE_MS);
        }
        if (m.st === 'open' || m.st === 'live') at = Math.min(at, m.at + STUCK_MS + 60_000);
      }
    } else at = t.created + KEEP_MS + DAY;
    if (at === Infinity) return;
    await this.ctx.storage.setAlarm(Math.max(now + 1000, at));
  }

  /** البطل (الكأس والميدالية الذهبية) والثاني (الفضية) والثالث (البرونزية): في الملف الشخصي، وإشعار للكل */
  private async finish(t: Tour) {
    if (await this.ctx.storage.get<boolean>('awarded')) return;
    await this.ctx.storage.put('awarded', true);
    // تبقى دقيقة: يشوفون البطل ويقدرون يطلعون، وبعدها للشاشة الرئيسية
    this.waitClose(t, `انتهت البطولة${this.entrant(t, t.champ) ? `، البطل ${this.entrant(t, t.champ)!.name} 🏆` : ''}. ترجع للشاشة الرئيسية بعد دقيقة`, 65_000);
    const champ = this.entrant(t, t.champ);
    const second = this.entrant(t, t.second);
    const third = this.entrant(t, t.third);
    const now = Date.now();
    const base = { id: t.id, name: t.spec.name, kind: t.spec.kind, at: now, month: t.month, teams: t.entrants.length };
    const give = (e: typeof champ, kind: TourAward['t']) => {
      if (!e) return;
      e.uids.forEach((u, i) => {
        if (isBotUid(u)) return;
        const partner = e.names.filter((_, j) => j !== i)[0];
        this.ctx.waitUntil(this.hub(u).addTrophy({ ...base, t: kind, ...(partner ? { partner } : {}) }).catch(() => {}));
      });
    };
    give(champ, 'cup');
    give(second, 'silver');
    give(third, 'bronze');
    if (champ) this.feed(t, 'champ', champ.uids.every(isBotUid)
      ? `${champ.name} فاز ببطولة «${t.spec.name}»، وما تنحسب كأس لأحد`
      : `${champ.name} فاز ببطولة «${t.spec.name}» 🏆${second ? `، والمركز الثاني ${second.name}` : ''}${third ? `، والثالث ${third.name}` : ''}`);
    if (champ) this.tell(champ.uids, 'مبروك! بطل البطولة 🏆', `فزت ببطولة «${t.spec.name}»، والكأس والميدالية الذهبية انضافوا لملفك`);
    if (second) this.tell(second.uids, 'مبروك! المركز الثاني 🥈', `أخذت المركز الثاني في بطولة «${t.spec.name}» وميداليتها الفضية`);
    if (third) this.tell(third.uids, 'مبروك! المركز الثالث 🥉', `أخذت المركز الثالث في بطولة «${t.spec.name}» وميداليتها البرونزية`);
    const top = [champ, second, third].flatMap((e) => e?.uids ?? []);
    if (champ) this.tell([...this.everyone(t), t.owner.uid].filter((u) => !top.includes(u)), 'انتهت البطولة', `${champ.name} بطل «${t.spec.name}» 🏆`);
  }
}

/** يقدر يطلب تأجيل الحين؟ (للزر في صفحة البطولة) */
function canPostpone(t: Tour, m: TourMatch, uid: string, now: number): boolean {
  const side = sideOfUid(t, m, uid);
  if (!side || !t.spec.postpone || m.st !== 'wait' || !m.a || !m.b || m.postponed || m.post) return false;
  if ((m.posts ?? 0) >= POSTPONE_TRIES || now > m.at - POSTPONE_BEFORE_MS) return false;
  return !t.postUsed?.includes(side === 'a' ? m.a : m.b);
}

/** ملخص البطولة للتطبيق (الجدول والترتيب ومبارياتي) */
export function tourPublic(t: Tour, uid: string, now = Date.now()) {
  const name = (id?: string | null) => (id ? t.entrants.find((e) => e.id === id)?.name ?? '' : id === null ? 'تأهل مباشر' : '');
  const mine = (m: TourMatch) => !!sideOfUid(t, m, uid);
  const groups = t.groups?.map((ids, g) => ({ name: groupName(g), rows: standings(ids, t.matches.filter((m) => (m.stage === 'G' || m.stage === 'X') && m.group === g)).map((r) => ({ ...r, name: name(r.id), form: form(r.id) })) }));
  const isLeague = t.matches.length > 0 && t.matches.every((m) => m.stage === 'L' || m.stage === 'X');
  const league = isLeague
    ? standings(t.entrants.map((e) => e.id), t.matches).map((r) => ({ ...r, name: name(r.id), form: form(r.id) })) : undefined;
  // الطرف اللي لسا ما انعرف: من وين بيجي (فايز مباراة، أو مركز في مجموعة)
  const hint = (src?: TourMatch['sa']) => {
    if (!src || 'e' in src) return '';
    if ('w' in src) { const x = t.matches.find((y) => y.id === src.w); return x ? `فايز ${matchLabel(t, x).replace(/، الجولة.*/, '')}${x.a && x.b ? `: ${name(x.a)} أو ${name(x.b)}` : ''}` : ''; }
    if ('l' in src) { const x = t.matches.find((y) => y.id === src.l); return x ? `خاسر ${matchLabel(t, x)}${x.a && x.b ? `: ${name(x.a)} أو ${name(x.b)}` : ''}` : ''; }
    return `${src.p === 0 ? 'أول' : 'ثاني'} ${groupName(src.g)}`;
  };
  // آخر النتايج لكل مشارك (فوز/خسارة) بالترتيب
  function form(id: string) {
    return t.matches.filter((m) => m.st === 'done' && !m.bye && (m.a === id || m.b === id)).sort((x, y) => x.at - y.at)
      .map((m) => (m.win === (m.a === id ? 'a' : 'b') ? 'W' : 'L')).slice(-5).join('');
  }
  const matches = t.matches.map((m) => ({
    id: m.id, stage: m.stage, round: m.round, group: m.group, label: matchLabel(t, m), at: m.at, bestOf: m.bestOf, st: m.st,
    a: name(m.a), b: name(m.b), ea: m.a ?? null, eb: m.b ?? null, ha: hint(m.sa), hb: hint(m.sb), win: m.win ?? null, score: m.score ?? null, games: m.games ?? null, forfeit: !!m.forfeit, bye: !!m.bye,
    mine: mine(m), side: sideOfUid(t, m, uid), post: m.post ?? null, postponed: !!m.postponed, posts: m.posts ?? 0,
    canPostpone: canPostpone(t, m, uid, now),
    canWatch: (m.st === 'open' || m.st === 'live') && !!m.table,
    key: roundKey(t, m), early: !!m.early, table: m.st === 'open' || m.st === 'live' ? m.table ?? null : null,
  }));
  const next = matches.filter((m) => m.mine && m.st !== 'done').sort((x, y) => x.at - y.at)[0] ?? null;
  const done = t.matches.filter((m) => m.st === 'done' && !m.bye);
  return {
    id: t.id, name: t.spec.name, kind: t.spec.kind, game: GAME_NAMES[t.spec.kind] ?? t.spec.kind, spec: t.spec, owner: t.owner.name, isOwner: t.owner.uid === uid,
    phase: t.phase, inviteBy: t.inviteBy, created: t.created, now,
    canCancel: t.owner.uid === uid && (t.phase === 'invite' || t.phase === 'run'),
    players: t.players.map((p) => ({ uid: p.uid, name: p.name, st: p.st, me: p.uid === uid })),
    myInvite: t.players.find((p) => p.uid === uid)?.st ?? null,
    entrants: t.entrants.map((e) => ({ id: e.id, name: e.name, me: e.uids.includes(uid), uids: e.uids, names: e.names })),
    champId: t.champ ?? null, secondId: t.second ?? null, thirdId: t.third ?? null, month: t.month,
    open: t.open ? { max: t.open.max, closeAt: t.open.closeAt, openAt: t.open.openAt ?? 0, count: openCount(t), teams: (t.teams ?? []).length } : null,
    registered: !!t.players.find((p) => p.uid === uid && p.st === 'a'),
    myTeam: (t.teams ?? []).find((x) => x.includes(uid))?.map((u) => ({ uid: u, name: t.players.find((p) => p.uid === u)?.name ?? '' })) ?? null,
    partnerIn: (t.teamReqs ?? []).filter((r) => r.to === uid).map((r) => ({ uid: r.from, name: r.fromName })),
    partnerOut: (t.teamReqs ?? []).filter((r) => r.from === uid).map((r) => ({ uid: r.to, name: r.toName }))[0] ?? null,
    // اختيار الشركاء (الفورية): الفرق، واللي بدون شريك، والطلبات، ووقت القرعة
    pick: t.spec.pick ? {
      open: pickOpen(t), fillAt: t.created + INSTANT_FILL_MS,
      teams: (t.teams ?? []).map((x) => ({ uids: x, names: x.map((u) => (isBotUid(u) ? 'روبوت' : t.players.find((p) => p.uid === u)?.name ?? '')) })),
      singles: pickSingles(t).map((p) => ({ uid: p.uid, name: p.name, out: (t.teamReqs ?? []).find((r) => r.from === p.uid)?.toName ?? null })),
      waiting: t.players.filter((p) => p.st === 'p').map((p) => ({ uid: p.uid, name: p.name })),
      refusedMe: (t.refused ?? []).filter(([a]) => a === uid).map(([, b]) => b),
      free: t.entrants.filter((e) => !e.uids.length).length,
    } : null,
    waitRoom: (t.phase === 'invite' || t.phase === 'run') && (t.players.some((p) => p.uid === uid && p.st === 'a') || this0(t, uid)) ? t.waitRoom ?? null : null,
    matches, groups, league, next,
    champ: name(t.champ), second: name(t.second), third: name(t.third),
    stats: { played: done.length, total: t.matches.filter((m) => !m.bye).length, forfeits: done.filter((m) => m.forfeit).length, live: t.matches.filter((m) => m.st === 'live').length },
  };
}

/**
 * سطر البطولة في صفحة البطولات (التبويبات: مباشر، بطولاتي، البطولات، النتائج).
 * lives: المباريات اللي تقدر تتفرج عليها الحين، rounds: الجولات الجاية ومواعيدها
 */
export function tourRow(t: Tour, uid: string, friends: Set<string>, now = Date.now()) {
  const v = tourPublic(t, uid, now);
  const side = (id: string | null, name: string) => v.entrants.find((e) => e.id === id)?.names.join(' و') || name;
  const waiting = t.matches.filter((m) => m.st === 'wait' && !m.bye);
  const rounds: { label: string; at: number }[] = [];
  // المجموعات تلعب جولاتها مع بعض: «الجولة ٢» مرة وحدة بدل كل مجموعة لحالها
  for (const m of [...waiting].filter((x) => x.at > 0).sort((x, y) => x.at - y.at)) {
    const label = m.stage === 'G' ? `الجولة ${m.round + 1}` : matchLabel(t, m);
    if (!rounds.some((r) => r.label === label)) rounds.push({ label, at: m.at });
  }
  const joined = v.entrants.some((e) => e.me) || v.myInvite === 'a';
  const next = waiting.filter((m) => m.a && m.b).reduce((a, m) => Math.min(a, m.at), Infinity);
  return {
    id: t.id, name: v.name, game: v.game, kind: v.kind, phase: v.phase, owner: v.owner, teams: v.entrants.length || v.players.filter((p) => p.st !== 'd').length,
    teamSize: t.spec.teamSize, format: t.spec.format, live: v.stats.live, champ: v.champ, second: v.second, third: v.third,
    mine: v.entrants.some((e) => e.me) || v.isOwner || !!v.myInvite, isOwner: v.isOwner, joined, invited: v.myInvite === 'p' && !joined,
    friend: t.players.some((p) => p.st !== 'd' && friends.has(p.uid)), instant: !!t.spec.instant,
    next: Number.isFinite(next) ? next : null, myNext: v.next && v.next.st === 'wait' ? v.next.at : null, startAt: t.phase === 'invite' ? t.spec.startAt : 0,
    open: v.phase === 'invite' ? v.open : null, rounds: rounds.slice(0, 8), endedAt: t.endedAt ?? null,
    lives: v.matches.filter((m) => m.canWatch).slice(0, 12).map((m) => ({ id: m.id, label: m.label, a: side(m.ea, m.a), b: side(m.eb, m.b), st: m.st, table: m.table, mine: m.mine, score: '' })),
  };
}

/** مشارك في البطولة (في فريق) */
const this0 = (t: Tour, uid: string) => t.entrants.some((e) => e.uids.includes(uid));

/** وقت المباراة بتوقيت السعودية: «اليوم الساعة ٩:٣٠ م» أو «بكرة…» أو التاريخ */
function whenText(at: number): string {
  const R = 3 * HOUR;
  const d = new Date(at + R), today = new Date(Date.now() + R);
  const day = (x: Date) => x.toISOString().slice(0, 10);
  const tomorrow = new Date(Date.now() + R + 24 * HOUR);
  const h = d.getUTCHours(), mm = String(d.getUTCMinutes()).padStart(2, '0');
  const clock = `${h % 12 || 12}:${mm} ${h < 12 ? 'ص' : 'م'}`;
  const which = day(d) === day(today) ? 'اليوم' : day(d) === day(tomorrow) ? 'بكرة' : day(d).slice(5).replace('-', '/');
  return `${which} الساعة ${clock}`;
}
