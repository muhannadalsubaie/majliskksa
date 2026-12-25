/**
 * تنبيهات التحديث. كلها مطفية لين يشغلها المطور بنفسه من «تنبيه التحديث» في إعدادات التطبيق،
 * وما فيه شي يشغلها لحاله (حتى لو نزلت نسخة جديدة).
 *  - bar: شريط فوق كل ما فتح التطبيق، وbox: نافذة أول ما يدخل طاولة (مرة في اليوم). للنسخ القديمة بس (قبل الجيل ٤)
 *  - screen: شاشة كاملة للنسخ الجديدة (الجيل ٤ وبعده) الأقدم من min: must إجبارية، later معها «ذكرني لاحقاً»
 */
export interface AppUpdate {
  bar?: string;
  box?: string;
  screen?: { id: number; mode: 'must' | 'later'; min: string; on: 'all' | 'ios' | 'android'; text: string };
}

export const STORE = {
  android: 'https://play.google.com/store/apps/details?id=com.majlisk.app',
  ios: 'https://apps.apple.com/app/id6828045074',
};
/** الشريط: لو انقطع الاتصال ورجع بسرعة ما يتكرر */
export const BAR_EVERY = 5 * 60_000;
export const BOX_EVERY = 24 * 60 * 60_000;

const VERSION = /^\d{1,3}(\.\d{1,5}){1,2}$/;
export const isVersion = (v: unknown): v is string => typeof v === 'string' && VERSION.test(v);

/** a أقدم من b؟ (2.0.9 أقدم من 2.0.10) */
export function older(a: string, b: string): boolean {
  const x = a.split('.').map(Number), y = b.split('.').map(Number);
  for (let i = 0; i < 3; i++) { const d = (x[i] ?? 0) - (y[i] ?? 0); if (d) return d < 0; }
  return false;
}

/** وش يطلع لهالجهاز؟ المطور ما تنقفل عليه أبداً (تطلع له اختيارية)، عشان يقدر يطفيها */
export function screenFor(u: AppUpdate, platform: string | null, version: string | null, dev = false) {
  const s = u.screen;
  if (!s || (platform !== 'ios' && platform !== 'android') || !isVersion(version)) return null;
  if (s.on !== 'all' && s.on !== platform) return null;
  if (!older(version, s.min)) return null;
  return { id: s.id, mode: dev ? 'later' as const : s.mode, text: s.text, url: STORE[platform] };
}

/** اللي يرسله المطور: undefined = فيه شي غلط */
export function parseUpdate(b: Record<string, unknown>, now: number): AppUpdate | undefined {
  const line = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
  const out: AppUpdate = {};
  const bar = line(b.bar, 200), box = line(b.box, 500);
  if (bar) out.bar = bar;
  if (box) out.box = box;
  if (b.screen) {
    const s = b.screen as Record<string, unknown>;
    const text = line(s.text, 500);
    if ((s.mode !== 'must' && s.mode !== 'later') || !isVersion(s.min) || !text) return undefined;
    out.screen = { id: now, mode: s.mode, min: s.min, on: s.on === 'ios' || s.on === 'android' ? s.on : 'all', text };
  }
  return out;
}
