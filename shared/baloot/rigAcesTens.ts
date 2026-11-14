// توزيع إداري لمرة وحدة: لاعب معيّن يجيه الأكات الأربع والعشرات الأربع.
//  • وقت التوزيع: أوراقه الخمس = الأكات الأربع + عشرة، وورقة الأرض عشرة.
//  • أول ما يبدأ اللعب (بعد التوزيع الثاني): أي عشرة ناقصة تتبدّل مع ورقة من أوراقه الجديدة.
import type { Card, Seat } from './cards';
import type { GameState } from './game';

const same = (a: Card, b: Card) => a.suit === b.suit && a.rank === b.rank;

export function rigAcesTensDeal(s: GameState, seat: Seat): GameState {
  const all = [...s.hands.flat(), ...(s.qaba ? [s.qaba] : []), ...s.stock];
  if (all.length !== 32 || s.hands.some((h) => h.length !== 5)) return s;
  const aces = all.filter((c) => c.rank === 'A');
  const tens = all.filter((c) => c.rank === '10');
  const mine = [...aces, tens[0]];
  const qaba = tens[1];
  const rest = all.filter((c) => !mine.includes(c) && c !== qaba);
  const hands = s.hands.map((_, i) => (i === seat ? mine : rest.splice(0, 5)));
  return { ...s, hands, qaba, stock: rest };
}

export function rigAcesTensFinish(s: GameState, seat: Seat): GameState {
  if (s.phase !== 'playing' || s.trickNo !== 0 || s.trick.length > 0) return s;
  const hands = s.hands.map((h) => [...h]);
  const initial = s.initialHands.map((h) => [...h]);
  for (const suit of ['S', 'H', 'C', 'D'] as const) {
    const ten: Card = { suit, rank: '10' };
    if (hands[seat].some((c) => same(c, ten))) continue;
    const give = hands[seat].findIndex((c) => c.rank !== 'A' && c.rank !== '10');
    const o = hands.findIndex((h, i) => i !== seat && h.some((c) => same(c, ten)));
    if (give < 0 || o < 0) continue;
    const j = hands[o].findIndex((c) => same(c, ten));
    const mine = hands[seat][give];
    hands[seat][give] = hands[o][j];
    hands[o][j] = mine;
    for (const h of initial) {
      const a = h.findIndex((c) => same(c, mine)), b = h.findIndex((c) => same(c, ten));
      if (a >= 0) h[a] = ten;
      if (b >= 0) h[b] = mine;
    }
  }
  return { ...s, hands, initialHands: initial };
}
