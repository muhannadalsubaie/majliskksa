import { describe, expect, it } from 'vitest';
import { seededRng } from '../baloot/testing';
import type { CardEngine } from './types';
import { lonoEngine, lonoLegal, newLono, type LonoState } from './lono';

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
    s = e.apply(s, who, a!, rng, names).state;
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
    expect(s.risk).toBe(0);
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
