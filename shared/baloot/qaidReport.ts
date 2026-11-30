// تفاصيل التسجيلة الخاطئة (للبلاغ عن «قيد خاطئ متعمد»): تنكتب لحظة التسجيلة وتبقى في ذاكرة الطاولة،
// وما توصل الدعم إلا لو أحد بلّغ وكانت تسجيلاته الخاطئة في نفس المباراة مرتين أو أكثر.
import { type Seat, SUIT_NAMES, cardLabel, teamOf } from './cards';
import { type GameState, type QaidKind, QAID_NAMES } from './game';

const hhmm = (at: number) => new Date(at + 3 * 3600_000).toISOString().slice(11, 16);

/** وصف كامل للحظة التسجيلة: مين سجّل على مين ونوعها، والنتيجة قبل وبعد، والفرق، وأوراق الأربعة، والأرض، والغلطات الحقيقية */
export function qaidSnapshot(before: GameState, after: GameState, names: string[], by: Seat, target: Seat, kind: QaidKind, at: number): string {
  const n = (s: Seat) => names[s] ?? `المقعد ${s + 1}`;
  const team = (t: 0 | 1) => ([0, 1, 2, 3] as Seat[]).filter((s) => teamOf(s) === t).map(n).join(' و');
  const c = before.contract;
  const play = c ? (c.mode === 'hokm' ? `حكم ${c.trump ? SUIT_NAMES[c.trump] : ''}` : 'صن') + `، المشتري ${n(c.buyer)}` : 'قبل الشراء';
  const fouls = (before.fouls ?? []).map((f) => `${n(f.seat)}: ${QAID_NAMES[f.kind]} (اللفة ${f.trickNo + 1})`);
  return [
    `${hhmm(at)} — ${n(by)} سجّل على ${n(target)}: ${QAID_NAMES[kind]} — طلع خاطئ`,
    `  اللعب: ${play}، اللفة ${before.trickNo + 1}`,
    `  الفرق: فريق ${team(0)} ضد فريق ${team(1)}`,
    `  النتيجة قبل التسجيلة: ${before.scores[0]} - ${before.scores[1]}، وبعدها: ${after.scores[0]} - ${after.scores[1]}`,
    `  الأوراق في الأيدي:`,
    ...([0, 1, 2, 3] as Seat[]).map((s) => `    ${n(s)}: ${(before.hands[s] ?? []).map(cardLabel).join('، ') || 'ما بقى معه شي'}`),
    ...(before.trick.length ? [`  على الأرض: ${before.trick.map((p) => `${n(p.seat)} ${cardLabel(p.card)}`).join('، ')}`] : []),
    `  الغلطات الحقيقية في الصكة: ${fouls.length ? fouls.join('، ') : 'ما فيه'}`,
  ].join('\n');
}
