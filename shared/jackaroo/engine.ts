// محرّك لعبة الجاكارو — دوال نقية تصلح للخادم والتطبيق (مثل محرك البلوت).
//
// القوانين (حسب قوانين جواكر الكلاسيكية، والفروقات بين المجالس خيارات في JackarooRules):
//  • 4 لاعبين، فريقان: كل لاعب وشريكه متقابلان (0 و2 ضد 1 و3). لكل لاعب 4 أحجار.
//    أو لاعبين / ثلاثة: كل واحد لنفسه (seats = المقاعد اللي تلعب)، وأول من يدخل أحجاره الأربعة يفوز.
//  • ورقة لعب واحدة 52 ورقة بلا جوكر. التوزيع 4 ثم 4 ثم 5 أوراق لكل لاعب (= 52)، ثم تُخلط من جديد.
//  • كل دور: تلعب ورقة واحدة. إن كان عندك لعب صالح يجب أن تلعب؛ وإن لم يكن "تحرق" ورقة.
//  • الأحجار: في "البيت" ← تنزل لـ"القاعدة" (أول خانة لك على المسار) ← تلف المسار ← تدخل
//    "منطقة الأمان" (4 خانات). الفريق الذي يُدخل أحجاره الثمانية كلها منطقة الأمان يفوز.
//  • الأوراق:
//      أص: إنزال حجر من البيت، أو التقدم 1 أو 11.     شايب: إنزال حجر من البيت (أو 13 إن فُعّل الخيار).
//      بنت: 12.     ولد: تبديل حجر لك بحجر لاعب آخر على المسار.
//      10: التقدم 10، أو إجبار اللاعب التالي أن يحرق ورقة ويضيع دوره.
//      7: تقسيمها خطوات بين حجرين (مثلاً 5 و2) أو كلها لحجر.     5: تحريك أي حجر على اللوحة 5 للأمام (حتى حجر الخصم)، إلا حجر غيرك اللي لسا على قاعدته.
//      4: الرجوع 4 خطوات للخلف.     9، 8، 6، 3، 2: التقدم بقيمتها.
//  • الحجر على قاعدته (نزل للتو) محمي: لا يُتخطّى ولا يُؤكل ولا يُبدَّل.
//  • من يقف على حجر غيره (حتى شريكه) يرجعه لبيته. لا يجوز الوقوف على حجرك.
//  • لا يُتخطّى حجر داخل منطقة الأمان، والدخول إليها بالعدد المضبوط فقط.
//  • من أدخل أحجاره الأربعة منطقة الأمان يلعب بأوراقه أحجار شريكه.
//
// نسخة "الكمبلكس" (complex: true) تغيّر هذه الأوراق فقط:
//      شايب: إنزال حجر، أو 13 خطوة **يأكل كل حجر يمر عليه أو يقف عليه** (إلا الحجر المحمي على قاعدته: ما يتخطاه).
//      ولد أحمر (♥ ♦): 11 خطوة.     ولد أسود (♠ ♣): تبديل.
//      بنت حمراء: 12 خطوة.     بنت سوداء: اللاعب التالي يحرق ورقة تختارها أنت من أوراقه المقلوبة.

export type Suit = 'S' | 'H' | 'D' | 'C';
export type Rank = 'A' | 'K' | 'Q' | 'J' | '10' | '9' | '8' | '7' | '6' | '5' | '4' | '3' | '2';
export interface Card { rank: Rank; suit: Suit }

export interface JackarooRules {
  /** عدد خانات المسار لكل لاعب (المسار كله = 4 × هذا) */
  segment: number;
  /** الشايب يتقدم 13 أيضاً (في كثير من المجالس؛ وفي الكمبلكس دائماً) */
  kingThirteen: boolean;
  /** نسخة الكمبلكس */
  complex: boolean;
}
export const DEFAULT_RULES: JackarooRules = { segment: 19, kingThirteen: true, complex: false };
export const COMPLEX_RULES: JackarooRules = { segment: 19, kingThirteen: true, complex: true };

export const isRed = (c: Card) => c.suit === 'H' || c.suit === 'D';

export const SAFE_SIZE = 4;
export const PLAYERS = 4;

export type Marble =
  | { zone: 'home' }
  | { zone: 'track'; pos: number } // موضع مطلق على المسار
  | { zone: 'safe'; pos: number }; // 0..3

export interface MarbleRef { owner: number; index: number }

export type MoveSpec =
  | { kind: 'out'; marble: MarbleRef }
  | { kind: 'forward'; marble: MarbleRef; steps: number }
  | { kind: 'back'; marble: MarbleRef; steps: number }
  | { kind: 'swap'; mine: MarbleRef; other: MarbleRef }
  | { kind: 'split'; parts: { marble: MarbleRef; steps: number }[] }
  | { kind: 'skipNext' }
  /** السبعة: نزلت على الأرض، والأحجار تنختار بعدها (بلا تراجع) */
  | { kind: 'open' }
  /** شايب الكمبلكس: 13 خطوة يأكل كل ما يمر عليه */
  | { kind: 'kingRun'; marble: MarbleRef; steps: number }
  /** بنت سوداء (كمبلكس): التالي يحرق ورقة تختارها من أوراقه المقلوبة (index = ترتيبها) */
  | { kind: 'discardNext'; index: number };

export interface LegalMove { card: Card; move: MoveSpec }

export interface MoveRecord {
  seat: number;
  card: Card;
  move: MoveSpec | null; // null = حرق
  captured: MarbleRef[];
  enteredSafe: MarbleRef[];
  /** الورقة التي أُحرقت من يد التالي (البنت السوداء) */
  discarded?: Card;
  /** السبعة: first = نزلت الورقة، rest = حركة حجر منها والورقة نازلة من قبل */
  seven?: 'first' | 'rest';
}

export interface JackarooState {
  rules: JackarooRules;
  marbles: Marble[][];
  hands: Card[][];
  deck: Card[];
  /** أوراق ملعوبة ومحروقة */
  pile: Card[];
  dealer: number;
  /** رقم التوزيعة داخل الورقة (0: 4 أوراق، 1: 4، 2: 5) */
  dealNo: number;
  turn: number;
  /** على هذا اللاعب أن يحرق ورقة (بسبب عشرة الخصم) ثم يضيع دوره */
  forcedBurn: number | null;
  phase: 'playing' | 'over';
  winnerTeam: number | null;
  lastMove: MoveRecord | null;
  /** المقاعد اللي تلعب (بالترتيب). بدونها = الأربعة */
  seats?: number[];
  /** فريقين (4 لاعبين). لاعبين أو ثلاثة: كل واحد لنفسه */
  teams?: boolean;
  /** الفائز في اللعب الفردي (رقم المقعد) */
  winner?: number | null;
  /** لاعبون ما عندهم أي لعب صالح بكل أوراقهم: انحرقت أوراقهم تلقائياً وتجاوزهم الدور لين التوزيعة الجاية */
  autoBurned?: number[] | null;
  /**
   * السبعة على الأرض: marble = null لسا ما مشى أي حجر (left = 7). وبعدها مشى الحجر الأول (marble) والدور باقي عند نفس اللاعب لين يمشي حجر ثاني بالباقي (left).
   * next = الأحجار اللي تقدر تكمل، وthen = الحجر المختار من قبل (الروبوت، والتطبيق القديم اللي يرسل التقسيمة كاملة).
   */
  seven?: { card: Card; marble: MarbleRef | null; left: number; next: MarbleRef[]; then?: MarbleRef } | null;
}

export type JackarooAction =
  | { type: 'play'; seat: number; card: Card; move: MoveSpec }
  | { type: 'burn'; seat: number; card: Card };

export class JackarooError extends Error {}
const fail = (m: string): never => { throw new JackarooError(m); };
export type Rng = () => number;

// ───── أساسيات ─────

export const teamOf = (seat: number) => seat % 2;
export const partnerOf = (seat: number) => (seat + 2) % PLAYERS;
/** الدور يمشي للي على يمينك في الشاشة (مثل البلوت)، وخانات اللوحة على ترتيب المقاعد كما هي */
export const nextSeat = (seat: number) => (seat + PLAYERS - 1) % PLAYERS;
/** المقاعد اللي تلعب */
export const activeSeats = (s: JackarooState) => s.seats ?? [0, 1, 2, 3];
export const isTeams = (s: JackarooState) => s.teams !== false && activeSeats(s).length === 4;
/** اللاعب التالي اللي يلعب (يتخطى المقاعد الفاضية) */
export function nextPlayer(s: JackarooState, seat: number): number {
  const act = activeSeats(s);
  for (let k = 1; k <= PLAYERS; k++) { const n = (seat + PLAYERS - k) % PLAYERS; if (act.includes(n)) return n; }
  return seat;
}
/** الجهة: الفريق (4 لاعبين) أو اللاعب نفسه (فردي) */
export const sideOf = (s: JackarooState, seat: number) => (isTeams(s) ? teamOf(seat) : seat);
export const trackLen = (r: JackarooRules) => r.segment * PLAYERS;
export const startOf = (r: JackarooRules, owner: number) => owner * r.segment;
export const sameCard = (a: Card, b: Card) => a.rank === b.rank && a.suit === b.suit;

/** كم قطع الحجر من مساره (0 = على قاعدته) */
export const progressOf = (r: JackarooRules, owner: number, pos: number) => (pos - startOf(r, owner) + trackLen(r)) % trackLen(r);

export function fullDeck(): Card[] {
  const ranks: Rank[] = ['A', 'K', 'Q', 'J', '10', '9', '8', '7', '6', '5', '4', '3', '2'];
  return (['S', 'H', 'D', 'C'] as Suit[]).flatMap((suit) => ranks.map((rank) => ({ rank, suit })));
}

export function shuffle<T>(xs: T[], rng: Rng): T[] {
  const a = [...xs];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/**
 * توزيعات الدستة (٥٢) حسب عدد اللاعبين: البداية عند نفس اللاعب طولها، وبعد ما تخلص تنتقل للي بعده.
 * ثلاثة لاعبين: آخر توزيعة ناقصها ورقتين، تتكمل بورق عشوائي.
 */
const DEAL_SIZES: Record<number, number[]> = { 4: [4, 4, 5], 3: [4, 4, 5, 5], 2: [4, 4, 5, 4, 4, 5] };

function deal(s: JackarooState, rng: Rng): JackarooState {
  let deck = s.deck;
  let pile = s.pile;
  let dealer = s.dealer;
  let dealNo = s.dealNo;
  const act = activeSeats(s);
  const sizes = DEAL_SIZES[act.length] ?? DEAL_SIZES[4];
  if (dealNo >= sizes.length || !deck.length) {
    // ورقة جديدة: نخلط كل الأوراق، وينتقل التوزيع للاعب التالي
    deck = shuffle(fullDeck(), rng);
    pile = [];
    dealNo = 0;
    dealer = nextPlayer(s, dealer);
  }
  const n = sizes[dealNo];
  // الباقي ما يكفي الكل: نكمله بورق عشوائي (مو من الباقي نفسه، فما تتكرر ورقة في اليد)
  const short = n * act.length - deck.length;
  if (short > 0) deck = shuffle([...deck, ...shuffle(fullDeck().filter((c) => !deck.some((d) => sameCard(d, c))), rng).slice(0, short)], rng);
  // المقاعد الفاضية ما ياخذون أوراق
  const hands = Array.from({ length: PLAYERS }, (_, i) => {
    const k = act.indexOf(i);
    return k < 0 ? [] : deck.slice(k * n, k * n + n);
  });
  return { ...s, hands, deck: deck.slice(n * act.length), pile, dealer, dealNo: dealNo + 1, turn: nextPlayer(s, dealer), forcedBurn: null };
}

export function newGame(rng: Rng, rules: JackarooRules = DEFAULT_RULES, seats: number[] = [0, 1, 2, 3]): JackarooState {
  const act = [...seats].sort((a, b) => a - b);
  const s: JackarooState = {
    rules,
    marbles: Array.from({ length: PLAYERS }, () => Array.from({ length: 4 }, () => ({ zone: 'home' }) as Marble)),
    hands: [], deck: [], pile: [], dealer: act[2 % act.length], dealNo: Infinity, // المقعد الأول يبدأ أول دستة
    turn: act[0], forcedBurn: null, phase: 'playing', winnerTeam: null, lastMove: null,
    ...(act.length < 4 ? { seats: act, teams: false, winner: null } : {}),
  };
  return burnStuck(deal(s, rng), rng, []);
}

/**
 * اللي عليه الدور وكل أحجاره في البيت وما يقدر يلعب أي ورقة (ما عنده أص ولا شايب):
 * تنحرق أوراقه كلها تلقائياً ويتجاوزه الدور على طول لين التوزيعة الجاية. ويتكرر على اللي بعده.
 * لو عنده ولو حجر واحد برا البيت: ما تنحرق تلقائياً، هو يختار الورقة اللي يحرقها بنفسه.
 */
function burnStuck(s: JackarooState, rng: Rng, burned: number[]): JackarooState {
  let next = s;
  for (let guard = 0; guard < PLAYERS * 2 && next.phase === 'playing'; guard++) {
    const t = next.turn;
    if (next.hands[t].length === 0 || next.forcedBurn === t || legalMoves(next, t).length > 0) break;
    if (next.marbles[t].some((m) => m.zone !== 'home')) break;
    next = { ...next, pile: [...next.pile, ...next.hands[t]], hands: next.hands.map((h, i) => (i === t ? [] : h)), turn: nextPlayer(next, t) };
    burned.push(t);
    if (next.hands.every((h) => h.length === 0)) { next = deal(next, rng); continue; }
    while (next.hands[next.turn].length === 0) next.turn = nextPlayer(next, next.turn);
  }
  return burned.length ? { ...next, autoBurned: burned } : next;
}

// ───── المواضع ─────

/** من على هذه الخانة من المسار */
function occupantAt(s: JackarooState, pos: number): MarbleRef | null {
  for (let owner = 0; owner < PLAYERS; owner++) {
    const i = s.marbles[owner].findIndex((m) => m.zone === 'track' && m.pos === pos);
    if (i >= 0) return { owner, index: i };
  }
  return null;
}

/** حجر جالس على قاعدته: محمي، لا يُتخطّى ولا يُؤكل ولا يُبدَّل */
function protectedAt(s: JackarooState, pos: number): boolean {
  const o = occupantAt(s, pos);
  return !!o && pos === startOf(s.rules, o.owner);
}

export const isFinished = (s: JackarooState, owner: number) => s.marbles[owner].every((m) => m.zone === 'safe');

/** الأحجار التي يحرّكها هذا اللاعب: أحجاره، وإن أنهاها كلها فأحجار شريكه */
export function controlledOwner(s: JackarooState, seat: number): number {
  return isTeams(s) && isFinished(s, seat) ? partnerOf(seat) : seat;
}

const marble = (s: JackarooState, r: MarbleRef) => s.marbles[r.owner][r.index];

function setMarble(s: JackarooState, r: MarbleRef, m: Marble): JackarooState {
  const marbles = s.marbles.map((row, o) => (o === r.owner ? row.map((x, i) => (i === r.index ? m : x)) : row));
  return { ...s, marbles };
}

interface StepResult { state: JackarooState; captured: MarbleRef[]; enteredSafe: boolean }

/**
 * يحرك حجراً للأمام: يرجع null إن كانت الحركة غير ممكنة. burn = شايب الكمبلكس (يأكل ما يمر عليه).
 * byOther = حرّكه لاعب غير صاحبه (الخمسة): ما يدخل منطقة أمان صاحبه، يكمل على المسار ويلف لفة ثانية،
 * والحجر اللي داخل منطقة الأمان ما يتحرك (محمي).
 */
function stepForward(s: JackarooState, ref: MarbleRef, steps: number, burn = false, byOther = false): StepResult | null {
  const m = marble(s, ref);
  const L = trackLen(s.rules);
  if (m.zone === 'home' || steps <= 0) return null;
  if (byOther) {
    if (m.zone !== 'track') return null;
    for (let k = 1; k < steps; k++) if (protectedAt(s, (m.pos + k) % L)) return null;
    const pos = (m.pos + steps) % L;
    if (protectedAt(s, pos)) return null;
    const occ = occupantAt(s, pos);
    if (occ && occ.owner === ref.owner) return null; // ما يوقف على حجر لنفس صاحبه
    let next = s;
    const captured: MarbleRef[] = [];
    if (occ) { next = setMarble(next, occ, { zone: 'home' }); captured.push(occ); }
    return { state: setMarble(next, ref, { zone: 'track', pos }), captured, enteredSafe: false };
  }
  if (m.zone === 'safe') {
    const to = m.pos + steps;
    if (to >= SAFE_SIZE) return null;
    for (let p = m.pos + 1; p <= to; p++) if (s.marbles[ref.owner].some((x) => x.zone === 'safe' && x.pos === p)) return null;
    return { state: setMarble(s, ref, { zone: 'safe', pos: to }), captured: [], enteredSafe: false };
  }
  const prog = progressOf(s.rules, ref.owner, m.pos);
  const target = prog + steps;
  // المسار حتى نهاية لفّته (تقدّم حتى L−1)، ثم منطقة الأمان
  const trackSteps = Math.min(target, L - 1) - prog;
  let s2 = s;
  const burned: MarbleRef[] = [];
  for (let k = 1; k <= trackSteps; k++) {
    const pos = (m.pos + k) % L;
    // الحجر على قاعدته (نزل للتو) ما يُتخطّى ولا يُؤكل — حتى بشايب الكمبلكس
    if (protectedAt(s, pos)) return null;
    if (burn) {
      // شايب الكمبلكس: كل حجر يمر عليه يرجع لبيته، حتى أحجارك (والحجر الأخير يُعامل عند الوقوف)
      const occ = k < trackSteps || target > L - 1 ? occupantAt(s2, pos) : null;
      if (occ) { s2 = setMarble(s2, occ, { zone: 'home' }); burned.push(occ); }
    }
  }
  if (target <= L - 1) {
    const pos = (m.pos + steps) % L;
    const occ = occupantAt(s2, pos); // حتى حجرك: تختار توقف عليه فيرجع للبيت
    let next = s2;
    const captured: MarbleRef[] = [...burned];
    if (occ) { next = setMarble(next, occ, { zone: 'home' }); captured.push(occ); }
    return { state: setMarble(next, ref, { zone: 'track', pos }), captured, enteredSafe: false };
  }
  if (burned.length) s = s2;
  // دخول منطقة الأمان بالعدد المضبوط، بلا تخطي حجر فيها
  const safePos = target - L;
  if (safePos >= SAFE_SIZE) return null;
  for (let p = 0; p <= safePos; p++) if (s.marbles[ref.owner].some((x) => x.zone === 'safe' && x.pos === p)) return null;
  return { state: setMarble(s, ref, { zone: 'safe', pos: safePos }), captured: burned, enteredSafe: true };
}

function stepBack(s: JackarooState, ref: MarbleRef, steps: number): StepResult | null {
  const m = marble(s, ref);
  if (m.zone !== 'track') return null;
  const L = trackLen(s.rules);
  for (let k = 1; k <= steps; k++) {
    const pos = (m.pos - k + L) % L;
    if (protectedAt(s, pos)) return null;
  }
  const pos = (m.pos - steps + L) % L;
  const occ = occupantAt(s, pos);
  let next = s;
  const captured: MarbleRef[] = [];
  if (occ) { next = setMarble(next, occ, { zone: 'home' }); captured.push(occ); }
  return { state: setMarble(next, ref, { zone: 'track', pos }), captured, enteredSafe: false };
}

function takeOut(s: JackarooState, ref: MarbleRef): StepResult | null {
  if (marble(s, ref).zone !== 'home') return null;
  const pos = startOf(s.rules, ref.owner);
  const occ = occupantAt(s, pos);
  if (occ && occ.owner === ref.owner) return null;
  let next = s;
  const captured: MarbleRef[] = [];
  if (occ) { next = setMarble(next, occ, { zone: 'home' }); captured.push(occ); }
  return { state: setMarble(next, ref, { zone: 'track', pos }), captured, enteredSafe: false };
}

function swap(s: JackarooState, a: MarbleRef, b: MarbleRef): StepResult | null {
  const ma = marble(s, a);
  const mb = marble(s, b);
  if (a.owner === b.owner || ma.zone !== 'track' || mb.zone !== 'track') return null;
  if (protectedAt(s, ma.pos) || protectedAt(s, mb.pos)) return null;
  let next = setMarble(s, a, { zone: 'track', pos: mb.pos });
  next = setMarble(next, b, { zone: 'track', pos: ma.pos });
  return { state: next, captured: [], enteredSafe: false };
}

// ───── الأوراق ─────

const FORWARD: Partial<Record<Rank, number[]>> = {
  A: [1, 11], Q: [12], '10': [10], '9': [9], '8': [8], '6': [6], '3': [3], '2': [2],
};

const refsOf = (owner: number): MarbleRef[] => [0, 1, 2, 3].map((index) => ({ owner, index }));

/** كل الحركات الممكنة بهذه الورقة لهذا اللاعب */
export function movesForCard(s: JackarooState, seat: number, card: Card): MoveSpec[] {
  return s.seven ? [] : cardMoves(s, seat, card); // السبعة على الأرض: ما تنلعب ورقة لين تكمل
}

function cardMoves(s: JackarooState, seat: number, card: Card): MoveSpec[] {
  const owner = controlledOwner(s, seat);
  const mine = refsOf(owner);
  const out: MoveSpec[] = [];
  const can = (r: StepResult | null) => r !== null;
  const forward = (steps: number, refs = mine) => {
    for (const marble of refs) if (can(stepForward(s, marble, steps, false, marble.owner !== owner))) out.push({ kind: 'forward', marble, steps });
  };
  if (card.rank === 'A' || card.rank === 'K') {
    const home = mine.find((r) => s.marbles[r.owner][r.index].zone === 'home');
    if (home && can(takeOut(s, home))) out.push({ kind: 'out', marble: home });
  }
  const complex = s.rules.complex;
  if (card.rank === 'K' && complex) {
    for (const marble of mine) if (can(stepForward(s, marble, 13, true))) out.push({ kind: 'kingRun', marble, steps: 13 });
  } else if (card.rank === 'K' && s.rules.kingThirteen) forward(13);
  if (complex && card.rank === 'J' && isRed(card)) forward(11);
  if (complex && card.rank === 'Q' && !isRed(card)) {
    // البنت السوداء: تختار ورقة من أوراق التالي المقلوبة
    const n = s.hands[nextPlayer(s, seat)]?.length ?? 0;
    for (let index = 0; index < n; index++) out.push({ kind: 'discardNext', index });
  } else {
    for (const n of FORWARD[card.rank] ?? []) forward(n);
  }
  if (card.rank === '10') out.push({ kind: 'skipNext' });
  if (card.rank === '5') {
    // الخمسة: أي حجر على اللوحة (أحجارك أو الشريك أو الخصم)، إلا حجر غيرك اللي لسا على قاعدته
    // (نزل للتو وما تحرك). حجرك أنت يتحرك حتى من قاعدته
    const movable = (r: MarbleRef) => {
      if (r.owner === owner) return true;
      const m = s.marbles[r.owner][r.index];
      return !(m.zone === 'track' && m.pos === startOf(s.rules, r.owner));
    };
    forward(5, [0, 1, 2, 3].flatMap(refsOf).filter(movable));
  }
  if (card.rank === '4') {
    for (const marble of mine) if (can(stepBack(s, marble, 4))) out.push({ kind: 'back', marble, steps: 4 });
  }
  if (card.rank === 'J' && !(complex && isRed(card))) {
    for (const a of mine) for (let o = 0; o < PLAYERS; o++) {
      if (o === owner) continue;
      for (const b of refsOf(o)) if (can(swap(s, a, b))) out.push({ kind: 'swap', mine: a, other: b });
    }
  }
  if (card.rank === '7') {
    forward(7);
    for (let a = 1; a <= 6; a++) {
      for (const x of mine) for (const y of mine) {
        if (x.index >= y.index) continue;
        const first = stepForward(s, x, a);
        if (first && stepForward(first.state, y, 7 - a)) out.push({ kind: 'split', parts: [{ marble: x, steps: a }, { marble: y, steps: 7 - a }] });
        const firstY = stepForward(s, y, 7 - a);
        if (a !== 7 - a && firstY && stepForward(firstY.state, x, a)) {
          // نفس التقسيم بترتيب آخر قد يختلف أثره (أكل/حجب): نضيفه إن لم يكن مكرراً
          out.push({ kind: 'split', parts: [{ marble: y, steps: 7 - a }, { marble: x, steps: a }] });
        }
      }
    }
  }
  return out;
}

/** السبعة على الأرض: كل حركاتها، أو (بعد الأول) كل حجر يقدر يمشي بالباقي */
const sevenMoves = (s: JackarooState, k: NonNullable<JackarooState['seven']>): LegalMove[] =>
  !k.marble ? cardMoves(s, s.turn, k.card).map((move) => ({ card: k.card, move })) : k.next.map((marble) => ({ card: k.card, move: { kind: 'forward', marble, steps: k.left } }));

export function legalMoves(s: JackarooState, seat: number): LegalMove[] {
  if (s.phase !== 'playing' || s.turn !== seat || s.forcedBurn === seat) return [];
  if (s.seven) return sevenMoves(s, s.seven);
  return s.hands[seat].flatMap((card) => movesForCard(s, seat, card).map((move) => ({ card, move })));
}

/** لا لعب صالح بأي ورقة: يحرق ورقة */
export const mustBurn = (s: JackarooState, seat: number) =>
  s.phase === 'playing' && s.turn === seat && s.hands[seat].length > 0 && (s.forcedBurn === seat || legalMoves(s, seat).length === 0);

const sameRef = (a: MarbleRef, b: MarbleRef) => a.owner === b.owner && a.index === b.index;
export function sameMove(a: MoveSpec, b: MoveSpec): boolean {
  if (a.kind !== b.kind) return false;
  switch (a.kind) {
    case 'out': return sameRef(a.marble, (b as typeof a).marble);
    case 'forward': case 'back': return sameRef(a.marble, (b as typeof a).marble) && a.steps === (b as typeof a).steps;
    case 'swap': return sameRef(a.mine, (b as typeof a).mine) && sameRef(a.other, (b as typeof a).other);
    case 'split': {
      const p = (b as typeof a).parts;
      return a.parts.length === p.length && a.parts.every((x, i) => sameRef(x.marble, p[i].marble) && x.steps === p[i].steps);
    }
    case 'skipNext': case 'open': return true;
    case 'kingRun': return sameRef(a.marble, (b as typeof a).marble) && a.steps === (b as typeof a).steps;
    case 'discardNext': return a.index === (b as typeof a).index;
  }
}

// ───── تطبيق الحركة ─────

function execute(s: JackarooState, move: MoveSpec): { state: JackarooState; captured: MarbleRef[]; enteredSafe: MarbleRef[] } {
  const captured: MarbleRef[] = [];
  const enteredSafe: MarbleRef[] = [];
  const apply = (st: JackarooState, r: StepResult | null, who?: MarbleRef): JackarooState => {
    if (!r) fail('حركة غير صالحة');
    captured.push(...r!.captured);
    if (r!.enteredSafe && who) enteredSafe.push(who);
    return r!.state;
  };
  switch (move.kind) {
    case 'out': return { state: apply(s, takeOut(s, move.marble)), captured, enteredSafe };
    // الخمسة على حجر غيرك: ما يدخل منطقة أمان صاحبه (يكمل اللفة)
    case 'forward': return { state: apply(s, stepForward(s, move.marble, move.steps, false, !s.seven && move.marble.owner !== controlledOwner(s, s.turn)), move.marble), captured, enteredSafe };
    case 'back': return { state: apply(s, stepBack(s, move.marble, move.steps)), captured, enteredSafe };
    case 'swap': return { state: apply(s, swap(s, move.mine, move.other)), captured, enteredSafe };
    case 'split': {
      let st = s;
      for (const p of move.parts) st = apply(st, stepForward(st, p.marble, p.steps), p.marble);
      return { state: st, captured, enteredSafe };
    }
    case 'kingRun': return { state: apply(s, stepForward(s, move.marble, move.steps, true), move.marble), captured, enteredSafe };
    case 'skipNext': case 'open': return { state: s, captured, enteredSafe };
    case 'discardNext': return { state: s, captured, enteredSafe };
  }
}

/** وين توصل الأحجار لو انلعبت الحركة (لنص الخيارات)؛ null لو ما تنفع */
export function previewMove(s: JackarooState, move: MoveSpec): JackarooState | null {
  try { return execute(s, move).state; } catch { return null; }
}

/** أول نص السبعة: حجر يمشي أقل من 7، ولازم يكون فيه حجر ثاني يقدر يمشي بالباقي بعده. null = مو هالنوع */
function sevenFirst(s: JackarooState, a: Extract<JackarooAction, { type: 'play' }>): JackarooState | null {
  const m = a.move;
  if (s.seven?.marble || a.card.rank !== '7') return null;
  const down = !!s.seven;
  const card = down ? s.seven!.card : s.hands[a.seat].find((c) => sameCard(c, a.card))!;
  const hands = down ? s.hands : s.hands.map((h, i) => (i === a.seat ? h.filter((c) => !sameCard(c, a.card)) : h));
  const pile = down ? s.pile : [...s.pile, card];
  if (m.kind === 'open') {
    // نزّل السبعة بس: يختار الأحجار بعدها
    if (down || !cardMoves(s, a.seat, card).length) return fail('حركة غير صالحة');
    return { ...s, hands, pile, autoBurned: null, seven: { card, marble: null, left: 7, next: [] }, lastMove: { seat: a.seat, card, move: { kind: 'open' }, captured: [], enteredSafe: [], seven: 'first' } };
  }
  if (m.kind !== 'forward' || !m.marble || m.steps === 7) return null;
  const next: MarbleRef[] = [];
  let marble: MarbleRef | null = null;
  for (const x of cardMoves(s, a.seat, card)) {
    if (x.kind !== 'split' || !sameRef(x.parts[0].marble, m.marble) || x.parts[0].steps !== m.steps) continue;
    marble = x.parts[0].marble;
    next.push(x.parts[1].marble);
  }
  if (!marble) return fail('حركة غير صالحة');
  const steps = m.steps;
  const r = execute(s, { kind: 'forward', marble, steps });
  return {
    ...r.state, autoBurned: null,
    hands, pile,
    seven: { card, marble, left: 7 - steps, next: next.sort((x, y) => x.index - y.index) },
    lastMove: { seat: a.seat, card, move: { kind: 'forward', marble, steps }, captured: r.captured, enteredSafe: r.enteredSafe, seven: down ? 'rest' : 'first' },
  };
}

export function applyJackaroo(s: JackarooState, a: JackarooAction, rng: Rng): JackarooState {
  if (s.phase !== 'playing') fail('انتهت اللعبة');
  if (s.turn !== a.seat) fail('ليس دورك');
  const rest = s.seven;
  const inHand = rest ? sameCard(rest.card, a.card) : s.hands[a.seat].find((c) => sameCard(c, a.card));
  if (!inHand) fail('الورقة ليست معك');
  const hands = s.hands.map((h, i) => (i === a.seat && !rest ? h.filter((c) => !sameCard(c, a.card)) : h));
  let next: JackarooState;
  let record: MoveRecord;
  if (a.type === 'burn') {
    if (!mustBurn(s, a.seat)) fail('عندك لعب صالح، لا يجوز الحرق');
    next = { ...s, hands, pile: [...s.pile, a.card], forcedBurn: null };
    record = { seat: a.seat, card: a.card, move: null, captured: [], enteredSafe: [] };
  } else {
    if (s.forcedBurn === a.seat) fail('عليك أن تحرق ورقة');
    const half = sevenFirst(s, a);
    if (half) return half;
    // ننفذ الحركة اللي ولّدها الخادم نفسها (مو اللي أرسلها التطبيق)، عشان ما يتسلل أي حقل غيّره التطبيق
    const move = (rest ? sevenMoves(s, rest).map((m) => m.move) : movesForCard(s, a.seat, a.card)).find((m) => sameMove(m, a.move));
    if (!move) fail('حركة غير صالحة');
    const legal = move!;
    const r = execute(s, legal);
    next = { ...r.state, hands, pile: rest ? s.pile : [...s.pile, a.card] };
    record = { seat: a.seat, card: a.card, move: legal, captured: r.captured, enteredSafe: r.enteredSafe, ...(rest ? { seven: 'rest' as const } : {}) };
    next.seven = null;
    // العشرة: اللاعب التالي يحرق ورقة ويضيع دوره
    if (legal.kind === 'skipNext' && hands[nextPlayer(s, a.seat)].length > 0) next.forcedBurn = nextPlayer(s, a.seat);
    // البنت السوداء (كمبلكس): الورقة المختارة من أوراق التالي تُحرق (دوره لا يضيع)
    if (legal.kind === 'discardNext') {
      const victim = nextPlayer(s, a.seat);
      const idx = legal.index;
      const lost = next.hands[victim][idx];
      if (lost) {
        next.hands = next.hands.map((h, i) => (i === victim ? h.filter((_, j) => j !== idx) : h));
        next.pile = [...next.pile, lost];
        record.discarded = lost;
      }
    }
  }
  next.lastMove = record;
  next.autoBurned = null;
  // فاز فريق بإدخال أحجاره الثمانية
  if (isTeams(next)) {
    for (const team of [0, 1]) {
      if (isFinished(next, team) && isFinished(next, team + 2)) return { ...next, phase: 'over', winnerTeam: team };
    }
  } else if (isFinished(next, a.seat)) {
    // فردي: أول من يدخل أحجاره الأربعة يفوز
    return { ...next, phase: 'over', winner: a.seat };
  }
  next.turn = nextPlayer(next, a.seat);
  // انتهت أوراق الجميع: توزيعة جديدة
  if (next.hands.every((h) => h.length === 0)) return burnStuck(deal(next, rng), rng, []);
  // من لم تبق معه أوراق (أحرقتها البنت السوداء) يتخطاه الدور
  while (next.hands[next.turn].length === 0) next.turn = nextPlayer(next, next.turn);
  return burnStuck(next, rng, []);
}
