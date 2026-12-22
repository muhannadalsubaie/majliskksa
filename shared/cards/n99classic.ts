// «99 كلاسيك»: مجموع واحد على الأرض، ومحطات 33 و66 و99 بالنقاط.
// الفرق: الرصيد واحد للفريق كله (points متساوية عند الشريكين دايماً)، والخصم ينحسب على الفريق مرة وحدة.
// كل لاعب (أو فريق) يبدأ برصيد نقاط (10 افتراضياً)، اللي توصل نقاطه صفر يطلع، وآخر لاعب (أو فريق) معه نقاط يفوز.
// الأوراق: الإكة 1 أو 11، الاثنين تدبّل (فردي أو زوجي أقل من 50 يتضاعف، زوجي 50 وفوق ينقسم على اثنين)،
// الأربعة +4 وتعكس، التسعة صفر وتمرر، العشرة +10 أو -10، الولد +10 ويتخطى اللي بعدك، البنت والشايب 10.
// الوقوف على 33 أو 66 ينقص نقطة من كل خصم (99: نقطتين)، وتعدّيها ينقص منك نقطة (99: نقطتين وتنتهي الجولة).
import { type Card, type Rng, cardName, makeDeck, shuffle, sortHand } from './deck';
import { type CardAction, type CardsUi, face, fail, teamScores } from './types';

export interface N99Classic {
  mode: 'classic';
  seats: number[];
  /** فريق كل مقعد (null = فردي) */
  team: Record<number, number> | null;
  pointsStart: number;
  points: Record<number, number>;
  hands: Record<number, Card[]>;
  deck: Card[];
  pile: Card[];
  total: number;
  dir: 1 | -1;
  turn: number;
  /** ace: يختار 1 أو 11، ten: يختار +10 أو -10، bust: تعدى 99 (ينتظر لحظة) */
  phase: 'play' | 'ace' | 'ten' | 'bust' | 'roundOver' | 'over';
  pending: number | null;
  bust: number | null;
  /** اللي بدأ الجولة الحالية (البداية تدور بالتسلسل) */
  starter: number;
  round: number;
  last: { seat: number; text: string } | null;
  winner: number | null;
}

const STATIONS = [33, 66, 99];

/** المجموع بعد الورقة (choice: قيمة الإكة 1/11، أو العشرة 10/-10) */
export function classicAfter(total: number, c: Card, choice = 0): number {
  switch (c.r) {
    case 'A': return total + (choice === 11 ? 11 : 1);
    case '2': return total % 2 !== 0 || total < 50 ? total * 2 : total / 2;
    case '9': return total;
    case '10': return total + (choice === -10 ? -10 : 10);
    case 'J': case 'Q': case 'K': return total + 10;
    default: return total + Number(c.r);
  }
}

/** أثر الحركة على النقاط: كم ينقص من اللاعب نفسه، وكم من كل خصم، وهل تعدى 99 */
export function stationEffect(from: number, to: number): { self: number; others: number; bust: boolean; hit: number | null; passed: number[] } {
  let self = 0, others = 0, hit: number | null = null;
  const passed: number[] = [];
  if (to > from) {
    for (const st of STATIONS) {
      const w = st === 99 ? 2 : 1;
      if (from < st && to === st) { others += w; hit = st; }
      else if (from < st && to > st) { self += w; passed.push(st); }
    }
  }
  return { self, others, bust: to > 99, hit, passed };
}

const teamOf = (s: N99Classic, x: number) => (s.team ? s.team[x] : x);
const alive = (s: N99Classic) => s.seats.filter((x) => s.points[x] > 0);
const teamsAlive = (s: N99Classic) => new Set(alive(s).map((x) => teamOf(s, x)));
function stepAlive(s: N99Classic, from: number, dir = s.dir): number {
  const k = s.seats.length;
  let i = s.seats.indexOf(from);
  for (let n = 0; n < k; n++) {
    i = (((i + dir) % k) + k) % k;
    if (s.points[s.seats[i]] > 0) return s.seats[i];
  }
  return from;
}

function drawOne(s: N99Classic, rng: Rng): { s: N99Classic; c: Card | null } {
  let deck = s.deck, pile = s.pile;
  if (!deck.length && pile.length > 1) { deck = shuffle(pile.slice(0, -1), rng); pile = pile.slice(-1); }
  const c = deck[0] ?? null;
  return { s: { ...s, deck: deck.slice(1), pile }, c };
}

function deal(s: N99Classic, rng: Rng, starter: number): N99Classic {
  let deck = shuffle(makeDeck(), rng);
  const hands: Record<number, Card[]> = {};
  for (const x of s.seats) { if (s.points[x] > 0) { hands[x] = deck.slice(0, 3); deck = deck.slice(3); } else hands[x] = []; }
  return { ...s, hands, deck, pile: [], total: 0, dir: 1, turn: starter, starter, phase: 'play', pending: null, bust: null };
}

/** الفائز لو باقي فريق (أو لاعب) واحد بس */
function checkOver(s: N99Classic): N99Classic {
  const left = alive(s);
  if (teamsAlive(s).size > 1) return s;
  return { ...s, phase: 'over', winner: left[0] ?? s.last?.seat ?? s.seats[0], pending: null };
}

function play(s: N99Classic, seat: number, id: number, choice: number | null, rng: Rng): N99Classic {
  if (s.turn !== seat || (s.phase !== 'play' && s.phase !== 'ace' && s.phase !== 'ten')) fail('ليس دورك');
  if (s.phase !== 'play' && id !== s.pending) fail(s.phase === 'ace' ? 'اختر قيمة الإكة' : 'اختر زايد أو ناقص');
  const c = s.hands[seat].find((x) => x.id === id);
  if (!c) fail('الورقة مو معك');
  const card = c!;
  if (card.r === 'A' && choice === null) return { ...s, phase: 'ace', pending: id };
  if (card.r === '10' && choice === null) return { ...s, phase: 'ten', pending: id };
  const total = classicAfter(s.total, card, choice ?? 0);
  const eff = stationEffect(s.total, total);
  const points = { ...s.points };
  if (eff.self) for (const x of alive(s)) if (teamOf(s, x) === teamOf(s, seat)) points[x] -= eff.self;
  if (eff.others) for (const x of alive(s)) if (teamOf(s, x) !== teamOf(s, seat)) points[x] -= eff.others;
  let next: N99Classic = { ...s, hands: { ...s.hands, [seat]: s.hands[seat].filter((x) => x.id !== id) }, pile: [...s.pile, card], total, points, phase: 'play', pending: null };
  const d = drawOne(next, rng);
  next = d.s;
  if (d.c) next = { ...next, hands: { ...next.hands, [seat]: [...next.hands[seat], d.c] } };
  let text = `لعب ${cardName(card)}`;
  if (card.r === 'A') text += ` بـ${choice === 11 ? 11 : 1}`;
  else if (card.r === '10') text += choice === -10 ? ' ناقص 10' : ' زايد 10';
  else if (card.r === '2') text += s.total % 2 !== 0 || s.total < 50 ? '، ودبّل' : '، وقسم على اثنين';
  else if (card.r === '4') text += '، وعكس الاتجاه';
  else if (card.r === '9') text += '، وتمرير';
  else if (card.r === 'J') text += '، وتخطى اللي بعده';
  text += `. المجموع ${total}`;
  if (eff.hit !== null) text += `. وقف على ${eff.hit}، ينقص من كل ${s.team ? 'فريق ' : ''}خصم ${eff.others === 1 ? 'نقطة' : 'نقطتين'}`;
  if (eff.bust) text += `. تعدى 99 وخسر الجولة، ينقص ${s.team ? 'من فريقه' : 'منه'} ${eff.self} ${eff.self === 1 ? 'نقطة' : eff.self === 2 ? 'نقطتين' : 'نقاط'}`;
  else if (eff.passed.length) text += `. تعدى ${eff.passed.join(' و')}، ينقص ${s.team ? 'من فريقه' : 'منه'} ${eff.self === 1 ? 'نقطة' : eff.self === 2 ? 'نقطتين' : `${eff.self} نقاط`}`;
  const out = s.seats.filter((x) => s.points[x] > 0 && points[x] <= 0);
  next = { ...next, last: { seat, text } };
  for (const x of out) next = { ...next, hands: { ...next.hands, [x]: [] } };
  if (eff.bust) return { ...next, phase: 'bust', bust: seat };
  next = checkOver(next);
  if (next.phase === 'over') return next;
  // وقف على 99: انخصم من الباقين، وتنتهي الجولة (يتصفر المجموع وتوزيع جديد)
  if (eff.hit === 99) return { ...next, phase: 'roundOver', bust: null };
  if (card.r === '4') next = { ...next, dir: (next.dir === 1 ? -1 : 1) as 1 | -1 };
  // الولد يتخطى اللي بعدك (واحد ضد واحد: يرجع الدور لك)
  let to = stepAlive(next, seat);
  if (card.r === 'J') to = stepAlive(next, to);
  if (next.points[to] <= 0) to = stepAlive(next, seat);
  return { ...next, turn: to };
}

function afterBust(s: N99Classic): N99Classic {
  const over = checkOver(s);
  return over.phase === 'over' ? { ...over, bust: s.bust } : { ...s, phase: 'roundOver' };
}

function nextRound(s: N99Classic, rng: Rng): N99Classic {
  const starter = stepAlive({ ...s, dir: 1 }, s.starter, 1);
  return deal({ ...s, round: s.round + 1 }, rng, starter);
}

// ── الروبوت ──
function options(s: N99Classic, seat: number): { id: number; choice: number | null; score: number }[] {
  const out: { id: number; choice: number | null; score: number }[] = [];
  const foes = teamsAlive(s).size - 1;
  for (const c of s.hands[seat]) {
    const choices = c.r === 'A' ? [1, 11] : c.r === '10' ? [10, -10] : [0];
    for (const ch of choices) {
      const t = classicAfter(s.total, c, ch);
      const e = stationEffect(s.total, t);
      let score = e.others * foes * 3 - e.self * 4 - (e.bust ? 100 : 0);
      // يحتفظ بالأوراق المنقذة (9، 10، 4) ويتجنب يقرّب من محطة يقدر اللي بعده يوقف عليها
      if (c.r === '9' || c.r === '10' || c.r === '4') score -= 1.5;
      for (const st of STATIONS) if (t < st && st - t <= 11 && !e.bust) score -= 0.6;
      if (t > 88 && !e.bust && t !== 99) score -= 1;
      out.push({ id: c.id, choice: c.r === 'A' || c.r === '10' ? ch : null, score });
    }
  }
  return out;
}

export function classicBot(s: N99Classic, seat: number, rng: Rng): CardAction | null {
  if (s.turn !== seat) return null;
  if (s.phase === 'ace' || s.phase === 'ten') {
    const best = options(s, seat).filter((o) => o.id === s.pending).sort((a, b) => b.score - a.score)[0];
    return { op: 'button', id: s.phase === 'ace' ? (best?.choice === 11 ? 'ace:11' : 'ace:1') : (best?.choice === -10 ? 'ten:-' : 'ten:+') };
  }
  if (s.phase !== 'play') return null;
  const opts = options(s, seat).map((o) => ({ ...o, score: o.score + rng() * 0.3 })).sort((a, b) => b.score - a.score);
  return opts.length ? { op: 'card', id: opts[0].id } : null;
}

function tip(s: N99Classic, c: Card): string {
  const one = (ch: number) => {
    const t = classicAfter(s.total, c, ch);
    const e = stationEffect(s.total, t);
    return e.bust ? `${t} وتخسر الجولة` : e.hit !== null ? `${t}، تنقص من خصومك` : e.passed.length ? `${t}، تنقص منك` : `${t}`;
  };
  if (c.r === 'A') return `يصير ${one(1)} أو ${one(11)}`;
  if (c.r === '10') return `يصير ${one(10)} أو ${one(-10)}`;
  const base = `يصير ${one(0)}`;
  return c.r === '4' ? `${base}، وتعكس` : c.r === '9' ? `${base}، تمرير` : c.r === 'J' ? `${base}، وتتخطى اللي بعدك` : base;
}

export function classicUi(s: N99Classic, mySeat: number | null, names: string[]): CardsUi {
  const me = mySeat ?? -1;
  const choosing = s.phase === 'ace' || s.phase === 'ten';
  const myTurn = (s.phase === 'play' || choosing) && s.turn === me;
  const mine = me >= 0 ? sortHand(s.hands[me] ?? []) : [];
  const top = s.pile[s.pile.length - 1] ?? null;
  const dirText = s.dir === 1 ? 'مع عقارب الساعة' : 'عكس عقارب الساعة';
  const buttons: CardsUi['buttons'] = !myTurn ? []
    : s.phase === 'ace' ? [{ id: 'ace:1', label: '1', primary: true }, { id: 'ace:11', label: '11', primary: true }, { id: 'cancel', label: 'رجوع' }]
      : s.phase === 'ten' ? [{ id: 'ten:+', label: 'زايد 10', primary: true }, { id: 'ten:-', label: 'ناقص 10', primary: true }, { id: 'cancel', label: 'رجوع' }] : [];
  const ptsText = (x: number) => (s.points[x] > 0 ? `${s.points[x]} ${s.points[x] === 1 ? 'نقطة' : s.points[x] === 2 ? 'نقطتين' : 'نقاط'}` : 'طلع');
  const winText = () => {
    const w = s.winner ?? 0;
    if (!s.team) return `فاز ${names[w]}`;
    return `فاز ${s.seats.filter((x) => s.team![x] === s.team![w]).map((x) => names[x]).join(' و')}`;
  };
  const turnText = s.phase === 'over' ? `انتهت، ${winText()}` : s.phase === 'roundOver' || s.phase === 'bust' ? (s.bust === null && s.last ? `${names[s.last.seat]} وقف على 99، جولة جديدة` : `${names[s.bust ?? 0]} تعدى 99`)
    : s.turn === me ? (s.phase === 'ace' ? 'دورك، الإكة 1 أو 11' : s.phase === 'ten' ? 'دورك، العشرة زايد أو ناقص' : 'دورك') : `دور ${names[s.turn]}`;
  const lastText = s.last ? `${names[s.last.seat]} ${s.last.text}` : 'ما فيه شي بعد';
  return {
    game: 'n99',
    myTurn,
    prompt: myTurn ? turnText : '',
    status: s.phase === 'over' ? winText() : `المجموع ${s.total}`,
    // الفرق: رقم واحد للفريق
    ...teamScores(s.seats, s.team, names, s.points),
    seats: s.seats.map((x) => ({ seat: x, name: names[x], count: s.hands[x].length, note: s.team && s.points[x] > 0 ? '' : ptsText(x), turn: (s.phase === 'play' || choosing) && s.turn === x })),
    center: [],
    piles: [],
    board: {
      title: '',
      stock: { count: s.deck.length, can: false, text: `السحب، ${s.deck.length} ورقة` },
      discard: { card: top ? face(top) : null, count: s.pile.length, can: false, text: `آخر ورقة ${top ? cardName(top) : 'ما فيه'}` },
      // lives صفر: التطبيق يعرض النقاط (مو الأرواح)
      total: { value: s.total, dir: s.dir, lives: 0 },
      read: `المجموع ${s.total}، آخر ورقة ${top ? cardName(top) : 'ما فيه'}، الاتجاه ${dirText}`,
    },
    hand: mine.map((c) => ({ id: c.id, r: c.r, s: c.s, label: cardName(c), legal: myTurn && s.phase === 'play' })),
    select: false,
    buttons,
    reads: {
      up: turnText,
      down: s.team ? [...new Set(s.seats.map((x) => s.team![x]))].map((k) => {
        const mates = s.seats.filter((x) => s.team![x] === k);
        return `الفريق ${['الأول', 'الثاني', 'الثالث'][k]} ${ptsText(mates[0])}: ${mates.map((x) => names[x]).join(' و')}`;
      }).join('، ') : s.seats.map((x) => `${names[x]} ${ptsText(x)}`).join('، '),
      left: `المجموع ${s.total}، آخر ورقة ${top ? cardName(top) : 'ما فيه'}، الاتجاه ${dirText}`,
      right: lastText,
    },
  };
}

/** teams: 0 فردي، 2 فرق من اثنين، 3 فرق من ثلاثة. starter: مقعد صاحب الطاولة */
export function newClassic(rng: Rng, seats: number[], o: { points?: number; teams?: number; starter?: number } = {}): N99Classic {
  if (seats.length < 2 || seats.length > 6) fail('99 من 2 إلى 6 لاعبين');
  const pts = Math.min(50, Math.max(1, Math.round(o.points ?? 10)));
  const n = seats.length;
  // الفرق حسب المقاعد (مثل صفحة المقاعد): فرق الاثنين [0،3] [1،4] [2،5]، وفرق الثلاثة [0،2،4] [1،3،5]
  let team: Record<number, number> | null = null;
  if (o.teams === 2 || o.teams === 3) {
    const k = o.teams === 2 ? 3 : 2;
    team = Object.fromEntries(seats.map((x) => [x, x % k]));
    const sizes = new Map<number, number>();
    for (const x of seats) sizes.set(x % k, (sizes.get(x % k) ?? 0) + 1);
    if (sizes.size < 2 || [...sizes.values()].some((v) => v !== o.teams)) fail(o.teams === 2 ? 'كل فريق لازم يكون فيه لاعبين' : 'فرق الثلاثة لازم ستة لاعبين');
  }
  const starter = o.starter !== undefined && seats.includes(o.starter) ? o.starter : seats[0];
  const base: N99Classic = {
    mode: 'classic', seats, team, pointsStart: pts, points: Object.fromEntries(seats.map((x) => [x, pts])), hands: {}, deck: [], pile: [], total: 0, dir: 1,
    turn: starter, phase: 'play', pending: null, bust: null, starter, round: 1, last: null, winner: null,
  };
  return deal(base, rng, starter);
}

export function classicApply(s: N99Classic, seat: number, a: CardAction, rng: Rng): N99Classic {
  if (a.op === 'card') return play(s, seat, a.id, null, rng);
  if ((a.id === 'ace:1' || a.id === 'ace:11') && s.phase === 'ace') return play(s, seat, s.pending ?? -1, a.id === 'ace:11' ? 11 : 1, rng);
  if ((a.id === 'ten:+' || a.id === 'ten:-') && s.phase === 'ten') return play(s, seat, s.pending ?? -1, a.id === 'ten:-' ? -10 : 10, rng);
  if (a.id === 'cancel' && (s.phase === 'ace' || s.phase === 'ten') && s.turn === seat) return { ...s, phase: 'play', pending: null };
  return fail('حركة غير معروفة');
}

export const classicAuto = (s: N99Classic, rng: Rng): N99Classic => (s.phase === 'bust' ? afterBust(s) : s.phase === 'roundOver' ? nextRound(s, rng) : s);
