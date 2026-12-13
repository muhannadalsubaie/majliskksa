// أصوات ألعاب الورق الجديدة: الخادم يقارن الحالة قبل وبعد كل حركة ويطلع قائمة أصوات،
// والتطبيق يشغلها بالترتيب. أصوات c-… اختارها صاحب التطبيق لهالألعاب (ملفاتها في التطبيق بنفس الاسم).
// كل صوت «اسم» أو «اسم@ثواني» (يتأخر هالقدر). نهاية المباراة: win تحمل مقاعد الفائزين،
// والتطبيق يشغل صوت الفوز أو الخسارة حسب مقعدك.
import type { CardAction, CardGameKind } from './types';
import type { TarneebState } from './tarneeb';
import type { TrixState } from './trix';
import { type KonkanState, OPEN_MIN, pendingValue } from './konkan';
import type { ShayebState } from './shayeb';
import type { ChessState } from './chess';

/** by: مقعد اللي سوى الحركة (صوت ورقتك يشتغل على جهازك وقت الضغط، فما يتكرر) */
export interface CardsFx { n: number; keys: string[]; win?: number[]; by?: number }

const cardKey = (_n: number) => 'c-card';
/** أكلة اكتملت: الورقة الأخيرة ثم سحب الأوراق لصاحبها */
const COLLECT = 'c-collect@0.7';
/** جولة جديدة: خلط ثم توزيع */
const DEAL = ['c-shuffle', 'c-deal@1.4'];

function tarneeb(b: TarneebState | null, a: TarneebState, act: CardAction | null): { keys: string[]; win?: number[] } {
  const keys: string[] = [];
  if (!b || (a.handNo !== b.handNo) || (a.phase === 'bidding' && b.phase === 'bidding' && a.said.every((x) => x === null) && b.said.some((x) => x !== null))) keys.push(...DEAL);
  if (act?.op === 'button' && act.id === 'bid:pass') keys.push('c-pass');
  else if (act?.op === 'button' && act.id.startsWith('bid:')) keys.push('c-bid');
  if (act?.op === 'button' && act.id.startsWith('trump:') && a.trump) keys.push('c-trump');
  if (act?.op === 'card' && b) {
    const c = b.hands.flat().find((x) => x.id === act.id);
    const led = b.trick[0]?.card.s;
    keys.push(c && b.trump && c.s === b.trump && led && led !== b.trump ? 'c-cut' : cardKey(act.id));
    if (a.lastTrick !== b.lastTrick && a.lastTrick) keys.push(COLLECT);
  }
  if (b && a.lastHand && a.lastHand !== b.lastHand) keys.push(a.lastHand.got === 13 ? 'c-kaboot@1.1' : 'c-round@1.1');
  if (b && a.phase === 'over' && b.phase !== 'over' && a.winner !== null) return { keys, win: [a.winner, a.winner + 2] };
  return { keys };
}

function trix(b: TrixState | null, a: TrixState, act: CardAction | null): { keys: string[]; win?: number[] } {
  const keys: string[] = [];
  if (a.phase === 'choose' && (!b || b.phase !== 'choose')) keys.push(...DEAL);
  if (act?.op === 'button' && act.id.startsWith('contract:')) keys.push('c-contract');
  if (act?.op === 'button' && act.id.startsWith('double:') && act.id !== 'double:done') keys.push('c-bid');
  if (act?.op === 'button' && act.id === 'pass') keys.push('c-pass');
  if (act?.op === 'card' && b) {
    // التركس: الورق يتصف في صفوف على الطاولة
    keys.push(b.contract === 'trix' ? 'c-row' : cardKey(act.id));
    // أصوات مميزة (اختارها صاحب التطبيق): شايب الهاص في عقد الشايب أو الكمبلكس، والبنت في عقد البنات أو الكمبلكس
    const c = b.hands.flat().find((x) => x.id === act.id);
    if (c?.r === 'K' && c.s === 'H' && (b.contract === 'king' || b.contract === 'complex')) keys.push('c-trix-king@0.2');
    else if (c?.r === 'Q' && (b.contract === 'queens' || b.contract === 'complex')) keys.push('c-trix-queen@0.2');
    // التركس: الولد اللي يفتح صف نوع جديد له صوته (اختاره صاحب التطبيق)
    else if (b.contract === 'trix' && c?.r === 'J' && !b.rows[c.s as keyof typeof b.rows]) keys.push('c-trix-jack@0.15');
    // التركس: كل لاعب يخلص أوراقه (الأول والثاني والثالث) له صوت (اختاره صاحب التطبيق)
    if (b.contract === 'trix' && a.finished.length > b.finished.length) keys.push('c-trix-finish@0.4');
    if (b.contract !== 'trix' && a.lastTrick !== b.lastTrick && a.lastTrick) keys.push(COLLECT);
  }
  if (b && a.phase === 'dealOver' && b.phase !== 'dealOver') keys.push('c-round@1.1');
  if (b && a.phase === 'over' && b.phase !== 'over' && a.winner !== null) return { keys, win: a.teams ? [a.winner, a.winner + 2] : [a.winner] };
  return { keys };
}

function konkan(b: KonkanState | null, a: KonkanState, act: CardAction | null, seat: number): { keys: string[]; win?: number[] } {
  const keys: string[] = [];
  if (!b || a.round !== b.round) keys.push(...DEAL);
  if (act?.op === 'button' && b) {
    const id = act.id;
    if (id === 'draw:stock') keys.push('c-draw');
    else if (id === 'draw:pile') keys.push('c-take');
    else if (id === 'meld') {
      // الفتح (أول ما يكمل تنزيله الـ51 أو أكثر): صوت مشروع، وغيره التنزيل العادي
      const opened = !b.opened[seat] && pendingValue(b) < OPEN_MIN && (a.opened[seat] || pendingValue(a) >= OPEN_MIN);
      keys.push(opened ? 'c-open' : 'c-meld');
    } else if (id.startsWith('pile:meld:')) keys.push('c-layoff');
    else if (id === 'undo' || id === 'return') keys.push('c-undo');
    else if (id === 'discard') keys.push(cardKey(a.pile.length));
  }
  // صوت باقي معه ٣ كروت / كرتين / كرت (اختاره صاحب التطبيق): لما تنقص أوراق اللاعب لهالعدد بعد ما رمى أو نزّل أو لصق
  if (act && b && !(a.lastRound && a.lastRound !== b.lastRound)) {
    const was = b.hands[seat]?.length ?? 0, now = a.hands[seat]?.length ?? 0;
    if (now < was && now >= 1 && now <= 3) keys.push(`c-konkan-${now}@0.6`);
  }
  if (b && a.lastRound && a.lastRound !== b.lastRound) keys.push(a.lastRound.hand ? 'c-hand@0.5' : 'c-round@0.8');
  if (b && a.phase === 'over' && b.phase !== 'over' && a.winner !== null) return { keys, win: a.teams ? [a.winner, a.seats[(a.seats.indexOf(a.winner) + 2) % 4]] : [a.winner] };
  return { keys };
}

function shayeb(b: ShayebState | null, a: ShayebState): { keys: string[]; win?: number[] } {
  const keys: string[] = [];
  if (!b) keys.push(...DEAL);
  if (b && a.last && a.last !== b.last) {
    if (a.last.kind === 'draw') keys.push('c-draw');
    else keys.push('c-pair');
  }
  // نهاية الشايب: صوت «بقى معه الشايب» للكل، وصوت الفوز للناجين (اللي معه الشايب ما يسمع صوت خسارة فوقه)
  if (b && a.phase === 'over' && b.phase !== 'over') return { keys: [...keys, 'c-shayeb@0.4'], win: a.seats.filter((x) => x !== a.loser) };
  return { keys };
}

function chess(b: ChessState | null, a: ChessState): { keys: string[]; win?: number[] } {
  const keys: string[] = [];
  if (!b) keys.push('c-shuffle');
  if (b && a.last && a.last !== b.last) {
    const cap = b.board[a.last.to] !== null || a.last.text.includes('ياخذ');
    keys.push(a.last.text.startsWith('تبييت') ? 'c-row' : cap ? 'c-collect' : 'c-card');
    if (a.last.text.includes('كش')) keys.push('c-trump@0.2');
  }
  if (b && a.phase === 'over' && b.phase !== 'over' && a.result) return { keys, win: a.result.winner === null ? [] : [a.seats[a.result.winner]] };
  return { keys };
}

/** أصوات الحركة (before = null: بداية اللعبة) */
export function cardsFx(game: CardGameKind, before: unknown, after: unknown, act: CardAction | null, seat: number, prev?: CardsFx): CardsFx | undefined {
  let r: { keys: string[]; win?: number[] };
  switch (game) {
    case 'tarneeb': r = tarneeb(before as TarneebState | null, after as TarneebState, act); break;
    case 'trix': r = trix(before as TrixState | null, after as TrixState, act); break;
    case 'konkan': r = konkan(before as KonkanState | null, after as KonkanState, act, seat); break;
    case 'shayeb': r = shayeb(before as ShayebState | null, after as ShayebState); break;
    case 'chess': r = chess(before as ChessState | null, after as ChessState); break;
    default: return prev;
  }
  if (!r.keys.length && !r.win) return prev;
  return { n: (prev?.n ?? 0) + 1, keys: r.keys, ...(r.win ? { win: r.win } : {}), ...(act && seat >= 0 ? { by: seat } : {}) };
}
