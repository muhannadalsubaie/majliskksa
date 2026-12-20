import { describe, expect, it } from 'vitest';
import { cleanSpec, dueMatches, isBotUid, pickAnswer, pickCancel, pickFill, pickInit, pickOpen, pickRequest, recordTourResult, INSTANT_START_MS, type Tour } from './tour';

const NOW = Date.UTC(2026, 11, 20, 12, 0);
let seed = 7;
const rng = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };

function tour(format: 'league' | 'knockout' | 'groups' = 'knockout', seats = 4, players = 8, accepted = 0): Tour {
  const spec = cleanSpec({ name: 'شركاء', kind: 'baloot', teamSize: 2, format, instant: true, seats, pick: true, draw: true }, NOW);
  if (typeof spec === 'string') throw new Error(spec);
  const ps = Array.from({ length: players }, (_, i) => ({ uid: `u${i}`, name: `لاعب${i}`, st: (i < accepted ? 'a' : 'p') as 'a' | 'p' }));
  return pickInit({ id: 't', owner: { uid: 'u0', name: 'لاعب0' }, spec, players: ps, entrants: [], matches: [], phase: 'invite', created: NOW, inviteBy: NOW + 15 * 60_000, month: '2026-12' }, NOW);
}
const ok = (r: Tour | string): Tour => { if (typeof r === 'string') throw new Error(r); return r; };

describe('instant tournaments: players pick partners', () => {
  it('spec: pick only for instant team games, and no draw', () => {
    const t = tour();
    expect(t.spec.pick).toBe(true);
    expect(t.spec.draw).toBe(false);
    const solo = cleanSpec({ name: 'x', kind: 'chess', teamSize: 1, format: 'knockout', instant: true, seats: 4, pick: true }, NOW);
    expect(typeof solo === 'object' && solo.pick).toBeFalsy();
  });

  it('empty slots from the start: first two teams play each other', () => {
    const t = tour();
    expect(t.phase).toBe('run');
    expect(t.entrants.length).toBe(4);
    const r1 = t.matches.filter((m) => m.round === 0);
    expect(r1.map((m) => [m.a, m.b].sort())).toEqual([['e0', 'e1'], ['e2', 'e3']]);
    expect(dueMatches(t, NOW + 60_000)).toEqual([]);
  });

  it('request → accept makes a fixed team; two teams start their match in 10 seconds', () => {
    let t = tour('knockout', 4, 8, 2);
    t = ok(pickRequest(t, 'u0', 'u2', NOW));
    expect(t.teamReqs?.length).toBe(1);
    // ما يقدر يرسل طلبين بنفس الوقت
    expect(pickRequest(t, 'u0', 'u3', NOW)).toBe('عندك طلب ينتظر الرد، ألغه أول');
    // u2 ما وافق على البطولة للحين: موافقته على الشراكة تدخله البطولة
    t = ok(pickAnswer(t, 'u2', 'u0', true, NOW));
    expect(t.players.find((p) => p.uid === 'u2')?.st).toBe('a');
    expect(t.entrants[0].uids).toEqual(['u0', 'u2']);
    expect(pickRequest(t, 'u0', 'u3', NOW)).toBe('عندك شريك');
    t = ok(pickRequest(t, 'u1', 'u3', NOW + 1000));
    t = ok(pickAnswer(t, 'u3', 'u1', true, NOW + 2000));
    expect(t.entrants[1].uids).toEqual(['u1', 'u3']);
    expect(dueMatches(t, NOW + 2000 + INSTANT_START_MS - 5 * 60_000 - 1).length).toBeLessThanOrEqual(1);
    const due = dueMatches(t, NOW + 2000 + INSTANT_START_MS);
    expect(due.map((m) => [m.a, m.b].sort())).toEqual([['e0', 'e1']]);
    expect(due[0].at).toBe(NOW + 2000 + INSTANT_START_MS);
  });

  it('refusal: the asker picks someone else and cannot ask the same player again', () => {
    let t = tour('knockout', 4, 8, 3);
    t = ok(pickRequest(t, 'u0', 'u1', NOW));
    t = ok(pickAnswer(t, 'u1', 'u0', false, NOW));
    expect(t.teamReqs).toEqual([]);
    expect(pickRequest(t, 'u0', 'u1', NOW)).toBe('لاعب1 رفض طلبك قبل');
    t = ok(pickRequest(t, 'u0', 'u2', NOW));
    t = ok(pickCancel(t, 'u0'));
    expect(t.teamReqs).toEqual([]);
  });

  it('both asked each other: team right away', () => {
    let t = tour('knockout', 4, 8, 2);
    t = ok(pickRequest(t, 'u1', 'u0', NOW));
    t = ok(pickRequest(t, 'u0', 'u1', NOW));
    expect(t.teams).toEqual([['u1', 'u0']]);
    expect(t.entrants[0].uids.length).toBe(2);
  });

  it('after 5 minutes: singles drawn together, odd one with a bot, empty slots bot teams', () => {
    let t = tour('knockout', 4, 8, 5);
    t = ok(pickRequest(t, 'u0', 'u1', NOW));
    t = ok(pickAnswer(t, 'u1', 'u0', true, NOW));
    t = pickFill(t, NOW + 5 * 60_000, rng);
    expect(pickOpen(t)).toBe(false);
    expect(t.entrants.every((e) => e.uids.length === 2)).toBe(true);
    const humans = t.entrants.flatMap((e) => e.uids).filter((u) => !isBotUid(u)).sort();
    expect(humans).toEqual(['u0', 'u1', 'u2', 'u3', 'u4']);
    expect(t.entrants.filter((e) => e.uids.every(isBotUid)).length).toBe(1);
    // ما ردوا: ما يقدرون يدخلون بعد
    expect(pickRequest(t, 'u2', 'u5', NOW)).toBe('انتهى وقت اختيار الشركاء');
  });

  it('nobody accepted after 5 minutes: cancelled', () => {
    expect(pickFill(tour(), NOW + 5 * 60_000, rng).phase).toBe('cancel');
  });

  it('groups of 8: first four teams share a group; league: any two ready teams play', () => {
    const g = tour('groups', 8, 16);
    expect(g.groups).toEqual([['e0', 'e1', 'e2', 'e3'], ['e4', 'e5', 'e6', 'e7']]);
    let l = tour('league', 4, 8, 4);
    l = ok(pickRequest(l, 'u0', 'u1', NOW)); l = ok(pickAnswer(l, 'u1', 'u0', true, NOW));
    l = ok(pickRequest(l, 'u2', 'u3', NOW)); l = ok(pickAnswer(l, 'u3', 'u2', true, NOW));
    const due = dueMatches(l, NOW + INSTANT_START_MS);
    expect(due.length).toBe(1);
    // الدور الجاي بعد النتيجة
    const done = recordTourResult(l, due[0].id, { win: 'a', score: [152, 80] });
    expect(done.matches.find((m) => m.id === due[0].id)?.st).toBe('done');
  });
});
