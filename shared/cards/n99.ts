// 99: ثلاث أنماط يختارها صاحب الطاولة («99 كلاسيك» في n99classic.ts).
// «99 الحركة» (العدّ): كل لاعب 3 أوراق، مجموع واحد على الأرض، اللي يتعدى 99 ينقص روح.
// «99 المجلس» (فكرة David Parlett): 3 لاعبين، 36 ورقة، التوقع بثلاث أوراق مقلوبة، والهدف تاخذ توقعك بالضبط.
import { type Card, type Rank, type Rng, type Suit, cardName, makeDeck, rankIndex, shuffle, sortHand, SUIT_NAMES } from './deck';
import { type CardAction, type CardEngine, type CardsUi, face, fail } from './types';
import { type N99Classic, classicApply, classicAuto, classicBot, classicUi, newClassic } from './n99classic';
export type { N99Classic } from './n99classic';

// ═════════════ النمط الأول: العدّ ═════════════
export interface N99Count {
  mode: 'count';
  seats: number[];
  livesStart: number;
  lives: Record<number, number>;
  hands: Record<number, Card[]>;
  deck: Card[];
  pile: Card[];
  total: number;
  dir: 1 | -1;
  turn: number;
  /** play، ace: يختار 1 أو 11، bust: خسر (ينتظر لحظة)، roundOver، over */
  phase: 'play' | 'ace' | 'bust' | 'roundOver' | 'over';
  ace: number | null;
  bust: number | null;
  dealer: number;
  round: number;
  last: { seat: number; text: string } | null;
  winner: number | null;
}

/** المجموع لو انلعبت الورقة (ace: قيمة الأكة) */
export function n99After(total: number, c: Card, ace: 1 | 11 = 1): number {
  switch (c.r) {
    case 'A': return total + ace;
    case '4': case '9': case 'J': return total;
    case '10': return Math.max(0, total - 10);
    case 'K': return 99;
    case 'Q': return total + 10;
    default: return total + Number(c.r);
  }
}
const okCard = (total: number, c: Card) => n99After(total, c, 1) <= 99;
const alive = (s: N99Count) => s.seats.filter((x) => s.lives[x] > 0);
function stepAlive(s: N99Count, from: number, dir = s.dir): number {
  const k = s.seats.length;
  let i = s.seats.indexOf(from);
  for (let n = 0; n < k; n++) {
    i = (((i + dir) % k) + k) % k;
    if (s.lives[s.seats[i]] > 0) return s.seats[i];
  }
  return from;
}

function drawOne(s: N99Count, rng: Rng): { s: N99Count; c: Card | null } {
  let deck = s.deck, pile = s.pile;
  if (!deck.length && pile.length > 1) { deck = shuffle(pile.slice(0, -1), rng); pile = pile.slice(-1); }
  const c = deck[0] ?? null;
  return { s: { ...s, deck: deck.slice(1), pile }, c };
}

function dealCount(s: N99Count, rng: Rng, starter: number): N99Count {
  let deck = shuffle(makeDeck(), rng);
  const hands: Record<number, Card[]> = {};
  for (const x of s.seats) { if (s.lives[x] > 0) { hands[x] = deck.slice(0, 3); deck = deck.slice(3); } else hands[x] = []; }
  return { ...s, hands, deck, pile: [], total: 0, dir: 1, turn: starter, phase: 'play', ace: null, bust: null };
}

/** الدور جاه وكل أوراقه تتعدى 99: يخسر */
function checkBust(s: N99Count): N99Count {
  if (s.phase !== 'play') return s;
  if (s.hands[s.turn].some((c) => okCard(s.total, c))) return s;
  return { ...s, phase: 'bust', bust: s.turn };
}

function countPlay(s: N99Count, seat: number, id: number, ace: 1 | 11 | null, rng: Rng): N99Count {
  if (s.turn !== seat || (s.phase !== 'play' && s.phase !== 'ace')) fail('ليس دورك');
  if (s.phase === 'ace' && id !== s.ace) fail('اختر قيمة الأكة');
  const c = s.hands[seat].find((x) => x.id === id);
  if (!c) fail('الورقة مو معك');
  const card = c!;
  if (!okCard(s.total, card)) fail('تتعدى 99');
  if (card.r === 'A' && ace === null) {
    // الأكة: لو 11 تتعدى تنلعب 1 على طول، وإلا يختار
    if (n99After(s.total, card, 11) > 99) ace = 1;
    else return { ...s, phase: 'ace', ace: id };
  }
  const total = n99After(s.total, card, ace ?? 1);
  let next: N99Count = { ...s, hands: { ...s.hands, [seat]: s.hands[seat].filter((x) => x.id !== id) }, pile: [...s.pile, card], total, phase: 'play', ace: null };
  const d = drawOne(next, rng);
  next = d.s;
  if (d.c) next = { ...next, hands: { ...next.hands, [seat]: [...next.hands[seat], d.c] } };
  let text = `لعب ${cardName(card)}`;
  if (card.r === '4') { next = { ...next, dir: (next.dir === 1 ? -1 : 1) as 1 | -1 }; text += '، وعكس الاتجاه'; }
  else if (card.r === '9') text += '، وتمرير';
  else if (card.r === 'J') text += '، وتخطى اللي بعده';
  else if (card.r === 'K') text += '، المجموع 99';
  else if (card.r === 'A') text += ` بـ${ace ?? 1}`;
  // الولد يتخطى اللي بعدك (اثنين بس: يرجع الدور لك)
  let to = stepAlive(next, seat);
  if (card.r === 'J') to = stepAlive(next, to);
  next = { ...next, turn: to, last: { seat, text: `${text}. المجموع ${total}` } };
  return checkBust(next);
}

function countBust(s: N99Count): N99Count {
  const who = s.bust!;
  const lives = { ...s.lives, [who]: s.lives[who] - 1 };
  const next: N99Count = { ...s, lives, last: { seat: who, text: lives[who] > 0 ? `تعدى 99 ونقصت روح، باقي له ${lives[who]}` : 'تعدى 99 وطلع' } };
  const left = alive(next);
  if (left.length <= 1) return { ...next, phase: 'over', winner: left[0] ?? who, bust: null };
  return { ...next, phase: 'roundOver' };
}

function countNext(s: N99Count, rng: Rng): N99Count {
  const loser = s.bust!;
  const starter = s.lives[loser] > 0 ? loser : stepAlive({ ...s, dir: 1 }, loser, 1);
  return checkBust(dealCount({ ...s, round: s.round + 1 }, rng, starter));
}

function countBot(s: N99Count, seat: number, rng: Rng): CardAction | null {
  if (s.turn !== seat) return null;
  if (s.phase === 'ace') {
    const nextSeat = stepAlive(s, seat);
    return { op: 'button', id: n99After(s.total, { id: 0, r: 'A', s: 'S' }, 11) <= 88 && s.hands[nextSeat].length ? 'ace:11' : 'ace:1' };
  }
  if (s.phase !== 'play') return null;
  const ok = s.hands[seat].filter((c) => okCard(s.total, c));
  if (!ok.length) return null;
  // يحتفظ بالأوراق المنقذة (4، 9، 10، شايب) ويلعب أعلى رقم ما يقرّب الخطر
  const safe = (c: Card) => (c.r === '4' || c.r === '9' || c.r === 'J' || c.r === '10' || c.r === 'K' ? 1 : 0);
  const score = (c: Card) => {
    const t = n99After(s.total, c, 1);
    if (safe(c)) return -100 + (c.r === 'K' ? 5 : 0) + (s.total > 85 ? 200 : 0) - (c.r === '10' && s.total > 80 ? -50 : 0);
    return t + rng() * 0.5;
  };
  const best = [...ok].sort((a, b) => score(b) - score(a))[0];
  return { op: 'card', id: best.id };
}

function countTip(s: N99Count, c: Card): string {
  if (!okCard(s.total, c)) return 'تخسر';
  if (c.r === 'A') { const a = n99After(s.total, c, 11); return a <= 99 ? `يصير ${s.total + 1} أو ${a}` : `يصير ${s.total + 1}`; }
  const t = n99After(s.total, c);
  return c.r === '4' ? `يصير ${t}، وتعكس` : c.r === '9' ? `يصير ${t}، تمرير` : c.r === 'J' ? `يصير ${t}، وتتخطى اللي بعدك` : `يصير ${t}`;
}

function countUi(s: N99Count, mySeat: number | null, names: string[]): CardsUi {
  const me = mySeat ?? -1;
  const myTurn = (s.phase === 'play' || s.phase === 'ace') && s.turn === me;
  const mine = me >= 0 ? sortHand(s.hands[me] ?? []) : [];
  const top = s.pile[s.pile.length - 1] ?? null;
  const dirText = s.dir === 1 ? 'مع عقارب الساعة' : 'عكس عقارب الساعة';
  const buttons: CardsUi['buttons'] = myTurn && s.phase === 'ace' ? [{ id: 'ace:1', label: '1', primary: true }, { id: 'ace:11', label: '11', primary: true }, { id: 'cancel', label: 'رجوع' }] : [];
  const livesText = (x: number) => (s.lives[x] > 0 ? `${s.lives[x]} ${s.lives[x] === 1 ? 'روح' : 'أرواح'}` : 'طلع');
  const turnText = s.phase === 'over' ? `انتهت، فاز ${names[s.winner ?? 0]}` : s.phase === 'roundOver' || s.phase === 'bust' ? `${names[s.bust ?? 0]} تعدى 99`
    : s.turn === me ? (s.phase === 'ace' ? 'دورك، الأكة 1 أو 11' : 'دورك') : `دور ${names[s.turn]}`;
  const lastText = s.last ? `${names[s.last.seat]} ${s.last.text}` : 'ما فيه شي بعد';
  return {
    game: 'n99',
    myTurn,
    prompt: myTurn ? turnText : '',
    status: s.phase === 'over' ? `فاز ${names[s.winner ?? 0]}` : `المجموع ${s.total}`,
    scores: s.seats.map((x) => ({ name: names[x], value: s.lives[x] })),
    seats: s.seats.map((x) => ({ seat: x, name: names[x], count: s.hands[x].length, note: livesText(x), turn: (s.phase === 'play' || s.phase === 'ace') && s.turn === x })),
    center: [],
    piles: [],
    board: {
      title: '',
      stock: { count: s.deck.length, can: false, text: `السحب، ${s.deck.length} ورقة` },
      discard: { card: top ? face(top) : null, count: s.pile.length, can: false, text: `آخر ورقة ${top ? cardName(top) : 'ما فيه'}` },
      total: { value: s.total, dir: s.dir, lives: s.livesStart },
      read: `المجموع ${s.total}، آخر ورقة ${top ? cardName(top) : 'ما فيه'}، الاتجاه ${dirText}`,
    },
    hand: mine.map((c) => ({ id: c.id, r: c.r, s: c.s, label: cardName(c), legal: myTurn && s.phase === 'play' && okCard(s.total, c) })),
    select: false,
    buttons,
    reads: {
      up: turnText,
      down: s.seats.map((x) => `${names[x]} ${livesText(x)}`).join('، '),
      left: `المجموع ${s.total}، آخر ورقة ${top ? cardName(top) : 'ما فيه'}، الاتجاه ${dirText}`,
      right: lastText,
    },
  };
}

// ═════════════ النمط الثاني: الأكلات ═════════════
export interface N99Tricks {
  mode: 'tricks';
  seats: number[];
  hands: Record<number, Card[]>;
  /** أوراق التوقع (3 لكل لاعب) */
  bids: Record<number, Card[] | null>;
  /** أعلن: مكشوف التوقع، أكشف: التوقع واليد مكشوفة */
  declare: { seat: number; kind: 'declare' | 'reveal' } | null;
  trump: Suit | null;
  trick: { seat: number; card: Card }[];
  lastTrick: { seat: number; card: Card }[] | null;
  taken: Record<number, number>;
  turn: number;
  leader: number;
  dealer: number;
  phase: 'bid' | 'play' | 'trickDone' | 'roundOver' | 'over';
  scores: Record<number, number>;
  round: number;
  lastRound: { made: number[]; pts: Record<number, number> } | null;
  last: { seat: number; text: string } | null;
  winner: number | null;
}

const BID_VALUE: Record<Suit, number> = { C: 3, H: 2, S: 1, D: 0, X: 0 };
const TRICK_RANKS: Rank[] = ['6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A'];
export const bidOf = (cs: Card[]) => cs.reduce((a, c) => a + BID_VALUE[c.s], 0);
const TRUMP_BY_MADE: Suit[] = ['D', 'S', 'H', 'C'];

function dealTricks(s: N99Tricks, rng: Rng): N99Tricks {
  let deck = shuffle(makeDeck(1, 0, (r) => !TRICK_RANKS.includes(r)), rng);
  const hands: Record<number, Card[]> = {};
  for (const x of s.seats) { hands[x] = deck.slice(0, 12); deck = deck.slice(12); }
  const leader = s.seats[(s.seats.indexOf(s.dealer) + 1) % 3];
  return {
    ...s, hands, bids: Object.fromEntries(s.seats.map((x) => [x, null])), declare: null, trick: [], lastTrick: null,
    taken: Object.fromEntries(s.seats.map((x) => [x, 0])), turn: leader, leader, phase: 'bid',
  };
}

function trickBid(s: N99Tricks, seat: number, ids: number[], kind: 'plain' | 'declare' | 'reveal'): N99Tricks {
  if (s.phase !== 'bid' || s.bids[seat]) fail('حطيت توقعك');
  if (ids.length !== 3 || new Set(ids).size !== 3) fail('اختر 3 أوراق');
  const cs = ids.map((id) => s.hands[seat].find((c) => c.id === id));
  if (cs.some((c) => !c)) fail('الأوراق مو معك');
  if (kind !== 'plain' && s.declare) fail('فيه أحد أعلن قبلك');
  const bid = cs as Card[];
  let next: N99Tricks = {
    ...s, hands: { ...s.hands, [seat]: s.hands[seat].filter((c) => !ids.includes(c.id)) }, bids: { ...s.bids, [seat]: bid },
    declare: kind === 'plain' ? s.declare : { seat, kind }, last: { seat, text: kind === 'plain' ? 'حط توقعه' : kind === 'declare' ? `أعلن توقعه ${bidOf(bid)}` : `كشف توقعه ${bidOf(bid)} ويده` },
  };
  if (s.seats.every((x) => next.bids[x])) next = { ...next, phase: 'play', turn: next.leader };
  return next;
}

const legalTrick = (s: N99Tricks, seat: number, c: Card) => {
  if (!s.trick.length) return true;
  const led = s.trick[0].card.s;
  return c.s === led || !s.hands[seat].some((x) => x.s === led);
};
function trickWinner(s: N99Tricks): number {
  const led = s.trick[0].card.s;
  const power = (c: Card) => (s.trump && c.s === s.trump ? 100 : c.s === led ? 0 : -100) + rankIndex(c.r);
  return [...s.trick].sort((a, b) => power(b.card) - power(a.card))[0].seat;
}

function trickPlay(s: N99Tricks, seat: number, id: number): N99Tricks {
  if (s.phase !== 'play' || s.turn !== seat) fail('ليس دورك');
  const c = s.hands[seat].find((x) => x.id === id);
  if (!c) fail('الورقة مو معك');
  if (!legalTrick(s, seat, c!)) fail('لازم تلعب من نفس النقش');
  const trick = [...s.trick, { seat, card: c! }];
  const next: N99Tricks = { ...s, hands: { ...s.hands, [seat]: s.hands[seat].filter((x) => x.id !== id) }, trick, last: { seat, text: `لعب ${cardName(c!)}` } };
  if (trick.length < 3) return { ...next, turn: s.seats[(s.seats.indexOf(seat) + 1) % 3] };
  return { ...next, phase: 'trickDone' };
}

function trickCollect(s: N99Tricks): N99Tricks {
  const w = trickWinner(s);
  const taken = { ...s.taken, [w]: s.taken[w] + 1 };
  const next: N99Tricks = { ...s, taken, lastTrick: s.trick, trick: [], turn: w, leader: w, phase: 'play', last: { seat: w, text: 'أخذ الأكلة' } };
  if (s.seats.every((x) => next.hands[x].length === 0)) return scoreTricks(next);
  return next;
}

function scoreTricks(s: N99Tricks): N99Tricks {
  const made = s.seats.filter((x) => s.taken[x] === bidOf(s.bids[x] ?? []));
  const pts: Record<number, number> = Object.fromEntries(s.seats.map((x) => [x, s.taken[x]]));
  const bonus = made.length === 1 ? 30 : made.length === 2 ? 20 : 10;
  for (const x of made) pts[x] += bonus;
  if (s.declare) {
    const v = s.declare.kind === 'declare' ? 30 : 60;
    if (made.includes(s.declare.seat)) pts[s.declare.seat] += v;
    else for (const x of s.seats) if (x !== s.declare.seat) pts[x] += v;
  }
  const scores = { ...s.scores };
  for (const x of s.seats) scores[x] += pts[x];
  const top = Math.max(...s.seats.map((x) => scores[x]));
  const leaders = s.seats.filter((x) => scores[x] === top);
  const over = top >= 100 && leaders.length === 1;
  return { ...s, scores, phase: over ? 'over' : 'roundOver', winner: over ? leaders[0] : null, lastRound: { made, pts }, trump: TRUMP_BY_MADE[made.length] };
}

function trickNext(s: N99Tricks, rng: Rng): N99Tricks {
  const dealer = s.seats[(s.seats.indexOf(s.dealer) + 1) % 3];
  return dealTricks({ ...s, dealer, round: s.round + 1 }, rng);
}

// روبوت الأكلات: يقدّر أكلاته ويختار 3 أوراق نقشها يساوي التقدير
function estimate(hand: Card[], trump: Suit | null): number {
  let e = 0;
  for (const c of hand) {
    if (c.r === 'A') e += 1;
    else if (c.r === 'K') e += 0.7;
    else if (c.r === 'Q') e += 0.35;
    if (trump && c.s === trump && rankIndex(c.r) >= rankIndex('9')) e += 0.4;
  }
  return Math.round(e);
}
function botBid(s: N99Tricks, seat: number): number[] {
  const hand = s.hands[seat];
  let best: { ids: number[]; cost: number } | null = null;
  for (let i = 0; i < hand.length; i++) for (let j = i + 1; j < hand.length; j++) for (let k = j + 1; k < hand.length; k++) {
    const pick = [hand[i], hand[j], hand[k]];
    const rest = hand.filter((c) => !pick.includes(c));
    const e = estimate(rest, s.trump);
    const cost = Math.abs(bidOf(pick) - e) * 10 + pick.reduce((a, c) => a + rankIndex(c.r), 0) * 0.1;
    if (!best || cost < best.cost) best = { ids: pick.map((c) => c.id), cost };
  }
  return best!.ids;
}
function trickBot(s: N99Tricks, seat: number): CardAction | null {
  if (s.phase === 'bid') return s.bids[seat] ? null : { op: 'button', id: 'bid', cards: botBid(s, seat) };
  if (s.phase !== 'play' || s.turn !== seat) return null;
  const legal = s.hands[seat].filter((c) => legalTrick(s, seat, c));
  const need = bidOf(s.bids[seat] ?? []) - s.taken[seat];
  const wouldWin = (c: Card) => trickWinner({ ...s, trick: [...s.trick, { seat, card: c }] }) === seat;
  const byRank = [...legal].sort((a, b) => rankIndex(a.r) - rankIndex(b.r));
  if (need > 0) {
    const win = byRank.filter(wouldWin);
    return { op: 'card', id: (win.length ? (s.trick.length === 2 ? win[0] : win[win.length - 1]) : byRank[0]).id };
  }
  const lose = byRank.filter((c) => !wouldWin(c));
  return { op: 'card', id: (lose.length ? lose[lose.length - 1] : byRank[0]).id };
}

function trickUi(s: N99Tricks, mySeat: number | null, names: string[]): CardsUi {
  const me = mySeat ?? -1;
  const bidding = s.phase === 'bid' && me >= 0 && s.seats.includes(me) && !s.bids[me];
  const myTurn = bidding || (s.phase === 'play' && s.turn === me);
  const mine = me >= 0 ? sortHand(s.hands[me] ?? []) : [];
  const trumpText = s.trump ? `الحكم ${SUIT_NAMES[s.trump]}` : 'بدون حكم';
  const bidVisible = (x: number) => x === me || (s.declare?.seat === x) || s.phase === 'roundOver' || s.phase === 'over';
  const bidText = (x: number) => (s.bids[x] ? (bidVisible(x) ? `توقع ${bidOf(s.bids[x]!)}` : 'حط توقعه') : 'يختار');
  const note = (x: number) => (s.phase === 'bid' ? bidText(x) : `${bidVisible(x) ? `توقع ${bidOf(s.bids[x] ?? [])}، ` : ''}أخذ ${s.taken[x]}`);
  const buttons: CardsUi['buttons'] = [];
  if (bidding) {
    buttons.push({ id: 'bid', label: 'حط التوقع', primary: true, needsSelection: true });
    if (!s.declare) {
      buttons.push({ id: 'declare', label: 'أعلن (+30)', needsSelection: true });
      buttons.push({ id: 'reveal', label: 'أكشف (+60)', needsSelection: true });
    }
  }
  const turnText = s.phase === 'over' ? `انتهت، فاز ${names[s.winner ?? 0]}` : s.phase === 'bid' ? (bidding ? 'اختر 3 أوراق للتوقع' : 'ينتظر التوقعات')
    : s.phase === 'roundOver' ? 'انتهت الجولة' : s.turn === me ? 'دورك' : `دور ${names[s.turn]}`;
  const declarer = s.declare;
  const reveal: CardsUi['reveal'] = declarer && s.phase !== 'bid' ? {
    key: `d${s.round}`,
    items: [{ seat: declarer.seat, text: `توقع ${bidOf(s.bids[declarer.seat] ?? [])}`, cards: (declarer.kind === 'reveal' && declarer.seat !== me ? sortHand(s.hands[declarer.seat]) : []).map(face) }],
  } : undefined;
  const lr = s.lastRound;
  return {
    game: 'n99',
    myTurn,
    prompt: myTurn ? turnText : '',
    status: s.phase === 'over' ? `فاز ${names[s.winner ?? 0]}` : `${trumpText}. الهدف 100`,
    scores: s.seats.map((x) => ({ name: names[x], value: s.scores[x] })),
    seats: s.seats.map((x) => ({ seat: x, name: names[x], count: s.hands[x].length, note: note(x), turn: s.phase === 'play' && s.turn === x })),
    center: s.trick.map((t) => ({ seat: t.seat, card: face(t.card) })),
    centerDone: s.phase === 'trickDone',
    piles: me >= 0 && s.bids[me] ? [{ id: 'bid', title: 'توقعك', text: `توقعك ${bidOf(s.bids[me]!)}: ${s.bids[me]!.map(cardName).join('، ')}`, cards: s.bids[me]!.map(face) }] : [],
    board: { title: trumpText, sub: s.phase === 'bid' ? 'الشريا 3، الهاص 2، السبيت 1، الديمن صفر' : undefined, read: `${trumpText}. ${s.seats.map((x) => `${names[x]} ${note(x)}`).join('، ')}` },
    hand: mine.map((c) => ({ id: c.id, r: c.r, s: c.s, label: cardName(c), legal: s.phase === 'bid' ? bidding : myTurn && legalTrick(s, me, c) })),
    select: s.phase === 'bid',
    buttons,
    reveal,
    reads: {
      up: turnText,
      down: `${s.seats.map((x) => `${names[x]} ${note(x)}`).join('، ')}. النقاط: ${s.seats.map((x) => `${names[x]} ${s.scores[x]}`).join('، ')}`,
      left: `${trumpText}. ${s.trick.length ? `على الأرض ${s.trick.map((t) => `${names[t.seat]} ${cardName(t.card)}`).join('، ')}` : 'الأرض فاضية'}`,
      right: lr && (s.phase === 'roundOver' || s.phase === 'over') ? `نجح ${lr.made.length ? lr.made.map((x) => names[x]).join(' و') : 'ولا أحد'}. ${s.seats.map((x) => `${names[x]} +${lr.pts[x]}`).join('، ')}`
        : s.last ? `${names[s.last.seat]} ${s.last.text}` : 'ما فيه شي بعد',
    },
  };
}

// ═════════════ المحرك ═════════════
export type N99State = N99Count | N99Tricks | N99Classic;

export function newN99(rng: Rng, seats: number[], o: { tricks?: boolean; lives?: number; classic?: boolean; points?: number; teams?: number; starter?: number } = {}): N99State {
  if (o.classic) return newClassic(rng, seats, { points: o.points, teams: o.teams, starter: o.starter });
  if (o.tricks) {
    if (seats.length !== 3) fail('99 المجلس لثلاثة لاعبين');
    const base: N99Tricks = {
      mode: 'tricks', seats, hands: {}, bids: {}, declare: null, trump: null, trick: [], lastTrick: null, taken: {}, turn: seats[0], leader: seats[0],
      dealer: seats[2], phase: 'bid', scores: Object.fromEntries(seats.map((x) => [x, 0])), round: 1, lastRound: null, last: null, winner: null,
    };
    return dealTricks(base, rng);
  }
  if (seats.length < 2 || seats.length > 6) fail('99 من 2 إلى 6 لاعبين');
  const lives = Math.min(50, Math.max(1, Math.round(o.lives ?? 3)));
  const base: N99Count = {
    mode: 'count', seats, livesStart: lives, lives: Object.fromEntries(seats.map((x) => [x, lives])), hands: {}, deck: [], pile: [], total: 0, dir: 1,
    turn: seats[0], phase: 'play', ace: null, bust: null, dealer: seats[seats.length - 1], round: 1, last: null, winner: null,
  };
  return checkBust(dealCount(base, rng, seats[0]));
}

function events(b: N99State, a: N99State, names: string[]): string[] {
  const out: string[] = [];
  if (a.last && a.last !== b.last) out.push(`${names[a.last.seat]} ${a.last.text}`);
  if (a.mode === 'classic' && b.mode === 'classic') {
    const gone = a.seats.filter((x) => b.points[x] > 0 && a.points[x] <= 0);
    if (a.team) for (const k of new Set(gone.map((x) => a.team![x]))) out.push(`الفريق ${['الأول', 'الثاني', 'الثالث'][k]} خلصت نقاطه وطلع`);
    else for (const x of gone) out.push(`${names[x]} خلصت نقاطه وطلع`);
    if (a.round !== b.round) out.push(`جولة جديدة، يبدأ ${names[a.turn]}`);
    else if (a.phase === 'play' && a.turn !== b.turn) out.push(`دور ${names[a.turn]}`);
  }
  if (a.mode === 'count' && b.mode === 'count') {
    if (a.phase === 'bust' && b.phase !== 'bust' && a.bust !== null) out.push(`${names[a.bust]} ما عنده ورقة تنلعب`);
    if (a.round !== b.round) out.push(`جولة جديدة، يبدأ ${names[a.turn]}`);
    else if (a.phase === 'play' && a.turn !== b.turn) out.push(`دور ${names[a.turn]}`);
  }
  if (a.mode === 'tricks' && b.mode === 'tricks') {
    if (a.phase === 'play' && b.phase === 'bid') out.push(`حطوا التوقعات، يبدأ ${names[a.turn]}`);
    if ((a.phase === 'roundOver' || a.phase === 'over') && a.lastRound && b.phase !== a.phase) {
      out.push(`انتهت الجولة. ${a.seats.map((x) => `${names[x]} توقع ${bidOf(a.bids[x] ?? [])} وأخذ ${a.taken[x]}`).join('، ')}`);
    }
    if (a.round !== b.round) out.push(`الجولة ${a.round}، ${a.trump ? `الحكم ${SUIT_NAMES[a.trump]}` : 'بدون حكم'}`);
    else if (a.phase === 'play' && a.turn !== b.turn && b.phase === 'play') out.push(`دور ${names[a.turn]}`);
  }
  if (a.phase === 'over' && b.phase !== 'over' && a.winner !== null) out.push(`انتهت المباراة، فاز ${names[a.winner]}`);
  return out;
}

export const n99Engine: CardEngine<N99State> = {
  kind: 'n99',
  counts: [2, 3, 4, 5, 6],
  newGame(rng, seats, names, opts) {
    const n = (k: string) => (typeof opts?.[k] === 'number' ? (opts[k] as number) : undefined);
    const s = newN99(rng, seats, { tricks: opts?.tricks === true, lives: n('lives') ?? 3, classic: opts?.classic === true, points: n('points'), teams: n('teams'), starter: n('starter') });
    return {
      state: s,
      events: [s.mode === 'classic' ? `بدأت 99 كلاسيك بين ${seats.length} لاعبين${s.team ? ` في ${new Set(Object.values(s.team)).size} فرق` : ''}، ${s.pointsStart} نقاط لكل ${s.team ? 'فريق' : 'لاعب'}. يبدأ ${names[s.turn]}`
        : s.mode === 'tricks' ? `بدأت 99 المجلس، الجولة الأولى بدون حكم. اختاروا التوقع` : `بدأت 99 الحركة بين ${seats.length} لاعبين، ${s.livesStart} أرواح لكل لاعب. يبدأ ${names[s.turn]}`],
    };
  },
  apply(s, seat, a, rng, names) {
    let after: N99State;
    if (s.mode === 'classic') after = classicApply(s, seat, a, rng);
    else if (s.mode === 'count') {
      if (a.op === 'card') after = countPlay(s, seat, a.id, null, rng);
      else if (a.id === 'ace:1' || a.id === 'ace:11') after = countPlay(s, seat, s.ace ?? -1, a.id === 'ace:11' ? 11 : 1, rng);
      else if (a.id === 'cancel' && s.phase === 'ace' && s.turn === seat) after = { ...s, phase: 'play', ace: null };
      else return fail('حركة غير معروفة');
    } else {
      if (a.op === 'card') after = trickPlay(s, seat, a.id);
      else if (a.id === 'bid' || a.id === 'declare' || a.id === 'reveal') after = trickBid(s, seat, a.cards ?? [], a.id === 'bid' ? 'plain' : a.id);
      else return fail('حركة غير معروفة');
    }
    return { state: after, events: events(s, after, names) };
  },
  bot: (s, seat, rng) => (s.mode === 'classic' ? classicBot(s, seat, rng) : s.mode === 'count' ? countBot(s, seat, rng) : trickBot(s, seat)),
  turn: (s) => (s.mode === 'classic' ? (s.phase === 'play' || s.phase === 'ace' || s.phase === 'ten' ? s.turn : null) : s.mode === 'count' ? (s.phase === 'play' || s.phase === 'ace' ? s.turn : null) : s.phase === 'play' ? s.turn : null),
  waiting: (s) => (s.mode === 'tricks' && s.phase === 'bid' ? s.seats.filter((x) => !s.bids[x]) : []),
  autoDelay: (s) => (s.mode !== 'tricks'
    ? (s.phase === 'bust' ? 1800 : s.phase === 'roundOver' ? 3500 : null)
    : (s.phase === 'trickDone' ? 1200 : s.phase === 'roundOver' ? 6000 : null)),
  auto(s, rng, names) {
    let after: N99State = s;
    if (s.mode === 'classic') after = classicAuto(s, rng);
    else if (s.mode === 'count') {
      if (s.phase === 'bust') after = countBust(s);
      else if (s.phase === 'roundOver') after = countNext(s, rng);
    } else {
      if (s.phase === 'trickDone') after = trickCollect(s);
      else if (s.phase === 'roundOver') after = trickNext(s, rng);
    }
    return { state: after, events: events(s, after, names) };
  },
  over: (s) => s.phase === 'over',
  ui: (s, me, names) => (s.mode === 'classic' ? classicUi(s, me, names) : s.mode === 'count' ? countUi(s, me, names) : trickUi(s, me, names)),
  summary: (s, names) => (s.mode === 'classic' ? (s.team ? [...new Set(s.seats.map((x) => s.team![x]))].map((k) => { const m = s.seats.filter((x) => s.team![x] === k); return `${m.map((x) => names[x]).join(' و')} ${s.points[m[0]]}`; }) : s.seats.map((x) => `${names[x]} ${s.points[x]}`)) : s.mode === 'count' ? s.seats.map((x) => `${names[x]} ${s.lives[x]}`) : s.seats.map((x) => `${names[x]} ${s.scores[x]}`)).join('، '),
};
