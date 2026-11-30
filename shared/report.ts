// البلاغ عن لاعب من داخل الطاولة (أي لاعب أو مشاهد): السيرفر يتحقق منه بنفسه من ذاكرة الطاولة،
// ولو تحقق يوصل للدعم على طول ومعه الدليل بس (بدون سجل الطاولة).
import { hasBadWord } from './badwords';

/** أسباب البلاغ (نفس الترتيب في التطبيقين). baloot = تطلع في البلوت بس */
export const REPORT_REASONS: { id: string; label: string; baloot?: boolean }[] = [
  { id: 'insult', label: 'قذف أو شتم' },
  { id: 'falseQaid', label: 'قيد خاطئ متعمد', baloot: true },
  { id: 'other', label: 'أخرى' },
];

/** شي في ذاكرة الطاولة (ما ينحفظ): رسالة دردشة بنصها الأصلي، أو قيد خاطئ */
export interface RecentLine { at: number; uid: string; kind: 'chat' | 'wrongQaid'; text: string; /** رقم المباراة (للتسجيلات الخاطئة) */ match?: number }

/** القيد الخاطئ يتحقق لما يكون للاعب تسجيلتين خاطئتين أو أكثر في نفس المباراة */
export const WRONG_QAID_MIN = 2;

/** الذاكرة تشيل آخر ١٥ دقيقة بس (وبحد ٤٠٠) */
export const RECENT_MS = 15 * 60_000;
export const RECENT_MAX = 400;

export function pushRecent(list: RecentLine[], line: RecentLine, now = line.at): RecentLine[] {
  list.push(line);
  const from = now - RECENT_MS;
  let cut = 0;
  // التسجيلات الخاطئة تبقى لين تخلص المباراة (الدردشة ربع ساعة بس)
  while (cut < list.length && ((list[cut].at < from && list[cut].kind !== 'wrongQaid') || list.length - cut > RECENT_MAX)) cut++;
  return cut ? list.slice(cut) : list;
}

const ORDINALS = ['الأول', 'الثاني', 'الثالث', 'الرابع', 'الخامس', 'السادس', 'السابع', 'الثامن', 'التاسع', 'العاشر'];
const hhmm = (at: number) => new Date(at + 3 * 3600_000).toISOString().slice(11, 16);

/**
 * التحقق من البلاغ: الدليل من ذاكرة الطاولة (آخر ربع ساعة).
 * قذف أو شتم = رسائل فيها كلام بذيء من المبلَّغ عنه؛ قيد خاطئ = تسجيلات خاطئة منه؛ أخرى = ما يتحقق (تروح بملاحظة المبلِّغ).
 * يرجع الدليل، أو null لو ما تحقق
 */
export function verifyReport(reason: string, targetUid: string, recent: RecentLine[], now: number, match = 0): string[] | null {
  const mine = recent.filter((l) => l.uid === targetUid && now - l.at <= RECENT_MS);
  if (reason === 'insult') {
    const bad = mine.filter((l) => l.kind === 'chat' && hasBadWord(l.text));
    return bad.length ? bad.map((l) => `${hhmm(l.at)} ${l.text}`) : null;
  }
  if (reason === 'falseQaid') {
    // التسجيلات الخاطئة في المباراة الحالية بس (مو مقيدة بربع ساعة)
    const wrong = recent.filter((l) => l.uid === targetUid && l.kind === 'wrongQaid' && l.match === match);
    // كل تسجيلة بتفاصيلها كاملة (الوقت فيها)
    return wrong.length >= WRONG_QAID_MIN ? wrong.map((l) => l.text) : null;
  }
  return [];
}

/** نص التذكرة: مين بلّغ على مين وليش، والدليل اللي لقاه السيرفر */
export function reportText(r: {
  reporter: string; target: string; reason: string; note: string; game: string; tableId: string; seat: string; at: number; evidence: string[];
}): string {
  const label = REPORT_REASONS.find((x) => x.id === r.reason)?.label ?? 'أخرى';
  const verified = r.reason !== 'other';
  return [
    `🚩 بلاغ عن لاعب${verified ? ' — تحقق منه السيرفر ✅' : ' — سبب آخر (ما يتحقق منه السيرفر)'}`,
    `المبلِّغ: ${r.reporter}`,
    `المبلَّغ عنه: ${r.target} (${r.seat})`,
    `السبب: ${label}`,
    ...(r.note ? [`ملاحظة المبلِّغ: ${r.note}`] : []),
    `اللعبة: ${r.game} — الطاولة ${r.tableId.slice(0, 8)} — الساعة ${hhmm(r.at)} بتوقيت السعودية`,
    ...(r.evidence.length ? ['', r.reason === 'insult' ? `الدليل (رسائله في الدردشة، ${r.evidence.length}):` : `الدليل (تسجيلاته الخاطئة في نفس المباراة، ${r.evidence.length}):`, ...(r.reason === 'falseQaid' ? r.evidence.flatMap((e, i) => ['', `— القيد ${ORDINALS[i] ?? i + 1} —`, e]) : r.evidence)] : []),
  ].join('\n').slice(0, 19000);
}
