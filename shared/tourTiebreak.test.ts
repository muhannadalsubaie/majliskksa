import { describe, expect, it } from 'vitest';
import { type Tour, cleanSpec, lockTour, recordTourResult, standings, matchLabel } from './tour';

const now = Date.UTC(2026, 11, 20, 15, 0);
function mk(raw: Record<string, unknown>, n: number): Tour {
  const spec = cleanSpec({ name: 'ك', kind: 'chess', teamSize: 1, dayFrom: 0, dayTo: 24, slotMins: 60, startAt: now + 3600_000, ...raw }, now);
  if (typeof spec === 'string') throw new Error(spec);
  const players = Array.from({ length: n }, (_, i) => ({ uid: `u${i}`, name: `ل${i}`, st: 'a' as const }));
  return { id: 't', owner: { uid: 'o', name: 'م' }, spec, players, entrants: [], matches: [], phase: 'invite', created: now, inviteBy: now, month: '2026-12' };
}
/** يلعب كل المباريات المفتوحة: الفايز حسب الدالة */
function playAll(t: Tour, pick: (a: string, b: string) => 'a' | 'b', stage?: string): Tour {
  for (;;) {
    const m = t.matches.find((x) => x.st === 'wait' && x.a && x.b && (!stage || x.stage === stage));
    if (!m) return t;
    t = recordTourResult(t, m.id, { win: pick(m.a!, m.b!), score: [10, 5], games: [1, 0] });
  }
}

describe('المباراة الفاصلة للتعادل', () => {
  it('الدوري: فريقين متعادلين في الأول ← مباراة فاصلة بدون نقاط تحدد البطل', () => {
    // ٤ فرق: e يفوز على الكل إلا اللي «تحت» منه بالترتيب الدائري ← نصنع تعادل بين اثنين في الصدارة
    let t = lockTour(mk({ format: 'league' }, 4), now, () => 0.5);
    const ids = t.entrants.map((e) => e.id);
    const [A, B, C, D] = ids;
    // A يفوز على C وD ويخسر من B، وB يفوز على A وD ويخسر من C، وC يخسر من A ويفوز على B وD... نخليها بسيطة:
    const wins: Record<string, string> = { [`${A}${B}`]: A, [`${A}${C}`]: A, [`${A}${D}`]: D, [`${B}${C}`]: B, [`${B}${D}`]: B, [`${C}${D}`]: C };
    const w = (a: string, b: string) => (wins[`${a}${b}`] ?? wins[`${b}${a}`]) === a ? 'a' : 'b';
    t = playAll(t, w, 'L');
    // A: فوزين، B: فوزين، C فوز، D فوز ← تعادل A وB في الصدارة
    // تعادل A وB في الصدارة، وC وD على المركز الثالث: فاصلتين مع بعض
    const x = t.matches.filter((m) => m.stage === 'X');
    expect(x).toHaveLength(2);
    const top = x.find((m) => m.a === A || m.b === A)!;
    const low = x.find((m) => m !== top)!;
    expect(new Set([top.a, top.b])).toEqual(new Set([A, B]));
    expect(new Set([low.a, low.b])).toEqual(new Set([C, D]));
    expect(matchLabel(t, top)).toBe('مباراة فاصلة');
    expect(t.phase).toBe('run');
    // B يفوز الفاصلة (مع إن A غلبه في الدوري)، والفاصلة ما تعطي نقاط
    t = recordTourResult(t, top.id, { win: top.a === B ? 'a' : 'b', score: [1, 0] });
    const st = standings(ids, t.matches);
    expect(st[0].id).toBe(B);
    expect(st[0].pts).toBe(4);
    expect(t.phase).toBe('run');
    t = recordTourResult(t, low.id, { win: low.a === D ? 'a' : 'b', score: [1, 0] });
    expect(t.phase).toBe('done');
    expect([t.champ, t.second, t.third]).toEqual([B, A, D]);
  });

  it('المجموعات: تعادل على التأهل ← فاصلة قبل خروج المغلوب', () => {
    let t = lockTour(mk({ format: 'groups' }, 4), now, () => 0.5);
    const g = t.groups![0];
    const [A, B, C, D] = g;
    const wins: Record<string, string> = { [`${A}${B}`]: A, [`${A}${C}`]: C, [`${A}${D}`]: A, [`${B}${C}`]: B, [`${B}${D}`]: B, [`${C}${D}`]: D };
    const w = (a: string, b: string) => (wins[`${a}${b}`] ?? wins[`${b}${a}`]) === a ? 'a' : 'b';
    t = playAll(t, w, 'G');
    // A فوزين، B فوزين، C فوز، D فوز: A وB متعادلين في الأول والثاني ← فاصلة، والنهائي ينتظر
    const x = t.matches.filter((m) => m.stage === 'X');
    expect(x).toHaveLength(1);
    expect(x[0].group).toBe(0);
    const fin = t.matches.find((m) => m.stage === 'K')!;
    expect(fin.a).toBeUndefined();
    t = recordTourResult(t, x[0].id, { win: x[0].a === B ? 'a' : 'b', score: [1, 0] });
    const fin2 = t.matches.find((m) => m.stage === 'K')!;
    expect(fin2.a).toBe(B);
    expect(fin2.b).toBe(A);
  });

  it('خروج المغلوب: مباراة المركز الثالث بين خاسرين نصف النهائي', () => {
    let t = lockTour(mk({ format: 'knockout' }, 4), now, () => 0.5);
    const third = t.matches.find((m) => m.stage === 'T')!;
    expect(third).toBeTruthy();
    expect(matchLabel(t, third)).toBe('مباراة المركز الثالث');
    t = playAll(t, () => 'a', 'K');
    const semis = t.matches.filter((m) => m.stage === 'K' && m.round === 0);
    const tt = t.matches.find((m) => m.stage === 'T')!;
    expect([tt.a, tt.b]).toEqual([semis[0].b, semis[1].b]);
    expect(t.phase).toBe('run');
    t = recordTourResult(t, tt.id, { win: 'b', score: [1, 2] });
    expect(t.phase).toBe('done');
    expect(t.third).toBe(semis[1].b);
  });
});
