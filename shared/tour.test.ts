import { describe, expect, it } from 'vitest';
import { cleanSpec, lockTour, recordTourResult, roundRobin, seedOrder, slotTimes, standings, dueMatches, requestPostpone, answerPostpone, matchLabel, type Tour } from './tour';

const NOW = Date.UTC(2026, 11, 20, 12, 0); // 15:00 الرياض
let seed = 7;
const rng = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };

function tour(n: number, format: 'league' | 'knockout' | 'groups', teamSize: 1 | 2 = 2): Tour {
  const spec = cleanSpec({ name: 'كأس المجلس', kind: teamSize === 2 ? 'baloot' : 'chess', teamSize, format, startAt: NOW + 3600_000, dayFrom: 20, dayTo: 24, slotMins: 60, postpone: true }, NOW);
  if (typeof spec === 'string') throw new Error(spec);
  const players = Array.from({ length: n * teamSize }, (_, i) => ({ uid: `u${i}`, name: `لاعب${i}`, st: 'a' as const }));
  const teams = teamSize === 2 ? Array.from({ length: n }, (_, i) => [`u${2 * i}`, `u${2 * i + 1}`]) : undefined;
  return { id: 't', owner: { uid: 'u0', name: 'لاعب0' }, spec, players, teams, entrants: [], matches: [], phase: 'invite', created: NOW, inviteBy: NOW, month: '2026-12' };
}

/** يلعب كل المباريات المتاحة: الطرف a يفوز دايماً */
function playAll(t0: Tour): Tour {
  let t = t0;
  for (let i = 0; i < 300 && t.phase === 'run'; i++) {
    const m = t.matches.find((x) => x.st !== 'done' && x.a && x.b);
    if (!m) break;
    t = recordTourResult(t, m.id, { win: 'a', score: [152, 100] });
  }
  return t;
}

describe('tour', () => {
  it('round robin: everyone meets everyone once', () => {
    for (const n of [4, 5, 10, 15]) {
      const r = roundRobin([...Array(n).keys()].map(String));
      expect(r.length).toBe(n % 2 ? n : n - 1);
      const pairs = new Set(r.flat().map(([a, b]) => [a, b].sort().join('-')));
      expect(pairs.size).toBe((n * (n - 1)) / 2);
      for (const round of r) expect(new Set(round.flat()).size).toBe(round.length * 2);
    }
  });

  it('seed order keeps top seeds apart', () => {
    expect(seedOrder(8)).toEqual([0, 7, 3, 4, 1, 6, 2, 5]);
  });

  it('slots stay inside play hours and roll to next day', () => {
    const times = slotTimes({ dayFrom: 20, dayTo: 24, slotMins: 60 }, NOW, 6);
    const hours = times.map((t) => new Date(t + 3 * 3600_000).getUTCHours());
    expect(hours).toEqual([20, 21, 22, 23, 20, 21]);
  });

  it('league of 10 teams finishes with a champion', () => {
    const t = lockTour(tour(10, 'league'), NOW, rng);
    expect(t.matches.length).toBe(45);
    const done = playAll(t);
    expect(done.phase).toBe('done');
    expect(done.champ).toBeTruthy();
    expect(done.second).toBeTruthy();
  });

  it('knockout of 10 gives byes and a final', () => {
    const t = lockTour(tour(10, 'knockout'), NOW, rng);
    expect(t.matches.filter((m) => m.bye).length).toBe(6);
    const done = playAll(t);
    expect(done.phase).toBe('done');
    const final = done.matches.find((m) => matchLabel(done, m) === 'النهائي')!;
    expect(done.champ).toBe(final.a);
    expect(done.second).toBe(final.b);
  });

  it('groups of 15 then knockout', () => {
    const t = lockTour(tour(15, 'groups'), NOW, rng);
    expect(t.groups!.length).toBe(4);
    expect(t.groups!.map((g) => g.length).sort()).toEqual([3, 4, 4, 4]);
    const done = playAll(t);
    expect(done.phase).toBe('done');
    expect(done.champ).toBeTruthy();
  });

  it('teams drop when a member did not accept; solo games', () => {
    const t0 = tour(4, 'knockout');
    t0.players[1].st = 'd';
    const t = lockTour(t0, NOW, rng);
    expect(t.entrants.length).toBe(3);
    const solo = lockTour(tour(6, 'league', 1), NOW, rng);
    expect(solo.entrants.length).toBe(6);
  });

  it('standings tie-break by head to head then diff', () => {
    const ms = [
      { id: '1', stage: 'L' as const, round: 0, a: 'x', b: 'y', at: 0, bestOf: 1 as const, st: 'done' as const, win: 'a' as const, score: [152, 150] as [number, number] },
      { id: '2', stage: 'L' as const, round: 1, a: 'y', b: 'z', at: 0, bestOf: 1 as const, st: 'done' as const, win: 'a' as const, score: [152, 20] as [number, number] },
      { id: '3', stage: 'L' as const, round: 2, a: 'z', b: 'x', at: 0, bestOf: 1 as const, st: 'done' as const, win: 'a' as const, score: [152, 10] as [number, number] },
    ];
    expect(standings(['x', 'y', 'z'], ms).map((r) => r.id)).toEqual(['y', 'z', 'x']);
  });

  it('due matches open 5 minutes before; postpone needs both sides', () => {
    const t = lockTour(tour(4, 'league'), NOW, rng);
    const first = t.matches[0];
    expect(dueMatches(t, first.at - 6 * 60_000)).toHaveLength(0);
    expect(dueMatches(t, first.at - 4 * 60_000).length).toBeGreaterThan(0);
    const p = requestPostpone(t, first.id, 'a', first.at + 20 * 60_000, NOW);
    expect(typeof p).not.toBe('string');
    expect(answerPostpone(p as Tour, first.id, 'a', true)).toBe('ما فيه طلب تأجيل');
    const ok = answerPostpone(p as Tour, first.id, 'b', true) as Tour;
    expect(ok.matches[0].at).toBe(first.at + 20 * 60_000);
    expect(requestPostpone(ok, first.id, 'a', first.at + 40 * 60_000, NOW)).toBe('المباراة تأجلت مرة قبل');
  });

  it('forfeit by both sides: nobody advances, opponent walks over', () => {
    let t = lockTour(tour(4, 'knockout'), NOW, rng);
    const r1 = t.matches.filter((m) => m.round === 0);
    t = recordTourResult(t, r1[0].id, { win: 'none', forfeit: true });
    t = recordTourResult(t, r1[1].id, { win: 'a' });
    expect(t.phase).toBe('done');
    expect(t.champ).toBe(r1[1].a);
  });
});
