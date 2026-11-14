import { describe, expect, it } from 'vitest';
import { applyAction, dealHand, type GameState } from './game';
import { rigAcesTensDeal, rigAcesTensFinish } from './rigAcesTens';
import { botAction } from './bot';

describe('rigAcesTens', () => {
  it('أوراقه الخمس فيها الأكات الأربع وعشرة، وورقة الأرض عشرة، وبعد التوزيع الثاني معه الأكات والعشرات', () => {
    for (let k = 0; k < 30; k++) {
      const seat = (k % 4) as 0 | 1 | 2 | 3;
      let g: GameState = rigAcesTensDeal(dealHand(0, [0, 0], Math.random), seat);
      expect(g.hands[seat].filter((c) => c.rank === 'A')).toHaveLength(4);
      expect(g.hands[seat].filter((c) => c.rank === '10')).toHaveLength(1);
      expect(g.qaba!.rank).toBe('10');
      expect(new Set([...g.hands.flat(), g.qaba!, ...g.stock].map((c) => c.suit + c.rank)).size).toBe(32);
      for (let n = 0; n < 40 && g.phase !== 'playing'; n++) {
        const a = botAction(g, g.turn);
        if (!a) break;
        g = applyAction(g, a);
      }
      if (g.phase !== 'playing') continue;
      g = rigAcesTensFinish(g, seat);
      const h = g.hands[seat];
      expect(h).toHaveLength(8);
      expect(h.filter((c) => c.rank === 'A')).toHaveLength(4);
      expect(h.filter((c) => c.rank === '10')).toHaveLength(4);
      expect(g.initialHands[seat].map((c) => c.suit + c.rank).sort()).toEqual(h.map((c) => c.suit + c.rank).sort());
      expect(new Set(g.hands.flat().map((c) => c.suit + c.rank)).size).toBe(32);
    }
  });
});
