import { describe, expect, it } from 'vitest';
import { dealHand, rigProjectsDeal } from './game';

describe('rigProjectsDeal', () => {
  it('كل لاعب أوراقه الخمس فيها سرا بالضبط (٣ متتابعة، مو ٤)، والأوراق ٣٢ بدون تكرار', () => {
    const order = ['7', '8', '9', '10', 'J', 'Q', 'K', 'A'];
    for (let n = 0; n < 4; n++) {
      const g = rigProjectsDeal(dealHand(0, [0, 0], Math.random), n);
      const all = [...g.hands.flat(), g.qaba!, ...g.stock];
      expect(all.every(Boolean)).toBe(true);
      expect(new Set(all.map((c) => c.suit + c.rank)).size).toBe(32);
      for (const h of g.hands) {
        expect(h.length).toBe(5);
        let best = 0;
        for (const suit of ['S', 'H', 'C', 'D']) {
          const idx = h.filter((c) => c.suit === suit).map((c) => order.indexOf(c.rank)).sort((a, b) => a - b);
          let run = idx.length ? 1 : 0, cur = run;
          for (let i = 1; i < idx.length; i++) { cur = idx[i] === idx[i - 1] + 1 ? cur + 1 : 1; run = Math.max(run, cur); }
          best = Math.max(best, run);
        }
        expect(best).toBe(3);
      }
    }
  });
});
