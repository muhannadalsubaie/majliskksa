// الباقة الاحترافية: اشتراك شهري من المتجر (يتجدد تلقائياً)، أو هدية شهر يدفعها لاعب عن لاعب (ما تتجدد).
// ملف اللاعب يحفظ: proSubUntil (نهاية الاشتراك من المتجر)، proGiftUntil (نهاية الهدايا)، proUntil (الأبعد منهما).

/** معرّف منتج الاشتراك الشهري (نفسه في Google Play وApp Store) */
export const PRO_SUB_ID = 'pro_monthly';
/** معرّف منتج الهدية: شراء لمرة وحدة = شهر للاعب ثاني */
export const PRO_GIFT_ID = 'pro_gift_1m';
/** مدة الهدية */
export const PRO_GIFT_MS = 30 * 24 * 60 * 60 * 1000;

export const isPro = (proUntil: unknown, now = Date.now()) => typeof proUntil === 'number' && proUntil > now;

/** هدية جديدة: تنضاف بعد نهاية الهدية الحالية لو لسا شغالة، وإلا من الحين */
export const extendGift = (giftUntil: unknown, now = Date.now(), ms = PRO_GIFT_MS) =>
  Math.max(typeof giftUntil === 'number' ? giftUntil : 0, now) + ms;

/** نهاية الباقة = الأبعد من الاشتراك والهدية */
export const proUntilOf = (subUntil: unknown, giftUntil: unknown) =>
  Math.max(typeof subUntil === 'number' ? subUntil : 0, typeof giftUntil === 'number' ? giftUntil : 0);

/** الباقة الاحترافية تطلع للجميع لما PRO_OPEN = true (ما فيه استثناء لأسماء معيّنة) */
export const PRO_OPEN = true;

/** شهر مجاني من الباقة لكل حساب (موجود أو جديد): يتفعّل مرة وحدة أول ما يفتح التطبيق */
export const PRO_FREE_MONTH_ID = 'profree-2026-11';
/** هدية ٣ شهور من النسخة الذهبية لكل حساب (موجود أو جديد) — مرة وحدة، نفس السجل اللي تستخدمه أداة Gift pro everyone */
export const PRO_3M_ID = 'pro3m-2026-12';
export const PRO_3M_MS = 90 * 24 * 60 * 60 * 1000;

/** أسماء المطور: محجوزة دايماً (ما ياخذها أحد حتى لو المطور غيّر اسمه). صلاحيات المطور بإيميله، مو بهالأسماء */
export const DEV_USERNAMES: string[] = ['المطور'];

/** فريق الدعم (مع المطور): يشوفون كل التذاكر ويردون عليها ويقفلونها، والرد يوصل للمستخدم باسم «الدعم» */
export const SUPPORT_USERNAMES: string[] = ['البرجوازي', 'خالد', 'محمد', 'ياسر', 'يوسف'];

/**
 * أسماء محجوزة: تعطي صلاحيات (المطور والدعم)، فما يسجّلها أو يتحول لها إلا حساب مطوّر.
 * اللي ماخذها من قبل يبقى عليها، ولو غيّر اسمه أو حذف حسابه ما ياخذها أحد بعده.
 */
export const RESERVED_USERNAMES: string[] = [...DEV_USERNAMES, ...SUPPORT_USERNAMES];
export const isReservedUsername = (name: string, key: (n: string) => string) => RESERVED_USERNAMES.some((u) => key(u) === key(name));
