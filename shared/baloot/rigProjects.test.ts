import { describe, expect, it } from 'vitest';
import { dealHand, rigProjectsDeal } from './game';

describe('rigProjectsDeal', () => {
  it('كل لاعب أوراقه الخمس فيها سرا (إكة وشايب وبنت) بدون الولد، والأوراق ٣٢ بدون تكرار', () => {
    const g = rigProjectsDeal(dealHand(0, [0, 0], Math.random));
    const all = [...g.hands.flat(), g.qaba!, ...g.stock];
    expect(new Set(all.map((c) => c.suit + c.rank)).size).toBe(32);
    g.hands.forEach((h, seat) => {
      expect(h.length).toBe(5);
      const suit = ['S', 'H', 'C', 'D'][seat];
      for (const r of ['A', 'K', 'Q']) expect(h.some((c) => c.suit === suit && c.rank === r)).toBe(true);
      expect(h.some((c) => c.suit === suit && c.rank === 'J')).toBe(false);
    });
    expect(all.filter((c) => c.rank === 'J').every((c) => g.hands.flat().includes(c))).toBe(true);
  });
});
