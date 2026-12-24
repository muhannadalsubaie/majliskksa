// النسخة القديمة من التطبيق (قبل التحديث): وش ما تعرفه، والكلام اللي تعرفه
import { type TableData } from '../../shared/table';
import { NEW_KINDS, kindOf, minGen } from '../../shared/games';
import { QUICK_GEN } from '../../shared/quick';

/** طاولة من الأشياء الجديدة: لعبة جديدة، بطولة، أو كنكان أول نزول ٧٢ */
export function newOnly(t: TableData): boolean {
  return !!t.quick || NEW_KINDS.includes(kindOf(t)) || !!t.tour || !!t.tourWait || (kindOf(t) === 'konkan' && !!t.gopts?.open);
}
/** أقل جيل من التطبيق يقدر يدخل الطاولة (0 = الكل) */
export const tableGen = (t: TableData): number => (t.quick ? QUICK_GEN : newOnly(t) ? Math.max(2, minGen(kindOf(t))) : 0);

/** كلام الكنكان مثل ما كان في النسخة الحالية من التطبيق («تنزيل» بدل «مشروع»، وبدون «أول نزول») */
const OLD_KONKAN: [string, string][] = [
  ['"label":"نزّل المشروع"', '"label":"نزّل المحدد"'],
  ['"label":"رجّع المشروع"', '"label":"تراجع عن التنزيل"'],
  ['لا يوجد مشاريع على الأرض', 'ما فيه تنزيلات'],
  ['جوكر واحد بس في كل مشروع', 'جوكر واحد بس في كل تنزيل'],
  ['اختر مشروع', 'اختر تنزيل'],
  ['لازم تسوي فيه مشروع جديد', 'لازم تسوي فيه تنزيل جديد'],
  ['سوّ فيه مشروع جديد', 'سوّ فيه تنزيل جديد'],
  ['هالمشروع فيه جوكر', 'هالتنزيل فيه جوكر'],
  ['الأوراق ما تركب على هالمشروع', 'الأوراق ما تركب على هالتنزيل'],
  ['الورقة ما عادت في المشروع', 'الورقة ما عادت في التنزيل'],
  ['مشاريعك ', 'تنزيلك '],
  ['"text":"مشروع ', '"text":"تنزيل '],
  [' نزّل مشروع ', ' نزّل '],
  [' رجّع المشروع"', ' رجّع تنزيله"'],
  ['، أول نزول 51', ''],
];
export function oldKonkanWords(text: string): string {
  if (!text.includes('مشروع') && !text.includes('مشاريع') && !text.includes('أول نزول')) return text;
  let out = text;
  for (const [a, b] of OLD_KONKAN) out = out.split(a).join(b);
  return out;
}

