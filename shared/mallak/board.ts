// لوحة لعبة «ملّاك»: 40 خانة بأسماء مدن وأحياء سعودية، والبطاقات (فرصة وصندوق المجلس).
// كل الأرقام (الأسعار والإيجارات) من تصميم اللعبة نفسها.

export type SquareKind = 'go' | 'city' | 'station' | 'utility' | 'chance' | 'chest' | 'tax' | 'jail' | 'rest' | 'goToJail';

export interface Square {
  kind: SquareKind;
  name: string;
  /** للمدن والمحطات والخدمات */
  price?: number;
  /** المجموعة (0 الأرخص .. 7 الأغلى) للمدن */
  group?: number;
  /** الضرائب: المبلغ */
  tax?: number;
}

export const GROUPS = ['الأحساء', 'القصيم', 'عسير', 'الطائف', 'الشرقية', 'جدة', 'الشمال', 'الرياض'];
/** لون كل مجموعة (للرسم) */
export const GROUP_COLORS = ['#8B5A2B', '#5BC0EB', '#D63AF9', '#F28C28', '#E63946', '#F4D35E', '#2A9D8F', '#1D3FBB'];
/** سعر البيت في كل مجموعة (البرج = بيت خامس بنفس السعر) */
export const HOUSE_COST = [50, 50, 100, 100, 150, 150, 200, 200];

const c = (name: string, group: number, price: number): Square => ({ kind: 'city', name, group, price });

export const BOARD: Square[] = [
  { kind: 'go', name: 'الانطلاق' },
  c('الهفوف', 0, 60),
  { kind: 'chest', name: 'صندوق المجلس' },
  c('المبرز', 0, 70),
  { kind: 'tax', name: 'الزكاة', tax: 200 },
  { kind: 'station', name: 'مطار الرياض', price: 200 },
  c('بريدة', 1, 100),
  { kind: 'chance', name: 'فرصة' },
  c('عنيزة', 1, 100),
  c('الرس', 1, 120),
  { kind: 'jail', name: 'السجن' },
  c('أبها', 2, 140),
  { kind: 'utility', name: 'الكهرباء', price: 150 },
  c('خميس مشيط', 2, 140),
  c('النماص', 2, 160),
  { kind: 'station', name: 'قطار الشمال', price: 200 },
  c('الشفا', 3, 180),
  { kind: 'chest', name: 'صندوق المجلس' },
  c('الهدا', 3, 180),
  c('الحوية', 3, 200),
  { kind: 'rest', name: 'الاستراحة' },
  c('الدمام', 4, 220),
  { kind: 'chance', name: 'فرصة' },
  c('الخبر', 4, 220),
  c('الظهران', 4, 240),
  { kind: 'station', name: 'مطار الدمام', price: 200 },
  c('البلد', 5, 260),
  c('الحمراء', 5, 260),
  { kind: 'utility', name: 'المياه', price: 150 },
  c('أبحر', 5, 280),
  { kind: 'goToJail', name: 'روح للسجن' },
  c('تبوك', 6, 300),
  c('العلا', 6, 300),
  { kind: 'chest', name: 'صندوق المجلس' },
  c('أملج', 6, 320),
  { kind: 'station', name: 'مطار جدة', price: 200 },
  { kind: 'chance', name: 'فرصة' },
  c('الدرعية', 7, 350),
  { kind: 'tax', name: 'رسوم البلدية', tax: 100 },
  c('طريق الملك فهد', 7, 400),
];

export const SQUARES = BOARD.length;
export const JAIL = 10;
export const GO_SALARY = 200;
export const START_CASH = 1500;
export const JAIL_FINE = 50;
export const STATION_RENT = [25, 50, 100, 200];

export const isOwnable = (i: number) => ['city', 'station', 'utility'].includes(BOARD[i].kind);
export const groupSquares = (g: number) => BOARD.map((s, i) => (s.kind === 'city' && s.group === g ? i : -1)).filter((i) => i >= 0);
export const stationSquares = BOARD.map((s, i) => (s.kind === 'station' ? i : -1)).filter((i) => i >= 0);
export const utilitySquares = BOARD.map((s, i) => (s.kind === 'utility' ? i : -1)).filter((i) => i >= 0);

/** إيجار المدينة حسب عدد البيوت (0..4) والبرج (5) */
export function cityRents(i: number): number[] {
  const p = BOARD[i].price!;
  const base = Math.max(4, Math.round(p / 12));
  return [base, base * 5, base * 14, base * 36, base * 46, base * 56];
}

/** رهن العقار: نصف سعره، وفكّه بزيادة 10% */
export const mortgageValue = (i: number) => Math.floor(BOARD[i].price! / 2);
export const unmortgageCost = (i: number) => Math.ceil(mortgageValue(i) * 1.1);

// ───── البطاقات ─────

export type CardEffect =
  | { kind: 'money'; amount: number }
  | { kind: 'moveTo'; square: number }
  | { kind: 'back'; steps: number }
  | { kind: 'nearestStation' }
  | { kind: 'jail' }
  | { kind: 'jailCard' }
  | { kind: 'repairs'; house: number; tower: number }
  | { kind: 'payEach'; amount: number }
  | { kind: 'collectEach'; amount: number };

export interface Card { text: string; effect: CardEffect }

export const CHANCE: Card[] = [
  { text: 'تقدّم إلى الانطلاق وخذ 200', effect: { kind: 'moveTo', square: 0 } },
  { text: 'روح الدرعية', effect: { kind: 'moveTo', square: 37 } },
  { text: 'روح أبها', effect: { kind: 'moveTo', square: 11 } },
  { text: 'روح الدمام', effect: { kind: 'moveTo', square: 21 } },
  { text: 'روح قطار الشمال', effect: { kind: 'moveTo', square: 15 } },
  { text: 'روح أقرب محطة سفر', effect: { kind: 'nearestStation' } },
  { text: 'ارجع 3 خانات', effect: { kind: 'back', steps: 3 } },
  { text: 'روح السجن مباشرة', effect: { kind: 'jail' } },
  { text: 'بطاقة خروج من السجن، احتفظ فيها', effect: { kind: 'jailCard' } },
  { text: 'مخالفة سرعة: ادفع 15', effect: { kind: 'money', amount: -15 } },
  { text: 'عيدية من الأهل: خذ 50', effect: { kind: 'money', amount: 50 } },
  { text: 'عائد استثمار: خذ 150', effect: { kind: 'money', amount: 150 } },
  { text: 'تبرعت لجمعية خيرية: ادفع 50', effect: { kind: 'money', amount: -50 } },
  { text: 'صيانة عقاراتك: ادفع 25 عن كل بيت و100 عن كل برج', effect: { kind: 'repairs', house: 25, tower: 100 } },
  { text: 'اخترت شيخ الحارة: ادفع لكل لاعب 50', effect: { kind: 'payEach', amount: 50 } },
  { text: 'ربحت مسابقة أفضل كبسة: خذ 100', effect: { kind: 'money', amount: 100 } },
];

export const CHEST: Card[] = [
  { text: 'تقدّم إلى الانطلاق وخذ 200', effect: { kind: 'moveTo', square: 0 } },
  { text: 'خطأ في البنك لصالحك: خذ 200', effect: { kind: 'money', amount: 200 } },
  { text: 'فاتورة مستشفى: ادفع 100', effect: { kind: 'money', amount: -100 } },
  { text: 'بعت سيارتك القديمة: خذ 50', effect: { kind: 'money', amount: 50 } },
  { text: 'بطاقة خروج من السجن، احتفظ فيها', effect: { kind: 'jailCard' } },
  { text: 'روح السجن مباشرة', effect: { kind: 'jail' } },
  { text: 'عزيمة في استراحتك: كل لاعب يعطيك 20', effect: { kind: 'collectEach', amount: 20 } },
  { text: 'مكافأة نهاية خدمة: خذ 100', effect: { kind: 'money', amount: 100 } },
  { text: 'رسوم مدارس: ادفع 50', effect: { kind: 'money', amount: -50 } },
  { text: 'تأمين السيارة: ادفع 50', effect: { kind: 'money', amount: -50 } },
  { text: 'ورث من قريب: خذ 100', effect: { kind: 'money', amount: 100 } },
  { text: 'إصلاح شارع بيتك: ادفع 40 عن كل بيت و115 عن كل برج', effect: { kind: 'repairs', house: 40, tower: 115 } },
  { text: 'عمولة سمسرة: خذ 25', effect: { kind: 'money', amount: 25 } },
  { text: 'المركز الثاني في سباق الهجن: خذ 10', effect: { kind: 'money', amount: 10 } },
  { text: 'أرباح أسهم: خذ 50', effect: { kind: 'money', amount: 50 } },
  { text: 'هدية تخرّج: خذ 100', effect: { kind: 'money', amount: 100 } },
];
