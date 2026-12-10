import { describe, expect, it } from 'vitest';
import { seededRng } from '../baloot/testing';
import { konkanEndRound, konkanEngine, type KonkanState } from './konkan';

const names = ['أ', 'ب', 'ج', 'د', 'هـ', 'و', 'ز'];
const start = (n: number, target = 501) => konkanEngine.newGame(seededRng(n), [0, 1, 2, 3].slice(0, n === 9 ? 2 : 4), names, { target }).state;
// نخلي اللاعب x يخلّص والباقين بيدهم أوراق ما نزلوا (100 نقطة لكل واحد)
const finish = (s: KonkanState, x: number, scores: Record<number, number>) => konkanEndRound({ ...s, scores }, x, false);

describe('الكنكان فردي: الخروج التدريجي', () => {
  it('اللي يتعدى الحد يطلع والباقين يكملون بدونه', () => {
    const s = finish(start(1), 0, { 0: 0, 1: 450, 2: 0, 3: 0 });
    expect(s.phase).toBe('roundOver');
    expect(s.out).toEqual([1]);
    expect(s.next).toEqual([0, 2, 3]);
    const n = konkanEngine.auto!(s, seededRng(2), names).state;
    expect(n.seats).toEqual([0, 2, 3]);
    expect(n.all).toEqual([0, 1, 2, 3]);
    expect(n.hands[1]).toBeUndefined();
    expect(n.turn).not.toBe(1);
    const ui = konkanEngine.ui(n, 1, names);
    expect(ui.seats.find((x) => x.seat === 1)?.note).toBe('طلع');
    expect(ui.scores).toHaveLength(4);
  });

  it('آخر واحد يبقى يفوز', () => {
    let s = finish(start(3), 0, { 0: 0, 1: 450, 2: 450, 3: 0 });
    s = konkanEngine.auto!(s, seededRng(4), names).state;
    s = finish(s, 0, { ...s.scores, 3: 420 });
    expect(s.phase).toBe('over');
    expect(s.winner).toBe(0);
    expect(s.out).toEqual(expect.arrayContaining([1, 2, 3]));
  });

  it('اثنين تعدّوا في نفس الجولة: الأقل يفوز', () => {
    let s = finish(start(5), 0, { 0: 0, 1: 450, 2: 450, 3: 0 });
    s = konkanEngine.auto!(s, seededRng(6), names).state; // باقي 0 و3
    // 3 خلّص (-30): 540 ← 510، و0 ما نزل (+100): 480 ← 580، الثنين تعدّوا والأقل 3
    s = finish(s, 3, { ...s.scores, 0: 480, 3: 540 });
    expect(s.phase).toBe('over');
    expect(s.winner).toBe(3);
  });

  it('تعادل بعد ما تعدّوا: جولة فاصلة بينهم بس، والأقل فيها يفوز', () => {
    let s = finish(start(7), 0, { 0: 0, 1: 450, 2: 450, 3: 0 });
    s = konkanEngine.auto!(s, seededRng(8), names).state; // باقي 0 و3
    // 3 خلّص (-30) و0 ما نزل (+100): 0 = 430+100 = 530، 3 = 560-30 = 530
    s = finish(s, 3, { ...s.scores, 0: 430, 3: 560 });
    expect(s.phase).toBe('roundOver');
    expect(s.tie).toBe(true);
    expect(s.next).toEqual([0, 3]);
    s = konkanEngine.auto!(s, seededRng(9), names).state;
    expect(s.tie).toBe(true);
    expect(s.seats).toEqual([0, 3]);
    s = finish(s, 0, s.scores);
    expect(s.phase).toBe('over');
    expect(s.winner).toBe(0);
  });

  it('الفرق ما تغيّرت: أول فريق يوصل تنتهي', () => {
    const t = konkanEngine.newGame(seededRng(10), [0, 1, 2, 3], names, { teams: true }).state;
    const s = konkanEndRound({ ...t, scores: { 0: 0, 1: 450, 2: 0, 3: 0 } }, 0, false);
    expect(s.phase).toBe('over');
  });

  it('مباراة كاملة بالروبوتات تنتهي بفائز واحد', () => {
    let s = start(11, 150);
    for (let i = 0; i < 20000 && !konkanEngine.over(s); i++) {
      if (s.phase === 'roundOver') { s = konkanEngine.auto!(s, seededRng(i), names).state; continue; }
      expect(s.seats).toContain(s.turn);
      s = konkanEngine.apply(s, s.turn, konkanEngine.bot(s, s.turn, seededRng(i))!, seededRng(i), names).state;
    }
    expect(konkanEngine.over(s)).toBe(true);
    expect(s.winner).not.toBeNull();
  });
});
