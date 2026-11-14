import { describe, expect, it } from 'vitest';
import { dealHand, rigProjectsDeal } from './game';

describe('rigProjectsDeal', () => {
  it('كل لاعب أوراقه الخمس فيها تتابع ٣ أو أكثر من نفس النوع، والأوراق ٣٢ بدون تكرار', () => {
    for (let n = 0; n < 4; n++) {
      const g = rigProjectsDeal(dealHand(0, [0, 0], Math.random), n);
      const all = [...g.hands.flat(), g.qaba!, ...g.stock];
      expect(new Set(all.map((c) => c.suit + c.rank)).size).toBe(32);
      const sizes = g.hands.map((h, seat) => {
        expect(h.length).toBe(5);
        const suit = ['S', 'H', 'C', 'D'][seat];
        for (const r of ['A', 'K', 'Q']) expect(h.some((c) => c.suit === suit && c.rank === r)).toBe(true);
        return h.filter((c) => c.suit === suit && ['A', 'K', 'Q', 'J', '10'].includes(c.rank)).length;
      });
      expect(Math.max(...sizes)).toBe(5);
    }
  });
});
