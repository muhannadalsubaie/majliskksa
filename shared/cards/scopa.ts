// سكوبا بنوعيها: 40 ورقة (بدون 8 و9 و10)، القيم: الأكة 1، من 2 إلى 7، الولد 8، البنت 9، الشايب 10.
//  • سكوبا: تاكل ورقة بنفس القيمة أو مجموعة مجموعها قيمة ورقتك (المفردة أولى).
//  • الإسبانية: مجموع ورقتك مع اللي تاكله = 15، وإذا تقدر تاكل لازم تاكل.
//  • تنظيف الأرض = سكوبا (نقطة). آخر الصكة: الباقي لآخر واحد أكل.
import { type Card, type Rng, type Suit, cardName, makeDeck, shuffle, sortHand, SUITS } from './deck';
import { type CardAction, type CardEngine, type CardsUi, face, fail } from './types';

export interface ScopaState {
  spanish: boolean;
  doubles: boolean;
  seats: number[];
  teams: boolean;
  target: number;
  hands: Record<number, Card[]>;
  deck: Card[];
  ground: Card[];
  /** المأكول لكل جهة (فرق: الجهة رقم الفريق، فردي: ترتيب المقعد) */
  taken: Card[][];
  scopas: number[];
  lastTaker: number | null;
  turn: number;
  dealer: number;
  /** play، choose: يختار وش ياخذ، dealOver، over */
  phase: 'play' | 'choose' | 'dealOver' | 'over';
  choose: { card: number; options: number[][] } | null;
  scores: number[];
  deal: number;
  last: { seat: number; text: string; cards?: Card[]; scopa?: boolean } | null;
  lastDeal: { lines: string[]; pts: number[] } | null;
  winner: number | null;
}

export const scopaValue = (c: Card) => (c.r === 'A' ? 1 : c.r === 'J' ? 8 : c.r === 'Q' ? 9 : c.r === 'K' ? 10 : Number(c.r));
const PRIMIERA: Record<number, number> = { 7: 21, 6: 18, 1: 16, 5: 15, 4: 14, 3: 13, 2: 12, 8: 10, 9: 10, 10: 10 };
const isSette = (c: Card) => c.r === '7' && c.s === 'D';

const sideOf = (s: ScopaState, seat: number) => (s.teams ? s.seats.indexOf(seat) % 2 : s.seats.indexOf(seat));
const sides = (s: ScopaState) => (s.teams ? 2 : s.seats.length);
const sideName = (s: ScopaState, k: number, names: string[]) => (s.teams ? `${names[s.seats[k]]} و${names[s.seats[k + 2]]}` : names[s.seats[k]]);

/** كل المجموعات اللي ورقة تاكلها (أرقام أماكنها على الأرض) */
export function captures(s: Pick<ScopaState, 'spanish' | 'ground'>, c: Card): number[][] {
  const g = s.ground;
  const v = scopaValue(c);
  const want = s.spanish ? 15 - v : v;
  if (want <= 0) return [];
  if (!s.spanish) {
    const singles = g.map((x, i) => (scopaValue(x) === v ? [i] : null)).filter((x): x is number[] => !!x);
    if (singles.length) return singles;
  }
  const out: number[][] = [];
  const n = g.length;
  for (let m = 1; m < 1 << n; m++) {
    const idx = [...Array(n).keys()].filter((i) => m & (1 << i));
    if (!s.spanish && idx.length < 2) continue;
    if (idx.reduce((a, i) => a + scopaValue(g[i]), 0) === want) out.push(idx);
  }
  return out;
}

function dealRound(s: ScopaState): ScopaState {
  let deck = s.deck;
  const hands: Record<number, Card[]> = {};
  const order = [...s.seats.slice(s.seats.indexOf(s.dealer) + 1), ...s.seats.slice(0, s.seats.indexOf(s.dealer) + 1)];
  for (const x of order) { hands[x] = deck.slice(0, 3); deck = deck.slice(3); }
  return { ...s, hands, deck };
}

function newDeal(s: ScopaState, rng: Rng): ScopaState {
  const deck = shuffle(makeDeck(1, 0, (r) => r === '8' || r === '9' || r === '10'), rng);
  let next: ScopaState = {
    ...s, deck: deck.slice(4), ground: deck.slice(0, 4), taken: Array.from({ length: sides(s) }, () => []), scopas: Array(sides(s)).fill(0),
    lastTaker: null, phase: 'play', choose: null, last: null, lastDeal: null,
    turn: s.seats[(s.seats.indexOf(s.dealer) + 1) % s.seats.length],
  };
  next = dealRound(next);
  // حظ الموزع (الإسبانية): الأرض 15 = سكوبا، 30 = سكوبتين
  if (s.spanish) {
    const sum = next.ground.reduce((a, c) => a + scopaValue(c), 0);
    if (sum === 15 || sum === 30) {
      const k = sideOf(next, s.dealer);
      const taken = next.taken.map((t, i) => (i === k ? [...t, ...next.ground] : t));
      const scopas = next.scopas.map((x, i) => (i === k ? x + (sum === 30 ? 2 : 1) : x));
      next = { ...next, taken, scopas, ground: [], lastTaker: s.dealer, last: { seat: s.dealer, text: sum === 30 ? 'حظ الموزع: الأرض 30، سكوبتين' : 'حظ الموزع: الأرض 15، سكوبا', scopa: true } };
    }
  }
  return next;
}

export function newScopa(rng: Rng, seats: number[], o: { spanish?: boolean; teams?: boolean; target?: number; doubles?: boolean } = {}): ScopaState {
  if (seats.length < 2 || seats.length > 4) fail('سكوبا من 2 إلى 4 لاعبين');
  const spanish = !!o.spanish;
  const teams = !!o.teams && seats.length === 4;
  const target = Math.min(51, Math.max(11, Math.round(o.target ?? (spanish ? 21 : 11))));
  const n = teams ? 2 : seats.length;
  const base: ScopaState = {
    spanish, doubles: spanish && !!o.doubles, seats, teams, target, hands: {}, deck: [], ground: [], taken: [], scopas: [], lastTaker: null,
    turn: seats[0], dealer: seats[seats.length - 1], phase: 'play', choose: null, scores: Array(n).fill(0), deal: 1, last: null, lastDeal: null, winner: null,
  };
  return newDeal(base, rng);
}

const handsEmpty = (s: ScopaState) => s.seats.every((x) => s.hands[x].length === 0);

function doPlay(s: ScopaState, seat: number, id: number, opt: number | null): ScopaState {
  if (s.turn !== seat || (s.phase !== 'play' && s.phase !== 'choose')) fail('ليس دورك');
  if (s.phase === 'choose' && s.choose?.card !== id) fail('اختر وش تاكل');
  const c = s.hands[seat].find((x) => x.id === id);
  if (!c) fail('الورقة مو معك');
  const card = c!;
  const opts = captures(s, card);
  if (opts.length > 1 && opt === null) return { ...s, phase: 'choose', choose: { card: id, options: opts } };
  const pick = opts.length ? opts[opt ?? 0] : null;
  if (opts.length && !pick) fail('اختيار غلط');
  const hands = { ...s.hands, [seat]: s.hands[seat].filter((x) => x.id !== id) };
  let next: ScopaState = { ...s, hands, phase: 'play', choose: null };
  if (pick) {
    const got = pick.map((i) => s.ground[i]);
    const ground = s.ground.filter((_, i) => !pick.includes(i));
    const k = sideOf(s, seat);
    const lastPlay = handsEmpty(next) && next.deck.length === 0;
    const scopa = ground.length === 0 && !(lastPlay && !s.spanish);
    next = {
      ...next, ground, lastTaker: seat,
      taken: next.taken.map((t, i) => (i === k ? [...t, card, ...got] : t)),
      scopas: next.scopas.map((x, i) => (i === k && scopa ? x + 1 : x)),
      last: { seat, text: `أكل ${got.map(cardName).join(' و')} بـ${cardName(card)}${scopa ? '، سكوبا!' : ''}`, cards: [card, ...got], scopa },
    };
  } else {
    next = { ...next, ground: [...s.ground, card], last: { seat, text: `نزّل ${cardName(card)} على الأرض`, cards: [card] } };
  }
  next = { ...next, turn: s.seats[(s.seats.indexOf(seat) + 1) % s.seats.length] };
  if (handsEmpty(next)) {
    if (next.deck.length) next = dealRound(next);
    else next = endDeal(next);
  }
  return next;
}

/** حساب آخر الصكة */
function endDeal(s0: ScopaState): ScopaState {
  let s = s0;
  if (s.ground.length && s.lastTaker !== null) {
    const k = sideOf(s, s.lastTaker);
    s = { ...s, taken: s.taken.map((t, i) => (i === k ? [...t, ...s.ground] : t)), ground: [] };
  }
  const n = sides(s);
  const pts = Array(n).fill(0);
  const lines: string[] = [];
  const most = (f: (k: number) => number, label: string, award = 1) => {
    const v = [...Array(n).keys()].map(f);
    const top = Math.max(...v);
    const who = v.map((x, i) => (x === top ? i : -1)).filter((i) => i >= 0);
    if (who.length === 1) { pts[who[0]] += award; lines.push(`${label}:${who[0]}`); return who[0]; }
    return -1;
  };
  const cards = (k: number) => s.taken[k].length;
  const diamonds = (k: number) => s.taken[k].filter((c) => c.s === 'D').length;
  const sette = s.taken.findIndex((t) => t.some(isSette));
  if (!s.spanish) {
    most(cards, 'أكثر أوراق');
    most(diamonds, 'أكثر ديمن');
    if (sette >= 0) { pts[sette] += 1; lines.push(`سبعة الديمن:${sette}`); }
    const prim = (k: number) => {
      const best = SUITS.map((su: Suit) => Math.max(0, ...s.taken[k].filter((c) => c.s === su).map((c) => PRIMIERA[scopaValue(c)])));
      return best.every((x) => x > 0) ? best.reduce((a, b) => a + b, 0) : 0;
    };
    if (Math.max(...[...Array(n).keys()].map(prim)) > 0) most(prim, 'البريمييرا');
  } else {
    // الأوراق: 2 لو أكثر من 30 والباقين أقل من 10 (المضاعفات)
    const c = [...Array(n).keys()].map(cards);
    const big = s.doubles ? c.findIndex((x, i) => x > 30 && c.every((y, j) => j === i || y < 10)) : -1;
    if (big >= 0) { pts[big] += 2; lines.push(`الأوراق مضاعفة:${big}`); } else most(cards, 'الأوراق');
    const allD = s.doubles ? [...Array(n).keys()].find((k) => diamonds(k) === 10) : undefined;
    if (allD !== undefined) { pts[allD] += 2; lines.push(`الديمن كله:${allD}`); } else most(diamonds, 'الديمن');
    const sevens = (k: number) => s.taken[k].filter((c) => c.r === '7').length;
    const all7 = s.doubles ? [...Array(n).keys()].find((k) => sevens(k) === 4) : undefined;
    if (all7 !== undefined) { pts[all7] += 3; lines.push(`السبعات الأربع:${all7}`); } else {
      if (sette >= 0) { pts[sette] += 1; lines.push(`سبعة الديمن:${sette}`); }
      // السبعات: الأكثر سبعات، والتعادل بالستات ثم الأكات…
      const order = [7, 6, 1, 5, 4, 3, 2];
      const key = (k: number) => order.map((v) => s.taken[k].filter((c) => scopaValue(c) === v).length);
      const keys = [...Array(n).keys()].map(key);
      let cand = [...Array(n).keys()];
      for (let i = 0; i < order.length && cand.length > 1; i++) {
        const top = Math.max(...cand.map((k) => keys[k][i]));
        cand = cand.filter((k) => keys[k][i] === top);
      }
      if (cand.length === 1) { pts[cand[0]] += 1; lines.push(`السبعات:${cand[0]}`); }
    }
  }
  for (let k = 0; k < n; k++) if (s.scopas[k]) { pts[k] += s.scopas[k]; lines.push(`سكوبا ×${s.scopas[k]}:${k}`); }
  const scores = s.scores.map((x, k) => x + pts[k]);
  const top = Math.max(...scores);
  const leaders = scores.map((x, k) => (x === top ? k : -1)).filter((k) => k >= 0);
  const over = top >= s.target && leaders.length === 1;
  return { ...s, scores, phase: over ? 'over' : 'dealOver', winner: over ? leaders[0] : null, lastDeal: { lines, pts }, choose: null };
}

function nextDeal(s: ScopaState, rng: Rng): ScopaState {
  const dealer = s.seats[(s.seats.indexOf(s.dealer) + 1) % s.seats.length];
  return newDeal({ ...s, dealer, deal: s.deal + 1 }, rng);
}

// ───── الروبوت ─────
function capValue(s: ScopaState, card: Card, got: Card[], clears: boolean): number {
  const all = [card, ...got];
  return all.length * 2 + all.filter((c) => c.s === 'D').length * 2 + all.filter((c) => c.r === '7').length * 4 + (all.some(isSette) ? 25 : 0) + (clears ? 40 : 0);
}
function bot(s: ScopaState, seat: number): CardAction | null {
  if (s.turn !== seat) return null;
  if (s.phase === 'choose' && s.choose) {
    const c = s.hands[seat].find((x) => x.id === s.choose!.card)!;
    let best = 0, bv = -1;
    s.choose.options.forEach((o, i) => { const v = capValue(s, c, o.map((k) => s.ground[k]), o.length === s.ground.length); if (v > bv) { bv = v; best = i; } });
    return { op: 'button', id: `cap:${best}` };
  }
  if (s.phase !== 'play') return null;
  let best: { id: number; v: number; opt: number } | null = null;
  for (const c of s.hands[seat]) {
    const opts = captures(s, c);
    if (opts.length) {
      opts.forEach((o, i) => {
        const v = 100 + capValue(s, c, o.map((k) => s.ground[k]), o.length === s.ground.length);
        if (!best || v > best.v) best = { id: c.id, v, opt: i };
      });
    } else if (!s.spanish || !s.hands[seat].some((x) => captures(s, x).length)) {
      // ينزّل الورقة الأقل قيمة (ويتجنب السبعات والديمن)
      const v = 50 - (c.r === '7' ? 20 : 0) - (c.s === 'D' ? 5 : 0) - (isSette(c) ? 40 : 0) - scopaValue(c);
      if (!best || v > best.v) best = { id: c.id, v, opt: -1 };
    }
  }
  if (!best) return null;
  const b = best as { id: number; v: number; opt: number };
  return { op: 'card', id: b.id };
}

// ───── الواجهة ─────
function tipFor(s: ScopaState, c: Card): string {
  const opts = captures(s, c);
  if (!opts.length) return 'تنزل على الأرض';
  if (opts.length > 1) return `${opts.length} طرق للأكل`;
  const got = opts[0].map((i) => s.ground[i]);
  return `تاكل ${got.map(cardName).join(' و')}${got.length === s.ground.length ? '، سكوبا' : ''}`;
}

function ui(s: ScopaState, mySeat: number | null, names: string[]): CardsUi {
  const me = mySeat ?? -1;
  const myTurn = (s.phase === 'play' || s.phase === 'choose') && s.turn === me;
  const mine = me >= 0 ? sortHand(s.hands[me] ?? []) : [];
  const mustTake = s.spanish && myTurn && mine.some((c) => captures(s, c).length > 0);
  const n = sides(s);
  const groundSum = s.ground.reduce((a, c) => a + scopaValue(c), 0);
  const buttons: CardsUi['buttons'] = [];
  if (myTurn && s.phase === 'choose' && s.choose) {
    s.choose.options.forEach((o, i) => buttons.push({ id: `cap:${i}`, label: o.map((k) => cardName(s.ground[k])).join(' + '), primary: true }));
    buttons.push({ id: 'cancel', label: 'رجوع' });
  }
  const sideText = (k: number) => {
    const t = s.taken[k] ?? [];
    const d = t.filter((c) => c.s === 'D').length;
    const sv = s.spanish ? `، ${t.filter((c) => c.r === '7').length} سبعات` : t.some(isSette) ? '، معه سبعة الديمن' : '';
    return `${t.length} ورقة، ${d} ديمن${sv}${s.scopas[k] ? `، ${s.scopas[k]} سكوبا` : ''}`;
  };
  const turnText = s.phase === 'over' ? `انتهت، فاز ${sideName(s, s.winner ?? 0, names)}` : s.phase === 'dealOver' ? 'انتهت الصكة'
    : s.turn === me ? (s.phase === 'choose' ? 'دورك، اختر وش تاكل' : mustTake ? 'دورك، لازم تاكل' : 'دورك') : `دور ${names[s.turn]}`;
  const lastText = s.last ? `${names[s.last.seat]} ${s.last.text}` : 'ما فيه شي بعد';
  const deal = s.lastDeal;
  const dealText = deal ? deal.lines.map((l) => { const [a, k] = l.split(':'); return `${a} ${sideName(s, Number(k), names)}`; }).join('، ') : '';
  const groundText = s.ground.length ? s.ground.map((c) => `${cardName(c)} (${scopaValue(c)})`).join('، ') : 'الأرض فاضية';
  return {
    game: 'scopa',
    myTurn,
    prompt: myTurn ? turnText : '',
    status: s.phase === 'over' ? `فاز ${sideName(s, s.winner ?? 0, names)}` : `${s.spanish ? 'سكوبا الإسبانية' : 'سكوبا'}، الهدف ${s.target}`,
    scores: [...Array(n).keys()].map((k) => ({ name: sideName(s, k, names), value: s.scores[k] })),
    seats: s.seats.map((x) => ({ seat: x, name: names[x], count: s.hands[x].length, note: s.teams ? '' : `${s.taken[sideOf(s, x)]?.length ?? 0} ورقة${s.scopas[sideOf(s, x)] ? `، ${s.scopas[sideOf(s, x)]} سكوبا` : ''}`, turn: (s.phase === 'play' || s.phase === 'choose') && s.turn === x })),
    center: [],
    piles: [],
    board: {
      title: '',
      ground: s.ground.map(face),
      groundSel: s.phase === 'choose' && s.choose && myTurn ? s.choose.options.flat().map((i) => s.ground[i].id) : [],
      stock: { count: s.deck.length, can: false, text: `الدك ${s.deck.length} ورقة` },
      taken: [...Array(n).keys()].map((k) => ({ name: sideName(s, k, names), count: s.taken[k]?.length ?? 0, scopas: s.scopas[k] ?? 0, text: sideText(k) })),
      lastCap: s.last?.cards && s.last.text.startsWith('أكل') ? { seat: s.last.seat, scopa: !!s.last.scopa } : undefined,
      read: `${groundText}${s.spanish && s.ground.length ? `، المجموع ${groundSum}` : ''}`,
    },
    hand: mine.map((c) => {
      const tip = tipFor(s, c);
      const legal = myTurn && s.phase === 'play' && (!mustTake || captures(s, c).length > 0);
      return { id: c.id, r: c.r, s: c.s, label: `${cardName(c)}، ${tip}`, legal, tip };
    }),
    select: false,
    buttons,
    reads: {
      up: turnText,
      down: `${[...Array(n).keys()].map((k) => `${sideName(s, k, names)} ${s.scores[k]}، ${sideText(k)}`).join('. ')}`,
      left: `${groundText}${s.spanish && s.ground.length ? `، المجموع ${groundSum}` : ''}`,
      right: `${s.phase === 'dealOver' || s.phase === 'over' ? `حساب الصكة: ${dealText || 'ما أحد أخذ شي'}` : lastText}. باقي في الدك ${s.deck.length}`,
    },
  };
}

function events(b: ScopaState, a: ScopaState, names: string[]): string[] {
  const out: string[] = [];
  if (a.last && a.last !== b.last) out.push(`${names[a.last.seat]} ${a.last.text}`);
  if (a.phase === 'play' && b.phase === 'play' && a.deal === b.deal && b.seats.every((x) => b.hands[x].length <= 1) && a.seats.some((x) => a.hands[x].length === 3)) out.push(`توزيع جديد، باقي في الدك ${a.deck.length}`);
  if ((a.phase === 'dealOver' || a.phase === 'over') && b.phase !== a.phase && a.lastDeal) {
    out.push(`انتهت الصكة. ${a.lastDeal.lines.map((l) => { const [x, k] = l.split(':'); return `${x} ${sideName(a, Number(k), names)}`; }).join('، ')}`);
  }
  if (a.phase === 'over' && b.phase !== 'over' && a.winner !== null) out.push(`انتهت المباراة، فاز ${sideName(a, a.winner, names)}`);
  else if (a.deal !== b.deal) out.push(`صكة جديدة، يبدأ ${names[a.turn]}`);
  else if ((a.phase === 'play') && a.turn !== b.turn) out.push(`دور ${names[a.turn]}`);
  return out;
}

export const scopaEngine: CardEngine<ScopaState> = {
  kind: 'scopa',
  counts: [2, 3, 4],
  newGame(rng, seats, names, opts) {
    const s = newScopa(rng, seats, { spanish: opts?.spanish === true, teams: opts?.teams === true, target: typeof opts?.target === 'number' ? opts.target : undefined, doubles: opts?.doubles === true });
    const ev = [`بدأت ${s.spanish ? 'سكوبا الإسبانية' : 'سكوبا'}${s.teams ? ' فرق' : ''}، الهدف ${s.target}. على الأرض ${s.ground.length ? s.ground.map(cardName).join('، ') : 'ما فيه'}. يبدأ ${names[s.turn]}`];
    if (s.last) ev.push(`${names[s.last.seat]} ${s.last.text}`);
    return { state: s, events: ev };
  },
  apply(s, seat, a, _rng, names) {
    let after: ScopaState;
    if (a.op === 'card') after = doPlay(s, seat, a.id, null);
    else if (a.id.startsWith('cap:') && s.phase === 'choose' && s.choose) after = doPlay(s, seat, s.choose.card, Number(a.id.slice(4)));
    else if (a.id === 'cancel' && s.phase === 'choose' && s.turn === seat) after = { ...s, phase: 'play', choose: null };
    else return fail('حركة غير معروفة');
    if (a.op === 'card' && s.spanish) {
      const c = s.hands[seat]?.find((x) => x.id === a.id);
      if (c && !captures(s, c).length && s.hands[seat].some((x) => captures(s, x).length)) fail('لازم تاكل');
    }
    return { state: after, events: events(s, after, names) };
  },
  bot: (s, seat) => bot(s, seat),
  turn: (s) => (s.phase === 'play' || s.phase === 'choose' ? s.turn : null),
  autoDelay: (s) => (s.phase === 'dealOver' ? 7000 : null),
  auto(s, rng, names) {
    if (s.phase !== 'dealOver') return { state: s, events: [] };
    const after = nextDeal(s, rng);
    const ev = events(s, after, names);
    ev.push(`على الأرض ${after.ground.length ? after.ground.map(cardName).join('، ') : 'ما فيه'}`);
    return { state: after, events: ev };
  },
  over: (s) => s.phase === 'over',
  ui,
  summary: (s, names) => s.scores.map((x, k) => `${sideName(s, k, names)} ${x}`).join('، '),
};
