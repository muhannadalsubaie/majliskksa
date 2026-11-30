// فلترة الأسماء البذيئة (أسماء المستخدمين وأسماء الطاولات) — في الخادم، والقرار النهائي له.
// نوحّد الكتابة قبل المقارنة (الهمزات، التاء المربوطة، التشكيل، الأرقام البديلة 0=o و@=a…،
// والحروف المكررة «فووك» = «فوك»، والفواصل «f_u.c-k» = «fuck») عشان ما يتحايل أحد على الفلتر.

/** كلمات تنرفض وين ما جت داخل الاسم (ما تجي بالغلط داخل كلمة عادية) */
const ANYWHERE = [
  // عربي
  'كسمك', 'كسامك', 'كسختك', 'كسها', 'طيز', 'شرموط', 'قحب', 'منيوك', 'منيك', 'ينيك', 'انيك', 'تنيك', 'نيكني', 'نياك', 'متناك',
  'لوطي', 'معرص', 'عرصه', 'ديوث', 'عاهر', 'ممحون', 'سكسي', 'بورن', 'ابنالكلب', 'ابنالقحبه', 'يلعن', 'لعنه',
  'خنيث', 'مخنث', 'فاجره', 'مومس', 'نيكه',
  // إنجليزي
  'fuck', 'fuk', 'fck', 'shit', 'bitch', 'cunt', 'pussy', 'porn', 'sexy', 'nigger', 'nigga', 'slut', 'whore', 'asshole', 'bastard',
  'penis', 'vagina', 'boobs', 'dildo', 'hitler', 'blowjob', 'horny', 'milf',
  // عربي بحروف إنجليزية
  'kosomak', 'kosommak', 'kusumak', 'sharmoot', 'sharmut', 'qahba', 'kahba', 'gahba', 'manyok', 'manyak', 'metnak', 'teez', 'zebi'
];

/** كلمات قصيرة تنرفض بس لو كانت كلمة كاملة (لأنها تجي داخل أسماء عادية: كسرى، زبيدي، خولة، classic) */
const WHOLE = [
  'كس', 'زب', 'زبي', 'زبك', 'زبه', 'كسك', 'زاني', 'زانيه', 'سكس', 'zbi', 'نيك', 'خول', 'عرص', 'شاذ', 'اير', 'منيوكه', 'كلب', 'خنزير',
  'sex', 'dick', 'cock', 'tits', 'ass', 'rape', 'nazi', 'kos', 'koss', 'kus', 'tiz', 'zeb', 'nik', 'ayre',
];

/** توحيد الكتابة: حروف صغيرة، بدون تشكيل، الهمزات ألف، التاء المربوطة هاء، الأرقام البديلة حروف، والحرف المكرر واحد */
function norm(s: string): string {
  return s.toLowerCase()
    .replace(/[ً-ٰٟـ]/g, '')
    .replace(/[أإآٱ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي').replace(/ؤ/g, 'و').replace(/ئ/g, 'ي')
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x660))
    .replace(/[0@]/g, 'o').replace(/1|!/g, 'i').replace(/3/g, 'e').replace(/4/g, 'a').replace(/[5$]/g, 's').replace(/7/g, 't').replace(/8/g, 'b')
    .replace(/(.)\1+/g, '$1');
}

const ANY = ANYWHERE.map(norm);
const WHOLES = new Set(WHOLE.map(norm));

/** هل الاسم فيه كلمة بذيئة؟ */
export function hasBadWord(raw: string): boolean {
  const words = raw.split(/[^\p{L}\p{N}@$!]+/u).filter(Boolean).map(norm);
  const joined = words.join('');
  if (ANY.some((w) => joined.includes(w))) return true;
  return words.some((w) => WHOLES.has(w)) || WHOLES.has(joined);
}
