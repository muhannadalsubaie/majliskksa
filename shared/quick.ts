// اللعب السريع: يختار اللعبة وينفتح له مقعد على طول. ينتظر دقيقة، واللي ينقص تكمّله الروبوتات.
// الطاولة بدون مالك: السيرفر يديرها (إعدادات ومقاعد ثابتة). دوال نقية يستخدمها الخادم.
import { otherActive, type GameKind } from './games';
import { type Member, type TableData, hasGame, newTable, qaidWindow, replaceSeat, seatBot, seatOf } from './table';

/** أقل جيل من التطبيق يعرف اللعب السريع */
export const QUICK_GEN = 4;
/** انتظار اللاعبين قبل ما تكمّل الروبوتات */
export const QUICK_WAIT_MS = 60_000;
/** اكتمل العدد: لحظات عشان آخر واحد يلحق يفتح الطاولة */
export const QUICK_FULL_MS = 3_000;
/** من بداية اللعبة: كم يقدر أحد يدخل بدل روبوت */
export const QUICK_TAKE_MS = 3 * 60_000;
/** «العب مرة ثانية»: أول واحد يضغط يبدأ العد للباقين */
export const QUICK_AGAIN_MS = 30_000;
/** يعيدون وطلع أحد الجالسين: مهلة قصيرة قبل ما تبدأ للباقين (كانت تبدأ على طول، ثم يطلع الأخير وتنقفل) */
export const QUICK_LEFT_MS = 8_000;
/** خلصت اللعبة وما أحد ضغط: الطاولة تنقفل */
export const QUICK_IDLE_MS = 2 * 60_000;
/** وقت الدور (ثواني)، والشطرنج ساعة لكل لاعب (دقايق) */
export const QUICK_TURN = 30;
export const QUICK_CHESS_MINS = 10;

export interface QuickTable {
  /** wait: ينتظر لاعبين، play: يلعبون، over: خلصت اللعبة */
  phase: 'wait' | 'play' | 'over';
  /** wait: نهاية العداد. over: نهاية انتظار الباقين بعد أول «العب مرة ثانية» */
  until?: number;
  /** play: لين متى يدخل أحد بدل روبوت */
  takeUntil?: number;
  /** over: ما أحد ضغط «العب مرة ثانية» */
  closeAt?: number;
  /** over: طلع أحد الجالسين، ننتظر until حتى لو كل الباقين موافقين */
  hold?: boolean;
  /** wait: وافقوا يبدون مع الروبوتات. over: ضغطوا «العب مرة ثانية» */
  yes: string[];
}

export const quickSize = (kind: GameKind): number => (kind === 'chess' || kind === 'pool' ? 2 : 4);
/** مالك اسمي ما أحد يقدر يكونه: ما تطلع لأحد أدوات المالك */
export const quickOwner = (id: string) => `quick:${id}`;

export function newQuickTable(id: string, user: { uid: string; username: string }, kind: GameKind, now: number): TableData {
  const t = newTable(id, user, false, now, kind);
  return { ...t, ownerUid: quickOwner(id), quick: { phase: 'wait', until: now + QUICK_WAIT_MS, yes: [] } };
}

export const quickHumans = (t: TableData): string[] => t.seats.filter((m): m is Member => !!m && !m.isBot).map((m) => m.uid);
const size = (t: TableData) => quickSize(t.kind ?? 'baloot');
const freeSeat = (t: TableData) => t.seats.findIndex((m, i) => m === null && i < size(t));
const botSeat = (t: TableData) => t.seats.findIndex((m) => !!m?.isBot);
export const quickActive = (t: TableData) => !!(t.game && t.game.phase !== 'matchOver') || qaidWindow(t.game) || otherActive(t);

/** يقدر لاعب جديد يجلس فيها الحين؟ (مقعد فاضي وقت الانتظار، أو روبوت أول اللعبة، أو روبوت وهم يعيدون) */
export function quickOpen(t: TableData, now: number): boolean {
  const q = t.quick;
  if (!q) return false;
  if (q.phase === 'wait') return freeSeat(t) >= 0 && (q.until ?? 0) > now;
  if (botSeat(t) < 0) return false;
  if (q.phase === 'play') return (q.takeUntil ?? 0) > now && quickActive(t);
  return (q.until ?? 0) > now;
}

/** يجلس لاعب جديد. null = ما عاد فيها مكان */
export function quickSit(t: TableData, user: { uid: string; username: string }, now: number): { table: TableData; events: string[] } | null {
  const q = t.quick;
  if (!q) return null;
  if (seatOf(t, user.uid) !== null) return { table: t, events: [] };
  if (!quickOpen(t, now)) return null;
  const me: Member = { uid: user.uid, username: user.username, isBot: false };
  const paid = [...new Set([...t.paid, user.uid])];
  const joinOrder = [...(t.joinOrder ?? []).filter((u) => u !== user.uid), user.uid];
  if (q.phase === 'wait') {
    const seats = [...t.seats];
    seats[freeSeat(t)] = me;
    let next: TableData = { ...t, seats, paid, joinOrder, spectators: t.spectators.filter((m) => m.uid !== user.uid) };
    const left = quickMissing(next);
    if (!left) next = { ...next, quick: { ...q, until: Math.min(q.until ?? Infinity, now + QUICK_FULL_MS) } };
    return { table: next, events: [`دخل ${user.username}، ${left ? leftText(left) : 'اكتمل العدد'}`] };
  }
  const seat = botSeat(t);
  const bot = t.seats[seat]!.username;
  const base = t.spectators.some((m) => m.uid === user.uid) ? t : { ...t, spectators: [...t.spectators, me] };
  const next = { ...replaceSeat(base, seat as 0, user.uid), paid, joinOrder };
  return {
    table: q.phase === 'over' ? { ...next, quick: { ...q, yes: [...q.yes, user.uid] } } : next,
    events: [`دخل ${user.username} مكان الروبوت ${bot}`],
  };
}

export const quickMissing = (t: TableData): number => Math.max(0, size(t) - t.seats.filter(Boolean).length);
export const leftText = (n: number) => (n === 1 ? 'باقي لاعب واحد' : n === 2 ? 'باقي لاعبين' : `باقي ${n} لاعبين`);

/** ضغط «ابدأ الآن مع البوتات» أو «العب مرة ثانية» */
export function quickYes(t: TableData, uid: string, now: number): TableData {
  const q = t.quick;
  if (!q || q.phase === 'play' || seatOf(t, uid) === null || q.yes.includes(uid)) return t;
  const yes = [...q.yes, uid];
  if (q.phase === 'wait') return { ...t, quick: { ...q, yes } };
  return { ...t, quick: { phase: 'over', yes, until: q.until ?? now + QUICK_AGAIN_MS } };
}

/** تبدأ الحين؟ كل الجالسين وافقوا، أو خلص العداد */
export function quickReady(t: TableData, now: number): boolean {
  const q = t.quick;
  if (!q || q.phase === 'play') return false;
  const humans = quickHumans(t);
  if (!humans.length) return false;
  if (q.until !== undefined && now >= q.until - 50) return true;
  return !q.hold && humans.every((u) => q.yes.includes(u));
}

/** طلع لاعب من مقعده وهم يختارون يعيدون: لو كل الباقين موافقين ما تبدأ على طول */
export function quickLeft(t: TableData, now: number): TableData {
  const q = t.quick;
  if (q?.phase !== 'over' || !quickReady(t, now)) return t;
  return { ...t, quick: { ...q, hold: true, until: Math.min(q.until ?? Infinity, now + QUICK_LEFT_MS) } };
}

/** المقاعد جاهزة للبداية: اللي ما ضغط «العب مرة ثانية» يصير متفرج، والروبوتات تكمّل */
export function quickFill(t: TableData, rng: () => number): TableData {
  const q = t.quick!;
  let cur = t;
  if (q.phase === 'over') {
    const out = t.seats.filter((m): m is Member => !!m && !m.isBot && !q.yes.includes(m.uid));
    cur = { ...t, seats: t.seats.map((m) => (m && out.includes(m) ? null : m)), spectators: [...t.spectators, ...out] };
  }
  for (let i = 0; i < size(cur); i++) if (!cur.seats[i]) cur = seatBot(cur, i as 0, rng);
  return cur;
}

export const quickStarted = (t: TableData, now: number): TableData => ({ ...t, quick: { phase: 'play', takeUntil: now + QUICK_TAKE_MS, yes: [] } });

/** خلصت اللعبة: يختارون يعيدون أو يطلعون. null = ما تغيّر شي */
export function quickOver(t: TableData, now: number): TableData | null {
  if (t.quick?.phase !== 'play' || !hasGame(t) || quickActive(t)) return null;
  return { ...t, quick: { phase: 'over', yes: [], closeAt: now + QUICK_IDLE_MS } };
}

/** أقرب موعد يحتاج الخادم يصحى له */
export const quickAt = (t: TableData | null): number | null => t?.quick?.until ?? t?.quick?.closeAt ?? null;

/** للتطبيق: left = الباقي بالملي ثانية (ساعة الجوال ممكن تكون غلط) */
export function quickView(t: TableData, uid: string, now: number) {
  const q = t.quick!;
  const humans = quickHumans(t);
  return {
    phase: q.phase, size: size(t), missing: quickMissing(t), humans: humans.length,
    ...(q.until !== undefined ? { left: Math.max(0, q.until - now) } : {}),
    yes: humans.filter((u) => q.yes.includes(u)), mine: q.yes.includes(uid),
  };
}
