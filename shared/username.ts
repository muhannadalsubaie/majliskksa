// أسماء المستخدمين — فريدة لكل لاعب لمنع انتحال الأسماء.
// التحقق النهائي من التفرّد يتم في الخادم؛ هذا الملف مشترك بين الواجهة والخادم.

export const USERNAME_MIN = 3;
export const USERNAME_MAX = 16;

// حروف عربية، حروف إنجليزية، أرقام (لاتينية وعربية-هندية)، وشرطة سفلية
const ALLOWED = /^[ء-غف-يa-zA-Z0-9٠-٩_]+$/;

import { hasBadWord } from './badwords';

export type UsernameError = 'too-short' | 'too-long' | 'invalid-chars' | 'only-underscores' | 'bad-word';

export const USERNAME_ERRORS: Record<UsernameError | 'taken' | 'already-set', string> = {
  'too-short': `اسم المستخدم قصير — ${USERNAME_MIN} أحرف على الأقل`,
  'too-long': `اسم المستخدم طويل — ${USERNAME_MAX} حرفاً كحد أقصى`,
  'invalid-chars': 'استخدم حروفاً عربية أو إنجليزية أو أرقاماً أو _ فقط، بدون مسافات',
  'only-underscores': 'يجب أن يحتوي اسم المستخدم على حرف أو رقم',
  'bad-word': 'الاسم فيه كلمة غير لائقة، اختر اسماً آخر',
  taken: 'اسم المستخدم مأخوذ، جرّب اسماً آخر',
  'already-set': 'لديك اسم مستخدم مسبقاً',
};

/** يزيل التشكيل والتطويل والمسافات الطرفية — هذا هو الشكل الذي يُعرض. */
export function cleanUsername(raw: string): string {
  return raw.trim().replace(/[ً-ٰٟـ]/g, '');
}

export function validateUsername(raw: string): UsernameError | null {
  const name = cleanUsername(raw);
  if ([...name].length < USERNAME_MIN) return 'too-short';
  if ([...name].length > USERNAME_MAX) return 'too-long';
  if (!ALLOWED.test(name)) return 'invalid-chars';
  if (/^_+$/.test(name)) return 'only-underscores';
  if (hasBadWord(name)) return 'bad-word';
  return null;
}

/**
 * المفتاح الموحّد للتحقق من التفرّد: الأسماء المتشابهة شكلاً تعطي نفس المفتاح
 * (أحمد = احمد = أحـمد، Ahmed = ahmed، ٧ = 7).
 */
export function usernameKey(raw: string): string {
  return cleanUsername(raw)
    .toLowerCase()
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي')
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660));
}

/** اسم الطاولة (للمشترك): حروف عربية وإنجليزية وأرقام ومسافات وبعض الرموز البسيطة، من 2 إلى 24 حرف */
export const TABLE_TITLE_MAX = 24;
const TITLE_ALLOWED = /^[ء-غف-يa-zA-Z0-9٠-٩_ \-.!؟?&'()]+$/;
/** يرجع الاسم المنظّف، أو null لو فاضي (بدون اسم)، أو undefined لو غير صالح */
export function cleanTableTitle(raw: unknown): string | null | undefined {
  if (typeof raw !== 'string') return null;
  const t = raw.replace(/[ً-ٰٟـ]/g, '').replace(/\s+/g, ' ').trim();
  if (!t) return null;
  if ([...t].length < 2 || [...t].length > TABLE_TITLE_MAX || !TITLE_ALLOWED.test(t)) return undefined;
  return t;
}
