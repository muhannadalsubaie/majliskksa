// محرّك لعبة الدومينو (قطع 0–6، 28 قطعة) — دوال نقية مثل محرّك البلوت، تصلح للخادم والتطبيق.
//
// القوانين — مطابقة لـ Pagat (Partnership Dominoes و Draw Dominoes) ودليل جواكر العربي:
//  • 2 أو 3 أو 4 لاعبين. مع 4: شراكة، كل لاعب وشريكه متقابلان (0 و2 ضد 1 و3).
//  • مع 4 لاعبين: لكل لاعب 7 قطع ولا يبقى "بنك"، فمن لا يملك قطعة مناسبة "يدق" (يمرّر).
//    مع 3 لاعبين: تُشال قطعة الصفر-صفر، ولكل لاعب 9 قطع، فلا يبقى بنك (من ما عنده يدق).
//    مع لاعبين اثنين (فردي): لكل لاعب 7 قطع ويبقى 14 في البنك، من لا يملك قطعة مناسبة
//    يسحب من البنك حتى يجد قطعة، ويقدر يسحب البنك كله — إن خلص البنك يدق.
//  • أول صكة يبدأها صاحب دوس الستة ويلعبه إجبارياً (إن لم يكن مع أحد — في السحب — فأعلى دوس،
//    ثم أعلى قطعة). الصكات التالية يبدأها الفائز بالصكة السابقة بأي قطعة (قاعدة جواكر).
//  • "القفل": من تخلص قطعه أولاً يأخذ (هو أو فريقه) مجموع نقاط قطع الخصوم. قطع الشريك لا تُحسب.
//  • "الانسداد" (لا أحد يستطيع اللعب): يفوز الأقل مجموعاً في يده (أو فريقه).
//    ويأخذ مجموع أيدي الخصوم كامل (بلا خصم مجموع يده)، في الفرق والفردي.
//    التعادل في الأقل: لا نقاط لأحد.
//  • الفوز بالمباراة: 100 نقطة للشراكة ولعب لاعبَين، و61 لثلاثة لاعبين (قابل للتغيير).

export type Pip = 0 | 1 | 2 | 3 | 4 | 5 | 6;
export interface Tile { a: Pip; b: Pip }
export type Side = 'left' | 'right';

export interface DominoRules {
  players: 2 | 3 | 4;
  /** هدف المباراة */
  target: number;
  /** الأربعة: فريقين (الافتراضي) أو كل واحد لنفسه (false) */
  teams?: boolean;
}

/** هدف المباراة المعتمد لكل عدد لاعبين (Pagat) */
export const defaultTarget = (players: 2 | 3 | 4) => (players === 3 ? 61 : 100);

export const DEFAULT_RULES: DominoRules = { players: 4, target: 100 };

/** كم قطعة تبقى في البنك ما تنسحب: البنك كله ينسحب (لاعبين اثنين) */
export const BONEYARD_RESERVE = 0;

/** عدد القطع لكل لاعب: 9 مع ثلاثة لاعبين، و7 غير كذا */
export const handSize = (players: number) => (players === 3 ? 9 : 7);

/** قطع التوزيع: مع ثلاثة لاعبين تُشال الصفر-صفر (27 قطعة = 9 لكل واحد) */
const dealSet = (players: number) => (players === 3 ? fullSet().filter((t) => t.a !== 0 || t.b !== 0) : fullSet());

export interface PlacedTile {
  tile: Tile;
  seat: number;
  /** الوجه الظاهر للخارج بعد وضعها (الطرف الجديد) */
  outer: Pip;
  side: Side | 'first';
}

export interface HandResult {
  /**
   * "قفل": خلصت قطع لاعب — "مسدود": لا أحد يستطيع اللعب.
   * قفلة معلنة بالزر: lock (صحيحة) / lockWrong (غلط: انلعب بعدها حجر غيّر الأطراف) —
   * ghashim: انسدّ اللعب بحجر لاعب ما أعلن القفلة
   */
  kind: 'domino' | 'blocked' | 'lock' | 'lockWrong' | 'ghashim';
  /** صاحب القفلة (المعلنة أو الغشيم) ونوعها */
  lock?: { seat: number; double: boolean };
  /** الفائز: مقعد (للفردي) — مع الفرق نحفظ مقعد اللاعب الذي قفل أو الأقل مجموعاً */
  winnerSeat: number | null;
  /** نقاط كل جانب في هذه الصكة (فريق أو لاعب) */
  points: number[];
  /** مجموع ما بقي في يد كل لاعب */
  remaining: number[];
}

export interface DominoState {
  rules: DominoRules;
  hands: Tile[][];
  boneyard: Tile[];
  /** خط اللعب من اليسار لليمين */
  line: PlacedTile[];
  turn: number;
  /** عدد الدقّات المتتالية (لاكتشاف الانسداد) */
  passes: number;
  /** نقاط المباراة لكل جانب */
  scores: number[];
  handNo: number;
  /** من يبدأ الصكة التالية */
  nextStarter: number | null;
  /** اختيار البادئ لأن معه دوس الستة (أول المباراة أو بعد قفلة)، مو لأن فريقه فاز بالصكة */
  sixStart?: boolean;
  /** chooseStarter: الفريق الفائز بالصكة السابقة يختار من يبدأ (هو أو شريكه) */
  phase: 'playing' | 'handOver' | 'matchOver' | 'chooseStarter';
  /** من يختار البادئ (في chooseStarter) */
  chooser?: number | null;
  lastHand: HandResult | null;
  /** آخر حركة (للإعلانات والمؤثرات) */
  lastMove: { seat: number; kind: 'play' | 'draw' | 'pass'; placed?: PlacedTile } | null;
  /** أعلن «قفلة» (عادي أو دبل) وبيلعب حجره الحين */
  lockCall?: { seat: number; double: boolean } | null;
  /** قفلة معلنة ولعب حجرها: تنتظر هل ينسدّ اللعب (صحيحة) أو ينلعب حجر يغيّر الأطراف (غلط) */
  lockClaim?: { seat: number; double: boolean } | null;
  /** آخر لاعب لعب حجر غيّر الأطراف (هو صاحب القفلة لو انسدّ اللعب) */
  lastChanger?: number | null;
  /** مقاعد نسخة تطبيقهم قديمة (ما فيها زر «قفلة»): ما تنحسب عليهم قفلة غشيم، ينحسب انسداد عادي */
  noLockSeats?: number[];
}

/** عقوبة القفلة الغلط (عادي / دبل) والقفلة الغشيم: لكل لاعب في الفردي، وللفريق الثاني في الفرق */
export const LOCK_WRONG = 25;
export const LOCK_WRONG_DOUBLE = 50;
export const LOCK_GHASHIM = 25;

export type DominoAction =
  | { type: 'play'; seat: number; tile: Tile; side?: Side }
  | { type: 'draw'; seat: number }
  | { type: 'pass'; seat: number }
  /** الفائز يختار من يبدأ الصكة: هو أو شريكه */
  | { type: 'starter'; seat: number; starter: number }
  /** زر «قفلة»: يعلنها قبل ما يلعب حجره (عادي أو دبل)، وما تنلغي */
  | { type: 'lock'; seat: number; double: boolean };

export class DominoError extends Error {}
const fail = (m: string): never => { throw new DominoError(m); };

export type Rng = () => number;

// ───── القطع ─────

export const pips = (t: Tile) => t.a + t.b;
export const isDouble = (t: Tile) => t.a === t.b;
export const sameTile = (x: Tile, y: Tile) => (x.a === y.a && x.b === y.b) || (x.a === y.b && x.b === y.a);
export const tileId = (t: Tile) => `${Math.max(t.a, t.b)}-${Math.min(t.a, t.b)}`;

export function fullSet(): Tile[] {
  const set: Tile[] = [];
  for (let a = 0; a <= 6; a++) for (let b = 0; b <= a; b++) set.push({ a: a as Pip, b: b as Pip });
  return set;
}

export function shuffle<T>(items: T[], rng: Rng): T[] {
  const x = [...items];
  for (let i = x.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [x[i], x[j]] = [x[j], x[i]];
  }
  return x;
}

// ───── الفرق ─────

/** عدد الجوانب: فريقان مع 4 لاعبين، وإلا كل لاعب لنفسه */
/** لعب فرق: أربعة لاعبين وما اختار المالك فردي */
export const teamPlay = (r: DominoRules) => r.players === 4 && r.teams !== false;
export const sidesCount = (r: DominoRules) => (teamPlay(r) ? 2 : r.players);
export const sideOf = (r: DominoRules, seat: number) => (teamPlay(r) ? seat % 2 : seat);
export const nextSeat = (r: DominoRules, seat: number) => (seat + 1) % r.players;

// ───── الأطراف ─────

export function ends(s: DominoState): { left: Pip; right: Pip } | null {
  if (!s.line.length) return null;
  const first = s.line[0];
  const last = s.line[s.line.length - 1];
  return { left: first.side === 'first' ? first.tile.a : first.outer, right: last.side === 'first' ? last.tile.b : last.outer };
}

/** الأطراف التي تصلح لها القطعة */
export function fits(s: DominoState, t: Tile): Side[] {
  const e = ends(s);
  if (!e) return ['left'];
  const out: Side[] = [];
  if (t.a === e.left || t.b === e.left) out.push('left');
  if (t.a === e.right || t.b === e.right) out.push('right');
  return out;
}

export function playable(s: DominoState, seat: number): Tile[] {
  if (s.phase !== 'playing' || s.turn !== seat) return [];
  // أول قطعة (حتى في أول صكة): حر، يلعب أي قطعة — صاحب دوس الستة يبدأ بأي قطعة أو يخلي شريكه يبدأ
  if (!s.line.length) return s.hands[seat];
  return s.hands[seat].filter((t) => fits(s, t).length > 0);
}

/**
 * هل هالحركة تسدّ اللعب: بعدها ما أحد يقدر يلعب حجر يغيّر الأطراف (يبقى بس دوس على نفس الرقم)،
 * والبنك فاضي. (للروبوت: يعلن القفلة قبلها بدل ما تنحسب عليه غشيم)
 */
export function locksAfter(s: DominoState, seat: number, tile: Tile, side?: Side): boolean {
  if (s.boneyard.length > BONEYARD_RESERVE) return false;
  let after: DominoState;
  try { after = applyDomino({ ...s, lockCall: null, lockClaim: null }, { type: 'play', seat, tile, side }); } catch { return false; }
  if (after.phase !== 'playing') return false;
  // نشيك يد كل لاعب كأن الدور عنده (playable ترجع فاضي لغير اللي عليه الدور: كانت تشيك اللي بعده بس،
  // فيعلن الروبوت قفلة واللي بعدها عنده حجر يغيّر الأطراف = قفلة غلط)
  return after.hands.every((_, i) => playable({ ...after, turn: i }, i).every(isDouble));
}

/** يقدر يعلن «قفلة»: دوره، وعنده قطعة يلعبها، وما فيه قفلة معلنة قائمة */
// آخر حجر في يدك ما فيه قفلة: لو قفّل اللعب ينحسب وصول (دومينو)
export const canLock = (s: DominoState, seat: number) =>
  s.phase === 'playing' && s.turn === seat && s.line.length > 0 && !s.lockCall && !s.lockClaim && playable(s, seat).length > 0 && s.hands[seat].length > 1;

export const canDraw = (s: DominoState, seat: number) =>
  s.phase === 'playing' && s.turn === seat && s.line.length > 0 && playable(s, seat).length === 0 && s.boneyard.length > BONEYARD_RESERVE;
export const canPass = (s: DominoState, seat: number) =>
  s.phase === 'playing' && s.turn === seat && s.line.length > 0 && playable(s, seat).length === 0 && s.boneyard.length <= BONEYARD_RESERVE;

/** قطعة الافتتاح الإجبارية في أول صكة: دوس الستة، أو أعلى دوس، أو أعلى قطعة */
export function openingTile(hands: Tile[][]): Tile | null {
  const all = hands.flat();
  const doubles = all.filter(isDouble).sort((x, y) => y.a - x.a);
  if (doubles.length) return doubles[0];
  return [...all].sort((x, y) => pips(y) - pips(x) || Math.max(y.a, y.b) - Math.max(x.a, x.b))[0] ?? null;
}

// ───── التوزيع ─────

/** توزيع غير عادل: لاعب عنده 6 قطع أو أكثر فيها نفس الرقم، أو 5 دوس أو أكثر */
function unfair(hands: Tile[][]): boolean {
  return hands.some((h) => h.filter(isDouble).length >= 5 || ([0, 1, 2, 3, 4, 5, 6] as Pip[]).some((v) => h.filter((t) => t.a === v || t.b === v).length >= (h.length > 7 ? 7 : 6)));
}

export function dealHand(rules: DominoRules, scores: number[], handNo: number, starter: number | null, rng: Rng): DominoState {
  // توزيع عادل: نعيد التوزيع (حتى 100 مرة) إن كان غير عادل
  const n = handSize(rules.players);
  let set = shuffle(dealSet(rules.players), rng);
  for (let i = 0; i < 100 && unfair(Array.from({ length: rules.players }, (_, k) => set.slice(k * n, k * n + n))); i++) set = shuffle(dealSet(rules.players), rng);
  const hands = Array.from({ length: rules.players }, (_, i) => set.slice(i * n, i * n + n));
  const boneyard = set.slice(rules.players * n);
  let turn = starter ?? 0;
  if (handNo === 1 || starter === null) {
    // يبدأ صاحب أعلى دوس، وإن ما فيه دوس عند أحد فصاحب أعلى مجموع نقاط في يده
    const opening = openingTile(hands)!;
    turn = isDouble(opening)
      ? hands.findIndex((h) => h.some((t) => sameTile(t, opening)))
      : hands.map((h, i) => ({ i, n: h.reduce((sum, t) => sum + pips(t), 0) })).sort((x, y) => y.n - x.n)[0].i;
  }
  return {
    rules, hands, boneyard, line: [], turn, passes: 0, scores, handNo, nextStarter: null,
    phase: 'playing', lastHand: null, lastMove: null,
  };
}

export function newMatch(rng: Rng, rules: DominoRules = DEFAULT_RULES): DominoState {
  if (rules.players < 2 || rules.players > 4 || rules.target < 1) fail('إعداد غير صالح');
  const dealt = dealHand(rules, Array(sidesCount(rules)).fill(0), 1, null, rng);
  // بداية المباراة (فرق): صاحب دوس الستة يختار يبدأ هو (بأي قطعة) أو يخلي شريكه يبدأ
  return teamPlay(rules) ? { ...dealt, phase: 'chooseStarter', chooser: dealt.turn } : dealt;
}

export function nextHand(s: DominoState, rng: Rng): DominoState {
  if (s.phase !== 'handOver') fail('الصكة لم تنته');
  // بعد أي قفلة (صحيحة أو غلط أو غشيم): يبدأ صاحب دوس الستة (مثل أول المباراة)
  const afterLock = ['lock', 'lockWrong', 'ghashim'].includes(s.lastHand?.kind ?? '');
  const dealt = dealHand(s.rules, s.scores, s.handNo + 1, afterLock ? null : s.nextStarter, rng);
  if (afterLock) return teamPlay(s.rules) ? { ...dealt, phase: 'chooseStarter', chooser: dealt.turn, sixStart: true } : dealt;
  // فاز فريق بالصكة (في الشراكة): يختار من يبدأ، هو أو شريكه
  const winner = s.lastHand?.winnerSeat ?? null;
  if (teamPlay(s.rules) && winner !== null) return { ...dealt, phase: 'chooseStarter', chooser: winner, turn: winner };
  return dealt;
}

// ───── الحركات ─────

export function applyDomino(s: DominoState, a: DominoAction): DominoState {
  if (a.type === 'starter') {
    if (s.phase !== 'chooseStarter' || s.chooser !== a.seat) fail('ليس لك اختيار البادئ');
    if (a.starter !== a.seat && a.starter !== (a.seat + 2) % 4) fail('اختر نفسك أو شريكك');
    return { ...s, phase: 'playing', chooser: null, turn: a.starter, lastMove: null };
  }
  if (s.phase !== 'playing') fail('اللعب متوقف');
  if (s.turn !== a.seat) fail('ليس دورك');
  switch (a.type) {
    case 'lock': {
      if (!canLock(s, a.seat)) fail(s.lockCall || s.lockClaim ? 'القفلة معلنة' : 'ما تقدر تعلن قفلة الحين');
      return { ...s, lockCall: { seat: a.seat, double: a.double } };
    }
    case 'play': return applyPlay(s, a.seat, a.tile, a.side);
    case 'draw': {
      if (!canDraw(s, a.seat)) fail('لا يمكنك السحب الآن');
      const [tile, ...rest] = s.boneyard;
      const hands = s.hands.map((h, i) => (i === a.seat ? [...h, tile] : h));
      return { ...s, hands, boneyard: rest, lastMove: { seat: a.seat, kind: 'draw' } };
    }
    case 'pass': {
      if (!canPass(s, a.seat)) fail('عندك قطعة تصلح، أو يمكنك السحب');
      const passes = s.passes + 1;
      const next = { ...s, passes, turn: nextSeat(s.rules, a.seat), lastMove: { seat: a.seat, kind: 'pass' as const } };
      // قفلة معلنة ودقّ كل البقية لين رجع الدور لصاحبها: القفلة صحيحة وتنتهي الصكة على طول
      // (حتى لو معه حجر يصلح، مثل اللي يوصل فيه: اختار القفلة بنفسه، فما يُجبر يلعبه)
      if (s.lockClaim && passes >= s.rules.players - 1 && next.turn === s.lockClaim.seat) return finishHand(next, 'lock', null, s.lockClaim);
      // دقّ الجميع: انسدّ اللعب — قفلة معلنة صحيحة، أو قفلة غشيم لصاحب آخر حجر غيّر الأطراف
      if (passes < s.rules.players) return next;
      if (s.lockClaim) return finishHand(next, 'lock', null, s.lockClaim);
      if (s.lastChanger != null && !(s.noLockSeats ?? []).includes(s.lastChanger)) return finishHand(next, 'ghashim', null, { seat: s.lastChanger, double: false });
      return finishHand(next, 'blocked', null);
    }
  }
}

function applyPlay(s: DominoState, seat: number, tile: Tile, side?: Side): DominoState {
  const held = s.hands[seat].find((t) => sameTile(t, tile));
  if (!held) fail('القطعة ليست معك');
  if (!playable(s, seat).some((t) => sameTile(t, tile))) fail('القطعة لا تصلح');
  const hands = s.hands.map((h, i) => (i === seat ? h.filter((t) => !sameTile(t, tile)) : h));
  let line: PlacedTile[];
  let placed: PlacedTile;
  if (!s.line.length) {
    placed = { tile: held!, seat, outer: held!.b, side: 'first' };
    line = [placed];
  } else {
    const options = fits(s, held!);
    const e = ends(s)!;
    // الطرفان بنفس الرقم: لا فرق بينهما، فلا نسأل
    const where = side && options.includes(side) ? side
      : options.length === 1 || e.left === e.right ? options[options.length - 1]
        : fail('اختر الطرف');
    const match = where === 'left' ? e.left : e.right;
    const outer = (held!.a === match ? held!.b : held!.a) as Pip;
    placed = { tile: held!, seat, outer, side: where as Side };
    line = where === 'left' ? [placed, ...s.line] : [...s.line, placed];
  }
  // الحجر يغيّر الأطراف إلا الدوس (نفس الرقم يرجع نفس الطرف)
  const changes = s.line.length === 0 || !isDouble(held!);
  const base: DominoState = { ...s, hands, line, passes: 0, turn: nextSeat(s.rules, seat), lastMove: { seat, kind: 'play', placed } };
  // لعب آخر حجر معه = وصول (دومينو) دايماً، حتى لو سدّ اللعب (الطرفين نفس الرقم) أو كان فيه قفلة معلنة:
  // الوصول يسبق القفلة
  if (!hands[seat].length) return finishHand(base, 'domino', seat);
  // قفلة معلنة وانلعب بعدها حجر غيّر الأطراف: قفلة غلط، تنتهي الصكة على طول
  if (s.lockClaim && changes) return finishHand(base, 'lockWrong', null, s.lockClaim);
  const claim = s.lockCall && s.lockCall.seat === seat ? { seat, double: s.lockCall.double } : s.lockClaim ?? null;
  const next: DominoState = { ...base, lockCall: null, lockClaim: claim, lastChanger: changes ? seat : s.lastChanger ?? null };
  // الانسداد (الصدّة) بعد أربع تمريرات متتالية فقط
  return next;
}

function finishHand(s0: DominoState, kind: HandResult['kind'], dominoSeat: number | null, lock?: { seat: number; double: boolean }): DominoState {
  const s: DominoState = { ...s0, lockCall: null, lockClaim: null, lastChanger: null };
  const r = s.rules;
  const remaining = s.hands.map((h) => h.reduce((sum, t) => sum + pips(t), 0));
  const sides = sidesCount(r);
  const sideTotals = Array(sides).fill(0);
  remaining.forEach((n, seat) => { sideTotals[sideOf(r, seat)] += n; });
  const points = Array(sides).fill(0);
  let winnerSeat: number | null = dominoSeat;
  // قفلة غلط أو غشيم: العقوبة بس (بدون نقاط الحجار) — لكل لاعب في الفردي، وللفريق الثاني في الفرق
  if ((kind === 'lockWrong' || kind === 'ghashim') && lock) {
    const fine = kind === 'ghashim' ? LOCK_GHASHIM : lock.double ? LOCK_WRONG_DOUBLE : LOCK_WRONG;
    const offender = sideOf(r, lock.seat);
    for (let i = 0; i < sides; i++) if (i !== offender) points[i] = fine;
    const scores = s.scores.map((n, i) => n + points[i]);
    return {
      ...s, scores,
      phase: scores.some((n) => n >= r.target) ? 'matchOver' : 'handOver',
      lastHand: { kind, winnerSeat: null, points, remaining, lock },
      nextStarter: null,
    };
  }
  if (kind === 'blocked' || kind === 'lock') {
    // الأقل مجموعاً (فريقاً أو لاعباً) يفوز؛ التعادل بلا نقاط
    const min = Math.min(...sideTotals);
    const winners = sideTotals.map((n, i) => (n === min ? i : -1)).filter((i) => i >= 0);
    if (winners.length === 1) {
      const side = winners[0];
      // اللاعب الأقل في الفريق الفائز يبدأ الصكة التالية
      winnerSeat = remaining.map((n, seat) => ({ n, seat })).filter((x) => sideOf(r, x.seat) === side).sort((x, y) => x.n - y.n)[0].seat;
    } else {
      winnerSeat = null;
    }
  }
  if (winnerSeat !== null) {
    const side = sideOf(r, winnerSeat);
    const losers = sideTotals.reduce((sum, n, i) => (i === side ? sum : sum + n), 0);
    // القفل والانسداد في كل الأوضاع: الفائز ياخذ مجموع أيدي الخصوم كامل (ما ينخصم منه مجموع يده)
    // قفلة دبل صحيحة: الفائز (الأقل، حتى لو مو اللي قفل) ياخذها مضاعفة
    points[side] = kind === 'lock' && lock?.double ? losers * 2 : losers;
  }
  const scores = s.scores.map((n, i) => n + points[i]);
  const done = scores.some((n) => n >= r.target);
  return {
    ...s, scores,
    phase: done ? 'matchOver' : 'handOver',
    lastHand: { kind, winnerSeat, points, remaining, ...(lock ? { lock } : {}) },
    // لا فائز (تعادل الانسداد): يبدأ من بدأ الصكة نفسها — وبعد القفلة يبدأ صاحب دوس الستة
    nextStarter: kind === 'lock' ? null : winnerSeat ?? s.line[0]?.seat ?? 0,
  };
}

/** الفائز بالمباراة (جانب) أو null */
export function matchWinner(s: DominoState): number | null {
  if (s.phase !== 'matchOver') return null;
  const max = Math.max(...s.scores);
  return s.scores.indexOf(max);
}
