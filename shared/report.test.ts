import { describe, expect, it } from 'vitest';
import { pushRecent, reportText, verifyReport, RECENT_MS, type RecentLine } from './report';

describe('البلاغ عن لاعب', () => {
  it('الذاكرة تشيل آخر ربع ساعة بس', () => {
    let l: RecentLine[] = [];
    l = pushRecent(l, { at: 0, uid: 'a', kind: 'chat', text: 'قديم' });
    l = pushRecent(l, { at: RECENT_MS + 1000, uid: 'a', kind: 'chat', text: 'جديد' });
    expect(l.map((x) => x.text)).toEqual(['جديد']);
  });
  const recent: RecentLine[] = [
    { at: 1000, uid: 'u2', kind: 'chat', text: 'يا شرموط' },
    { at: 2000, uid: 'u2', kind: 'chat', text: 'العب زين' },
    { at: 2500, uid: 'u1', kind: 'chat', text: 'يا كلب' },
    { at: 3000, uid: 'u2', kind: 'wrongQaid', text: 'سجّل على ياسر (قطع) — طلع خاطئ', match: 1 },
    { at: 3500, uid: 'u2', kind: 'wrongQaid', text: 'سجّل على ياسر (قطع) — طلع خاطئ', match: 1 },
    { at: 3600, uid: 'u1', kind: 'wrongQaid', text: 'سجّل على سيف (قطع) — طلع خاطئ', match: 1 },
    { at: 3700, uid: 'u1', kind: 'wrongQaid', text: 'سجّل على سيف (قطع) — طلع خاطئ', match: 0 },
  ];
  it('الشتم يتحقق من رسائل المبلَّغ عنه البذيئة بس', () => {
    expect(verifyReport('insult', 'u2', recent, 5000)).toEqual(['03:00 يا شرموط']);
    expect(verifyReport('insult', 'u3', recent, 5000)).toBe(null);
  });
  it('القيد الخاطئ يتحقق من تسجيلاته الخاطئة', () => {
    // تسجيلتين خاطئتين في نفس المباراة: يتحقق
    expect(verifyReport('falseQaid', 'u2', recent, 5000, 1)?.length).toBe(2);
    // وحدة في هالمباراة ووحدة في مباراة قبلها: ما يتحقق
    expect(verifyReport('falseQaid', 'u1', recent, 5000, 1)).toBe(null);
    // مباراة جديدة: ما ينحسب اللي قبلها
    expect(verifyReport('falseQaid', 'u2', recent, 5000, 2)).toBe(null);
  });
  it('أخرى ما تتحقق وتروح بدون دليل', () => {
    expect(verifyReport('other', 'u3', recent, 5000)).toEqual([]);
  });
  it('التذكرة فيها السبب والدليل بس', () => {
    const t = reportText({ reporter: 'ياسر', target: 'سيف', reason: 'insult', note: '', game: 'بلوت', tableId: 'abcdef1234', seat: 'المقعد 2', at: 5000, evidence: ['03:00 يا شرموط'] });
    expect(t).toContain('تحقق منه السيرفر');
    expect(t).toContain('السبب: قذف أو شتم');
    expect(t).toContain('03:00 يا شرموط');
    expect(t).not.toContain('العب زين');
  });
});
