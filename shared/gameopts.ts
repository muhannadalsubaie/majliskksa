// خيارات الألعاب الجديدة (لونو، 99 مجلسك، فاركل، سكوبا) في صفحة المقاعد.
// الخادم يرسل للتطبيق قائمة أدوات (اختيار، رقم، مفتاح) بقيمها الحالية، والتطبيق يرسمها كما هي
// ويرسل setOptions { key, value }. النمط (99 الأكلات، سكوبا الإسبانية) والفرق في لونو محفوظة في variant.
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
}

export const NEW_OPT_KINDS = ['lono', 'n99', 'farkle', 'scopa'];
const num = (t: TableData, k: string, def: number) => (typeof t.gopts?.[k] === 'number' ? (t.gopts[k] as number) : def);
const flag = (t: TableData, k: string) => t.gopts?.[k] === true;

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
    case 'n99': return [
      { key: 'mode', label: 'النمط', kind: 'choice', choices: ['99 مجلسك', '99 الأكلات'], value: t.variant === 'tricks' ? 1 : 0 },
      ...(t.variant === 'tricks' ? [] : [{ key: 'lives', label: 'الأرواح', kind: 'number' as const, value: num(t, 'lives', 3), min: 1, max: 5, step: 1 }]),
    ];
    case 'farkle': return [
      { key: 'target', label: 'الهدف', kind: 'number', value: farkleTarget(t), min: 1000, max: 100000, step: 1000 },
      { key: 'entry', label: 'أول دخول', kind: 'number', value: farkleEntry(t), min: 100, max: Math.min(10000, farkleTarget(t)), step: 100 },
      { key: 'three', label: 'ثلاث فاركل ورا بعض تنقص 1000', kind: 'toggle', value: flag(t, 'three') ? 1 : 0 },
    ];
    case 'scopa': return [
      { key: 'mode', label: 'النوع', kind: 'choice', choices: ['سكوبا', 'سكوبا الإسبانية'], value: t.variant === 'spanish' ? 1 : 0 },
      { key: 'teams', label: 'اللعب', kind: 'choice', choices: ['فردي', 'فرق'], value: flag(t, 'teams') ? 1 : 0 },
      { key: 'target', label: 'الهدف', kind: 'number', value: scopaTarget(t), min: 11, max: 51, step: 1 },
      ...(t.variant === 'spanish' ? [{ key: 'doubles', label: 'المضاعفات', kind: 'toggle' as const, value: flag(t, 'doubles') ? 1 : 0 }] : []),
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
  else if (t.kind === 'n99' && key === 'mode') variant = (v ? 'tricks' : 'classic') as GameVariant;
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
  return optControls(t).filter((c) => c.key !== 'mode').map((c) => `${c.label}: ${c.kind === 'choice' ? c.choices![c.value] : c.kind === 'toggle' ? (c.value ? 'نعم' : 'لا') : c.value}`).join('، ');
}

/** عدد اللاعبين المسموح (null = حسب المحرك) */
export function optCounts(t: TableData): number[] | null {
  if (t.kind === 'lono' && t.variant === 'teams') return [4];
  if (t.kind === 'n99' && t.variant === 'tricks') return [3];
  if (t.kind === 'scopa' && flag(t, 'teams')) return [4];
  return null;
}

/** خيارات بداية اللعبة للمحرك */
export function newGameOpts(t: TableData): Record<string, unknown> {
  const kind = t.kind;
  if (kind === 'lono') return { teams: t.variant === 'teams', target: lonoTarget(t) };
  if (kind === 'n99') return { tricks: t.variant === 'tricks', lives: num(t, 'lives', 3) };
  if (kind === 'farkle') return { target: farkleTarget(t), entry: farkleEntry(t), three: flag(t, 'three') };
  if (kind === 'scopa') return { spanish: t.variant === 'spanish', teams: flag(t, 'teams'), target: scopaTarget(t), doubles: flag(t, 'doubles') };
  return { teams: t.variant === 'teams' || t.variant === 'cteams', complex: t.variant === 'complex' || t.variant === 'cteams', twos: t.trixTwos !== false, target: kind === 'konkan' ? t.konkanTarget : t.tarneebTarget, level: t.chessLevel };
}
