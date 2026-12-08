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

  it('ثلاثة فرق: المقاعد 1 و3، 2 و4، 5 و6، والدور يتناوب بين الفرق', () => {
    const { state, events } = konkanEngine.newGame(seededRng(2), [0, 1, 2, 3, 4, 5], names, { teams: true });
    expect(state.seats).toEqual([0, 1, 4, 2, 3, 5]);
    expect(konkanPartner(state, 0)).toBe(2);
    expect(konkanPartner(state, 1)).toBe(3);
    expect(konkanPartner(state, 4)).toBe(5);
    expect(konkanTeamTotals(state)).toHaveLength(3);
    expect(events[0]).toContain('فريق أ وج');
    expect(events[0]).toContain('فريق هـ وو');
  });

  it('الفرق لـ 4 أو 6 بس', () => {
    expect(() => konkanEngine.newGame(seededRng(3), [0, 1, 2, 3, 4], names, { teams: true })).toThrow();
  });
});
