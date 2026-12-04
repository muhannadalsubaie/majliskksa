import { describe, expect, it } from 'vitest';
import { addBan, banMessage, banOf, noteSeen, removeBan, spread } from './ban';

describe('حظر المطوّر', () => {
  const now = 1_000_000_000_000;
  it('يحظر الحساب، وأي حساب ثاني يدخل من نفس الجوال (مو الـIP)، وينفك', () => {
    const seen = noteSeen(undefined, 'dev-1', '1.2.3.4');
    let bans = addBan([], 'u1', 'سيف', seen, ['chat', 'qaid'], 7, now, 'b1');
    expect(banOf(bans, 'u1', now)).toEqual({ chat: now + 7 * 86_400_000, qaid: now + 7 * 86_400_000 });
    expect(banOf(bans, 'u2', now)).toEqual({});
    // حساب جديد على نفس الجوال
    bans = spread(bans, 'u2', ['dev-1'], ['9.9.9.9'], now).bans;
    expect(banOf(bans, 'u2', now).chat).toBeDefined();
    // جوال ثاني على نفس الـIP: ما ينحظر (الـIP ممكن يكون لناس كثير)
    expect(spread(bans, 'u3', ['dev-3'], ['1.2.3.4'], now).changed).toBe(false);
    // جهاز ثاني وIP ثاني: ما ينحظر
    expect(spread(bans, 'u4', ['dev-4'], ['5.5.5.5'], now).changed).toBe(false);
    // بعد المدة: ما عاد ممنوع
    expect(banOf(bans, 'u1', now + 8 * 86_400_000)).toEqual({});
    // فك الحظر
    bans = removeBan(bans, 'u2', now);
    expect(banOf(bans, 'u1', now)).toEqual({});
  });
  it('الدائم ما ينتهي، والرسالة واضحة', () => {
    const bans = addBan([], 'u1', 'x', undefined, ['voice'], 0, now, 'b');
    expect(banOf(bans, 'u1', now + 400 * 86_400_000)).toEqual({ voice: 0 });
    expect(banMessage('voice', 0, now)).toBe('أنت ممنوع من المحادثة الصوتية');
    expect(banMessage('chat', now + 3 * 86_400_000, now)).toBe('أنت ممنوع من الدردشة الكتابية (باقي 3 أيام)');
    expect(banMessage('qaid', now + 5 * 3_600_000, now)).toBe('أنت ممنوع من تسجيل القيد (باقي 5 ساعات)');
  });
});
