import { describe, expect, it } from 'vitest';
import { seededRng } from './baloot/testing';
import { addBot, changeGame, join, leave, newTable, nextAutoStep, startAny, stopGame, viewFor } from './table';
import { BETA_KINDS, STAGING_KINDS, otherActive, scoreSummary } from './games';

const owner = { uid: 'o', username: 'المالك' };

function bowlingTable() {
  let t = changeGame(newTable('t1', owner, false, 0), 'bowling', 'classic');
  t = join(t, { uid: 'a', username: 'علي' }).table;
  return t;
}

describe('bowling tables', () => {
  it('is a staging-only kind, not a beta game', () => {
    expect(STAGING_KINDS).toEqual(['bowling', 'chess', 'lono', 'n99', 'farkle', 'scopa', 'pool']);
    expect(BETA_KINDS).not.toContain('bowling');
    expect(BETA_KINDS).not.toContain('chess');
  });

  it('starts with humans and bots, keeps the turn order and has no table auto steps', () => {
    let t = bowlingTable();
    t = addBot(t, 3, seededRng(1));
    const r = startAny(t, seededRng(2));
    const b = r.table.bowling!;
    expect(b.over).toBe(false);
    expect(b.no).toBe(1);
    expect(b.room).toMatch(/^[0-9a-z]+$/);
    expect(b.names).toHaveLength(r.table.seats.filter(Boolean).length);
    expect(b.seats.map((i) => r.table.seats[i]!.username)).toEqual(b.names);
    expect(r.table.seats[b.seats.at(-1)!]?.isBot).toBe(true);
    expect(otherActive(r.table)).toBe(true);
    expect(nextAutoStep(r.table, seededRng(3))).toBeNull();
    expect(() => addBot(r.table, 2)).toThrow();
    const v = viewFor(r.table, 'a');
    expect(v.bowling?.room).toBe(b.room);
    // the list shows totals once the room reports them
    const scored = { ...r.table, bowling: { ...b, totals: [30, 12, 7] } };
    expect(scoreSummary(scored)).toContain('30');
  });

  it('needs at least two players, and a leaver mid-match becomes a bot', () => {
    const alone = changeGame(newTable('t1', owner, false, 0), 'bowling', 'classic');
    expect(() => startAny(alone, seededRng(1))).toThrow();
    const t = startAny(bowlingTable(), seededRng(2)).table;
    const r = leave(t, 'a', seededRng(3));
    expect(r.botReplaced).toBe(true);
  });

  it('stopping or switching games clears the match', () => {
    const t = startAny(bowlingTable(), seededRng(2)).table;
    expect(stopGame(t).bowling).toBeNull();
    expect(changeGame(t, 'domino', 'classic').bowling).toBeNull();
    // a finished match is no longer active, and a new one gets a new room
    const over = { ...t, bowling: { ...t.bowling!, over: true } };
    expect(otherActive(over)).toBe(false);
    const again = startAny(over, seededRng(9)).table.bowling!;
    expect(again.no).toBe(2);
    expect(again.room).not.toBe(t.bowling!.room);
  });
});
