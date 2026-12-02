import { describe, expect, it } from 'vitest';
import { PW_LOCK_MS, PW_TABLE_LOCK_MS, PW_TABLE_WINDOW_MS, emptyPwLock, pwLocked, pwRecord } from './pinned-lock';

describe('قفل تخمين كلمة مرور الطاولة الثابتة', () => {
  const t0 = 1_800_000_000_000;

  it('لكل حساب: ٥ غلط تقفله ١٥ دقيقة، وبعدها يرجع', () => {
    let s = emptyPwLock();
    for (let i = 0; i < 5; i++) { expect(pwLocked(s, 'a', t0)).toBe(false); s = pwRecord(s, 'a', false, t0); }
    expect(pwLocked(s, 'a', t0)).toBe(true);
    expect(pwLocked(s, 'b', t0)).toBe(false);
    expect(pwLocked(s, 'a', t0 + PW_LOCK_MS + 1)).toBe(false);
  });

  it('للطاولة: ٢٠ غلط من حسابات مختلفة خلال ساعة تقفل الطاولة ساعة', () => {
    let s = emptyPwLock();
    for (let i = 0; i < 20; i++) {
      const uid = `u${Math.floor(i / 4)}`; // كل حساب ٤ محاولات (أقل من حده)
      expect(pwLocked(s, uid, t0 + i)).toBe(false);
      s = pwRecord(s, uid, false, t0 + i);
    }
    expect(pwLocked(s, 'brand-new-account', t0 + 30)).toBe(true);
    expect(pwLocked(s, 'brand-new-account', t0 + PW_TABLE_LOCK_MS + 31)).toBe(false);
  });

  it('المحاولات الغلط المتفرقة (أكثر من ساعة بينها) ما تقفل الطاولة', () => {
    let s = emptyPwLock();
    for (let i = 0; i < 40; i++) s = pwRecord(s, `u${i}`, false, t0 + i * (PW_TABLE_WINDOW_MS / 10));
    expect(pwLocked(s, 'x', t0 + 40 * (PW_TABLE_WINDOW_MS / 10))).toBe(false);
  });

  it('الكلمة الصح تمسح عدّاد الحساب، والأقفال المنتهية تنحذف', () => {
    let s = emptyPwLock();
    s = pwRecord(s, 'a', false, t0);
    s = pwRecord(s, 'a', true, t0 + 1);
    expect(s.users.a).toBeUndefined();
    for (let i = 0; i < 5; i++) s = pwRecord(s, 'b', false, t0);
    s = pwRecord(s, 'c', true, t0 + PW_LOCK_MS + 1);
    expect(s.users.b).toBeUndefined();
  });
});
