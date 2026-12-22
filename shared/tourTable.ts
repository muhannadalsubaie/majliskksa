/**
 * طاولة مباراة البطولة: منطق صافي (يختبر لحاله) تستعمله غرفة الطاولة.
 * - الطاولة تنفتح قبل الموعد بـ٥ دقايق واللاعبين في مقاعدهم (الشريكين متقابلين).
 * - زر «جاهز» لكل لاعب، وأول ما يضغطه الكل تبدأ المباراة.
 * - ما ضغط «جاهز» خلال ٥ دقايق من الموعد: غايب (الطرف الكامل يفوز، والطرفين ناقصين خسارة للاثنين).
 * - أفضل ٢ من ٣: المباراة اللي بعدها تبدأ لحالها بعد ٢٠ ثانية.
 * - التعادل (الشطرنج مثلاً) ما يحسب لأحد، وتنعاد المباراة.
 */
import type { GameKind, GameVariant } from './games';
import { type Member, type TableData, newTable, seatCount, setGameOptions } from './table';
import { setOpt } from './gameopts';
import { matchResult } from './stats';
import { ABSENT_AFTER_MS, TOUR_AWAY_MS, isBotUid } from './tour';

export interface TourTable {
  id: string;
  match: string;
  tourName: string;
  label: string;
  /** اسم كل طرف */
  sides: [string, string];
  /** اللاعبين المقصودين في كل مقعد (فاضي = مقعد فاضي) */
  uids: string[];
  /** طرف كل مقعد (٠ أو ١، -١ فاضي) */
  sideOf: number[];
  /** كل المشاركين في البطولة (للتفرج لو التفرج للمشاركين بس) */
  members: string[];
  ready: string[];
  /** الموعد: من بعده بـ٥ دقايق اللي ما جهز غايب */
  at: number;
  bestOf: 1 | 3;
  wins: [number, number];
  /** مجموع النقاط لكل طرف (لفارق النقاط في الترتيب) */
  score: [number, number];
  turnLimit: number;
  pro: { manualProjects: boolean; qaid: boolean; sawa: boolean; autoLast: boolean };
  watch: 'all' | 'players';
  started?: boolean;
  done?: boolean;
  /** بعد المباراة (أفضل ٢ من ٣): موعد اللي بعدها */
  nextAt?: number;
  /** خلصت: الطاولة تنقفل */
  closeAt?: number;
  /** بعد البداية: طرف كل مقعد ومين كان فيه (المقاعد تترتب مع بعض الألعاب) */
  seatSide?: number[];
  seatUid?: string[];
  /** أسماء اللاعبين (لرجوع اللاعب لمقعده من الاتصال) */
  names?: string[];
  /** المحادثة بين اللاعبين (المنظّم يقرر) */
  voice?: boolean;
  chat?: boolean;
  /** انفتحت بدري: «تبدون الحين؟» (جاهز أو لا) */
  early?: boolean;
  /** اللي قالوا «لا، في الموعد» */
  no?: string[];
  /** خلصت والفايز ينتظر المباراة الجاية لين تخلص المباراة الثانية (موعدها) */
  waitNext?: number;
  /** البطولة انلغت */
  cancelled?: boolean;
  /** البطولة الفورية: تبدأ لحالها بعد العد (بدون «جاهز»)، والروبوتات لاعبين */
  room?: boolean;
  instant?: boolean;
  /** البطولة العامة الفورية: الغايب ينحسب غايب (بدل الروبوت) */
  strict?: boolean;
}

export interface TourReport { win: 'a' | 'b' | 'none'; score: [number, number]; games: [number, number]; forfeit?: boolean }

export interface TourTableInfo {
  tourId: string; matchId: string; tourName: string; label: string;
  kind: GameKind; teamSize: 1 | 2; complex?: boolean; spanish?: boolean;
  a: { name: string; uids: string[]; names: string[] };
  b: { name: string; uids: string[]; names: string[] };
  members: string[];
  at: number; bestOf: 1 | 3; turnLimit: number;
  pro: TourTable['pro']; watch: 'all' | 'players';
  voice?: boolean; chat?: boolean; early?: boolean;
  /** خيارات اللعبة من المنظّم */
  gameOpts?: Record<string, number>;
  instant?: boolean;
  /** لها غرفة انتظار: يرجعون لها بعد المباراة */
  room?: boolean;
  /** البطولة العامة الفورية: الطرف اللي ما دخل منه أحد لين البداية ينحسب غايب */
  strict?: boolean;
}

export const absentDeadline = (tt: TourTable) => tt.at + ABSENT_AFTER_MS;
/** مهلة الانقطاع في البطولة (بعد ٢٠ ثانية الانقطاع القصير) */
export const tourAwayMs = TOUR_AWAY_MS - 20_000;
/** الفورية: اللاعبين اللي مو متصلين وقت البداية ينحسبون منقطعين (بعد دقيقتين يحل مكانهم روبوت) */
export function markInstantAway(t: TableData, connected: (uid: string) => boolean, now: number): TableData {
  if (!t.tour?.instant) return t;
  const away = { ...(t.away ?? {}) };
  let changed = false;
  for (const m of t.seats) if (m && !m.isBot && away[m.uid] === undefined && !connected(m.uid)) { away[m.uid] = now; changed = true; }
  return changed ? { ...t, away } : t;
}

/** الطاولة الجديدة: الطرف الأول في المقاعد الزوجية والثاني في الفردية (الشريكين متقابلين) */
export function newTourTable(id: string, info: TourTableInfo, now: number): TableData {
  const n = seatCount(info.kind);
  const seats: (Member | null)[] = Array.from({ length: n }, () => null);
  const uids: string[] = Array.from({ length: n }, () => '');
  const sideOf: number[] = Array.from({ length: n }, () => -1);
  const put = (seat: number, side: 0 | 1, k: number) => {
    const s = side ? info.b : info.a;
    seats[seat] = { uid: s.uids[k], username: s.names[k], isBot: isBotUid(s.uids[k]) };
    uids[seat] = s.uids[k];
    sideOf[seat] = side;
  };
  // 99 وفاركل: فرق الاثنين حسب صفحة المقاعد [0،3] و[1،4]
  const wide = info.teamSize === 2 && (info.kind === 'n99' || info.kind === 'farkle');
  put(0, 0, 0); put(1, 1, 0);
  if (info.teamSize === 2) { put(wide ? 3 : 2, 0, 1); put(wide ? 4 : 3, 1, 1); }
  const owner = { uid: info.a.uids[0], username: info.a.names[0] };
  let variant: GameVariant = 'classic';
  if (info.kind === 'trix') variant = info.complex ? 'cteams' : 'teams';
  else if (info.kind === 'jackaroo' && info.complex) variant = 'complex';
  else if (info.kind === 'ludo' && info.teamSize === 2) variant = 'teams';
  let t: TableData = { ...newTable(id, owner, true, now, info.kind, variant), seats, title: info.tourName };
  if (info.kind === 'domino') t = setGameOptions(t, { teams: info.teamSize === 2 });
  if (info.kind === 'scopa' && info.spanish) t = setOpt(t, 'mode', 1);
  if ((info.kind === 'scopa' || info.kind === 'lono') && info.teamSize === 2) t = setOpt(t, 'teams', 1);
  // خيارات المنظّم: الهدف والدخول والأرواح…
  const go = info.gameOpts ?? {};
  if (['lono', 'n99', 'farkle', 'scopa'].includes(info.kind)) {
    // 99: النوع أول (الكلاسيك أو الحركة)، بعدين الباقي
    if (info.kind === 'n99' && typeof go.mode === 'number') t = setOpt(t, 'mode', go.mode);
    for (const [k, v] of Object.entries(go)) if (!(info.kind === 'n99' && k === 'mode')) t = setOpt(t, k, v);
    // فرق 99 (الكلاسيك بس) وفاركل
    if (info.teamSize === 2 && (info.kind === 'n99' || info.kind === 'farkle')) { if (info.kind === 'n99') t = setOpt(t, 'mode', 0); t = setOpt(t, 'teams', 1); }
  } else if (info.kind === 'tarneeb' || info.kind === 'domino') {
    if (typeof go.target === 'number') t = setGameOptions(t, { target: go.target });
  } else if (info.kind === 'trix' && typeof go.twos === 'number') t = { ...t, trixTwos: go.twos !== 0 };
  return {
    ...t,
    tour: {
      id: info.tourId, match: info.matchId, tourName: info.tourName, label: info.label, sides: [info.a.name, info.b.name],
      uids, names: seats.map((m) => m?.username ?? ''), sideOf, members: info.members, ready: [], at: info.at, bestOf: info.bestOf, wins: [0, 0], score: [0, 0],
      turnLimit: info.turnLimit, pro: info.pro, watch: info.watch,
      ...(info.room ? { room: true } : {}), ...(info.voice ? { voice: true } : {}), ...(info.chat ? { chat: true } : {}), ...(info.early && !info.instant ? { early: true, no: [] } : {}),
      // الفورية: العد التنازلي لين الموعد وتبدأ لحالها
      ...(info.instant ? { instant: true, nextAt: Math.max(info.at, now + 3000), ...(info.strict ? { strict: true } : {}) } : {}),
    },
  };
}

/** كل اللاعبين في مقاعدهم وضغطوا «جاهز» */
export function allReady(t: TableData): boolean {
  const tt = t.tour;
  if (!tt) return false;
  const want = tt.uids.filter((u) => u && !isBotUid(u));
  return want.every((u) => tt.ready.includes(u) && t.seats.some((m) => m?.uid === u && !m.isBot));
}

/** بعد ما تبدأ المباراة: طرف كل مقعد (بعض الألعاب ترتب المقاعد) */
export function markStarted(t: TableData): TableData {
  const tt = t.tour!;
  // روبوت البطولة الفورية لاعب أصلي (مو بديل عن أحد)
  const own = (m: Member | null): m is Member => !!m && (!m.isBot || tt.uids.includes(m.uid));
  const seatUid = t.seats.map((m, i) => (own(m) ? m.uid : tt.seatUid?.[i] ?? ''));
  const sideFor = (u: string) => { const k = tt.uids.indexOf(u); return k >= 0 ? tt.sideOf[k] : -1; };
  // المباراة الثانية والثالثة: المقعد اللي فيه روبوت يبقى على طرفه من قبل
  const seatSide = t.seats.map((m, i) => (own(m) ? sideFor(m.uid) : tt.seatSide?.[i] ?? -1));
  return { ...t, tour: { ...tt, started: true, nextAt: undefined, seatSide, seatUid } };
}

/** نقاط المباراة لكل طرف (البلوت: نقاط الفريقين، والباقي ١ للفايز) */
function gameScore(t: TableData, side: number[]): [number, number] {
  const g = t.game;
  if (g && g.phase === 'matchOver') {
    const out: [number, number] = [0, 0];
    out[side[0] === 1 ? 1 : 0] = g.scores[0];
    out[side[1] === 1 ? 1 : 0] = g.scores[1];
    return out;
  }
  return [0, 0];
}

/**
 * بعد كل حفظ: خلصت مباراة؟ تنحسب للطرف الفايز، ولو خلصت السلسلة يطلع التقرير للبطولة.
 * now: لموعد المباراة اللي بعدها وقفل الطاولة
 */
export function tourOnSave(prev: TableData | undefined | null, t: TableData, now: number): { table: TableData; report?: TourReport; events: string[] } {
  const tt = t.tour;
  if (!tt || !tt.started || tt.done || !prev) return { table: t, events: [] };
  const r1 = matchResult(t);
  if (!r1 || matchResult(prev)) return { table: t, events: [] };
  const side = tt.seatSide ?? [];
  const winSides = new Set(r1.winners.map((s) => side[s]).filter((x) => x === 0 || x === 1));
  const sc = gameScore(t, side);
  const score: [number, number] = [tt.score[0] + sc[0], tt.score[1] + sc[1]];
  const wins: [number, number] = [...tt.wins];
  if (winSides.size === 1) wins[[...winSides][0]] += 1;
  const need = tt.bestOf === 3 ? 2 : 1;
  const k = wins[0] >= need ? 0 : wins[1] >= need ? 1 : -1;
  if (k === 0 || k === 1) {
    // ما فيه نقاط (غير البلوت): المجموع عدد المباريات اللي فازها كل طرف
    const final: [number, number] = score[0] || score[1] ? score : wins;
    return {
      table: { ...t, tour: { ...tt, wins, score, done: true, started: false, closeAt: now + 60_000 } },
      report: { win: k ? 'b' : 'a', score: final, games: wins },
      events: [`فاز ${tt.sides[k]} في ${tt.label}${tt.bestOf === 3 ? ` (${wins[k]}–${wins[1 - k]})` : ''}${tt.instant || tt.room ? '' : '. الطاولة تنقفل بعد دقيقة'}`],
    };
  }
  const draw = winSides.size !== 1;
  return {
    table: { ...t, tour: { ...tt, wins, score, started: false, nextAt: now + 20_000 } },
    events: [draw ? 'تعادل، المباراة تنعاد بعد ٢٠ ثانية' : `النتيجة ${tt.sides[0]} ${wins[0]}، ${tt.sides[1]} ${wins[1]}. المباراة الجاية بعد ٢٠ ثانية`],
  };
}

/** انتهت مهلة الحضور وما بدأت: الطرف اللي كل لاعبينه جاهزين يفوز، والطرفين ناقصين خسارة للاثنين */
export function tourDeadline(t: TableData, now: number): { table: TableData; report: TourReport; events: string[] } | null {
  const tt = t.tour;
  if (!tt || tt.instant || tt.started || tt.done || tt.wins[0] + tt.wins[1] > 0 || now < absentDeadline(tt)) return null;
  const complete = [0, 1].map((k) => tt.uids.every((u, i) => tt.sideOf[i] !== k || !u || tt.ready.includes(u)));
  const win: TourReport['win'] = complete[0] && !complete[1] ? 'a' : complete[1] && !complete[0] ? 'b' : 'none';
  const text = win === 'none' ? 'انتهت مهلة الحضور: الطرفين ما اكتملوا، خسارة للاثنين' : `انتهت مهلة الحضور: فاز ${tt.sides[win === 'a' ? 0 : 1]} بالغياب`;
  return {
    table: { ...t, tour: { ...tt, done: true, closeAt: now + 60_000 } },
    report: { win, score: [0, 0], games: [0, 0], forfeit: true },
    events: [text],
  };
}

/** الطاولة انقفلت قبل ما تخلص المباراة (كل الناس طلعوا): الأكثر فوزات، وإلا خسارة للاثنين */
export function tourAbort(t: TableData): TourReport | null {
  const tt = t.tour;
  if (!tt || tt.done) return null;
  const w = tt.wins;
  if (!tt.started && w[0] + w[1] === 0) {
    const complete = [0, 1].map((k) => tt.uids.every((u, i) => tt.sideOf[i] !== k || !u || tt.ready.includes(u)));
    const win: TourReport['win'] = complete[0] && !complete[1] ? 'a' : complete[1] && !complete[0] ? 'b' : 'none';
    return { win, score: [0, 0], games: [0, 0], forfeit: true };
  }
  return { win: w[0] > w[1] ? 'a' : w[1] > w[0] ? 'b' : 'none', score: tt.score, games: w };
}

/** لاعب من المباراة رجع: ياخذ مقعده (من الروبوت لو حل مكانه، أو مقعده الفاضي قبل البداية) */
export function tourRestore(t: TableData, uid: string, name: string): { table: TableData; back: boolean } | null {
  const tt = t.tour;
  if (!tt || !tt.uids.includes(uid)) return null;
  if (t.seats.some((m) => m?.uid === uid)) return { table: t, back: false };
  const spectators = t.spectators.filter((m) => m.uid !== uid);
  // بعد البداية: مقعده من seatUid (الروبوت يطلع)، وقبلها: مقعده المقصود
  const seat = tt.seatUid?.indexOf(uid) ?? -1;
  const target = seat >= 0 ? seat : tt.uids.indexOf(uid);
  const cur = t.seats[target];
  if (cur && !cur.isBot) return null;
  const seats = [...t.seats];
  seats[target] = { uid, username: name, isBot: false };
  return { table: { ...t, seats, spectators }, back: !!cur };
}

/** المشاهد (مو من لاعبين المباراة) يقدر يدخل؟ */
export const canWatch = (tt: TourTable, uid: string) => tt.watch === 'all' || tt.members.includes(uid);

export const isTourPlayer = (t: TableData, uid: string) => !!t.tour?.uids.includes(uid);

/** اللي يوصل التطبيق عن البطولة */
export function tourView(t: TableData, uid: string, watchers: number) {
  const tt = t.tour!;
  return {
    id: tt.id, match: tt.match, name: tt.tourName, label: tt.label, sides: tt.sides,
    seats: tt.uids, sideOf: tt.sideOf, ready: tt.ready, at: tt.at, deadline: absentDeadline(tt),
    bestOf: tt.bestOf, wins: tt.wins, started: !!tt.started, done: !!tt.done, nextAt: tt.nextAt ?? null,
    watchers, player: tt.uids.includes(uid),
    voice: !!tt.voice, chat: !!tt.chat, early: !!tt.early && !tt.started && tt.wins[0] + tt.wins[1] === 0, no: tt.no ?? [],
    waitNext: tt.done ? tt.waitNext ?? null : null, cancelled: !!tt.cancelled, instant: !!tt.instant,
  };
}

/** البداية بدري: كل اللاعبين ردوا وفيه أحد قال «لا»؟ (الطاولة تنقفل وترجع المباراة لموعدها) */
export function earlyDeclined(t: TableData): boolean {
  const tt = t.tour;
  if (!tt?.early || tt.started || tt.done || !(tt.no ?? []).length) return false;
  return tt.uids.filter(Boolean).every((u) => tt.ready.includes(u) || (tt.no ?? []).includes(u));
}

/** البطولة العامة الفورية: جا وقت البداية والطرف اللي ما دخل منه أحد ينحسب غايب (والطرفين: خسارة للاثنين) */
export function strictForfeit(t: TableData, live: (uid: string) => boolean, now: number): { table: TableData; report: TourReport; events: string[] } | null {
  const tt = t.tour;
  if (!tt?.strict || tt.started || tt.done || tt.wins[0] + tt.wins[1] > 0 || tt.seatSide) return null;
  const here = [0, 1].map((k) => tt.uids.some((u, i) => tt.sideOf[i] === k && !!u && (isBotUid(u) || live(u))));
  if (here[0] && here[1]) return null;
  const win: TourReport['win'] = here[0] ? 'a' : here[1] ? 'b' : 'none';
  const text = win === 'none' ? 'ما دخل أحد من الطرفين: خسارة للاثنين' : `فاز ${tt.sides[win === 'a' ? 0 : 1]} بالغياب`;
  return {
    table: { ...t, tour: { ...tt, done: true, nextAt: undefined, closeAt: now + 60_000 } },
    report: { win, score: [0, 0], games: [0, 0], forfeit: true },
    events: [text],
  };
}
