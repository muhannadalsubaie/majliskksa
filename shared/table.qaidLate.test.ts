import { describe, expect, it } from 'vitest';
import { newTable, join, startAny, nextAutoStep, runAutoStep, viewFor, QAID_LATE_MS, type TableData } from './table';
import { qaidTargets } from './baloot/game';
import { seededRng } from './baloot/testing';

describe('القيد والقطع: نهاية المباراة', () => {
  it('زر التسجيلة يبقى عشر ثواني بعد آخر أكلة في المباراة ثم ينقفل', () => {
    const rng = seededRng(3);
    let t: TableData = newTable('x'.repeat(64), { uid: 'u0', username: 'a' }, false, 0);
    for (const i of [1, 2, 3]) t = join(t, { uid: 'u' + i, username: 'p' + i }).table;
    t = startAny(t, rng).table;
    const g = t.game!;
    // نهاية المباراة مع القيد: آخر صكة انحسبت، والنتيجة قبلها محفوظة للتسجيلة المتأخرة
    t = { ...t, game: { ...g, qaid: true, phase: 'matchOver', lastHand: g.lastHand ?? ({} as never), qaidLate: [100, 90] } };
    expect(qaidTargets(t.game!, 0)).toEqual([1, 3]);
    const step = nextAutoStep(t, rng);
    expect(step).toEqual({ kind: 'closeQaid', delayMs: QAID_LATE_MS });
    // خلال المهلة: النتيجة ما تطلع، وما تبدأ مباراة جديدة
    t = { ...t, game: { ...t.game!, outcome: { status: 'won', winner: 0 } } as never };
    expect(viewFor(t, 'u0').game!.outcome.status).toBe('ongoing');
    expect(() => startAny(t, rng)).toThrow();
    const closed = runAutoStep(t, step!, rng);
    t = closed.table;
    // خلصت المهلة: الحين ينعلن الفائز
    expect(closed.events.join(' ')).toContain('انتهت المباراة — فاز');
    expect(viewFor(t, 'u0').game!.outcome.status).toBe('won');
    expect(qaidTargets(t.game!, 0)).toEqual([]);
    expect(nextAutoStep(t, rng)).toBeNull();
  });
});
