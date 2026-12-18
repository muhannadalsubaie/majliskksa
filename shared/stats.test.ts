import { describe, expect, it } from 'vitest';
import { addResult, medalOf, monthKey, prevMonthKey, statChanges, statEntries } from './stats';
import type { TableData } from './table';

const m = (uid: string, isBot = false) => ({ uid, username: uid, isBot });
const base = (seats: ReturnType<typeof m>[], bowling: TableData['bowling']) =>
  ({ id: 'x', ownerUid: 'a', isPrivate: false, createdAt: 0, seats, spectators: [], paid: [], game: null, botCount: 0, kind: 'bowling', bowling }) as unknown as TableData;

describe('stats', () => {
  it('month key uses Riyadh midnight', () => {
    expect(monthKey(Date.UTC(2026, 11, 31, 20, 59))).toBe('2026-12');
    expect(monthKey(Date.UTC(2026, 11, 31, 21, 0))).toBe('2027-01');
    expect(prevMonthKey(Date.UTC(2027, 0, 5))).toBe('2026-12');
  });
  it('streak, draws and medals', () => {
    let s = addResult(undefined, 'w');
    s = addResult(s, 'w'); s = addResult(s, 'd'); s = addResult(s, 'w');
    expect(s).toMatchObject({ p: 4, w: 3, d: 1, cur: 3, best: 3 });
    s = addResult(s, 'l');
    expect(s).toMatchObject({ cur: 0, best: 3, l: 1 });
    expect([medalOf(2), medalOf(3), medalOf(5), medalOf(10)]).toEqual([0, 1, 2, 3]);
  });
  it('needs humans on both sides', () => {
    const t = base([m('a'), m('b', true)], { no: 1, over: true, totals: [100, 50], theme: '', room: '', names: [], seats: [0, 1] });
    expect(statEntries(t, { winners: [0] })).toEqual([]);
    const t2 = base([m('a'), m('b'), m('c', true)], null);
    expect(statEntries(t2, { winners: [0] }).map((e) => e.res)).toEqual(['w', 'l']);
  });
  it('bowling match end and leaving mid-match', () => {
    const live = base([m('a'), m('b'), m('c')], { no: 1, over: false, totals: [], theme: '', room: '', names: [], seats: [0, 1, 2] });
    const done = base([m('a'), m('b'), m('c')], { no: 1, over: true, totals: [120, 90, 120], theme: '', room: '', names: [], seats: [0, 1, 2] });
    expect(statChanges(live, done)?.entries.map((e) => `${e.uid}${e.res}`)).toEqual(['aw', 'cw', 'bl']);
    const left = base([m('a'), m('bot', true), m('c')], live.bowling);
    expect(statChanges(live, left)?.entries).toEqual([{ uid: 'b', username: 'b', res: 'l' }]);
    expect(statChanges(done, done)).toBeNull();
  });
});
