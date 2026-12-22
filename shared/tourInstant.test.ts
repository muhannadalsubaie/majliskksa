import { describe, expect, it } from 'vitest';
import { cleanSpec, dueMatches, earlyMatches, instantCount, isBotUid, lockTour, recordTourResult, INSTANT_START_MS, type Tour } from './tour';
import { allReady, markStarted, newTourTable, tourDeadline } from './tourTable';
import { awayMs } from './table';

const NOW = Date.UTC(2026, 11, 20, 12, 0);
let seed = 3;
const rng = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };

function instant(accepted: number, seats: number, format: 'league' | 'knockout' | 'groups' = 'knockout', teamSize: 1 | 2 = 1): Tour {
  const spec = cleanSpec({ name: 'فورية', kind: teamSize === 2 ? 'baloot' : 'chess', teamSize, format, instant: true, seats, bestOf: 3 }, NOW);
  if (typeof spec === 'string') throw new Error(spec);
  const players = Array.from({ length: accepted }, (_, i) => ({ uid: `u${i}`, name: `لاعب${i}`, st: 'a' as const }));
  return { id: 't', owner: { uid: 'u0', name: 'لاعب0' }, spec, players, entrants: [], matches: [], phase: 'invite', created: NOW, inviteBy: NOW + 15 * 60_000, month: '2026-12' };
}

describe('instant tournaments', () => {
  it('spec: seats 4/8/16, league up to 8, no schedule', () => {
    const s = cleanSpec({ name: 'x', kind: 'chess', teamSize: 1, format: 'knockout', instant: true, seats: 8 }, NOW);
    expect(typeof s).toBe('object');
    if (typeof s === 'object') { expect(s.instant).toBe(true); expect(s.seats).toBe(8); expect(s.postpone).toBe(false); }
    expect(typeof cleanSpec({ name: 'x', kind: 'chess', teamSize: 1, format: 'knockout', instant: true, seats: 5 }, NOW)).toBe('string');
    expect(typeof cleanSpec({ name: 'x', kind: 'chess', teamSize: 1, format: 'league', instant: true, seats: 16 }, NOW)).toBe('string');
  });

  it('starts 3 minutes after lock (tables 10 seconds before), all first matches at once', () => {
    const t = lockTour(instant(4, 4), NOW, rng);
    expect(t.phase).toBe('run');
    const first = t.matches.filter((m) => m.a && m.b);
    expect(first.length).toBe(2);
    for (const m of first) expect(m.at).toBe(NOW + INSTANT_START_MS);
    expect(dueMatches(t, NOW).length).toBe(0);
    expect(dueMatches(t, NOW + INSTANT_START_MS - 10_000).length).toBe(2);
    expect(earlyMatches(t, NOW)).toEqual([]);
  });

  it('bots fill the empty seats', () => {
    const t0 = instant(3, 8);
    expect(instantCount(t0)).toBe(3);
    const t = lockTour({ ...t0, bots: true }, NOW, rng);
    expect(t.entrants.length).toBe(8);
    expect(t.entrants.filter((e) => e.uids.every(isBotUid)).length).toBe(5);
  });

  it('draw: byes when the count is short (knockout)', () => {
    const t = lockTour(instant(5, 8), NOW, rng);
    expect(t.entrants.length).toBe(5);
    expect(t.phase).toBe('run');
  });

  it('teams: a player without a partner gets a bot', () => {
    const t = lockTour(instant(5, 4, 'knockout', 2), NOW, rng);
    expect(t.entrants.length).toBe(3);
    expect(t.entrants.some((e) => e.uids.some(isBotUid) && e.uids.some((u) => !isBotUid(u)))).toBe(true);
  });

  it('league: one match at a time per player', () => {
    let t = lockTour(instant(4, 4, 'league'), NOW, rng);
    const due = dueMatches(t, NOW + 60 * 60_000);
    const ids = due.flatMap((m) => [m.a, m.b]);
    expect(new Set(ids).size).toBe(ids.length);
    // يلعبون كلهم لين النهاية
    for (let i = 0; i < 50 && t.phase === 'run'; i++) {
      const m = t.matches.find((x) => x.st !== 'done' && x.a && x.b);
      if (!m) break;
      t = recordTourResult(t, m.id, { win: 'a', score: [1, 0], games: [2, 0] });
    }
    expect(t.phase).toBe('done');
  });

  it('table: bots seated, auto start countdown, no absence forfeit, 2 min away', () => {
    const t = newTourTable('tb', {
      tourId: 't', matchId: 'm', tourName: 'فورية', label: 'النهائي', kind: 'chess', teamSize: 1,
      a: { name: 'لاعب0', uids: ['u0'], names: ['لاعب0'] }, b: { name: 'روبوت ١', uids: ['bot:1'], names: ['روبوت ١'] },
      members: ['u0'], at: NOW + 10_000, bestOf: 1, turnLimit: 30, pro: { manualProjects: false, qaid: false, sawa: false, autoLast: false }, watch: 'all', instant: true,
    }, NOW);
    expect(t.seats[1]?.isBot).toBe(true);
    expect(t.tour?.nextAt).toBe(NOW + 10_000);
    expect(allReady({ ...t, tour: { ...t.tour!, ready: ['u0'] } })).toBe(true);
    expect(tourDeadline(t, NOW + 3600_000)).toBeNull();
    expect(awayMs(t)).toBe(2 * 60_000 - 20_000);
    const s = markStarted(t);
    expect(s.tour?.seatSide).toEqual([0, 1]);
  });
});
