import { describe, expect, it } from 'vitest';
import { hasBadWord } from './badwords';
import { validateUsername } from './username';

describe('فلترة الأسماء البذيئة', () => {
  it('ترفض البذيء حتى لو متحايل عليه', () => {
    for (const n of ['شرموطة', 'شررموطه', 'fuck', 'F_u_c_k', 'fuuuck', 'sh1t', 'kos', 'كس', 'زب', 'مجلس الطيز', 'b1tch99', 'ابن الكلب', 'كسمك_123']) {
      expect(hasBadWord(n), n).toBe(true);
    }
  });
  it('ما ترفض الأسماء العادية اللي فيها نفس الحروف', () => {
    for (const n of ['كسرى', 'زبيدي', 'خولة', 'classic', 'Bassam', 'محمد', 'مجلس الشباب', 'Diwan 7!', 'نيكولا', 'Essex', 'كسبان', 'الميزانية', 'كسكس', 'عبدالله_99', 'المطور', 'Sussex', 'كلبش']) {
      expect(hasBadWord(n), n).toBe(false);
    }
  });
  it('اسم المستخدم البذيء يرجع bad-word', () => {
    expect(validateUsername('شرموط')).toBe('bad-word');
    expect(validateUsername('ياسر')).toBe(null);
  });
});
