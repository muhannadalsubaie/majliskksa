// محرك لعبة «ملّاك» (لعبة عقارات): دوال نقية بلا واجهة، يشغّلها الخادم.
//
// القوانين:
//  • من 2 إلى 6 لاعبين، كل واحد يبدأ بـ 1500 ريال على خانة الانطلاق.
//  • في دورك ترمي نردين وتمشي. كل ما تمر على الانطلاق (أو توقف عليها) تاخذ 200.
//  • توقف على عقار ما له مالك: تشتريه بسعره، أو تتركه فيصير مزاد بين كل اللاعبين (وأنت معهم).
//  • توقف على عقار له مالك: تدفع له الإيجار (إلا إذا كان مرهون).
//      – المدينة: الإيجار الأساسي، ويتضاعف إذا المالك يملك المجموعة كاملة بدون رهن. وبالبيوت والبرج يرتفع كثير.
//      – محطات السفر: 25 / 50 / 100 / 200 حسب عدد المحطات اللي يملكها المالك.
//      – الكهرباء والمياه: مجموع النرد × 4، أو × 10 إذا يملك الاثنتين.
//  • تملك المجموعة كاملة (بدون رهن): تبني بيوت بالتساوي (ما تزيد بيت على مدينة قبل أخواتها)، 4 بيوت ثم برج.
//    بيع البيت بنص سعره، والرهن بنص سعر العقار، وفكّ الرهن بزيادة 10%.
//  • الدبل (نفس الرقمين): ترمي مرة ثانية. ثلاث دبلات ورا بعض: السجن.
//  • السجن: تدخله من خانة «روح للسجن» أو بطاقة أو ثلاث دبلات. تطلع بدفع 50، أو ببطاقة الخروج،
//    أو برمي دبل (3 محاولات، بعد الثالثة تدفع 50 غصب وتمشي).
//  • ما معك فلوس تكفي للدفع: تبيع بيوت أو ترهن لين تكفي، وإلا تفلس.
//    المفلس لمالك: كل أملاكه وفلوسه تروح له. المفلس للبنك: أملاكه ترجع بدون مالك.
//  • التفاوض: صاحب الدور يعرض على لاعب تبادل عقارات وفلوس وبطاقات خروج، والثاني يقبل أو يرفض.
//  • الفائز: آخر لاعب يبقى بعد ما يفلس الكل.

import {
  BOARD, CHANCE, CHEST, GO_SALARY, HOUSE_COST, JAIL, JAIL_FINE, SQUARES, START_CASH, STATION_RENT,
  cityRents, groupSquares, isOwnable, mortgageValue, stationSquares, unmortgageCost, utilitySquares,
} from './board';

export const MAX_SEATS = 6;
export const TOWER = 5;
/** أقل مزايدة، وكم مرة يقدر يفاوض في الدور الواحد */
export const MIN_BID = 10;
export const MAX_TRADES_PER_TURN = 3;

export type Phase = 'roll' | 'buy' | 'auction' | 'debt' | 'trade' | 'end' | 'over';

export interface MPlayer {
  seat: number;
  cash: number;
  pos: number;
  inJail: boolean;
  /** كم مرة حاول يطلع من السجن بالدبل */
  jailTries: number;
  jailCards: number;
  bankrupt: boolean;
}

export interface Auction { square: number; bid: number; bidder: number | null; active: number[]; turn: number }
export interface Debt { seat: number; amount: number; to: number | null; each?: number[] }
export interface TradeOffer {
  from: number; to: number;
  give: number[]; get: number[];
  giveCash: number; getCash: number;
  giveCards: number; getCards: number;
}

/** ملاحظات آخر حركة (تتحول لإعلانات بالعربي في labels) */
export type Note =
  | { k: 'roll'; seat: number; d: [number, number] }
  | { k: 'move'; seat: number; to: number; go: boolean }
  | { k: 'again'; seat: number }
  | { k: 'jail'; seat: number; why: 'square' | 'card' | 'doubles' }
  | { k: 'leaveJail'; seat: number; how: 'doubles' | 'pay' | 'card' | 'forced' }
  | { k: 'stayJail'; seat: number; tries: number }
  | { k: 'card'; seat: number; deck: 'chance' | 'chest'; text: string }
  | { k: 'pay'; from: number; to: number | null; amount: number; why: 'rent' | 'tax' | 'card' | 'jail' | 'repairs' }
  | { k: 'collect'; seat: number; amount: number; why: 'go' | 'card' }
  | { k: 'buy'; seat: number; sq: number; price: number }
  | { k: 'auctionStart'; sq: number }
  | { k: 'bid'; seat: number; amount: number }
  | { k: 'passBid'; seat: number }
  | { k: 'auctionWon'; seat: number; sq: number; amount: number }
  | { k: 'auctionNone'; sq: number }
  | { k: 'build'; seat: number; sq: number; houses: number }
  | { k: 'sell'; seat: number; sq: number; houses: number }
  | { k: 'mortgage'; seat: number; sq: number }
  | { k: 'unmortgage'; seat: number; sq: number }
  | { k: 'debt'; seat: number; amount: number }
  | { k: 'bankrupt'; seat: number; to: number | null }
  | { k: 'tradeOffer'; offer: TradeOffer }
  | { k: 'tradeDone'; offer: TradeOffer }
  | { k: 'tradeRejected'; offer: TradeOffer }
  | { k: 'turn'; seat: number }
  | { k: 'win'; seat: number };

export interface MoveRec { seat: number; from: number; to: number; kind: 'roll' | 'card' | 'jail'; seq: number }

export interface MallakState {
  /** المقاعد المشاركة بترتيب اللعب */
  seats: number[];
  /** اللاعبون حسب رقم المقعد (6 مقاعد، null لغير المشارك) */
  players: (MPlayer | null)[];
  owner: (number | null)[];
  /** بيوت كل خانة: 0..4، و5 = برج */
  houses: number[];
  mortgaged: boolean[];
  turn: number;
  phase: Phase;
  dice: [number, number] | null;
  /** كم دبل ورا بعض في هالدور */
  doubles: number;
  /** رمى دبل وما انسجن: يرمي مرة ثانية بعد ما يخلص من الخانة */
  again: boolean;
  rollSeq: number;
  auction: Auction | null;
  debt: Debt | null;
  trade: TradeOffer | null;
  /** المرحلة اللي يرجع لها بعد التفاوض */
  tradeThen: Phase | null;
  tradesThisTurn: number;
  /** ترتيب البطاقات (أرقامها في القائمة)، نسحب من أول وترجع آخر */
  chance: number[];
  chest: number[];
  lastCard: { deck: 'chance' | 'chest'; text: string; seat: number; seq: number } | null;
  lastMove: MoveRec | null;
  moveSeq: number;
  notes: Note[];
  /** من أفلس بالترتيب */
  out: number[];
  /** سبب الدين (للإعلان، ولغرامة السجن: بعد الدفع يمشي بالنرد) */
  debtWhy?: 'rent' | 'tax' | 'card' | 'jail' | 'repairs';
  winner: number | null;
}

export type MallakAction =
  | { type: 'roll'; seat: number }
  | { type: 'buy'; seat: number }
  | { type: 'decline'; seat: number }
  | { type: 'bid'; seat: number; amount: number }
  | { type: 'pass'; seat: number }
  | { type: 'build'; seat: number; square: number }
  | { type: 'sell'; seat: number; square: number }
  | { type: 'mortgage'; seat: number; square: number }
  | { type: 'unmortgage'; seat: number; square: number }
  | { type: 'payJail'; seat: number }
  | { type: 'useCard'; seat: number }
  | { type: 'autoRaise'; seat: number }
  | { type: 'bankrupt'; seat: number }
  | { type: 'propose'; seat: number; offer: Omit<TradeOffer, 'from'> }
  | { type: 'accept'; seat: number }
  | { type: 'reject'; seat: number }
  | { type: 'endTurn'; seat: number };

export class MallakError extends Error {}
const fail = (m: string): never => { throw new MallakError(m); };

type Rng = () => number;

function shuffled(n: number, rng: Rng): number[] {
  const x = Array.from({ length: n }, (_, i) => i);
  for (let i = n - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [x[i], x[j]] = [x[j], x[i]]; }
  return x;
}

export function newGame(rng: Rng, seats: number[]): MallakState {
  if (seats.length < 2 || seats.length > MAX_SEATS) fail('اللعبة من 2 إلى 6 لاعبين');
  const players: (MPlayer | null)[] = Array.from({ length: MAX_SEATS }, () => null);
  for (const seat of seats) players[seat] = { seat, cash: START_CASH, pos: 0, inJail: false, jailTries: 0, jailCards: 0, bankrupt: false };
  return {
    seats: [...seats], players,
    owner: Array(SQUARES).fill(null), houses: Array(SQUARES).fill(0), mortgaged: Array(SQUARES).fill(false),
    turn: seats[Math.floor(rng() * seats.length)], phase: 'roll', dice: null, doubles: 0, again: false, rollSeq: 0,
    auction: null, debt: null, trade: null, tradeThen: null, tradesThisTurn: 0,
    chance: shuffled(CHANCE.length, rng), chest: shuffled(CHEST.length, rng),
    lastCard: null, lastMove: null, moveSeq: 0, notes: [], out: [], winner: null,
  };
}

// ───── مساعدات القراءة ─────

export const player = (s: MallakState, seat: number): MPlayer => s.players[seat] ?? fail('مقعد غير مشارك');
export const alive = (s: MallakState) => s.seats.filter((x) => !s.players[x]!.bankrupt);
/** اللي عليه يتصرف الحين: المزايد في المزاد، ومن وصله العرض في التفاوض، وإلا صاحب الدور */
export function actor(s: MallakState): number | null {
  if (s.phase === 'over') return null;
  if (s.phase === 'auction' && s.auction) return s.auction.active[s.auction.turn] ?? null;
  if (s.phase === 'trade' && s.trade) return s.trade.to;
  return s.turn;
}

export const ownedBy = (s: MallakState, seat: number) => s.owner.map((o, i) => (o === seat ? i : -1)).filter((i) => i >= 0);
export const ownsGroup = (s: MallakState, seat: number, g: number) => groupSquares(g).every((i) => s.owner[i] === seat);
const groupOf = (i: number) => BOARD[i].group;
const groupHasHouses = (s: MallakState, i: number) => BOARD[i].kind === 'city' && groupSquares(groupOf(i)!).some((j) => s.houses[j] > 0);

export function rentOf(s: MallakState, i: number, diceSum: number): number {
  const o = s.owner[i];
  if (o === null || s.mortgaged[i]) return 0;
  const sq = BOARD[i];
  if (sq.kind === 'city') {
    const r = cityRents(i);
    if (s.houses[i] > 0) return r[s.houses[i]];
    const full = groupSquares(sq.group!).every((j) => s.owner[j] === o && !s.mortgaged[j]);
    return full ? r[0] * 2 : r[0];
  }
  if (sq.kind === 'station') return STATION_RENT[stationSquares.filter((j) => s.owner[j] === o).length - 1];
  if (sq.kind === 'utility') return diceSum * (utilitySquares.every((j) => s.owner[j] === o) ? 10 : 4);
  return 0;
}

/** تقدر تبني بيت هنا الحين؟ (تملك المجموعة بدون رهن، وبالتساوي، وما وصل برج، ومعك الفلوس) */
export function canBuild(s: MallakState, seat: number, i: number): boolean {
  const sq = BOARD[i];
  if (sq.kind !== 'city' || s.owner[i] !== seat || s.houses[i] >= TOWER) return false;
  const g = groupSquares(sq.group!);
  if (!g.every((j) => s.owner[j] === seat && !s.mortgaged[j])) return false;
  if (s.houses[i] > Math.min(...g.map((j) => s.houses[j]))) return false;
  return player(s, seat).cash >= HOUSE_COST[sq.group!];
}

export function canSell(s: MallakState, seat: number, i: number): boolean {
  const sq = BOARD[i];
  if (sq.kind !== 'city' || s.owner[i] !== seat || s.houses[i] === 0) return false;
  return s.houses[i] >= Math.max(...groupSquares(sq.group!).map((j) => s.houses[j]));
}

export const canMortgage = (s: MallakState, seat: number, i: number) =>
  isOwnable(i) && s.owner[i] === seat && !s.mortgaged[i] && !groupHasHouses(s, i);
export const canUnmortgage = (s: MallakState, seat: number, i: number) =>
  isOwnable(i) && s.owner[i] === seat && s.mortgaged[i] && player(s, seat).cash >= unmortgageCost(i);

/** كل اللي يقدر يجمعه لو باع كل البيوت ورهن كل شي */
export function liquidValue(s: MallakState, seat: number): number {
  let v = player(s, seat).cash;
  for (const i of ownedBy(s, seat)) {
    if (BOARD[i].kind === 'city') v += Math.floor(HOUSE_COST[groupOf(i)!] / 2) * s.houses[i];
    if (!s.mortgaged[i]) v += mortgageValue(i);
  }
  return v;
}

/** ثروة اللاعب (للعرض): فلوسه + أسعار عقاراته (نصها لو مرهونة) + البيوت */
export function worth(s: MallakState, seat: number): number {
  let v = player(s, seat).cash;
  for (const i of ownedBy(s, seat)) {
    v += s.mortgaged[i] ? mortgageValue(i) : BOARD[i].price!;
    if (BOARD[i].kind === 'city') v += HOUSE_COST[groupOf(i)!] * s.houses[i];
  }
  return v;
}

// ───── تطبيق الحركات ─────

const clone = (s: MallakState): MallakState => ({
  ...s,
  players: s.players.map((p) => (p ? { ...p } : null)),
  owner: [...s.owner], houses: [...s.houses], mortgaged: [...s.mortgaged],
  chance: [...s.chance], chest: [...s.chest],
  auction: s.auction ? { ...s.auction, active: [...s.auction.active] } : null,
  debt: s.debt ? { ...s.debt } : null,
  trade: s.trade ? { ...s.trade, give: [...s.trade.give], get: [...s.trade.get] } : null,
  notes: [],
});

const rollDie = (rng: Rng) => 1 + Math.min(5, Math.floor(rng() * 6));

export function applyMallak(s0: MallakState, a: MallakAction, rng: Rng): MallakState {
  if (s0.phase === 'over') fail('انتهت اللعبة');
  if (!s0.players[a.seat] || s0.players[a.seat]!.bankrupt) fail('لست في اللعبة');
  if (actor(s0) !== a.seat) fail('ليس دورك');
  const s = clone(s0);
  const me = player(s, a.seat);
  const manage = s.phase === 'roll' || s.phase === 'end' || s.phase === 'buy' || s.phase === 'debt';
  switch (a.type) {
    case 'roll': {
      if (s.phase !== 'roll') fail('مو وقت الرمي');
      doRoll(s, me, rng);
      break;
    }
    case 'payJail': {
      if (s.phase !== 'roll' || !me.inJail) fail('أنت مو في السجن');
      if (me.cash < JAIL_FINE) fail('ما معك 50');
      me.cash -= JAIL_FINE; me.inJail = false; me.jailTries = 0;
      s.notes.push({ k: 'leaveJail', seat: me.seat, how: 'pay' });
      break;
    }
    case 'useCard': {
      if (s.phase !== 'roll' || !me.inJail) fail('أنت مو في السجن');
      if (me.jailCards < 1) fail('ما معك بطاقة خروج');
      me.jailCards--; me.inJail = false; me.jailTries = 0;
      s.notes.push({ k: 'leaveJail', seat: me.seat, how: 'card' });
      break;
    }
    case 'buy': {
      if (s.phase !== 'buy') fail('ما فيه عقار للشراء');
      const i = me.pos;
      const price = BOARD[i].price!;
      if (me.cash < price) fail('فلوسك ما تكفي');
      me.cash -= price; s.owner[i] = me.seat;
      s.notes.push({ k: 'buy', seat: me.seat, sq: i, price });
      continueTurn(s);
      break;
    }
    case 'decline': {
      if (s.phase !== 'buy') fail('ما فيه عقار للشراء');
      startAuction(s, me.pos);
      break;
    }
    case 'bid': {
      const au = s.auction;
      if (s.phase !== 'auction' || !au) fail('ما فيه مزاد');
      if (!Number.isInteger(a.amount) || a.amount < Math.max(MIN_BID, au!.bid + MIN_BID)) fail(`أقل مزايدة ${Math.max(MIN_BID, au!.bid + MIN_BID)}`);
      if (a.amount > me.cash) fail('فلوسك ما تكفي');
      au!.bid = a.amount; au!.bidder = me.seat;
      s.notes.push({ k: 'bid', seat: me.seat, amount: a.amount });
      advanceAuction(s, false);
      break;
    }
    case 'pass': {
      if (s.phase !== 'auction' || !s.auction) fail('ما فيه مزاد');
      s.notes.push({ k: 'passBid', seat: me.seat });
      advanceAuction(s, true);
      break;
    }
    case 'build': {
      if (s.phase !== 'roll' && s.phase !== 'end') fail('البناء في دورك قبل الرمي أو بعده');
      if (!canBuild(s, me.seat, a.square)) fail('ما تقدر تبني هنا');
      me.cash -= HOUSE_COST[groupOf(a.square)!]; s.houses[a.square]++;
      s.notes.push({ k: 'build', seat: me.seat, sq: a.square, houses: s.houses[a.square] });
      break;
    }
    case 'sell': {
      if (!manage) fail('مو وقته');
      if (!canSell(s, me.seat, a.square)) fail('ما تقدر تبيع هنا (البيع بالتساوي)');
      s.houses[a.square]--; me.cash += Math.floor(HOUSE_COST[groupOf(a.square)!] / 2);
      s.notes.push({ k: 'sell', seat: me.seat, sq: a.square, houses: s.houses[a.square] });
      settleDebt(s);
      break;
    }
    case 'mortgage': {
      if (!manage) fail('مو وقته');
      if (!canMortgage(s, me.seat, a.square)) fail('ما تقدر ترهن هذا العقار');
      s.mortgaged[a.square] = true; me.cash += mortgageValue(a.square);
      s.notes.push({ k: 'mortgage', seat: me.seat, sq: a.square });
      settleDebt(s);
      break;
    }
    case 'unmortgage': {
      if (s.phase !== 'roll' && s.phase !== 'end') fail('مو وقته');
      if (!canUnmortgage(s, me.seat, a.square)) fail('ما تقدر تفك الرهن');
      me.cash -= unmortgageCost(a.square); s.mortgaged[a.square] = false;
      s.notes.push({ k: 'unmortgage', seat: me.seat, sq: a.square });
      break;
    }
    case 'autoRaise': {
      if (s.phase !== 'debt' || !s.debt) fail('ما عليك دين');
      autoRaise(s, me.seat, s.debt!.amount);
      settleDebt(s);
      break;
    }
    case 'bankrupt': {
      if (s.phase !== 'debt' || !s.debt) fail('ما تقدر تعلن الإفلاس الحين');
      goBankrupt(s, me.seat, s.debt!.to);
      break;
    }
    case 'propose': {
      if (s.phase !== 'roll' && s.phase !== 'end') fail('التفاوض في دورك قبل الرمي أو بعده');
      if (s.tradesThisTurn >= MAX_TRADES_PER_TURN) fail('وصلت حد العروض في هالدور');
      const offer: TradeOffer = { ...a.offer, from: me.seat };
      validateTrade(s, offer);
      s.trade = offer; s.tradeThen = s.phase; s.phase = 'trade'; s.tradesThisTurn++;
      s.notes.push({ k: 'tradeOffer', offer });
      break;
    }
    case 'accept':
    case 'reject': {
      if (s.phase !== 'trade' || !s.trade) fail('ما فيه عرض');
      const offer = s.trade!;
      if (a.type === 'accept') {
        validateTrade(s, offer);
        doTrade(s, offer);
        s.notes.push({ k: 'tradeDone', offer });
      } else s.notes.push({ k: 'tradeRejected', offer });
      s.phase = s.tradeThen ?? 'end'; s.trade = null; s.tradeThen = null;
      break;
    }
    case 'endTurn': {
      if (s.phase !== 'end') fail('ما تقدر تنهي دورك الحين');
      nextTurn(s);
      break;
    }
    default: fail('حركة غير معروفة');
  }
  return s;
}

function doRoll(s: MallakState, me: MPlayer, rng: Rng) {
  const d: [number, number] = [rollDie(rng), rollDie(rng)];
  s.dice = d; s.rollSeq++;
  const dbl = d[0] === d[1];
  s.notes.push({ k: 'roll', seat: me.seat, d });
  if (me.inJail) {
    if (dbl) {
      me.inJail = false; me.jailTries = 0;
      s.notes.push({ k: 'leaveJail', seat: me.seat, how: 'doubles' });
      s.again = false;
      moveBy(s, me, d[0] + d[1]);
      return;
    }
    me.jailTries++;
    if (me.jailTries < 3) {
      s.notes.push({ k: 'stayJail', seat: me.seat, tries: me.jailTries });
      s.again = false; s.phase = 'end';
      return;
    }
    // المحاولة الثالثة: يدفع 50 غصب ويمشي
    me.inJail = false; me.jailTries = 0;
    s.notes.push({ k: 'leaveJail', seat: me.seat, how: 'forced' });
    s.again = false;
    const after = () => moveBy(s, me, d[0] + d[1]);
    charge(s, me.seat, null, JAIL_FINE, 'jail', after);
    return;
  }
  if (dbl) {
    s.doubles++;
    if (s.doubles >= 3) { sendToJail(s, me, 'doubles'); s.phase = 'end'; return; }
    s.again = true;
  } else s.again = false;
  moveBy(s, me, d[0] + d[1]);
}

function moveTo(s: MallakState, me: MPlayer, to: number, kind: 'roll' | 'card', collectGo: boolean) {
  const from = me.pos;
  const go = collectGo && (to < from || to === 0) && from !== to;
  me.pos = to;
  s.moveSeq++;
  s.lastMove = { seat: me.seat, from, to, kind, seq: s.moveSeq };
  s.notes.push({ k: 'move', seat: me.seat, to, go });
  if (go) { me.cash += GO_SALARY; s.notes.push({ k: 'collect', seat: me.seat, amount: GO_SALARY, why: 'go' }); }
  land(s, me);
}

const moveBy = (s: MallakState, me: MPlayer, n: number) => moveTo(s, me, (me.pos + n) % SQUARES, 'roll', true);

function sendToJail(s: MallakState, me: MPlayer, why: 'square' | 'card' | 'doubles') {
  const from = me.pos;
  me.pos = JAIL; me.inJail = true; me.jailTries = 0;
  s.again = false; s.doubles = 0;
  s.moveSeq++;
  s.lastMove = { seat: me.seat, from, to: JAIL, kind: 'jail', seq: s.moveSeq };
  s.notes.push({ k: 'jail', seat: me.seat, why });
}

/** بعد ما يخلص من الخانة: يرمي مرة ثانية (دبل) أو ينهي دوره */
function continueTurn(s: MallakState) {
  if (s.phase === 'over') return;
  const me = player(s, s.turn);
  if (s.again && !me.inJail && !me.bankrupt) { s.phase = 'roll'; s.notes.push({ k: 'again', seat: me.seat }); }
  else s.phase = 'end';
}

function land(s: MallakState, me: MPlayer) {
  const i = me.pos;
  const sq = BOARD[i];
  switch (sq.kind) {
    case 'goToJail': sendToJail(s, me, 'square'); s.phase = 'end'; return;
    case 'tax': charge(s, me.seat, null, sq.tax!, 'tax', () => continueTurn(s)); return;
    case 'chance':
    case 'chest': drawCard(s, me, sq.kind); return;
    case 'city':
    case 'station':
    case 'utility': {
      const o = s.owner[i];
      if (o === null) { s.phase = 'buy'; return; }
      if (o === me.seat || s.mortgaged[i]) { continueTurn(s); return; }
      const d = s.dice ? s.dice[0] + s.dice[1] : 7;
      charge(s, me.seat, o, rentOf(s, i, d), 'rent', () => continueTurn(s));
      return;
    }
    default: continueTurn(s);
  }
}

function drawCard(s: MallakState, me: MPlayer, deck: 'chance' | 'chest') {
  const order = deck === 'chance' ? s.chance : s.chest;
  const idx = order.shift()!;
  order.push(idx);
  const card = (deck === 'chance' ? CHANCE : CHEST)[idx];
  s.lastCard = { deck, text: card.text, seat: me.seat, seq: (s.lastCard?.seq ?? 0) + 1 };
  s.notes.push({ k: 'card', seat: me.seat, deck, text: card.text });
  const e = card.effect;
  switch (e.kind) {
    case 'money':
      if (e.amount >= 0) { me.cash += e.amount; s.notes.push({ k: 'collect', seat: me.seat, amount: e.amount, why: 'card' }); continueTurn(s); }
      else charge(s, me.seat, null, -e.amount, 'card', () => continueTurn(s));
      return;
    case 'moveTo': moveTo(s, me, e.square, 'card', true); return;
    case 'back': moveTo(s, me, (me.pos - e.steps + SQUARES) % SQUARES, 'card', false); return;
    case 'nearestStation': {
      const next = stationSquares.find((j) => j > me.pos) ?? stationSquares[0];
      moveTo(s, me, next, 'card', true);
      return;
    }
    case 'jail': sendToJail(s, me, 'card'); s.phase = 'end'; return;
    case 'jailCard': me.jailCards++; continueTurn(s); return;
    case 'repairs': {
      let total = 0;
      for (const j of ownedBy(s, me.seat)) total += s.houses[j] === TOWER ? e.tower : s.houses[j] * e.house;
      if (total > 0) charge(s, me.seat, null, total, 'repairs', () => continueTurn(s));
      else continueTurn(s);
      return;
    }
    case 'payEach': {
      const others = alive(s).filter((x) => x !== me.seat);
      charge(s, me.seat, null, e.amount * others.length, 'card', () => continueTurn(s), others);
      return;
    }
    case 'collectEach': {
      for (const x of alive(s)) {
        if (x === me.seat) continue;
        const p = player(s, x);
        const take = Math.min(p.cash, e.amount);
        p.cash -= take; me.cash += take;
        if (take) s.notes.push({ k: 'pay', from: x, to: me.seat, amount: take, why: 'card' });
      }
      continueTurn(s);
    }
  }
}

function charge(s: MallakState, from: number, to: number | null, amount: number, why: 'rent' | 'tax' | 'card' | 'jail' | 'repairs', then: () => void, each?: number[]) {
  const p = player(s, from);
  if (amount <= 0) { then(); return; }
  if (p.cash >= amount) {
    pay(s, from, to, amount, why, each);
    then();
    return;
  }
  // ما يكفي: يدخل مرحلة الدين (يبيع بيوت أو يرهن، أو يفلس)
  s.debt = { seat: from, amount, to, ...(each ? { each } : {}) };
  s.debtWhy = why;
  s.phase = 'debt';
  s.notes.push({ k: 'debt', seat: from, amount });
}

function pay(s: MallakState, from: number, to: number | null, amount: number, why: 'rent' | 'tax' | 'card' | 'jail' | 'repairs', each?: number[]) {
  player(s, from).cash -= amount;
  if (each?.length) {
    const share = Math.floor(amount / each.length);
    for (const x of each) { player(s, x).cash += share; s.notes.push({ k: 'pay', from, to: x, amount: share, why }); }
    return;
  }
  if (to !== null) player(s, to).cash += amount;
  s.notes.push({ k: 'pay', from, to, amount, why });
}

/** معه الحين اللي يسد الدين: يدفع ويكمل دوره */
function settleDebt(s: MallakState) {
  if (s.phase !== 'debt' || !s.debt) return;
  const d = s.debt;
  if (player(s, d.seat).cash < d.amount) return;
  pay(s, d.seat, d.to, d.amount, s.debtWhy ?? 'rent', d.each);
  s.debt = null;
  const why = s.debtWhy;
  s.debtWhy = undefined;
  // غرامة السجن الغصب: بعد الدفع يمشي بالنرد
  if (why === 'jail' && s.dice) { moveBy(s, player(s, d.seat), s.dice[0] + s.dice[1]); return; }
  continueTurn(s);
}

/** يجمع الفلوس تلقائياً: يبيع البيوت (من الأغلى) ثم يرهن (من الأرخص) لين يكفي */
export function autoRaise(s: MallakState, seat: number, need: number) {
  const p = player(s, seat);
  const mine = () => ownedBy(s, seat);
  while (p.cash < need) {
    const sellable = mine().filter((i) => canSell(s, seat, i)).sort((x, y) => BOARD[y].price! - BOARD[x].price!);
    if (!sellable.length) break;
    const i = sellable[0];
    s.houses[i]--; p.cash += Math.floor(HOUSE_COST[groupOf(i)!] / 2);
    s.notes.push({ k: 'sell', seat, sq: i, houses: s.houses[i] });
  }
  while (p.cash < need) {
    const m = mine().filter((i) => canMortgage(s, seat, i)).sort((x, y) => BOARD[x].price! - BOARD[y].price!);
    if (!m.length) break;
    s.mortgaged[m[0]] = true; p.cash += mortgageValue(m[0]);
    s.notes.push({ k: 'mortgage', seat, sq: m[0] });
  }
}

function goBankrupt(s: MallakState, seat: number, to: number | null) {
  const p = player(s, seat);
  // البيوت ترجع للبنك بنص سعرها
  for (const i of ownedBy(s, seat)) {
    if (BOARD[i].kind === 'city' && s.houses[i]) { p.cash += Math.floor(HOUSE_COST[groupOf(i)!] / 2) * s.houses[i]; s.houses[i] = 0; }
  }
  const heir = to !== null && !s.debt?.each ? to : null;
  for (const i of ownedBy(s, seat)) {
    if (heir !== null) s.owner[i] = heir;
    else { s.owner[i] = null; s.mortgaged[i] = false; }
  }
  if (heir !== null) { player(s, heir).cash += p.cash; player(s, heir).jailCards += p.jailCards; }
  p.cash = 0; p.jailCards = 0; p.bankrupt = true; p.inJail = false;
  s.out.push(seat);
  s.debt = null; s.debtWhy = undefined;
  s.notes.push({ k: 'bankrupt', seat, to: heir });
  const left = alive(s);
  if (left.length === 1) {
    s.winner = left[0]; s.phase = 'over';
    s.notes.push({ k: 'win', seat: left[0] });
    return;
  }
  if (s.turn === seat) nextTurn(s);
}

function startAuction(s: MallakState, sq: number) {
  // يبدأ من اللاعب اللي بعد صاحب الدور، وصاحب الدور معهم
  const order = alive(s);
  const k = order.indexOf(s.turn);
  const active = [...order.slice(k + 1), ...order.slice(0, k + 1)].filter((x) => player(s, x).cash >= MIN_BID);
  s.notes.push({ k: 'auctionStart', sq });
  if (!active.length) { s.notes.push({ k: 'auctionNone', sq }); continueTurn(s); return; }
  s.auction = { square: sq, bid: 0, bidder: null, active, turn: 0 };
  s.phase = 'auction';
}

function advanceAuction(s: MallakState, passed: boolean) {
  const au = s.auction!;
  const cur = au.active[au.turn];
  if (passed) au.active.splice(au.turn, 1);
  const done = au.active.length === 0 || (au.bidder !== null && au.active.length === 1 && au.active[0] === au.bidder);
  if (done) { finishAuction(s); return; }
  // اللي بعده (ونتخطى صاحب أعلى مزايدة: ما يزايد على نفسه)
  let idx = passed ? au.turn % au.active.length : (au.active.indexOf(cur) + 1) % au.active.length;
  for (let n = 0; n < au.active.length && au.active[idx] === au.bidder; n++) idx = (idx + 1) % au.active.length;
  // اللي ما معه يزايد بأكثر: يطلع على طول
  au.turn = idx;
  const next = au.active[idx];
  if (next !== au.bidder && player(s, next).cash < Math.max(MIN_BID, au.bid + MIN_BID)) {
    s.notes.push({ k: 'passBid', seat: next });
    advanceAuction(s, true);
  }
}

function finishAuction(s: MallakState) {
  const au = s.auction!;
  if (au.bidder !== null) {
    player(s, au.bidder).cash -= au.bid;
    s.owner[au.square] = au.bidder;
    s.notes.push({ k: 'auctionWon', seat: au.bidder, sq: au.square, amount: au.bid });
  } else s.notes.push({ k: 'auctionNone', sq: au.square });
  s.auction = null;
  continueTurn(s);
}

function validateTrade(s: MallakState, o: TradeOffer) {
  if (o.to === o.from || !s.players[o.to] || s.players[o.to]!.bankrupt) fail('اختر لاعب في اللعبة');
  const ints = [o.giveCash, o.getCash, o.giveCards, o.getCards];
  if (!ints.every((x) => Number.isInteger(x) && x >= 0)) fail('عرض غير صالح');
  if (!o.give.length && !o.get.length && !o.giveCash && !o.getCash && !o.giveCards && !o.getCards) fail('العرض فاضي');
  const from = player(s, o.from), to = player(s, o.to);
  if (o.giveCash > from.cash || o.getCash > to.cash) fail('الفلوس ما تكفي');
  if (o.giveCards > from.jailCards || o.getCards > to.jailCards) fail('بطاقات الخروج ما تكفي');
  for (const i of o.give) if (s.owner[i] !== o.from) fail('عقار مو لك');
  for (const i of o.get) if (s.owner[i] !== o.to) fail('عقار مو له');
  for (const i of [...o.give, ...o.get]) if (groupHasHouses(s, i)) fail('بِع البيوت في المجموعة قبل التبادل');
  if (new Set([...o.give, ...o.get]).size !== o.give.length + o.get.length) fail('عرض غير صالح');
}

function doTrade(s: MallakState, o: TradeOffer) {
  const from = player(s, o.from), to = player(s, o.to);
  for (const i of o.give) s.owner[i] = o.to;
  for (const i of o.get) s.owner[i] = o.from;
  from.cash += o.getCash - o.giveCash; to.cash += o.giveCash - o.getCash;
  from.jailCards += o.getCards - o.giveCards; to.jailCards += o.giveCards - o.getCards;
}

function nextTurn(s: MallakState) {
  const order = alive(s);
  if (order.length <= 1) return;
  // اللاعب اللي بعده بترتيب المقاعد (حتى لو صاحب الدور أفلس الحين)
  let k = s.seats.indexOf(s.turn);
  do { k = (k + 1) % s.seats.length; } while (player(s, s.seats[k]).bankrupt);
  s.turn = s.seats[k];
  s.phase = 'roll'; s.doubles = 0; s.again = false; s.tradesThisTurn = 0; s.dice = null;
  s.notes.push({ k: 'turn', seat: s.turn });
}
