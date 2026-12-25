import { describe, expect, it } from 'vitest';
import type { Card, Rank, Seat, Suit } from './cards';
import { choosePlayExpert } from './bot';
import { dealHand, type GameState } from './game';

const h = (s: string): Card[] => s.split(' ').map((x) => ({ rank: x.slice(0, -1) as Rank, suit: x.slice(-1) as Suit }));
const c1 = (s: string) => h(s)[0];

/** يد صناعية: كل الأوراق اللي مو في الأيدي ولا على الطاولة تعتبر انلعبت */
function state(hands: string[], o: Partial<GameState> & { trick?: { seat: Seat; card: Card }[] }): GameState {
  const s0 = dealHand(3, [0, 0], () => 0.3);
  return { ...s0, phase: 'playing', stock: [], qaba: null, hands: hands.map(h), trick: [], ...o } as GameState;
}

describe('البوت: أصول لعب جديدة', () => {
  it('خصمك حاكم وجيت تقطع: تقطع بالكبير أول', () => {
    // الحكم هاص والخصم (١) مشتري. بدأ بسبعة ديمن وأنا (٠) ما معي ديمن
    const s = state(['9H 7H 8S 9S', 'AD 7C 8C 9C', 'KD 10C', 'QD QC'], {
      turn: 0, trickNo: 4, contract: { mode: 'hokm', trump: 'H', buyer: 1 } as GameState['contract'],
      trick: [{ seat: 3, card: c1('7D') }],
    });
    const c = choosePlayExpert(s, 0);
    expect(c.suit).toBe('H');
    expect(c.rank).toBe('9');
  });
  it('فريقك حاكم وشريكك ربّع ومعك الولد: تنزل الولد', () => {
    const s = state(['JH 7H AS 8D', '8H AC 9C 7D', 'QH 10S KS', 'KH 9D QD'], {
      turn: 0, trickNo: 3, contract: { mode: 'hokm', trump: 'H', buyer: 2 } as GameState['contract'],
      trick: [{ seat: 2, card: c1('10H') }, { seat: 3, card: c1('AH') }],
    });
    expect(choosePlayExpert(s, 0)).toMatchObject({ suit: 'H', rank: 'J' });
  });
  it('ترجع لنوع شريكك (بدأ بسبيت صغير): ترجع سبيت', () => {
    const s = state(['8S AD 10D 7C', 'QC KC', 'QS 9H', 'JC 9C'], {
      turn: 0, trickNo: 2, contract: { mode: 'sun', trump: null, buyer: 0 } as GameState['contract'],
      leads: [{ seat: 2, suit: 'S' }, { seat: 0, suit: 'S' }],
    });
    expect(choosePlayExpert(s, 0).suit).toBe('S');
  });
  it('تمسك الورق اللي ياكل: ترمي العشرة اللي إكتها برا، وتمسك العشرة اللي إكتها نزلت', () => {
    // صن، الخصم ماسك الأكلة بديمن وأنا ما معي ديمن. إكة السبيت نزلت (مو في أي يد)، إكة الشريا برا (مع الخصم)
    const s = state(['10S 10C', 'AC 8D', 'KS 9H', 'QC 7H'], {
      turn: 0, trickNo: 6, contract: { mode: 'sun', trump: null, buyer: 1 } as GameState['contract'],
      trick: [{ seat: 3, card: c1('AD') }],
    });
    expect(choosePlayExpert(s, 0)).toMatchObject({ suit: 'C', rank: '10' });
  });
  it('الحكم: ياكل بالإكة قبل الشايب (مو بالصغير أول)', () => {
    // الحكم هاص والخصم (٣) بدأ بسبعة سبيت، وأنا (٠) آخر واحد ومعي إكة وشايب سبيت
    const s = state(['AS KS 8D 9C', '7D 8C', 'QS 9D', 'JS 10D'], {
      turn: 0, trickNo: 3, contract: { mode: 'hokm', trump: 'H', buyer: 2 } as GameState['contract'],
      trick: [{ seat: 1, card: c1('7S') }, { seat: 2, card: c1('8S') }, { seat: 3, card: c1('9S') }],
    });
    expect(choosePlayExpert(s, 0)).toMatchObject({ suit: 'S', rank: 'A' });
  });
  it('الحكم: شريكك لعب نوع ومعك إكته والعشرة والشايب: الإكة أول، ثم العشرة', () => {
    const hokm = { mode: 'hokm', trump: 'H', buyer: 0 } as GameState['contract'];
    // شريكي (٢) بدأ بأي ورقة سبيت: صغيرة ينغلب فيها، أو ماسك الأكلة وأنا آخر واحد، أو باقي من النوع ورقتين بس
    const tricks: { hands: string[]; trick: { seat: Seat; card: Card }[] }[] = [
      { hands: ['AS KS 10S 7D', '9S JH 8C', '7C 8D 9D', '9H 7S'], trick: [{ seat: 2, card: c1('8S') }, { seat: 3, card: c1('JS') }] },
      { hands: ['AS KS 10S 7D', '9S JH 8C', '7C 8D 9D', '9H 7S'], trick: [{ seat: 2, card: c1('QS') }, { seat: 3, card: c1('JS') }] },
      { hands: ['AS KS 10S 8S', 'JH 8C 9C', '7C 8D 9D', '9H 7D 10D'], trick: [{ seat: 1, card: c1('7S') }, { seat: 2, card: c1('QS') }, { seat: 3, card: c1('9S') }] },
    ];
    for (const x of tricks) expect(choosePlayExpert(state(x.hands, { turn: 0, trickNo: 2, contract: hokm, trick: x.trick }), 0)).toMatchObject({ suit: 'S', rank: 'A' });
    // بعد ما أكل بالإكة: يبدأ بالعشرة (الحكم مشتريه الخصم)
    const next = state(['KS 10S 7D', 'JH 8C 9C', '7C 8D 9D', '9H 7S 10D'], { turn: 0, trickNo: 3, contract: { ...hokm!, buyer: 1 }, leads: [{ seat: 2, suit: 'S' }] });
    expect(choosePlayExpert(next, 0)).toMatchObject({ suit: 'S', rank: '10' });
  });
  it('الحكم: اللي بعدك معروف إنه يقطع النوع: يمسك الإكة', () => {
    const s = state(['AS KS 10S', '9H JH 8C', '7C 8D 9D', '9C 7S 8H'], {
      turn: 0, trickNo: 4, contract: { mode: 'hokm', trump: 'H', buyer: 1 } as GameState['contract'],
      trick: [{ seat: 2, card: c1('8S') }, { seat: 3, card: c1('JS') }], voids: [[], ['S'], [], []],
    });
    expect(choosePlayExpert(s, 0).rank).not.toBe('A');
  });
  it('الصن: عادي ياكل بالصغير', () => {
    const s = state(['AS KS 8D 9C', '7D 8C', 'QS 9D', 'JS 10D'], {
      turn: 0, trickNo: 3, contract: { mode: 'sun', trump: null, buyer: 2 } as GameState['contract'],
      trick: [{ seat: 1, card: c1('7S') }, { seat: 2, card: c1('8S') }, { seat: 3, card: c1('9S') }],
    });
    expect(choosePlayExpert(s, 0)).toMatchObject({ suit: 'S', rank: 'K' });
  });
  it('شريكه مشتري الحكم واستلم اللعب بعد ما أكل: يربّع بالحكم', () => {
    // الحكم هاص والشريك (٢) مشتري. أنا (٠) أكلت وبدأت، ومعي إكة شريا وحكم صغير
    const s = state(['AC 8H 7D 9S', 'JH 8C 9D', 'AH 10H QS', 'KH 7C 8D'], {
      turn: 0, trickNo: 3, contract: { mode: 'hokm', trump: 'H', buyer: 2 } as GameState['contract'],
    });
    expect(choosePlayExpert(s, 0).suit).toBe('H');
  });
});
