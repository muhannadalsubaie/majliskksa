// أصوات ألعاب الورق الجديدة: الخادم يقارن الحالة قبل وبعد كل حركة ويطلع قائمة أصوات،
// والتطبيق يشغلها بالترتيب. أصوات c-… اختارها صاحب التطبيق لهالألعاب (ملفاتها في التطبيق بنفس الاسم).
// كل صوت «اسم» أو «اسم@ثواني» (يتأخر هالقدر). نهاية المباراة: win تحمل مقاعد الفائزين،
// والتطبيق يشغل صوت الفوز أو الخسارة حسب مقعدك.
import type { CardAction, CardGameKind } from './types';
import type { TarneebState } from './tarneeb';
import type { TrixState } from './trix';
import { type KonkanState, openMinOf, pendingValue } from './konkan';
import type { ShayebState } from './shayeb';
import type { ChessState } from './chess';
import type { LonoState } from './lono';
import type { N99State } from './n99';
import type { PoolState } from './pool';
import type { FarkleState } from './farkle';
import { type ScopaState, scopaValue } from './scopa';
import { farkleMates, farkleScore } from './farkle';
import { stationEffect } from './n99classic';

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
      // الفتح (أول ما توصل مشاريعه أول نزول: ٥١ أو ٧٢ حسب اختيار صاحب الطاولة): صوت مشروع، وغيره التنزيل العادي
      const min = openMinOf(b);
      const opened = !b.opened[seat] && pendingValue(b) < min && (a.opened[seat] || pendingValue(a) >= min);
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
    const promo = a.last.text.includes('ترقية') || a.last.text.includes('يترقى');
    keys.push(a.last.text.startsWith('تبييت') ? 'ch-castle' : promo ? 'ch-promote' : cap ? 'ch-capture' : 'ch-move');
    if (a.last.text.includes('كش مات')) keys.push('ch-mate@0.2');
    else if (a.last.text.includes('كش')) keys.push('ch-check@0.2');
  }
  if (b && a.phase === 'over' && b.phase !== 'over' && a.result) return { keys, win: a.result.winner === null ? [] : [a.seats[a.result.winner]] };
  return { keys };
}

// ───── الألعاب الجديدة (أصوات اختارها صاحب التطبيق) ─────
/** صوت سحب لكل ورقة سحبها اللاعب (عقوبة اسحب 2 أو 4 تطلع كذا صوت سحب ورا بعض) */
function draws(b: LonoState, a: LonoState, seat: number, from: number): string[] {
  const n = Math.max(0, Math.min(12, (a.hands[seat]?.length ?? 0) - (b.hands[seat]?.length ?? 0)));
  return [...Array(n).keys()].map((i) => (i === 0 && from === 0 ? 'lono-draw' : `lono-draw@${(from + i * 0.15).toFixed(2)}`));
}

function lono(b: LonoState | null, a: LonoState, act: CardAction | null): { keys: string[]; win?: number[] } {
  const keys: string[] = [];
  if (!b || a.round !== b.round) keys.push(...DEAL);
  if (b && act) {
    if (act.op === 'card') {
      const c = b.hands[b.turn]?.find((x) => x.id === act.id);
      keys.push(c?.v === 'skip' ? 'lono-skip' : c?.v === 'rev' ? 'lono-reverse' : c?.v === 'd2' ? 'lono-d2' : c?.v === 'w4' ? 'lono-d4' : c?.v === 'wild' ? 'lono-wild' : 'lono-play');
    } else if (act.id === 'draw' || act.id === 'accept') keys.push(...draws(b, a, b.turn, 0));
    else if (act.id.startsWith('color:')) keys.push('lono-wild');
    else if (act.id === 'challenge') { keys.push('lono-challenge'); for (const x of a.seats) keys.push(...draws(b, a, x, 0.5)); }
    else if (act.id === 'lono') keys.push('lono-call');
    else if (act.id === 'catch' && b.risk !== null) keys.push('lono-caught', ...draws(b, a, b.risk, 0.5));
  }
  if (b && a.phase === 'roundOver' && b.phase !== 'roundOver') keys.push('c-round@0.8');
  if (b && a.phase === 'over' && b.phase !== 'over' && a.winner !== null) {
    const team = a.seats.indexOf(a.winner) % 2;
    return { keys, win: a.teams ? a.seats.filter((x) => a.seats.indexOf(x) % 2 === team) : [a.winner] };
  }
  return { keys };
}

function n99(b: N99State | null, a: N99State, act: CardAction | null, seat: number): { keys: string[]; win?: number[] } {
  const keys: string[] = [];
  if (!b || a.round !== b.round) keys.push(...DEAL);
  if (a.mode === 'count' && (!b || b.mode === 'count')) {
    const bb = b as typeof a | null;
    if (bb && act && a.pile.length > bb.pile.length) {
      const c = a.pile[a.pile.length - 1];
      keys.push(c.r === 'K' ? 'n99-king' : c.r === '9' ? 'n99-pass' : c.r === '10' ? 'n99-minus' : c.r === '4' ? 'n99-reverse' : c.r === 'J' ? 'lono-skip' : 'n99-play');
      if (a.total >= 90 && a.total < 99 && c.r !== 'K') keys.push('n99-danger@0.3');
    }
    if (bb && a.phase === 'roundOver' && bb.phase === 'bust') keys.push('n99-bust');
    if (bb && bb.phase === 'bust' && (a.phase === 'roundOver' || a.phase === 'over') && a.bust !== null && a.lives[a.bust] === 0) keys.push('n99-out@0.5');
  } else if (a.mode === 'classic' && (!b || b.mode === 'classic')) {
    const bb = b as typeof a | null;
    if (bb && act && a.pile.length > bb.pile.length) {
      const c = a.pile[a.pile.length - 1];
      keys.push(c.r === '9' ? 'n99-pass' : c.r === '10' && a.total < bb.total ? 'n99-minus' : c.r === '4' ? 'n99-reverse' : a.total === 99 ? 'n99-king' : c.r === 'J' ? 'lono-skip' : 'n99-play');
      if (a.total >= 90 && a.total < 99) keys.push('n99-danger@0.3');
      // المحطات (33 و66 و99): اللي وقف عليها وفريقه يسمعون صوت كسب، وخصومه صوت خسارة نقطة.
      // اللي تعداها يسمع صوت خسارته، والباقين يسمعون صوت «تعداها»
      const e = stationEffect(bb.total, a.total);
      const mates = (x: number) => (a.team ? a.seats.filter((y) => a.team![y] === a.team![x]) : [x]);
      if (seat >= 0 && !e.bust && e.hit !== null) {
        const mine = mates(seat);
        keys.push(`n99-st-hit@0.35#${mine.join(',')}`, `n99-st-lose@0.35#${a.seats.filter((x) => !mine.includes(x)).join(',')}`);
      } else if (seat >= 0 && !e.bust && e.passed.length) {
        keys.push(`n99-st-lose@0.35#${seat}`, `n99-st-pass@0.35#${a.seats.filter((x) => x !== seat).join(',')}`);
      }
    }
    if (bb && a.phase === 'bust' && bb.phase !== 'bust') keys.push('n99-bust');
    if (bb && a.seats.some((x) => bb.points[x] > 0 && a.points[x] <= 0)) keys.push('n99-out@0.5');
    if (bb && a.phase === 'over' && bb.phase !== 'over' && a.winner !== null) {
      const w = a.winner;
      return { keys, win: a.team ? a.seats.filter((x) => a.team![x] === a.team![w]) : [w] };
    }
  } else if (a.mode === 'tricks' && b && b.mode === 'tricks') {
    if (act?.op === 'button') keys.push(act.id === 'bid' ? 'c-bid' : 'c-trump');
    if (act?.op === 'card') keys.push('c-card');
    if (a.lastTrick !== b.lastTrick && a.lastTrick) keys.push('c-collect');
    if (a.phase === 'roundOver' && b.phase !== 'roundOver') keys.push('c-round@0.8');
  }
  if (b && a.phase === 'over' && b.phase !== 'over' && a.winner !== null) return { keys, win: [a.winner] };
  return { keys };
}

function farkle(b: FarkleState | null, a: FarkleState, act: CardAction | null): { keys: string[]; win?: number[] } {
  const keys: string[] = [];
  if (!b) return { keys };
  // تحديد كل النرد اللي يجيب نقاط (زر «الكل» أو إيماءة السحبتين لليسار): نفس صوت تحديد نرد واحد
  if (act?.op === 'button' && (act.id.startsWith('die:') || act.id === 'all')) keys.push('fk-select');
  if (a.rolls > b.rolls || (a.turn === b.turn && a.rolls === 1 && b.phase === 'roll')) {
    keys.push('fk-roll');
    if (a.phase === 'farkled') keys.push('fk-farkle@0.9');
    else if (a.hot) keys.push('fk-hot@0.9');
    else if ((farkleScore(a.dice) ?? 0) >= 1000 && a.dice.length >= 3) keys.push('fk-combo@0.9');
  }
  if (a.last !== b.last && a.last?.text.startsWith('حفظ')) keys.push(a.last.text.includes('ودخل') ? 'fk-entry' : 'fk-bank');
  if (a.finalBy !== null && b.finalBy === null) keys.push('fk-final@0.5');
  if (a.phase === 'over' && b.phase !== 'over' && a.winner !== null) return { keys, win: farkleMates(a, a.winner) };
  return { keys };
}

function scopa(b: ScopaState | null, a: ScopaState): { keys: string[]; win?: number[] } {
  const keys: string[] = [];
  if (!b || a.deal !== b.deal) keys.push('c-shuffle', 'sc-deal@1.2');
  else if (b.seats.every((x) => b.hands[x].length <= 1) && a.seats.some((x) => a.hands[x].length === 3)) keys.push('sc-deal@0.6');
  if (b && a.last && a.last !== b.last && a.last.cards) {
    if (a.last.text.startsWith('أكل')) {
      // سكوبا: صوتها بروحه بدل صوت الأكل (ما يشتغلون مع بعض)
      keys.push(a.last.scopa ? 'sc-scopa' : 'sc-capture');
      if (a.last.cards.some((c) => c.r === '7' && c.s === 'D')) keys.push('sc-settebello@0.3');
    } else keys.push('sc-play');
  }
  if (b && (a.phase === 'dealOver' || a.phase === 'over') && b.phase !== a.phase) keys.push('sc-score@0.8');
  if (b && a.phase === 'over' && b.phase !== 'over' && a.winner !== null) {
    return { keys, win: a.teams ? a.seats.filter((x) => a.seats.indexOf(x) % 2 === a.winner) : [a.seats[a.winner]] };
  }
  void scopaValue;
  return { keys };
}

/** البلياردو: أصوات الضربة نفسها مع المسار (pool.last.sounds)، وهنا بس الرصّة والفوز */
function pool(b: PoolState | null, a: PoolState): { keys: string[]; win?: number[] } {
  if (!b || (a.brk && a.balls.length === 16 && b.balls !== a.balls && a.no === b.no && !a.placed)) return { keys: ['pl-rack'] };
  if (a.phase === 'over' && b.phase !== 'over' && a.result) return { keys: [], win: [a.result.winner] };
  return { keys: [] };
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
    case 'lono': r = lono(before as LonoState | null, after as LonoState, act); break;
    case 'n99': r = n99(before as N99State | null, after as N99State, act, seat); break;
    case 'farkle': r = farkle(before as FarkleState | null, after as FarkleState, act); break;
    case 'scopa': r = scopa(before as ScopaState | null, after as ScopaState); break;
    case 'pool': r = pool(before as PoolState | null, after as PoolState); break;
    default: return prev;
  }
  if (!r.keys.length && !r.win) return prev;
  return { n: (prev?.n ?? 0) + 1, keys: r.keys, ...(r.win ? { win: r.win } : {}), ...(act && seat >= 0 ? { by: seat } : {}) };
}
