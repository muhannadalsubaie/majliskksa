import { describe, expect, it } from 'vitest';
import { dealHand } from './game';
import { qaidSnapshot } from './qaidReport';

describe('تفاصيل التسجيلة الخاطئة', () => {
  it('فيها مين سجّل على مين ونوعها والنتيجة وأوراق الأربعة', () => {
    let r = 1; const rng = () => ((r = (r * 16807) % 2147483647) / 2147483647);
    const s0 = dealHand(0, [40, 60], rng);
    const before = { ...s0, phase: 'playing' as const, contract: { mode: 'hokm' as const, trump: 'D' as const, buyer: 1 as const } } as typeof s0;
    const after = { ...before, scores: [56, 60] as [number, number] };
    const t = qaidSnapshot(before, after, ['ياسر', 'سيف', 'يوسف', 'محمد'], 1, 2, 'revoke', 0);
    expect(t).toContain('سيف سجّل على يوسف: قاطع — طلع خاطئ');
    expect(t).toContain('حكم ديمن، المشتري سيف');
    expect(t).toContain('فريق ياسر ويوسف ضد فريق سيف ومحمد');
    expect(t).toContain('النتيجة قبل التسجيلة: 40 - 60، وبعدها: 56 - 60');
    for (const n of ['ياسر', 'سيف', 'يوسف', 'محمد']) expect(t).toMatch(new RegExp(`    ${n}: \\S`));
    expect(t).toContain('الغلطات الحقيقية في الصكة: ما فيه');
  });
});
