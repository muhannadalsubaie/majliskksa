import { describe, expect, it } from 'vitest';
import { newTable, join, startAny, nextAutoStep, runAutoStep, QAID_LATE_MS, type TableData } from './table';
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
    t = runAutoStep(t, step!, rng).table;
    expect(qaidTargets(t.game!, 0)).toEqual([]);
    expect(nextAutoStep(t, rng)).toBeNull();
  });
});
