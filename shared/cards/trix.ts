// التريكس (حسب pagat وDenexa وجواكر): 4 لاعبين كل واحد لنفسه، 13 ورقة لكل واحد.
// 4 ممالك: أول مملكة لصاحب 7 الهاص في أول توزيعة، وبعده اللي بعده بالدور. في كل مملكة يختار صاحبها
// 5 عقود بالترتيب اللي يبيه، كل عقد توزيعة كاملة:
//   شايب الهاص (شيخ الكبة): اللي ياكل شايب الهاص عليه -75 (وتنتهي التوزيعة أول ما ينأكل). الهاص مفتوح من البداية (تبدأ فيه متى ما تبغى).
//   البنات: كل بنت تاكلها -25.   الديمن (الديناري): كل ورقة ديمن تاكلها -10.   اللطوش: كل أكلة تاكلها -15.
//   التركس: نزول بالأولاد: تحط ولد أي نوع، أو الورقة اللي فوقه (بنت، شايب، أكة) أو تحته (10 إلى 2) من نفس النوع.
//          اللي ما يقدر يلعب يقول باس. أول من يخلص +200، الثاني +150، الثالث +100، الرابع +50.
// في عقود الأكلات: لازم تتبع النوع، والأكلة لأعلى ورقة من النوع اللي انلعب أول (ما فيه طرنيب)، وصاحب المملكة يبدأ.
// بعد 20 توزيعة (4 ممالك × 5): الأعلى نقاط يفوز.
import { type Card, type Rng, type Suit, SUIT_NAMES, cardName, makeDeck, rankIndex, RANKS, shuffle, sortHand } from './deck';
import { type ApplyResult, type CardAction, type CardEngine, type CardsBoard, type CardsUi, face, fail } from './types';

export type Contract = 'king' | 'queens' | 'diamonds' | 'ltoosh' | 'trix' | 'complex';
export const CONTRACTS: Contract[] = ['king', 'queens', 'diamonds', 'ltoosh', 'trix'];
export const CONTRACT_NAMES: Record<Contract, string> = { king: 'شايب الهاص', queens: 'البنات', diamonds: 'الديمن', ltoosh: 'اللطوش', trix: 'التركس', complex: 'كمبلكس' };
/** الكمبلكس: العقود الأربعة اللي فيها أكلات في توزيعة وحدة، فالمملكة فيها عقدين بس (كمبلكس وتركس) */
export const COMPLEX_CONTRACTS: Contract[] = ['complex', 'trix'];
export const contractsOf = (s: { complex?: boolean }) => (s.complex ? COMPLEX_CONTRACTS : CONTRACTS);
const isKingH = (c: Pick<Card, 'r' | 's'>) => c.r === 'K' && c.s === 'H';
/** ورقة تنفع للدبل في الكمبلكس: شايب الهاص أو بنت */
const doubleable = (c: Pick<Card, 'r' | 's'>) => isKingH(c) || c.r === 'Q';
/** اللي ينفع يندبل في العقد: الكمبلكس شايب الهاص والبنات، شايب الهاص الشايب بس، والبنات البنات بس */
const canDouble = (contract: Contract | null, c: Pick<Card, 'r' | 's'>) =>
  contract === 'complex' ? doubleable(c) : contract === 'king' ? isKingH(c) : contract === 'queens' ? c.r === 'Q' : false;
const baseOf = (c: Pick<Card, 'r' | 's'>) => (isKingH(c) ? 75 : 25);
const TRIX_POINTS = [200, 150, 100, 50];

export interface TrixState {
  hands: Card[][];
  /** صاحب المملكة الحالية، ورقمها (0..3)، والعقود اللي انلعبت فيها */
  owner: number;
  kingdom: number;
  used: Contract[];
  contract: Contract | null;
  /** double: الكمبلكس، قبل أول ورقة: اللي معه شايب الهاص أو بنت يقرر يدبلها */
  phase: 'choose' | 'double' | 'playing' | 'dealOver' | 'over';
  turn: number;
  trick: { seat: number; card: Card }[];
  lastTrick: { seat: number; card: Card }[] | null;
  /** الأوراق اللي أكلها كل لاعب، وعدد أكلاته، في التوزيعة الحالية */
  taken: Card[][];
  tricksWon: number[];
  /** صفوف التركس: لكل نوع أصغر وأكبر ورقة نازلة (null = ما نزل ولده بعد) */
  rows: Record<Suit, { low: number; high: number } | null>;
  finished: number[];
  scores: number[];
  /** نقاط التوزيعة اللي خلصت (للإعلان) */
  dealPoints: number[] | null;
  deals: number;
  winner: number | null;
  /** تعادل في نهاية اللعبة: جولة إضافية تركس (تتكرر لين ينكسر التعادل) */
  tiebreak?: boolean;
  /** فرق: 0 و2 ضد 1 و3، نقاط الشريكين تنجمع (والفائز فريق) */
  teams?: boolean;
  /** نسخة الكمبلكس */
  complex?: boolean;
  /** الأوراق المدبلة في توزيعة الكمبلكس (مكشوفة للكل) */
  doubles?: { seat: number; card: Card }[];
  /** اللي لسا ما قرروا الدبل */
  pendingDouble?: number[];
  /** فرق، أول التركس: مين معه أوراق رقم ٢ (تنكشف للكل لحظة البداية) */
  twos?: { seat: number; cards: Card[] }[] | null;
  /** المالك اختار «بدون كشف»: أوراق ٢ ما تنكشف في التركس */
  hideTwos?: boolean;
}

/** فرق: أول ما يبدأ التركس تنكشف أوراق رقم ٢ عند مين */
const withTwos = (s: TrixState): TrixState => (s.teams && !s.hideTwos && s.contract === 'trix'
  ? { ...s, twos: [0, 1, 2, 3].map((x) => ({ seat: x, cards: s.hands[x].filter((c) => c.r === '2') })).filter((t) => t.cards.length) }
  : { ...s, twos: null });

const next = (x: number) => (x + 1) % 4;
const teamTitle = (names: string[], team: number) => `فريق ${names[team]} و${names[team + 2]}`;
/** اسم الفائز: لاعب، أو فريق في نسخة الفرق */
const winnerName = (s: TrixState, names: string[]) => (s.teams ? teamTitle(names, s.winner ?? 0) : names[s.winner ?? 0]);
const J = RANKS.indexOf('J');
const emptyRows = (): TrixState['rows'] => ({ S: null, H: null, D: null, C: null, X: null } as TrixState['rows']);

function dealHands(rng: Rng): Card[][] {
  const deck = shuffle(makeDeck(), rng);
  return [0, 1, 2, 3].map((i) => deck.slice(i * 13, i * 13 + 13));
}

export function newTrix(rng: Rng, teams = false, complex = false, hideTwos = false): TrixState {
  const hands = dealHands(rng);
  const owner = hands.findIndex((h) => h.some((c) => c.r === '7' && c.s === 'H'));
  return {
    hands, owner, kingdom: 0, used: [], contract: null, phase: 'choose', turn: owner, trick: [], lastTrick: null,
    taken: [[], [], [], []], tricksWon: [0, 0, 0, 0], rows: emptyRows(), finished: [], scores: [0, 0, 0, 0],
    dealPoints: null, deals: 0, winner: null, ...(teams ? { teams: true } : {}), ...(complex ? { complex: true } : {}), ...(hideTwos ? { hideTwos: true } : {}),
  };
}

export function chooseContract(s: TrixState, seat: number, c: Contract): TrixState {
  if (s.phase !== 'choose' || seat !== s.owner) fail('صاحب المملكة يختار');
  if (!contractsOf(s).includes(c) || s.used.includes(c)) fail('العقد انلعب في هالمملكة');
  const base: TrixState = withTwos({ ...s, contract: c, phase: 'playing', turn: s.owner, used: [...s.used, c], doubles: [], pendingDouble: [] });
  if (c !== 'complex' && c !== 'king' && c !== 'queens') return base;
  // الدبل قبل أول ورقة: الكمبلكس (شايب الهاص والبنات)، وشايب الهاص (الشايب)، والبنات (البنات)
  // الأربعة كلهم يقررون (اللي ما معه ورقة له «بدون دبل» بس): لو دخلها اللي معهم الورقة بس، انكشف للكل مين معه الشايب والبنات
  return { ...base, phase: 'double', pendingDouble: [0, 1, 2, 3] };
}

/** الدبل: يكشف الورقة (شايب الهاص أو بنت) وتصير عقوبتها مضاعفة، وصاحبها ياخذ نقاط لو أكلها غيره */
export function doubleCard(s: TrixState, seat: number, id: number): TrixState {
  if (s.phase !== 'double' || !(s.pendingDouble ?? []).includes(seat)) fail('مو وقت الدبل');
  const card = s.hands[seat].find((c) => c.id === id);
  if (!card || !canDouble(s.contract, card)) fail(s.contract === 'king' ? 'تدبل شايب الهاص بس' : s.contract === 'queens' ? 'تدبل البنات بس' : 'تدبل شايب الهاص أو بنت بس');
  if ((s.doubles ?? []).some((d) => d.card.id === id)) fail('مدبلة خلاص');
  return { ...s, doubles: [...(s.doubles ?? []), { seat, card: card! }] };
}

/** خلص قرار الدبل: لما يخلص الكل يبدأ اللعب */
export function doneDouble(s: TrixState, seat: number): TrixState {
  if (s.phase !== 'double' || !(s.pendingDouble ?? []).includes(seat)) fail('مو وقت الدبل');
  const pending = (s.pendingDouble ?? []).filter((x) => x !== seat);
  return pending.length ? { ...s, pendingDouble: pending } : { ...s, pendingDouble: [], phase: 'playing' };
}

/** الأوراق المسموحة */
export function legalCards(s: TrixState, seat: number): Card[] {
  if (s.phase !== 'playing' || s.turn !== seat) return [];
  const h = s.hands[seat];
  if (s.contract === 'trix') {
    return h.filter((c) => {
      const row = s.rows[c.s];
      const i = rankIndex(c.r);
      return row ? i === row.high + 1 || i === row.low - 1 : i === J;
    });
  }
  if (s.trick.length) {
    const led = s.trick[0].card.s;
    const follow = h.filter((c) => c.s === led);
    return follow.length ? follow : h;
  }
  // تبدأ بأي ورقة (حتى في عقد شايب الهاص: الهاص مفتوح من البداية)
  return h;
}

const winnerOf = (trick: { seat: number; card: Card }[]) => {
  const led = trick[0].card.s;
  return trick.filter((p) => p.card.s === led).sort((a, b) => rankIndex(b.card.r) - rankIndex(a.card.r))[0].seat;
};

/** هل خلصت التوزيعة (في عقود الأكلات) */
function trickDealDone(s: TrixState): boolean {
  const all = s.taken.flat();
  switch (s.contract) {
    case 'king': return all.some((c) => c.r === 'K' && c.s === 'H');
    case 'queens': return all.filter((c) => c.r === 'Q').length === 4;
    case 'diamonds': return all.filter((c) => c.s === 'D').length === 13;
    default: return s.hands.every((h) => h.length === 0);
  }
}

const sameTeam = (s: TrixState, a: number, b: number) => !!s.teams && a % 2 === b % 2;
/** نقاط الكمبلكس: الأكلات والديمن والبنات وشايب الهاص، والمدبلة مضاعفة (وصاحبها ياخذ نقاط لو أكلها خصم) */
function complexPoints(s: TrixState): number[] {
  const pts = s.contract === 'complex' ? [0, 1, 2, 3].map((x) => -15 * s.tricksWon[x] - 10 * s.taken[x].filter((c) => c.s === 'D').length) : [0, 0, 0, 0];
  for (let x = 0; x < 4; x++) {
    for (const c of s.taken[x]) {
      if (!canDouble(s.contract, c)) continue;
      const base = baseOf(c);
      const d = (s.doubles ?? []).find((y) => y.card.id === c.id);
      if (!d) { pts[x] -= base; continue; }
      pts[x] -= 2 * base;
      // صاحب الدبل ياخذ لو أكلها غيره (مو هو ولا شريكه)
      if (d.seat !== x && !sameTeam(s, d.seat, x)) pts[d.seat] += base;
    }
  }
  return pts;
}

function trickPoints(s: TrixState): number[] {
  return [0, 1, 2, 3].map((x) => {
    const t = s.taken[x];
    switch (s.contract) {
      case 'king': return t.some((c) => c.r === 'K' && c.s === 'H') ? -75 : 0;
      case 'queens': return -25 * t.filter((c) => c.r === 'Q').length;
      case 'diamonds': return -10 * t.filter((c) => c.s === 'D').length;
      case 'ltoosh': return -15 * s.tricksWon[x];
      default: return 0;
    }
  }).map((v, x) => (s.contract === 'complex' || s.contract === 'king' || s.contract === 'queens' ? complexPoints(s)[x] : v));
}

export function endDeal(s: TrixState, points: number[]): TrixState {
  const scores = s.scores.map((v, i) => v + points[i]);
  const deals = s.deals + 1;
  if (deals >= contractsOf(s).length * 4) {
    // فرق: الفائز الفريق الأعلى مجموع (winner = رقم الفريق 0 أو 1)
    const sums = s.teams ? [scores[0] + scores[2], scores[1] + scores[3]] : scores;
    const best = Math.max(...sums);
    // تعادل على الصدارة: جولة إضافية تركس، وتتكرر لين ينكسر التعادل
    if (sums.filter((x) => x === best).length > 1) return { ...s, scores, dealPoints: points, deals, phase: 'dealOver', tiebreak: true };
    return { ...s, scores, dealPoints: points, deals, phase: 'over', winner: sums.indexOf(best), tiebreak: false };
  }
  return { ...s, scores, dealPoints: points, deals, phase: 'dealOver' };
}

function nextTrixTurn(s: TrixState, from: number): number {
  for (let k = 1; k <= 4; k++) { const x = (from + k) % 4; if (!s.finished.includes(x)) return x; }
  return from;
}

export function play(s: TrixState, seat: number, id: number): TrixState {
  if (s.phase !== 'playing' || s.turn !== seat) fail('ليس دورك');
  const card = s.hands[seat].find((c) => c.id === id);
  if (!card) fail('الورقة ليست معك');
  if (!legalCards(s, seat).some((c) => c.id === id)) fail(s.contract === 'trix' ? 'الورقة ما تنزل هنا' : 'لازم تلعب من نفس النوع');
  const hands = s.hands.map((h, i) => (i === seat ? h.filter((c) => c.id !== id) : h));
  if (s.contract === 'trix') {
    const i = rankIndex(card!.r);
    const row = s.rows[card!.s];
    const rows = { ...s.rows, [card!.s]: row ? { low: Math.min(row.low, i), high: Math.max(row.high, i) } : { low: i, high: i } };
    let t: TrixState = { ...s, hands, rows, lastTrick: [{ seat, card: card! }] };
    if (!hands[seat].length) t = { ...t, finished: [...t.finished, seat] };
    if (t.finished.length >= 3) {
      const last = [0, 1, 2, 3].find((x) => !t.finished.includes(x))!;
      const order = [...t.finished, last];
      const points = [0, 0, 0, 0];
      order.forEach((x, k) => { points[x] = TRIX_POINTS[k]; });
      return endDeal({ ...t, finished: order }, points);
    }
    return { ...t, turn: nextTrixTurn(t, seat) };
  }
  const trick = [...s.trick, { seat, card: card! }];
  if (trick.length < 4) return { ...s, hands, trick, turn: next(seat) };
  const w = winnerOf(trick);
  const taken = s.taken.map((t, i) => (i === w ? [...t, ...trick.map((p) => p.card)] : t));
  const tricksWon = s.tricksWon.map((n, i) => (i === w ? n + 1 : n));
  const after: TrixState = { ...s, hands, trick: [], lastTrick: trick, taken, tricksWon, turn: w };
  return trickDealDone(after) ? endDeal(after, trickPoints(after)) : after;
}

/** التركس: ما عندك ورقة تنزل = باس */
export function passTrix(s: TrixState, seat: number): TrixState {
  if (s.phase !== 'playing' || s.turn !== seat || s.contract !== 'trix') fail('ليس دورك');
  if (legalCards(s, seat).length) fail('عندك ورقة تنزل');
  return { ...s, turn: nextTrixTurn(s, seat) };
}

/** التوزيعة الجاية: نفس المملكة لين تخلص عقودها الخمسة، وبعدها مملكة اللي بعده */
function nextDeal(s: TrixState, rng: Rng): TrixState {
  // جولة التعادل: تركس على طول (بدون اختيار عقد)، يبدأها صاحب المملكة الجاية
  if (s.tiebreak) {
    const owner = next(s.owner);
    return withTwos({
      ...s, hands: dealHands(rng), owner, used: s.used, contract: 'trix', phase: 'playing', turn: owner, trick: [], lastTrick: null,
      taken: [[], [], [], []], tricksWon: [0, 0, 0, 0], rows: emptyRows(), finished: [], dealPoints: null, doubles: [], pendingDouble: [],
    });
  }
  const done = s.used.length >= contractsOf(s).length;
  const owner = done ? next(s.owner) : s.owner;
  return {
    ...s, hands: dealHands(rng), owner, kingdom: done ? s.kingdom + 1 : s.kingdom, used: done ? [] : s.used,
    contract: null, phase: 'choose', turn: owner, trick: [], lastTrick: null, taken: [[], [], [], []], tricksWon: [0, 0, 0, 0],
    rows: emptyRows(), finished: [], dealPoints: null, doubles: [], pendingDouble: [], twos: null,
  };
}

// ───── الروبوت ─────

function botAction(s: TrixState, seat: number): CardAction | null {
  // الدبل: يدبل البنت أو شايب الهاص إذا الورقة محمية (معه 4 أو أكثر من نوعها)، والباقي «تم»
  if (s.phase === 'double') {
    if (!(s.pendingDouble ?? []).includes(seat)) return null;
    const h = s.hands[seat];
    const safe = h.filter((k) => canDouble(s.contract, k)).find((c) => h.filter((x) => x.s === c.s).length >= (isKingH(c) ? 5 : 4) && !(s.doubles ?? []).some((d) => d.card.id === c.id));
    return safe ? { op: 'button', id: `double:${safe.id}` } : { op: 'button', id: 'double:done' };
  }
  if (s.turn !== seat) return null;
  if (s.phase === 'choose') {
    const h = s.hands[seat];
    const lows = h.filter((c) => rankIndex(c.r) <= 4).length;
    const hearts = h.filter((c) => c.s === 'H').length;
    const order: Contract[] = s.complex ? [...(lows <= 4 ? ['trix' as Contract] : []), 'complex', 'trix'] : [
      ...(lows <= 4 ? ['trix' as Contract] : []),
      ...(hearts >= 4 || !h.some((c) => c.r === 'K' && c.s === 'H') ? ['king' as Contract] : []),
      'diamonds', 'queens', 'ltoosh', 'king', 'trix',
    ];
    const c = order.find((x) => !s.used.includes(x))!;
    return { op: 'button', id: `contract:${c}` };
  }
  if (s.phase !== 'playing') return null;
  const legal = legalCards(s, seat);
  if (s.contract === 'trix') {
    if (!legal.length) return { op: 'button', id: 'pass' };
    // ينزل الورقة اللي تفتح أقل للباقين: الولد آخر شي، والأطراف (أكة و2) أول
    const pick = [...legal].sort((a, b) => Math.abs(rankIndex(b.r) - J) - Math.abs(rankIndex(a.r) - J))[0];
    return { op: 'card', id: pick.id };
  }
  const danger = (c: Card) => (s.contract === 'king' && c.r === 'K' && c.s === 'H') || (s.contract === 'queens' && c.r === 'Q') || (s.contract === 'diamonds' && c.s === 'D')
    || (s.contract === 'complex' && (doubleable(c) || c.s === 'D'));
  const byLow = [...legal].sort((a, b) => rankIndex(a.r) - rankIndex(b.r));
  if (!s.trick.length) return { op: 'card', id: (byLow.find((c) => !danger(c)) ?? byLow[0]).id };
  const led = s.trick[0].card.s;
  const top = Math.max(...s.trick.filter((p) => p.card.s === led).map((p) => rankIndex(p.card.r)));
  const following = legal.some((c) => c.s === led);
  if (!following) {
    // ما معه من النوع: يتخلص من الورقة الخطرة أو الأكبر
    const d = legal.find(danger);
    return { op: 'card', id: (d ?? [...legal].sort((a, b) => rankIndex(b.r) - rankIndex(a.r))[0]).id };
  }
  // يلعب أكبر ورقة ما تاكل، وإلا أصغر ورقة
  const under = legal.filter((c) => rankIndex(c.r) < top).sort((a, b) => rankIndex(b.r) - rankIndex(a.r));
  return { op: 'card', id: (under[0] ?? byLow[0]).id };
}

// ───── العرض وقارئ الشاشة ─────

const rowText = (su: Suit, r: { low: number; high: number } | null) =>
  `${SUIT_NAMES[su]}: ${r ? (r.low === r.high ? cardName({ r: RANKS[r.low], s: su }) : `من ${cardName({ r: RANKS[r.low], s: su })} إلى ${cardName({ r: RANKS[r.high], s: su })}`) : 'ما نزل'}`;

const CONTRACT_TONE: Record<Contract, CardsBoard['tone']> = { king: 'red', queens: 'purple', diamonds: 'gold', ltoosh: 'blue', trix: 'green', complex: 'red' };
const CONTRACT_SUB: Record<Contract, string> = {
  king: 'اللي ياكل شايب الهاص عليه −75', queens: 'كل بنت تاكلها −25', diamonds: 'كل ديمن تاكله −10',
  ltoosh: 'كل أكلة تاكلها −15', complex: 'كل أكلة −15، ديمن −10، بنت −25، شايب الهاص −75 (والمدبلة ×2)', trix: 'نزول بالأولاد: الأول +200، الثاني +150، الثالث +100، الرابع +50',
};
const ORD = ['الأول', 'الثاني', 'الثالث', 'الرابع'];
const qCount = (s: TrixState, x: number) => s.taken[x].filter((c) => c.r === 'Q').length;
const dCount = (s: TrixState, x: number) => s.taken[x].filter((c) => c.s === 'D').length;
const hasKing = (s: TrixState, x: number) => s.taken[x].some((c) => c.r === 'K' && c.s === 'H');

/** وش تحت كل لاعب حسب العقد: اللي أكله وكم عليه */
function seatNote(s: TrixState, x: number): string {
  if (s.phase === 'choose') return x === s.owner ? 'المملكة' : '';
  // نفس الملاحظة للكل لين يخلص الدبل (حتى اللي ضغط «بدون دبل»)، عشان لا الملاحظة ولا سرعة القرار تكشف مين معه الورقة
  if (s.phase === 'double') return (s.doubles ?? []).some((d) => d.seat === x) ? 'دبّل ×2' : 'يقرر الدبل';
  switch (s.contract) {
    case 'complex': { const v = complexPoints(s)[x]; return v ? `${v > 0 ? '+' : '−'}${Math.abs(v)}` : ''; }
    // شايب الهاص والبنات: النقاط مع الدبل (المدبلة ×2، وصاحبها ياخذ لو أكلها خصم)
    case 'king': { const v = complexPoints(s)[x]; return hasKing(s, x) ? `أكل الشايب −${Math.abs(v)}` : v > 0 ? `+${v}` : x === s.owner ? 'المملكة' : ''; }
    case 'queens': { const n = qCount(s, x); const v = complexPoints(s)[x]; return n ? `${n === 1 ? 'بنت' : n === 2 ? 'بنتين' : `${n} بنات`} ${v >= 0 ? '+' : '−'}${Math.abs(v)}` : v > 0 ? `+${v}` : ''; }
    case 'diamonds': { const n = dCount(s, x); return n ? `${n} ديمن −${n * 10}` : ''; }
    case 'ltoosh': { const n = s.tricksWon[x]; return n ? `${'●'.repeat(Math.min(n, 6))}${n > 6 ? '+' : ''} −${n * 15}` : ''; }
    case 'trix': { const k = s.finished.indexOf(x); return k >= 0 ? `${ORD[k]} +${TRIX_POINTS[k]}` : ''; }
    default: return '';
  }
}

function board(s: TrixState, me: number, names: string[]): CardsBoard {
  const steps = contractsOf(s).map((c) => ({ label: CONTRACT_NAMES[c], state: (c === s.contract && s.phase !== 'choose' ? 'now' : s.used.includes(c) ? 'done' : 'left') as 'done' | 'now' | 'left' }));
  const left = contractsOf(s).filter((c) => !s.used.includes(c)).map((c) => CONTRACT_NAMES[c]);
  if (!s.contract || s.phase === 'choose') {
    return {
      title: `مملكة ${names[s.owner]} (${s.kingdom + 1} من 4)`, sub: `${s.owner === me ? 'اختر' : 'يختار'} العقد`, tone: 'gold', steps,
      read: `مملكة ${names[s.owner]}، ${s.owner === me ? 'اختر العقد' : 'يختار العقد'}. الباقي: ${left.join('، ') || 'ما بقى'}`,
    };
  }
  const c = s.contract;
  const b: CardsBoard = { title: s.tiebreak ? `${CONTRACT_NAMES[c]}، جولة إضافية (تعادل)` : CONTRACT_NAMES[c], sub: CONTRACT_SUB[c], tone: CONTRACT_TONE[c], steps, read: '' };
  const whoTook = (r: Card['r'], su: Suit) => { const x = [0, 1, 2, 3].find((i) => s.taken[i].some((k) => k.r === r && k.s === su)); return x === undefined ? null : names[x]; };
  const played = s.tricksWon.reduce((a, n) => a + n, 0);
  // اسم اللي دبّل الورقة (يطلع عندها)
  const dblBy = (r: Card['r'], su: Suit) => { const d = (s.doubles ?? []).find((x) => x.card.r === r && x.card.s === su); return d ? { dblBy: names[d.seat] } : {}; };
  if (c === 'complex') {
    // الأوراق الخطرة كلها (شايب الهاص والبنات)، والمدبلة عليها ×2، وعداد الأكلات والديمن
    const isDbl = (r: Card['r'], su: Suit) => (s.doubles ?? []).some((d) => d.card.r === r && d.card.s === su);
    const list: [Card['r'], Suit][] = [['K', 'H'], ['Q', 'S'], ['Q', 'H'], ['Q', 'D'], ['Q', 'C']];
    // البنات والديمن وشايب الهاص ما ينكشفون (وش انأكل وكم باقي) عشان ما يصير اللعب مكشوف:
    // الورقة تطلع بس لو انطلب عليها دبل (×2 واسم اللي دبّلها، بدون مين أكلها)
    b.marks = list.filter(([r, su]) => isDbl(r, su))
      .map(([r, su], k) => ({ card: { id: -120 - k, r, s: su }, by: null, doubled: true, ...dblBy(r, su) }));
    b.counter = `الأكلة ${Math.min(played + 1, 13)} من 13`;
    const dbl = (s.doubles ?? []).map((d) => `${names[d.seat]} دبّل ${cardName(d.card)}`);
    b.read = `${s.phase === 'double' ? 'الدبل: ' : ''}${dbl.length ? dbl.join('، ') + '. ' : ''}${b.counter}`;
    return b;
  }
  if (c === 'king') {
    const by = whoTook('K', 'H');
    b.marks = [{ card: { id: -100, r: 'K', s: 'H' }, by, doubled: (s.doubles ?? []).some((d) => isKingH(d.card)), ...dblBy('K', 'H') }];
    const dk = (s.doubles ?? []).find((d) => isKingH(d.card));
    b.read = `${dk ? `${names[dk.seat]} دبّل شايب الهاص. ` : ''}${by ? `شايب الهاص أكله ${by}، عليه ${dk ? 150 : 75}` : 'شايب الهاص لسا ما انلعب'}`;
  } else if (c === 'queens') {
    // البنات ما تنكشف (وش انأكل منها ومين أكلها) عشان ما يصير اللعب مكشوف: تطلع بس البنت المدبّلة (×2 واسم اللي دبّلها)
    b.marks = (['S', 'H', 'D', 'C'] as Suit[]).filter((su) => (s.doubles ?? []).some((d) => d.card.r === 'Q' && d.card.s === su))
      .map((su, k) => ({ card: { id: -110 - k, r: 'Q', s: su }, by: null, doubled: true, ...dblBy('Q', su) }));
    const dq = (s.doubles ?? []).filter((d) => d.card.r === 'Q').map((d) => `${names[d.seat]} دبّل ${cardName(d.card)}`);
    b.counter = `الأكلة ${Math.min(played + 1, 13)} من 13`;
    b.read = `${dq.length ? dq.join('، ') + '. ' : ''}${b.counter}`;
  } else if (c === 'diamonds') {
    // الديمن ما ينكشف كم باقي منه ولا مين أكل كم، عشان ما يصير اللعب مكشوف
    b.counter = `الأكلة ${Math.min(played + 1, 13)} من 13`;
    b.read = b.counter;
  } else if (c === 'ltoosh') {
    b.counter = `الأكلة ${Math.min(played + 1, 13)} من 13`;
    const took = [0, 1, 2, 3].filter((x) => s.tricksWon[x]).map((x) => `${names[x]} ${s.tricksWon[x]}`);
    b.read = `${b.counter}${took.length ? `. الأكلات: ${took.join('، ')}` : ''}`;
  } else {
    const hand = me >= 0 ? s.hands[me] : [];
    const mine = (su: Suit, i: number) => i >= 0 && i < RANKS.length && hand.some((k) => k.s === su && rankIndex(k.r) === i);
    b.rows = (['S', 'H', 'D', 'C'] as Suit[]).map((su) => {
      const r = s.rows[su];
      const cards = r ? RANKS.slice(r.low, r.high + 1).map((rk, k) => ({ id: -200 - k, r: rk, s: su })) : [];
      const lowI = r ? r.low - 1 : J;
      const highI = r ? r.high + 1 : -1;
      const low = lowI >= 0 ? cardName({ r: RANKS[lowI], s: su }).split(' ')[0] : null;
      const high = highI >= 0 && highI < RANKS.length ? cardName({ r: RANKS[highI], s: su }).split(' ')[0] : null;
      const next = [low, high].filter(Boolean) as string[];
      // الصف: من وين إلى وين بس (بدون «ينزل بعده» و«معك وحدة»)
      const text = rowText(su, r);
      return { id: `row:${su}`, title: SUIT_NAMES[su], text, cards, low, high, lowMine: mine(su, lowI), highMine: mine(su, highI) };
    });
    const done = s.finished.map((x, k) => `${names[x]} ${ORD[k]}`);
    // فرق: أوراق رقم ٢ مكشوفة طول التركس (وقارئ الشاشة يقراها مع اللوحة)
    const twos = s.twos?.length ? `. أوراق ٢: ${twosText(s, names)}` : '';
    b.read = `${b.rows.map((r) => r.text).join('. ')}${done.length ? `. خلص: ${done.join('، ')}` : ''}${twos}`;
  }
  return b;
}

function ui(s: TrixState, mySeat: number | null, names: string[]): CardsUi {
  const me = mySeat ?? -1;
  const myDouble = me >= 0 && s.phase === 'double' && (s.pendingDouble ?? []).includes(me);
  const myTurn = myDouble || (me >= 0 && s.turn === me && (s.phase === 'choose' || s.phase === 'playing'));
  const legal = me >= 0 ? legalCards(s, me) : [];
  const hand = me >= 0 ? sortHand(s.hands[me]) : [];
  const buttons: CardsUi['buttons'] = [];
  // الدبل: زر لكل ورقة تنفع (شايب الهاص أو بنت) ما دبلتها بعد، وزر «تم»
  if (myDouble) {
    for (const c of sortHand(s.hands[me]).filter((k) => canDouble(s.contract, k))) {
      if (!(s.doubles ?? []).some((d) => d.card.id === c.id)) buttons.push({ id: `double:${c.id}`, label: `دبّل ${cardName(c)}`, primary: true });
    }
    buttons.push({ id: 'double:done', label: (s.doubles ?? []).some((d) => d.seat === me) ? 'خلصت الدبل' : 'بدون دبل' });
  }
  if (myTurn && s.phase === 'choose') for (const c of contractsOf(s)) if (!s.used.includes(c)) buttons.push({ id: `contract:${c}`, label: CONTRACT_NAMES[c], primary: true });
  if (s.contract === 'trix' && s.phase === 'playing' && me >= 0 && !s.finished.includes(me)) buttons.push({ id: 'pass', label: 'باس', primary: myTurn && !legal.length });
  const suits: Suit[] = ['S', 'H', 'D', 'C'];
  const status = s.tiebreak && s.phase !== 'over' ? 'جولة إضافية (تعادل)، تركس'
    : `مملكة ${names[s.owner]} (${s.kingdom + 1} من 4)${s.contract ? `، ${CONTRACT_NAMES[s.contract]}` : '، يختار العقد'}`;
  const note = (x: number) => seatNote(s, x);
  const turnText = s.phase === 'over' ? `انتهت، فاز ${winnerName(s, names)}` : s.phase === 'dealOver' ? 'انتهت التوزيعة'
    : s.phase === 'double' ? (myDouble ? 'قرر الدبل' : 'ينتظر قرار الدبل')
    : s.phase === 'choose' ? `${s.owner === me ? 'دورك' : names[s.owner]} يختار العقد` : s.turn === me ? 'دورك' : `دور ${names[s.turn]}`;
  return {
    // فرق: مين معه رقم ٢ (التطبيق يعرضها جنب الأسماء طول التركس)
    ...(s.contract === 'trix' && s.twos?.length ? { reveal: { key: `twos-${s.deals}-${s.used.length}-${s.owner}`, items: s.twos.map((t) => ({ seat: t.seat, text: t.cards.map((c) => cardName(c)).join(' و'), cards: t.cards.map(face) })) } } : {}),
    game: 'trix',
    myTurn,
    prompt: !myTurn ? '' : myDouble ? `${CONTRACT_NAMES[s.contract!]}: تقدر تدبل ${s.contract === 'king' ? 'شايب الهاص' : s.contract === 'queens' ? 'البنات اللي معك' : 'شايب الهاص أو البنات اللي معك'}، أو بدون دبل`
      : s.phase === 'choose' ? 'مملكتك: اختر العقد' : s.contract === 'trix' && !legal.length ? 'دورك، ما عندك ورقة تنزل: باس' : 'دورك',
    status,
    // فرق: مجموع كل فريق (ونقاط كل لاعب تحت اسمه في الملاحظة)
    scores: s.teams ? [0, 1].map((t) => ({ name: teamTitle(names, t), value: s.scores[t] + s.scores[t + 2] }))
      : [0, 1, 2, 3].map((x) => ({ name: names[x], value: s.scores[x] })),
    seats: [0, 1, 2, 3].map((x) => ({ seat: x, name: names[x], count: s.hands[x].length, note: note(x), turn: s.turn === x && (s.phase === 'choose' || s.phase === 'playing') })),
    center: s.contract === 'trix' ? [] : (s.trick.length ? s.trick : s.lastTrick ?? []).map((p) => ({ seat: p.seat, card: face(p.card) })),
    centerDone: s.contract !== 'trix' && !s.trick.length && !!s.lastTrick,
    // صفوف التركس صارت على الطاولة نفسها (board.rows)
    piles: [],
    board: s.phase === 'over' ? undefined : board(s, me, names),
    hand: hand.map((c) => ({ id: c.id, r: c.r, s: c.s, label: cardName(c), legal: legal.some((l) => l.id === c.id) })),
    select: false,
    buttons,
    reads: {
      up: turnText,
      down: (s.teams ? `النقاط: ${[0, 1].map((t) => `${teamTitle(names, t)} ${s.scores[t] + s.scores[t + 2]}`).join('، ')}`
        : `النقاط: ${[0, 1, 2, 3].map((x) => `${names[x]} ${s.scores[x]}`).join('، ')}`)
        // عقد التركس (فرق): مين معه أوراق ٢
        + (s.contract === 'trix' && s.twos?.length ? `. أوراق ٢: ${twosText(s, names)}` : ''),
      left: s.contract === 'trix' ? board(s, me, names).read
        : s.trick.length ? s.trick.map((p) => `${names[p.seat]}: ${cardName(p.card)}`).join('، ') : 'ما فيه ورق على الأرض',
      right: `${status}. العقود الباقية: ${contractsOf(s).filter((c) => !s.used.includes(c)).map((c) => CONTRACT_NAMES[c]).join('، ') || 'ما بقى'}`,
    },
  };
}

function events(before: TrixState, after: TrixState, seat: number, a: CardAction, names: string[]): string[] {
  const out: string[] = [];
  if (a.op === 'button' && a.id.startsWith('contract:')) out.push(`${names[seat]} اختار ${CONTRACT_NAMES[after.contract!]}`);
  // فرق، أول التركس: مين عنده أوراق رقم ٢
  if (after.twos?.length && after.twos !== before.twos) out.push(twosText(after, names));
  if (a.op === 'button' && a.id === 'pass') out.push(`${names[seat]} باس`);
  if (a.op === 'button' && a.id.startsWith('double:') && a.id !== 'double:done') {
    const d = (after.doubles ?? [])[(after.doubles ?? []).length - 1];
    if (d) out.push(`${names[seat]} دبّل ${cardName(d.card)}`);
  }
  if (before.phase === 'double' && after.phase === 'playing') out.push(`بدأ اللعب، دور ${names[after.turn]}`);
  if (a.op === 'card') {
    const card = before.hands[seat].find((c) => c.id === a.id)!;
    let line = `${names[seat]}: ${cardName(card)}`;
    if (before.contract !== 'trix' && after.lastTrick !== before.lastTrick && after.lastTrick) line += ` ؛ الأكلة لـ${names[winnerOf(after.lastTrick)]}`;
    out.push(line);
    for (const x of after.finished) if (!before.finished.includes(x) && after.phase === 'playing') out.push(`${names[x]} خلص ${after.finished.indexOf(x) + 1}`);
  }
  if (after.dealPoints && after.dealPoints !== before.dealPoints) {
    out.push(`انتهى ${CONTRACT_NAMES[before.contract!]}: ${[0, 1, 2, 3].map((x) => `${names[x]} ${after.dealPoints![x]}`).join('، ')}`);
    out.push(after.teams ? `المجموع: ${[0, 1].map((t) => `${teamTitle(names, t)} ${after.scores[t] + after.scores[t + 2]}`).join('، ')}`
      : `المجموع: ${[0, 1, 2, 3].map((x) => `${names[x]} ${after.scores[x]}`).join('، ')}`);
    if (after.phase === 'over') out.push(`انتهت اللعبة، فاز ${winnerName(after, names)}`);
    else if (after.tiebreak) out.push('تعادل! جولة إضافية تركس لين ينكسر التعادل');
  // مثل البلوت: في اللعب تنقال الورقة اللي انلعبت بس (بدون «دور فلان» بعد كل ورقة)، ومين يبدأ أول ما يبدأ اللعب
  } else if (after.phase === 'playing' && before.phase === 'choose') out.push(`بدأ اللعب، دور ${names[after.turn]}`);
  return out;
}

/** «فلان عنده 2 سبيت و2 شريا، فلان عنده 2 هاص» */
const twosText = (s: TrixState, names: string[]) =>
  (s.twos ?? []).map((t) => `${names[t.seat]} عنده ${t.cards.map((c) => cardName(c)).join(' و')}`).join('، ');

export const trixEngine: CardEngine<TrixState> = {
  kind: 'trix',
  counts: [4],
  newGame(rng, _seats, names, opts) {
    const s = newTrix(rng, opts?.teams === true, opts?.complex === true, opts?.twos === false);
    return { state: s, events: [`بدأ التريكس${s.complex ? ' كمبلكس' : ''}${s.teams ? ` فرق: ${teamTitle(names, 0)} ضد ${teamTitle(names, 1)}${s.hideTwos ? '، بدون كشف الثنينات' : ''}` : ''}. أول مملكة لـ${names[s.owner]}، معه 7 هاص، يختار العقد`] };
  },
  apply(s, seat, a, _rng, names): ApplyResult<TrixState> {
    let after: TrixState;
    if (a.op === 'card') after = play(s, seat, a.id);
    else if (a.id.startsWith('contract:')) after = chooseContract(s, seat, a.id.slice(9) as Contract);
    else if (a.id === 'pass') after = passTrix(s, seat);
    else if (a.id === 'double:done') after = doneDouble(s, seat);
    else if (a.id.startsWith('double:')) after = doubleCard(s, seat, Number(a.id.slice(7)));
    else return fail('حركة غير معروفة');
    return { state: after, events: events(s, after, seat, a, names) };
  },
  bot: (s, seat) => botAction(s, seat),
  turn: (s) => (s.phase === 'choose' || s.phase === 'playing' ? s.turn : null),
  // الدبل: الكل يقرر بنفس الوقت، واللي ما قرر خلال 30 ثانية ينحسب «بدون دبل»
  waiting: (s) => (s.phase === 'double' ? s.pendingDouble ?? [] : []),
  autoDelay: (s) => (s.phase === 'dealOver' ? 6000 : s.phase === 'double' ? 30000 : null),
  auto(s, rng, names) {
    if (s.phase === 'double') return { state: { ...s, pendingDouble: [], phase: 'playing' }, events: [`بدأ اللعب، دور ${names[s.turn]}`] };
    if (s.phase !== 'dealOver') return { state: s, events: [] };
    const n = nextDeal(s, rng);
    if (s.tiebreak) return { state: n, events: [`جولة إضافية تركس، يبدأ ${names[n.owner]}`, ...(n.twos?.length ? [twosText(n, names)] : [])] };
    const newKingdom = n.kingdom !== s.kingdom;
    return { state: n, events: [newKingdom ? `مملكة جديدة لـ${names[n.owner]}، يختار العقد` : `توزيعة جديدة، ${names[n.owner]} يختار العقد`] };
  },
  over: (s) => s.phase === 'over',
  ui,
  summary: (s, names) => (s.phase === 'over' ? '' : s.teams
    ? `النتيجة: ${[0, 1].map((t) => `${teamTitle(names, t)} ${s.scores[t] + s.scores[t + 2]}`).join('، ')}`
    : `النتيجة: ${[0, 1, 2, 3].map((x) => `${names[x]} ${s.scores[x]}`).join('، ')}`),
};
