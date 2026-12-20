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

import { cardsFx } from './sfx';
import type { KonkanState } from './konkan';

describe('الكنكان: صوت الفتح حسب أول نزول', () => {
  // ثلاث صور (٣٠) + ثلاث إكك (٣٣) = ٦٣: يفتح على ٥١، وما يفتح على ٧٢
  const meld = (id: number, r: 'K' | 'A') => ({ id, owner: 0, kind: 'set' as const, cards: (['S', 'H', 'D'] as const).map((s, i) => ({ id: id * 10 + i, r, s })) });
  const fx = (openMin?: number) => {
    const base = { round: 1, opened: { 0: false }, melds: [], pending: [], hands: { 0: [] }, ...(openMin ? { openMin } : {}) } as unknown as KonkanState;
    const after = { ...base, melds: [meld(1, 'K'), meld(2, 'A')], pending: [1, 2] } as unknown as KonkanState;
    return cardsFx('konkan', base, after, { op: 'button', id: 'meld' }, 0)?.keys ?? [];
  };
  it('٥١: صوت الفتح', () => { expect(fx()).toContain('c-open'); });
  it('٧٢: ٦٣ ما يكفي، صوت تنزيل عادي', () => { expect(fx(72)).toContain('c-meld'); expect(fx(72)).not.toContain('c-open'); });
});
