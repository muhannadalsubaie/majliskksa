// الشايب (حسب قوانين جواكر): دستة 52 ورقة، نشيل شايب السبيت والديناري والشريا ويبقى شايب الهاص (الكبة)
// هو «الشايب». الباقي 49 ورقة تتوزع كلها. قبل اللعب كل واحد يرمي الأزواج (نفس الرقم، أي نوع).
// بالدور: تسحب ورقة مقلوبة من اللاعب اللي قبلك (تختار رقمها)، ولو كوّنت زوج ينرمي على طول.
// اللي يخلص ورقه ينجى، واللي يبقى معه الشايب آخر واحد يخسر.
import { type Card, type Rng, cardName, makeDeck, shuffle, sortHand } from './deck';
import { type ApplyResult, type CardAction, type CardEngine, type CardsUi, fail } from './types';

export interface ShayebState {
  seats: number[];
  hands: Record<number, Card[]>;
  turn: number;
  /** ترتيب النجاة: أول واحد خلص ورقه، الثاني… */
  out: number[];
  loser: number | null;
  phase: 'playing' | 'over';
  /** آخر سحبة (للإعلان) */
  last: { from: number; to: number; paired: boolean } | null;
}

const isShayeb = (c: Card) => c.r === 'K';

/** يرمي كل الأزواج (نفس الرقم) من اليد، ويرجع الأزواج المرمية */
function dropPairs(hand: Card[]): { hand: Card[]; pairs: Card[][] } {
  const byRank = new Map<string, Card[]>();
  for (const c of hand) byRank.set(c.r, [...(byRank.get(c.r) ?? []), c]);
  const keep: Card[] = [];
  const pairs: Card[][] = [];
  for (const cs of byRank.values()) {
    for (let i = 0; i + 1 < cs.length; i += 2) pairs.push([cs[i], cs[i + 1]]);
    if (cs.length % 2) keep.push(cs[cs.length - 1]);
  }
  return { hand: keep, pairs };
}

const withCards = (s: ShayebState) => s.seats.filter((x) => s.hands[x].length > 0);
/** اللاعب اللي بعده (وعنده ورق) */
function nextWith(s: ShayebState, from: number): number {
  const i = s.seats.indexOf(from);
  for (let k = 1; k <= s.seats.length; k++) {
    const x = s.seats[(i + k) % s.seats.length];
    if (s.hands[x].length > 0) return x;
  }
  return from;
}
/** اللاعب اللي قبله (وعنده ورق): هو اللي تسحب منه */
function prevWith(s: ShayebState, from: number): number {
  const i = s.seats.indexOf(from);
  for (let k = 1; k <= s.seats.length; k++) {
    const x = s.seats[(i - k + s.seats.length * 2) % s.seats.length];
    if (s.hands[x].length > 0) return x;
  }
  return from;
}

/** يسجّل اللي خلصوا، ولو ما بقى إلا واحد: هو الخسران */
function settle(s: ShayebState): ShayebState {
  const out = [...s.out];
  for (const x of s.seats) if (s.hands[x].length === 0 && !out.includes(x)) out.push(x);
  const left = withCards({ ...s, out });
  if (left.length <= 1) return { ...s, out, phase: 'over', loser: left[0] ?? null };
  return { ...s, out };
}

export function newShayeb(rng: Rng, seats: number[], dealer = seats[seats.length - 1]): ShayebState {
  if (seats.length < 2) fail('يلزم لاعبين على الأقل');
  const deck = shuffle(makeDeck(1, 0, (r, su) => r === 'K' && su !== 'H'), rng);
  const hands: Record<number, Card[]> = Object.fromEntries(seats.map((x) => [x, [] as Card[]]));
  // التوزيع يبدأ من اللي بعد الموزع: هو ياخذ الورقة الزايدة ويبدأ اللعب
  const di = seats.indexOf(dealer);
  deck.forEach((c, k) => hands[seats[(di + 1 + k) % seats.length]].push(c));
  for (const x of seats) hands[x] = dropPairs(hands[x]).hand;
  const first = seats[(di + 1) % seats.length];
  let s: ShayebState = { seats, hands, turn: first, out: [], loser: null, phase: 'playing', last: null };
  s = settle(s);
  if (s.phase === 'playing' && s.hands[s.turn].length === 0) s = { ...s, turn: nextWith(s, s.turn) };
  return s;
}

/** سحب الورقة رقم index (من 0) من يد اللاعب اللي قبلك */
export function drawFrom(s: ShayebState, seat: number, index: number, rng: Rng): ShayebState {
  if (s.phase !== 'playing') fail('اللعب متوقف');
  if (s.turn !== seat) fail('ليس دورك');
  const from = prevWith(s, seat);
  const src = s.hands[from];
  if (!Number.isInteger(index) || index < 0 || index >= src.length) fail('اختر ورقة');
  const card = src[index];
  // أوراق اللي انسحب منه تنخلط من جديد (ما يقدر أحد يتتبع مكان الشايب)
  const rest = shuffle(src.filter((_, i) => i !== index), rng);
  const before = [...s.hands[seat], card];
  const { hand } = dropPairs(before);
  const paired = hand.length < before.length;
  let next: ShayebState = { ...s, hands: { ...s.hands, [from]: rest, [seat]: hand }, last: { from, to: seat, paired } };
  next = settle(next);
  if (next.phase === 'playing') next = { ...next, turn: nextWith(next, seat) };
  return next;
}

function ui(s: ShayebState, mySeat: number | null, names: string[]): CardsUi {
  const me = mySeat ?? -1;
  const myTurn = s.phase === 'playing' && s.turn === me;
  const from = s.phase === 'playing' ? prevWith(s, s.turn) : -1;
  const n = myTurn ? s.hands[from].length : 0;
  const hand = me >= 0 && s.hands[me] ? sortHand(s.hands[me]) : [];
  const note = (x: number) => (s.loser === x ? 'معه الشايب' : s.out.includes(x) ? `نجا ${s.out.indexOf(x) + 1}` : '');
  const turnText = s.phase === 'over' ? `انتهت، خسر ${names[s.loser ?? 0]}` : s.turn === me ? `دورك، اسحب من ${names[from]}` : `دور ${names[s.turn]}، يسحب من ${names[from]}`;
  return {
    game: 'shayeb',
    myTurn,
    prompt: myTurn ? `دورك، اسحب ورقة من ${names[from]}، معه ${n}` : '',
    status: s.phase === 'over' ? `خسر ${names[s.loser ?? 0]}، بقى معه الشايب` : 'الشايب: شايب الهاص',
    scores: [],
    seats: s.seats.map((x) => ({ seat: x, name: names[x], count: s.hands[x].length, note: note(x), turn: s.phase === 'playing' && s.turn === x })),
    center: [],
    piles: [],
    hand: hand.map((c) => ({ id: c.id, r: c.r, s: c.s, label: cardName(c), legal: false })),
    select: false,
    // أزرار ثابتة بعدد أوراق اللي قبلك: «ورقة 1 من 5»…
    buttons: Array.from({ length: n }, (_, i) => ({ id: `draw:${i}`, label: `ورقة ${i + 1} من ${n}`, primary: true })),
    reads: {
      up: turnText,
      down: s.seats.map((x) => `${names[x]} ${s.hands[x].length} ${s.hands[x].length === 1 ? 'ورقة' : 'أوراق'}${note(x) ? `، ${note(x)}` : ''}`).join('، '),
      left: hand.length ? `معك ${hand.length}: ${hand.map(cardName).join('، ')}${hand.some(isShayeb) ? '، ومعك الشايب' : ''}` : 'ما معك ورق',
      right: s.last ? `${names[s.last.to]} سحب من ${names[s.last.from]}${s.last.paired ? ' ورمى زوج' : ''}` : 'ما فيه سحب بعد',
    },
  };
}

function events(before: ShayebState, after: ShayebState, names: string[]): string[] {
  const out: string[] = [];
  const l = after.last;
  if (l) out.push(`${names[l.to]} سحب من ${names[l.from]}${l.paired ? ' ورمى زوج' : ''}`);
  for (const x of after.out) if (!before.out.includes(x)) out.push(`${names[x]} خلص ورقه ونجا`);
  if (after.phase === 'over') out.push(`انتهت اللعبة، خسر ${names[after.loser ?? 0]}، بقى معه الشايب`);
  else if (after.turn !== before.turn) out.push(`دور ${names[after.turn]}`);
  return out;
}

export const shayebEngine: CardEngine<ShayebState> = {
  kind: 'shayeb',
  counts: [2, 3, 4],
  newGame(rng, seats, names): ApplyResult<ShayebState> {
    const s = newShayeb(rng, seats);
    const ev = [`بدأ الشايب بين ${seats.length} لاعبين، والشايب هو شايب الهاص. انرمت الأزواج`];
    for (const x of s.out) ev.push(`${names[x]} خلص ورقه ونجا`);
    if (s.phase === 'playing') ev.push(`يبدأ ${names[s.turn]}`);
    return { state: s, events: ev };
  },
  apply(s, seat, a: CardAction, rng, names) {
    if (a.op !== 'button' || !a.id.startsWith('draw:')) fail('اختر ورقة من اللاعب اللي قبلك');
    const idx = Number((a as { id: string }).id.slice(5));
    const after = drawFrom(s, seat, idx, rng);
    return { state: after, events: events(s, after, names) };
  },
  bot(s, seat, rng) {
    if (s.phase !== 'playing' || s.turn !== seat) return null;
    const n = s.hands[prevWith(s, seat)].length;
    return { op: 'button', id: `draw:${Math.floor(rng() * n)}` };
  },
  turn: (s) => (s.phase === 'playing' ? s.turn : null),
  autoDelay: () => null,
  auto: (s) => ({ state: s, events: [] }),
  over: (s) => s.phase === 'over',
  ui,
  summary: (s, names) => (s.phase === 'over' ? '' : `الأوراق: ${s.seats.map((x) => `${names[x]} ${s.hands[x].length}`).join('، ')}`),
};
