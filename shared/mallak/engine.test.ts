import { describe, expect, it } from 'vitest';
import { seededRng } from '../baloot/testing';
import { BOARD, JAIL, START_CASH, cityRents, groupSquares } from './board';
import { type MallakState, MallakError, actor, alive, applyMallak, canBuild, newGame, rentOf } from './engine';
import { mallakBotAction, tradeScore } from './bot';
import { notesText, squareInfo } from './labels';

/** نرد مضبوط: يرجع قيم تعطي الأرقام المطلوبة (rng → 1 + floor(r*6)) */
const dice = (...faces: number[]) => { let k = 0; return () => (faces[k++ % faces.length] - 1) / 6 + 0.01; };

function game(seats = [0, 1, 2]): MallakState {
  const s = newGame(seededRng(1), seats);
  return { ...s, turn: seats[0] };
}

describe('mallak engine', () => {
  it('starts everyone with 1500 on الانطلاق, 2 to 6 players', () => {
    const s = newGame(seededRng(2), [0, 1, 2, 3, 4, 5]);
    expect(s.seats).toHaveLength(6);
    expect(s.seats.every((x) => s.players[x]!.cash === START_CASH && s.players[x]!.pos === 0)).toBe(true);
    expect(() => newGame(seededRng(2), [0])).toThrow(MallakError);
    expect(BOARD).toHaveLength(40);
  });

  it('roll, move, buy an unowned city, then end the turn', () => {
    let s = game();
    s = applyMallak(s, { type: 'roll', seat: 0 }, dice(1, 2)); // 3 → المبرز
    expect(s.players[0]!.pos).toBe(3);
    expect(s.phase).toBe('buy');
    s = applyMallak(s, { type: 'buy', seat: 0 }, dice(1));
    expect(s.owner[3]).toBe(0);
    expect(s.players[0]!.cash).toBe(START_CASH - 70);
    expect(s.phase).toBe('end');
    s = applyMallak(s, { type: 'endTurn', seat: 0 }, dice(1));
    expect(s.turn).toBe(1);
    expect(notesText(s, ['أ', 'ب', 'ج'])).toEqual(['⟦v|1|دورك|دور %n⟧']);
  });

  it('pays rent to the owner (double with the whole group, more with houses)', () => {
    let s = game();
    s = { ...s, owner: s.owner.map((o, i) => (i === 1 || i === 3 ? 0 : o)) };
    expect(rentOf(s, 1, 7)).toBe(cityRents(1)[0] * 2);
    s = { ...s, houses: s.houses.map((h, i) => (i === 1 ? 2 : h)) };
    expect(rentOf(s, 1, 7)).toBe(cityRents(1)[2]);
  });

  it('landing on an owned city charges rent; not enough cash → debt, then autoRaise or bankruptcy', () => {
    let s = game([0, 1]);
    s = { ...s, owner: s.owner.map((o, i) => (i === 3 ? 1 : o)), players: s.players.map((p) => (p && p.seat === 0 ? { ...p, cash: 2 } : p)) };
    s = applyMallak(s, { type: 'roll', seat: 0 }, dice(1, 2));
    expect(s.phase).toBe('debt');
    // ما يملك شي: الإفلاس، وفلوسه لصاحب الإيجار، واللاعب الثاني يفوز
    s = applyMallak(s, { type: 'bankrupt', seat: 0 }, dice(1));
    expect(s.phase).toBe('over');
    expect(s.winner).toBe(1);
    expect(s.players[1]!.cash).toBe(START_CASH + 2);
  });

  it('debt is paid automatically once mortgaging raises enough', () => {
    let s = game([0, 1]);
    s = {
      ...s,
      owner: s.owner.map((o, i) => (i === 3 ? 1 : i === 39 ? 0 : o)),
      players: s.players.map((p) => (p && p.seat === 0 ? { ...p, cash: 0 } : p)),
    };
    s = applyMallak(s, { type: 'roll', seat: 0 }, dice(1, 2));
    expect(s.phase).toBe('debt');
    s = applyMallak(s, { type: 'mortgage', seat: 0, square: 39 }, dice(1));
    expect(s.phase).toBe('end');
    expect(s.mortgaged[39]).toBe(true);
    expect(s.players[0]!.cash).toBe(200 - cityRents(3)[0]);
  });

  it('declining starts an auction; the highest bidder pays and owns it', () => {
    let s = game([0, 1, 2]);
    s = applyMallak(s, { type: 'roll', seat: 0 }, dice(1, 2));
    s = applyMallak(s, { type: 'decline', seat: 0 }, dice(1));
    expect(s.phase).toBe('auction');
    expect(actor(s)).toBe(1);
    s = applyMallak(s, { type: 'bid', seat: 1, amount: 30 }, dice(1));
    expect(actor(s)).toBe(2);
    expect(() => applyMallak(s, { type: 'bid', seat: 2, amount: 35 }, dice(1))).toThrow(MallakError);
    s = applyMallak(s, { type: 'pass', seat: 2 }, dice(1));
    expect(actor(s)).toBe(0);
    s = applyMallak(s, { type: 'pass', seat: 0 }, dice(1));
    expect(s.phase).toBe('end');
    expect(s.owner[3]).toBe(1);
    expect(s.players[1]!.cash).toBe(START_CASH - 30);
  });

  it('doubles roll again; three doubles go to jail; jail exits', () => {
    let s = game([0, 1]);
    s = applyMallak(s, { type: 'roll', seat: 0 }, dice(2, 2)); // 4 الزكاة
    expect(s.phase).toBe('roll');
    s = applyMallak(s, { type: 'roll', seat: 0 }, dice(3, 3)); // 10 السجن (زيارة)
    expect(s.players[0]!.inJail).toBe(false);
    s = applyMallak(s, { type: 'roll', seat: 0 }, dice(1, 1));
    expect(s.players[0]!.inJail).toBe(true);
    expect(s.players[0]!.pos).toBe(JAIL);
    expect(s.phase).toBe('end');
    s = applyMallak(s, { type: 'endTurn', seat: 0 }, dice(1));
    s = applyMallak(s, { type: 'roll', seat: 1 }, dice(1, 2));
    s = applyMallak(s, s.phase === 'buy' ? { type: 'buy', seat: 1 } : { type: 'endTurn', seat: 1 }, dice(1));
    if (s.phase === 'end') s = applyMallak(s, { type: 'endTurn', seat: 1 }, dice(1));
    // في السجن: يدفع 50 ويرمي عادي
    s = applyMallak(s, { type: 'payJail', seat: 0 }, dice(1));
    expect(s.players[0]!.inJail).toBe(false);
    expect(s.phase).toBe('roll');
  });

  it('go to jail square, and three failed tries force the 50 fine', () => {
    let s = game([0, 1]);
    s = { ...s, players: s.players.map((p) => (p && p.seat === 0 ? { ...p, pos: 25 } : p)) };
    s = applyMallak(s, { type: 'roll', seat: 0 }, dice(2, 3)); // 30 روح للسجن
    expect(s.players[0]!.inJail).toBe(true);
    const cash = s.players[0]!.cash;
    for (let k = 0; k < 2; k++) {
      s = { ...s, turn: 0, phase: 'roll' };
      s = applyMallak(s, { type: 'roll', seat: 0 }, dice(1, 2));
      expect(s.players[0]!.inJail).toBe(true);
    }
    s = { ...s, turn: 0, phase: 'roll' };
    s = applyMallak(s, { type: 'roll', seat: 0 }, dice(1, 2));
    expect(s.players[0]!.inJail).toBe(false);
    expect(s.players[0]!.pos).toBe(13);
    expect(s.players[0]!.cash).toBeLessThanOrEqual(cash - 50);
  });

  it('builds evenly only on a full group, and the tower is the fifth', () => {
    let s = game([0, 1]);
    const g = groupSquares(0);
    s = { ...s, owner: s.owner.map((o, i) => (g.includes(i) ? 0 : o)) };
    expect(canBuild(s, 0, 1)).toBe(true);
    s = applyMallak(s, { type: 'build', seat: 0, square: 1 }, dice(1));
    expect(canBuild(s, 0, 1)).toBe(false);
    expect(() => applyMallak(s, { type: 'mortgage', seat: 0, square: 3 }, dice(1))).toThrow(MallakError);
    for (let k = 0; k < 9; k++) s = applyMallak(s, { type: 'build', seat: 0, square: k % 2 === 0 ? 3 : 1 }, dice(1));
    expect(s.houses[1]).toBe(5);
    expect(s.houses[3]).toBe(5);
    expect(rentOf(s, 1, 7)).toBe(cityRents(1)[5]);
  });

  it('trade: offer, accept moves squares and cash; reject keeps everything', () => {
    let s = game([0, 1]);
    s = { ...s, owner: s.owner.map((o, i) => (i === 1 ? 0 : i === 6 ? 1 : o)) };
    const offer = { to: 1, give: [1], get: [6], giveCash: 50, getCash: 0, giveCards: 0, getCards: 0 };
    s = applyMallak(s, { type: 'propose', seat: 0, offer }, dice(1));
    expect(s.phase).toBe('trade');
    expect(actor(s)).toBe(1);
    const accepted = applyMallak(s, { type: 'accept', seat: 1 }, dice(1));
    expect(accepted.owner[1]).toBe(1);
    expect(accepted.owner[6]).toBe(0);
    expect(accepted.players[1]!.cash).toBe(START_CASH + 50);
    expect(accepted.phase).toBe('roll');
    const rejected = applyMallak(s, { type: 'reject', seat: 1 }, dice(1));
    expect(rejected.owner[1]).toBe(0);
    expect(rejected.phase).toBe('roll');
    expect(typeof tradeScore(s, s.trade!)).toBe('number');
  });

  it('describes squares for the screen reader', () => {
    const s = game([0, 1]);
    expect(squareInfo(s, 39, ['أ', 'ب'], 0)).toContain('طريق الملك فهد');
    expect(squareInfo(s, 0, ['أ', 'ب'], 0)).toContain('هنا: أنت و');
  });

  it('bots play full games to the end with 2 to 6 players (one winner, money never negative)', () => {
    for (let n = 2; n <= 6; n++) {
      for (let seed = 1; seed <= 6; seed++) {
        const rng = seededRng(seed * 10 + n);
        let s = newGame(rng, Array.from({ length: n }, (_, i) => i));
        let steps = 0;
        while (s.phase !== 'over' && steps < 5000) {
          const a = mallakBotAction(s);
          expect(a).not.toBeNull();
          s = applyMallak(s, a!, rng);
          for (const x of s.seats) expect(s.players[x]!.cash).toBeGreaterThanOrEqual(0);
          steps++;
        }
        expect(s.phase).toBe('over');
        expect(alive(s)).toHaveLength(1);
        expect(s.winner).toBe(alive(s)[0]);
      }
    }
  });
});
