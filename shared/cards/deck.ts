// أوراق اللعب المشتركة لألعاب الورق الجديدة (الطرنيب، التريكس، الكنكان، الشايب).
// كل ورقة لها رقم مميز (id) داخل اللعبة: الكنكان فيه دستتين، فنفس الورقة تتكرر مرتين.

export type Suit = 'S' | 'H' | 'D' | 'C' | 'X';
export type Rank = '2' | '3' | '4' | '5' | '6' | '7' | '8' | '9' | '10' | 'J' | 'Q' | 'K' | 'A' | 'JK';
export interface Card { id: number; r: Rank; s: Suit }

export const SUITS: Suit[] = ['S', 'H', 'D', 'C'];
export const RANKS: Rank[] = ['2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A'];
/** ترتيب القوة في ألعاب الأكلات (الإكة الأعلى) */
export const rankIndex = (r: Rank) => RANKS.indexOf(r);

/** نفس أسماء البلوت في مجلسك */
export const SUIT_NAMES: Record<Suit, string> = { S: 'سبيت', H: 'هاص', D: 'ديمن', C: 'شريا', X: '' };
export const SUIT_SYMBOLS: Record<Suit, string> = { S: '♠', H: '♥', D: '♦', C: '♣', X: '' };
const RANK_NAMES: Record<Rank, string> = {
  '2': '2', '3': '3', '4': '4', '5': '5', '6': '6', '7': '7', '8': '8', '9': '9', '10': '10',
  J: 'ولد', Q: 'بنت', K: 'شايب', A: 'أكة', JK: 'جوكر',
};
export const rankName = (r: Rank) => RANK_NAMES[r];
/** اسم الورقة: «أكة سبيت»، «10 هاص»، «جوكر» */
export const cardName = (c: Pick<Card, 'r' | 's'>) => (c.r === 'JK' ? 'جوكر' : `${RANK_NAMES[c.r]} ${SUIT_NAMES[c.s]}`);
export const cardsText = (cs: Pick<Card, 'r' | 's'>[]) => cs.map(cardName).join('، ');

export type Rng = () => number;

/** خلط عادل (فيشر-ييتس) */
export function shuffle<T>(items: T[], rng: Rng): T[] {
  const a = [...items];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** دستة 52 ورقة (أو أكثر من دستة، ومعها جوكرية) بأرقام مميزة */
export function makeDeck(decks = 1, jokers = 0, skip: (r: Rank, s: Suit) => boolean = () => false): Card[] {
  const out: Card[] = [];
  let id = 0;
  for (let d = 0; d < decks; d++) for (const s of SUITS) for (const r of RANKS) if (!skip(r, s)) out.push({ id: id++, r, s });
  for (let j = 0; j < jokers; j++) out.push({ id: id++, r: 'JK', s: 'X' });
  return out;
}

export const sameId = (a: Card, b: Card) => a.id === b.id;
export const findCard = (hand: Card[], id: number) => hand.find((c) => c.id === id);

/** ترتيب اليد للعرض: حسب النوع ثم القوة (الأكبر أولاً)، والجوكر آخر شي */
export function sortHand(hand: Card[], suitOrder: Suit[] = ['S', 'H', 'C', 'D']): Card[] {
  const so = (s: Suit) => (s === 'X' ? 9 : suitOrder.indexOf(s));
  return [...hand].sort((a, b) => so(a.s) - so(b.s) || rankIndex(b.r) - rankIndex(a.r) || a.id - b.id);
}
