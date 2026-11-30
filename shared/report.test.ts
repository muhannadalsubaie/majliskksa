import { describe, expect, it } from 'vitest';
import { pushRecent, reportText, RECENT_MS, type RecentLine } from './report';

describe('البلاغ عن لاعب', () => {
  it('السجل يحفظ آخر ربع ساعة بس', () => {
    let l: RecentLine[] = [];
    l = pushRecent(l, { at: 0, kind: 'event', text: 'قديم' });
    l = pushRecent(l, { at: RECENT_MS + 1000, kind: 'event', text: 'جديد' });
    expect(l.map((x) => x.text)).toEqual(['جديد']);
  });
  it('التذكرة فيها السبب وكلام المبلَّغ عنه، والبذيء معلَّم', () => {
    const recent: RecentLine[] = [
      { at: 1000, uid: 'u2', kind: 'chat', text: 'سيف: يا شرموط' },
      { at: 2000, uid: 'u1', kind: 'chat', text: 'ياسر: العب زين' },
      { at: 3000, uid: 'u2', kind: 'move', text: 'سيف حركة: qaid' },
      { at: 4000, kind: 'event', text: 'سيف قيّد — القيد خطأ' },
    ];
    const t = reportText({ reporter: 'ياسر', target: 'سيف', targetUid: 'u2', reason: 'falseQaid', note: 'يقيد كل صكة', game: 'بلوت', tableId: 'abcdef1234', seat: 'المقعد 2', at: 5000, recent });
    expect(t).toContain('السبب: قيد خطأ متعمد');
    expect(t).toContain('ملاحظة المبلِّغ: يقيد كل صكة');
    expect(t).toContain('⚠️ سيف: يا شرموط');
    expect(t).toContain('◀ سيف حركة: qaid');
    expect(t).toContain('منها 1 فيها كلام بذيء');
  });
});
