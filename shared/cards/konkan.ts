// الكنكان (الهند) — حسب pagat وجواكر (النسخة السعودية): من 2 إلى 4 لاعبين كل واحد لنفسه.
//  • دستتين وجوكرين = 106 ورقة (5 لاعبين أو أكثر: 3 دست و3 جوكرية). كل واحد 14 ورقة، واللي بعد الموزع 15 ويبدأ برمي ورقة.
//  • الدور: تسحب ورقة من السحب (الورق المقلوب)، أو تاخذ آخر ورقة في الأرض (الورق المرمي) (بشرط تنزّلها في نفس الدور)، ثم تنزّل لو تبي، ثم ترمي ورقة.
//  • التنزيل: مجموعة (3 أو 4 أوراق نفس الرقم وأنواع مختلفة) أو سرا (3 أوراق أو أكثر متتالية من نفس النوع؛
//    الإكة تحت 1-2-3 أو فوق بنت-شايب-أكة، وما تلف). الجوكر يعوّض أي ورقة.
//  • أول تنزيل لك لازم مجموعه 51 أو أكثر (الإكة 11، والصور 10، والباقي برقمه، والجوكر بقيمة الورقة اللي يعوّضها)،
//    إلا لو نزّلت ١٤ ورقة مرة وحدة ورميت الأخيرة («هند»). بعد ما تنزّل تقدر تلصق أوراق على أي تنزيل على الطاولة.
//  • مجموع اللي ينزّله اللاعب في الجولة (تنزيلات ولصق) أكثر شي ١٤ ورقة، والورقة الـ١٥ لازم ترتمي:
//    ما أحد يخلّص بالتنزيل أو اللصق، آخر ورقة دايماً ترتمي في الأرض.
//  • اللي يخلّص ورقه يفوز بالجولة: عليه -30 (و«هند» -60 والباقين نقاطهم دبل).
//    الباقين: مجموع ورقهم (الإكة 11، الصور 10، الجوكر 25، والباقي برقمه)، واللي ما نزّل أبداً 100.
//  • المباراة تخلص لما أحد يوصل 501 نقطة أو أكثر: الأقل نقاط يفوز.
//  • الجوكر: واحد بس في كل تنزيل جديد (سرا أو مجموعة). اللي فاتح يقدر في دوره يبدّل جوكر نازل في الأرض
//    بالورقة اللي يعوّضها (في السرا الورقة نفسها، وفي المجموعة أي نوع ناقص من نفس الرقم)، وياخذ الجوكر —
//    بس لازم ينزّله في نفس الدور في تنزيل جديد، وإلا ما يقدر يرمي لين يرجّعه مكانه.
//    والجوكر ما ينرمى في الأرض أبداً (فما أحد ياخذه من الأرض)، وما تفوز والجوكر آخر ورقة في يدك.
import { type Card, type Rng, cardName, makeDeck, rankIndex, RANKS, shuffle, sortHand } from './deck';
import { type ApplyResult, type CardAction, type CardEngine, type CardsBoard, type CardsUi, face, fail } from './types';

export interface Meld { id: number; owner: number; kind: 'set' | 'run'; cards: Card[] }

/** أكثر شي ينزّله اللاعب في الجولة (تنزيلات ولصق مع بعض)، والورقة الـ١٥ لازم ترتمي */
export const MAX_DOWN = 14;
/** كم ورقة نزّل هاللاعب (تنزيلات ولصق) في هالجولة */
export const downCount = (s: KonkanState, seat: number) => s.down?.[seat] ?? 0;
const downMsg = `أكثر شي تنزّل وتلصق ${MAX_DOWN} ورقة في الجولة، وآخر ورقة لازم ترميها`;
const addDown = (s: KonkanState, seat: number, n: number) => ({ ...(s.down ?? {}), [seat]: downCount(s, seat) + n });

export interface KonkanState {
  seats: number[];
  dealer: number;
  hands: Record<number, Card[]>;
  stock: Card[];
  pile: Card[];
  melds: Meld[];
  nextMeldId: number;
  opened: Record<number, boolean>;
  turn: number;
  /** draw: لازم يسحب، act: ينزّل ويرمي، first: أول دور (معه 15) يرمي بس */
  step: 'draw' | 'act';
  /** ورقة أخذها من الأرض في هالدور (لازم تنزل) */
  took: number | null;
  /** تنزيلات هالدور قبل ما يفتح (ترجع ليده لو تراجع، وتنحسب للـ51) */
  pending: number[];
  /** أول نزول: أقل مجموع للفتح (51 أو 72، اختيار المالك) */
  openMin?: number;
  /** رجّع تنزيله في هالدور (الروبوت ما يعيد المحاولة) */
  undid?: boolean;
  phase: 'playing' | 'roundOver' | 'over';
  scores: Record<number, number>;
  round: number;
  lastRound: { winner: number; hand: boolean; points: Record<number, number> } | null;
  winner: number | null;
  target: number;
  /** فرق (٤ لاعبين): كل شريكين قدام بعض (seats[i] وseats[i+2])، نقاطهم تنجمع والأقل يفوز */
  teams?: boolean;
  /** كم ورقة نزّل كل لاعب في هالجولة (تنزيلات ولصق): الحد ١٤ */
  down?: Record<number, number>;
  /** كم مرة خلص السحب وانخلط ورق الأرض في هالجولة (الجولة طوّلت) */
  shuffles?: number;
  /** جوكر أخذه بالتبديل في هالدور: لازم ينزل قبل ما يرمي (أو يرجعه مكانه وترجع ورقته) */
  swapped?: { joker: number; meld: number; card: number } | null;
  /** فردي: كل اللاعبين بترتيبهم (seats = اللي باقين يلعبون) */
  all?: number[];
  /** فردي: اللي تعدّوا الحد وطلعوا، بترتيب خروجهم */
  out?: number[];
  /** فردي: لاعبين الجولة الجاية (بعد ما يطلع اللي تعدّوا) */
  next?: number[];
  /** فردي: الجولة جولة فاصلة بين متعادلين */
  tie?: boolean;
}

export const OPEN_MIN = 51;
/** أقل مجموع للفتح في هالمباراة (أول نزول) */
export const openMinOf = (s: KonkanState) => s.openMin ?? OPEN_MIN;
const isJoker = (c: Card) => c.r === 'JK';
const jokerCount = (cards: Card[]) => cards.filter(isJoker).length;
/** ما يخلي يده جوكرية بس (والجوكر ما يصير آخر ورقة): بعد ما يشيل هالأوراق، يبقى معه ورقة غير جوكر أو ما يبقى شي إلا لو كان الجوكر آخر حركة */
function lastCardRule(hand: Card[], ids: number[]): string | null {
  const rest = hand.filter((c) => !ids.includes(c.id));
  const moved = hand.filter((c) => ids.includes(c.id));
  // يخلّص بالجوكر: آخر اللي نزّله جوكر بس
  if (!rest.length && moved.every(isJoker)) return 'ما تقدر تخلّص والجوكر آخر ورقة في يدك';
  // يبقى معه جوكرية بس: ما يقدر يخلّص بعدها (الجوكر ما ينرمى)، فنمنعها
  if (rest.length && rest.every(isJoker)) return 'ما تقدر تخلي الجوكر آخر ورقة في يدك، خلّ معك ورقة غيره';
  return null;
}
const nextOf = (s: KonkanState, x: number) => s.seats[(s.seats.indexOf(x) + 1) % s.seats.length];

/** قيمة الورقة في يدك آخر الجولة */
export const penaltyValue = (c: Card) => (c.r === 'JK' ? 25 : c.r === 'A' ? 11 : ['J', 'Q', 'K'].includes(c.r) ? 10 : Number(c.r));
/** قيمة الرتبة في التنزيل: 1 للإكة تحت، 14 فوق */
const posValue = (p: number) => (p === 1 || p === 14 ? (p === 1 ? 1 : 11) : p >= 11 ? 10 : p);
const posOf = (c: Card) => rankIndex(c.r) + 2; // 2..14 (الإكة 14)

/** يتحقق من التنزيل ويرجع نوعه وقيمته (للـ51)، أو null لو ما يصلح */
export function meldInfo(cards: Card[]): { kind: 'set' | 'run'; value: number } | null {
  if (cards.length < 3) return null;
  const jokers = cards.filter((c) => c.r === 'JK').length;
  const nat = cards.filter((c) => c.r !== 'JK');
  if (!nat.length) return null;
  // مجموعة: نفس الرقم وأنواع مختلفة، 3 أو 4
  if (nat.every((c) => c.r === nat[0].r)) {
    const suits = new Set(nat.map((c) => c.s));
    if (suits.size === nat.length && cards.length <= 4) return { kind: 'set', value: posValue(posOf(nat[0])) * cards.length };
  }
  // سرا: نفس النوع، متتالية، الإكة تحت أو فوق
  if (!nat.every((c) => c.s === nat[0].s)) return null;
  let best: number | null = null;
  for (const aceLow of [false, true]) {
    const vals = nat.map((c) => (c.r === 'A' && aceLow ? 1 : posOf(c))).sort((a, b) => a - b);
    if (new Set(vals).size !== vals.length) continue;
    const min = vals[0];
    const max = vals[vals.length - 1];
    const gaps = max - min + 1 - vals.length;
    if (gaps > jokers) continue;
    let extra = jokers - gaps;
    let lo = min;
    let hi = max;
    const top = aceLow ? 13 : 14;
    while (extra > 0 && hi < top) { hi++; extra--; }
    while (extra > 0 && lo > 1 + (aceLow ? 0 : 1)) { lo--; extra--; }
    if (extra > 0) continue;
    let v = 0;
    for (let p = lo; p <= hi; p++) v += posValue(p);
    best = Math.max(best ?? 0, v);
  }
  return best === null ? null : { kind: 'run', value: best };
}

/**
 * ترتيب أوراق التنزيل للعرض: السرا متتالية من الأصغر للأكبر والجوكر في مكان الورقة اللي يعوضها،
 * والمجموعة مرتبة بالنوع. (كانت تطلع بترتيب ما حددها اللاعب، مثلاً 10 شايب بنت 9 جوكر أكة)
 */
export function orderMeld(cards: Card[]): Card[] {
  return orderMeldPos(cards)?.map((x) => x.card) ?? (() => {
    const jokers = cards.filter((c) => c.r === 'JK');
    const nat = cards.filter((c) => c.r !== 'JK');
    return [...nat].sort((a, b) => 'SHDC'.indexOf(a.s) - 'SHDC'.indexOf(b.s)).concat(jokers);
  })();
}

/** السرا مرتبة ومع كل ورقة مكانها (1 الإكة تحت … 14 الإكة فوق)، والجوكر بمكان الورقة اللي يعوّضها. null للمجموعة */
export function orderMeldPos(cards: Card[]): { card: Card; p: number }[] | null {
  const info = meldInfo(cards);
  if (!info || info.kind === 'set') return null;
  const jokers = cards.filter((c) => c.r === 'JK');
  const nat = cards.filter((c) => c.r !== 'JK');
  let best: { value: number; order: { card: Card; p: number }[] } | null = null;
  for (const aceLow of [false, true]) {
    const pos = (c: Card) => (c.r === 'A' && aceLow ? 1 : posOf(c));
    const sorted = [...nat].sort((a, b) => pos(a) - pos(b));
    const vals = sorted.map(pos);
    if (new Set(vals).size !== vals.length) continue;
    let lo = vals[0], hi = vals[vals.length - 1];
    if (hi - lo + 1 - vals.length > jokers.length) continue;
    let extra = jokers.length - (hi - lo + 1 - vals.length);
    const top = aceLow ? 13 : 14;
    while (extra > 0 && hi < top) { hi++; extra--; }
    while (extra > 0 && lo > 1 + (aceLow ? 0 : 1)) { lo--; extra--; }
    if (extra > 0) continue;
    const js = [...jokers];
    const order: { card: Card; p: number }[] = [];
    let value = 0;
    for (let p = lo; p <= hi; p++) {
      const n = sorted.find((c) => pos(c) === p);
      order.push({ card: n ?? js.shift()!, p });
      value += posValue(p);
    }
    if (!best || value > best.value) best = { value, order };
  }
  return best ? best.order : null;
}

function deal(rng: Rng, seats: number[], dealer: number, scores: Record<number, number>, round: number, target: number): KonkanState {
  // 5 لاعبين أو أكثر: 3 دست (ومعها 3 جوكرية) عشان يبقى «سحب» يكفي
  const decks = seats.length > 4 ? 3 : 2;
  const deck = shuffle(makeDeck(decks, decks), rng);
  const first = seats[(seats.indexOf(dealer) + 1) % seats.length];
  const hands: Record<number, Card[]> = {};
  let k = 0;
  for (const x of seats) { const n = x === first ? 15 : 14; hands[x] = deck.slice(k, k + n); k += n; }
  return {
    seats, dealer, hands, stock: deck.slice(k), pile: [], melds: [], nextMeldId: 1,
    opened: Object.fromEntries(seats.map((x) => [x, false])), turn: first, step: 'act', took: null, pending: [],
    phase: 'playing', scores, round, lastRound: null, winner: null, target,
  };
}

export function newKonkan(rng: Rng, seats: number[], target = 501): KonkanState {
  if (seats.length < 2 || seats.length > 7) fail('الكنكان من 2 إلى 7 لاعبين');
  return deal(rng, seats, seats[seats.length - 1], Object.fromEntries(seats.map((x) => [x, 0])), 1, target);
}

export const pendingValue = (s: KonkanState) => s.melds.filter((m) => s.pending.includes(m.id)).reduce((a, m) => a + (meldInfo(m.cards)?.value ?? 0), 0);
/** يقدر يلصق على تنزيلات غيره: فاتح من قبل، أو تنزيلاته في هالدور وصلت 51 */
const canLayoff = (s: KonkanState, seat: number) => s.opened[seat] || pendingValue(s) >= openMinOf(s);

function takeFromHand(s: KonkanState, seat: number, ids: number[]): Card[] {
  const hand = s.hands[seat];
  const cards = ids.map((id) => hand.find((c) => c.id === id));
  if (!ids.length || cards.some((c) => !c) || new Set(ids).size !== ids.length) fail('حدد أوراق من يدك');
  return cards as Card[];
}

export function draw(s: KonkanState, seat: number, from: 'stock' | 'pile', rng: Rng): KonkanState {
  if (s.phase !== 'playing' || s.turn !== seat) fail('ليس دورك');
  if (s.step !== 'draw') fail('سحبت خلاص');
  if (from === 'pile') {
    const top = s.pile[s.pile.length - 1];
    if (!top) fail('الأرض فاضية');
    if (isJoker(top)) fail('ما تقدر تاخذ الجوكر من الأرض');
    return { ...s, pile: s.pile.slice(0, -1), hands: { ...s.hands, [seat]: [...s.hands[seat], top] }, step: 'act', took: top.id };
  }
  let stock = s.stock;
  let pile = s.pile;
  // خلص السحب: ورق الأرض (إلا آخر ورقة) ينخلط ويصير سحب
  if (!stock.length) {
    if (pile.length <= 1) fail('ما بقى ورق');
    stock = shuffle(pile.slice(0, -1), rng);
    pile = pile.slice(-1);
  }
  const shuffles = (s.shuffles ?? 0) + (s.stock.length ? 0 : 1);
  return { ...s, stock: stock.slice(1), pile, hands: { ...s.hands, [seat]: [...s.hands[seat], stock[0]] }, step: 'act', took: null, ...(shuffles ? { shuffles } : {}) };
}

export function meld(s: KonkanState, seat: number, ids: number[]): KonkanState {
  if (s.phase !== 'playing' || s.turn !== seat) fail('ليس دورك');
  if (s.step !== 'act') fail('اسحب أول');
  const cards = takeFromHand(s, seat, ids);
  if (jokerCount(cards) > 1) fail('جوكر واحد بس في كل مشروع');
  const last = lastCardRule(s.hands[seat], ids);
  if (last) fail(last);
  const info = meldInfo(cards);
  if (!info) fail('هذي الأوراق ما تكوّن مجموعة ولا سرا');
  // مجموع التنزيل واللصق في الجولة أكثر شي ١٤ (الورقة الـ١٥ ترتمي)
  if (downCount(s, seat) + cards.length > MAX_DOWN) fail(downMsg);
  const m: Meld = { id: s.nextMeldId, owner: seat, kind: info!.kind, cards };
  return goneOut({
    ...s, melds: [...s.melds, m], nextMeldId: s.nextMeldId + 1, down: addDown(s, seat, cards.length),
    hands: { ...s.hands, [seat]: s.hands[seat].filter((c) => !ids.includes(c.id)) },
    pending: s.opened[seat] ? s.pending : [...s.pending, m.id],
  }, seat);
}

/** نزّل كل ورقه (بدون ما يحتاج يرمي): يخلّص الجولة. لو ما كان نازل قبل هالدور = «هند» */
function goneOut(s: KonkanState, seat: number): KonkanState {
  if (s.hands[seat].length) return s;
  const hand = !s.opened[seat];
  return endRound({ ...s, opened: { ...s.opened, [seat]: true }, pending: [], took: null }, seat, hand);
}

export function layoff(s: KonkanState, seat: number, meldId: number, ids: number[]): KonkanState {
  if (s.phase !== 'playing' || s.turn !== seat) fail('ليس دورك');
  if (s.step !== 'act') fail('اسحب أول');
  const m = s.melds.find((x) => x.id === meldId);
  if (!m) fail('اختر مشروع');
  if (!canLayoff(s, seat) && !s.pending.includes(meldId)) fail(`لازم تفتح أول بـ${openMinOf(s)} أو أكثر`);
  const cards = takeFromHand(s, seat, ids);
  // الجوكر اللي أخذه بالتبديل: ينزل في تنزيل جديد بس (ما ينلصق)
  if (s.swapped && ids.includes(s.swapped.joker)) fail('الجوكر اللي أخذته لازم تسوي فيه مشروع جديد، أو رجّعه مكانه');
  const last = lastCardRule(s.hands[seat], ids);
  if (last) fail(last);
  // جوكر واحد بس في كل تنزيل (التنزيلات القديمة اللي فيها جوكرين تبقى، بس ما ينضاف لها جوكر)
  if (jokerCount(cards) && jokerCount(m!.cards) + jokerCount(cards) > 1) fail('هالمشروع فيه جوكر، جوكر واحد بس في كل مشروع');
  const all = [...m!.cards, ...cards];
  const info = meldInfo(all);
  if (!info || info.kind !== m!.kind) fail('الأوراق ما تركب على هالمشروع');
  if (downCount(s, seat) + cards.length > MAX_DOWN) fail(downMsg);
  return goneOut({
    ...s, melds: s.melds.map((x) => (x.id === meldId ? { ...x, cards: all } : x)), down: addDown(s, seat, cards.length),
    hands: { ...s.hands, [seat]: s.hands[seat].filter((c) => !ids.includes(c.id)) },
  }, seat);
}

/**
 * أخذ ورقة الأرض وما قدر يستخدمها (مثلاً ما يوصل 51 للفتح): يرجعها للأرض ويرجع لخطوة السحب،
 * بدل ما يعلق (ما يقدر يرمي قبل ما ينزّلها)
 */
export function returnTaken(s: KonkanState, seat: number): KonkanState {
  if (s.phase !== 'playing' || s.turn !== seat) fail('ليس دورك');
  if (s.took === null) fail('ما أخذت ورقة من الأرض');
  const card = s.hands[seat].find((c) => c.id === s.took);
  if (!card) fail('نزّلت ورقة الأرض خلاص');
  // undid: الروبوت ما يرجع ياخذها مرة ثانية في نفس الدور
  return { ...s, hands: { ...s.hands, [seat]: s.hands[seat].filter((c) => c.id !== s.took) }, pile: [...s.pile, card!], step: 'draw', took: null, undid: true };
}

/** يرجع تنزيلات هالدور ليده (قبل ما يفتح) */
export function undo(s: KonkanState, seat: number): KonkanState {
  if (s.turn !== seat || !s.pending.length) fail('ما فيه شي ترجعه');
  // نزّل ٥١ أو أكثر: خلاص فتح، ما يقدر يتراجع
  if (pendingValue(s) >= openMinOf(s)) fail(`نزّلت ${pendingValue(s)}، ما تقدر تتراجع بعد ما توصل ${openMinOf(s)}`);
  const back = s.melds.filter((m) => s.pending.includes(m.id)).flatMap((m) => m.cards);
  return { ...s, undid: true, melds: s.melds.filter((m) => !s.pending.includes(m.id)), pending: [], hands: { ...s.hands, [seat]: [...s.hands[seat], ...back] }, down: addDown(s, seat, -back.length) };
}

/** يقدر يبدّل هالورقة بجوكر هالتنزيل؟ (التنزيل يبقى صحيح بنفس نوعه لو حطينا الورقة مكان الجوكر) */
export function swapFits(m: Meld, joker: Card, card: Card): boolean {
  if (isJoker(card)) return false;
  const info = meldInfo(m.cards.map((c) => (c.id === joker.id ? card : c)));
  return !!info && info.kind === m.kind;
}

/** أول جوكر نازل يتبدل بهالورقة (اللي ما بدّله في هالدور) */
function findSwap(s: KonkanState, card: Card, meldId?: number): { m: Meld; joker: Card } | null {
  for (const m of s.melds) {
    if (meldId !== undefined && m.id !== meldId) continue;
    for (const j of m.cards.filter(isJoker)) if (swapFits(m, j, card)) return { m, joker: j };
  }
  return null;
}

/** تبديل الجوكر: اللي فاتح، في دوره، يحط الورقة الحقيقية مكان الجوكر وياخذه (لازم ينزّله في نفس الدور) */
export function swapJoker(s: KonkanState, seat: number, cardId: number, meldId?: number): KonkanState {
  if (s.phase !== 'playing' || s.turn !== seat) fail('ليس دورك');
  if (s.step !== 'act') fail('اسحب أول');
  if (!canLayoff(s, seat)) fail(`لازم تكون فاتح (${openMinOf(s)} أو أكثر) عشان تبدّل الجوكر`);
  if (s.swapped && s.hands[seat].some((c) => c.id === s.swapped!.joker)) fail('نزّل الجوكر اللي أخذته أول');
  const card = s.hands[seat].find((c) => c.id === cardId);
  if (!card) fail('حدد ورقة من يدك');
  const f = findSwap(s, card!, meldId);
  if (!f) fail(`${cardName(card!)} ما تعوّض أي جوكر نازل`);
  const { m, joker } = f!;
  return {
    ...s,
    melds: s.melds.map((x) => (x.id === m.id ? { ...x, cards: x.cards.map((c) => (c.id === joker.id ? card! : c)) } : x)),
    hands: { ...s.hands, [seat]: [...s.hands[seat].filter((c) => c.id !== card!.id), joker] },
    swapped: { joker: joker.id, meld: m.id, card: card!.id },
  };
}

/** ما قدر ينزّل الجوكر اللي أخذه: يرجع مكانه في التنزيل، وورقته ترجع ليده */
export function returnJoker(s: KonkanState, seat: number): KonkanState {
  if (s.phase !== 'playing' || s.turn !== seat) fail('ليس دورك');
  const sw = s.swapped;
  const joker = sw ? s.hands[seat].find((c) => c.id === sw.joker) : null;
  if (!sw || !joker) fail('ما عندك جوكر ترجعه');
  const m = s.melds.find((x) => x.id === sw!.meld);
  const card = m?.cards.find((c) => c.id === sw!.card);
  if (!m || !card) fail('الورقة ما عادت في المشروع');
  return {
    ...s,
    melds: s.melds.map((x) => (x.id === m!.id ? { ...x, cards: x.cards.map((c) => (c.id === card!.id ? joker! : c)) } : x)),
    hands: { ...s.hands, [seat]: [...s.hands[seat].filter((c) => c.id !== joker!.id), card!] },
    swapped: null,
  };
}

/** الجوكر في التنزيل بدل أي ورقة (للقراءة): في السرا الورقة نفسها، وفي المجموعة الرقم */
function jokerLabel(m: Meld, j: Card): string {
  const nat = m.cards.filter((c) => !isJoker(c));
  if (!nat.length) return 'جوكر';
  if (m.kind === 'set') return `جوكر بدل ${cardName({ r: nat[0].r, s: 'X' }).trim()}`;
  const p = orderMeldPos(m.cards)?.find((x) => x.card.id === j.id)?.p;
  if (!p) return 'جوكر';
  return `جوكر بدل ${cardName({ r: p === 1 || p === 14 ? 'A' : RANKS[p - 2], s: nat[0].s })}`;
}

export function discard(s: KonkanState, seat: number, id: number): KonkanState {
  if (s.phase !== 'playing' || s.turn !== seat) fail('ليس دورك');
  if (s.step !== 'act') fail('اسحب أول');
  const card = s.hands[seat].find((c) => c.id === id);
  if (!card) fail('الورقة ليست معك');
  // ورقة الأرض لازم تنزل في هالدور: لو رجعت ليدك (تراجعت عن التنزيل) يرجع الإلزام، ما ترمي غيرها لين تنزلها
  if (s.took !== null && s.hands[seat].some((c) => c.id === s.took)) fail('لازم تنزّل الورقة اللي أخذتها من الأرض، أو رجّعها للأرض واسحب');
  // الجوكر ما ينرمى في الأرض (إلا لو ما بقى في يده غير جوكرية، عشان ما يعلق)
  if (isJoker(card!) && (s.hands[seat].some((c) => !isJoker(c)) || s.hands[seat].length === 1)) fail('ما تقدر ترمي الجوكر');
  // الجوكر اللي أخذه بالتبديل لازم ينزل في نفس الدور
  if (s.swapped && s.hands[seat].some((c) => c.id === s.swapped!.joker)) fail('لازم تنزّل الجوكر اللي أخذته، أو رجّعه مكانه');
  const rest = s.hands[seat].filter((c) => c.id !== id);
  const allAtOnce = !s.opened[seat] && rest.length === 0;
  if (!s.opened[seat] && s.pending.length && !allAtOnce && pendingValue(s) < openMinOf(s)) fail(`مشاريعك ${pendingValue(s)}، لازم ${openMinOf(s)} أو أكثر (أو تراجع)`);
  const opened = s.pending.length ? { ...s.opened, [seat]: true } : s.opened;
  const t: KonkanState = { ...s, hands: { ...s.hands, [seat]: rest }, pile: [...s.pile, card!], opened, pending: [], took: null };
  if (!rest.length) return endRound(t, seat, allAtOnce);
  return { ...t, turn: nextOf(t, seat), step: 'draw', undid: false, swapped: null };
}

/** فرق: عدد الفرق (لاعبين في كل فريق: 4 = فريقين) */
export const konkanTeamCount = (s: KonkanState) => Math.max(2, Math.floor(s.seats.length / 2));
/** فرق: شريك اللاعب (اللي قدامه). الفرق تتناوب في الدور فالشريك بعده بعدد الفرق */
export const konkanPartner = (s: KonkanState, x: number) => s.seats[(s.seats.indexOf(x) + konkanTeamCount(s)) % s.seats.length];
/** فرق: رقم فريق اللاعب ومجموع كل فريق */
const teamOfK = (s: KonkanState, x: number) => s.seats.indexOf(x) % konkanTeamCount(s);
const teamIdx = (s: KonkanState) => [...Array(konkanTeamCount(s)).keys()];
export const konkanTeamTotals = (s: KonkanState, scores = s.scores) => teamIdx(s).map((t) => s.seats.filter((x) => teamOfK(s, x) === t).reduce((a, x) => a + scores[x], 0));
export const konkanTeamName = (s: KonkanState, names: string[], t: number) => `فريق ${s.seats.filter((x) => teamOfK(s, x) === t).map((x) => names[x]).join(' و')}`;
/** فرق: كل الفرق بأسمائها ومجموعها «فريق أ وب 120، فريق ج ود 80» */
const teamsText = (s: KonkanState, names: string[]) => { const tot = konkanTeamTotals(s); return teamIdx(s).map((t) => `${konkanTeamName(s, names, t)} ${tot[t]}`).join('، '); };

function endRound(s: KonkanState, winner: number, hand: boolean): KonkanState {
  const mult = hand ? 2 : 1;
  const points: Record<number, number> = {};
  // فرق: اللي خلّص تنحسب له نقاطه بس، وشريكه ما ينحسب عليه شي (صفر) مهما بقي في يده
  const partner = s.teams ? konkanPartner(s, winner) : null;
  for (const x of s.seats) {
    if (x === winner) points[x] = hand ? -60 : -30;
    else if (x === partner) points[x] = 0;
    else points[x] = mult * (s.opened[x] ? s.hands[x].reduce((a, c) => a + penaltyValue(c), 0) : 100);
  }
  const scores = Object.fromEntries(s.seats.map((x) => [x, s.scores[x] + points[x]]));
  // فرق: نقاط الشريكين تنجمع، وتنتهي لما يوصل فريق للحد، ويفوز الفريق الأقل (winner = أول لاعب في الفريق الفائز)
  if (s.teams) {
    const tot = konkanTeamTotals(s, scores);
    const over = tot.some((x) => x >= s.target);
    const wt = tot.indexOf(Math.min(...tot));
    return { ...s, scores, lastRound: { winner, hand, points }, phase: over ? 'over' : 'roundOver', winner: over ? s.seats[wt] : null };
  }
  // فردي: اللي يتعدى الحد يطلع والباقين يكملون، وآخر واحد يبقى يفوز.
  // لو طلعوا كلهم في نفس الجولة: الأقل يفوز، ولو تعادلوا جولة فاصلة بين المتعادلين
  const base = { ...s, scores, lastRound: { winner, hand, points } };
  const alive = s.tie ? [] : s.seats.filter((x) => scores[x] < s.target);
  const busted = s.tie ? [] : s.seats.filter((x) => scores[x] >= s.target).sort((a, b) => scores[b] - scores[a]);
  const out = [...(s.out ?? []), ...busted];
  if (alive.length >= 2) return { ...base, out, next: alive, tie: false, phase: 'roundOver', winner: null };
  if (alive.length === 1) return { ...base, out, next: undefined, tie: false, phase: 'over', winner: alive[0] };
  const best = Math.min(...s.seats.map((x) => scores[x]));
  const tied = s.seats.filter((x) => scores[x] === best);
  const rest = s.seats.filter((x) => scores[x] !== best).sort((a, b) => scores[b] - scores[a]);
  if (tied.length === 1) return { ...base, out: [...(s.out ?? []), ...rest], next: undefined, tie: false, phase: 'over', winner: tied[0] };
  return { ...base, out: [...(s.out ?? []), ...rest], next: tied, tie: true, phase: 'roundOver', winner: null };
}

/** الجولة الجاية في الفردي: اللي باقين بس، والموزّع يدور على ترتيب الكل */
function nextRound(s: KonkanState, rng: Rng): KonkanState {
  const all = s.all ?? s.seats;
  const seats = s.next ?? s.seats;
  let d = nextOf(s, s.dealer);
  if (!seats.includes(d)) {
    // الموزّع طلع: نختار اللي قبل أول لاعب باقي بعده عشان يبدأ اللي عليه الدور
    const i = all.indexOf(d);
    const first = [...all.slice(i), ...all.slice(0, i)].find((x) => seats.includes(x))!;
    d = seats[(seats.indexOf(first) - 1 + seats.length) % seats.length];
  }
  const n = deal(rng, seats, d, s.scores, s.round + 1, s.target);
  return { ...n, all, out: s.out ?? [], tie: s.tie ?? false, ...(s.openMin ? { openMin: s.openMin } : {}) };
}

// ───── الروبوت ─────

/** يدوّر على تنزيلات في اليد (مجموعات وسرايا، ويكمّل بالجوكر) */
function findMelds(hand: Card[]): Card[][] {
  const used = new Set<number>();
  const out: Card[][] = [];
  const jokers = hand.filter((c) => c.r === 'JK');
  const free = () => hand.filter((c) => c.r !== 'JK' && !used.has(c.id));
  // سرايا
  for (const su of ['S', 'H', 'D', 'C'] as const) {
    const cs = free().filter((c) => c.s === su).sort((a, b) => rankIndex(a.r) - rankIndex(b.r));
    let run: Card[] = [];
    for (const c of cs) {
      if (run.length && rankIndex(c.r) === rankIndex(run[run.length - 1].r)) continue;
      if (run.length && rankIndex(c.r) !== rankIndex(run[run.length - 1].r) + 1) { if (run.length >= 3) { out.push(run); run.forEach((x) => used.add(x.id)); } run = []; }
      run.push(c);
    }
    if (run.length >= 3) { out.push(run); run.forEach((x) => used.add(x.id)); }
  }
  // مجموعات
  for (const r of RANKS) {
    const cs = free().filter((c) => c.r === r);
    const bySuit = new Map(cs.map((c) => [c.s, c]));
    if (bySuit.size >= 3) { const g = [...bySuit.values()].slice(0, 4); out.push(g); g.forEach((x) => used.add(x.id)); }
  }
  // الجوكر يكمّل زوج (نفس الرقم) أو ورقتين متتاليتين
  for (const j of jokers) {
    const f = free();
    const pair = RANKS.map((r) => f.filter((c) => c.r === r)).find((cs) => new Set(cs.map((c) => c.s)).size >= 2);
    if (pair) { const g = [pair[0], pair.find((c) => c.s !== pair[0].s)!, j]; if (meldInfo(g)) { out.push(g); g.forEach((x) => used.add(x.id)); continue; } }
  }
  return out;
}

/** الورقة تركب على تنزيل نازل في الطاولة (لصق)؟ */
const fitsMeld = (m: Meld, c: Card) => {
  if (isJoker(c) && jokerCount(m.cards) > 0) return false;
  const info = meldInfo([...m.cards, c]);
  return !!info && info.kind === m.kind;
};

/**
 * ورقة الأرض تنفعه الحين؟ (يقدر ينزّلها في نفس الدور): تكمّل له تنزيل جديد، أو تنلصق على تنزيل لو هو فاتح.
 * وقبل ما يفتح: ياخذها بس لو تنزيلاته معها توصل ٥١ (أو تخلّص يده كلها)
 */
/** تنزيل أو لصق مسموح: ما يتعدى حد الـ١٤ في الجولة */
const newMeldOk = (s: KonkanState, seat: number, g: Card[]) => downCount(s, seat) + g.length <= MAX_DOWN;

function pileHelps(s: KonkanState, seat: number): boolean {
  const top = s.pile[s.pile.length - 1];
  if (!top || isJoker(top) || s.undid) return false;
  const hand = s.hands[seat];
  if (s.opened[seat] && downCount(s, seat) < MAX_DOWN && s.melds.some((m) => fitsMeld(m, top))) return true;
  const melds = findMelds([...hand, top]);
  if (!melds.some((g) => g.some((c) => c.id === top.id) && newMeldOk(s, seat, g))) return false;
  if (s.opened[seat]) return true;
  const total = melds.reduce((a, m) => a + (meldInfo(m)?.value ?? 0), 0);
  // قبل ما يفتح: تنزيلاته توصل ٥١، أو «هند» (ينزّل كل ورقه إلا وحدة يرميها)
  return total >= openMinOf(s) || melds.flat().length === hand.length;
}

/** الورقة تفيد الخصم لو رماها: تنلصق على تنزيل في الطاولة، أو تعوّض جوكر نازل (ياخذ الجوكر) */
const helpsOthers = (s: KonkanState, c: Card) => s.melds.some((m) => fitsMeld(m, c)) || !!findSwap(s, c);

function botAction(s: KonkanState, seat: number): CardAction | null {
  if (s.phase !== 'playing' || s.turn !== seat) return null;
  // ورقة الأرض تكمّل له مشروع: ياخذها بدل السحب
  if (s.step === 'draw') return { op: 'button', id: pileHelps(s, seat) ? 'draw:pile' : 'draw:stock' };
  const hand = s.hands[seat];
  const melds = findMelds(hand);
  const total = melds.reduce((a, m) => a + (meldInfo(m)?.value ?? 0), 0);
  // أخذ ورقة الأرض: ينزّلها أول شي (في تنزيل جديد، أو يلصقها)
  const took = s.took !== null ? hand.find((c) => c.id === s.took) : undefined;
  if (took && !s.undid) {
    const withTook = melds.find((g) => g.some((c) => c.id === took.id) && newMeldOk(s, seat, g) && !lastCardRule(hand, g.map((c) => c.id)));
    if (withTook && (s.opened[seat] || s.pending.length || total >= openMinOf(s) || melds.flat().length === hand.length - 1)) {
      return { op: 'button', id: 'meld', cards: withTook.map((c) => c.id) };
    }
    if (canLayoff(s, seat) && hand.length > 1 && downCount(s, seat) < MAX_DOWN && !lastCardRule(hand, [took.id])) {
      const m = s.melds.find((x) => fitsMeld(x, took));
      if (m) return { op: 'button', id: `pile:meld:${m.id}`, cards: [took.id] };
    }
  }
  const okMeld = melds.find((g) => newMeldOk(s, seat, g) && !lastCardRule(hand, g.map((c) => c.id)));
  if (okMeld && !s.undid && (s.opened[seat] || s.pending.length || total >= openMinOf(s) || melds.flat().length === hand.length - 1)) {
    return { op: 'button', id: 'meld', cards: okMeld.map((c) => c.id) };
  }
  // نزّل في هالدور وما وصل 51 (وما خلّص ورقه): يرجع التنزيل
  if (!s.opened[seat] && s.pending.length && pendingValue(s) < openMinOf(s) && hand.length > 1) return { op: 'button', id: 'undo' };
  // يلصق ورقة على تنزيل لو يقدر (الجوكر بس على تنزيل ما فيه جوكر)
  if (canLayoff(s, seat)) {
    for (const c of hand) for (const m of s.melds) {
      if (isJoker(c) && (jokerCount(m.cards) > 0 || s.swapped?.joker === c.id)) continue;
      if (lastCardRule(hand, [c.id])) continue;
      const info = meldInfo([...m.cards, c]);
      if (info && info.kind === m.kind && hand.length > 1 && downCount(s, seat) < MAX_DOWN) return { op: 'button', id: `pile:meld:${m.id}`, cards: [c.id] };
    }
  }
  // أخذ ورقة الأرض وما قدر ينزّلها: يرجعها ويسحب
  if (took && !s.pending.length) return { op: 'button', id: 'return' };
  // أخذ جوكر بالتبديل وما قدر ينزّله: يرجعه مكانه
  if (s.swapped && hand.some((c) => c.id === s.swapped!.joker)) return { op: 'button', id: 'returnJoker' };
  // تبديل الجوكر: لو عنده ورقة تعوّض جوكر نازل، وفيه تنزيل ثاني (ما فيه جوكر) يلصق عليه الجوكر بعدها
  if (canLayoff(s, seat) && !s.swapped && hand.length > 2) {
    for (const c of hand) {
      const f = findSwap(s, c);
      // بعد التبديل يقدر يسوي تنزيل جديد فيه الجوكر
      if (f && findMelds([...hand.filter((x) => x.id !== c.id), f.joker]).some((g) => g.some((x) => x.id === f.joker.id) && newMeldOk(s, seat, g))) {
        return { op: 'button', id: 'swap', cards: [c.id] };
      }
    }
  }
  // يرمي أكبر ورقة ما تنفعه (غير الجوكر)، وما يرمي ورقة تفيد الخصم (تنلصق على تنزيل في الطاولة أو تاخذ جوكر)
  const counts = (c: Card) => hand.filter((x) => x.r === c.r).length + hand.filter((x) => x.s === c.s && Math.abs(rankIndex(x.r) - rankIndex(c.r)) === 1).length;
  // الجولة طوّلت (السحب خلص وانخلط مرتين): الكل ماسك أوراقه وما أحد يخلّص، فيرجع يرمي عادي عشان تمشي الجولة
  const risky = (c: Card) => ((s.shuffles ?? 0) < 2 && helpsOthers(s, c) ? 1 : 0);
  const pick = [...hand].filter((c) => c.r !== 'JK').sort((a, b) => risky(a) - risky(b) || counts(a) - counts(b) || penaltyValue(b) - penaltyValue(a))[0] ?? hand[0];
  return { op: 'button', id: 'discard', cards: [pick.id] };
}

// ───── العرض وقارئ الشاشة ─────

const meldText = (m: Meld) => {
  const order = orderMeld(m.cards);
  return `${m.kind === 'set' ? 'مجموعة' : 'سرا'}: ${order.map((c) => (isJoker(c) ? jokerLabel(m, c) : cardName(c))).join('، ')}`;
};

const ruleText = (s: KonkanState) => (s.teams ? `اللي يوصل ${s.target} تنتهي المباراة، والأقل يفوز`
  : s.tie ? 'جولة فاصلة، الأقل نقاط يفوز' : `اللي يوصل ${s.target} يطلع، وآخر واحد يبقى يفوز`);
const allOf = (s: KonkanState) => s.all ?? s.seats;

/** الطاولة: كومة السحب وكومة الأرض، وشريط الفتح (قبل ما تنزل الـ51) */
function konkanBoard(s: KonkanState, me: number, names: string[]): CardsBoard {
  const top = s.pile[s.pile.length - 1];
  const canDraw = s.phase === 'playing' && s.turn === me && s.step === 'draw';
  const stock = { count: s.stock.length, can: canDraw, text: `السحب: ${s.stock.length} ورقة${canDraw ? '، اضغط تسحب' : ''}` };
  const discard = { card: top ? face(top) : null, count: s.pile.length, can: canDraw && !!top && !isJoker(top), text: top ? `الأرض: ${cardName(top)}${canDraw ? '، اضغط تاخذها' : ''}` : 'الأرض فاضية' };
  const b: CardsBoard = { title: '', sub: ruleText(s), tone: 'green', stock, discard, read: `${stock.text}. ${discard.text}` };
  if (me >= 0 && s.phase === 'playing' && s.seats.includes(me) && !s.opened[me]) {
    const v = pendingValue(s.turn === me ? s : { ...s, pending: [] });
    const took = s.turn === me && s.took !== null ? s.hands[me].find((c) => c.id === s.took) : null;
    b.progress = { value: v, need: openMinOf(s), text: `مشاريعك ${v} من ${openMinOf(s)}${took ? `، ولازم تنزّل ${cardName(took)} اللي أخذتها` : ''}` };
  }
  return b;
}

function ui(s: KonkanState, mySeat: number | null, names: string[]): CardsUi {
  const me = mySeat ?? -1;
  const myTurn = s.phase === 'playing' && s.turn === me;
  const hand = me >= 0 && s.hands[me] ? sortHand(s.hands[me]) : [];
  const top = s.pile[s.pile.length - 1];
  const buttons: CardsUi['buttons'] = [];
  if (myTurn && s.step === 'draw') {
    buttons.push({ id: 'draw:stock', label: 'اسحب ورقة', primary: true });
    if (top && !isJoker(top)) buttons.push({ id: 'draw:pile', label: `خذ ${cardName(top)}`, primary: true });
  }
  if (myTurn && s.step === 'act') {
    buttons.push({ id: 'meld', label: 'نزّل المشروع', primary: true, needsSelection: true });
    buttons.push({ id: 'discard', label: 'ارمِ المحدد', needsSelection: true });
    // التراجع قبل ما يوصل ٥١ بس: بعدها خلاص فتح
    if (s.pending.length && pendingValue(s) < openMinOf(s)) buttons.push({ id: 'undo', label: 'رجّع المشروع' });
    // أخذ من الأرض وما نزّلها: يقدر يرجعها ويسحب من جديد
    if (s.took !== null && s.hands[me]?.some((c) => c.id === s.took)) buttons.push({ id: 'return', label: 'رجّع ورقة الأرض' });
    // تبديل الجوكر: فاتح، وعنده ورقة تعوّض جوكر نازل
    const holding = s.swapped && s.hands[me]?.some((c) => c.id === s.swapped!.joker);
    if (!holding && canLayoff(s, me) && s.hands[me]?.some((c) => findSwap(s, c))) buttons.push({ id: 'swap', label: 'بدّل الجوكر', needsSelection: true });
    if (holding) buttons.push({ id: 'returnJoker', label: 'رجّع الجوكر' });
  }
  const status = s.phase === 'over' ? `انتهت، فاز ${s.teams ? konkanTeamName(s, names, teamOfK(s, s.winner ?? s.seats[0])) : names[s.winner ?? 0]}` : `الجولة ${s.round}، السحب ${s.stock.length}${top ? `، في الأرض ${cardName(top)}` : ''}`;
  const note = (x: number) => (!s.seats.includes(x) ? 'طلع' : s.opened[x] ? 'نازل' : '');
  const turnText = s.phase === 'over' ? status : s.phase === 'roundOver' ? 'انتهت الجولة'
    : s.turn === me ? (s.step === 'draw' ? 'دورك، اسحب' : 'دورك، نزّل أو ارمِ ورقة') : `دور ${names[s.turn]}`;
  return {
    game: 'konkan',
    myTurn,
    prompt: !myTurn ? '' : s.step === 'draw' ? `دورك، اسحب ورقة${top ? ` أو خذ ${cardName(top)} من الأرض` : ''}`
      : s.swapped && s.hands[me]?.some((c) => c.id === s.swapped!.joker) ? 'أخذت الجوكر: سوّ فيه مشروع جديد، أو رجّعه مكانه' : 'دورك، ارمِ ورقة',
    status,
    // فرق: نتيجة لكل فريق (مجموع الشريكين)
    scores: s.teams ? teamIdx(s).map((t) => ({ name: konkanTeamName(s, names, t), value: konkanTeamTotals(s)[t] }))
      : allOf(s).map((x) => ({ name: names[x], value: s.scores[x] })),
    seats: allOf(s).map((x) => ({ seat: x, name: names[x], count: s.hands[x]?.length ?? 0, note: note(x), turn: s.phase === 'playing' && s.turn === x })),
    // الأرض والسحب صاروا على الطاولة (board)
    center: [],
    // التنزيلات مجمعة: كل لاعب تنزيلاته تحت اسمه
    piles: [...s.melds].sort((a, b) => s.seats.indexOf(a.owner) - s.seats.indexOf(b.owner) || a.id - b.id)
      .map((m) => ({ id: `meld:${m.id}`, title: m.kind === 'set' ? 'مجموعة' : 'سرا', text: `مشروع ${names[m.owner]}، ${meldText(m)}`, cards: orderMeld(m.cards).map(face), group: names[m.owner] })),
    board: s.phase === 'over' ? undefined : konkanBoard(s, me, names),
    hand: hand.map((c) => ({ id: c.id, r: c.r, s: c.s, label: cardName(c), legal: myTurn && s.step === 'act' })),
    select: true,
    buttons,
    reads: {
      up: turnText,
      down: `النقاط: ${allOf(s).map((x) => `${names[x]} ${s.scores[x]}${s.seats.includes(x) ? '' : '، طلع'}`).join('، ')}. ${ruleText(s)}`,
      left: s.melds.length ? s.melds.map((m, k) => `${k + 1}، ${names[m.owner]}: ${meldText(m)}`).join('. ') : 'لا يوجد مشاريع على الأرض',
      right: `${status}. ${allOf(s).map((x) => (s.seats.includes(x) ? `${names[x]} ${s.hands[x].length} أوراق${s.opened[x] ? '، نازل' : ''}` : `${names[x]} طلع`)).join('، ')}`,
    },
  };
}

function events(before: KonkanState, after: KonkanState, seat: number, a: CardAction, names: string[]): string[] {
  const out: string[] = [];
  const n = names[seat];
  if (a.op === 'button') {
    if (a.id === 'draw:stock') out.push(`${n} سحب ورقة`);
    else if (a.id === 'draw:pile') out.push(`${n} أخذ ${cardName(before.pile[before.pile.length - 1])} من الأرض`);
    else if (a.id === 'meld') out.push(`${n} نزّل مشروع ${meldText(after.melds[after.melds.length - 1])}`);
    else if (a.id.startsWith('pile:meld:')) out.push(`${n} لصق ${(a.cards ?? []).map((id) => cardName(before.hands[seat].find((c) => c.id === id)!)).join('، ')}`);
    else if (a.id === 'undo') out.push(`${n} رجّع المشروع`);
    else if (a.id === 'return') out.push(`${n} رجّع ${cardName(after.pile[after.pile.length - 1])} للأرض`);
    else if (a.id === 'swap' && after.swapped) out.push(`${n} بدّل الجوكر بـ${cardName(before.hands[seat].find((c) => c.id === after.swapped!.card)!)}`);
    else if (a.id === 'returnJoker') out.push(`${n} رجّع الجوكر مكانه`);
    else if (a.id === 'discard') {
      if (!before.opened[seat] && after.opened[seat]) out.push(`${n} فتح بـ${pendingValue(before)}`);
      out.push(`${n} رمى ${cardName(after.pile[after.pile.length - 1])}`);
    }
  }
  if (after.lastRound && after.lastRound !== before.lastRound) {
    const r = after.lastRound;
    out.push(`${names[r.winner]} خلّص${r.hand ? '، هند! النقاط دبل' : ''}`);
    out.push(`نقاط الجولة: ${after.seats.map((x) => `${names[x]} ${r.points[x]}`).join('، ')}`);
    if (after.teams) {
      out.push(`المجموع: ${teamsText(after, names)}`);
      if (after.phase === 'over') out.push(`انتهت المباراة، فاز ${konkanTeamName(after, names, teamOfK(after, after.winner!))}`);
    } else {
      out.push(`المجموع: ${after.seats.map((x) => `${names[x]} ${after.scores[x]}`).join('، ')}`);
      const gone = (after.out ?? []).filter((x) => !(before.out ?? []).includes(x));
      if (gone.length) out.push(`${gone.map((x) => names[x]).join(' و')} ${gone.length > 1 ? 'تعدّوا' : 'تعدّى'} ${after.target} و${gone.length > 1 ? 'طلعوا' : 'طلع'}`);
      if (after.phase === 'over') out.push(`انتهت المباراة، فاز ${names[after.winner!]}`);
      else if (after.tie) out.push(`تعادل بين ${after.next!.map((x) => names[x]).join(' و')}، جولة فاصلة`);
    }
  } else if (after.turn !== before.turn && after.phase === 'playing') out.push(`دور ${names[after.turn]}`);
  return out;
}

export const konkanEngine: CardEngine<KonkanState> = {
  kind: 'konkan',
  counts: [2, 3, 4, 5, 6, 7],
  newGame(rng, seats, names, opts) {
    const teams = opts?.teams === true;
    if (teams && seats.length !== 4) fail('الكنكان فرق لأربعة لاعبين');
    // نهاية المباراة: اللي كتبه المالك (50 إلى 5000)، والافتراضي 501
    const want = Number(opts?.target);
    const target = Number.isFinite(want) && want >= 50 && want <= 5000 ? Math.round(want) : 501;
    // أول نزول: 51 (الافتراضي) أو 72
    const openMin = Number(opts?.open) === 72 ? 72 : undefined;
    const s: KonkanState = { ...newKonkan(rng, seats, target), ...(teams ? { teams: true } : {}), ...(openMin ? { openMin } : {}) };
    const who = teams ? `فرق: ${teamIdx(s).map((t) => konkanTeamName(s, names, t)).join(' ضد ')}` : `بين ${seats.length} لاعبين`;
    return { state: s, events: [`بدأ الكنكان ${who}، أول نزول ${openMinOf(s)}. يبدأ ${names[s.turn]}، معه 15 ورقة ويرمي ورقة`] };
  },
  apply(s, seat, a, rng, names): ApplyResult<KonkanState> {
    let after: KonkanState;
    const ids = a.op === 'button' ? a.cards ?? [] : [a.id];
    if (a.op === 'card') fail('حدد الأوراق واضغط زر');
    const id = (a as { id: string }).id;
    if (id === 'draw:stock' || id === 'draw:pile') after = draw(s, seat, id === 'draw:stock' ? 'stock' : 'pile', rng);
    else if (id === 'meld') after = meld(s, seat, ids);
    else if (id.startsWith('pile:meld:')) after = layoff(s, seat, Number(id.slice(10)), ids);
    else if (id === 'undo') after = undo(s, seat);
    else if (id === 'return') after = returnTaken(s, seat);
    else if (id === 'swap') { if (ids.length !== 1) fail('حدد ورقة وحدة تبدّل فيها الجوكر'); after = swapJoker(s, seat, ids[0]); }
    else if (id === 'returnJoker') after = returnJoker(s, seat);
    else if (id === 'discard') { if (ids.length !== 1) fail('حدد ورقة وحدة ترميها'); after = discard(s, seat, ids[0]); }
    else return fail('حركة غير معروفة');
    return { state: after!, events: events(s, after!, seat, a, names) };
  },
  bot: (s, seat) => botAction(s, seat),
  turn: (s) => (s.phase === 'playing' ? s.turn : null),
  autoDelay: (s) => (s.phase === 'roundOver' ? 7000 : null),
  auto(s, rng, names) {
    if (s.phase !== 'roundOver') return { state: s, events: [] };
    const n: KonkanState = s.teams ? { ...deal(rng, s.seats, nextOf(s, s.dealer), s.scores, s.round + 1, s.target), teams: true, ...(s.openMin ? { openMin: s.openMin } : {}) } : nextRound(s, rng);
    return { state: n, events: [`${n.tie ? `جولة فاصلة بين ${n.seats.map((x) => names[x]).join(' و')}` : 'جولة جديدة'}، يبدأ ${names[n.turn]}`] };
  },
  over: (s) => s.phase === 'over',
  ui,
  summary: (s, names) => (s.phase === 'over' ? '' : `النتيجة: ${s.seats.map((x) => `${names[x]} ${s.scores[x]}`).join('، ')}`),
};

/** للاختبارات */
export const konkanEndRound = endRound;
