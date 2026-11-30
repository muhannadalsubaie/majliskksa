// الكمبيوتر: لعبة ورق للاعب واحد بـ٣٢ ورقة (أوراق البلوت). ٢٨ ورقة مقلوبة في ٤ صفوف (لكل نوع صف)
// و٧ أعمدة (من السبعة للشايب)، والأربع الباقية للسحب بالترتيب. تسحب ورقة وتحطها في مكانها (صف نوعها
// وعمود رقمها) وتاخذ الورقة المقلوبة اللي كانت هناك وتكمّل فيها. الأكة ما لها مكان: إذا طلعت تنقطع
// السلسلة وتسحب اللي بعدها. تفوز لو انترتبت الـ٢٨ كلها.
import { type Card, type Rank, type Suit, SUIT_NAMES, cardName, makeDeck, rankName, shuffle } from './deck';
import { type CardAction, type CardEngine, type CardsUi, face, fail } from './types';

/** الصفوف: هاص، شريا، ديمن، سبيت — والأعمدة: من السبعة للشايب */
export const COMPUTER_ROWS: Suit[] = ['H', 'C', 'D', 'S'];
export const COMPUTER_COLS: Rank[] = ['7', '8', '9', '10', 'J', 'Q', 'K'];
const CELLS = COMPUTER_ROWS.length * COMPUTER_COLS.length;

export interface ComputerState {
  seat: number;
  /** الخانات: الورقة اللي فيها، ومقلوبة أو مكشوفة (المكشوفة دايم في مكانها الصحيح) */
  grid: { card: Card; up: boolean }[][];
  /** الأوراق الباقية للسحب بالترتيب */
  stock: Card[];
  /** الورقة اللي بيدك الحين (تنحط في مكانها) */
  current: Card | null;
  /** الأكك اللي طلعت (ما لها مكان) */
  aces: Card[];
  placed: number;
  phase: 'playing' | 'over';
  won: boolean;
  /** آخر شي صار (للإعلان والصوت) */
  last: { kind: 'draw' | 'place' | 'ace'; card: Card; revealed?: Card } | null;
}

export const slotOf = (c: Card): [number, number] | null => {
  const r = COMPUTER_ROWS.indexOf(c.s), col = COMPUTER_COLS.indexOf(c.r);
  return r < 0 || col < 0 ? null : [r, col];
};
const where = (c: Card) => { const p = slotOf(c); return p ? `صف ${SUIT_NAMES[c.s]}، عمود ${rankName(c.r)}` : ''; };

export function newComputer(rng: () => number, seat: number): ComputerState {
  // أوراق البلوت: من السبعة للأكة
  const deck = shuffle(makeDeck(1, 0, (r) => !['7', '8', '9', '10', 'J', 'Q', 'K', 'A'].includes(r)), rng);
  const grid = COMPUTER_ROWS.map((_, r) => COMPUTER_COLS.map((__, c) => ({ card: deck[r * COMPUTER_COLS.length + c], up: false })));
  return { seat, grid, stock: deck.slice(CELLS), current: null, aces: [], placed: 0, phase: 'playing', won: false, last: null };
}

/** خلصت اللعبة؟ فازت لو انترتبت كلها، وإلا لو ما بقى شي تسحبه وما بيدك ورقة */
function settle(s: ComputerState): ComputerState {
  if (s.placed === CELLS) return { ...s, phase: 'over', won: true, aces: [...s.aces, ...(s.current ? [s.current] : []), ...s.stock], current: null, stock: [] };
  if (!s.current && !s.stock.length) return { ...s, phase: 'over', won: false };
  return s;
}

/** الورقة اللي بيدك: لو أكة تروح للأكك وتنقطع السلسلة */
function hold(s: ComputerState, c: Card): ComputerState {
  return c.r === 'A' ? { ...s, current: null, aces: [...s.aces, c] } : { ...s, current: c };
}

export function draw(s: ComputerState, seat: number): ComputerState {
  if (s.phase !== 'playing' || seat !== s.seat) fail('ليس دورك');
  if (s.current) fail('حط الورقة اللي بيدك في مكانها أول');
  if (!s.stock.length) fail('ما بقى شي تسحبه');
  const [c, ...rest] = s.stock;
  return settle({ ...hold({ ...s, stock: rest }, c), last: { kind: c.r === 'A' ? 'ace' : 'draw', card: c } });
}

export function place(s: ComputerState, seat: number): ComputerState {
  if (s.phase !== 'playing' || seat !== s.seat) fail('ليس دورك');
  const c = s.current;
  if (!c) fail('اسحب ورقة أول');
  const [r, col] = slotOf(c!)!;
  const hidden = s.grid[r][col].card;
  const grid = s.grid.map((row, i) => (i !== r ? row : row.map((x, j) => (j === col ? { card: c!, up: true } : x))));
  const next = hold({ ...s, grid, placed: s.placed + 1, current: null }, hidden);
  return settle({ ...next, last: { kind: 'place', card: c!, revealed: hidden } });
}

/** «كمّل»: تحط الورقة وكل اللي يطلع بعدها لين تطلع أكة */
export function chain(s: ComputerState, seat: number): ComputerState {
  let x = place(s, seat);
  let n = 1;
  while (x.phase === 'playing' && x.current && n < CELLS) { x = place(x, seat); n++; }
  return x;
}

function ui(s: ComputerState, mySeat: number | null, names: string[]): CardsUi {
  const mine = mySeat === s.seat;
  const playing = s.phase === 'playing';
  const c = s.current;
  const target = c ? slotOf(c) : null;
  const buttons: CardsUi['buttons'] = [];
  if (mine && playing && !c && s.stock.length) buttons.push({ id: 'draw', label: 'اسحب ورقة', primary: true });
  if (mine && playing && c) {
    buttons.push({ id: 'place', label: 'حطها في مكانها', primary: true });
    buttons.push({ id: 'chain', label: 'كمّل لين تطلع أكة' });
  }
  const rowText = (r: number) => `صف ${SUIT_NAMES[COMPUTER_ROWS[r]]}: ${s.grid[r].filter((x) => x.up).length} من 7 مكشوفة`;
  const status = s.phase === 'over' ? (s.won ? 'فزت! انترتبت كل الأوراق' : `انتهت: انترتب ${s.placed} من ${CELLS}`)
    : `مرتبة ${s.placed} من ${CELLS}، باقي للسحب ${s.stock.length}، طلعت ${s.aces.length} أكك`;
  const prompt = !mine || !playing ? '' : c ? `معك ${cardName(c)}، مكانها ${where(c)}` : `اسحب ورقة، باقي ${s.stock.length}`;
  return {
    game: 'computer',
    myTurn: mine && playing,
    prompt,
    status,
    scores: [{ name: 'المرتبة', value: s.placed }],
    seats: [{ seat: s.seat, name: names[s.seat], count: s.stock.length, note: s.phase === 'over' ? (s.won ? 'فاز' : 'خسر') : '', turn: playing }],
    center: [],
    board: {
      title: 'الكمبيوتر',
      sub: 'كل صف لنوع، وكل عمود لرقم من السبعة للشايب. الأكة ما لها مكان',
      tone: 'green',
      counter: `للسحب ${s.stock.length}`,
      grid: {
        cols: COMPUTER_COLS.map(rankName),
        rows: COMPUTER_ROWS.map((suit, r) => ({ suit, title: SUIT_NAMES[suit], cells: s.grid[r].map((x) => (x.up ? face(x.card) : null)) })),
        target: target ? { row: target[0], col: target[1] } : null,
      },
      read: `${COMPUTER_ROWS.map((_, r) => rowText(r)).join('. ')}. ${status}`,
    },
    piles: [{ id: 'aces', title: 'الأكك', text: s.aces.length ? s.aces.map(cardName).join('، ') : 'ما طلعت أكة', cards: s.aces.map(face) }],
    hand: c ? [{ id: c.id, r: c.r, s: c.s, label: `${cardName(c)}، مكانها ${where(c)}`, legal: mine && playing }] : [],
    select: false,
    buttons,
    reads: {
      up: status,
      down: COMPUTER_ROWS.map((_, r) => `${rowText(r)}${s.grid[r].some((x) => x.up) ? `: ${s.grid[r].filter((x) => x.up).map((x) => rankName(x.card.r)).join('، ')}` : ''}`).join('. '),
      left: c ? `معك ${cardName(c)}، مكانها ${where(c)}` : 'ما بيدك ورقة',
      right: s.aces.length ? `الأكك: ${s.aces.map(cardName).join('، ')}` : 'ما طلعت أكة',
    },
  };
}

function events(before: ComputerState, after: ComputerState): string[] {
  const out: string[] = [];
  const l = after.last;
  if (l && l !== before.last) {
    if (l.kind === 'draw') out.push(`سحبت ${cardName(l.card)}، مكانها ${where(l.card)}`);
    else if (l.kind === 'ace') out.push(`سحبت ${cardName(l.card)}، ما لها مكان${after.stock.length ? '، اسحب اللي بعدها' : ''}`);
    else {
      const placedN = after.placed - before.placed;
      if (placedN > 1) out.push(`انحطت ${placedN} أوراق في أماكنها`);
      out.push(l.revealed!.r === 'A' || !after.current ? `قلبت ${cardName(l.revealed!)}، ${after.phase === 'over' ? '' : after.stock.length ? 'أكة ما لها مكان، اسحب ورقة' : ''}`.replace(/، $/, '')
        : `قلبت ${cardName(after.current)}، مكانها ${where(after.current)}`);
    }
  }
  if (after.phase === 'over' && before.phase !== 'over') out.push(after.won ? 'فزت! انترتبت كل الأوراق' : `انتهت اللعبة، انترتب ${after.placed} من ${CELLS}`);
  return out;
}

export const computerEngine: CardEngine<ComputerState> = {
  kind: 'computer',
  counts: [1],
  newGame(rng, seats) {
    return { state: newComputer(rng, seats[0]), events: ['بدأت الكمبيوتر: ٢٨ ورقة مقلوبة في ٤ صفوف و٧ أعمدة، و٤ للسحب. اسحب ورقة وحطها في مكانها'] };
  },
  apply(s, seat, a: CardAction) {
    let after: ComputerState;
    if (a.op === 'card') {
      if (!s.current || a.id !== s.current.id) return fail('اسحب ورقة أول');
      after = place(s, seat);
    } else if (a.id === 'draw') after = draw(s, seat);
    else if (a.id === 'place') after = place(s, seat);
    else if (a.id === 'chain') after = chain(s, seat);
    else return fail('حركة غير معروفة');
    return { state: after, events: events(s, after) };
  },
  // اللاعب الغايب: الروبوت يكمّل عنه (اللعبة ما فيها اختيار)
  bot(s, seat) {
    if (s.phase !== 'playing' || seat !== s.seat) return null;
    return s.current ? { op: 'button', id: 'place' } : { op: 'button', id: 'draw' };
  },
  turn: (s) => (s.phase === 'playing' ? s.seat : null),
  autoDelay: () => null,
  auto: (s) => ({ state: s, events: [] }),
  over: (s) => s.phase === 'over',
  ui,
  summary: (s) => (s.phase === 'over' ? '' : `مرتبة ${s.placed} من ${CELLS}`),
};
