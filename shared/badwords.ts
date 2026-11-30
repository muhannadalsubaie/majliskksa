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
  'penis', 'vagina', 'boobs', 'dildo', 'hitler', 'blowjob', 'horny', 'milf', 'fock', 'phuck', 'fuq', 'dumbass', 'motherf',
  // شتائم
  'ابنالحرام', 'ولدالحرام', 'بنتالحرام', 'ابنالزنا', 'ابنالشرموط', 'يلعنابو', 'كلبابن',
  // عربي بحروف إنجليزية
  'kosomak', 'kosommak', 'kusumak', 'sharmoot', 'sharmut', 'qahba', 'kahba', 'gahba', 'manyok', 'manyak', 'metnak', 'teez', 'zebi'
];

/** كلمات قصيرة تنرفض بس لو كانت كلمة كاملة (لأنها تجي داخل أسماء عادية: كسرى، زبيدي، خولة، classic) */
const WHOLE = [
  'كس', 'زب', 'زبي', 'زبك', 'زبه', 'كسك', 'زاني', 'زانيه', 'سكس', 'zbi', 'نيك', 'خول', 'عرص', 'شاذ', 'اير', 'منيوكه', 'كلب', 'خنزير',
  'sex', 'dick', 'cock', 'tits', 'rape', 'nazi',
  // شتائم (كلمة كاملة: «يا حمار»، «الحيوان»)
  'حمار', 'حماره', 'حيوان', 'تيس', 'جحش', 'حقير', 'حقيره', 'وسخ', 'وسخه', 'زباله', 'ملعون', 'سافل', 'سافله', 'نذل', 'منحط', 'واطي', 'خسيس',
  'idiot', 'moron', 'stupid', 'retard', 'stfu', 'wtf', 'jerk', 'scum', 'kos', 'koss', 'kus', 'tiz', 'zeb', 'nik', 'ayre',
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
  return words.some((w) => stems(w).some((x) => WHOLES.has(x))) || WHOLES.has(joined);
}

/** الكلمة لحالها، وبدون «ال» و«و» و«يا» في أولها (الكس، والزب) */
const stems = (n: string) => [n, n.replace(/^(وال|بال|يال|ال|و|يا)/, '')];
const isBadToken = (w: string) => { const n = norm(w); return stems(n).some((x) => WHOLES.has(x)) || ANY.some((x) => n.includes(x)); };

/**
 * الدردشة: الكلمة البذيئة تنستبدل بنجوم (والباقي يوصل عادي).
 * والحروف المفرّقة «f u c k» أو «ش ر م و ط» تنمسك كمجموعة
 */
export function maskBadWords(text: string): string {
  const parts = text.split(/([^\p{L}\p{N}@$!]+)/u);
  const star = (w: string) => '*'.repeat([...w].length);
  // الكلمات في الأماكن الزوجية، والفواصل بينها في الفردية
  for (let i = 0; i < parts.length; i += 2) if (parts[i] && isBadToken(parts[i])) parts[i] = star(parts[i]);
  // كلمة مقطّعة برموز بدون مسافة «fu-ck» «ك.س» «ش_ر_م_و_ط»: الأجزاء المتلاصقة تنفحص مع بعض
  for (let i = 0; i < parts.length; i += 2) {
    let j = i;
    while (j + 2 < parts.length && !/\s/.test(parts[j + 1])) j += 2;
    if (j > i && isBadToken(parts.slice(i, j + 1).filter((_, k) => k % 2 === 0).join(''))) for (let k = i; k <= j; k += 2) parts[k] = star(parts[k]);
    i = j;
  }
  // شتيمة من كلمتين «ابن الحرام» «يلعن ابو»: كل كلمتين ورا بعض تنفحص مع بعض
  for (let i = 0; i + 2 < parts.length; i += 2) {
    const pair = norm(parts[i] + parts[i + 2]);
    if (ANY.some((x) => pair.includes(x))) { parts[i] = star(parts[i]); parts[i + 2] = star(parts[i + 2]); }
  }
  // حروف مفرّقة بمسافات «f u c k» «ز ب»: سلسلة كلمات من حرف واحد
  for (let i = 0; i < parts.length; i += 2) {
    let j = i;
    while (j < parts.length && [...parts[j]].length === 1) j += 2;
    if (j - i >= 4 && isBadToken(parts.slice(i, j).filter((_, k) => k % 2 === 0).join(''))) for (let k = i; k < j; k += 2) parts[k] = '*';
    if (j > i) i = j - 2;
  }
  return parts.join('');
}
