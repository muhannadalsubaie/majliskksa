import { describe, expect, it } from 'vitest';
import { earlyMatches, lockTour, cleanSpec, recordTourResult, roundKey, setRoundTime, type Tour } from './tour';
import { earlyDeclined, newTourTable } from './tourTable';

const HOUR = 3600_000;
function mk(now: number, extra: Record<string, unknown> = {}): Tour {
  const spec = cleanSpec({ name: 'ب', kind: 'chess', teamSize: 1, format: 'knockout', startAt: now + HOUR, dayFrom: 0, dayTo: 24, slotMins: 60, ...extra }, now);
  if (typeof spec === 'string') throw new Error(spec);
  const players = ['u1', 'u2', 'u3', 'u4'].map((uid) => ({ uid, name: uid, st: 'a' as const }));
  return { id: 't', owner: { uid: 'u1', name: 'u1' }, spec, players, entrants: [], matches: [], phase: 'invite', created: now, inviteBy: now + HOUR, month: '2026-12' };
}

describe('البطولة: البداية بدري ومواعيد الجولات', () => {
  // ٢:٠٠ ظهر بتوقيت السعودية
  const now = Date.UTC(2026, 11, 20, 11, 0);
  it('النهائي ينفتح بدري لما يخلص نصف النهائي الاثنين', () => {
    let t = lockTour(mk(now), now, () => 0.3);
    const semis = t.matches.filter((m) => m.round === 0);
    expect(semis).toHaveLength(2);
    expect(earlyMatches(t, now)).toHaveLength(0);
    t = recordTourResult(t, semis[0].id, { win: 'a', score: [1, 0], games: [1, 0] });
    expect(earlyMatches(t, now + 1.2 * HOUR)).toHaveLength(0);
    t = recordTourResult(t, semis[1].id, { win: 'b', score: [0, 1], games: [0, 1] });
    const e = earlyMatches(t, now + 1.3 * HOUR);
    // النهائي ومباراة المركز الثالث مع بعض
    expect(e).toHaveLength(2);
    expect(e.map((m) => m.stage).sort()).toEqual(['K', 'T']);
    expect(e.every((m) => roundKey(t, m) === 'K0')).toBe(true);
  });
  it('المنظّم يحدد موعد النهائي من الإنشاء ويغيره بعدين', () => {
    const fin = now + 26 * HOUR;
    let t = lockTour(mk(now, { roundAt: { K0: fin } }), now, () => 0.3);
    expect(t.matches.find((m) => roundKey(t, m) === 'K0')!.at).toBe(fin);
    const later = now + 30 * HOUR;
    const r = setRoundTime(t, 'K0', later, now);
    expect(typeof r).not.toBe('string');
    t = r as Tour;
    expect(t.matches.find((m) => roundKey(t, m) === 'K0')!.at).toBe(later);
    expect(setRoundTime(t, 'K0', now + 60_000, now)).toBeTypeOf('string');
  });
  it('الصوت والكتابة من المنظّم', () => {
    expect(mk(now, { voice: true, chat: false }).spec.voice).toBe(true);
    expect(mk(now).spec.chat).toBe(false);
  });
  it('كلهم ردوا وفيه «لا»: تنقفل', () => {
    const info = { tourId: 't', matchId: 'K1-0', tourName: 'ب', label: 'النهائي', kind: 'chess' as const, teamSize: 1 as const,
      a: { name: 'a', uids: ['u1'], names: ['a'] }, b: { name: 'b', uids: ['u2'], names: ['b'] }, members: ['u1', 'u2'], at: now + HOUR, bestOf: 1 as const,
      turnLimit: 10, pro: { manualProjects: false, qaid: false, sawa: true, autoLast: true }, watch: 'all' as const, early: true };
    const t = newTourTable('x', info, now);
    expect(earlyDeclined({ ...t, tour: { ...t.tour!, ready: ['u1'], no: [] } })).toBe(false);
    expect(earlyDeclined({ ...t, tour: { ...t.tour!, ready: ['u1'], no: ['u2'] } })).toBe(true);
  });
});

describe('البطولة: خيارات اللعبة من المنظّم', () => {
  const now = Date.UTC(2026, 11, 20, 11, 0);
  const info = (kind: 'farkle' | 'n99' | 'scopa' | 'tarneeb', gameOpts: Record<string, number>) => ({
    tourId: 't', matchId: 'm', tourName: 'ب', label: 'النهائي', kind, teamSize: (kind === 'tarneeb' ? 2 : 1) as 1 | 2,
    a: { name: 'a', uids: ['u1', 'u3'], names: ['a', 'c'] }, b: { name: 'b', uids: ['u2', 'u4'], names: ['b', 'd'] }, members: [], at: now, bestOf: 1 as const,
    turnLimit: 0, pro: { manualProjects: false, qaid: false, sawa: true, autoLast: true }, watch: 'all' as const, gameOpts,
  });
  it('تنظيف الخيارات', () => {
    const s = cleanSpec({ name: 'ب', kind: 'farkle', teamSize: 1, format: 'knockout', dayFrom: 0, dayTo: 24, slotMins: 60, gameOpts: { target: 5000, entry: 9000, bad: 3 } }, now);
    expect(typeof s === 'string' ? s : s.gameOpts).toEqual({ target: 5000, entry: 5000 });
  });
  it('تنطبق على الطاولة', () => {
    expect(newTourTable('x', info('farkle', { target: 5000, entry: 300, three: 1 }), now).gopts).toMatchObject({ target: 5000, entry: 300, three: true });
    const n = newTourTable('x', info('n99', { mode: 1, lives: 5 }), now);
    expect(n.variant).toBe('move');
    expect(n.gopts).toMatchObject({ lives: 5 });
    expect(newTourTable('x', info('scopa', { target: 16 }), now).gopts).toMatchObject({ target: 16 });
    expect(newTourTable('x', info('tarneeb', { target: 41 }), now).tarneebTarget).toBe(41);
  });
});
