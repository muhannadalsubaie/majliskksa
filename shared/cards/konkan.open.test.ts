import { describe, expect, it } from 'vitest';
import { konkanEngine, openMinOf } from './konkan';
import { seededRng } from '../baloot/testing';
import { optControls, setOpt, newGameOpts } from '../gameopts';
import type { TableData } from '../table';

const names = ['أ', 'ب', 'ج', 'د'];

describe('الكنكان: أول نزول', () => {
  it('الافتراضي 51، والمالك يختار 72', () => {
    const t = { kind: 'konkan', variant: 'classic' } as unknown as TableData;
    expect(optControls(t)).toEqual([expect.objectContaining({ key: 'open', label: 'أول نزول', choices: ['51', '72'], value: 0 })]);
    expect(newGameOpts(t).open).toBe(51);
    const t2 = setOpt(t, 'open', 1);
    expect(newGameOpts(t2).open).toBe(72);
    const { state } = konkanEngine.newGame(seededRng(1), [0, 1, 2, 3], names, newGameOpts(t2));
    expect(openMinOf(state)).toBe(72);
    const { state: s51 } = konkanEngine.newGame(seededRng(1), [0, 1, 2, 3], names, newGameOpts(t));
    expect(openMinOf(s51)).toBe(51);
  });
});
