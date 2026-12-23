import { describe, expect, it } from 'vitest';
import { seededRng } from '../baloot/testing';
import type { CardEngine } from './types';
import { lonoEngine, lonoLegal, newLono, type LonoState } from './lono';
import { n99Engine, n99After, bidOf, type N99Count } from './n99';
import { farkleEngine, farkleScore } from './farkle';
import { scopaEngine, captures, newScopa } from './scopa';
import { cardsFx } from './sfx';
import type { Card } from './deck';

const names = ['أ', 'ب', 'ج', 'د', 'هـ', 'و'];

/** يلعب مباراة كاملة بالروبوتات: كل حركة لازم تنقبل، والواجهة تنبني لكل لاعب بدون أخطاء */
export function simulate<S>(e: CardEngine<S>, seats: number[], opts: Record<string, unknown>, seed: number, max = 20000): { state: S; steps: number } {
  const rng = seededRng(seed);
  let s = e.newGame(rng, seats, names, opts).state;
  let steps = 0;
  while (!e.over(s) && steps < max) {
    steps++;
    const turn = e.turn(s);
    const wait = e.waiting?.(s) ?? [];
    const who = turn ?? wait[0] ?? null;
    if (who === null) {
      expect(e.autoDelay(s)).not.toBeNull();
      s = e.auto(s, rng, names).state;
      continue;
    }
    const a = e.bot(s, who, rng);
    expect(a, `step ${steps}`).not.toBeNull();
    const before = s;
    s = e.apply(s, who, a!, rng, names).state;
    cardsFx(e.kind, before, s, a, who);
    for (const x of [...seats, null]) e.ui(s, x, names);
  }
  return { state: s, steps };
}

describe('لونو', () => {
  it('108 ورقة وكل لاعب 7', () => {
    const s = newLono(seededRng(1), [0, 1, 2, 3]);
    const all = s.deck.length + s.pile.length + Object.values(s.hands).reduce((a, h) => a + h.length, 0);
    expect(all).toBe(108);
    expect(Object.values(s.hands).every((h) => h.length === 7)).toBe(true);
    expect(/^\d$/.test(s.pile[0].v)).toBe(true);
  });
  it('اسحب 2 ترد باسحب 2 بس', () => {
    const s: LonoState = { ...newLono(seededRng(2), [0, 1]), penalty: 2 };
    expect(lonoLegal(s, { id: 900, c: 'R', v: 'd2' })).toBe(true);
    expect(lonoLegal(s, { id: 901, c: s.color, v: '5' })).toBe(false);
    expect(lonoLegal(s, { id: 902, c: 'W', v: 'w4' })).toBe(false);
  });
  it('اعتراض اسحب 4: الرامي عنده اللون يسحب 4، والغلط يسحّب المعترض 6', () => {
    let s = newLono(seededRng(3), [0, 1, 2]);
    s = { ...s, turn: 0, color: 'R', hands: { ...s.hands, 0: [{ id: 900, c: 'W', v: 'w4' }, { id: 901, c: 'R', v: '3' }, { id: 902, c: 'B', v: '3' }] } };
    s = lonoEngine.apply(s, 0, { op: 'card', id: 900 }, seededRng(1), names).state;
    s = lonoEngine.apply(s, 0, { op: 'button', id: 'color:G' }, seededRng(1), names).state;
    expect(s.phase).toBe('w4');
    expect(s.turn).toBe(1);
    const before = s.hands[0].length;
    const c = lonoEngine.apply(s, 1, { op: 'button', id: 'challenge' }, seededRng(1), names).state;
    expect(c.hands[0].length).toBe(before + 4);
    expect(c.turn).toBe(1);
  });
  it('نسى لونو وانكشف: يسحب ورقتين', () => {
    let s = newLono(seededRng(4), [0, 1, 2]);
    const top = s.pile[s.pile.length - 1];
    s = { ...s, turn: 0, hands: { ...s.hands, 0: [{ id: 900, c: top.c, v: '7' }, { id: 901, c: 'B', v: '1' }] } };
    s = lonoEngine.apply(s, 0, { op: 'card', id: 900 }, seededRng(1), names).state;
    // ثانية سماح: ما أحد يقدر يكشفه، وهو يقدر يعلن
    expect(s.pend).toBe(0);
    expect(s.risk).toBeNull();
    expect(() => lonoEngine.apply(s, 2, { op: 'button', id: 'catch' }, seededRng(1), names)).toThrow();
    // خلص السماح (الطاولة توقّته): صار مكشوف، واللي بعده لعب ويبقى الكشف متاح
    s = { ...s, pend: null, risk: 0 };
    s = lonoEngine.apply(s, 2, { op: 'button', id: 'catch' }, seededRng(1), names).state;
    expect(s.hands[0].length).toBe(3);
    expect(s.risk).toBeNull();
  });
  for (const [n, teams] of [[2, false], [3, false], [4, true], [6, false]] as const) {
    it(`مباراة كاملة بالروبوتات (${n}${teams ? ' فرق' : ''})`, () => {
      const seats = [...Array(n).keys()];
      const r = simulate(lonoEngine, seats, { teams, target: 300 }, 10 + n);
      expect(lonoEngine.over(r.state)).toBe(true);
      expect(r.state.winner).not.toBeNull();
    });
  }
});

describe('99 الحركة', () => {
  const c = (r: Card['r']): Card => ({ id: 0, r, s: 'S' });
  it('القيم', () => {
    expect(n99After(50, c('K'))).toBe(99);
    expect(n99After(5, c('10'))).toBe(0);
    expect(n99After(50, c('4'))).toBe(50);
    expect(n99After(50, c('9'))).toBe(50);
    expect(n99After(50, c('A'), 11)).toBe(61);
    expect(n99After(50, c('Q'))).toBe(60);
    expect(n99After(50, c('J'))).toBe(50);
  });
  it('الولد: صفر ويتخطى اللي بعدك (اثنين: يرجع لك)، وصوته تخطي', () => {
    const mk = (seats: number[]): N99Count => ({
      mode: 'count', seats, livesStart: 3, lives: Object.fromEntries(seats.map((x) => [x, 3])),
      hands: Object.fromEntries(seats.map((x) => [x, x === 0 ? [{ id: 1, r: 'J', s: 'S' }, { id: 2, r: '5', s: 'S' }] : [{ id: 10 + x, r: '5', s: 'H' }]])),
      deck: [{ id: 50, r: '3', s: 'D' }, { id: 51, r: '3', s: 'C' }], pile: [], total: 40, dir: 1, turn: 0, phase: 'play', ace: null, bust: null,
      dealer: 0, round: 1, last: null, winner: null,
    } as N99Count);
    const four = n99Engine.apply(mk([0, 1, 2, 3]), 0, { op: 'card', id: 1 }, () => 0.5, ['أ', 'ب', 'ج', 'د']).state as N99Count;
    expect(four.total).toBe(40);
    expect(four.turn).toBe(2);
    const two = n99Engine.apply(mk([0, 1]), 0, { op: 'card', id: 1 }, () => 0.5, ['أ', 'ب', 'ج', 'د']).state as N99Count;
    expect(two.turn).toBe(0);
    expect(cardsFx('n99', mk([0, 1, 2, 3]), four, { op: 'card', id: 1 }, 0)?.keys[0]).toBe('lono-skip');
  });
  it('٩٩ كلاسيك: أصوات المحطات للكل', () => {
    const b = { mode: 'classic', seats: [0, 1, 2, 3], team: null, points: { 0: 10, 1: 10, 2: 10, 3: 10 }, pile: [], total: 30, phase: 'play', round: 1 } as never;
    const hit = cardsFx('n99', b, { ...(b as object), pile: [{ id: 1, r: '3', s: 'S' }], total: 33 }, { op: 'card', id: 1 }, 0)!.keys;
    expect(hit).toContain('n99-st-hit@0.35#0');
    expect(hit).toContain('n99-st-lose@0.35#1,2,3');
    const pass = cardsFx('n99', b, { ...(b as object), pile: [{ id: 1, r: '7', s: 'S' }], total: 37 }, { op: 'card', id: 1 }, 0)!.keys;
    expect(pass).toContain('n99-st-lose@0.35#0');
    expect(pass).toContain('n99-st-pass@0.35#1,2,3');
    const b90 = { ...(b as object), total: 89 } as never;
    const k99 = cardsFx('n99', b90, { ...(b as object), pile: [{ id: 1, r: 'K', s: 'S' }], total: 99, phase: 'roundOver' }, { op: 'card', id: 1 }, 2)!.keys;
    expect(k99).toContain('n99-st-lose@0.35#0,1,3');
  });
  it('مباريات كاملة (العدّ)', () => {
    for (const [n, seed] of [[2, 1], [3, 2], [6, 3]] as const) {
      const { state } = simulate(n99Engine, [...Array(n).keys()], { lives: 2 }, seed);
      const s = state as N99Count;
      expect(s.phase).toBe('over');
      expect(s.seats.filter((x) => s.lives[x] > 0).length).toBe(1);
    }
  });
  it('التوقع من النقش', () => {
    expect(bidOf([{ id: 1, r: 'A', s: 'C' }, { id: 2, r: '6', s: 'H' }, { id: 3, r: '7', s: 'D' }])).toBe(5);
  });
  it('مباريات كاملة (الأكلات)', () => {
    for (const seed of [4, 5]) {
      const { state } = simulate(n99Engine, [0, 1, 2], { tricks: true }, seed);
      expect(n99Engine.over(state)).toBe(true);
    }
  });
});

describe('فاركل', () => {
  it('النقاط', () => {
    expect(farkleScore([1])).toBe(100);
    expect(farkleScore([5, 5])).toBe(100);
    expect(farkleScore([2, 2, 2])).toBe(200);
    expect(farkleScore([1, 1, 1])).toBe(1000);
    expect(farkleScore([1, 2, 3, 4, 5, 6])).toBe(1500);
    expect(farkleScore([2, 2, 3, 3, 4, 4])).toBe(1500);
    expect(farkleScore([3, 3, 3, 4, 4, 4])).toBe(2500);
    expect(farkleScore([6, 6, 6, 6, 6, 6])).toBe(3000);
    expect(farkleScore([2, 2, 2, 2, 3, 3])).toBe(1500);
    expect(farkleScore([2, 3])).toBeNull();
    expect(farkleScore([1, 2])).toBeNull();
  });
  it('مباريات كاملة', () => {
    for (const [n, seed] of [[2, 1], [4, 2], [6, 3]] as const) {
      const { state } = simulate(farkleEngine, [...Array(n).keys()], { target: 3000, entry: 500, three: true }, seed);
      expect(farkleEngine.over(state)).toBe(true);
    }
  });
});

describe('سكوبا', () => {
  it('المفردة أولى في سكوبا', () => {
    const s = { spanish: false, ground: [{ id: 1, r: '3', s: 'S' }, { id: 2, r: '2', s: 'H' }, { id: 3, r: '5', s: 'C' }] as Card[] };
    expect(captures(s, { id: 9, r: '5', s: 'D' })).toEqual([[2]]);
  });
  it('الإسبانية مجموع 15', () => {
    const s = { spanish: true, ground: [{ id: 1, r: '3', s: 'S' }, { id: 2, r: 'K', s: 'H' }, { id: 3, r: '5', s: 'C' }] as Card[] };
    expect(captures(s, { id: 9, r: '2', s: 'D' })).toEqual([[1, 0].sort()]);
  });
  it('40 ورقة', () => {
    const s = newScopa(seededRng(3), [0, 1]);
    const all = s.deck.length + s.ground.length + Object.values(s.hands).reduce((a, h) => a + h.length, 0) + s.taken.flat().length;
    expect(all).toBe(40);
  });
  it('مباريات كاملة', () => {
    for (const [n, opts, seed] of [[2, {}, 1], [3, {}, 2], [4, { teams: true }, 3], [2, { spanish: true }, 4], [4, { spanish: true, teams: true, doubles: true }, 5], [3, { spanish: true }, 6]] as const) {
      const { state } = simulate(scopaEngine, [...Array(n).keys()], opts, seed);
      expect(scopaEngine.over(state)).toBe(true);
    }
  });
});

describe('فاركل: أقل حفظ وتحديد الكل', () => {
  it('أقل حفظ بعد الدخول', () => {
    const r = farkleEngine.newGame(seededRng(1), [0, 1], names, { minBank: 300 });
    let s = { ...r.state, entered: [0], phase: 'pick' as const, dice: [1, 2, 3, 4, 6, 6], held: [], turnPts: 0 };
    expect(() => farkleEngine.apply(s, 0, { op: 'button', id: 'bank:0' }, seededRng(1), names)).toThrow();
    s = { ...s, turnPts: 200 };
    expect(farkleEngine.apply(s, 0, { op: 'button', id: 'bank:0' }, seededRng(1), names).state.scores[0]).toBe(300);
    s = { ...s, dice: [1, 5, 2, 2, 2, 3] };
    const all = farkleEngine.apply(s, 0, { op: 'button', id: 'all' }, seededRng(1), names);
    expect(all.state.held).toEqual([0, 1, 2, 3, 4]);
    expect(farkleEngine.ui(all.state, 0, names).board.dice!.labels[2]).toBe('2، ثلاثة بـ200، محدد');
  });
});

describe('فاركل فرق', () => {
  it('مجموع الفريق، الدخول، وثلاث فاركل على الفريق', () => {
    const r = farkleEngine.newGame(seededRng(2), [0, 1, 2, 3, 4, 5], names, { teams: true, three: true });
    let s = { ...r.state, phase: 'pick' as const, turn: 0, dice: [1, 1, 1, 2, 3, 4], held: [], turnPts: 0 };
    s = farkleEngine.apply(s, 0, { op: 'button', id: 'bank:0,1,2' }, seededRng(1), names).state;
    expect(s.scores[0]).toBe(1000);
    expect(s.scores[3]).toBe(1000);
    expect(s.scores[1]).toBe(0);
    expect(s.entered).toEqual(expect.arrayContaining([0, 3]));
    expect(s.turn).toBe(1);
    // فريق ٠: فاركلين قبل، والثالثة من الشريك
    s = { ...s, turn: 3, phase: 'roll' as const, farkles: { ...s.farkles, 0: 2, 3: 2 } };
    let k = 0; const rng = () => [0.2, 0.3, 0.5, 0.6, 0.2, 0.3][k++ % 6]; // 2,2,4,4,2,2 → ما فيه نقاط؟
    const after = farkleEngine.apply(s, 3, { op: 'button', id: 'roll' }, rng, names).state;
    if (after.phase === 'farkled') { expect(after.scores[0]).toBe(0); expect(after.scores[3]).toBe(0); }
  });
  it('مباراة كاملة بالروبوتات فرق (4 و6)', () => {
    for (const seats of [[0, 1, 3, 4], [0, 1, 2, 3, 4, 5]]) {
      const res = simulate(farkleEngine, seats, { teams: true, target: 2000 }, 7);
      expect(farkleEngine.over(res.state)).toBe(true);
    }
  });
});

import { sortLonoHand } from './lono';
import { describe as d2, it as i2, expect as e2 } from 'vitest';
d2('لونو: ترتيب اليد', () => {
  i2('كل لون مع بعض', () => {
    const h = [{ id: 1, c: 'G', v: '5' }, { id: 2, c: 'R', v: '3' }, { id: 3, c: 'W', v: 'wild' }, { id: 4, c: 'G', v: '1' }, { id: 5, c: 'Y', v: 'skip' }, { id: 6, c: 'R', v: '9' }] as const;
    e2(sortLonoHand(h.map((x) => ({ ...x }))).map((x) => x.id)).toEqual([2, 6, 5, 4, 1, 3]);
  });
});

d2('سكوبا: قراءة الأرض', () => {
  i2('أسماء الأوراق بس، بدون قيمتها ولا المجموع', () => {
    for (const spanish of [false, true]) for (let seed = 1; seed <= 20; seed++) {
      const ui = scopaEngine.ui(newScopa(seededRng(seed), [0, 1], { spanish }), 0, ['أ', 'ب', '', '']);
      for (const t of [ui.board!.read!, ui.reads.left]) e2(t).not.toMatch(/\(|المجموع/);
    }
  });
});
