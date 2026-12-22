// لونو (لعبة ورق ملونة، تصميمها واسمها من مجلسك): 108 ورقة بأربعة ألوان.
//  • كل لون: صفر واحد، واثنين من كل رقم 1 إلى 9، واثنين تخطي، واثنين عكس، واثنين اسحب 2. وأربع تغيير اللون، وأربع اسحب 4.
//  • ترمي ورقة بنفس اللون أو نفس الرقم/الرمز، أو تغيير اللون أو اسحب 4 في أي وقت.
//  • «اسحب 2» تنرد بـ«اسحب 2» وتتجمع العقوبة على اللي بعده.
//  • ما عندك ورقة تنلعب: تسحب وحدة، وإذا تنلعب تقدر ترميها على طول أو تمرّر.
//  • «لونو!» لما يبقى لك ورقة: لو نسيت وكشفك أحد قبل ما يبدأ اللي بعدك، تسحب ورقتين.
//  • اسحب 4: اللي بعده يقبل (يسحب 4 ويروح دوره) أو يعترض: لو كان عند الرامي لون مطابق هو يسحب 4،
//    ولو الاعتراض غلط المعترض يسحب 6 ويروح دوره.
//  • اللي يخلّص ياخذ نقاط أوراق الباقين (فرق: أوراق الخصوم): الرقم بقيمته، تخطي وعكس واسحب 2 = 20، تغيير اللون واسحب 4 = 50.
import { type Rng, shuffle } from './deck';
import { type ApplyResult, type CardAction, type CardEngine, type CardFace, type CardsUi, fail } from './types';

export type LonoColor = 'R' | 'Y' | 'G' | 'B' | 'W';
export type LonoValue = '0' | '1' | '2' | '3' | '4' | '5' | '6' | '7' | '8' | '9' | 'skip' | 'rev' | 'd2' | 'wild' | 'w4';
export interface LonoCard { id: number; c: LonoColor; v: LonoValue }

export interface LonoState {
  seats: number[];
  teams: boolean;
  target: number;
  hands: Record<number, LonoCard[]>;
  deck: LonoCard[];
  pile: LonoCard[];
  /** اللون المطلوب الحين (بعد تغيير اللون يصير اللي اختاره) */
  color: Exclude<LonoColor, 'W'>;
  dir: 1 | -1;
  turn: number;
  /** play: يرمي أو يسحب، drawn: سحب ورقة تنلعب (يرميها أو يمرّر)، color: يختار اللون، w4: يقبل اسحب 4 أو يعترض */
  phase: 'play' | 'drawn' | 'color' | 'w4' | 'roundOver' | 'over';
  /** عقوبة اسحب 2 المتجمعة */
  penalty: number;
  drawn: number | null;
  /** اسحب 4 الأخيرة: مين رماها وهل كان عنده لون مطابق (للاعتراض) */
  w4: { by: number; guilty: boolean } | null;
  /** اللي قالوا لونو */
  said: number[];
  /** رمى الورقة قبل الأخيرة وما قال لونو: ثانية سماح له يعلن قبل ما يصير مكشوف (الطاولة توقّتها) */
  pend?: number | null;
  /** مكشوف: أي أحد يقدر يكشفه، لمدة ٣ ثواني بعد السماح (الطاولة توقّتها) */
  risk: number | null;
  /** النقاط: لكل مقعد (فرق: نقاط الفريق عند المقعدين) */
  scores: Record<number, number>;
  round: number;
  dealer: number;
  last: { seat: number; text: string } | null;
  lastRound: { winner: number; points: number } | null;
  winner: number | null;
}

const COLORS: Exclude<LonoColor, 'W'>[] = ['R', 'Y', 'G', 'B'];
const COLOR_NAME: Record<LonoColor, string> = { R: 'أحمر', Y: 'أصفر', G: 'أخضر', B: 'أزرق', W: '' };
export const lonoColorName = (c: LonoColor) => COLOR_NAME[c];

export function lonoLabel(c: Pick<LonoCard, 'c' | 'v'>): string {
  // مختصر: «9 أخضر»، «تخطي أحمر»، «اسحب 2 أصفر»
  if (c.v === 'wild') return 'تغيير اللون';
  if (c.v === 'w4') return 'اسحب 4 وغير اللون';
  const k = COLOR_NAME[c.c];
  if (c.v === 'skip') return `تخطي ${k}`;
  if (c.v === 'rev') return `عكس ${k}`;
  if (c.v === 'd2') return `اسحب 2 ${k}`;
  return `${c.v} ${k}`;
}
/** ترتيب اليد في الشاشة: كل لون مع بعض (أحمر، أصفر، أخضر، أزرق، ثم الجوكرات)، وداخل اللون بالرقم ثم الرموز */
const COLOR_ORDER: LonoColor[] = ['R', 'Y', 'G', 'B', 'W'];
const VALUE_ORDER: LonoValue[] = ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9', 'skip', 'rev', 'd2', 'wild', 'w4'];
export const sortLonoHand = (hand: LonoCard[]) => [...hand].sort((a, b) =>
  COLOR_ORDER.indexOf(a.c) - COLOR_ORDER.indexOf(b.c) || VALUE_ORDER.indexOf(a.v) - VALUE_ORDER.indexOf(b.v) || a.id - b.id);
export const lonoPoints = (c: LonoCard) => (c.v === 'wild' || c.v === 'w4' ? 50 : c.v === 'skip' || c.v === 'rev' || c.v === 'd2' ? 20 : Number(c.v));

export function lonoDeck(): LonoCard[] {
  const out: LonoCard[] = [];
  let id = 0;
  for (const c of COLORS) {
    out.push({ id: id++, c, v: '0' });
    for (const v of ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'skip', 'rev', 'd2'] as LonoValue[]) {
      out.push({ id: id++, c, v }, { id: id++, c, v });
    }
  }
  for (let i = 0; i < 4; i++) out.push({ id: id++, c: 'W', v: 'wild' });
  for (let i = 0; i < 4; i++) out.push({ id: id++, c: 'W', v: 'w4' });
  return out;
}

/** وجه الورقة للتطبيق (r/s للنسخ القديمة بس، والرسم من lono) */
export const lonoFace = (c: LonoCard): CardFace => ({ id: c.id, r: '2', s: 'X', lono: { c: c.c, v: c.v } });

const top = (s: LonoState) => s.pile[s.pile.length - 1];
export function lonoLegal(s: LonoState, c: LonoCard): boolean {
  if (s.penalty > 0) return c.v === 'd2';
  if (c.c === 'W') return true;
  const t = top(s);
  return c.c === s.color || (!!t && t.c !== 'W' && c.v === t.v);
}

const teamOf = (s: LonoState, seat: number) => s.seats.indexOf(seat) % 2;
const step = (s: LonoState, from: number, n = 1) => {
  const i = s.seats.indexOf(from);
  const k = s.seats.length;
  return s.seats[(((i + s.dir * n) % k) + k) % k];
};

/** سحب ورقة: لو خلص السحب تنخلط الأرض (إلا الورقة اللي فوق) وترجع */
function drawCards(s: LonoState, seat: number, n: number, rng: Rng): LonoState {
  let deck = [...s.deck];
  let pile = s.pile;
  const got: LonoCard[] = [];
  for (let i = 0; i < n; i++) {
    if (!deck.length && pile.length > 1) {
      deck = shuffle(pile.slice(0, -1), rng);
      pile = pile.slice(-1);
    }
    const c = deck.shift();
    if (!c) break;
    got.push(c);
  }
  const hand = [...s.hands[seat], ...got];
  return { ...s, deck, pile, hands: { ...s.hands, [seat]: hand }, said: hand.length > 1 ? s.said.filter((x) => x !== seat) : s.said,
    pend: s.pend === seat ? null : s.pend ?? null, risk: s.risk === seat ? null : s.risk };
}

function deal(s: LonoState, rng: Rng): LonoState {
  let deck = shuffle(lonoDeck(), rng);
  const hands: Record<number, LonoCard[]> = {};
  for (const x of s.seats) { hands[x] = deck.slice(0, 7); deck = deck.slice(7); }
  // أول ورقة على الأرض: رقم (الأوراق الخاصة ترجع للسحب)
  let i = deck.findIndex((c) => /^\d$/.test(c.v));
  if (i < 0) i = 0;
  const first = deck[i];
  deck = [...deck.slice(0, i), ...deck.slice(i + 1)];
  const turn = s.seats[(s.seats.indexOf(s.dealer) + 1) % s.seats.length];
  return {
    ...s, hands, deck, pile: [first], color: first.c === 'W' ? 'R' : first.c, dir: 1, turn, phase: 'play', penalty: 0, drawn: null, w4: null,
    said: [], risk: null, pend: null, last: null, winner: null,
  };
}

export function newLono(rng: Rng, seats: number[], opts: { teams?: boolean; target?: number } = {}): LonoState {
  if (seats.length < 2 || seats.length > 6) fail('لونو من 2 إلى 6 لاعبين');
  const teams = !!opts.teams && seats.length === 4;
  const target = Math.min(5000, Math.max(50, Math.round(opts.target ?? 500)));
  const base: LonoState = {
    seats, teams, target, hands: {}, deck: [], pile: [], color: 'R', dir: 1, turn: seats[0], phase: 'play', penalty: 0, drawn: null,
    w4: null, said: [], risk: null, scores: Object.fromEntries(seats.map((x) => [x, 0])), round: 1, dealer: seats[seats.length - 1],
    last: null, lastRound: null, winner: null,
  };
  return deal(base, rng);
}

/** اسم الطرف: الفريق باسم الشريكين، والفردي باسمه */
const lonoSide = (s: LonoState, x: number, names: string[]) => (s.teams ? s.seats.filter((y) => teamOf(s, y) === teamOf(s, x)) : [x]).map((y) => names[y]).join(' و');
/** خلّص ورقه: ياخذ نقاط أوراق الباقين (فرق: الخصوم بس) */
function endRound(s: LonoState, seat: number): LonoState {
  const others = s.seats.filter((x) => x !== seat && (!s.teams || teamOf(s, x) !== teamOf(s, seat)));
  const points = others.reduce((a, x) => a + s.hands[x].reduce((b, c) => b + lonoPoints(c), 0), 0);
  const scores = { ...s.scores };
  const mates = s.teams ? s.seats.filter((x) => teamOf(s, x) === teamOf(s, seat)) : [seat];
  for (const x of mates) scores[x] += points;
  const over = scores[seat] >= s.target;
  return { ...s, scores, phase: over ? 'over' : 'roundOver', lastRound: { winner: seat, points }, winner: over ? seat : null, risk: null, pend: null };
}

/** الكشف ما ينقفل بحركة اللي بعده: يخلص بالوقت بس (٣ ثواني) */
const clearRisk = (s: LonoState, _seat: number): LonoState => s;

function afterPlay(s: LonoState, seat: number, c: LonoCard): LonoState {
  const hand = s.hands[seat];
  let next: LonoState = s;
  // بقى له ورقة وما قال لونو: معرّض للكشف
  if (hand.length === 1 && !s.said.includes(seat)) next = { ...next, pend: seat, risk: null };
  if (hand.length === 0) return endRound(next, seat);
  if (c.v === 'wild' || c.v === 'w4') return { ...next, phase: 'color' };
  if (c.v === 'skip') return { ...next, turn: step(next, seat, 2), phase: 'play' };
  if (c.v === 'rev') {
    const flipped: LonoState = { ...next, dir: (next.dir === 1 ? -1 : 1) as 1 | -1 };
    // لاعبين: العكس مثل التخطي
    return { ...flipped, turn: s.seats.length === 2 ? seat : step(flipped, seat, 1), phase: 'play' };
  }
  if (c.v === 'd2') return { ...next, penalty: next.penalty + 2, turn: step(next, seat, 1), phase: 'play' };
  return { ...next, turn: step(next, seat, 1), phase: 'play' };
}

export function lonoPlay(s: LonoState, seat: number, id: number): LonoState {
  if (s.phase !== 'play' && s.phase !== 'drawn') fail('ما تقدر تلعب الحين');
  if (s.turn !== seat) fail('ليس دورك');
  if (s.phase === 'drawn' && id !== s.drawn) fail('تلعب الورقة اللي سحبتها أو تمرّر');
  const c = s.hands[seat].find((x) => x.id === id);
  if (!c) fail('الورقة مو معك');
  if (!lonoLegal(s, c!)) fail('ما تنلعب');
  const card = c!;
  let next = clearRisk(s, seat);
  const rest = next.hands[seat].filter((x) => x.id !== id);
  const guilty = card.v === 'w4' && rest.some((x) => x.c === s.color);
  next = {
    ...next, hands: { ...next.hands, [seat]: rest }, pile: [...next.pile, card], drawn: null,
    ...(card.c !== 'W' ? { color: card.c as Exclude<LonoColor, 'W'> } : {}),
    w4: card.v === 'w4' ? { by: seat, guilty } : null,
    last: { seat, text: `لعب ${lonoLabel(card)}` },
  };
  return afterPlay(next, seat, card);
}

export function lonoChooseColor(s: LonoState, seat: number, color: string): LonoState {
  if (s.phase !== 'color' || s.turn !== seat) fail('ليس دورك');
  if (!COLORS.includes(color as Exclude<LonoColor, 'W'>)) fail('اختر لون');
  const c = color as Exclude<LonoColor, 'W'>;
  const next: LonoState = { ...s, color: c, last: { seat, text: `اختار ${COLOR_NAME[c]}` } };
  const t = top(s);
  if (t.v === 'w4') return { ...next, turn: step(next, seat, 1), phase: 'w4' };
  return { ...next, turn: step(next, seat, 1), phase: 'play' };
}

export function lonoDraw(s: LonoState, seat: number, rng: Rng): LonoState {
  if (s.phase !== 'play' || s.turn !== seat) fail('ما تقدر تسحب الحين');
  let next = clearRisk(s, seat);
  if (next.penalty > 0) {
    const n = next.penalty;
    next = drawCards({ ...next, penalty: 0 }, seat, n, rng);
    return { ...next, turn: step(next, seat, 1), phase: 'play', last: { seat, text: `سحب ${n}` } };
  }
  const before = next.hands[seat].length;
  next = drawCards(next, seat, 1, rng);
  const got = next.hands[seat][before];
  next = { ...next, last: { seat, text: 'سحب ورقة' } };
  if (got && lonoLegal(next, got)) return { ...next, phase: 'drawn', drawn: got.id };
  return { ...next, turn: step(next, seat, 1), phase: 'play', drawn: null };
}

export function lonoPass(s: LonoState, seat: number): LonoState {
  if (s.phase !== 'drawn' || s.turn !== seat) fail('ما تقدر تمرّر');
  return { ...s, turn: step(s, seat, 1), phase: 'play', drawn: null, last: { seat, text: 'مرّر' } };
}

/** اسحب 4: يقبل أو يعترض */
export function lonoAnswerW4(s: LonoState, seat: number, challenge: boolean, rng: Rng): LonoState {
  if (s.phase !== 'w4' || s.turn !== seat || !s.w4) fail('ليس دورك');
  let next = clearRisk(s, seat);
  const by = s.w4!.by;
  if (!challenge) {
    next = drawCards(next, seat, 4, rng);
    return { ...next, w4: null, turn: step(next, seat, 1), phase: 'play', last: { seat, text: 'سحب 4' } };
  }
  if (s.w4!.guilty) {
    next = drawCards(next, by, 4, rng);
    return { ...next, w4: null, phase: 'play', last: { seat, text: 'اعترض وصح اعتراضه' } };
  }
  next = drawCards(next, seat, 6, rng);
  return { ...next, w4: null, turn: step(next, seat, 1), phase: 'play', last: { seat, text: 'اعترض وغلط، سحب 6' } };
}

export function lonoSay(s: LonoState, seat: number): LonoState {
  if (s.phase === 'roundOver' || s.phase === 'over' || !s.seats.includes(seat)) fail('ما تقدر الحين');
  if (s.hands[seat].length !== 1) fail('تقولها لما تبقى معك ورقة وحدة');
  if (s.said.includes(seat)) return s;
  return { ...s, said: [...s.said, seat], risk: s.risk === seat ? null : s.risk, pend: s.pend === seat ? null : s.pend ?? null, last: { seat, text: 'قال لونو!' } };
}

export function lonoCatch(s: LonoState, seat: number, rng: Rng): LonoState {
  if (s.risk === null || s.risk === seat) fail('ما فيه أحد تكشفه');
  if (!s.seats.includes(seat)) fail('مو لاعب');
  const who = s.risk!;
  const next = drawCards({ ...s, risk: null }, who, 2, rng);
  return { ...next, last: { seat, text: `كشف %${who} وسحّبه ورقتين` } };
}

function nextRound(s: LonoState, rng: Rng): LonoState {
  const dealer = s.seats[(s.seats.indexOf(s.dealer) + 1) % s.seats.length];
  return deal({ ...s, dealer, round: s.round + 1 }, rng);
}

// ───── الروبوت ─────
function botPick(s: LonoState, seat: number, rng: Rng): LonoCard | null {
  const legal = s.hands[seat].filter((c) => lonoLegal(s, c));
  if (!legal.length) return null;
  const nextSeat = step(s, seat, 1);
  const danger = s.hands[nextSeat].length <= 2 && (!s.teams || teamOf(s, nextSeat) !== teamOf(s, seat));
  const score = (c: LonoCard) => {
    if (c.v === 'w4') return danger ? 90 : 5;
    if (c.v === 'wild') return danger ? 40 : 8;
    if (c.v === 'd2' || c.v === 'skip') return danger ? 80 : 30;
    if (c.v === 'rev') return 25;
    return 10 + Number(c.v);
  };
  const best = [...legal].sort((a, b) => score(b) - score(a) || rng() - 0.5);
  return best[0];
}

function bestColor(hand: LonoCard[]): Exclude<LonoColor, 'W'> {
  const n = (c: LonoColor) => hand.filter((x) => x.c === c).length;
  return [...COLORS].sort((a, b) => n(b) - n(a))[0];
}

// ───── الواجهة ─────
function ui(s: LonoState, mySeat: number | null, names: string[]): CardsUi {
  const me = mySeat ?? -1;
  const playing = s.phase === 'play' || s.phase === 'drawn' || s.phase === 'color' || s.phase === 'w4';
  const myTurn = playing && s.turn === me;
  const mine = me >= 0 ? s.hands[me] ?? [] : [];
  const t = top(s);
  const colorText = `اللون ${COLOR_NAME[s.color]}`;
  const dirText = s.dir === 1 ? 'مع عقارب الساعة' : 'عكس عقارب الساعة';
  const buttons: CardsUi['buttons'] = [];
  if (myTurn && s.phase === 'play') buttons.push({ id: 'draw', label: s.penalty ? `اسحب ${s.penalty}` : 'اسحب ورقة' });
  if (myTurn && s.phase === 'drawn') buttons.push({ id: 'pass', label: 'مرّر' });
  if (myTurn && s.phase === 'color') for (const c of COLORS) buttons.push({ id: `color:${c}`, label: COLOR_NAME[c], primary: true });
  if (myTurn && s.phase === 'w4') {
    buttons.push({ id: 'accept', label: 'اسحب 4', primary: true });
    buttons.push({ id: 'challenge', label: 'اعترض' });
  }
  // لونو: بس بعد ما ترمي الورقة قبل الأخيرة، وما عليك عقوبة لازم تسحبها
  if (me >= 0 && playing && mine.length === 1 && !s.said.includes(me) && !(s.turn === me && (s.penalty > 0 || s.phase === 'w4'))) buttons.push({ id: 'lono', label: 'لونو!', primary: true });
  if (me >= 0 && s.seats.includes(me) && s.risk !== null && s.risk !== me) buttons.push({ id: 'catch', label: `اكشف ${names[s.risk]}` });
  const legalNow = (c: LonoCard) => myTurn && (s.phase === 'play' || (s.phase === 'drawn' && c.id === s.drawn)) && lonoLegal(s, c);
  const scoreRows = s.teams
    ? [0, 1].map((k) => { const xs = s.seats.filter((x) => teamOf(s, x) === k); return { name: `${names[xs[0]]} و${names[xs[1]]}`, value: s.scores[xs[0]] }; })
    : s.seats.map((x) => ({ name: names[x], value: s.scores[x] }));
  const note = (x: number) => (s.said.includes(x) && s.hands[x].length <= 2 ? 'لونو!' : s.risk === x ? 'ما قال لونو' : '');
  const wonBy = lonoSide(s, s.winner ?? s.seats[0], names);
  const turnText = s.phase === 'over' ? `انتهت، فاز ${wonBy}`
    : s.phase === 'roundOver' ? `خلّص ${names[s.lastRound?.winner ?? 0]} وأخذ ${s.lastRound?.points ?? 0}`
      : s.turn === me ? (s.phase === 'color' ? 'دورك، اختر اللون' : s.phase === 'w4' ? 'دورك، اسحب 4 أو اعترض' : s.phase === 'drawn' ? 'دورك، العب اللي سحبتها أو مرّر' : s.penalty ? `دورك، رد باسحب 2 أو اسحب ${s.penalty}` : 'دورك')
        : `دور ${names[s.turn]}`;
  const lastText = s.last ? (s.last.text.startsWith('كشف') ? `${names[s.last.seat]} ${s.last.text.replace(/%(\d+)/, (_, n) => names[Number(n)])}` : `${names[s.last.seat]} ${s.last.text}`) : 'ما فيه شي بعد';
  return {
    game: 'lono',
    myTurn,
    prompt: !myTurn ? '' : turnText,
    status: s.phase === 'over' ? `فاز ${wonBy}` : `${colorText}${s.penalty ? `، العقوبة ${s.penalty}` : ''}. الهدف ${s.target}`,
    scores: scoreRows,
    seats: s.seats.map((x) => ({ seat: x, name: names[x], count: s.hands[x].length, note: note(x), turn: playing && s.turn === x })),
    center: [],
    piles: [],
    board: {
      title: '',
      stock: { count: s.deck.length, can: myTurn && s.phase === 'play', text: `السحب، ${s.deck.length} ورقة${myTurn && s.phase === 'play' ? (s.penalty ? `، اضغط تسحب ${s.penalty}` : '، اضغط تسحب') : ''}` },
      discard: { card: t ? lonoFace(t) : null, count: s.pile.length, can: false, text: `الأرض، آخر ورقة ${t ? lonoLabel(t) : 'ما فيه'}، ${colorText}` },
      lono: { color: s.color, dir: s.dir, penalty: s.penalty },
      read: `آخر ورقة ${t ? lonoLabel(t) : ''}، ${colorText}، الاتجاه ${dirText}${s.penalty ? `، العقوبة ${s.penalty}` : ''}`,
    },
    hand: sortLonoHand(mine).map((c) => ({ id: c.id, r: '2', s: 'X', lono: { c: c.c, v: c.v }, label: lonoLabel(c), legal: legalNow(c) })),
    select: false,
    buttons,
    reads: {
      up: turnText,
      down: `${s.seats.map((x) => `${names[x]} ${s.hands[x].length} ${s.hands[x].length === 1 ? 'ورقة' : 'أوراق'}${note(x) ? `، ${note(x)}` : ''}`).join('، ')}. النقاط: ${scoreRows.map((r) => `${r.name} ${r.value}`).join('، ')}`,
      left: `آخر ورقة ${t ? lonoLabel(t) : ''}، ${colorText}، الاتجاه ${dirText}`,
      right: `${lastText}${s.penalty ? `، العقوبة المتجمعة ${s.penalty}` : ''}`,
    },
  };
}

function events(before: LonoState, after: LonoState, names: string[], seat: number): string[] {
  const out: string[] = [];
  const nm = (x: number) => names[x];
  if (after.last && after.last !== before.last) {
    const l = after.last;
    if (l.text.startsWith('كشف')) out.push(`${nm(l.seat)} ${l.text.replace(/%(\d+)/, (_, n) => nm(Number(n)))}`);
    else if (l.text === 'سحب ورقة') out.push(`⟦v|${l.seat}|سحبت ${lonoLabel(after.hands[l.seat][after.hands[l.seat].length - 1] ?? { c: 'R', v: '0' })}|%n سحب ورقة⟧`);
    else out.push(`${nm(l.seat)} ${l.text}`);
  }
  if (after.dir !== before.dir && after.round === before.round) out.push('انعكس الاتجاه');
  if (before.phase !== 'roundOver' && after.phase === 'roundOver' && after.lastRound) out.push(`${nm(after.lastRound.winner)} خلّص أوراقه وأخذ ${after.lastRound.points} نقطة`);
  if (before.phase !== 'over' && after.phase === 'over' && after.winner !== null) {
    out.push(after.teams ? `انتهت المباراة، فاز فريق ${lonoSide(after, after.winner, names)}` : `انتهت المباراة، فاز ${nm(after.winner)}`);
  }
  if (after.round !== before.round) out.push(`جولة جديدة، يبدأ ${nm(after.turn)}`);
  else if (after.phase !== 'roundOver' && after.phase !== 'over' && (after.turn !== before.turn || (seat !== after.turn && after.phase !== before.phase))) {
    if (after.turn !== before.turn) out.push(`دور ${nm(after.turn)}`);
  }
  return out;
}

export const lonoEngine: CardEngine<LonoState> = {
  kind: 'lono',
  counts: [2, 3, 4, 5, 6],
  newGame(rng, seats, names, opts) {
    const s = newLono(rng, seats, { teams: opts?.teams === true, target: typeof opts?.target === 'number' ? opts.target : 500 });
    return { state: s, events: [`بدأت لونو${s.teams ? ' فرق' : ''} بين ${seats.length} لاعبين، الهدف ${s.target}. أول ورقة ${lonoLabel(top(s))}، يبدأ ${names[s.turn]}`] };
  },
  apply(s, seat, a: CardAction, rng, names) {
    let after: LonoState;
    if (a.op === 'card') after = lonoPlay(s, seat, a.id);
    else if (a.id === 'draw') after = lonoDraw(s, seat, rng);
    else if (a.id === 'pass') after = lonoPass(s, seat);
    else if (a.id.startsWith('color:')) after = lonoChooseColor(s, seat, a.id.slice(6));
    else if (a.id === 'accept') after = lonoAnswerW4(s, seat, false, rng);
    else if (a.id === 'challenge') after = lonoAnswerW4(s, seat, true, rng);
    else if (a.id === 'lono') after = lonoSay(s, seat);
    else if (a.id === 'catch') after = lonoCatch(s, seat, rng);
    else return fail('حركة غير معروفة');
    return { state: after, events: events(s, after, names, seat) };
  },
  bot(s, seat, rng) {
    // رمى الورقة قبل الأخيرة: يعلن لونو (حتى لو مو دوره)
    if (s.pend === seat && s.hands[seat].length === 1 && !s.said.includes(seat)) return { op: 'button', id: 'lono' };
    if (s.turn !== seat) return null;
    // يكشف اللي نسي لونو (مو شريكه)
    if (s.risk !== null && s.risk !== seat && (!s.teams || teamOf(s, s.risk) !== teamOf(s, seat)) && rng() < 0.8) return { op: 'button', id: 'catch' };
    if (s.phase === 'color') return { op: 'button', id: `color:${bestColor(s.hands[seat])}` };
    if (s.phase === 'w4') return { op: 'button', id: rng() < 0.15 ? 'challenge' : 'accept' };
    if (s.phase === 'drawn') {
      const c = s.hands[seat].find((x) => x.id === s.drawn);
      return c && lonoLegal(s, c) ? { op: 'card', id: c.id } : { op: 'button', id: 'pass' };
    }
    if (s.phase !== 'play') return null;
    const c = botPick(s, seat, rng);
    return c ? { op: 'card', id: c.id } : { op: 'button', id: 'draw' };
  },
  turn: (s) => (s.phase === 'play' || s.phase === 'drawn' || s.phase === 'color' || s.phase === 'w4' ? s.turn : null),
  // الروبوت اللي بقت له ورقة يعلن لونو (وأحياناً ينسى: حسب رقم الورقة، عشان ما يتغير بين مرة وثانية)
  waiting: (s) => (s.pend != null && !s.said.includes(s.pend) && (s.hands[s.pend]?.[0]?.id ?? 0) % 10 !== 0 ? [s.pend] : []),
  autoDelay: (s) => (s.phase === 'roundOver' ? 5000 : null),
  auto(s, rng, names) {
    if (s.phase !== 'roundOver') return { state: s, events: [] };
    const after = nextRound(s, rng);
    return { state: after, events: [`الجولة ${after.round}، أول ورقة ${lonoLabel(top(after))}، يبدأ ${names[after.turn]}`] };
  },
  over: (s) => s.phase === 'over',
  ui,
  summary: (s, names) => (s.teams ? s.seats.slice(0, 2) : s.seats).map((x) => `${lonoSide(s, x, names)} ${s.scores[x]}`).join('، '),
};
