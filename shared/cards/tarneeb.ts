// الطرنيب (حسب pagat وجواكر): 4 لاعبين فريقين (0 و2 ضد 1 و3)، 13 ورقة لكل واحد.
// المزايدة من 7 إلى 13 على عدد الأكلات، واللي يقول «بس» يطلع من المزايدة. لو الكل قال بس: يتوزع من جديد.
// أعلى طلب يختار الطرنيب ويبدأ اللعب. لازم تتبع النوع، ولو ما معك تلعب أي ورقة (طرنيب أو غيره).
// الأكلة لأعلى طرنيب، وإلا لأعلى ورقة من النوع اللي انلعب أول.
// النقاط: المشتري لو جاب طلبه أو أكثر ياخذ عدد أكلاته والخصم صفر. لو ما جاب: ينخصم طلبه والخصم ياخذ أكلاته.
// الكبوت (الـ13 أكلة): 16 لو ما كان طالبها، و26 لو طلب 13. أول فريق يوصل الهدف (31) يفوز.
import { type Card, type Rng, type Suit, SUIT_NAMES, cardName, makeDeck, rankIndex, shuffle, sortHand } from './deck';
import { type ApplyResult, type CardAction, type CardEngine, type CardsUi, face, fail } from './types';

export interface TarneebState {
  dealer: number;
  hands: Card[][];
  phase: 'bidding' | 'trump' | 'playing' | 'handOver' | 'over';
  turn: number;
  /** كلام كل لاعب في المزايدة (رقم أو بس) */
  said: (number | 'pass' | null)[];
  high: { seat: number; bid: number } | null;
  trump: Suit | null;
  trick: { seat: number; card: Card }[];
  lastTrick: { seat: number; card: Card }[] | null;
  tricks: [number, number];
  scores: [number, number];
  target: number;
  handNo: number;
  lastHand: { bidder: number; bid: number; got: number; points: [number, number] } | null;
  winner: number | null;
}

export const teamOf = (seat: number) => seat % 2;
const next = (x: number) => (x + 1) % 4;

function deal(rng: Rng, dealer: number, scores: [number, number], target: number, handNo: number): TarneebState {
  const deck = shuffle(makeDeck(), rng);
  const hands = [0, 1, 2, 3].map((i) => deck.slice(i * 13, i * 13 + 13));
  return {
    dealer, hands, phase: 'bidding', turn: next(dealer), said: [null, null, null, null], high: null, trump: null,
    trick: [], lastTrick: null, tricks: [0, 0], scores, target, handNo, lastHand: null, winner: null,
  };
}

export function newTarneeb(rng: Rng, target = 31): TarneebState { return deal(rng, 3, [0, 0], target, 1); }

/** الأوراق اللي تقدر تلعبها: لازم تتبع النوع اللي انلعب أول */
export function legalCards(s: TarneebState, seat: number): Card[] {
  if (s.phase !== 'playing' || s.turn !== seat) return [];
  const h = s.hands[seat];
  if (!s.trick.length) return h;
  const led = s.trick[0].card.s;
  const follow = h.filter((c) => c.s === led);
  return follow.length ? follow : h;
}

/** الفائز بالأكلة */
export function trickWinner(trick: { seat: number; card: Card }[], trump: Suit | null): number {
  const led = trick[0].card.s;
  let best = trick[0];
  for (const p of trick.slice(1)) {
    const b = best.card;
    const c = p.card;
    const beats = c.s === b.s ? rankIndex(c.r) > rankIndex(b.r) : c.s === trump && b.s !== trump;
    if (beats && (c.s === led || c.s === trump)) best = p;
  }
  return best.seat;
}

const biddingOver = (s: TarneebState) => s.said.filter((x) => x === 'pass').length >= 3 && s.high !== null;
const nextBidder = (s: TarneebState, from: number) => {
  for (let k = 1; k <= 4; k++) { const x = (from + k) % 4; if (s.said[x] !== 'pass') return x; }
  return from;
};

export function bid(s: TarneebState, seat: number, value: number | 'pass', rng: Rng): TarneebState {
  if (s.phase !== 'bidding' || s.turn !== seat) fail('ليس دورك');
  if (value !== 'pass') {
    if (!Number.isInteger(value) || value < 7 || value > 13) fail('الطلب من 7 إلى 13');
    if (s.high && value <= s.high.bid) fail('لازم تطلب أعلى');
  }
  const said = [...s.said];
  said[seat] = value;
  const high = value === 'pass' ? s.high : { seat, bid: value };
  const t: TarneebState = { ...s, said, high };
  // الكل قال بس: نوزع من جديد (الموزع اللي بعده)
  if (said.every((x) => x === 'pass')) return { ...deal(rng, next(s.dealer), s.scores, s.target, s.handNo), lastHand: null };
  if (high && (high.bid === 13 || biddingOver(t))) return { ...t, phase: 'trump', turn: high.seat };
  return { ...t, turn: nextBidder(t, seat) };
}

export function chooseTrump(s: TarneebState, seat: number, suit: Suit): TarneebState {
  if (s.phase !== 'trump' || s.turn !== seat) fail('ليس دورك');
  if (!['S', 'H', 'D', 'C'].includes(suit)) fail('اختر الطرنيب');
  return { ...s, trump: suit, phase: 'playing', turn: seat };
}

export function play(s: TarneebState, seat: number, id: number): TarneebState {
  if (s.phase !== 'playing' || s.turn !== seat) fail('ليس دورك');
  const card = s.hands[seat].find((c) => c.id === id);
  if (!card) fail('الورقة ليست معك');
  if (!legalCards(s, seat).some((c) => c.id === id)) fail('لازم تلعب من نفس النوع');
  const hands = s.hands.map((h, i) => (i === seat ? h.filter((c) => c.id !== id) : h));
  const trick = [...s.trick, { seat, card: card! }];
  if (trick.length < 4) return { ...s, hands, trick, turn: next(seat) };
  const w = trickWinner(trick, s.trump);
  const tricks: [number, number] = [...s.tricks];
  tricks[teamOf(w)]++;
  const after: TarneebState = { ...s, hands, trick: [], lastTrick: trick, tricks, turn: w };
  return hands[0].length ? after : score(after);
}

function score(s: TarneebState): TarneebState {
  const { seat: bidder, bid: b } = s.high!;
  const bt = teamOf(bidder);
  const got = s.tricks[bt];
  const points: [number, number] = [0, 0];
  if (got >= b) points[bt] = got === 13 ? (b === 13 ? 26 : 16) : got;
  else { points[bt] = -b; points[1 - bt] = s.tricks[1 - bt]; }
  const scores: [number, number] = [s.scores[0] + points[0], s.scores[1] + points[1]];
  const reached = scores.map((x) => x >= s.target);
  let winner: number | null = null;
  if (reached[0] || reached[1]) winner = scores[0] === scores[1] ? null : scores[0] > scores[1] ? 0 : 1;
  return { ...s, scores, lastHand: { bidder, bid: b, got, points }, phase: winner === null ? 'handOver' : 'over', winner };
}

// ───── الروبوت ─────

/** تقدير الأكلات: الإكك والشياب المحمية، وطول أقوى نوع (يصير طرنيب) */
function estimate(hand: Card[]): { tricks: number; suit: Suit } {
  const bySuit = (su: Suit) => hand.filter((c) => c.s === su);
  let best: Suit = 'S';
  let bestScore = -1;
  for (const su of ['S', 'H', 'D', 'C'] as Suit[]) {
    const cs = bySuit(su);
    const sc = cs.length * 2 + cs.reduce((a, c) => a + Math.max(0, rankIndex(c.r) - 8), 0);
    if (sc > bestScore) { bestScore = sc; best = su; }
  }
  let t = 0;
  for (const su of ['S', 'H', 'D', 'C'] as Suit[]) {
    const cs = bySuit(su);
    if (cs.some((c) => c.r === 'A')) t += 1;
    if (cs.some((c) => c.r === 'K') && cs.length >= 2) t += 0.6;
    if (cs.some((c) => c.r === 'Q') && cs.length >= 3) t += 0.3;
  }
  t += Math.max(0, bySuit(best).length - 3) * 0.9;
  return { tricks: t * 1.6 + 1.5, suit: best };
}

function botAction(s: TarneebState, seat: number): CardAction | null {
  if (s.turn !== seat) return null;
  if (s.phase === 'bidding') {
    // تقدير الفريق: يده + نص متوقع من شريكه
    const est = Math.floor(estimate(s.hands[seat]).tricks);
    const min = s.high ? s.high.bid + 1 : 7;
    const partnerHigh = s.high && teamOf(s.high.seat) === teamOf(seat);
    if (!partnerHigh && est >= min && min <= 13) return { op: 'button', id: `bid:${Math.min(est, min + 1, 13)}` };
    return { op: 'button', id: 'bid:pass' };
  }
  if (s.phase === 'trump') return { op: 'button', id: `trump:${estimate(s.hands[seat]).suit}` };
  if (s.phase !== 'playing') return null;
  const legal = legalCards(s, seat);
  const low = (cs: Card[]) => [...cs].sort((a, b) => (a.s === s.trump ? 1 : 0) - (b.s === s.trump ? 1 : 0) || rankIndex(a.r) - rankIndex(b.r))[0];
  const high = (cs: Card[]) => [...cs].sort((a, b) => rankIndex(b.r) - rankIndex(a.r))[0];
  if (!s.trick.length) {
    // يبدأ بأعلى ورقة من نوع مو طرنيب لو عنده إكة، وإلا أعلى ورقة عنده
    const aces = legal.filter((c) => c.r === 'A' && c.s !== s.trump);
    return { op: 'card', id: (aces[0] ?? high(legal)).id };
  }
  const winning = trickWinner(s.trick, s.trump);
  const partnerWins = teamOf(winning) === teamOf(seat);
  const beats = legal.filter((c) => trickWinner([...s.trick, { seat, card: c }], s.trump) === seat);
  if (partnerWins || !beats.length) return { op: 'card', id: low(legal).id };
  return { op: 'card', id: low(beats).id };
}

// ───── العرض وقارئ الشاشة ─────

const teamName = (names: string[], t: number) => `${names[t]} و${names[t + 2]}`;

function ui(s: TarneebState, mySeat: number | null, names: string[]): CardsUi {
  const me = mySeat ?? -1;
  const myTurn = me >= 0 && s.turn === me && (s.phase === 'bidding' || s.phase === 'trump' || s.phase === 'playing');
  const legal = me >= 0 ? legalCards(s, me) : [];
  const hand = me >= 0 ? sortHand(s.hands[me], s.trump ? [s.trump, ...(['S', 'H', 'C', 'D'] as Suit[]).filter((x) => x !== s.trump)] : undefined) : [];
  const buttons: CardsUi['buttons'] = [];
  if (myTurn && s.phase === 'bidding') {
    buttons.push({ id: 'bid:pass', label: 'بس' });
    for (let b = s.high ? s.high.bid + 1 : 7; b <= 13; b++) buttons.push({ id: `bid:${b}`, label: `${b}`, primary: true });
  }
  if (myTurn && s.phase === 'trump') for (const su of ['S', 'H', 'D', 'C'] as Suit[]) buttons.push({ id: `trump:${su}`, label: SUIT_NAMES[su], primary: true });
  const contract = s.high ? `الطلب ${s.high.bid} لـ${names[s.high.seat]}${s.trump ? `، الطرنيب ${SUIT_NAMES[s.trump]}` : ''}` : 'المزايدة';
  const note = (x: number) => (s.phase === 'bidding' || s.phase === 'trump' ? (s.said[x] === 'pass' ? 'بس' : s.said[x] != null ? `${s.said[x]}` : '') : s.high?.seat === x ? `طلب ${s.high.bid}` : '');
  const turnText = s.phase === 'over' ? `انتهت، فاز فريق ${teamName(names, s.winner ?? 0)}`
    : s.phase === 'handOver' ? 'انتهت الجولة'
      : `${s.turn === me ? 'دورك' : `دور ${names[s.turn]}`}${s.phase === 'bidding' ? ' في المزايدة' : s.phase === 'trump' ? '، يختار الطرنيب' : ''}`;
  return {
    game: 'tarneeb',
    myTurn,
    prompt: !myTurn ? '' : s.phase === 'bidding' ? `دورك في المزايدة${s.high ? `، أعلى طلب ${s.high.bid}` : ''}` : s.phase === 'trump' ? 'طلبك الأعلى، اختر الطرنيب' : 'دورك',
    status: contract,
    scores: [0, 1].map((t) => ({ name: teamName(names, t), value: s.scores[t] })),
    seats: [0, 1, 2, 3].map((x) => ({ seat: x, name: names[x], count: s.hands[x].length, note: note(x), turn: myTurn ? x === me : s.turn === x && s.phase !== 'handOver' && s.phase !== 'over' })),
    center: (s.trick.length ? s.trick : s.phase === 'handOver' || s.phase === 'over' ? [] : s.lastTrick ?? []).map((p) => ({ seat: p.seat, card: face(p.card) })),
    centerDone: !s.trick.length && !!s.lastTrick,
    piles: [],
    hand: hand.map((c) => ({ id: c.id, r: c.r, s: c.s, label: cardName(c), legal: legal.some((l) => l.id === c.id) })),
    select: false,
    buttons,
    reads: {
      up: turnText,
      down: `الأكلات: فريق ${teamName(names, 0)} ${s.tricks[0]}، فريق ${teamName(names, 1)} ${s.tricks[1]}. النقاط ${s.scores[0]} مقابل ${s.scores[1]}، اللعب إلى ${s.target}`,
      left: s.trick.length ? s.trick.map((p) => `${names[p.seat]}: ${cardName(p.card)}`).join('، ') : 'ما فيه ورق على الأرض',
      right: contract,
    },
  };
}

function events(before: TarneebState, after: TarneebState, seat: number, a: CardAction, names: string[]): string[] {
  const out: string[] = [];
  if (a.op === 'button' && a.id.startsWith('bid:')) {
    const v = a.id.slice(4);
    out.push(v === 'pass' ? `${names[seat]} بس` : `${names[seat]} طلب ${v}`);
    if (after.phase === 'bidding' && after.said.every((x) => x === null)) out.push('الكل قال بس، توزيع جديد');
    else if (after.phase === 'trump') out.push(`الطلب ${after.high!.bid} لـ${names[after.high!.seat]}، يختار الطرنيب`);
  }
  if (a.op === 'button' && a.id.startsWith('trump:')) out.push(`الطرنيب ${SUIT_NAMES[after.trump!]}`);
  if (a.op === 'card') {
    const card = (before.hands[seat] ?? []).find((c) => c.id === a.id)!;
    let line = `${names[seat]}: ${cardName(card)}`;
    if (after.lastTrick !== before.lastTrick && after.lastTrick) line += ` ؛ الأكلة لـ${names[trickWinner(after.lastTrick, after.trump)]}`;
    out.push(line);
  }
  if (after.lastHand && after.lastHand !== before.lastHand) {
    const h = after.lastHand;
    const bt = teamOf(h.bidder);
    out.push(h.got >= h.bid
      ? `جاب فريق ${teamName(names, bt)} طلبه: ${h.got} أكلات${h.got === 13 ? '، كبوت' : ''}، ياخذ ${h.points[bt]}`
      : `ما جاب فريق ${teamName(names, bt)} طلبه: ${h.got} من ${h.bid}، ينخصم عليه ${h.bid}، والخصم ياخذ ${h.points[1 - bt]}`);
    out.push(`المجموع: ${after.scores[0]} مقابل ${after.scores[1]}`);
    if (after.phase === 'over') out.push(`انتهت المباراة، فاز فريق ${teamName(names, after.winner!)}`);
  }
  // مثل البلوت: الدور ينقال وقت المزايدة بس، وفي اللعب تنقال الورقة اللي انلعبت (ومين يبدأ أول ما يبدأ اللعب)
  if (after.phase === 'bidding' && (after.turn !== before.turn || after.phase !== before.phase)) out.push(`دور ${names[after.turn]} في المزايدة`);
  else if (after.phase === 'playing' && before.phase !== 'playing') out.push(`بدأ اللعب، دور ${names[after.turn]}`);
  return out;
}

export const tarneebEngine: CardEngine<TarneebState> = {
  kind: 'tarneeb',
  counts: [4],
  newGame(rng, _seats, names, opts) {
    // نهاية المباراة: اللي كتبه المالك (5 إلى 500)، والافتراضي 31
    const want = Number(opts?.target);
    const s = newTarneeb(rng, Number.isFinite(want) && want >= 5 && want <= 500 ? Math.round(want) : 31);
    return { state: s, events: [`بدأ الطرنيب، اللعب إلى ${s.target}. يبدأ المزايدة ${names[s.turn]}`] };
  },
  apply(s, seat, a, rng, names): ApplyResult<TarneebState> {
    let after: TarneebState;
    if (a.op === 'card') after = play(s, seat, a.id);
    else if (a.id.startsWith('bid:')) after = bid(s, seat, a.id === 'bid:pass' ? 'pass' : Number(a.id.slice(4)), rng);
    else if (a.id.startsWith('trump:')) after = chooseTrump(s, seat, a.id.slice(6) as Suit);
    else return fail('حركة غير معروفة');
    return { state: after, events: events(s, after, seat, a, names) };
  },
  bot: (s, seat) => botAction(s, seat),
  turn: (s) => (s.phase === 'bidding' || s.phase === 'trump' || s.phase === 'playing' ? s.turn : null),
  autoDelay: (s) => (s.phase === 'handOver' ? 6000 : null),
  auto(s, rng, names) {
    if (s.phase !== 'handOver') return { state: s, events: [] };
    const n = deal(rng, next(s.dealer), s.scores, s.target, s.handNo + 1);
    return { state: n, events: [`جولة جديدة، يبدأ المزايدة ${names[n.turn]}`] };
  },
  over: (s) => s.phase === 'over',
  ui,
  summary: (s, names) => (s.phase === 'over' ? '' : `النتيجة: ${teamName(names, 0)} ${s.scores[0]}، ${teamName(names, 1)} ${s.scores[1]} — اللعب إلى ${s.target}`),
};
