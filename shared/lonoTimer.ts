// لونو: اللي يرمي الورقة قبل الأخيرة وما يعلن، له ثانية سماح يعلن فيها،
// بعدها يصير مكشوف ٣ ثواني بس: أي أحد يقدر يكشفه فيها (حتى لو لعب اللي بعده)، وبعدها ما أحد يقدر.
import type { TableData } from './table';
import type { LonoState } from './cards/lono';

export const LONO_GRACE = 1000;
export const LONO_WINDOW = 3000;

const lonoOf = (t: TableData): LonoState | null => (t.cards?.game === 'lono' ? (t.cards.state as LonoState) : null);

/** بعد كل تغيير: نسجّل وقت بداية السماح للي بقت له ورقة */
export function refreshLonoTimer(t: TableData, now = Date.now()): TableData {
  const s = lonoOf(t);
  const seat = s ? (s.pend ?? s.risk ?? null) : null;
  if (seat === null) {
    if (!t.lonoAt) return t;
    const { lonoAt: _l, ...rest } = t; void _l; return rest as TableData;
  }
  if (s!.pend != null && t.lonoAt?.seat !== s!.pend) return { ...t, lonoAt: { seat: s!.pend, at: now } };
  if (!t.lonoAt) return { ...t, lonoAt: { seat, at: now - (s!.pend != null ? 0 : LONO_GRACE) } };
  return t;
}

/** الموعد الجاي (للمنبه) */
export function lonoDeadline(t: TableData): number | null {
  const s = lonoOf(t);
  if (!s || !t.lonoAt) return null;
  if (s.pend != null) return t.lonoAt.at + LONO_GRACE;
  if (s.risk != null) return t.lonoAt.at + LONO_GRACE + LONO_WINDOW;
  return null;
}

/** وصل الموعد: السماح خلص (يصير مكشوف) أو الكشف خلص (ما أحد يقدر يكشفه) */
export function lonoTick(t: TableData, now = Date.now()): TableData | null {
  const s = lonoOf(t);
  const dl = lonoDeadline(t);
  if (!s || dl === null || now < dl - 50) return null;
  const state: LonoState = s.pend != null ? { ...s, risk: s.pend, pend: null } : { ...s, risk: null };
  const t2: TableData = { ...t, cards: { ...t.cards!, state } };
  return state.risk === null ? refreshLonoTimer(t2, now) : t2;
}
