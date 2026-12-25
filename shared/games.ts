// الدومينو والجاكارو على طاولات مجلسك: بدء المباراة، تطبيق الحركات وإعلاناتها، دور الروبوت،
// وما يراه كل لاعب (بلا كشف قطع/أوراق غيره). البلوت له منطقه في table.ts.
import type { TableData } from './table';
import { human } from './botPace';
import {
  type DominoAction, type DominoState, type Side, type Tile, applyDomino, newMatch as newDomino, nextHand as nextDominoHand, playable as dominoPlayable,
} from './domino/engine';
import { dominoBotAction } from './domino/bot';
import { handAnnouncement as dominoHandText, moveAnnouncement as dominoMoveText, sideName as dominoSideName } from './domino/labels';
import {
  JackarooError, type Card, type JackarooAction, type JackarooState, type MoveSpec, COMPLEX_RULES, DEFAULT_RULES as JACKAROO_CLASSIC,
  applyJackaroo, legalMoves as jackarooLegal, newGame as newJackaroo, teamOf,
} from './jackaroo/engine';
import { jackarooBotAction } from './jackaroo/bot';
import { moveAnnouncement as jackarooMoveText } from './jackaroo/labels';
import { type LudoAction, type LudoState, DEFAULT_RULES as LUDO_SOLO, TEAM_RULES as LUDO_TEAMS, applyLudo, moveOptions, poolOf, newGame as newLudo } from './ludo/engine';
import { ludoBotAction } from './ludo/bot';
import { COLOR_NAMES, moveAnnouncement as ludoMoveText, rollName } from './ludo/labels';
import { type CardAction, CARD_ENGINES, CARD_NAMES, isCardKind } from './cards';
import { newGameOpts } from './gameopts';
import { cardsFx } from './cards/sfx';
import type { CardGameKind } from './cards/types';
import type { PoolState } from './cards/pool';

export type GameKind = 'baloot' | 'domino' | 'jackaroo' | 'ludo' | CardGameKind;
/**
 * الألعاب الجديدة اللي تنزل مع التحديث الجاي: في الخادم العام تشتغل بس للنسخة الجديدة من التطبيق
 * (النسخة القديمة ما تعرفها ولا تشوف طاولاتها)
 */
export const NEW_KINDS: GameKind[] = ['chess', 'lono', 'n99', 'farkle', 'scopa', 'pool'];
/** أقل جيل من التطبيق (X-App-Gen) يعرف اللعبة: البلياردو من الجيل ٣ (2.0.10)، وباقي الجديدة من الجيل ٢، والقديمة 0 */
export const minGen = (k: GameKind): number => (k === 'pool' ? 3 : NEW_KINDS.includes(k) ? 2 : 0);
/** ألعاب الورق الجديدة (تجريبية: تطلع بس لأسماء مستخدمين محددة) */
export const BETA_KINDS: GameKind[] = ['tarneeb', 'trix', 'konkan', 'shayeb'];
/** classic: الافتراضي (والفردي في لودو)، complex: جاكارو كمبلكس، teams: لودو فرق */
/** نسخ الألعاب: الجاكارو كمبلكس، اللودو فرق، الدومينو هدف 150 أو 200 (العادي 100) */
export type GameVariant = 'classic' | 'complex' | 'teams' | 't150' | 't200' | 'cteams' | 'tricks' | 'spanish' | 'move' | 'practice';
export const GAME_NAMES: Record<GameKind, string> = { baloot: 'بلوت', domino: 'دومينو', jackaroo: 'جاكارو', ludo: 'لودو', ...CARD_NAMES };
/** اسم اللعبة مع نسختها: "جاكارو كمبلكس"، "لودو فرق" */
export const gameTitle = (kind: GameKind, variant?: GameVariant) =>
  kind === 'n99' ? (variant === 'tricks' ? '99 المجلس' : variant === 'move' ? '99 الحركة' : '99 كلاسيك') : kind === 'scopa' && variant === 'spanish' ? 'سكوبا الإسبانية' : kind === 'lono' && variant === 'teams' ? 'لونو فرق' : kind === 'pool' && variant === 'practice' ? 'بلياردو تدريب' :
  GAME_NAMES[kind] + (kind === 'konkan' && variant === 'teams' ? ' فرق' : kind === 'trix' ? `${variant === 'complex' || variant === 'cteams' ? ' كمبلكس' : ''}${variant === 'teams' || variant === 'cteams' ? ' فرق' : ''}`
    : kind === 'jackaroo' && variant === 'complex' ? ' كمبلكس' : kind === 'ludo' && variant === 'teams' ? ' فرق'
    : '');
/** هدف مباراة الدومينو: 100 أو 150 أو 200 */
export const dominoTarget = (variant?: GameVariant) => (variant === 't150' ? 150 : variant === 't200' ? 200 : 100);
/** النسخ الصالحة لكل لعبة (الأولى هي الافتراضية) */
export const VARIANTS: Record<GameKind, GameVariant[]> = {
  baloot: ['classic'], domino: ['classic', 't150', 't200'], jackaroo: ['classic', 'complex'], ludo: ['classic', 'teams'],
  tarneeb: ['classic'], trix: ['classic', 'teams', 'complex', 'cteams'], konkan: ['classic', 'teams'], shayeb: ['classic'], chess: ['classic'],
  lono: ['classic', 'teams'], n99: ['classic', 'move', 'tricks'], farkle: ['classic'], scopa: ['classic', 'spanish'], pool: ['classic', 'practice'],
};

/** الدومينو على الطاولة: 4 لاعبين شراكة حتى 100 */
export const TABLE_DOMINO_RULES = { players: 4, target: 100 } as const;

type Rng = () => number;
const names = (t: TableData) => t.seats.map((m, i) => m?.username ?? `المقعد ${i + 1}`);
const teamName = (t: TableData, team: number) => `فريق ${names(t)[team]} و${names(t)[team + 2]}`;
export const kindOf = (t: TableData): GameKind => t.kind ?? 'baloot';

/** هل المباراة جارية (للدومينو والجاكارو) */
export function otherActive(t: TableData): boolean {
  if (t.cards) return !CARD_ENGINES[t.cards.game].over(t.cards.state);
  if (t.domino) return t.domino.phase !== 'matchOver';
  if (t.jackaroo) return t.jackaroo.phase === 'playing';
  if (t.ludo) return t.ludo.phase !== 'over';
  return false;
}

export function startOther(t: TableData, rng: Rng): { table: TableData; events: string[] } {
  const kind = kindOf(t);
  if (isCardKind(kind)) {
    const seats = t.seats.map((m, i) => (m ? i : -1)).filter((i) => i >= 0);
    const r = CARD_ENGINES[kind].newGame(rng, seats, names(t), newGameOpts(t));
    return { table: { ...t, cards: { game: kind, state: r.state, fx: cardsFx(kind, null, r.state, null, -1, t.cards?.fx) }, domino: null, jackaroo: null, ludo: null, game: null }, events: r.events };
  }
  if (kindOf(t) === 'domino') {
    // لاعبين أو ثلاثة (كل واحد لنفسه) أو أربعة (فريقين)، والهدف 100 أو 150 أو 200
    const players = t.seats.filter(Boolean).length as 2 | 3 | 4;
    const domino = newDomino(rng, { players, target: t.dominoTarget ?? dominoTarget(t.variant), teams: t.dominoTeams !== false });
    const opening = domino.hands[domino.turn].filter((x) => x.a === x.b).sort((x, y) => y.a - x.a)[0];
    return {
      table: { ...t, domino, jackaroo: null, ludo: null, game: null, dominoLog: [{ hand: domino.handNo, lines: [] }] },
      events: [`بدأت مباراة الدومينو${players < 4 ? ` بين ${players} لاعبين، كل واحد لنفسه` : ''}، الهدف ${domino.rules.target} نقطة`, domino.phase === 'chooseStarter' && opening
        ? `${names(t)[domino.turn]} معه ${opening.a} ${opening.a}: يختار من يبدأ، هو أو شريكه`
        : opening ? `يبدأ ${names(t)[domino.turn]}، معه ${opening.a} ${opening.a}، ويلعب أي قطعة` : `يبدأ ${names(t)[domino.turn]}، صاحب أعلى مجموع`],
    };
  }
  if (kindOf(t) === 'ludo') {
    const players = t.seats.filter(Boolean).length as 2 | 3 | 4;
    const ludo = newLudo(rng, t.variant === 'teams' ? LUDO_TEAMS : { ...LUDO_SOLO, players });
    return {
      table: { ...t, ludo, domino: null, jackaroo: null, game: null, ludoLog: [] },
      events: [
        `بدأت لودو${t.variant === 'teams' ? ' فرق' : ''}. ${ludo.seats.map((i) => `${names(t)[i]} ${COLOR_NAMES[i]}`).join('، ')}`,
        `يبدأ ${names(t)[ludo.turn]}`,
      ],
    };
  }
  // لاعبين أو ثلاثة: كل واحد لنفسه؛ أربعة: فريقين
  const seats = t.seats.map((m, i) => (m ? i : -1)).filter((i) => i >= 0);
  const jackaroo = newJackaroo(rng, t.variant === 'complex' ? COMPLEX_RULES : JACKAROO_CLASSIC, seats);
  return {
    table: { ...t, jackaroo, domino: null, ludo: null, game: null },
    events: [`بدأت الجاكارو${t.variant === 'complex' ? ' كمبلكس' : ''}${seats.length < 4 ? ` بين ${seats.length} لاعبين، كل واحد لنفسه` : ''}. وُزّعت ${jackaroo.hands[jackaroo.turn].length} أوراق، يبدأ ${names(t)[jackaroo.turn]}`],
  };
}

// ───── الحركات (من اللاعب أو الروبوت) ─────

const isTile = (x: unknown): x is Tile => {
  const t = x as Tile;
  return !!t && Number.isInteger(t.a) && Number.isInteger(t.b) && t.a >= 0 && t.a <= 6 && t.b >= 0 && t.b <= 6;
};

/** يبني حركة الدومينو من رسالة العميل (المقعد من هوية المتصل) */
export function parseDomino(raw: unknown, seat: number): DominoAction | null {
  const a = raw as Record<string, unknown> | null;
  if (!a) return null;
  if (a.type === 'draw') return { type: 'draw', seat };
  if (a.type === 'pass') return { type: 'pass', seat };
  if (a.type === 'starter' && typeof a.starter === 'number') return { type: 'starter', seat, starter: a.starter };
  if (a.type === 'lock') return { type: 'lock', seat, double: a.double === true };
  if (a.type === 'play' && isTile(a.tile)) {
    const side = a.side === 'left' || a.side === 'right' ? (a.side as Side) : undefined;
    return { type: 'play', seat, tile: { a: a.tile.a, b: a.tile.b }, side };
  }
  return null;
}

/** حركة الجاكارو: المحرك نفسه يتحقق أن الورقة معه وأن الحركة من حركاتها المسموحة */
export function parseJackaroo(raw: unknown, seat: number): JackarooAction | null {
  const a = raw as { type?: unknown; card?: Card; move?: MoveSpec } | null;
  if (!a || !a.card || typeof a.card.rank !== 'string' || typeof a.card.suit !== 'string') return null;
  const card = { rank: a.card.rank, suit: a.card.suit };
  if (a.type === 'burn') return { type: 'burn', seat, card };
  if (a.type === 'play' && a.move && typeof a.move === 'object' && typeof a.move.kind === 'string') {
    return { type: 'play', seat, card, move: JSON.parse(JSON.stringify(a.move)) as MoveSpec };
  }
  return null;
}

/** حركة ألعاب الورق الجديدة: ضغط ورقة، أو زر (ومعه الأوراق المحددة) */
export interface CardsMove { cards: true; seat: number; action: CardAction }
export function parseCards(raw: unknown, seat: number): CardsMove | null {
  const a = raw as { op?: unknown; id?: unknown; cards?: unknown } | null;
  if (!a) return null;
  if (a.op === 'card' && Number.isInteger(a.id)) return { cards: true, seat, action: { op: 'card', id: a.id as number } };
  if (a.op === 'button' && typeof a.id === 'string' && a.id.length <= 40) {
    const ids = Array.isArray(a.cards) ? a.cards.filter((x): x is number => Number.isInteger(x)).slice(0, 20) : undefined;
    return { cards: true, seat, action: { op: 'button', id: a.id, ...(ids ? { cards: ids } : {}) } };
  }
  return null;
}

/** حركة لودو: رمي النرد، أو تحريك حجر برقمه */
export function parseLudo(raw: unknown, seat: number): LudoAction | null {
  const a = raw as { type?: unknown; token?: unknown; die?: unknown } | null;
  if (!a) return null;
  if (a.type === 'roll') return { type: 'roll', seat };
  if (a.type === 'move' && Number.isInteger(a.token)) {
    return { type: 'move', seat, token: a.token as number, ...(Number.isInteger(a.die) ? { die: a.die as number } : {}) };
  }
  return null;
}

function applyLudoEvents(t: TableData, action: LudoAction, rng: Rng): { table: TableData; events: string[] } {
  const after = applyLudo(t.ludo!, action, rng);
  // رمية تنتظر اختيار الحجر: نعلن الرمية وحدها (والحركة تُعلن بعدها بلا تكرار الرمية)
  // الأرقام المتجمعة (مثلاً ستة وثلاثة) بانتظار الاختيار
  const pool = poolOf(after).map(rollName).join(' و');
  const events = action.type === 'roll' && after.phase === 'move'
    ? [`⟦v|${action.seat}|رميت ${pool}|%n رمى ${pool}⟧`]
    : ludoMoveText(after, names(t), -1, action.type === 'roll');
  // سجل اللودو: كل رمية وحركة بالترتيب (آخر 150)
  const ludoLog = [...(t.ludoLog ?? []), ...events.filter(Boolean)].slice(-150);
  return { table: { ...t, ludo: after, ludoLog }, events };
}

/** وقت كل خطوة يمشيها الحجر في اللودو والجاكارو (نفس سرعة صوت الطقطقة في التطبيقات) */
export const STEP_MS = 220;

/** كم خطوة مشى الحجر في آخر حركة (لين يوصل): لودو أو جاكارو */
function movedSteps(before: TableData, after: TableData): { steps: number; captured: boolean } {
  if (after.ludo) {
    const m = after.ludo.lastMove;
    if (!m || m === before.ludo?.lastMove || !m.token || m.from === null || m.to === null) return { steps: 0, captured: false };
    return { steps: m.from === -1 ? 1 : m.to - m.from, captured: m.captured.length > 0 };
  }
  if (after.jackaroo) {
    const m = after.jackaroo.lastMove;
    if (!m || m === before.jackaroo?.lastMove || !m.move) return { steps: 0, captured: false };
    const mv = m.move as { kind: string; steps?: number; parts?: { steps: number }[] };
    const steps = mv.kind === 'split' ? (mv.parts ?? []).reduce((a, p) => a + p.steps, 0) : mv.kind === 'out' || mv.kind === 'swap' ? 1 : mv.steps ?? 0;
    return { steps, captured: m.captured.length > 0 };
  }
  return { steps: 0, captured: false };
}

/** البلياردو: كم يبقى الدور موقوف بعد ما توقف الكور */
const POOL_REST_MS = 900;
/** يطبق حركة لعبة غير البلوت، ولو مشى حجر: ما يبدأ اللاعب اللي بعده لين يوصل الحجر لمكانه */
export function applyOther(t: TableData, action: DominoAction | JackarooAction | LudoAction | CardsMove, rng: Rng, now = Date.now()): { table: TableData; events: string[] } {
  const { hold: _old, ...base } = t;
  void _old;
  // البلياردو: الكور لسه تتحرك، ما فيه ضربة ثانية لين توقف
  if (t.cards?.game === 'pool' && t.hold && now < t.hold.until - 300) throw new Error('الكور لسه تتحرك');
  const r = applyOtherMove(base, action, rng);
  if (r.table.cards?.game === 'pool') {
    const was = (t.cards!.state as PoolState).no, st = r.table.cards.state as PoolState;
    return st.no > was ? { ...r, table: { ...r.table, hold: { until: now + Math.round(st.last!.dur * 1000) + POOL_REST_MS, seat: 0 } } } : r;
  }
  const { steps, captured } = movedSteps(t, r.table);
  if (steps <= 0) return r;
  // هامش للنرد قبل المشي (التطبيق يبدأ الطقطقة بعد صوت النرد) وصوت الأكل بعدها
  const ms = Math.min(Math.max(steps, 1), 13) * STEP_MS + (captured ? 1200 : 700);
  return { ...r, table: { ...r.table, hold: { until: now + ms, seat: 0 } } };
}

function applyOtherMove(t: TableData, action: DominoAction | JackarooAction | LudoAction | CardsMove, rng: Rng): { table: TableData; events: string[] } {
  if (t.cards) {
    const m = action as CardsMove;
    const r = CARD_ENGINES[t.cards.game].apply(t.cards.state, m.seat, m.action, rng, names(t));
    const fx = cardsFx(t.cards.game, t.cards.state, r.state, m.action, m.seat, t.cards.fx);
    return { table: { ...t, cards: { ...t.cards, state: r.state, fx } }, events: r.events };
  }
  if (t.ludo) return applyLudoEvents(t, action as LudoAction, rng);
  if (t.domino) {
    const after = applyDomino(t.domino, action as DominoAction);
    const da = action as DominoAction;
    const events = da.type === 'starter'
      ? [da.starter === da.seat ? `${names(t)[da.seat]} اختار يبدأ بنفسه` : `${names(t)[da.seat]} اختار شريكه ${names(t)[da.starter]} يبدأ`]
      : da.type === 'lock' ? [`${names(t)[da.seat]} أعلن قفلة${da.double ? ' دبل' : ''}`]
        : [dominoMoveText(after, names(t))];
    if (after.phase !== 'playing') events.push(...dominoHandText(after, names(t)).filter((e) => !e.startsWith('انتهت المباراة')));
    if (after.phase === 'matchOver') {
      const best = after.scores.indexOf(Math.max(...after.scores));
      // لاعبين أو ثلاثة: اسم الفائز بس (بدون «فريق» ولا مقعد فاضي)
      events.push(`انتهت المباراة — فاز ${dominoSideName(after, best, names(t))}`);
    }
    // سجل الجولة: القطع الملعوبة ونتيجة الصكة (السحب ما ينكتب في السجل، يُعلن بس)
    const log = [...(t.dominoLog ?? [{ hand: t.domino.handNo, lines: [] }])];
    const cur = log[log.length - 1];
    const logged = da.type === 'draw' ? [] : events.filter(Boolean);
    log[log.length - 1] = { ...cur, lines: [...cur.lines, ...logged] };
    return { table: { ...t, domino: after, dominoLog: log }, events };
  }
  const before = t.jackaroo!;
  // السبعة المقسومة تنلعب حجر ورا حجر عند الكل (حتى من الروبوت أو تطبيق قديم يرسلها كاملة): الأول الحين، والثاني لحاله بعده
  const act = action as JackarooAction;
  const parts = act.type === 'play' && act.card.rank === '7' && act.move.kind === 'split' && Array.isArray(act.move.parts) && act.move.parts.length === 2 ? act.move.parts : null;
  let after = applyJackaroo(before, parts && act.type === 'play' ? { ...act, move: { kind: 'forward', marble: parts[0].marble, steps: parts[0].steps } } : act, rng);
  if (parts && after.seven) {
    const then = after.seven.next.find((m) => m.owner === parts[1].marble?.owner && m.index === parts[1].marble?.index);
    if (!then || after.seven.left !== parts[1].steps) throw new JackarooError('حركة غير صالحة');
    after = { ...after, seven: { ...after.seven, then } };
  }
  // الإعلان للجميع بالأسماء (بلا "أنت")، ونهاية اللعبة باسم الفريق الفائز
  const events = jackarooMoveText(after, names(t), -1).filter((e) => !e.startsWith('فاز'));
  if (after.phase === 'over' && after.winnerTeam !== null) events.push(`انتهت اللعبة — فاز ${teamName(t, after.winnerTeam)}`);
  if (after.phase === 'over' && after.winner != null) events.push(`انتهت اللعبة — فاز ${names(t)[after.winner]}`);
  if (after.dealNo !== before.dealNo && after.phase === 'playing') events.push(`توزيع جديد: ${after.hands[after.turn].length} أوراق، يبدأ ${names(t)[after.turn]}`);
  return { table: { ...t, jackaroo: after }, events };
}

/** مقعد يلعبه الذكاء الاصطناعي: روبوت بس. اللاعب المنقطع ننتظره (يحل الروبوت مكانه بعد ٣ دقائق، أو يلعب عنه لو خلص مؤقت الدور) */
const autoSeat = (t: TableData, seat: number) => !!t.seats[seat]?.isBot;

/** هل يجب أن يحدث شيء تلقائياً (روبوت، أو صكة دومينو جديدة)؟ ومتى؟ */
/** البلياردو: من وقوف الكور لين ضربة الروبوت (يمدي الكفيف يسمع وش تحرك) */
export const POOL_THINK_MS = [2500, 3000] as const;
export function otherAutoDelay(t: TableData, rng: Rng, now = Date.now()): number | null {
  if (t.cards) {
    const e = CARD_ENGINES[t.cards.game];
    if (e.over(t.cards.state)) return null;
    const turn = e.turn(t.cards.state);
    // حركات بدون دور (رمي الأزواج أول الشايب): الروبوتات تخلص اللي عليها
    if ((e.waiting?.(t.cards.state) ?? []).some((x) => autoSeat(t, x))) return human(rng, 1200, 2600);
    if (turn === null) return e.autoDelay(t.cards.state);
    if (t.cards.game === 'pool' && (t.cards.state as PoolState).last) {
      // الإيقاف يكمل POOL_REST_MS بعد وقوف الكور، والباقي من وقت التفكير بعده
      return autoSeat(t, turn) ? Math.max(0, (t.hold?.until ?? now) - now) + human(rng, POOL_THINK_MS[0], POOL_THINK_MS[1]) - POOL_REST_MS : null;
    }
    return autoSeat(t, turn) ? human(rng, 1800, 3800) : null;
  }
  // وقت تفكير مثل اللاعب الحقيقي، حسب القرار
  if (t.domino) {
    const d = t.domino;
    if (d.phase === 'handOver') return 5000;
    if (d.phase === 'chooseStarter' && autoSeat(t, d.turn)) return human(rng, 2200, 4000);
    if (d.phase === 'playing' && autoSeat(t, d.turn)) {
      const options = dominoPlayable(d, d.turn).length;
      if (!d.line.length) return human(rng, 2200, 4000); // أول قطعة
      if (options === 0) return human(rng, 1600, 2800); // جلا أو سحب
      if (options === 1) return human(rng, 1600, 2700);
      return human(rng, 2400, 4600);
    }
  }
  // السبعة: الحجر الثاني يمشي لحاله لو ما فيه إلا هو، أو مختار من قبل
  if (t.jackaroo?.phase === 'playing' && sevenRest(t.jackaroo)) return 500;
  if (t.jackaroo?.phase === 'playing' && autoSeat(t, t.jackaroo.turn)) {
    const moves = jackarooLegal(t.jackaroo, t.jackaroo.turn).length;
    if (moves === 0) return human(rng, 2200, 3600); // حرق ورقة
    if (moves === 1) return human(rng, 1900, 3000);
    return human(rng, 2600, 4800);
  }
  if (t.ludo && t.ludo.phase !== 'over') {
    if (autoSeat(t, t.ludo.turn)) {
      if (t.ludo.phase === 'roll') return human(rng, 1300, 2500);
      return moveOptions(t.ludo, t.ludo.turn).length > 1 ? human(rng, 1500, 2900) : human(rng, 1000, 1700);
    }
    // حركة وحدة بس ممكنة (حجر واحد برقم واحد): يتحرك تلقائياً للاعب أيضاً
    if (moveOptions(t.ludo, t.ludo.turn).length === 1) return 900;
  }
  return null;
}

/** تكملة السبعة تلقائياً: حجر واحد بس يقدر يكمل، أو الثاني مختار من قبل */
export function sevenRest(s: JackarooState): JackarooAction | null {
  const k = s.seven;
  const marble = k?.marble ? k.then ?? (k.next.length === 1 ? k.next[0] : null) : null;
  return k && marble ? { type: 'play', seat: s.turn, card: k.card, move: { kind: 'forward', marble, steps: k.left } } : null;
}

/** اختار الحجر الثاني والأول لسه يمشي: نحفظ اختياره ويمشي بعده. null = مو هالحالة */
export function queueSeven(t: TableData, a: unknown): TableData | null {
  const act = a as JackarooAction, k = t.jackaroo?.seven;
  if (!t.jackaroo || !k || sevenRest(t.jackaroo) || t.jackaroo.turn !== act.seat || act.type !== 'play' || act.move.kind !== 'forward') return null;
  const m = act.move.marble;
  const then = k.next.find((x) => x.owner === m?.owner && x.index === m?.index);
  return then ? { ...t, jackaroo: { ...t.jackaroo, seven: { ...k, then } } } : null;
}

export function runOtherAuto(t: TableData, rng: Rng): { table: TableData; events: string[] } {
  if (t.cards) {
    const e = CARD_ENGINES[t.cards.game];
    const turn = e.turn(t.cards.state);
    const botWaiting = (e.waiting?.(t.cards.state) ?? []).find((x) => autoSeat(t, x));
    if (botWaiting !== undefined) {
      const a = e.bot(t.cards.state, botWaiting, rng);
      return a ? applyOther(t, { cards: true, seat: botWaiting, action: a }, rng) : { table: t, events: [] };
    }
    if (turn === null) {
      const r = e.auto(t.cards.state, rng, names(t));
      return { table: { ...t, cards: { ...t.cards, state: r.state, fx: cardsFx(t.cards.game, t.cards.state, r.state, null, -1, t.cards.fx) } }, events: r.events };
    }
    const a = e.bot(t.cards.state, turn, rng);
    return a ? applyOther(t, { cards: true, seat: turn, action: a }, rng) : { table: t, events: [] };
  }
  if (t.domino?.phase === 'handOver') {
    const domino = nextDominoHand(t.domino, rng);
    const first = domino.phase === 'chooseStarter' ? `صكة جديدة، ${names(t)[domino.chooser!]} يختار من يبدأ: هو أو شريكه` : `صكة جديدة، يبدأ ${names(t)[domino.turn]}`;
    // صكة جديدة: سجل الصكة اللي قبلها ينحذف، ويبدأ سجل جديد للصكة هذي بس
    return { table: { ...t, domino, dominoLog: [{ hand: domino.handNo, lines: [] }] }, events: [first] };
  }
  if (t.domino) {
    const a = dominoBotAction(t.domino, t.domino.turn);
    return a ? applyOther(t, a, rng) : { table: t, events: [] };
  }
  if (t.ludo) {
    const s = t.ludo;
    const only = moveOptions(s, s.turn);
    const a = autoSeat(t, s.turn) ? ludoBotAction(s, s.turn) : only.length === 1 ? { type: 'move' as const, seat: s.turn, token: only[0].token, die: only[0].die } : null;
    return a ? applyOther(t, a, rng) : { table: t, events: [] };
  }
  const rest = t.jackaroo ? sevenRest(t.jackaroo) : null;
  if (rest) return applyOther(t, rest, rng);
  const a = t.jackaroo ? jackarooBotAction(t.jackaroo, t.jackaroo.turn) : null;
  return a ? applyOther(t, a, rng) : { table: t, events: [] };
}

// ───── ما يراه كل لاعب: قطع وأوراق غيره مخفية (نبقي العدد فقط) ─────

const HIDDEN_TILE: Tile = { a: 0, b: 0 };
const HIDDEN_CARD: Card = { rank: '2', suit: 'S' };

export function dominoViewFor(s: DominoState, mySeat: number | null): DominoState {
  return {
    ...s,
    hands: s.hands.map((h, i) => (i === mySeat || s.phase === 'handOver' || s.phase === 'matchOver' ? h : h.map(() => HIDDEN_TILE))),
    boneyard: s.boneyard.map(() => HIDDEN_TILE),
  };
}

export function jackarooViewFor(s: JackarooState, mySeat: number | null): JackarooState {
  return {
    ...s,
    hands: s.hands.map((h, i) => (i === mySeat ? h : h.map(() => HIDDEN_CARD))),
    deck: s.deck.map(() => HIDDEN_CARD),
  };
}

/** حالة الطاولة في قائمة الطاولات */
export function otherStatus(t: TableData): 'waiting' | 'playing' | 'finished' {
  if (t.cards) return CARD_ENGINES[t.cards.game].over(t.cards.state) ? 'finished' : 'playing';
  if (t.domino) return t.domino.phase === 'matchOver' ? 'finished' : 'playing';
  if (t.jackaroo) return t.jackaroo.phase === 'over' ? 'finished' : 'playing';
  if (t.ludo) return t.ludo.phase === 'over' ? 'finished' : 'playing';
  return 'waiting';
}

export { teamOf as jackarooTeamOf };

/** نتيجة اللعب الجاري لقائمة الطاولات (ضغطة مطولة على الطاولة العامة)؛ فاضي إذا ما فيه لعب */
export function scoreSummary(t: TableData): string {
  const n = names(t);
  if (t.cards) return CARD_ENGINES[t.cards.game].summary(t.cards.state, n);
  const team = (a: number, b: number) => `${n[a]} و${n[b]}`;
  if (t.game && t.game.phase !== 'matchOver') {
    const [a, b] = t.game.scores;
    return `النتيجة: ${team(0, 2)} ${a}، ${team(1, 3)} ${b}`;
  }
  if (t.domino && t.domino.phase !== 'matchOver') {
    const d = t.domino;
    const sides = d.scores.map((s, i) => (d.scores.length === 2 && d.rules.players === 4 ? `${team(i, i + 2)} ${s}` : `${n[i]} ${s}`));
    return `النتيجة: ${sides.join('، ')} — اللعب إلى ${d.rules.target}`;
  }
  if (t.ludo && t.ludo.phase !== 'over') {
    const l = t.ludo;
    const home = (o: number) => l.tokens[o].filter((p) => p === 56).length;
    return `النتيجة: ${l.seats.map((o) => `${n[o]} وصل ${home(o)} من 4`).join('، ')}`;
  }
  return '';
}
