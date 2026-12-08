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
