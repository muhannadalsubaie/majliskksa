// لاعب آلي لـ«ملّاك»: يشتري بعقل (يخلي احتياط)، ويزايد لحد قيمة العقار، ويبني على المجموعات الكاملة،
// ويطلع من السجن بدري في أول اللعبة، ويقيّم عروض التفاوض بالقيمة (ولا يعطي خصمه مجموعة كاملة بسهولة).
import { BOARD, HOUSE_COST, JAIL_FINE, groupSquares, isOwnable, unmortgageCost } from './board';
import {
  type MallakAction, type MallakState, type TradeOffer, MIN_BID, actor, alive, canBuild, canUnmortgage, liquidValue, ownedBy, player,
} from './engine';

const RESERVE = 150;

/** هل العقار يكمّل مجموعة للاعب لو أخذه؟ */
function completes(s: MallakState, seat: number, i: number, extra: number[] = []): boolean {
  const g = BOARD[i].group;
  if (g === undefined) return false;
  return groupSquares(g).every((j) => j === i || s.owner[j] === seat || extra.includes(j));
}

/** قيمة العقار عند اللاعب (أعلى لو يكمّل مجموعته) */
function valueFor(s: MallakState, seat: number, i: number): number {
  const base = BOARD[i].price!;
  return completes(s, seat, i) ? base * 1.8 : BOARD[i].kind === 'city' && groupSquares(BOARD[i].group!).some((j) => s.owner[j] === seat) ? base * 1.3 : base;
}

const unownedLeft = (s: MallakState) => s.owner.filter((o, i) => isOwnable(i) && o === null).length;

export function mallakBotAction(s: MallakState): MallakAction | null {
  const seat = actor(s);
  if (seat === null) return null;
  const me = player(s, seat);
  switch (s.phase) {
    case 'trade': return { type: tradeScore(s, s.trade!) > 0 ? 'accept' : 'reject', seat };
    case 'auction': {
      const au = s.auction!;
      const min = Math.max(MIN_BID, au.bid + MIN_BID);
      const limit = Math.min(valueFor(s, seat, au.square), me.cash - 50);
      if (min <= limit) return { type: 'bid', seat, amount: Math.min(Math.floor(limit), au.bid + (au.bid < 100 ? 20 : MIN_BID)) };
      return { type: 'pass', seat };
    }
    case 'buy': {
      const i = me.pos;
      const price = BOARD[i].price!;
      if (me.cash >= price && (me.cash - price >= RESERVE || completes(s, seat, i))) return { type: 'buy', seat };
      return { type: 'decline', seat };
    }
    // يقدر يسدّ: يبيع ويرهن تلقائي، وإلا يعلن الإفلاس (ما يعلق يحاول للأبد)
    case 'debt': return liquidValue(s, seat) >= s.debt!.amount ? { type: 'autoRaise', seat } : { type: 'bankrupt', seat };
    case 'roll':
    case 'end': {
      // في السجن: بدري في اللعبة يطلع (يبي يشتري)، ومتأخر يقعد (أأمن)
      if (s.phase === 'roll' && me.inJail) {
        if (me.jailCards > 0 && unownedLeft(s) > 6) return { type: 'useCard', seat };
        if (me.cash >= JAIL_FINE + RESERVE && unownedLeft(s) > 6) return { type: 'payJail', seat };
      }
      // يبني على مجموعاته الكاملة (الأرخص أول) ويخلي احتياط
      const builds = ownedBy(s, seat).filter((i) => canBuild(s, seat, i) && me.cash - HOUSE_COST[BOARD[i].group!] >= RESERVE + 50)
        .sort((x, y) => s.houses[x] - s.houses[y] || BOARD[x].price! - BOARD[y].price!);
      if (builds.length) return { type: 'build', seat, square: builds[0] };
      // يفاوض عشان يكمّل مجموعة (تبادل يكمّل للطرفين، أو فلوس)
      if (s.tradesThisTurn < 1) {
        const offer = botOffer(s, seat);
        if (offer) return { type: 'propose', seat, offer };
      }
      const unm = ownedBy(s, seat).filter((i) => canUnmortgage(s, seat, i) && me.cash - unmortgageCost(i) >= RESERVE * 3);
      if (unm.length) return { type: 'unmortgage', seat, square: unm[0] };
      return s.phase === 'roll' ? { type: 'roll', seat } : { type: 'endTurn', seat };
    }
    default: return null;
  }
}

const hasHousesIn = (s: MallakState, i: number) => BOARD[i].kind === 'city' && groupSquares(BOARD[i].group!).some((j) => s.houses[j] > 0);

/** عرض يكمّل مجموعة للبوت: ينقصه عقار واحد عند لاعب ثاني */
function botOffer(s: MallakState, seat: number): Omit<TradeOffer, 'from'> | null {
  const me = player(s, seat);
  const mine = ownedBy(s, seat).filter((i) => !hasHousesIn(s, i));
  for (let g = 0; g < 8; g++) {
    const sq = groupSquares(g);
    if (sq.filter((i) => s.owner[i] === seat).length !== sq.length - 1) continue;
    const want = sq.find((i) => s.owner[i] !== seat)!;
    const to = s.owner[want];
    if (to === null || player(s, to).bankrupt || hasHousesIn(s, want)) continue;
    // تبادل: نعطيه عقار يكمّل مجموعته هو
    const swap = mine.find((i) => BOARD[i].kind === 'city' && BOARD[i].group !== g && completes(s, to, i));
    if (swap !== undefined) {
      const diff = Math.max(0, BOARD[want].price! - BOARD[swap].price!);
      const offer = { to, give: [swap], get: [want], giveCash: Math.min(me.cash, diff + 30), getCash: 0, giveCards: 0, getCards: 0 };
      if (tradeScore(s, { ...offer, from: seat }) > 0) return offer;
    }
    // فلوس: لو معه وايد
    const pay = Math.floor(BOARD[want].price! * 2.5);
    if (me.cash - pay >= RESERVE * 2) {
      const offer = { to, give: [], get: [want], giveCash: pay, getCash: 0, giveCards: 0, getCards: 0 };
      if (tradeScore(s, { ...offer, from: seat }) > 0) return offer;
    }
  }
  return null;
}

/** تقييم العرض من جهة اللي وصله (موجب = يقبل) */
export function tradeScore(s: MallakState, o: TradeOffer): number {
  const me = o.to, them = o.from;
  let gain = o.giveCash - o.getCash + (o.giveCards - o.getCards) * 50;
  // يكمّل لي مجموعة: قيمته عندي ضعف
  const iComplete = o.give.some((i) => completes(s, me, i, o.give));
  for (const i of o.give) gain += (s.mortgaged[i] ? 0.5 : 1) * (completes(s, me, i, o.give) ? BOARD[i].price! * 2 : BOARD[i].price!);
  for (const i of o.get) {
    gain -= (s.mortgaged[i] ? 0.5 : 1) * BOARD[i].price!;
    // يعطي الخصم مجموعة كاملة: خسارة كبيرة (أقل لو أنا بعد أكمّل مجموعة)
    if (completes(s, them, i, o.get)) gain -= BOARD[i].price! * (iComplete ? 0.5 : 1.2);
  }
  // في اللعب الطويل يتساهل شوي (عشان اللعبة تتحرك)
  return gain - 20 + (alive(s).length <= 2 ? 0 : 10);
}
