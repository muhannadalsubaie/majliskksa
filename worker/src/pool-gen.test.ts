import { describe, expect, it } from 'vitest';
import { newOnly, tableGen } from './old-app';

describe('أقل نسخة تدخل الطاولة', () => {
  const t = (kind: string, x: object = {}) => ({ kind, ...x }) as unknown as Parameters<typeof tableGen>[0];
  it('البلياردو من الجيل ٣، والألعاب الجديدة والبطولات من ٢، والقديمة للكل', () => {
    expect(newOnly(t('pool'))).toBe(true);
    expect(tableGen(t('pool'))).toBe(3);
    expect(tableGen(t('chess'))).toBe(2);
    expect(tableGen(t('baloot'))).toBe(0);
    expect(tableGen(t('baloot', { tour: {} }))).toBe(2);
  });
});
