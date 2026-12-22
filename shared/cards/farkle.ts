// فاركل: لعبة نرد، 6 نردات، من 2 إلى 6 لاعبين.
//  • ترمي، تشيل نرد واحد على الأقل يجيب نقاط، ثم «احفظ» (تضيف نقاط الدور لمجموعك) أو «ارمِ» الباقي.
//  • رمية ما فيها نقاط = فاركل: تخسر نقاط الدور. كل النردات جابت نقاط = نرد مشتعل: ترمي الست من جديد.
//  • أول دخول: لازم أول حفظ يكون بالحد الأدنى. ثلاث فاركل ورا بعض تنقص 1000 (خيار).
//  • لما أحد يوصل الهدف، الباقين ياخذون دور أخير، والأعلى يفوز.
//  • فرق (اختياري): فرق من اثنين (فريقين أو ثلاثة، الفريق حسب المقعد: مقعد % 3). مجموع واحد للفريق
//    (محفوظ عند كل لاعب فيه)، يكفي واحد منهم يدخل، وثلاث فاركل تنحسب على أدوار الفريق كله.
import type { Rng } from './deck';
import { type CardAction, type CardEngine, type CardsUi, fail, teamScores } from './types';

export interface FarkleState {
  seats: number[];
  target: number;
  entry: number;
  three: boolean;
  /** أقل حفظ بعد الدخول (٠ = بدون حد) */
  minBank?: number;
  /** فرق: رقم فريق كل مقعد (null = فردي) */
  team?: Record<number, number> | null;
  scores: Record<number, number>;
  entered: number[];
  farkles: Record<number, number>;
  turn: number;
  /** roll: لازم يرمي، pick: يختار نرد، farkled: فاركل (ينتظر لحظة)، over */
  phase: 'roll' | 'pick' | 'farkled' | 'over';
  /** آخر رمية (النردات الباقية بس) */
  dice: number[];
  held: number[];
  /** النرد اللي انحفظ في هالدور (معروض جنب الصينية) */
  kept: number[];
  turnPts: number;
  hot: boolean;
  rolls: number;
  /** الجولة الأخيرة: مين وصل الهدف أول */
  finalBy: number | null;
  last: { seat: number; text: string } | null;
  winner: number | null;
}

const NUM = ['', 'واحد', 'اثنين', 'ثلاثة', 'أربعة', 'خمسة', 'ستة'];

/** أعلى نقاط لمجموعة نرد كلها تجيب نقاط (null = فيها نرد ما يجيب) */
export function farkleScore(dice: number[]): number | null {
  if (!dice.length) return null;
  const memo = new Map<string, number | null>();
  const go = (cnt: number[]): number | null => {
    const key = cnt.join(',');
    if (memo.has(key)) return memo.get(key)!;
    const n = cnt.reduce((a, b) => a + b, 0);
    if (n === 0) return 0;
    let best: number | null = null;
    const tryc = (pts: number, next: number[]) => {
      const r = go(next);
      if (r !== null && (best === null || pts + r > best)) best = pts + r;
    };
    if (n === 6) {
      const vals = cnt.slice(1);
      if (vals.every((c) => c === 1)) tryc(1500, cnt.map(() => 0));
      if (vals.filter((c) => c === 2).length === 3) tryc(1500, cnt.map(() => 0));
      if (vals.filter((c) => c === 3).length === 2) tryc(2500, cnt.map(() => 0));
      if (vals.includes(4) && vals.includes(2)) tryc(1500, cnt.map(() => 0));
    }
    for (let v = 1; v <= 6; v++) {
      const c = cnt[v];
      if (c >= 6) { const x = [...cnt]; x[v] -= 6; tryc(3000, x); }
      if (c >= 5) { const x = [...cnt]; x[v] -= 5; tryc(2000, x); }
      if (c >= 4) { const x = [...cnt]; x[v] -= 4; tryc(1000, x); }
      if (c >= 3) { const x = [...cnt]; x[v] -= 3; tryc(v === 1 ? 1000 : v * 100, x); }
    }
    if (cnt[1] > 0) { const x = [...cnt]; x[1] -= 1; tryc(100, x); }
    if (cnt[5] > 0) { const x = [...cnt]; x[5] -= 1; tryc(50, x); }
    memo.set(key, best);
    return best;
  };
  const cnt = [0, 0, 0, 0, 0, 0, 0];
  for (const d of dice) cnt[d]++;
  return go(cnt);
}

/** أفضل اختيار من رمية: النرد اللي يجيب أعلى نقاط (للروبوت وللقراءة) */
export function farkleBest(dice: number[]): { idx: number[]; pts: number } | null {
  let best: { idx: number[]; pts: number } | null = null;
  const n = dice.length;
  for (let m = 1; m < 1 << n; m++) {
    const idx = [...Array(n).keys()].filter((i) => m & (1 << i));
    const p = farkleScore(idx.map((i) => dice[i]));
    if (p === null) continue;
    if (!best || p > best.pts || (p === best.pts && idx.length < best.idx.length)) best = { idx, pts: p };
  }
  return best;
}
/** هل النرد هذا يقدر يكون جزء من اختيار يجيب نقاط */
function scoringMask(dice: number[]): boolean[] {
  const out = dice.map(() => false);
  const n = dice.length;
  for (let m = 1; m < 1 << n; m++) {
    const idx = [...Array(n).keys()].filter((i) => m & (1 << i));
    if (farkleScore(idx.map((i) => dice[i])) !== null) for (const i of idx) out[i] = true;
  }
  return out;
}

const roll = (n: number, rng: Rng) => Array.from({ length: n }, () => 1 + Math.floor(rng() * 6));
/** المقعد وشريكه (فردي: هو بس) */
export const farkleMates = (s: FarkleState, x: number) => (s.team ? s.seats.filter((y) => s.team![y] === s.team![x]) : [x]);
const setFor = (s: FarkleState, m: Record<number, number>, x: number, f: (v: number) => number) => {
  const out = { ...m };
  for (const y of farkleMates(s, x)) out[y] = f(m[y]);
  return out;
};
const nextSeat = (s: FarkleState, x: number) => s.seats[(s.seats.indexOf(x) + 1) % s.seats.length];

export function newFarkle(seats: number[], o: { target?: number; entry?: number; three?: boolean; minBank?: number; teams?: boolean } = {}): FarkleState {
  if (seats.length < 2 || seats.length > 6) fail('فاركل من 2 إلى 6 لاعبين');
  let team: Record<number, number> | null = null;
  if (o.teams) {
    team = Object.fromEntries(seats.map((x) => [x, x % 3]));
    const sizes = new Map<number, number>();
    for (const x of seats) sizes.set(team[x], (sizes.get(team[x]) ?? 0) + 1);
    if (sizes.size < 2 || [...sizes.values()].some((v) => v !== 2)) fail('كل فريق لازم يكون فيه لاعبين');
  }
  const target = Math.min(100000, Math.max(1000, Math.round((o.target ?? 10000) / 1000) * 1000));
  const entry = Math.min(target, Math.min(10000, Math.max(100, Math.round((o.entry ?? 500) / 100) * 100)));
  return {
    seats, team, target, entry, three: !!o.three, minBank: Math.min(1000, Math.max(0, Math.round((o.minBank ?? 0) / 100) * 100)), scores: Object.fromEntries(seats.map((x) => [x, 0])), entered: [], farkles: Object.fromEntries(seats.map((x) => [x, 0])),
    turn: seats[0], phase: 'roll', dice: [], held: [], kept: [], turnPts: 0, hot: false, rolls: 0, finalBy: null, last: null, winner: null,
  };
}

const selPts = (s: FarkleState, held: number[]) => (held.length ? farkleScore(held.map((i) => s.dice[i])) : null);

function endTurn(s: FarkleState): FarkleState {
  const n = nextSeat(s, s.turn);
  // الجولة الأخيرة: رجع الدور للي وصل الهدف = انتهت
  if (s.finalBy !== null && n === s.finalBy) {
    const winner = [...s.seats].sort((a, b) => s.scores[b] - s.scores[a])[0];
    return { ...s, phase: 'over', winner, dice: [], held: [], kept: [], turnPts: 0 };
  }
  return { ...s, turn: n, phase: 'roll', dice: [], held: [], kept: [], turnPts: 0, hot: false, rolls: 0 };
}

function doRoll(s: FarkleState, seat: number, held: number[] | null, rng: Rng): FarkleState {
  if (s.turn !== seat) fail('ليس دورك');
  let next = s;
  let count = 6;
  if (s.phase === 'pick') {
    const h = held ?? s.held;
    const p = selPts(s, h);
    if (p === null) fail('اختر نرد يجيب نقاط');
    const left = s.dice.length - h.length;
    next = { ...s, turnPts: s.turnPts + p!, kept: [...s.kept, ...h.map((i) => s.dice[i])] };
    count = left === 0 ? 6 : left;
    if (left === 0) next = { ...next, kept: [] };
  } else if (s.phase !== 'roll') fail('ما تقدر ترمي الحين');
  const dice = roll(count, rng);
  const hot = s.phase === 'pick' && count === 6;
  const rolled: FarkleState = { ...next, dice, held: [], phase: 'pick', hot, rolls: next.rolls + 1, last: { seat, text: `رمى ${count} ${count > 2 ? 'نرد' : count === 2 ? 'نردين' : 'نرد'}` } };
  if (farkleBest(dice) === null) {
    const f = rolled.farkles[seat] + 1;
    let scores = rolled.scores;
    let fk = setFor(rolled, rolled.farkles, seat, () => f);
    let text = 'فاركل!';
    if (rolled.three && f >= 3) { scores = setFor(rolled, scores, seat, (v) => v - 1000); fk = setFor(rolled, fk, seat, () => 0); text = 'فاركل للمرة الثالثة، نقص 1000'; }
    return { ...rolled, phase: 'farkled', turnPts: 0, scores, farkles: fk, last: { seat, text } };
  }
  return rolled;
}

function doBank(s: FarkleState, seat: number, held: number[] | null): FarkleState {
  if (s.turn !== seat || s.phase !== 'pick') fail('ما تقدر تحفظ الحين');
  const h = held ?? s.held;
  const p = selPts(s, h);
  if (p === null) fail('اختر نرد يجيب نقاط');
  const total = s.turnPts + p!;
  if (!s.entered.includes(seat) && total < s.entry) fail(`أول دخول لازم ${s.entry} على الأقل`);
  if (s.entered.includes(seat) && s.minBank && total < s.minBank) fail(`أقل حفظ ${s.minBank}`);
  const scores = setFor(s, s.scores, seat, (v) => v + total);
  const entered = s.entered.includes(seat) ? s.entered : [...s.entered, ...farkleMates(s, seat).filter((y) => !s.entered.includes(y))];
  const finalBy = s.finalBy === null && scores[seat] >= s.target ? seat : s.finalBy;
  const next: FarkleState = { ...s, scores, entered, finalBy, farkles: setFor(s, s.farkles, seat, () => 0), last: { seat, text: `حفظ ${total}${!s.entered.includes(seat) ? '، ودخل' : ''}` } };
  return endTurn(next);
}

function toggle(s: FarkleState, seat: number, i: number): FarkleState {
  if (s.turn !== seat || s.phase !== 'pick' || i < 0 || i >= s.dice.length) fail('ما تقدر الحين');
  const held = s.held.includes(i) ? s.held.filter((x) => x !== i) : [...s.held, i].sort((a, b) => a - b);
  return { ...s, held };
}

/** كم يجيب النرد: ١ بـ100 و٥ بـ50، وإذا هو ضمن مجموعة يقول المجموعة وقيمتها */
function dieWorth(dice: number[], i: number, scoring: boolean[]): string {
  if (!scoring[i]) return 'بدون نقاط';
  const v = dice[i];
  const c = dice.filter((x) => x === v).length;
  if (c >= 3) {
    const set = farkleScore(Array(c).fill(v)) ?? 0;
    return `${c === 3 ? 'ثلاثة' : c === 4 ? 'أربعة' : c === 5 ? 'خمسة' : 'ستة'} بـ${set}`;
  }
  if (v === 1) return '100';
  if (v === 5) return '50';
  return `ضمن ${farkleScore(dice) ?? 0}`;
}

/** إيماءة: يحدد كل النرد اللي يجيب نقاط دفعة وحدة */
function pickAll(s: FarkleState, seat: number): FarkleState {
  if (s.turn !== seat || s.phase !== 'pick') fail('ما تقدر الحين');
  let held = scoringMask(s.dice).flatMap((ok, i) => (ok ? [i] : []));
  if (!held.length) fail('ما فيه نرد يجيب نقاط');
  if (selPts(s, held) === null) held = farkleBest(s.dice)?.idx ?? [];
  return { ...s, held };
}

const parseIdx = (t: string) => (t ? t.split(',').map(Number).filter((x) => Number.isInteger(x)) : []);

// ───── الروبوت ─────
function bot(s: FarkleState, seat: number): CardAction | null {
  if (s.turn !== seat) return null;
  if (s.phase === 'roll') return { op: 'button', id: 'roll' };
  if (s.phase !== 'pick') return null;
  const b = farkleBest(s.dice);
  if (!b) return null;
  const left = s.dice.length - b.idx.length;
  const total = s.turnPts + b.pts;
  const entered = s.entered.includes(seat);
  const canBank = entered ? !s.minBank || total >= s.minBank : total >= s.entry;
  const leader = Math.max(...s.seats.filter((x) => !farkleMates(s, seat).includes(x)).map((x) => s.scores[x]));
  // الجولة الأخيرة: يكمل لين يتعدى الأعلى
  if (s.finalBy !== null && s.finalBy !== seat) return { op: 'button', id: `${canBank && left > 0 && s.scores[seat] + total > leader ? 'bank' : 'roll'}:${b.idx.join(',')}` };
  if (left === 0) return { op: 'button', id: `roll:${b.idx.join(',')}` };
  const reach = s.scores[seat] + total >= s.target;
  const want = left <= 2 ? 250 : left === 3 ? 400 : 650;
  if (canBank && (reach || total >= want)) return { op: 'button', id: `bank:${b.idx.join(',')}` };
  // ياخذ نرد واحد بس لو الاختيار كله صغير (يزيد فرصته)
  const ones = b.idx.filter((i) => s.dice[i] === 1);
  if (b.pts <= 200 && left < 3 && ones.length && b.idx.length > 1) return { op: 'button', id: `roll:${ones[0]}` };
  return { op: 'button', id: `roll:${b.idx.join(',')}` };
}

// ───── الواجهة ─────
const diceText = (d: number[]) => d.join('، ');
function comboText(dice: number[]): string {
  const b = farkleBest(dice);
  return b ? `أفضل اختيار ${diceText(b.idx.map((i) => dice[i]))} يجيب ${b.pts}` : 'ما فيها نقاط';
}

function ui(s: FarkleState, mySeat: number | null, names: string[]): CardsUi {
  const me = mySeat ?? -1;
  const myTurn = s.turn === me && (s.phase === 'roll' || s.phase === 'pick');
  const sel = s.phase === 'pick' ? selPts(s, s.held) : null;
  const total = s.turnPts + (sel ?? 0);
  const entered = s.entered.includes(s.turn);
  const buttons: CardsUi['buttons'] = [];
  const left = s.dice.length - s.held.length;
  if (myTurn && s.phase === 'roll') buttons.push({ id: 'roll', label: 'ارمِ 6 نردات', primary: true });
  if (myTurn && s.phase === 'pick') {
    const n = left === 0 ? 6 : left;
    buttons.push({ id: 'roll', label: sel === null ? 'ارمِ' : `ارمِ ${n} ${n > 2 ? 'نرد' : n === 2 ? 'نردين' : 'نرد'}${left === 0 ? '، نرد مشتعل' : ''}`, primary: true });
    const canBank = sel !== null && (entered ? !s.minBank || total >= s.minBank : total >= s.entry);
    buttons.push({ id: 'bank', label: sel === null ? 'احفظ' : canBank ? `احفظ ${total}` : entered ? `احفظ (أقل حفظ ${s.minBank})` : `احفظ (الدخول ${s.entry})` });
  }
  const scoring = s.phase === 'pick' || s.phase === 'farkled' ? scoringMask(s.dice) : [];
  const TEAM = ['الفريق الأول', 'الفريق الثاني', 'الفريق الثالث'];
  const who = (x: number) => farkleMates(s, x).map((y) => names[y]).join(' و');
  const status = s.phase === 'over' ? `فاز ${who(s.winner ?? 0)}` : `الهدف ${s.target}، الدخول ${s.entry}${s.finalBy !== null ? '. الجولة الأخيرة' : ''}`;
  const turnText = s.phase === 'over' ? `انتهت، فاز ${who(s.winner ?? 0)} بـ${s.scores[s.winner ?? 0]}`
    : s.turn === me ? (s.phase === 'roll' ? 'دورك، ارمِ النرد' : s.phase === 'farkled' ? 'فاركل' : 'دورك، اختر النرد اللي يجيب نقاط') : `دور ${names[s.turn]}`;
  const note = (x: number) => [s.team ? TEAM[s.team[x]] : '', s.finalBy !== null && farkleMates(s, s.finalBy).includes(x) ? 'وصل الهدف' : ''].filter(Boolean).join('، ');
  const lastText = s.last ? `${names[s.last.seat]} ${s.last.text}` : 'ما فيه شي بعد';
  const dieLabel = (i: number) => {
    const v = s.dice[i];
    return `${v}، ${dieWorth(s.dice, i, scoring)}${s.held.includes(i) ? '، محدد' : ''}`;
  };
  return {
    game: 'farkle',
    myTurn,
    prompt: myTurn ? turnText : '',
    status,
    // الفرق: رقم واحد للفريق
    ...teamScores(s.seats, s.team, names, s.scores),
    seats: s.seats.map((x) => ({ seat: x, name: names[x], count: 0, note: note(x), turn: s.phase !== 'over' && s.turn === x })),
    center: [],
    piles: [],
    board: {
      title: '',
      dice: {
        seat: s.turn, name: names[s.turn], values: s.dice, held: s.dice.map((_, i) => s.held.includes(i)), scoring,
        kept: s.kept, turnPts: s.turnPts, sel: sel ?? 0, can: myTurn && s.phase === 'pick', farkle: s.phase === 'farkled', hot: s.hot && s.phase === 'pick',
        rolls: s.rolls, labels: s.dice.map((_, i) => dieLabel(i)),
      },
      read: s.phase === 'pick' || s.phase === 'farkled' ? `نرد ${names[s.turn]}: ${diceText(s.dice)}. ${s.phase === 'farkled' ? 'فاركل' : comboText(s.dice)}` : `دور ${names[s.turn]}، ما رمى بعد`,
    },
    hand: [],
    select: false,
    buttons,
    reads: {
      up: turnText,
      down: `${(s.team ? s.seats.filter((x) => farkleMates(s, x)[0] === x).map((x) => `${TEAM[s.team![x]]}، ${who(x)} ${s.scores[x]}`) : s.seats.map((x) => `${names[x]} ${s.scores[x]}${s.finalBy === x ? '، وصل الهدف' : ''}`)).join('، ')}. الهدف ${s.target}${s.finalBy !== null ? '، بدت الجولة الأخيرة' : ''}`,
      left: s.dice.length ? `آخر رمية ${diceText(s.dice)}. ${s.phase === 'farkled' ? 'فاركل' : comboText(s.dice)}` : 'ما فيه رمية بعد',
      right: s.phase === 'pick' || s.phase === 'roll'
        ? `نقاط الدور ${total}${sel !== null ? `، منها المحدد ${sel}` : ''}، باقي ${s.phase === 'roll' ? 6 : left === 0 ? 6 : left} نرد. ${lastText}`
        : lastText,
    },
  };
}

function events(b: FarkleState, a: FarkleState, names: string[]): string[] {
  const out: string[] = [];
  if (a.last && a.last !== b.last) {
    const nm = names[a.last.seat];
    if (a.last.text.startsWith('رمى')) {
      out.push(`${nm} ${a.last.text}: ${diceText(a.dice)}${a.phase === 'farkled' ? '' : `. ${comboText(a.dice)}`}`);
      if (a.hot) out.push('نرد مشتعل');
      if (a.phase === 'farkled') out.push(`فاركل! ${nm} خسر نقاط الدور`);
    } else out.push(`${nm} ${a.last.text}`);
    if (a.phase === 'farkled' && b.phase !== 'farkled' && a.last.text.includes('الثالثة')) out.push(`${nm} فاركل ثلاث مرات ونقص 1000`);
  }
  if (a.finalBy !== null && b.finalBy === null) out.push(`${farkleMates(a, a.finalBy).map((y) => names[y]).join(' و')} وصل الهدف، الجولة الأخيرة`);
  if (a.phase === 'over' && b.phase !== 'over' && a.winner !== null) out.push(`انتهت المباراة، فاز ${farkleMates(a, a.winner).map((y) => names[y]).join(' و')} بـ${a.scores[a.winner]}`);
  else if (a.turn !== b.turn && a.phase !== 'over') out.push(`دور ${names[a.turn]}`);
  return out;
}

export const farkleEngine: CardEngine<FarkleState> = {
  kind: 'farkle',
  counts: [2, 3, 4, 5, 6],
  newGame(_rng, seats, names, opts) {
    const s = newFarkle(seats, { target: typeof opts?.target === 'number' ? opts.target : undefined, entry: typeof opts?.entry === 'number' ? opts.entry : undefined, three: opts?.three === true, teams: opts?.teams === true, minBank: typeof opts?.minBank === 'number' ? opts.minBank : undefined });
    return { state: s, events: [`بدأت فاركل بين ${seats.length} لاعبين، الهدف ${s.target} والدخول ${s.entry}. يبدأ ${names[s.turn]}`] };
  },
  apply(s, seat, a, rng, names) {
    let after: FarkleState;
    if (a.op !== 'button') return fail('حركة غير معروفة');
    const [id, arg] = a.id.split(':');
    if (id === 'die') after = toggle(s, seat, Number(arg));
    else if (id === 'roll') after = doRoll(s, seat, arg !== undefined ? parseIdx(arg) : null, rng);
    else if (id === 'bank') after = doBank(s, seat, arg !== undefined ? parseIdx(arg) : null);
    else if (id === 'all') {
      after = pickAll(s, seat);
      const pts = selPts(after, after.held) ?? 0;
      return { state: after, events: [`${names[seat]} حدد ${after.held.map((i) => after.dice[i]).join(' و ')}، ${pts}`] };
    }
    else return fail('حركة غير معروفة');
    return { state: after, events: events(s, after, names) };
  },
  bot: (s, seat) => bot(s, seat),
  turn: (s) => (s.phase === 'roll' || s.phase === 'pick' ? s.turn : null),
  autoDelay: (s) => (s.phase === 'farkled' ? 2600 : null),
  auto(s, _rng, names) {
    if (s.phase !== 'farkled') return { state: s, events: [] };
    const after = endTurn(s);
    return { state: after, events: events(s, after, names) };
  },
  over: (s) => s.phase === 'over',
  ui,
  summary: (s, names) => s.seats.filter((x) => farkleMates(s, x)[0] === x).map((x) => `${farkleMates(s, x).map((y) => names[y]).join(' و')} ${s.scores[x]}`).join('، '),
};
