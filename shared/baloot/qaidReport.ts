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
  // اللي انحسب بسبب التسجيلة الخاطئة: القيد كامل لفريق المسجَّل عليه
  const winner = teamOf(target);
  const h = after.lastHand;
  const pts = h?.points[winner] ?? 0;
  const proj = h?.projectPoints?.[winner] ?? 0;
  const base = c?.mode === 'sun' ? 26 : 16;
  const level = before.doubling?.level ?? 1;
  const levelName = level === 2 ? 'دبل' : level === 3 ? 'ثري' : level === 4 ? 'فور' : '';
  return [
    `${hhmm(at)} — ${n(by)} سجّل على ${n(target)}: ${QAID_NAMES[kind]} — طلع خاطئ`,
    `  نوع القيد: ${QAID_NAMES[kind]}`,
    `  اللعب: ${play}${levelName ? `، ${levelName}` : ''}${before.doubling?.gahwa ? '، قهوة' : ''}، اللفة ${before.trickNo + 1} من 8`,
    `  الفرق: فريق ${team(0)} ضد فريق ${team(1)}`,
    `  الأكلات لين وقت التسجيلة: فريق ${team(0)} ${before.tricksWon[0]}، فريق ${team(1)} ${before.tricksWon[1]}`,
    `  أبناط الأوراق المأكولة: فريق ${team(0)} ${before.cardAbnat[0]}، فريق ${team(1)} ${before.cardAbnat[1]}`,
    `  اللي انحسب: القيد لفريق ${team(winner)} — ${pts} نقطة (الأساس ${base}${level > 1 ? ` × ${level}` : ''}${proj ? ` + مشاريع ${proj}` : ''})`,
    `  النتيجة قبل التسجيلة: ${before.scores[0]} - ${before.scores[1]}، وبعدها: ${after.scores[0]} - ${after.scores[1]}`,
    `  الأوراق المتبقية مع كل لاعب:`,
    ...([0, 1, 2, 3] as Seat[]).map((s) => {
      const hand = before.hands[s] ?? [];
      return `    ${n(s)} (${hand.length}): ${hand.map(cardLabel).join('، ') || 'ما بقى معه شي'}`;
    }),
    ...(before.trick.length ? [`  على الأرض (اللفة الحالية): ${before.trick.map((p) => `${n(p.seat)} ${cardLabel(p.card)}`).join('، ')}`] : []),
    ...(before.lastTrick ? [`  اللفة اللي قبلها: ${before.lastTrick.cards.map((p) => `${n(p.seat)} ${cardLabel(p.card)}`).join('، ')} — أكلها ${n(before.lastTrick.winner)}`] : []),
    `  الغلطات الحقيقية في الصكة: ${fouls.length ? fouls.join('، ') : 'ما فيه'}`,
  ].join('\n');
}
