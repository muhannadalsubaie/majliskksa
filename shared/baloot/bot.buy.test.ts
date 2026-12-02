import { describe, expect, it } from 'vitest';
import type { Card, Rank, Suit } from './cards';
import { hokmBuyOk, sunSureTricks, sunTier } from './bot';

const h = (s: string): Card[] => s.split(' ').map((x) => ({ rank: x.slice(0, -1) as Rank, suit: x.slice(-1) as Suit }));

describe('شروط شراء الحكم', () => {
  it('أقل من ٣ قطع: ما يشتري', () => {
    expect(hokmBuyOk(h('JS 9S AH AD AC'), 'S')).toBe(false);
  });
  it('٣ قطع لازم الولد منها', () => {
    expect(hokmBuyOk(h('9S 10S AS AH AD'), 'S')).toBe(false);
  });
  it('٣ قطع سرا مع الولد: تكفي (ولد تسعة عشرة، ولد بنت شايب)', () => {
    expect(hokmBuyOk(h('JS 9S 10S 7H 8D'), 'S')).toBe(true);
    expect(hokmBuyOk(h('JS QS KS 7H 8D'), 'S')).toBe(true);
  });
  it('٣ قطع بدون سرا: لازم إكة من غير نوع الحكم', () => {
    expect(hokmBuyOk(h('JS 9S 8S 7H 8D'), 'S')).toBe(false);
    expect(hokmBuyOk(h('JS 9S 8S AC 8D'), 'S')).toBe(true);
    // إكة الحكم ما تحسب
    expect(hokmBuyOk(h('JS 9S AS 7H 8D'), 'S')).toBe(false);
  });
  it('٤ قطع أو أكثر: لازم الولد أو التسعة', () => {
    expect(hokmBuyOk(h('AS 10S KS QS 7H'), 'S')).toBe(false);
    expect(hokmBuyOk(h('9S 10S KS QS 7H'), 'S')).toBe(true);
    expect(hokmBuyOk(h('JS 7S 8S QS KS'), 'S')).toBe(true);
  });
});

describe('شروط شراء الصن', () => {
  it('الأكلات المضمونة', () => {
    expect(sunSureTricks(h('AS 10S AH 10H 7D'))).toBe(4);
    expect(sunSureTricks(h('AS AH AD 10D 7C'))).toBe(4);
    expect(sunSureTricks(h('AS 10S KS AH 7D'))).toBe(4);
    expect(sunSureTricks(h('10S KS AH 7D 8C'))).toBe(1);
  });
  it('الدرجات: ٣ أكلات ما يشتري، ٤ قوي، ٥ قوي بلس، ومع مشروع أقوى', () => {
    expect(sunTier(h('AS AH AD 7C 8C'))).toBe(0);
    expect(sunTier(h('AS 10S AH 10H 7D 9C 8D 7C'))).toBe(1);
    expect(sunTier(h('AS 10S KS AH 10H 7D 9C 7C'))).toBe(2);
    // ٤ أكلات مع سرا (٧ ٨ ٩ شريا)
    expect(sunTier(h('AS 10S AH 10H 7C 8C 9C 7D'))).toBe(3);
  });
});

describe('الافتتاح إذا شريكك اشترى الحكم', () => {
  it('يلعب حكم ويربّع لشريكه حتى لو معه أكك', async () => {
    const { dealHand } = await import('./game');
    const { choosePlayExpert } = await import('./bot');
    const s0 = dealHand(3, [0, 0], () => 0.3);
    const hand = h('7S 8S AH AD AC 10H KD QC');
    const s = { ...s0, phase: 'playing' as const, turn: 0 as const, trick: [], trickNo: 0,
      contract: { mode: 'hokm' as const, trump: 'S' as const, buyer: 2 as const },
      hands: [hand, s0.hands[1], s0.hands[2], s0.hands[3]] } as typeof s0;
    const c = choosePlayExpert(s, 0);
    expect(c.suit).toBe('S');
  });
});

describe('الافتتاح إذا الخصم اشترى الحكم', () => {
  const setup = async (hand: Card[]) => {
    const { dealHand } = await import('./game');
    const s0 = dealHand(3, [0, 0], () => 0.3);
    return { ...s0, phase: 'playing' as const, turn: 0 as const, trick: [], trickNo: 2,
      contract: { mode: 'hokm' as const, trump: 'S' as const, buyer: 1 as const },
      hands: [hand, s0.hands[1], s0.hands[2], s0.hands[3]] } as typeof s0;
  };
  it('ما يبدأ بالحكم حتى لو معه منه كثير', async () => {
    const { choosePlayExpert } = await import('./bot');
    for (const hand of [h('JS 9S AS 10S 7H'), h('JS 9S AS KS QS 8D')]) {
      expect(choosePlayExpert(await setup(hand), 0).suit).not.toBe('S');
    }
  });
  it('إلا إذا ما بقى معه إلا حكم', async () => {
    const { choosePlayExpert } = await import('./bot');
    expect(choosePlayExpert(await setup(h('JS 9S 7S')), 0).suit).toBe('S');
  });
});
