import { describe, expect, it } from 'vitest';
import { seededRng } from '../baloot/testing';
import { CARD_ENGINES } from './index';
import type { CardGameKind } from './types';
import { meldInfo, penaltyValue } from './konkan';
import { newShayeb, setReady, throwPair } from './shayeb';
import { legalCards as tarneebLegal, newTarneeb, trickWinner, bid } from './tarneeb';
import { legalCards as trixLegal, newTrix, chooseContract } from './trix';
import type { Card } from './deck';

const names = ['أ', 'ب', 'ج', 'د'];
const c = (r: Card['r'], s: Card['s'], id = Math.floor(Math.random() * 1e6)): Card => ({ id, r, s });

/** يلعب مباراة كاملة بالروبوتات: ما يطيح، وتنتهي */
function simulate(kind: CardGameKind, seats: number[], seed: number, maxSteps = 60000) {
  const eng = CARD_ENGINES[kind];
  const rng = seededRng(seed);
  let { state } = eng.newGame(rng, seats, names);
  for (let i = 0; i < maxSteps && !eng.over(state); i++) {
    const w = eng.waiting?.(state) ?? [];
    if (w.length) { state = eng.apply(state, w[0], eng.bot(state, w[0], rng)!, rng, names).state; continue; }
    const t = eng.turn(state);
    if (t === null) { state = eng.auto(state, rng, names).state; continue; }
    const a = eng.bot(state, t, rng);
    expect(a).not.toBeNull();
    state = eng.apply(state, t, a!, rng, names).state;
    // واجهة كل لاعب تنبني بدون مشاكل
    for (const x of seats) eng.ui(state, x, names);
  }
  return { over: eng.over(state), state };
}

describe('ألعاب الورق الجديدة: مباريات كاملة بالروبوتات', () => {
  for (const seed of [1, 2, 3]) {
    it(`الطرنيب ${seed}`, () => expect(simulate('tarneeb', [0, 1, 2, 3], seed).over).toBe(true));
    it(`التريكس ${seed}`, () => expect(simulate('trix', [0, 1, 2, 3], seed).over).toBe(true));
    it(`الشايب ${seed}`, () => {
      for (const seats of [[0, 2], [0, 1, 2], [0, 1, 2, 3]]) expect(simulate('shayeb', seats, seed).over).toBe(true);
    });
    it(`الكنكان ${seed}`, () => {
      // الروبوت ضعيف في الكنكان فالمباراة طويلة: نتأكد إنه يلعب بدون أخطاء ويخلّص جولات
      for (const seats of [[0, 2], [0, 1, 2], [0, 1, 2, 3]]) {
        const r = simulate('konkan', seats, seed, 20000);
        expect(r.over || (r.state as { round: number }).round >= 3).toBe(true);
      }
      // الخروج التدريجي في الفردي يطوّل المباراة (يكملون لين يبقى واحد)، وأجهزة GitHub أبطأ
    }, 30000);
  }
});

describe('الشايب', () => {
  it('49 ورقة، ويبقى شايب الهاص بس', () => {
    const s = newShayeb(seededRng(5), [0, 1, 2, 3]);
    const all = Object.values(s.hands).flat();
    expect(all).toHaveLength(49);
    expect(all.filter((x) => x.r === 'K')).toEqual([expect.objectContaining({ r: 'K', s: 'H' })]);
    expect(s.phase).toBe('pairs');
  });
  it('الأزواج ترمى باليد (نفس الرقم بس) وتنحط في الأرض، واللعب يبدأ لما الكل جاهز', () => {
    let s = newShayeb(seededRng(6), [0, 1]);
    const h = s.hands[0];
    const pair = h.flatMap((c) => h.filter((d) => d !== c && d.r === c.r).map((d) => [c, d]))[0];
    const odd = h.find((c) => c.r !== pair[0].r)!;
    expect(() => throwPair(s, 0, [pair[0].id, odd.id])).toThrow();
    s = throwPair(s, 0, pair.map((c) => c.id));
    expect(s.pile.map((c) => c.id)).toEqual(pair.map((c) => c.id));
    s = setReady(s, 0);
    expect(s.phase).toBe('pairs');
    s = setReady(s, 1);
    expect(s.phase).toBe('playing');
  });
  it('اللي يبقى معه الشايب يخسر', () => {
    for (const seed of [7, 8, 9]) {
      const { state } = simulate('shayeb', [0, 1, 2], seed);
      const st = state as { loser: number; hands: Record<number, Card[]> };
      expect(st.hands[st.loser].some((x) => x.r === 'K')).toBe(true);
    }
  });
});

describe('الطرنيب', () => {
  it('لازم تتبع النوع، والطرنيب ياكل', () => {
    const s = { ...newTarneeb(seededRng(1)), phase: 'playing' as const, trump: 'H' as const, turn: 1,
      hands: [[], [c('2', 'S', 1), c('A', 'D', 2)], [], []], trick: [{ seat: 0, card: c('5', 'S', 3) }] };
    expect(tarneebLegal(s, 1).map((x) => x.id)).toEqual([1]);
    expect(trickWinner([{ seat: 0, card: c('A', 'S') }, { seat: 1, card: c('2', 'H') }, { seat: 2, card: c('K', 'S') }, { seat: 3, card: c('3', 'D') }], 'H')).toBe(1);
  });
  it('المزايدة من 7، والكل قال بس = توزيع جديد', () => {
    let s = newTarneeb(seededRng(2));
    expect(() => bid(s, s.turn, 6, seededRng(1))).toThrow();
    const dealer = s.dealer;
    for (let k = 0; k < 4; k++) s = bid(s, s.turn, 'pass', seededRng(k));
    expect(s.dealer).toBe((dealer + 1) % 4);
    expect(s.phase).toBe('bidding');
  });
});

describe('التريكس', () => {
  it('أول مملكة لصاحب 7 الهاص، وفي شيخ الكبة الهاص مفتوح من البداية', () => {
    let s = newTrix(seededRng(3));
    expect(s.hands[s.owner].some((x) => x.r === '7' && x.s === 'H')).toBe(true);
    s = chooseContract(s, s.owner, 'king');
    if (s.phase === 'double') s = { ...s, phase: 'playing', pendingDouble: [] };
    expect(trixLegal(s, s.owner).length).toBe(s.hands[s.owner].length);
  });
  it('التركس: يبدأ بالولد', () => {
    let s = newTrix(seededRng(4));
    s = chooseContract(s, s.owner, 'trix');
    expect(trixLegal(s, s.owner).every((x) => x.r === 'J')).toBe(true);
  });
  it('مجموع النقاط في كل مملكة صفر (والدبل ينقص منه قيمة الورقة المدبلة بس)', () => {
    const { state } = simulate('trix', [0, 1, 2, 3], 9);
    const sc = (state as { scores: number[] }).scores;
    const total = sc.reduce((a, b) => a + b, 0);
    // بدون دبل صفر بالضبط. كل ورقة مدبلة تنقص المجموع بقيمتها (بنت 25، شايب الهاص 75)
    expect(total).toBeLessThanOrEqual(0);
    expect(Math.abs(total % 25)).toBe(0);
  });
});

describe('الكنكان', () => {
  it('المجموعات والسرايا والجوكر', () => {
    expect(meldInfo([c('7', 'S'), c('7', 'H'), c('7', 'D')])).toEqual({ kind: 'set', value: 21 });
    expect(meldInfo([c('7', 'S'), c('7', 'S'), c('7', 'D')])).toBeNull();
    expect(meldInfo([c('Q', 'H'), c('K', 'H'), c('A', 'H')])).toEqual({ kind: 'run', value: 31 });
    expect(meldInfo([c('A', 'H'), c('2', 'H'), c('3', 'H')])).toEqual({ kind: 'run', value: 6 });
    expect(meldInfo([c('K', 'H'), c('A', 'H'), c('2', 'H')])).toBeNull();
    expect(meldInfo([c('5', 'D'), c('JK', 'X'), c('7', 'D')])).toEqual({ kind: 'run', value: 18 });
    expect(meldInfo([c('JK', 'X'), c('JK', 'X'), c('JK', 'X')])).toBeNull();
    expect(penaltyValue(c('A', 'S'))).toBe(11);
    expect(penaltyValue(c('JK', 'X'))).toBe(25);
  });
  it('106 ورقة: 14 لكل واحد واللي يبدأ 15', () => {
    const { state } = CARD_ENGINES.konkan.newGame(seededRng(1), [0, 1, 2, 3], names);
    const s = state as { hands: Record<number, Card[]>; stock: Card[]; turn: number };
    const total = Object.values(s.hands).reduce((a, h) => a + h.length, 0) + s.stock.length;
    expect(total).toBe(106);
    expect(s.hands[s.turn]).toHaveLength(15);
  });
});

describe('الشايب: مكان الورقة المسحوبة ما ينعرف', () => {
  it('الشايب ما يكون دايماً آخر يد اللي سحبه', async () => {
    const { drawFrom } = await import('./shayeb');
    const c = (id: number, r: Card['r'], s: Card['s']): Card => ({ id, r, s });
    const KH = c(1, 'K', 'H');
    let last = 0, total = 0;
    for (let seed = 1; seed <= 200; seed++) {
      // A (0) يسحب من B (1)، وبعدها الدور على B يسحب من A
      const s = { seats: [0, 1], hands: { 0: [c(2, '7', 'C'), c(3, '2', 'D')], 1: [c(4, '5', 'S'), KH, c(5, '9', 'D')] },
        phase: 'playing' as const, ready: [], turn: 0, step: 'draw' as const, pile: [], out: [], loser: null, last: null };
      const rng = seededRng(seed);
      const idx = Math.floor(rng() * 3);
      const after = drawFrom(s, 0, idx, rng);
      const hand = after.hands[0];
      if (!hand.some((x) => x.id === KH.id)) continue;
      total++;
      if (hand[hand.length - 1].id === KH.id) last++;
    }
    expect(total).toBeGreaterThan(30);
    // قبل الإصلاح كانت 100٪؛ بعد الخلط تقريباً الثلث
    expect(last / total).toBeLessThan(0.6);
  });
});
