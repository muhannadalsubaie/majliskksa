// حركة البلوت من رسالة التطبيق (الخادم والطاولة اللي بدون نت يستخدمونها)
import type { Card, Rank, Seat, Suit } from './cards';
import { RANKS, SUITS } from './cards';
import { type Action, type Bid, isQaidKind } from './game';

const isSeat = (n: unknown): n is Seat => n === 0 || n === 1 || n === 2 || n === 3;
const isSuit = (s: unknown): s is Suit => SUITS.includes(s as Suit);
const isCard = (c: unknown): c is Card =>
  typeof c === 'object' && c !== null && isSuit((c as Card).suit) && RANKS.includes((c as Card).rank as Rank);

type SimpleBid = Exclude<Bid['type'], 'hokm'>;
// كل المزايدات بلا لون (Record يجبرنا على إضافة أي نوع جديد هنا، وإلا لا يُبنى الخادم)
const SIMPLE_BIDS = Object.keys({
  pass: 1, sun: 1, ashkal: 1, secondHokm: 1, qablak: 1, confirmHokm: 1, double: 1,
} satisfies Record<SimpleBid, 1>) as SimpleBid[];

/** يبني حركة من رسالة العميل. المقعد يُحدد من هوية المتصل، لا مما يرسله. */
export function parseAction(raw: unknown, seat: Seat): Action | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const a = raw as Record<string, unknown>;
  switch (a.type) {
    case 'bid': {
      const b = a.bid as Record<string, unknown> | undefined;
      if (!b) return null;
      let bid: Bid | null = null;
      // المحرك يتحقق بعدها أن المزايدة مسموحة لهذا اللاعب الآن
      if (typeof b.type === 'string' && SIMPLE_BIDS.includes(b.type as SimpleBid)) bid = { type: b.type as SimpleBid };
      else if (b.type === 'hokm' && isSuit(b.suit)) bid = { type: 'hokm', suit: b.suit };
      return bid ? { type: 'bid', seat, bid } : null;
    }
    case 'double': return { type: 'double', seat, locked: typeof a.locked === 'boolean' ? a.locked : undefined };
    case 'doublePass': return { type: 'doublePass', seat };
    case 'doubleLock': return typeof a.locked === 'boolean' ? { type: 'doubleLock', seat, locked: a.locked } : null;
    case 'declareProject': return { type: 'declareProject', seat };
    case 'declareBaloot': return { type: 'declareBaloot', seat };
    case 'sawa': return { type: 'sawa', seat };
    case 'play': return isCard(a.card) ? { type: 'play', seat, card: { suit: a.card.suit, rank: a.card.rank } } : null;
    case 'waraq': return { type: 'waraq', seat, call: a.call !== false };
    // القيد والقطع: إعلان نوع المشروع، وفرش أوراقه، والتسجيلة
    case 'declareKind':
      return a.kind === 'sira' || a.kind === 'fifty' || a.kind === 'hundred' || a.kind === 'fourHundred' ? { type: 'declareKind', seat, kind: a.kind } : null;
    case 'showProject': {
      // بدون أوراق = فرش تلقائي (السيرفر يطلع أوراق المشروع المعلن)
      if (Array.isArray(a.cards) && (a.cards.length > 5 || !a.cards.every(isCard))) return null;
      return { type: 'showProject', seat, cards: (Array.isArray(a.cards) ? (a.cards as { suit: Suit; rank: Rank }[]) : []).map((c) => ({ suit: c.suit, rank: c.rank })) };
    }
    case 'qaid': return isSeat(a.target) && isQaidKind(a.kind) ? { type: 'qaid', seat, target: a.target, kind: a.kind, ...(isCard(a.card) ? { card: { suit: a.card.suit, rank: a.card.rank } } : {}) } : null;
    // القيد الحر: ضغط اسم اللاعب (تنفتح له شاشة الأوراق واللعب يوقف)
    case 'qaidOpen': return isSeat(a.target) ? { type: 'qaidOpen', seat, target: a.target } : null;
    default: return null;
  }
}

