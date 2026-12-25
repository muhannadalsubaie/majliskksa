/**
 * البطولات الخاصة: منطق صافي (بدون خادم) يختبر لحاله.
 * - المنظّم (مشترك) يحدد اللعبة ونوع البطولة والفرق والأوقات، والسيرفر يدير الباقي.
 * - كل مباراة بين طرفين: فريق من اثنين (ألعاب الفرق) أو لاعب ضد لاعب.
 * - الأنواع: دوري (كل واحد ضد الكل)، خروج المغلوب، ومجموعات ثم خروج المغلوب.
 * - الفوز نقطتين والخسارة صفر، والتعادل بالنقاط ينفك بالمواجهة المباشرة ثم فارق النقاط ثم المسجّل.
 */
import type { GameKind } from './games';

export type TourFormat = 'league' | 'knockout' | 'groups';

/** الألعاب المسموحة في البطولات: فرق (٢ ضد ٢) و/أو فردي (١ ضد ١) */
export const TOUR_KINDS: Partial<Record<GameKind, { teams: boolean; solo: boolean }>> = {
  baloot: { teams: true, solo: false },
  tarneeb: { teams: true, solo: false },
  trix: { teams: true, solo: false },
  domino: { teams: true, solo: true },
  jackaroo: { teams: true, solo: true },
  ludo: { teams: true, solo: true },
  chess: { teams: false, solo: true },
  lono: { teams: true, solo: true },
  n99: { teams: true, solo: true },
  farkle: { teams: true, solo: true },
  scopa: { teams: true, solo: true },
};

export const TOUR_MIN = 4;
/** البطولة اللي خلصت أو انلغت تبقى في تبويب البطولات ٢٤ ساعة (يرجع لها اللي يبي) */
export const ENDED_KEEP_MS = 24 * 3600_000;
export const tourGone = (t: { phase: string; endedAt?: number; created: number }, now: number) =>
  (t.phase === 'done' || t.phase === 'cancel') && now - (t.endedAt ?? t.created) > ENDED_KEEP_MS;
export const TOUR_MAX = 16;
/** البطولة العامة (يسويها المطور والتسجيل مفتوح للكل): لين 64 فريق */
export const OPEN_MAX = 64;
/** البطولات الفورية المجانية في الشهر، وبعدها كل وحدة بعملات (COINS.extraTour) لين الحد */
export const TOURS_PER_MONTH = 3;
export const TOURS_MAX_MONTH = 10;
/** كم ينخصم على البطولة الجاية؟ made كل اللي سواها هالشهر، وpaid المدفوعة منها. null = وصل الحد */
export const tourPrice = (made: number, paid: number, extra: number): number | null =>
  made >= TOURS_MAX_MONTH ? null : made - paid < TOURS_PER_MONTH ? 0 : extra;
/** الطاولة تنفتح قبل الموعد بـ٥ دقايق، واللي ما يضغط «جاهز» خلال ٥ دقايق من الموعد ينحسب غايب */
export const OPEN_BEFORE_MS = 5 * 60_000;
export const ABSENT_AFTER_MS = 5 * 60_000;
/** الانقطاع أثناء المباراة: ٤ دقايق انتظار ثم روبوت */
export const TOUR_AWAY_MS = 4 * 60_000;
const RIYADH_MS = 3 * 3600_000;

// ───── البطولة الشخصية الفورية: بدون مواعيد، أول ما يكتمل العدد تبدأ وتمشي من مباراة لمباراة ─────
/** أول جولة تبدأ بعد ٣ دقايق (الكل يدخل غرفة الانتظار)، وكل مباراة بعدها بعد ٥ ثواني من فتح طاولتها */
export const INSTANT_START_MS = 3 * 60_000;
/** الفورية: طاولة المباراة تنفتح (وينتقلون لها من غرفة الانتظار) قبل البداية بعشر ثواني */
export const INSTANT_OPEN_MS = 10_000;
/** الفورية: بين المباراة والثانية، عشان يرجعون لغرفة الانتظار أول */
export const INSTANT_ROOM_MS = 20_000;
export const INSTANT_NEXT_MS = 5_000;
/** المنقطع (أو اللي ما دخل) ينتظرونه دقيقتين وبعدها يكمل عنه روبوت */
export const INSTANT_AWAY_MS = 2 * 60_000;
/** ما اكتمل العدد: بعد ٥ دقايق تطلع للمنظم الخيارات (روبوتات، قرعة، إلغاء)، وبعد ١٥ دقيقة تنلغي لحالها */
export const INSTANT_FILL_MS = 5 * 60_000;
export const INSTANT_CANCEL_MS = 15 * 60_000;
export const INSTANT_SEATS = [4, 8, 16] as const;
/** الروبوتات في البطولة: «bot:رقم» (ما لهم حساب ولا كأس) */
export const isBotUid = (u: string) => u.startsWith('bot:');
const AR_DIGITS = '٠١٢٣٤٥٦٧٨٩';
const arNum = (n: number) => String(n).replace(/\d/g, (d) => AR_DIGITS[+d]);
export const botName = (u: string) => `روبوت ${arNum(Number(u.slice(4)) || 1)}`;
const DAY = 86_400_000;

export interface TourSpec {
  name: string;
  kind: GameKind;
  teamSize: 1 | 2;
  /** التريكس والجاكارو: كمبلكس، والسكوبا: الإسبانية */
  complex?: boolean;
  spanish?: boolean;
  format: TourFormat;
  bestOf: 1 | 3;
  finalBestOf: 1 | 3;
  /** ثواني مؤقت الدور (٠ بدون). الشطرنج: دقايق الساعة */
  turnLimit: number;
  /** خيارات المشتركين (البلوت): تتفعل بس لو كل المشاركين مشتركين */
  pro: { manualProjects: boolean; qaid: boolean; sawa: boolean; autoLast: boolean };
  /** موعد البداية (٠ = أول ما يوافق الكل) */
  startAt: number;
  /** ساعات اللعب كل يوم بتوقيت السعودية (من - إلى) */
  dayFrom: number;
  dayTo: number;
  /** وقت كل مباراة بالدقايق (المسافة بين الجولات) */
  slotMins: number;
  /** السماح بتأجيل وحدة لكل مباراة إذا وافق الفريقين */
  postpone: boolean;
  /** التفرج: أي أحد أو المشاركين بس */
  /** التفرج: البطولات كلها مفتوحة للكل (الخيار القديم 'players' ما يتسوى بعد) */
  watch: 'all' | 'players';
  /** الفرق بالقرعة (ألعاب الفرق) */
  draw: boolean;
  /** المحادثة بين لاعبين المباراة (المنظّم يقرر): الصوت (المتفرجين يسمعونهم) والكتابة (المتفرجين يقرونها) */
  voice?: boolean;
  chat?: boolean;
  /** مواعيد يحددها المنظّم لجولات معينة: K0 النهائي، K1 نصف النهائي…، L3 الجولة ٤ في الدوري، G0 أول جولة مجموعات */
  roundAt?: Record<string, number>;
  /** خيارات اللعبة (الهدف، الدخول، الأرواح…): نفس خيارات صفحة المقاعد، تنطبق على كل طاولات البطولة */
  gameOpts?: Record<string, number>;
  /** البطولة الفورية (الشخصية): بدون مواعيد، وعدد الأماكن ٤ أو ٨ أو ١٦ */
  instant?: boolean;
  seats?: number;
  /** الفورية (فرق): كل لاعب يختار شريكه بنفسه (بدل القرعة) */
  pick?: boolean;
}

/** خيارات كل لعبة في البطولة: [المفتاح، أقل، أكثر، الخطوة، الافتراضي] */
export const TOUR_GAME_OPTS: Partial<Record<GameKind, [string, number, number, number, number][]>> = {
  lono: [['target', 50, 5000, 50, 500]],
  n99: [['mode', 0, 1, 1, 0], ['points', 1, 50, 1, 10], ['lives', 1, 50, 1, 3]],
  farkle: [['target', 1000, 100000, 1000, 10000], ['entry', 100, 10000, 100, 500], ['three', 0, 1, 1, 0], ['minBank', 0, 1000, 100, 0]],
  scopa: [['target', 11, 51, 1, 0], ['doubles', 0, 1, 1, 0]],
  tarneeb: [['target', 5, 500, 1, 31]],
  domino: [['target', 10, 1000, 10, 100]],
  trix: [['twos', 0, 1, 1, 1]],
};

/** ينظف خيارات اللعبة من التطبيق (اللي برا الحدود ينضبط عليها) */
export function cleanGameOpts(kind: GameKind, raw: unknown): Record<string, number> | undefined {
  const defs = TOUR_GAME_OPTS[kind];
  if (!defs || !raw || typeof raw !== 'object') return undefined;
  const out: Record<string, number> = {};
  for (const [k, min, max, step] of defs) {
    const v = (raw as Record<string, unknown>)[k];
    if (typeof v !== 'number' || !Number.isFinite(v)) continue;
    out[k] = Math.min(max, Math.max(min, Math.round(v / step) * step));
  }
  if (kind === 'farkle' && out.entry && out.target && out.entry > out.target) out.entry = out.target;
  return Object.keys(out).length ? out : undefined;
}

/** p ينتظر، a وافق، d رفض */
export interface TourPlayer { uid: string; name: string; st: 'p' | 'a' | 'd' }
export interface TourEntrant { id: string; name: string; uids: string[]; names: string[] }

/** مصدر طرف في المباراة: مشارك، الفايز من مباراة، أو مركز في مجموعة */
/** e مشارك، w فايز مباراة، l خاسر مباراة (مباراة المركز الثالث)، g/p مركز في مجموعة */
export type TourSrc = { e: string } | { w: string } | { l: string } | { g: number; p: number };

export interface TourMatch {
  id: string;
  /** L دوري، G مجموعات، K خروج المغلوب، T مباراة المركز الثالث، X مباراة فاصلة للتعادل (بدون نقاط، للترتيب بس) */
  stage: 'L' | 'G' | 'K' | 'T' | 'X';
  round: number;
  group?: number;
  /** الطرفين: غير موجود = لسا ما انعرف، null = فاضي (تأهل مباشر) */
  a?: string | null;
  b?: string | null;
  sa?: TourSrc;
  sb?: TourSrc;
  at: number;
  bestOf: 1 | 3;
  st: 'wait' | 'open' | 'live' | 'done';
  table?: string;
  win?: 'a' | 'b' | 'none';
  score?: [number, number];
  games?: [number, number];
  forfeit?: boolean;
  bye?: boolean;
  /** طلب تأجيل: الطرف اللي طلب والموعد الجديد */
  post?: { by: 'a' | 'b'; at: number };
  postponed?: boolean;
  /** كم طلب تأجيل انرسل للمباراة (الحد طلبين: لو انرفض الأول يقدر يطلب موعد ثاني) */
  posts?: number;
  /** التذكيرات اللي انرسلت: d قبل بيوم، h قبل بساعة */
  rem?: string;
  /** الطاولة انفتحت بدري (الطرفين خلصوا قبل الموعد) */
  early?: boolean;
  /** اللاعبين رفضوا البداية بدري: تنفتح في موعدها بس */
  noEarly?: boolean;
}

export interface Tour {
  id: string;
  owner: { uid: string; name: string };
  spec: TourSpec;
  /** المدعوين كلهم */
  players: TourPlayer[];
  /** الفرق اللي حددها المنظّم (ألعاب الفرق بدون قرعة): uids */
  teams?: string[][];
  entrants: TourEntrant[];
  matches: TourMatch[];
  phase: 'invite' | 'run' | 'done' | 'cancel';
  created: number;
  /** آخر موعد للقبول */
  inviteBy: number;
  month: string;
  /** انحسبت في عداد بطولات الشهر الجديد: لو انلغت ترجع له (اللي قبل التصفير ما ترجع شي) */
  counted?: boolean;
  /** بطولة زيادة على المجانية */
  extra?: boolean;
  /** عملات انخصمت على إنشائها (ترجع لو انلغت قبل أي مباراة) */
  paid?: number;
  champ?: string;
  second?: string;
  third?: string;
  /** المجموعات: أرقام المشاركين في كل مجموعة */
  groups?: string[][];
  /** بطولة عامة: التسجيل مفتوح للكل من openAt (لو موجود) لين closeAt، وأقصى عدد فرق max */
  open?: { max: number; closeAt: number; openAt?: number };
  /** دعوات الشراكة في البطولة العامة (ألعاب الفرق): من يدعو من */
  teamReqs?: { from: string; fromName: string; to: string; toName: string; at: number }[];
  /** المشاركين اللي تأجلت لهم مباراة (كل طرف يأجل مباراة وحدة بس في البطولة كلها) */
  postUsed?: string[];
  /** الفورية: المنظم اختار يكمل الأماكن الناقصة بروبوتات */
  bots?: boolean;
  /** الفورية: غرفة الانتظار (طاولة بدون لعب، للمشاركين بس) */
  waitRoom?: string;
  /** متى خلصت أو انلغت (تبقى في تبويب البطولات ٢٤ ساعة بعدها) */
  endedAt?: number;
  /** اختيار الشركاء: انتهى (بعد ٥ دقايق: الباقين قرعة أو روبوت) */
  pickDone?: boolean;
  /** طلبات شراكة انرفضت: [من، إلى] (ما يقدر يطلب نفس الشخص مرة ثانية) */
  refused?: [string, string][];
}

export type Rng = () => number;

export const monthOf = (now: number) => new Date(now + RIYADH_MS).toISOString().slice(0, 7);

function shuffle<T>(xs: T[], rng: Rng): T[] {
  const a = [...xs];
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

// ───── التحقق من المواصفات ─────

const clampInt = (v: unknown, lo: number, hi: number, def: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, Math.round(v))) : def);

/** يرجع المواصفات المنظفة أو رسالة الخطأ */
export function cleanSpec(raw: Record<string, unknown>, now: number): TourSpec | string {
  const name = String(raw.name ?? '').replace(/\s+/g, ' ').trim().slice(0, 24);
  if (!name) return 'اكتب اسم البطولة';
  const kind = String(raw.kind ?? '') as GameKind;
  const k = TOUR_KINDS[kind];
  if (!k) return 'اللعبة ما تنفع للبطولات';
  const teamSize = raw.teamSize === 2 ? 2 : 1;
  if (teamSize === 2 && !k.teams) return 'هذي اللعبة فردي بس';
  if (teamSize === 1 && !k.solo) return 'هذي اللعبة فرق بس';
  const format = (['league', 'knockout', 'groups'] as const).includes(raw.format as TourFormat) ? raw.format as TourFormat : 'knockout';
  const instant = raw.instant === true;
  const seats = instant ? (INSTANT_SEATS as readonly number[]).includes(raw.seats as number) ? raw.seats as number : 0 : 0;
  if (instant && !seats) return 'اختر عدد الأماكن: ٤ أو ٨ أو ١٦';
  if (instant && format === 'league' && seats > 8) return 'الدوري لـ٤ أو ٨ بس، والـ١٦ خروج المغلوب أو مجموعات';
  const bestOf = raw.bestOf === 3 ? 3 : 1;
  const finalBestOf = raw.finalBestOf === 3 ? 3 : bestOf;
  const turnLimit = kind === 'chess' ? clampInt(raw.turnLimit, 1, 60, 10) : [0, 10, 15, 20, 30, 45, 60].includes(raw.turnLimit as number) ? raw.turnLimit as number : 0;
  const p = (raw.pro ?? {}) as Record<string, unknown>;
  const pro = { manualProjects: p.manualProjects === true, qaid: p.qaid === true, sawa: p.sawa !== false, autoLast: p.autoLast !== false };
  let startAt = !instant && typeof raw.startAt === 'number' && Number.isFinite(raw.startAt) ? raw.startAt : 0;
  if (startAt && startAt < now + 10 * 60_000) return 'موعد البداية لازم يكون بعد ١٠ دقايق على الأقل';
  if (startAt > now + 30 * DAY) return 'موعد البداية بعيد (أكثر من شهر)';
  if (startAt < 0) startAt = 0;
  const dayFrom = clampInt(raw.dayFrom, 0, 23, 20);
  const dayTo = clampInt(raw.dayTo, 1, 24, 24);
  if (dayTo <= dayFrom) return 'ساعات اللعب غلط';
  const slotMins = [20, 30, 45, 60, 90, 120].includes(raw.slotMins as number) ? raw.slotMins as number : 60;
  if ((dayTo - dayFrom) * 60 < slotMins) return 'ساعات اللعب أقل من وقت المباراة';
  // مواعيد الجولات اللي حددها المنظّم (اختياري)
  const roundAt: Record<string, number> = {};
  if (!instant && raw.roundAt && typeof raw.roundAt === 'object') {
    for (const [k, v] of Object.entries(raw.roundAt as Record<string, unknown>).slice(0, 40)) {
      if (!/^[KLG]\d{1,2}$/.test(k) || typeof v !== 'number' || !Number.isFinite(v)) continue;
      if (v < now + 10 * 60_000) return 'موعد الجولة لازم يكون بعد ١٠ دقايق على الأقل';
      if (v > now + 60 * DAY) return 'موعد الجولة بعيد (أكثر من شهرين)';
      roundAt[k] = v;
    }
  }
  return {
    name, kind, teamSize, complex: raw.complex === true, spanish: raw.spanish === true, format, bestOf, finalBestOf, turnLimit,
    pro, startAt, dayFrom: instant ? 0 : dayFrom, dayTo: instant ? 24 : dayTo, slotMins: instant ? 20 : slotMins, postpone: !instant && raw.postpone === true, watch: 'all', draw: raw.draw === true && !(instant && teamSize === 2 && raw.pick === true),
    ...(instant ? { instant: true, seats } : {}),
    ...(instant && teamSize === 2 && raw.pick === true ? { pick: true } : {}),
    voice: raw.voice === true, chat: raw.chat === true, ...(Object.keys(roundAt).length ? { roundAt } : {}),
    ...(cleanGameOpts(kind, raw.gameOpts) ? { gameOpts: cleanGameOpts(kind, raw.gameOpts) } : {}),
  };
}

// ───── الأوقات ─────

const minuteOfDay = (t: number) => Math.floor(((t + RIYADH_MS) % DAY) / 60_000);
const dayStart = (t: number) => t - ((t + RIYADH_MS) % DAY);

/** أقرب وقت مسموح للعب من t (داخل ساعات اللعب) */
export function alignSlot(spec: Pick<TourSpec, 'dayFrom' | 'dayTo' | 'slotMins'>, t: number): number {
  const m = minuteOfDay(t);
  const from = spec.dayFrom * 60;
  const last = spec.dayTo * 60 - spec.slotMins;
  if (m < from) return dayStart(t) + from * 60_000;
  if (m > last) return dayStart(t) + DAY + from * 60_000;
  return t;
}

/** مواعيد الجولات: الجولة الأولى من البداية، وكل جولة بعدها بوقت المباراة (وإذا خلص اليوم، اليوم اللي بعده) */
export function slotTimes(spec: Pick<TourSpec, 'dayFrom' | 'dayTo' | 'slotMins'>, start: number, n: number): number[] {
  const out: number[] = [];
  let t = alignSlot(spec, start);
  for (let i = 0; i < n; i++) {
    out.push(t);
    t = alignSlot(spec, t + spec.slotMins * 60_000);
  }
  return out;
}

// ───── الجداول ─────

/** الدوري: جولات بطريقة الدائرة (كل واحد يلعب مرة في الجولة، والفردي يرتاح واحد) */
export function roundRobin(ids: string[]): [string, string][][] {
  const list: (string | null)[] = [...ids];
  if (list.length % 2) list.push(null);
  const n = list.length;
  const rounds: [string, string][][] = [];
  for (let r = 0; r < n - 1; r++) {
    const pairs: [string, string][] = [];
    for (let i = 0; i < n / 2; i++) {
      const x = list[i];
      const y = list[n - 1 - i];
      if (x !== null && y !== null) pairs.push(r % 2 ? [y, x] : [x, y]);
    }
    rounds.push(pairs);
    // الأول ثابت، والباقي يدورون
    list.splice(1, 0, list.pop()!);
  }
  return rounds;
}

/** ترتيب البذور في الشجرة: الأول والثاني ما يتقابلون إلا في النهائي */
export function seedOrder(size: number): number[] {
  let o = [0];
  while (o.length < size) {
    const n = o.length * 2;
    o = o.flatMap((s) => [s, n - 1 - s]);
  }
  return o;
}

const nextPow2 = (n: number) => { let p = 1; while (p < n) p *= 2; return p; };

/** شجرة خروج المغلوب من مصادر بالترتيب (الأقوى أول): البذور الزايدة تأهل مباشر */
function knockout(srcs: TourSrc[], firstRound: number, bestOf: 1 | 3, finalBestOf: 1 | 3, idp: string): TourMatch[] {
  const size = Math.max(2, nextPow2(srcs.length));
  const order = seedOrder(size);
  const rounds = Math.log2(size);
  const out: TourMatch[] = [];
  let prev: string[] = [];
  for (let r = 0; r < rounds; r++) {
    const n = size >> (r + 1);
    const cur: string[] = [];
    for (let i = 0; i < n; i++) {
      const id = `${idp}${r}-${i}`;
      const m: TourMatch = { id, stage: 'K', round: firstRound + r, at: 0, bestOf: r === rounds - 1 ? finalBestOf : bestOf, st: 'wait' };
      if (r === 0) {
        const x = srcs[order[2 * i]];
        const y = srcs[order[2 * i + 1]];
        if (x) m.sa = x; else m.a = null;
        if (y) m.sb = y; else m.b = null;
      } else {
        m.sa = { w: prev[2 * i] };
        m.sb = { w: prev[2 * i + 1] };
      }
      out.push(m);
      cur.push(id);
    }
    prev = cur;
  }
  // مباراة المركز الثالث: الخاسرين في نصف النهائي، مع النهائي
  if (rounds >= 2) {
    const semis = out.filter((m) => m.round === firstRound + rounds - 2);
    out.push({ id: `${idp}3rd`, stage: 'T', round: firstRound + rounds - 1, sa: { l: semis[0].id }, sb: { l: semis[1].id }, at: 0, bestOf, st: 'wait' });
  }
  return out;
}

/** عدد المجموعات: ٤ أو ٥ مجموعة وحدة (ثم نهائي)، وأكثر مجموعات من ٤ */
export const groupCount = (n: number) => (n <= 5 ? 1 : Math.ceil(n / 4));

/** يبني المشاركين من اللي وافقوا (والقرعة)، ويرتب الجدول كامل بالمواعيد */
export function lockTour(t: Tour, now: number, rng: Rng): Tour {
  const ok = new Set(t.players.filter((p) => p.st === 'a').map((p) => p.uid));
  const name = (u: string) => (isBotUid(u) ? botName(u) : t.players.find((p) => p.uid === u)?.name ?? '؟');
  let botN = 0;
  const bot = () => `bot:${++botN}`;
  let teams: string[][];
  if (t.spec.teamSize === 1) teams = t.players.filter((p) => ok.has(p.uid)).map((p) => [p.uid]);
  else {
    // الفرق المحددة (المنظّم، أو اللي تسجلوا كفريق)، والباقين قرعة بينهم
    teams = t.spec.draw ? [] : (t.teams ?? []).filter((x) => x.length === 2 && x.every((u) => ok.has(u)));
    const taken = new Set(teams.flat());
    const pool = shuffle(t.players.filter((p) => ok.has(p.uid) && !taken.has(p.uid)).map((p) => p.uid), rng);
    for (let i = 0; i + 1 < pool.length; i += 2) teams.push([pool[i], pool[i + 1]]);
    // الفورية: اللي بقى بدون شريك يكمل معه روبوت
    if (t.spec.instant && pool.length % 2) teams.push([pool[pool.length - 1], bot()]);
  }
  // الفورية: المنظم اختار يكمل الأماكن الناقصة بروبوتات
  if (t.spec.instant && t.bots) while (teams.length < (t.spec.seats ?? 4)) teams.push(Array.from({ length: t.spec.teamSize }, bot));
  teams = teams.slice(0, t.open?.max ?? t.spec.seats ?? TOUR_MAX);
  if (teams.length < 2) return { ...t, phase: 'cancel', entrants: [], matches: [] };
  const entrants: TourEntrant[] = teams.map((uids, i) => ({ id: `e${i}`, uids, names: uids.map(name), name: uids.map(name).join(' و') }));
  const ids = shuffle(entrants.map((e) => e.id), rng);
  const sp = t.spec;
  // البطولة العامة الفورية: المباريات تبدأ بعد ٥ دقايق، وقبلها بـ٣ دقايق الكل في غرفة الانتظار
  const start = sp.instant ? now + (t.open ? OPEN_BEFORE_MS : INSTANT_START_MS) : sp.startAt && sp.startAt > now + 10 * 60_000 ? sp.startAt : now + 10 * 60_000;
  let matches: TourMatch[] = [];
  let groups: string[][] | undefined;
  if (sp.format === 'league' || ids.length < 3) {
    roundRobin(ids).forEach((pairs, r) => pairs.forEach(([a, b], i) => {
      matches.push({ id: `L${r}-${i}`, stage: 'L', round: r, sa: { e: a }, sb: { e: b }, at: 0, bestOf: sp.bestOf, st: 'wait' });
    }));
  } else if (sp.format === 'knockout') {
    matches = knockout(ids.map((e) => ({ e })), 0, sp.bestOf, sp.finalBestOf, 'K');
  } else {
    const g = groupCount(ids.length);
    groups = Array.from({ length: g }, () => [] as string[]);
    // توزيع الأفعى: ١ ٢ ٣ ٣ ٢ ١ …
    ids.forEach((e, i) => { const row = Math.floor(i / g); groups![row % 2 ? g - 1 - (i % g) : i % g].push(e); });
    let maxR = 0;
    groups.forEach((gs, gi) => roundRobin(gs).forEach((pairs, r) => {
      maxR = Math.max(maxR, r + 1);
      pairs.forEach(([a, b], i) => matches.push({ id: `G${gi}-${r}-${i}`, stage: 'G', group: gi, round: r, sa: { e: a }, sb: { e: b }, at: 0, bestOf: sp.bestOf, st: 'wait' }));
    }));
    // المتأهلين: أول كل مجموعة ثم الثاني (الثاني من المجموعة اللي بعدها يقابل الأول)
    const firsts: TourSrc[] = groups.map((_, gi) => ({ g: gi, p: 0 }));
    const seconds: TourSrc[] = groups.map((_, gi) => ({ g: (gi + 1) % g, p: 1 }));
    const srcs = g === 1 ? [firsts[0], { g: 0, p: 1 }] : [...firsts, ...seconds.reverse()];
    matches.push(...knockout(srcs, maxR, sp.bestOf, sp.finalBestOf, 'K'));
  }
  // المواعيد: كل جولة في وقتها، والجولات بالترتيب
  const rounds = Math.max(0, ...matches.map((m) => m.round)) + 1;
  // الفورية: كل المباريات «الحين»، وكل وحدة تنفتح أول ما ينعرف طرفينها ويفضون
  const times = sp.instant ? Array.from({ length: rounds }, () => start) : slotTimes(sp, start, rounds);
  // مواعيد المنظّم للجولات: تغلب التلقائي، والجولات اللي بعدها ما تصير قبلها
  const lastK = Math.max(-1, ...matches.filter((m) => m.stage === 'K').map((m) => m.round));
  const keyOf = (m: TourMatch) => (m.stage === 'K' ? `K${lastK - m.round}` : `${m.stage}${m.round}`);
  const fixed: Record<number, number> = {};
  for (const m of matches) { const v = sp.roundAt?.[keyOf(m)]; if (v) fixed[m.round] = v; }
  for (let r = 0; r < rounds && !sp.instant; r++) {
    if (fixed[r]) times[r] = fixed[r];
    else if (r > 0 && times[r] <= times[r - 1]) times[r] = alignSlot(sp, times[r - 1] + sp.slotMins * 60_000);
  }
  matches = matches.map((m) => ({ ...m, at: times[m.round] }));
  for (const m of matches) {
    if (m.sa && 'e' in m.sa) m.a = m.sa.e;
    if (m.sb && 'e' in m.sb) m.b = m.sb.e;
  }
  return resolveTour({ ...t, entrants, matches, groups, phase: 'run' });
}

// ───── الترتيب ─────

export interface StandRow { id: string; p: number; w: number; l: number; pts: number; diff: number; scored: number }

/** ترتيب مجموعة أو الدوري من المباريات اللي خلصت */
export function standings(ids: string[], matches: TourMatch[]): StandRow[] {
  const rows = new Map(ids.map((id) => [id, { id, p: 0, w: 0, l: 0, pts: 0, diff: 0, scored: 0 }]));
  const h2h = new Map<string, string>();
  // المباراة الفاصلة: بدون نقاط، فايزها يتقدم على اللي تعادل معه
  const tb = new Map<string, string>();
  for (const m of matches) {
    if (m.st !== 'done' || m.bye || !m.a || !m.b) continue;
    if (m.stage === 'X') {
      const w = m.win === 'a' ? m.a : m.win === 'b' ? m.b : null;
      if (w) { tb.set(`${m.a}|${m.b}`, w); tb.set(`${m.b}|${m.a}`, w); }
      continue;
    }
    const A = rows.get(m.a);
    const B = rows.get(m.b);
    if (!A || !B) continue;
    const [sa, sb] = m.score ?? [0, 0];
    A.p++; B.p++;
    A.scored += sa; B.scored += sb;
    A.diff += sa - sb; B.diff += sb - sa;
    if (m.win === 'a') { A.w++; A.pts += 2; B.l++; h2h.set(`${m.a}|${m.b}`, m.a); h2h.set(`${m.b}|${m.a}`, m.a); }
    else if (m.win === 'b') { B.w++; B.pts += 2; A.l++; h2h.set(`${m.a}|${m.b}`, m.b); h2h.set(`${m.b}|${m.a}`, m.b); }
    else { A.l++; B.l++; }
  }
  const all = [...rows.values()];
  const tied = (pts: number) => all.filter((r) => r.pts === pts).length;
  return all.sort((x, y) => {
    if (y.pts !== x.pts) return y.pts - x.pts;
    const tw = tb.get(`${x.id}|${y.id}`);
    if (tw === x.id) return -1;
    if (tw === y.id) return 1;
    // المواجهة المباشرة: لو التعادل بين فريقين بس
    const hw = tied(x.pts) === 2 ? h2h.get(`${x.id}|${y.id}`) : undefined;
    if (hw === x.id) return -1;
    if (hw === y.id) return 1;
    if (y.diff !== x.diff) return y.diff - x.diff;
    if (y.scored !== x.scored) return y.scored - x.scored;
    return ids.indexOf(x.id) - ids.indexOf(y.id);
  });
}

const winnerOf = (m: TourMatch): string | null => (m.st !== 'done' ? null : m.win === 'a' ? m.a ?? null : m.win === 'b' ? m.b ?? null : null);
const loserOf = (m: TourMatch): string | null => (m.st !== 'done' ? null : m.win === 'a' ? m.b ?? null : m.win === 'b' ? m.a ?? null : null);

/** يعبي الأطراف اللي انعرفت، ويكمل التأهل المباشر، ويعلن البطل لما يخلص كل شي */
export function resolveTour(t0: Tour, now = Date.now()): Tour {
  let t = { ...t0, matches: t0.matches.map((m) => ({ ...m })) };
  const byId = new Map(t.matches.map((m) => [m.id, m]));
  const inGroup = (m: TourMatch, g: number) => (m.stage === 'G' || m.stage === 'X') && m.group === g;
  // التعادل في النقاط بين فريقين في المراكز اللي تفرق (الأول لين الثالث): مباراة فاصلة بينهم
  const tiebreaks = (ids: string[], ms: TourMatch[], group?: number) => {
    if (!ms.length || ms.some((m) => m.st !== 'done')) return false;
    const st = standings(ids, ms);
    let added = false;
    // الدوري: المراكز الثلاث (الميداليات)، والمجموعات: الأول والثاني (التأهل وترتيبه)
    const lim = group === undefined ? 3 : 2;
    for (let i = 0; i < lim && i + 1 < st.length; i++) {
      const same = st.filter((r) => r.pts === st[i].pts);
      if (same.length !== 2 || same[0].id !== st[i].id) continue;
      const [x, y] = [same[0].id, same[1].id];
      if (ms.some((m) => m.stage === 'X' && ((m.a === x && m.b === y) || (m.a === y && m.b === x)))) continue;
      const round = Math.max(...ms.map((m) => m.round)) + (ms.some((m) => m.stage === 'X') ? 0 : 1);
      const at = t.spec.instant ? now : now + OPEN_BEFORE_MS;
      const m: TourMatch = { id: `X${group ?? 'L'}-${x}-${y}`, stage: 'X', round, ...(group !== undefined ? { group } : {}), sa: { e: x }, sb: { e: y }, a: x, b: y, at, bestOf: t.spec.bestOf, st: 'wait' };
      t.matches.push(m);
      byId.set(m.id, m);
      added = true;
    }
    return added;
  };
  const groupDone = (g: number) => {
    const ms = t.matches.filter((m) => inGroup(m, g));
    return ms.every((m) => m.st === 'done') && !tiebreaks(t.groups?.[g] ?? [], ms, g);
  };
  const fill = (src: TourSrc | undefined): string | null | undefined => {
    if (!src) return undefined;
    if ('e' in src) return src.e;
    if ('w' in src) { const m = byId.get(src.w); return m && m.st === 'done' ? winnerOf(m) : undefined; }
    if ('l' in src) { const m = byId.get(src.l); return m && m.st === 'done' ? loserOf(m) : undefined; }
    if (!groupDone(src.g)) return undefined;
    const ids = t.groups?.[src.g] ?? [];
    return standings(ids, t.matches.filter((m) => inGroup(m, src.g)))[src.p]?.id ?? null;
  };
  for (let pass = 0; pass < 8; pass++) {
    let changed = false;
    for (const m of t.matches) {
      if (m.st === 'done') continue;
      if (m.a === undefined) { const v = fill(m.sa); if (v !== undefined) { m.a = v; changed = true; } }
      if (m.b === undefined) { const v = fill(m.sb); if (v !== undefined) { m.b = v; changed = true; } }
      // طرف فاضي: الثاني يتأهل مباشر (أو ولا أحد لو الاثنين فاضيين)
      if (m.a !== undefined && m.b !== undefined && (m.a === null || m.b === null)) {
        m.st = 'done'; m.bye = true; m.win = m.a ? 'a' : m.b ? 'b' : 'none'; changed = true;
      }
    }
    if (!changed) break;
  }
  const leagueLike = t.spec.format === 'league' || !t.matches.some((m) => m.stage === 'K');
  // الدوري: لو خلصت كل المباريات وفيه تعادل في المراكز الثلاث الأولى، مباراة فاصلة قبل النهاية
  if (t.phase === 'run' && leagueLike && t.matches.length) tiebreaks(t.entrants.map((e) => e.id), t.matches);
  if (t.phase === 'run' && t.matches.every((m) => m.st === 'done')) {
    if (leagueLike) {
      const st = standings(t.entrants.map((e) => e.id), t.matches);
      t = { ...t, phase: 'done', champ: st[0]?.id, second: st[1]?.id, third: st[2]?.id };
    } else {
      const final = t.matches.filter((m) => m.stage === 'K').sort((x, y) => y.round - x.round)[0];
      const bronze = t.matches.find((m) => m.stage === 'T');
      t = { ...t, phase: 'done', champ: winnerOf(final) ?? undefined, second: final.bye ? undefined : loserOf(final) ?? undefined, third: bronze ? winnerOf(bronze) ?? undefined : undefined };
    }
  }
  return t;
}

/** نتيجة مباراة من الطاولة */
export function recordTourResult(t: Tour, matchId: string, r: { win: 'a' | 'b' | 'none'; score?: [number, number]; games?: [number, number]; forfeit?: boolean }): Tour {
  const m = t.matches.find((x) => x.id === matchId);
  if (!m || m.st === 'done') return t;
  return resolveTour({ ...t, matches: t.matches.map((x) => (x.id === matchId ? { ...x, st: 'done', win: r.win, score: r.score ?? [0, 0], games: r.games, forfeit: r.forfeit, post: undefined } : x)) });
}

/** المباريات اللي جا وقت فتح طاولتها (الطرفين معروفين، وباقي ٥ دقايق أو أقل) */
export const openBefore = (t: Tour) => (t.spec.instant ? INSTANT_OPEN_MS : OPEN_BEFORE_MS);
export const dueMatches = (t: Tour, now: number) => {
  const due = t.matches.filter((m) => m.st === 'wait' && m.a && m.b && now >= m.at - openBefore(t) && filledId(t, m.a) && filledId(t, m.b));
  if (!t.spec.instant) return due;
  // الفورية (الدوري والمجموعات): مباراتك تنفتح أول ما تفضى أنت وخصمك (كل واحد مباراة وحدة بالمرة)
  const busy = new Set(t.matches.filter((m) => m.st === 'open' || m.st === 'live').flatMap((m) => [m.a, m.b]));
  return due.filter((m) => {
    if (busy.has(m.a) || busy.has(m.b)) return false;
    busy.add(m.a); busy.add(m.b);
    return true;
  });
};
/** الفورية: كم مشارك (أو فريق) وافق للحين */
export const instantCount = (t: Tour) => Math.floor(t.players.filter((p) => p.st === 'a').length / t.spec.teamSize);
/** أقل عدد عشان تبدأ بالقرعة أو بالموجودين: ٤ في الفردي، وفريقين في الفرق */
export const instantMin = (t: Tour) => (t.spec.teamSize === 2 ? 2 : 4);

/** البداية بدري: لو الطرفين انعرفوا وموعدهم في نفس اليوم خلال ٣ ساعات، تنفتح طاولتهم على طول (يبدون لو ضغطوا كلهم «جاهز») */
export const EARLY_MS = 3 * 3600_000;
export function earlyMatches(t: Tour, now: number): TourMatch[] {
  if (t.spec.instant) return []; // الفورية تمشي على dueMatches بس
  const busy = new Set(t.matches.filter((m) => m.st === 'open' || m.st === 'live').flatMap((m) => [m.a, m.b]));
  // بس للي لعبوا قبل (خلصوا مباراة): أول مباراة لكل واحد تنفتح في موعدها
  const played = new Set(t.matches.filter((m) => m.st === 'done' && !m.bye).flatMap((m) => [m.a, m.b]));
  return t.matches.filter((m) => m.st === 'wait' && m.a && m.b && !m.noEarly && !busy.has(m.a) && !busy.has(m.b) && played.has(m.a) && played.has(m.b)
    && m.at - now > OPEN_BEFORE_MS && m.at - now <= EARLY_MS && dayStart(m.at) === dayStart(now));
}

/** الجولة اللي فيها المباراة (لتعديل المنظّم): نفس مفاتيح roundAt */
export function roundKey(t: Tour, m: TourMatch): string {
  // مباراة المركز الثالث مع النهائي
  if (m.stage === 'T') return 'K0';
  if (m.stage !== 'K') return `${m.stage}${m.round}`;
  const last = Math.max(...t.matches.filter((x) => x.stage === 'K').map((x) => x.round));
  return `K${last - m.round}`;
}

/** المنظّم يغيّر موعد جولة (المباريات اللي ما انفتحت بعد) */
export function setRoundTime(t: Tour, key: string, at: number, now: number): Tour | string {
  if (t.phase !== 'run' && t.phase !== 'invite') return 'البطولة خلصت';
  if (at < now + 10 * 60_000) return 'الموعد لازم يكون بعد ١٠ دقايق على الأقل';
  if (at > now + 60 * DAY) return 'الموعد بعيد (أكثر من شهرين)';
  if (t.phase === 'invite') return { ...t, spec: { ...t.spec, roundAt: { ...(t.spec.roundAt ?? {}), [key]: at } } };
  const ms = t.matches.filter((m) => roundKey(t, m) === key && !m.bye);
  if (!ms.length) return 'الجولة مو موجودة';
  if (ms.some((m) => m.st !== 'wait')) return 'الجولة بدأت';
  return { ...t, matches: t.matches.map((m) => (roundKey(t, m) === key && m.st === 'wait' ? { ...m, at, rem: '', early: false, noEarly: false } : m)) };
}

/** آخر موعد ممكن للتأجيل: قبل الجولة اللي بعدها */
export function postponeLimit(t: Tour, m: TourMatch): number {
  const later = t.matches.filter((x) => x.round > m.round && x.at > m.at).map((x) => x.at);
  return later.length ? Math.min(...later) - OPEN_BEFORE_MS - 15 * 60_000 : m.at + 7 * DAY;
}

/** الطلب لازم يكون قبل المباراة بنص ساعة على الأقل */
export const POSTPONE_BEFORE_MS = 30 * 60_000;
/** طلبين بس لكل مباراة (لو انرفض الأول) */
export const POSTPONE_TRIES = 2;

/** طلب تأجيل من طرف: يرجع الخطأ أو البطولة الجديدة */
export function requestPostpone(t: Tour, matchId: string, side: 'a' | 'b', at: number, now: number): Tour | string {
  if (!t.spec.postpone) return 'التأجيل مقفل في هذي البطولة';
  const m = t.matches.find((x) => x.id === matchId);
  if (!m || m.st !== 'wait' || !m.a || !m.b) return 'ما تقدر تأجل هذي المباراة';
  if (m.postponed) return 'المباراة تأجلت مرة قبل';
  if (m.post) return 'فيه طلب تأجيل ينتظر الرد';
  const mine = side === 'a' ? m.a : m.b;
  if (t.postUsed?.includes(mine)) return 'استخدمتوا التأجيل في مباراة ثانية';
  if ((m.posts ?? 0) >= POSTPONE_TRIES) return 'خلصت طلبات التأجيل لهذي المباراة';
  if (now > m.at - POSTPONE_BEFORE_MS) return 'التأجيل لازم يكون قبل المباراة بنص ساعة على الأقل';
  if (at < now + 15 * 60_000 || at <= m.at) return 'الموعد الجديد لازم يكون بعد الموعد الحالي';
  if (at > postponeLimit(t, m)) return 'الموعد الجديد بعد الجولة اللي بعدها';
  return { ...t, matches: t.matches.map((x) => (x.id === matchId ? { ...x, post: { by: side, at }, posts: (x.posts ?? 0) + 1 } : x)) };
}

/** أي واحد من الطرف الثاني يوافق أو يرفض. الموافقة: الطرفين خلص تأجيلهم في البطولة */
export function answerPostpone(t: Tour, matchId: string, side: 'a' | 'b', ok: boolean, now = 0): Tour | string {
  const m = t.matches.find((x) => x.id === matchId);
  if (!m?.post || m.post.by === side || m.st !== 'wait') return 'ما فيه طلب تأجيل';
  if (now && now >= m.at - OPEN_BEFORE_MS) return 'فات وقت الرد، المباراة في موعدها';
  // انقبل: الطرفين استخدموا تأجيلهم في البطولة
  return {
    ...t,
    ...(ok ? { postUsed: [...(t.postUsed ?? []), ...[m.a, m.b].filter((x): x is string => !!x)] } : {}),
    matches: t.matches.map((x) => (x.id === matchId ? { ...x, post: undefined, ...(ok ? { at: m.post!.at, postponed: true } : {}) } : x)),
  };
}

/** وصف المرحلة للعرض: «الجولة ٣»، «المجموعة أ»، «ربع النهائي»… */
const GROUP_LETTERS = 'أبجدهوزحطيكلمنسع';
export function matchLabel(t: Tour, m: TourMatch): string {
  if (m.stage === 'L') return `الجولة ${m.round + 1}`;
  if (m.stage === 'G') return `المجموعة ${GROUP_LETTERS[m.group ?? 0] ?? ''}، الجولة ${m.round + 1}`;
  if (m.stage === 'T') return 'مباراة المركز الثالث';
  if (m.stage === 'X') return m.group !== undefined ? `المجموعة ${GROUP_LETTERS[m.group] ?? ''}، مباراة فاصلة` : 'مباراة فاصلة';
  const last = Math.max(...t.matches.filter((x) => x.stage === 'K').map((x) => x.round));
  const left = last - m.round;
  return left === 0 ? 'النهائي' : left === 1 ? 'نصف النهائي' : left === 2 ? 'ربع النهائي' : left === 3 ? 'دور الـ16' : left === 4 ? 'دور الـ32' : left === 5 ? 'دور الـ64' : `الدور ${m.round + 1}`;
}

export const groupName = (g: number) => `المجموعة ${GROUP_LETTERS[g] ?? ''}`;

/** الطرف اللي فيه اللاعب */
export const sideOfUid = (t: Tour, m: TourMatch, uid: string): 'a' | 'b' | null => {
  const has = (id?: string | null) => !!id && t.entrants.find((e) => e.id === id)?.uids.includes(uid);
  return has(m.a) ? 'a' : has(m.b) ? 'b' : null;
};

// ───── البطولة العامة: التسجيل ─────

/** كم فريق تسجل (الفرق المكتملة + المنفردين نصهم) */
export function openCount(t: Tour): number {
  const reg = t.players.filter((p) => p.st === 'a').length;
  return t.spec.teamSize === 2 ? Math.floor(reg / 2) : reg;
}

const openCheck = (t: Tour, now: number): string | null => {
  if (!t.open) return 'هذي البطولة بالدعوات';
  if (t.phase !== 'invite' || now >= t.open.closeAt) return 'التسجيل انقفل';
  if (t.open.openAt && now < t.open.openAt) return 'التسجيل لسا ما انفتح';
  return null;
};

/** تسجيل لاعب لحاله */
export function registerOpen(t: Tour, uid: string, name: string, now: number): Tour | string {
  const e = openCheck(t, now); if (e) return e;
  if (t.players.some((p) => p.uid === uid && p.st === 'a')) return 'أنت مسجل';
  if (t.players.filter((p) => p.st === 'a').length + 1 > t.open!.max * t.spec.teamSize) return 'اكتمل العدد';
  return { ...t, players: [...t.players.filter((p) => p.uid !== uid), { uid, name, st: 'a' }] };
}

/** إلغاء التسجيل: لو كان في فريق، شريكه يبقى مسجل لحاله */
export function unregisterOpen(t: Tour, uid: string, now: number): Tour | string {
  const e = openCheck(t, now); if (e) return e;
  return {
    ...t,
    players: t.players.filter((p) => p.uid !== uid),
    teams: (t.teams ?? []).filter((x) => !x.includes(uid)),
    teamReqs: (t.teamReqs ?? []).filter((r) => r.from !== uid && r.to !== uid),
  };
}

/** دعوة شريك (ألعاب الفرق) */
export function requestPartner(t: Tour, from: string, fromName: string, to: string, toName: string, now: number): Tour | string {
  const e = openCheck(t, now); if (e) return e;
  if (t.spec.teamSize !== 2) return 'هذي البطولة فردي';
  if (from === to) return 'اختر شريك غيرك';
  const inTeam = (u: string) => (t.teams ?? []).some((x) => x.includes(u));
  if (inTeam(from)) return 'أنت مسجل في فريق';
  if (inTeam(to)) return `${toName} مسجل مع فريق ثاني`;
  if ((t.teamReqs ?? []).some((r) => r.from === from)) return 'عندك دعوة شراكة تنتظر الرد';
  return { ...t, teamReqs: [...(t.teamReqs ?? []).filter((r) => !(r.from === to && r.to === from)), { from, fromName, to, toName, at: now }] };
}

/** الشريك يرد: لو وافق يتسجلون كفريق على طول */
export function answerPartner(t: Tour, to: string, from: string, ok: boolean, now: number): Tour | string {
  const e = openCheck(t, now); if (e) return e;
  const r = (t.teamReqs ?? []).find((x) => x.from === from && x.to === to);
  if (!r) return 'ما فيه دعوة';
  const rest = (t.teamReqs ?? []).filter((x) => x !== r);
  if (!ok) return { ...t, teamReqs: rest };
  if ((t.teams ?? []).some((x) => x.includes(from) || x.includes(to))) return { ...t, teamReqs: rest };
  const regd = new Set(t.players.filter((p) => p.st === 'a').map((p) => p.uid));
  const adding = [from, to].filter((u) => !regd.has(u)).length;
  if (regd.size + adding > t.open!.max * 2) return 'اكتمل العدد';
  const players = [...t.players.filter((p) => p.uid !== from && p.uid !== to), { uid: from, name: r.fromName, st: 'a' as const }, { uid: to, name: r.toName, st: 'a' as const }];
  return { ...t, players, teams: [...(t.teams ?? []), [from, to]], teamReqs: rest.filter((x) => x.from !== to && x.to !== to && x.from !== from) };
}

// ───── الفورية باختيار الشركاء: كل لاعب يختار شريكه، وكل ما اكتمل فريقين تبدأ مباراتهم ─────

/** مكان الفريق في الجدول انعرف (اختيار الشركاء: الأماكن تنملي أول بأول) */
export const filledId = (t: Tour, id: string) => (t.entrants.find((e) => e.id === id)?.uids.length ?? 1) > 0;
export const pickOpen = (t: Tour) => !!t.spec.pick && !t.pickDone && (t.phase === 'invite' || t.phase === 'run');
const inTeam = (t: Tour, u: string) => (t.teams ?? []).some((x) => x.includes(u));
/** اللي وافقوا وما عندهم شريك */
export const pickSingles = (t: Tour) => t.players.filter((p) => p.st === 'a' && !inTeam(t, p.uid));

/**
 * الجدول من البداية بأماكن فاضية (عدد المقاعد): أول فريقين يتكونون يلعبون مع بعض،
 * والي بعدهم مع بعض… (خروج المغلوب: الأول ضد الثاني، الثالث ضد الرابع. المجموعات: كل ٤ مع بعض)
 */
export function pickInit(t: Tour, now: number): Tour {
  const n = t.spec.seats ?? 4;
  const entrants: TourEntrant[] = Array.from({ length: n }, (_, i) => ({ id: `e${i}`, name: '', uids: [], names: [] }));
  const ids = entrants.map((e) => e.id);
  const sp = t.spec;
  const start = now + INSTANT_START_MS;
  let matches: TourMatch[] = [];
  let groups: string[][] | undefined;
  if (sp.format === 'league') {
    roundRobin(ids).forEach((pairs, r) => pairs.forEach(([a, b], i) => matches.push({ id: `L${r}-${i}`, stage: 'L', round: r, sa: { e: a }, sb: { e: b }, at: start, bestOf: sp.bestOf, st: 'wait' })));
  } else if (sp.format === 'knockout') {
    // ترتيب البذور بحيث المباراة الأولى بين e0 وe1، والثانية بين e2 وe3…
    const order = seedOrder(n);
    const srcs: TourSrc[] = Array.from({ length: n });
    order.forEach((slot, j) => { srcs[slot] = { e: ids[j] }; });
    matches = knockout(srcs, 0, sp.bestOf, sp.finalBestOf, 'K').map((m) => ({ ...m, at: start }));
  } else {
    const g = groupCount(n);
    groups = Array.from({ length: g }, (_, gi) => ids.slice(gi * 4, gi * 4 + 4));
    let maxR = 0;
    groups.forEach((gs, gi) => roundRobin(gs).forEach((pairs, r) => {
      maxR = Math.max(maxR, r + 1);
      pairs.forEach(([a, b], i) => matches.push({ id: `G${gi}-${r}-${i}`, stage: 'G', group: gi, round: r, sa: { e: a }, sb: { e: b }, at: start, bestOf: sp.bestOf, st: 'wait' }));
    }));
    const firsts: TourSrc[] = groups.map((_, gi) => ({ g: gi, p: 0 }));
    const seconds: TourSrc[] = groups.map((_, gi) => ({ g: (gi + 1) % g, p: 1 }));
    const srcs = g === 1 ? [firsts[0], { g: 0, p: 1 }] : [...firsts, ...seconds.reverse()];
    matches.push(...knockout(srcs, maxR, sp.bestOf, sp.finalBestOf, 'K').map((m) => ({ ...m, at: start })));
  }
  for (const m of matches) {
    if (m.sa && 'e' in m.sa) m.a = m.sa.e;
    if (m.sb && 'e' in m.sb) m.b = m.sb.e;
  }
  return { ...t, entrants, matches, groups, teams: t.teams ?? [], teamReqs: [], phase: 'run' };
}

/** الفرق الجديدة تاخذ أول مكان فاضي، ومبارياتها تبدأ بعد ٣ دقايق */
export function pickPlace(t: Tour, now: number, botName0 = botName): Tour {
  const name = (u: string) => (isBotUid(u) ? botName0(u) : t.players.find((p) => p.uid === u)?.name ?? '؟');
  const placed = new Set(t.entrants.flatMap((e) => e.uids));
  const entrants = t.entrants.map((e) => ({ ...e }));
  const fresh: string[] = [];
  for (const team of t.teams ?? []) {
    if (team.some((u) => placed.has(u))) continue;
    const slot = entrants.find((e) => e.uids.length === 0);
    if (!slot) break;
    slot.uids = team; slot.names = team.map(name); slot.name = slot.names.join(' و');
    fresh.push(slot.id);
    team.forEach((u) => placed.add(u));
  }
  if (!fresh.length) return t;
  const at = now + INSTANT_START_MS;
  const matches = t.matches.map((m) => (m.st === 'wait' && (fresh.includes(m.a ?? '') || fresh.includes(m.b ?? '')) ? { ...m, at: Math.max(m.at, at) } : m));
  // اكتملت كل الأماكن: انتهى اختيار الشركاء (اللي ما ردوا ما يقدرون يدخلون)
  const full = entrants.every((e) => e.uids.length > 0);
  return resolveTour({ ...t, entrants, matches, ...(full ? { pickDone: true, teamReqs: [] } : {}) });
}

const pickErr = (t: Tour): string | null => (!t.spec.pick ? 'هذي البطولة بالقرعة' : !pickOpen(t) ? 'انتهى وقت اختيار الشركاء' : null);

/** طلب شراكة: من وافق على البطولة لأي مدعو ما عنده شريك (ولو الثاني طالبه قبل، يصيرون فريق على طول) */
export function pickRequest(t: Tour, from: string, to: string, now: number): Tour | string {
  const e = pickErr(t); if (e) return e;
  const me = t.players.find((p) => p.uid === from);
  const other = t.players.find((p) => p.uid === to);
  if (!me || me.st !== 'a') return 'وافق على البطولة أول';
  if (!other || other.st === 'd') return 'هذا اللاعب مو في البطولة';
  if (from === to) return 'اختر شريك غيرك';
  if (inTeam(t, from)) return 'عندك شريك';
  if (inTeam(t, to)) return `${other.name} صار عنده شريك`;
  if ((t.refused ?? []).some(([a, b]) => a === from && b === to)) return `${other.name} رفض طلبك قبل`;
  const reqs = t.teamReqs ?? [];
  if (reqs.some((r) => r.from === from)) return 'عندك طلب ينتظر الرد، ألغه أول';
  if (reqs.some((r) => r.from === to && r.to === from)) return pickAnswer(t, from, to, true, now);
  if (!t.entrants.some((x) => x.uids.length === 0)) return 'اكتملت الفرق';
  return { ...t, teamReqs: [...reqs, { from, fromName: me.name, to, toName: other.name, at: now }] };
}

/** الرد على طلب الشراكة: الموافقة = قبول البطولة كمان، والفريق ثابت ما يتغير */
export function pickAnswer(t: Tour, to: string, from: string, ok: boolean, now: number): Tour | string {
  const e = pickErr(t); if (e) return e;
  const reqs = t.teamReqs ?? [];
  const r = reqs.find((x) => x.from === from && x.to === to);
  if (!r) return 'الطلب انلغى';
  if (!ok) return { ...t, teamReqs: reqs.filter((x) => x !== r), refused: [...(t.refused ?? []), [from, to]] };
  if (inTeam(t, from) || inTeam(t, to)) return { ...t, teamReqs: reqs.filter((x) => x !== r) };
  if (!t.entrants.some((x) => x.uids.length === 0)) return 'اكتملت الفرق';
  const players = t.players.map((p) => (p.uid === to || p.uid === from ? { ...p, st: 'a' as const } : p));
  const rest = reqs.filter((x) => x.from !== from && x.from !== to && x.to !== from && x.to !== to);
  return pickPlace({ ...t, players, teams: [...(t.teams ?? []), [from, to]], teamReqs: rest }, now);
}

/** يلغي طلبه (عشان يطلب غيره) */
export function pickCancel(t: Tour, from: string): Tour | string {
  if (!t.spec.pick) return 'هذي البطولة بالقرعة';
  return { ...t, teamReqs: (t.teamReqs ?? []).filter((x) => x.from !== from) };
}

/** اللي طلبوه أو طلبهم وطلع من البطولة (رفض الدعوة): تنشال طلباته */
export const pickDrop = (t: Tour, uid: string): Tour => ({ ...t, teamReqs: (t.teamReqs ?? []).filter((x) => x.from !== uid && x.to !== uid) });

/**
 * بعد ٥ دقايق: اللي وافقوا وما لقوا شريك قرعة بينهم (والفردي مع روبوت)، والأماكن الباقية فرق روبوتات.
 * ما وافق أحد: تنلغي
 */
export function pickFill(t: Tour, now: number, rng: Rng): Tour {
  const singles = shuffle(pickSingles(t).map((p) => p.uid), rng);
  if (!(t.teams ?? []).length && !singles.length) return { ...t, phase: 'cancel', teamReqs: [] };
  let botN = 0;
  const bot = () => `bot:${++botN}`;
  const teams = [...(t.teams ?? [])];
  for (let i = 0; i < singles.length; i += 2) teams.push([singles[i], singles[i + 1] ?? bot()]);
  const empty = t.entrants.filter((e) => e.uids.length === 0).length - (teams.length - (t.teams ?? []).length);
  for (let i = 0; i < empty; i++) teams.push([bot(), bot()]);
  return pickPlace({ ...t, teams, teamReqs: [], pickDone: true }, now);
}
