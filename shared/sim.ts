// محاكاة النشاط («نشاط المجلس»): حسابات وطاولات تلقائية تُعرض في قسم مستقل وعليها علامة ✦،
// وما تختلط أبداً بالحقيقي: ما لها حسابات دخول ولا اتصالات ولا طاولات في نظام اللعب، وما تدخل في العدد
// الحقيقي ولا الترتيب ولا الأصدقاء ولا الدعوات.
//
// كل شي يُحسب من الوقت والإعدادات فقط (دالة صافية): ما فيه محرك يشتغل ولا شي ينحفظ غير الإعدادات،
// فالكلفة تقريباً صفر، والمحاكاة تكمل نفسها بعد أي إعادة تشغيل للخادم بدون معالجة.
import { type GameKind, type GameVariant, VARIANTS } from './games';

export interface SimConfig {
  on: boolean;
  minPlayers: number; maxPlayers: number;
  minTables: number; maxTables: number;
  /** الألعاب اللي تشملها المحاكاة (من الموجودة فقط) */
  games: GameKind[];
  /** متوسط فترة التحديث بالدقايق (كل طاولة وكل متصل يتغير على فترة قريبة منها، مو كلهم سوا) */
  everyMin: number;
  /** إعادة الضبط تغيّر البذرة: أسماء وتوزيع جديد */
  seed: number;
}

export const SIM_GAMES = Object.keys(VARIANTS) as GameKind[];

export const SIM_DEFAULT: SimConfig = {
  on: false, minPlayers: 50, maxPlayers: 90, minTables: 10, maxTables: 35, games: SIM_GAMES, everyMin: 6, seed: 1,
};

const LIMITS = { players: 150, tables: 40 } as const;
const int = (v: unknown, d: number, lo: number, hi: number) => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d;
};

/** يقبل إعدادات من لوحة التحكم ويصححها (الأدنى ما يتعدى الأعلى، والألعاب من الموجودة) */
export function cleanSimConfig(raw: Partial<Record<keyof SimConfig, unknown>>, base: SimConfig = SIM_DEFAULT): SimConfig {
  const maxPlayers = int(raw.maxPlayers, base.maxPlayers, 1, LIMITS.players);
  const minPlayers = Math.min(maxPlayers, int(raw.minPlayers, base.minPlayers, 0, LIMITS.players));
  const maxTables = int(raw.maxTables, base.maxTables, 0, LIMITS.tables);
  const minTables = Math.min(maxTables, int(raw.minTables, base.minTables, 0, LIMITS.tables));
  const games = Array.isArray(raw.games) ? SIM_GAMES.filter((g) => (raw.games as unknown[]).includes(g)) : base.games.filter((g) => SIM_GAMES.includes(g));
  return {
    on: typeof raw.on === 'boolean' ? raw.on : base.on,
    minPlayers, maxPlayers, minTables, maxTables,
    games: games.length ? games : SIM_GAMES,
    everyMin: int(raw.everyMin, base.everyMin, 2, 60),
    seed: int(raw.seed, base.seed, 1, 2 ** 31 - 1),
  };
}

// ───── أرقام عشوائية ثابتة (نفس المدخلات = نفس النتيجة) ─────
function hash(...xs: number[]): number {
  let h = 2166136261;
  for (const x of xs) { h ^= x >>> 0; h = Math.imul(h, 16777619); h ^= h >>> 13; h = Math.imul(h, 0x5bd1e995); h ^= h >>> 15; }
  return h >>> 0;
}
const unit = (...xs: number[]) => hash(...xs) / 4294967296;
function shuffled<T>(a: readonly T[], ...key: number[]): T[] {
  const out = [...a];
  for (let i = out.length - 1; i > 0; i--) { const j = Math.floor(unit(...key, i) * (i + 1)); [out[i], out[j]] = [out[j], out[i]]; }
  return out;
}

// ───── الأسماء والصور الرمزية ─────
const MALE = ['فهد', 'خالد', 'سعود', 'عبدالله', 'محمد', 'فيصل', 'تركي', 'نايف', 'بندر', 'سلطان', 'ماجد', 'راكان', 'عبدالعزيز', 'سلمان', 'يزيد', 'نواف', 'مشعل', 'متعب', 'حمد', 'عمر', 'علي', 'حسن', 'ياسر', 'مازن', 'وليد', 'طلال', 'زياد', 'عادل', 'هاني', 'سامي', 'بدر', 'غازي', 'منصور', 'ناصر', 'إبراهيم', 'يوسف', 'أحمد', 'عبدالرحمن', 'صالح', 'مساعد', 'رائد', 'أنس', 'عمار', 'معاذ', 'ثامر', 'شاهر', 'هزاع', 'جابر', 'دحام', 'مشاري', 'عناد', 'ضاري', 'مهند', 'حاتم', 'وائل', 'باسل', 'كريم', 'لؤي', 'أسامة', 'جاسم'];
const FEMALE = ['نوره', 'ساره', 'ريم', 'لمى', 'هيا', 'العنود', 'جود', 'دانة', 'شهد', 'غلا', 'رهف', 'لجين', 'مها', 'أمل', 'هند', 'منيرة', 'الجوهرة', 'نوف', 'ريما', 'وعد', 'رزان', 'لين', 'تالا', 'جنى', 'مريم', 'فاطمة', 'عائشة', 'خلود', 'أسيل', 'بشاير', 'دلال', 'روان', 'سديم', 'شوق', 'عبير', 'غادة', 'لولوة', 'مشاعل', 'نجلاء', 'هديل', 'ياسمين', 'أريج', 'بيان', 'حلا', 'رغد', 'سلمى', 'ضحى', 'عهود', 'غدير', 'لطيفة', 'ميار', 'نجود', 'هتون', 'وجدان', 'ديما', 'رنا', 'سما', 'لانا', 'جوري', 'أروى'];
const MALE_FAMILY = ['ابو', 'ابو_'];
const NUMS = ['7', '9', '11', '14', '22', '77', '99', '1', '3', '5', '10', '313'];
const AVATARS = ['🦅', '🐎', '🌙', '⭐', '🌴', '☕', '🎯', '🌹', '🦁', '🐪', '🌊', '🔥', '💎', '🍀', '🌸', '🦋', '🐺', '🏹', '⚡', '🎲', '🌵', '🍃', '🌻', '🐆', '🕊️', '🌟', '🎴', '♠️', '♥️', '♦️', '♣️', '🧿', '🏜️', '⛺', '🫖', '🌺', '🐬', '🦉', '🍂', '🌈'];
/** ألوان خلفية الصورة الرمزية (رقم يفهمه التطبيق) */
export const SIM_TONES = 12;

interface Person { name: string; avatar: string; tone: number }

/** كل الأسماء الممكنة (ثابتة الترتيب): الاسم لحاله، وبرقم، وبـ«ابو» (للشباب)، وبشرطة */
function candidates(): string[] {
  const out: string[] = [];
  for (const m of MALE) out.push(m);
  for (const f of FEMALE) out.push(f);
  for (let i = 0; i < MALE.length; i++) out.push(`${m(i)}_${NUMS[i % NUMS.length]}`, `${MALE_FAMILY[i % 2]}${MALE[(i * 7 + 3) % MALE.length]}`);
  for (let i = 0; i < FEMALE.length; i++) out.push(`${f(i)}_${NUMS[(i + 5) % NUMS.length]}`, `${f(i)}${NUMS[(i + 2) % NUMS.length]}`, `ام_${MALE[(i * 11 + 5) % MALE.length]}`);
  for (let i = 0; i < MALE.length; i++) out.push(`${m(i)}${NUMS[(i + 4) % NUMS.length]}`);
  return [...new Set(out)].filter((n) => [...n].length >= 3 && [...n].length <= 16);
  function m(i: number) { return MALE[i]; }
  function f(i: number) { return FEMALE[i]; }
}
const CANDIDATES = candidates();

/** الأشخاص بترتيب البذرة: كل شخص اسم مختلف وصورة رمزية (رمز + لون) ما تتكرر */
function people(seed: number): Person[] {
  return shuffled(CANDIDATES, seed, 1).map((name, j) => ({
    name,
    avatar: AVATARS[j % AVATARS.length],
    tone: (Math.floor(j / AVATARS.length) + j) % SIM_TONES,
  }));
}

// ───── المستوى المتغير (عدد المتصلين والطاولات) ─────
const DAY = 86_400_000;
/** رقم بين 0 و1 يتغير ببطء ونعومة: موجة يومية (الليل أكثر) + تذبذب بين فترات التحديث */
function level(t: number, period: number, ...key: number[]): number {
  const k = Math.floor(t / period), f = (t % period) / period;
  const n = unit(...key, k) * (1 - f) + unit(...key, k + 1) * f;
  // ذروة حوالي ١٠ الليل بتوقيت السعودية (19:00 UTC) وأقل شي الصبح
  const daily = 0.5 + 0.5 * Math.cos(((t % DAY) / DAY - 19 / 24) * 2 * Math.PI);
  return Math.min(1, Math.max(0, 0.55 * daily + 0.45 * n));
}
const between = (lo: number, hi: number, x: number) => Math.round(lo + (hi - lo) * x);

// ───── الشكل اللي يوصل للتطبيق ─────
export interface SimPlayer { id: string; name: string; avatar: string; tone: number; kind?: GameKind; variant?: GameVariant; tableId?: string }
export interface SimTable {
  id: string; ownerName: string; kind: GameKind; variant: GameVariant;
  status: 'playing' | 'waiting'; people: number; players: number;
  members: { name: string; role: 'player' | 'spectator' }[];
}
export interface SimState { players: SimPlayer[]; tables: SimTable[] }

/** كراسي كل لعبة (الكينكان والشايب حتى 7) */
const seatsOf = (k: GameKind) => (k === 'konkan' || k === 'shayeb' ? 7 : 4);
/** أسماء كل طاولة من مجموعتها الخاصة، فما يتكرر شخص في طاولتين أو في الطاولة والقائمة */
const BLOCK = 6;

/** الطاولة رقم lane: كل طاولة لها دورتها الخاصة (مدة وبداية مختلفة)، فما يتغيرون كلهم سوا */
function laneTable(cfg: SimConfig, pool: Person[], lane: number, t: number): (SimTable & { at: number }) | null {
  const step = cfg.everyMin * 60_000;
  // مدة الجولة بين 4 و10 أضعاف فترة التحديث، وبدايتها مزاحة
  const dur = Math.round(step * (4 + 6 * unit(cfg.seed, 2, lane)));
  const off = Math.floor(unit(cfg.seed, 3, lane) * dur);
  const k = Math.floor((t + off) / dur);
  const frac = ((t + off) % dur) / dur;
  const r = (n: number) => unit(cfg.seed, 4, lane, k, n);
  // أحياناً الطاولة تقفل بين جولة وجولة (استراحة)
  if (r(0) < 0.12) return null;
  const kind = cfg.games[Math.floor(r(1) * cfg.games.length)];
  const vs = VARIANTS[kind];
  const variant = vs[Math.floor(r(2) * vs.length)];
  // أول جزء من الجولة «في الانتظار» (يتجمعون)، والباقي «قيد اللعب»
  const waitPart = 0.12 + 0.2 * r(3);
  const status = frac < waitPart ? 'waiting' : 'playing';
  const seats = seatsOf(kind);
  // في الانتظار 1-3، قيد اللعب: الطاولة مكتملة (ولعب الكينكان والشايب 2-5)، ومعها أحياناً مشاهد
  const players = status === 'waiting' ? 1 + Math.floor(r(5) * 3)
    : seats === 7 ? 2 + Math.floor(r(5) * 4) : 4;
  const watchers = status === 'playing' && r(6) < 0.25 ? 1 : 0;
  const total = Math.min(BLOCK, players + watchers);
  const mine = shuffled(Array.from({ length: BLOCK }, (_, i) => pool[lane * BLOCK + i]), cfg.seed, 5, lane, k).slice(0, total);
  return {
    id: `sim-${lane}-${k}`, ownerName: mine[0].name, kind, variant, status,
    people: total, players: Math.min(players, total),
    members: mine.map((p, i) => ({ name: p.name, role: i < players ? 'player' : 'spectator' })),
    at: k,
  };
}

/** نشاط المجلس الآن (فاضي لو المحاكاة مطفية) */
export function simState(cfg: SimConfig, t: number): SimState {
  if (!cfg.on || cfg.maxPlayers <= 0) return { players: [], tables: [] };
  const pool = people(cfg.seed);
  const step = cfg.everyMin * 60_000;
  const target = between(cfg.minPlayers, cfg.maxPlayers, level(t, step * 3, cfg.seed, 6));
  const want = between(cfg.minTables, cfg.maxTables, level(t, step * 4, cfg.seed, 7));
  // الجالسين على الطاولات ما يتعدون 75% من المتصلين (الباقي في الرئيسية)
  const tables: SimTable[] = [];
  let seated = 0;
  for (let lane = 0; lane < cfg.maxTables && tables.length < want; lane++) {
    const tb = laneTable(cfg, pool, lane, t);
    if (!tb) continue;
    if (seated + tb.people > target * 0.75) break;
    const { at: _a, ...pub } = tb; void _a;
    tables.push(pub);
    seated += tb.people;
  }
  const byName = new Map(pool.map((p) => [p.name, p]));
  const players: SimPlayer[] = [];
  tables.forEach((tb) => tb.members.forEach((m) => {
    const p = byName.get(m.name)!;
    players.push({ id: `sim-${p.name}`, name: p.name, avatar: p.avatar, tone: p.tone, kind: tb.kind, variant: tb.variant, tableId: tb.id });
  }));
  // الباقين في الرئيسية: من مجموعة مستقلة، نافذة تمشي شخص كل فترة (واحد يطلع وواحد يدخل، مو كلهم سوا)
  const idle = pool.slice(cfg.maxTables * BLOCK);
  const need = Math.max(0, Math.min(idle.length, target - players.length));
  const w = Math.floor(t / step);
  for (let j = 0; j < need; j++) {
    const p = idle[(w + j) % idle.length];
    players.push({ id: `sim-${p.name}`, name: p.name, avatar: p.avatar, tone: p.tone });
  }
  return { players, tables };
}

/** كم شخص ممكن (للاختبار ولوحة التحكم) */
export const SIM_POOL_SIZE = CANDIDATES.length;
