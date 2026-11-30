// البلاغ عن لاعب من داخل الطاولة: السبب، وسجل اللي صار في الطاولة قبل البلاغ، ويوصل للدعم كتذكرة.
import { hasBadWord } from './badwords';

/** أسباب البلاغ (نفس الترتيب في التطبيقين). baloot = تطلع في البلوت بس */
export const REPORT_REASONS: { id: string; label: string; baloot?: boolean }[] = [
  { id: 'qadhf', label: 'قذف' },
  { id: 'insult', label: 'شتم وسب' },
  { id: 'obscene', label: 'كلام بذيء' },
  { id: 'sabotage', label: 'تخريب اللعب' },
  { id: 'falseQaid', label: 'قيد خطأ متعمد', baloot: true },
  { id: 'cheat', label: 'غش أو تواطؤ' },
  { id: 'other', label: 'سبب آخر' },
];

/** سطر في سجل الطاولة القريب: دردشة أو حركة أو إعلان */
export interface RecentLine { at: number; uid?: string; kind: 'chat' | 'move' | 'event'; text: string }

/** السجل يحفظ آخر ١٥ دقيقة (وبحد ٤٠٠ سطر) */
export const RECENT_MS = 15 * 60_000;
export const RECENT_MAX = 400;

export function pushRecent(list: RecentLine[], line: RecentLine, now = line.at): RecentLine[] {
  list.push(line);
  const from = now - RECENT_MS;
  let cut = 0;
  while (cut < list.length && (list[cut].at < from || list.length - cut > RECENT_MAX)) cut++;
  return cut ? list.slice(cut) : list;
}

const hhmmss = (at: number) => new Date(at + 3 * 3600_000).toISOString().slice(11, 19);

/** نص التذكرة: مين بلّغ على مين وليش، ثم كلام المبلَّغ عنه، ثم سجل الطاولة كامل (بتوقيت السعودية) */
export function reportText(r: {
  reporter: string; target: string; targetUid: string; reason: string; note: string;
  game: string; tableId: string; seat: string; at: number; recent: RecentLine[];
}): string {
  const label = REPORT_REASONS.find((x) => x.id === r.reason)?.label ?? 'سبب آخر';
  const mine = r.recent.filter((l) => l.uid === r.targetUid && l.kind === 'chat');
  const bad = mine.filter((l) => hasBadWord(l.text));
  const out = [
    `🚩 بلاغ عن لاعب`,
    `المبلِّغ: ${r.reporter}`,
    `المبلَّغ عنه: ${r.target} (${r.seat})`,
    `السبب: ${label}`,
    ...(r.note ? [`ملاحظة المبلِّغ: ${r.note}`] : []),
    `اللعبة: ${r.game} — الطاولة ${r.tableId.slice(0, 8)} — الوقت ${hhmmss(r.at)} بتوقيت السعودية`,
    '',
    `كلام ${r.target} في الدردشة (${mine.length} رسالة${bad.length ? `، منها ${bad.length} فيها كلام بذيء ⚠️` : ''}):`,
    ...(mine.length ? mine.map((l) => `${hhmmss(l.at)} ${hasBadWord(l.text) ? '⚠️ ' : ''}${l.text}`) : ['— ما كتب شي —']),
    '',
    `سجل الطاولة (آخر ${Math.round(RECENT_MS / 60_000)} دقيقة: الدردشة والحركات والإعلانات، وسطور ${r.target} عليها ◀):`,
    ...r.recent.map((l) => `${hhmmss(l.at)} ${l.uid === r.targetUid ? '◀ ' : ''}${l.kind === 'chat' && hasBadWord(l.text) ? '⚠️ ' : ''}${l.text}`),
  ];
  return out.join('\n').slice(0, 19000);
}
