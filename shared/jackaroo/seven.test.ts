import { describe, expect, it } from 'vitest';
import { seededRng } from '../baloot/testing';
import { jackarooUi } from '../gameUi';
import { applyOther, otherAutoDelay, queueSeven, runOtherAuto } from '../games';
import type { TableData } from '../table';
import { jackarooBotAction } from './bot';
import { type Card, type JackarooState, type Marble, applyJackaroo, legalMoves, movesForCard, newGame, trackLen } from './engine';

const card = (rank: Card['rank'], suit: Card['suit'] = 'S'): Card => ({ rank, suit });
const home: Marble = { zone: 'home' };
const track = (pos: number): Marble => ({ zone: 'track', pos });
const ref = (index: number, owner = 0) => ({ owner, index });
const names = ['أ', 'ب', 'ج', 'د'];

function setup(mine: Marble[], other: Marble[] = [], hand = [card('7'), card('2')]): JackarooState {
  const full = [mine, other, [], []].map((row) => [...row, ...Array(4 - row.length).fill(home)]);
  return { ...newGame(seededRng(1)), marbles: full, hands: [hand, [card('A', 'H')], [card('A', 'D')], [card('A', 'C')]], turn: 0, pile: [] };
}
const table = (s: JackarooState) => ({ id: 't', kind: 'jackaroo', seats: names.map((username, i) => ({ uid: `u${i}`, username })), jackaroo: s, away: {} }) as unknown as TableData;
const first = (index: number, steps: number) => ({ type: 'play' as const, seat: 0, card: card('7'), move: { kind: 'forward' as const, marble: ref(index), steps } });

describe('jackaroo seven, one marble after the other', () => {
  it('three marbles: the first moves for everyone, then the player picks the second', () => {
    const a = applyOther(table(setup([track(30), track(40), track(50)])), first(0, 2), seededRng(1));
    const s = a.table.jackaroo!;
    expect(s.marbles[0][0]).toEqual(track(32));
    expect(s.marbles[0][1]).toEqual(track(40));
    expect(s.turn).toBe(0);
    expect(s.hands[0]).toEqual([card('2')]);
    expect(s.pile).toEqual([card('7')]);
    expect(s.seven).toMatchObject({ left: 5, next: [ref(1), ref(2)] });
    expect(a.table.hold).toBeTruthy();
    expect(a.events[0]).toContain('يتقدم 2');
    expect(jackarooUi(s, 0, names).myTurn).toBe(true);
    // الحجر الأول وأي ورقة ثانية ما تنلعب
    expect(() => applyJackaroo(s, first(0, 5), seededRng(1))).toThrow();
    expect(() => applyJackaroo(s, { type: 'play', seat: 0, card: card('2'), move: { kind: 'forward', marble: ref(1), steps: 2 } }, seededRng(1))).toThrow();
    const b = applyOther(a.table, first(2, 5), seededRng(1));
    expect(b.table.jackaroo!.marbles[0][2]).toEqual(track(55));
    expect(b.table.jackaroo!.seven).toBeNull();
    expect(b.table.jackaroo!.turn).toBe(1);
    expect(b.table.jackaroo!.pile).toEqual([card('7')]);
    expect(b.events[0]).toBe('أ: حجر أ 3 يتقدم 5');
  });

  it('two marbles: the second moves by itself with the rest', () => {
    const a = applyOther(table(setup([track(30), track(40)])), first(0, 2), seededRng(1)).table;
    expect(jackarooUi(a.jackaroo!, 0, names).myTurn).toBe(false);
    expect(otherAutoDelay(a, seededRng(1))).toBe(500);
    const b = runOtherAuto(a, seededRng(1)).table.jackaroo!;
    expect(b.marbles[0].slice(0, 2)).toEqual([track(32), track(45)]);
    expect(b.turn).toBe(1);
  });

  it('picking while the first still walks is kept, and plays after it', () => {
    const a = applyOther(table(setup([track(30), track(40), track(50)])), first(0, 2), seededRng(1)).table;
    expect(queueSeven(a, first(0, 5))).toBeNull();
    const q = queueSeven(a, first(2, 5))!;
    expect(queueSeven(q, first(1, 5))).toBeNull();
    expect(runOtherAuto(q, seededRng(1)).table.jackaroo!.marbles[0][2]).toEqual(track(55));
  });

  it('an old app or a bot sending the whole split gives the same board, in two moves', () => {
    const s = setup([track(30), track(40), track(50)], [track(33), track(43)]);
    for (const move of movesForCard(s, 0, card('7')).filter((m) => m.kind === 'split')) {
      const act = { type: 'play' as const, seat: 0, card: card('7'), move };
      const whole = applyJackaroo(s, act, seededRng(3));
      const half = applyOther(table(s), act, seededRng(3)).table;
      expect(half.jackaroo!.seven?.then).toBeTruthy();
      const done = runOtherAuto(half, seededRng(3)).table.jackaroo!;
      expect({ m: done.marbles, h: done.hands, t: done.turn }).toEqual({ m: whole.marbles, h: whole.hands, t: whole.turn });
    }
  });

  it('the card goes down first with no way back, then the marbles', () => {
    const s = setup([track(30), track(40), track(50)]);
    const open = { type: 'play' as const, seat: 0, card: card('7'), move: { kind: 'open' as const } };
    const a = applyOther(table(s), open, seededRng(1));
    expect(a.events).toEqual(['أ لعب 7 سبيت']);
    expect(a.table.hold).toBeFalsy();
    const t = a.table.jackaroo!;
    expect([t.turn, t.hands[0], t.pile]).toEqual([0, [card('2')], [card('7')]]);
    expect(jackarooUi(t, 0, names).seven).toMatchObject({ left: 7, moved: null });
    expect(jackarooUi(t, 0, names).seven!.options).toHaveLength(legalMoves(s, 0).filter((m) => m.card.rank === '7').length);
    expect(jackarooUi(t, 1, names).seven).toBeNull();
    expect(() => applyJackaroo(t, open, seededRng(1))).toThrow();
    expect(() => applyJackaroo(t, { type: 'play', seat: 0, card: card('2'), move: { kind: 'forward', marble: ref(0), steps: 2 } }, seededRng(1))).toThrow();
    const b = applyOther(a.table, first(0, 2), seededRng(1));
    expect(b.events[0]).toBe('أ: حجر أ 1 يتقدم 2');
    expect(b.table.jackaroo!.pile).toEqual([card('7')]);
    expect(b.table.jackaroo!.hands[0]).toEqual([card('2')]);
    const c = applyOther(b.table, first(1, 5), seededRng(1)).table.jackaroo!;
    expect([c.turn, c.marbles[0][0], c.marbles[0][1], c.seven]).toEqual([1, track(32), track(45), null]);
    // السبعة كلها لحجر واحد
    const w = applyOther(a.table, first(2, 7), seededRng(1)).table.jackaroo!;
    expect([w.turn, w.marbles[0][2], w.pile]).toEqual([1, track(57), [card('7')]]);
    // خلص وقته والورقة نازلة: البوت يكمل عنه بدون ما يعلق
    const bot = jackarooBotAction(t, 0)!;
    const d = applyOther(a.table, bot, seededRng(1)).table;
    expect(d.jackaroo!.seven ? runOtherAuto(d, seededRng(1)).table.jackaroo!.turn : d.jackaroo!.turn).toBe(1);
  });

  it('refuses to put the seven down when nothing can use it', () => {
    const s = setup([{ zone: 'safe', pos: 3 }]);
    expect(() => applyJackaroo(s, { type: 'play', seat: 0, card: card('7'), move: { kind: 'open' } }, seededRng(1))).toThrow();
  });

  it('refuses a first move that no other marble can complete, and allows the full seven', () => {
    const s = setup([track(30)]);
    expect(() => applyJackaroo(s, first(0, 2), seededRng(1))).toThrow();
    expect(applyJackaroo(s, first(0, 7), seededRng(1)).marbles[0][0]).toEqual(track(37));
  });

  it('the first marble finishing all four does not hand the rest to the partner', () => {
    const L = trackLen(newGame(seededRng(1)).rules);
    // آخر حجر يدخل الأمان بالخطوات الأولى، والثاني يكمل داخل الأمان
    const s = setup([track(L - 1), { zone: 'safe', pos: 0 }, { zone: 'safe', pos: 1 }, { zone: 'safe', pos: 3 }]);
    for (const m of legalMoves(s, 0)) expect(() => applyJackaroo(s, { type: 'play', seat: 0, ...m }, seededRng(1))).not.toThrow();
  });
});
