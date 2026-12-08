import { describe, expect, it } from 'vitest';
import { seededRng } from '../baloot/testing';
import { konkanEngine, konkanPartner, konkanTeamTotals } from './konkan';

const names = ['أ', 'ب', 'ج', 'د', 'هـ', 'و', 'ز'];

describe('الكنكان فرق', () => {
  it('فريقين: الشريك اللي قدامه', () => {
    const { state } = konkanEngine.newGame(seededRng(1), [0, 1, 2, 3], names, { teams: true });
    expect(konkanPartner(state, 0)).toBe(2);
    expect(konkanPartner(state, 1)).toBe(3);
    expect(konkanTeamTotals(state)).toHaveLength(2);
  });

  it('الفرق لأربعة بس', () => {
    expect(() => konkanEngine.newGame(seededRng(3), [0, 1, 2, 3, 4], names, { teams: true })).toThrow();
    expect(() => konkanEngine.newGame(seededRng(4), [0, 1, 2, 3, 4, 5], names, { teams: true })).toThrow();
  });
});

import { addBot, changeGame, newTable, setGameOptions, type TableData } from '../table';

describe('الكنكان: التحويل لفرق', () => {
  it('يبقى الأربعة الأوائل، والباقي مشاهدين (والروبوت ينشال)', () => {
    const rng = seededRng(5);
    let t: TableData = changeGame(newTable('t1', { uid: 'u1', username: 'مهند' }, false, 0), 'konkan', 'classic');
    for (let i = 1; i <= 5; i++) t = addBot(t, i as 1, rng);
    t = { ...t, seats: t.seats.map((m, i) => (i === 5 ? { uid: 'u2', username: 'سعد' } as typeof m : m)) };
    const n = setGameOptions(t, { teams: true });
    expect(n.seats.filter(Boolean)).toHaveLength(4);
    expect(n.seats.slice(0, 4).every(Boolean)).toBe(true);
    expect(n.spectators.map((m) => m.username)).toContain('سعد');
  });
});
