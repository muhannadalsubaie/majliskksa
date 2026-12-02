// الشايب (حسب قوانين جواكر): دستة 52 ورقة، نشيل شايب السبيت والديمن والشريا ويبقى شايب الهاص هو «الشايب».
// الباقي 49 ورقة تتوزع كلها.
//  • أول اللعب: كل واحد يرمي أزواجه بيده (يحدد ورقتين نفس الرقم ويرميها)، ولما يخلص يضغط «جاهز».
//  • بالدور: تسحب ورقة مقلوبة من اللاعب اللي قبلك (تختار رقمها). لو صار عندك زوج ترميه بيدك أو تمرّر الدور.
//  • الأزواج المرمية تنكشف في الأرض وتتجمع فوق بعض.
//  • اللي يخلص ورقه ينجى، واللي يبقى معه الشايب آخر واحد يخسر.
import { type Card, type Rng, cardName, makeDeck, rankIndex, shuffle, sortHand } from './deck';
import { type ApplyResult, type CardAction, type CardEngine, type CardsUi, face, fail } from './types';

export interface ShayebState {
  seats: number[];
  hands: Record<number, Card[]>;
  /** pairs: كل واحد يرمي أزواجه أول اللعب؛ playing: اللعب بالدور */
  phase: 'pairs' | 'playing' | 'over';
  /** اللي ضغطوا «جاهز» في رمي الأزواج الأول */
  ready: number[];
  turn: number;
  /** draw: لازم يسحب، act: سحب وعنده زوج (يرميه أو يمرّر) */
  step: 'draw' | 'act';
  /** الأزواج المرمية في الأرض (فوق بعض، آخرها فوق) */
  pile: Card[];
  out: number[];
  loser: number | null;
  /** آخر شي صار (للإعلان والقراءة) */
  last: { kind: 'draw'; from: number; to: number; card: Card } | { kind: 'pair'; seat: number; cards: Card[] } | null;
}

const isShayeb = (c: Card) => c.r === 'K';
const hasPair = (hand: Card[]) => hand.some((c, i) => hand.some((d, j) => j !== i && d.r === c.r));

const withCards = (s: ShayebState) => s.seats.filter((x) => s.hands[x].length > 0);
function nextWith(s: ShayebState, from: number): number {
  const i = s.seats.indexOf(from);
  for (let k = 1; k <= s.seats.length; k++) {
    const x = s.seats[(i + k) % s.seats.length];
    if (s.hands[x].length > 0) return x;
  }
  return from;
}
/** اللاعب اللي قبله (وعنده ورق): هو اللي تسحب منه */
export function prevWith(s: ShayebState, from: number): number {
  const i = s.seats.indexOf(from);
  for (let k = 1; k <= s.seats.length; k++) {
    const x = s.seats[(i - k + s.seats.length * 2) % s.seats.length];
    if (s.hands[x].length > 0) return x;
  }
  return from;
}

/** يسجّل اللي خلصوا، ولو ما بقى إلا واحد معه ورق: هو الخسران */
function settle(s: ShayebState): ShayebState {
  const out = [...s.out];
  for (const x of s.seats) if (s.hands[x].length === 0 && !out.includes(x)) out.push(x);
  const left = withCards({ ...s, out });
  if (s.phase === 'playing' && left.length <= 1) return { ...s, out, phase: 'over', loser: left[0] ?? null };
  return { ...s, out };
}

export function newShayeb(rng: Rng, seats: number[], dealer = seats[seats.length - 1]): ShayebState {
  if (seats.length < 2) fail('يلزم لاعبين على الأقل');
  const deck = shuffle(makeDeck(1, 0, (r, su) => r === 'K' && su !== 'H'), rng);
  const hands: Record<number, Card[]> = Object.fromEntries(seats.map((x) => [x, [] as Card[]]));
  // التوزيع يبدأ من اللي بعد الموزع: هو ياخذ الورقة الزايدة ويبدأ اللعب
  const di = seats.indexOf(dealer);
  deck.forEach((c, k) => hands[seats[(di + 1 + k) % seats.length]].push(c));
  const first = seats[(di + 1) % seats.length];
  return { seats, hands, phase: 'pairs', ready: [], turn: first, step: 'draw', pile: [], out: [], loser: null, last: null };
}

/** يرمي زوج (ورقتين نفس الرقم) من يده */
export function throwPair(s: ShayebState, seat: number, ids: number[]): ShayebState {
  if (s.phase === 'over') fail('انتهت اللعبة');
  if (s.phase === 'playing' && (s.turn !== seat || s.step !== 'act')) fail(s.turn === seat ? 'اسحب أول' : 'ليس دورك');
  if (s.phase === 'pairs' && s.ready.includes(seat)) fail('ضغطت جاهز');
  const hand = s.hands[seat] ?? [];
  const cards = ids.map((id) => hand.find((c) => c.id === id));
  if (ids.length !== 2 || cards.some((c) => !c) || ids[0] === ids[1]) fail('حدد ورقتين');
  if (cards[0]!.r !== cards[1]!.r) fail('الورقتين لازم نفس الرقم');
  const rest = hand.filter((c) => !ids.includes(c.id));
  let next: ShayebState = { ...s, hands: { ...s.hands, [seat]: rest }, pile: [...s.pile, cards[0]!, cards[1]!], last: { kind: 'pair', seat, cards: cards as Card[] } };
  next = settle(next);
  if (next.phase !== 'playing') return next;
  // خلّص ورقه أو ما بقى عنده زوج: يروح الدور للي بعده
  if (!rest.length || !hasPair(rest)) next = { ...next, turn: nextWith(next, seat), step: 'draw' };
  return next;
}

/** أول اللعب: خلص رمي أزواجه */
export function setReady(s: ShayebState, seat: number): ShayebState {
  if (s.phase !== 'pairs') fail('اللعب بدأ');
  if (!s.seats.includes(seat) || s.ready.includes(seat)) return s;
  return startIfReady({ ...s, ready: [...s.ready, seat] });
}

function startIfReady(s: ShayebState): ShayebState {
  if (s.seats.some((x) => !s.ready.includes(x))) return s;
  let t = settle({ ...s, phase: 'playing', step: 'draw' });
  if (t.phase === 'playing' && t.hands[t.turn].length === 0) t = { ...t, turn: nextWith(t, t.turn) };
  return t;
}

/** سحب الورقة رقم index (من 0) من يد اللاعب اللي قبلك */
export function drawFrom(s: ShayebState, seat: number, index: number, rng: Rng): ShayebState {
  if (s.phase !== 'playing') fail('اللعب ما بدأ');
  if (s.turn !== seat) fail('ليس دورك');
  if (s.step !== 'draw') fail('سحبت خلاص');
  const from = prevWith(s, seat);
  if (!Number.isInteger(index) || index < 0 || index >= s.hands[from].length) fail('اختر ورقة');
  // ما يقدر أحد يتتبع مكان الشايب: اليد المسحوب منها تنخلط لحظة السحب، ويد الساحب تنخلط بعد ما تنضاف الورقة
  // (لو انضافت آخر اليد بدون خلط، اللي انسحبت منه يعرف إنها الأخيرة)
  const src = shuffle(s.hands[from], rng);
  const card = src[index];
  const rest = src.filter((_, i) => i !== index);
  const mine = shuffle([...s.hands[seat], card], rng);
  let next: ShayebState = { ...s, hands: { ...s.hands, [from]: rest, [seat]: mine }, last: { kind: 'draw', from, to: seat, card } };
  next = settle(next);
  if (next.phase !== 'playing') return next;
  // صار عنده زوج: يرميه بيده أو يمرّر. وإلا يروح الدور على طول
  return hasPair(mine) ? { ...next, step: 'act' } : { ...next, turn: nextWith(next, seat), step: 'draw' };
}

export function passTurn(s: ShayebState, seat: number): ShayebState {
  if (s.phase !== 'playing' || s.turn !== seat || s.step !== 'act') fail('ليس دورك');
  return { ...s, turn: nextWith(s, seat), step: 'draw' };
}

/** أول زوج في اليد (للروبوت) */
function firstPair(hand: Card[]): Card[] | null {
  for (const c of hand) { const d = hand.find((x) => x !== c && x.r === c.r); if (d) return [c, d]; }
  return null;
}

function ui(s: ShayebState, mySeat: number | null, names: string[]): CardsUi {
  const me = mySeat ?? -1;
  const playing = s.phase === 'playing';
  const myTurn = playing && s.turn === me;
  const from = playing ? prevWith(s, s.turn) : -1;
  const n = myTurn && s.step === 'draw' ? s.hands[from].length : 0;
  // كل رقم مع بعض (الأزواج جنب بعض)، وداخل الرقم حسب النوع
  const hand = me >= 0 && s.hands[me] ? [...sortHand(s.hands[me])].sort((a, b) => rankIndex(a.r) - rankIndex(b.r)) : [];
  const note = (x: number) => (s.loser === x ? 'معه الشايب' : s.out.includes(x) ? `نجا ${s.out.indexOf(x) + 1}` : s.phase === 'pairs' && s.ready.includes(x) ? 'جاهز' : '');
  const pairsLeft = me >= 0 && s.phase === 'pairs' && !s.ready.includes(me);
  const buttons: CardsUi['buttons'] = [];
  if (pairsLeft) {
    buttons.push({ id: 'pair', label: 'ارمِ الزوج', primary: true, needsSelection: true });
    buttons.push({ id: 'ready', label: 'جاهز' });
  }
  // السحب: أوراق اللي قبلك تطلع مقلوبة على الطاولة (board.draw) وتضغط وحدة منها. الأزرار باقية للنسخ القديمة
  // من التطبيق بس (النسخ الجديدة تخفيها وترسم الأوراق)
  for (let i = 0; i < n; i++) buttons.push({ id: `draw:${i}`, label: `كرت ${i + 1}`, primary: true });
  if (myTurn && s.step === 'act') {
    buttons.push({ id: 'pair', label: 'ارمِ الزوج', primary: true, needsSelection: true });
    buttons.push({ id: 'pass', label: 'مرّر الدور' });
  }
  const pairs = s.pile.length / 2;
  const turnText = s.phase === 'over' ? `انتهت، خسر ${names[s.loser ?? 0]}`
    : s.phase === 'pairs' ? `رمي الأزواج، ${s.ready.length} من ${s.seats.length} جاهزين`
      : s.turn === me ? (s.step === 'draw' ? `دورك، اسحب من ${names[from]}` : 'دورك، ارمِ الزوج أو مرّر')
        : `دور ${names[s.turn]}`;
  const lastText = !s.last ? 'ما فيه شي بعد'
    : s.last.kind === 'draw' ? `${names[s.last.to]} سحب من ${names[s.last.from]}`
      : `${names[s.last.seat]} رمى زوج ${cardName(s.last.cards[0])} و${cardName(s.last.cards[1])}`;
  return {
    game: 'shayeb',
    myTurn: myTurn || pairsLeft,
    prompt: pairsLeft ? 'ارمِ أزواجك: حدد ورقتين نفس الرقم واضغط ارمِ الزوج، ولما تخلص اضغط جاهز'
      : !myTurn ? '' : s.step === 'draw' ? `دورك، اسحب ورقة من ${names[from]}، معه ${n}` : 'صار عندك زوج: ارمه أو مرّر الدور',
    status: s.phase === 'over' ? `خسر ${names[s.loser ?? 0]}، بقى معه الشايب` : `الشايب: شايب الهاص. في الأرض ${pairs} ${pairs === 1 ? 'زوج' : 'أزواج'}`,
    scores: [],
    seats: s.seats.map((x) => ({ seat: x, name: names[x], count: s.hands[x].length, note: note(x), turn: playing && s.turn === x })),
    // آخر زوج انرمى فوق الكومة
    center: [],
    ...(n ? { board: { title: '', draw: { seat: from, name: names[from], count: n }, read: `أوراق ${names[from]} مقلوبة، معه ${n}. اختر كرت من 1 إلى ${n}` } } : {}),
    piles: [{ id: 'stack', title: 'الأرض', text: s.pile.length ? `${pairs} ${pairs === 1 ? 'زوج' : 'أزواج'}، آخرها ${cardName(s.pile[s.pile.length - 2])} و${cardName(s.pile[s.pile.length - 1])}` : 'فاضية', cards: s.pile.slice(-12).map(face) }],
    hand: hand.map((c) => ({ id: c.id, r: c.r, s: c.s, label: cardName(c), legal: false })),
    select: true,
    buttons,
    reads: {
      up: turnText,
      down: s.seats.map((x) => `${names[x]} ${s.hands[x].length} ${s.hands[x].length === 1 ? 'ورقة' : 'أوراق'}${note(x) ? `، ${note(x)}` : ''}`).join('، '),
      left: hand.length ? `معك ${hand.length}: ${hand.map(cardName).join('، ')}${hand.some(isShayeb) ? '، ومعك الشايب' : ''}` : 'ما معك ورق',
      right: lastText,
    },
  };
}

function events(before: ShayebState, after: ShayebState, names: string[]): string[] {
  const out: string[] = [];
  const l = after.last;
  if (l && l !== before.last) {
    // اللي سحب يسمع الورقة اللي جته، والباقين يسمعون إنه سحب بس (⟦v|المقعد|نص له|نص لغيره⟧)
    if (l.kind === 'draw') out.push(`⟦v|${l.to}|سحبت ${cardName(l.card)} من ${names[l.from]}|%n سحب من ${names[l.from]}⟧`);
    else out.push(`⟦v|${l.seat}|رميت زوج ${cardName(l.cards[0])} و${cardName(l.cards[1])}|%n رمى زوج ${cardName(l.cards[0])} و${cardName(l.cards[1])}⟧`);
  }
  for (const x of after.ready) if (!before.ready.includes(x) && after.phase === 'pairs') out.push(`${names[x]} جاهز`);
  if (before.phase === 'pairs' && after.phase === 'playing') out.push(`بدأ اللعب، دور ${names[after.turn]}`);
  for (const x of after.out) if (!before.out.includes(x)) out.push(`${names[x]} خلص ورقه ونجا`);
  if (after.phase === 'over' && before.phase !== 'over') out.push(`انتهت اللعبة، خسر ${names[after.loser ?? 0]}، بقى معه الشايب`);
  else if (after.phase === 'playing' && before.phase === 'playing' && after.turn !== before.turn) out.push(`دور ${names[after.turn]}`);
  return out;
}

export const shayebEngine: CardEngine<ShayebState> = {
  kind: 'shayeb',
  counts: [2, 3, 4, 5, 6, 7],
  newGame(rng, seats) {
    const s = newShayeb(rng, seats);
    return { state: s, events: [`بدأ الشايب بين ${seats.length} لاعبين، والشايب هو شايب الهاص. ارموا أزواجكم، ولما تخلصون اضغطوا جاهز`] };
  },
  apply(s, seat, a: CardAction, rng, names) {
    let after: ShayebState;
    if (a.op !== 'button') return fail('حدد الأوراق واضغط زر');
    if (a.id.startsWith('draw:')) after = drawFrom(s, seat, Number(a.id.slice(5)), rng);
    else if (a.id === 'pair') after = throwPair(s, seat, a.cards ?? []);
    else if (a.id === 'ready') after = setReady(s, seat);
    else if (a.id === 'pass') after = passTurn(s, seat);
    else return fail('حركة غير معروفة');
    return { state: after, events: events(s, after, names) };
  },
  bot(s, seat, rng) {
    if (s.phase === 'pairs') {
      if (s.ready.includes(seat)) return null;
      const p = firstPair(s.hands[seat]);
      return p ? { op: 'button', id: 'pair', cards: p.map((c) => c.id) } : { op: 'button', id: 'ready' };
    }
    if (s.phase !== 'playing' || s.turn !== seat) return null;
    if (s.step === 'act') {
      const p = firstPair(s.hands[seat]);
      return p ? { op: 'button', id: 'pair', cards: p.map((c) => c.id) } : { op: 'button', id: 'pass' };
    }
    const n = s.hands[prevWith(s, seat)].length;
    return { op: 'button', id: `draw:${Math.floor(rng() * n)}` };
  },
  turn: (s) => (s.phase === 'playing' ? s.turn : null),
  waiting: (s) => (s.phase === 'pairs' ? s.seats.filter((x) => !s.ready.includes(x)) : []),
  // اللي ما ضغط جاهز خلال دقيقة: يبدأ اللعب (أزواجه تبقى معه ويقدر يرميها في دوره)
  autoDelay: (s) => (s.phase === 'pairs' ? 60_000 : null),
  auto(s, _rng, names) {
    if (s.phase !== 'pairs') return { state: s, events: [] };
    const after = startIfReady({ ...s, ready: [...s.seats] });
    return { state: after, events: events(s, after, names) };
  },
  over: (s) => s.phase === 'over',
  ui,
  summary: (s, names) => (s.phase === 'over' ? '' : `الأوراق: ${s.seats.map((x) => `${names[x]} ${s.hands[x].length}`).join('، ')}`),
};
