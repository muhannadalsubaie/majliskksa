import { describe, expect, it } from 'vitest';
import { seededRng } from './baloot/testing';
import { addBot, allowedPlayers, changeGame, join, newTable, nextAutoStep, runAutoStep, startAny, viewFor, type TableData } from './table';
import { parseMallak } from './games';
import type { MallakUi } from './gameUi';

describe('mallak on tables', () => {
  it('changing to mallak gives 6 seats, back to another game keeps 4 (extra players become spectators)', () => {
    let t: TableData = newTable('t1', { uid: 'u1', username: 'مهند' }, false, 0);
    expect(t.seats).toHaveLength(4);
    t = changeGame(t, 'mallak', 'classic');
    expect(t.seats).toHaveLength(6);
    expect(allowedPlayers(t)).toEqual([2, 3, 4, 5, 6]);
    for (const [i, name] of ['أ', 'ب', 'ج', 'د', 'هـ'].entries()) t = join(t, { uid: `p${i}`, username: name }).table;
    expect(t.seats.filter(Boolean)).toHaveLength(6);
    t = changeGame(t, 'ludo', 'classic');
    expect(t.seats).toHaveLength(4);
    expect(t.seats.filter(Boolean)).toHaveLength(4);
    expect(t.spectators.map((m) => m.uid)).toEqual(['p3', 'p4']);
  });

  it('starts with 6 players and bots play it to the end; the view has buttons for whoever acts', () => {
    const rng = seededRng(11);
    let t: TableData = newTable('t1', { uid: 'u1', username: 'مهند' }, false, 0, 'mallak');
    for (let s = 1; s < 6; s++) t = addBot(t, s as 1, rng);
    t = startAny(t, rng).table;
    expect(t.mallak?.seats).toEqual([0, 1, 2, 3, 4, 5]);
    // المالك نخليه روبوت عشان تخلص اللعبة
    t = { ...t, seats: t.seats.map((m, i) => (i === 0 ? { uid: 'bot-x', username: 'روبوت', isBot: true } : m)) };
    let steps = 0;
    while (t.mallak!.phase !== 'over' && steps < 6000) {
      const step = nextAutoStep(t, rng);
      if (!step) { t = { ...t, hold: undefined }; continue; }
      t = runAutoStep({ ...t, hold: undefined }, step, rng).table;
      steps++;
    }
    expect(t.mallak!.phase).toBe('over');
    const v = viewFor(t, 'u1');
    expect(v.kind).toBe('mallak');
    expect((v.ui as MallakUi).squares).toHaveLength(40);
  });

  it('parses client actions safely', () => {
    expect(parseMallak({ type: 'roll' }, 2)).toEqual({ type: 'roll', seat: 2 });
    expect(parseMallak({ type: 'bid', amount: 50 }, 1)).toEqual({ type: 'bid', seat: 1, amount: 50 });
    expect(parseMallak({ type: 'bid', amount: -5 }, 1)).toBeNull();
    expect(parseMallak({ type: 'build', square: 99 }, 1)).toBeNull();
    expect(parseMallak({ type: 'propose', offer: { to: 3, give: [1], get: [6], giveCash: 20 } }, 0)).toEqual({
      type: 'propose', seat: 0, offer: { to: 3, give: [1], get: [6], giveCash: 20, getCash: 0, giveCards: 0, getCards: 0 },
    });
  });
});
