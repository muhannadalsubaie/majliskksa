// خيارات الألعاب الجديدة (لونو، 99، فاركل، سكوبا) في صفحة المقاعد.
// الخادم يرسل للتطبيق قائمة أدوات (اختيار، رقم، مفتاح) بقيمها الحالية، والتطبيق يرسمها كما هي
// ويرسل setOptions { key, value }. النوع (99 كلاسيك/الحركة/المجلس، سكوبا الإسبانية) والفرق في لونو محفوظة في variant.
import type { GameVariant } from './games';
import type { TableData } from './table';

export interface OptControl {
  key: string;
  label: string;
  kind: 'choice' | 'number' | 'toggle';
  /** choice: أسماء الخيارات، والقيمة رقم الخيار */
  choices?: string[];
  value: number;
  min?: number;
  max?: number;
  step?: number;
  /** start: يظهر في «إعدادات المباراة» بعد ما تضغط ابدأ، مو في صفحة المقاعد (٠ = بدون) */
  at?: 'start';
}

export const NEW_OPT_KINDS = ['lono', 'n99', 'farkle', 'scopa', 'pool'];
const num = (t: TableData, k: string, def: number) => (typeof t.gopts?.[k] === 'number' ? (t.gopts[k] as number) : def);
// «فرق» يجي اختيار (رقم ١)، والباقي مفتاح (true): الاثنين يعني مفعّل
const flag = (t: TableData, k: string) => t.gopts?.[k] === true || t.gopts?.[k] === 1;

const lonoTarget = (t: TableData) => num(t, 'target', 500);
const scopaTarget = (t: TableData) => num(t, 'target', t.variant === 'spanish' ? 21 : 11);
const farkleTarget = (t: TableData) => num(t, 'target', 10000);
const farkleEntry = (t: TableData) => Math.min(farkleTarget(t), num(t, 'entry', 500));

export function optControls(t: TableData): OptControl[] {
  switch (t.kind) {
    case 'lono': return [
      { key: 'teams', label: 'اللعب', kind: 'choice', choices: ['فردي', 'فرق'], value: t.variant === 'teams' ? 1 : 0 },
      { key: 'target', label: 'الهدف', kind: 'number', value: lonoTarget(t), min: 50, max: 5000, step: 50 },
    ];
    case 'n99': {
      const mode = t.variant === 'tricks' ? 2 : t.variant === 'move' ? 1 : 0;
      return [
        { key: 'mode', label: 'النوع', kind: 'choice', choices: ['99 كلاسيك', '99 الحركة', '99 المجلس'], value: mode },
        ...(mode === 0 ? [
          // فرق من اثنين: فريقين (٤ لاعبين)، والمالك يضيف فريق ثالث (٦) لو يبي
          { key: 'teams', label: 'اللعب', kind: 'choice' as const, choices: ['فردي', 'فرق'], value: Math.min(1, Math.max(0, num(t, 'teams', 0))) },
          { key: 'points', label: 'النقاط', kind: 'number' as const, value: num(t, 'points', 10), min: 1, max: 50, step: 1 },
        ] : []),
        ...(mode === 1 ? [{ key: 'lives', label: 'الأرواح', kind: 'number' as const, value: num(t, 'lives', 3), min: 1, max: 50, step: 1 }] : []),
      ];
    }
    case 'farkle': return [
      { key: 'teams', label: 'اللعب', kind: 'choice', choices: ['فردي', 'فرق'], value: flag(t, 'teams') ? 1 : 0 },
      { key: 'target', label: 'الهدف', kind: 'number', value: farkleTarget(t), min: 1000, max: 100000, step: 1000 },
      { key: 'entry', label: 'أول دخول', kind: 'number', value: farkleEntry(t), min: 100, max: Math.min(10000, farkleTarget(t)), step: 100 },
      { key: 'three', label: 'ثلاث فاركل ورا بعض تنقص 1000', kind: 'toggle', value: flag(t, 'three') ? 1 : 0 },
      { key: 'minBank', label: 'أقل حفظ بعد الدخول', kind: 'number', value: Math.min(1000, num(t, 'minBank', 0)), min: 0, max: 1000, step: 100, at: 'start' },
    ];
    case 'scopa': return [
      { key: 'mode', label: 'النوع', kind: 'choice', choices: ['سكوبا', 'سكوبا الإسبانية'], value: t.variant === 'spanish' ? 1 : 0 },
      { key: 'teams', label: 'اللعب', kind: 'choice', choices: ['فردي', 'فرق'], value: flag(t, 'teams') ? 1 : 0 },
      { key: 'target', label: 'الهدف', kind: 'number', value: scopaTarget(t), min: 11, max: 51, step: 1 },
      ...(t.variant === 'spanish' ? [{ key: 'doubles', label: 'المضاعفات', kind: 'toggle' as const, value: flag(t, 'doubles') ? 1 : 0 }] : []),
    ];
    case 'pool': return [
      { key: 'mode', label: 'النوع', kind: 'choice', choices: ['مباراة عادية', 'تدريب لحالي'], value: t.variant === 'practice' ? 1 : 0 },
    ];
    // الكنكان: باقي خياراته (فردي/فرق ونهاية المباراة) لها أدواتها الخاصة
    case 'konkan': return [
      { key: 'open', label: 'أول نزول', kind: 'choice', choices: ['51', '72'], value: num(t, 'open', 0) ? 1 : 0 },
    ];
    default: return [];
  }
}

/** المالك غيّر خيار: يرجع الطاولة الجديدة (أو نفسها لو الخيار غلط) */
export function setOpt(t: TableData, key: string, value: unknown): TableData {
  const c = optControls(t).find((x) => x.key === key);
  if (!c || typeof value !== 'number' || !Number.isFinite(value)) return t;
  let v = Math.round(value);
  if (c.kind === 'toggle') v = v ? 1 : 0;
  if (c.kind === 'choice') v = Math.min((c.choices?.length ?? 1) - 1, Math.max(0, v));
  if (c.kind === 'number') v = Math.min(c.max ?? v, Math.max(c.min ?? v, Math.round(v / (c.step ?? 1)) * (c.step ?? 1)));
  const gopts = { ...(t.gopts ?? {}) };
  let variant = t.variant;
  if (t.kind === 'lono' && key === 'teams') variant = (v ? 'teams' : 'classic') as GameVariant;
  else if (t.kind === 'n99' && key === 'mode') variant = (['classic', 'move', 'tricks'] as const)[v] as GameVariant;
  else if (t.kind === 'pool' && key === 'mode') variant = (v ? 'practice' : 'classic') as GameVariant;
  else if (t.kind === 'scopa' && key === 'mode') {
    variant = (v ? 'spanish' : 'classic') as GameVariant;
    // الهدف الافتراضي يتغير مع النوع (لو ما غيّره المالك)
    if (gopts.target === (v ? 11 : 21)) delete gopts.target;
  } else gopts[key] = c.kind === 'toggle' ? v === 1 : v;
  if (t.kind === 'farkle' && key === 'target' && typeof gopts.entry === 'number' && gopts.entry > v) gopts.entry = v;
  return { ...t, variant, gopts };
}

/** نص الخيارات للإعلان بعد التغيير */
export function optText(t: TableData): string {
  return optControls(t).filter((c) => c.key !== 'mode').map((c) => `${c.label}: ${c.kind === 'choice' ? c.choices![c.value] : c.kind === 'toggle' ? (c.value ? 'نعم' : 'لا') : c.at === 'start' && c.value === 0 ? 'بدون' : c.value}`).join('، ');
}

/** عدد اللاعبين المسموح (null = حسب المحرك) */
export function optCounts(t: TableData): number[] | null {
  if (t.kind === 'lono' && t.variant === 'teams') return [4];
  if (t.kind === 'n99' && t.variant === 'tricks') return [3];
  if (t.kind === 'n99' && (t.variant ?? 'classic') === 'classic' && num(t, 'teams', 0) >= 1) return [4, 6];
  if (t.kind === 'pool' && t.variant === 'practice') return [1];
  if (t.kind === 'scopa' && flag(t, 'teams')) return [4];
  if (t.kind === 'farkle' && flag(t, 'teams')) return [4, 6];
  return null;
}

/** خيارات بداية اللعبة للمحرك */
export function newGameOpts(t: TableData): Record<string, unknown> {
  const kind = t.kind;
  if (kind === 'lono') return { teams: t.variant === 'teams', target: lonoTarget(t) };
  if (kind === 'n99') {
    const classic = t.variant !== 'tricks' && t.variant !== 'move';
    const owner = t.seats.findIndex((m) => m?.uid === t.ownerUid);
    return {
      tricks: t.variant === 'tricks', lives: num(t, 'lives', 3), classic, points: num(t, 'points', 10),
      teams: num(t, 'teams', 0) >= 1 ? 2 : 0, ...(owner >= 0 ? { starter: owner } : {}),
    };
  }
  if (kind === 'farkle') return { target: farkleTarget(t), entry: farkleEntry(t), three: flag(t, 'three'), teams: flag(t, 'teams'), minBank: Math.min(1000, num(t, 'minBank', 0)) };
  if (kind === 'scopa') return { spanish: t.variant === 'spanish', teams: flag(t, 'teams'), target: scopaTarget(t), doubles: flag(t, 'doubles') };
  if (kind === 'pool') return { practice: t.variant === 'practice' };
  if (kind === 'konkan') return { teams: t.variant === 'teams', target: t.konkanTarget, open: num(t, 'open', 0) ? 72 : 51 };
  return { teams: t.variant === 'teams' || t.variant === 'cteams', complex: t.variant === 'complex' || t.variant === 'cteams', twos: t.trixTwos !== false, target: t.tarneebTarget, level: t.chessLevel };
}
