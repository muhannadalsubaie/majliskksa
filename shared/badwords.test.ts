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

describe('فلترة الدردشة', () => {
  it('تستبدل البذيء بنجوم وتخلي الباقي', async () => {
    const { maskBadWords } = await import('./badwords');
    expect(maskBadWords('يا شرموط العب زين')).toBe('يا ***** العب زين');
    expect(maskBadWords('what the fuck man')).toBe('what the **** man');
    expect(maskBadWords('f u c k you')).toBe('* * * * you');
    expect(maskBadWords('كسرى لعب الكس')).toBe('كسرى لعب ****');
    expect(maskBadWords('والله ياخوي البلوت حلو')).toBe('والله ياخوي البلوت حلو');
    expect(maskBadWords('السلام عليكم، كيف الحال؟')).toBe('السلام عليكم، كيف الحال؟');
    expect(maskBadWords('كس امك')).toBe('** امك');
  });
});

describe('الشتم والتحايل', () => {
  it('يمسك المفرّق والمكرر والمقطّع برموز والشتائم', async () => {
    const { maskBadWords, hasBadWord } = await import('./badwords');
    for (const c of ['ش.ر.م.و.ط', 'ش ر م و ط', 'f*u*c*k', 'F U C K', 'fu-ck', 'ششششرموط', 'k0s', 'sh!t', 'b!tch', 'f@ck', 'يا حمار', 'يا حيوان', 'you idiot', 'stfu', 'ك.س', 'ز ب', 'كـــس', 'ابن الحرام']) {
      expect(hasBadWord(c), c).toBe(true);
      expect(maskBadWords(c), c).not.toBe(c);
    }
    for (const c of ['as you wish', 'that was classic', 'الحيوانات حلوة', 'حمام السباحة', 'وش الأخبار']) {
      expect(maskBadWords(c), c).toBe(c);
    }
  });
});
