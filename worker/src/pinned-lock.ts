// حد تخمين كلمة مرور الطاولة الثابتة: حد لكل حساب، وحد للطاولة كلها (عشان الحسابات الكثيرة ما تضاعف المحاولات)

/** لكل حساب: ٥ محاولات غلط = يوقف ١٥ دقيقة */
export const PW_MAX_FAILS = 5;
export const PW_LOCK_MS = 15 * 60_000;
/** للطاولة كلها: ٢٠ محاولة غلط خلال ساعة (من أي حسابات) = تنقفل كلمة المرور ساعة */
export const PW_TABLE_MAX_FAILS = 20;
export const PW_TABLE_WINDOW_MS = 60 * 60_000;
export const PW_TABLE_LOCK_MS = 60 * 60_000;

export interface PwLockState {
  users: Record<string, { n: number; until: number }>;
  table: { n: number; since: number; until: number };
}

export const emptyPwLock = (): PwLockState => ({ users: {}, table: { n: 0, since: 0, until: 0 } });

/** قبل فحص كلمة المرور: مقفول؟ */
export function pwLocked(s: PwLockState, uid: string, now: number): boolean {
  return s.table.until > now || (s.users[uid]?.until ?? 0) > now;
}

/** بعد فحص كلمة المرور: يرجع الحالة الجديدة */
export function pwRecord(s: PwLockState, uid: string, correct: boolean, now: number): PwLockState {
  const users = { ...s.users };
  // ننظف الأقفال المنتهية عشان القائمة ما تكبر للأبد
  for (const [k, v] of Object.entries(users)) if (v.until > 0 && v.until <= now) delete users[k];
  if (correct) {
    delete users[uid];
    return { users, table: s.table };
  }
  const mine = users[uid];
  const n = (mine?.n ?? 0) + 1;
  users[uid] = n >= PW_MAX_FAILS ? { n: 0, until: now + PW_LOCK_MS } : { n, until: 0 };
  const fresh = now - s.table.since > PW_TABLE_WINDOW_MS || s.table.until > 0;
  const tn = (fresh ? 0 : s.table.n) + 1;
  const table = tn >= PW_TABLE_MAX_FAILS
    ? { n: 0, since: now, until: now + PW_TABLE_LOCK_MS }
    : { n: tn, since: fresh ? now : s.table.since, until: 0 };
  return { users, table };
}
