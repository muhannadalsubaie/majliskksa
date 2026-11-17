// نصوص «ملّاك» لقارئ الشاشة والإعلانات. العلامة ⟦v|مقعد|نص لك|نص للبقية (%n = الاسم)⟧ تتكمّل لكل لاعب.
import { BOARD, GROUPS, HOUSE_COST, cityRents, mortgageValue } from './board';
import { type MallakState, type Note, TOWER, rentOf, worth } from './engine';

const v = (seat: number, mine: string, other: string) => `⟦v|${seat}|${mine}|${other}⟧`;

export const squareName = (i: number) => BOARD[i].name;

export function housesText(n: number): string {
  if (n === TOWER) return 'برج';
  if (n === 1) return 'بيت';
  if (n === 2) return 'بيتين';
  return `${n} بيوت`;
}

/** وصف الخانة كامل (للمس اللوحة وقائمة الخانات) */
export function squareInfo(s: MallakState, i: number, names: string[], me: number): string {
  const sq = BOARD[i];
  const parts = [`${i + 1}. ${sq.name}`];
  if (sq.kind === 'city') parts.push(GROUPS[sq.group!]);
  if (sq.kind === 'tax') parts.push(`ادفع ${sq.tax}`);
  if (sq.kind === 'chance' || sq.kind === 'chest') parts.push('اسحب بطاقة');
  if (sq.kind === 'go') parts.push('تاخذ 200 كل ما تمر');
  if (sq.price) {
    const o = s.owner[i];
    parts.push(o === null ? `للبيع بـ ${sq.price}` : o === me ? 'ملكك' : `ملك ${names[o] ?? ''}`);
    if (s.mortgaged[i]) parts.push('مرهون');
    if (sq.kind === 'city' && s.houses[i]) parts.push(housesText(s.houses[i]));
    if (o !== null && !s.mortgaged[i]) {
      if (sq.kind === 'utility') parts.push('الإيجار مجموع النرد ضرب 4، أو 10 لو يملك الاثنتين');
      else parts.push(`الإيجار ${rentOf(s, i, 7)}`);
    } else if (sq.kind === 'city') parts.push(`الإيجار ${cityRents(i)[0]}، وبالبيوت لين ${cityRents(i)[TOWER]}، البيت بـ ${HOUSE_COST[sq.group!]}`);
    if (o === me) parts.push(`رهنه بـ ${mortgageValue(i)}`);
  }
  const here = s.seats.filter((x) => s.players[x]!.pos === i && !s.players[x]!.bankrupt).map((x) => (x === me ? 'أنت' : names[x] ?? ''));
  if (here.length) parts.push(`هنا: ${here.join(' و')}`);
  return parts.join('، ');
}

/** ملخص لاعب: فلوسه وعقاراته وثروته */
export function playerSummary(s: MallakState, seat: number, names: string[], me: number): string {
  const p = s.players[seat]!;
  const who = seat === me ? 'أنت' : names[seat] ?? '';
  if (p.bankrupt) return `${who}: مفلس`;
  const props = s.owner.map((o, i) => (o === seat ? i : -1)).filter((i) => i >= 0)
    .map((i) => `${BOARD[i].name}${s.houses[i] ? ` ${housesText(s.houses[i])}` : ''}${s.mortgaged[i] ? ' مرهون' : ''}`);
  return [
    `${who}: معه ${p.cash} ريال`,
    `على ${BOARD[p.pos].name}${p.inJail ? '، في السجن' : ''}`,
    props.length ? `يملك ${props.join('، ')}` : 'ما يملك شي',
    p.jailCards ? `بطاقة خروج من السجن ${p.jailCards}` : '',
    `ثروته ${worth(s, seat)}`,
  ].filter(Boolean).join('. ');
}

const why = { rent: 'إيجار', tax: '', card: '', jail: 'غرامة السجن', repairs: 'صيانة' } as const;

export function noteText(n: Note, names: string[]): string {
  const nm = (x: number) => names[x] ?? '';
  switch (n.k) {
    case 'roll': return v(n.seat, `رميت ${n.d[0]} و${n.d[1]}`, `%n رمى ${n.d[0]} و${n.d[1]}`) + (n.d[0] === n.d[1] ? '، دبل' : '');
    case 'move': return `${v(n.seat, 'وصلت', '%n وصل')} ${BOARD[n.to].name}`;
    case 'again': return v(n.seat, 'دبل: ارمِ مرة ثانية', '%n يرمي مرة ثانية');
    case 'jail': return v(n.seat, 'رحت السجن', '%n راح السجن') + (n.why === 'doubles' ? '، ثلاث دبلات' : '');
    case 'leaveJail': return v(n.seat, 'طلعت من السجن', '%n طلع من السجن') + ({ doubles: ' بالدبل', pay: ' بدفع 50', card: ' ببطاقة الخروج', forced: '، دفع 50 بعد المحاولة الثالثة' } as const)[n.how];
    case 'stayJail': return v(n.seat, `ما جاك دبل، باقي لك ${3 - n.tries} محاولة`, `%n باقي في السجن`);
    case 'card': return `${n.deck === 'chance' ? 'فرصة' : 'صندوق المجلس'}: ${n.text}`;
    case 'pay': {
      const label = why[n.why];
      if (n.to === null) return `${v(n.from, 'دفعت', `%n دفع`)} ${n.amount}${label ? ` ${label}` : ''}`;
      return `${v(n.from, 'دفعت', `%n دفع`)} ${n.amount}${label ? ` ${label}` : ''} ${v(n.to, 'لك', `لـ ${nm(n.to)}`)}`;
    }
    case 'collect': return `${v(n.seat, 'أخذت', '%n أخذ')} ${n.amount}${n.why === 'go' ? ' من الانطلاق' : ''}`;
    case 'buy': return `${v(n.seat, 'اشتريت', '%n اشترى')} ${BOARD[n.sq].name} بـ ${n.price}`;
    case 'auctionStart': return `مزاد على ${BOARD[n.sq].name}`;
    case 'bid': return `${v(n.seat, 'زايدت', '%n زايد')} ${n.amount}`;
    case 'passBid': return v(n.seat, 'انسحبت من المزاد', '%n انسحب');
    case 'auctionWon': return `${v(n.seat, 'فزت بالمزاد', '%n فاز بالمزاد')}: ${BOARD[n.sq].name} بـ ${n.amount}`;
    case 'auctionNone': return `ما أحد اشترى ${BOARD[n.sq].name}`;
    case 'build': return `${v(n.seat, 'بنيت', '%n بنى')} ${n.houses === TOWER ? 'برج' : 'بيت'} في ${BOARD[n.sq].name}`;
    case 'sell': return `${v(n.seat, 'بعت', '%n باع')} بيت في ${BOARD[n.sq].name}`;
    case 'mortgage': return `${v(n.seat, 'رهنت', '%n رهن')} ${BOARD[n.sq].name}`;
    case 'unmortgage': return `${v(n.seat, 'فكيت رهن', '%n فك رهن')} ${BOARD[n.sq].name}`;
    case 'debt': return v(n.seat, `عليك ${n.amount} وفلوسك ما تكفي: بِع بيوت أو ارهن، أو أعلن الإفلاس`, `%n عليه ${n.amount} وفلوسه ما تكفي`);
    case 'bankrupt': return v(n.seat, 'أفلست', '%n أفلس') + (n.to !== null ? `، وأملاكه ${v(n.to, 'صارت لك', `راحت لـ ${nm(n.to)}`)}` : '');
    case 'tradeOffer': return `${v(n.offer.from, 'عرضت', '%n عرض')} ${v(n.offer.to, 'عليك', `على ${nm(n.offer.to)}`)}: ${offerText(n.offer, names)}`;
    case 'tradeDone': return `${v(n.offer.to, 'قبلت', `${nm(n.offer.to)} قبل`)} العرض`;
    case 'tradeRejected': return `${v(n.offer.to, 'رفضت', `${nm(n.offer.to)} رفض`)} العرض`;
    case 'turn': return v(n.seat, 'دورك', 'دور %n');
    case 'win': return v(n.seat, 'فزت! أنت آخر واحد بقى', 'فاز %n');
  }
}

export function offerText(o: { from: number; to: number; give: number[]; get: number[]; giveCash: number; getCash: number; giveCards: number; getCards: number }, names: string[]): string {
  const side = (sq: number[], cash: number, cards: number) => [
    ...sq.map((i) => BOARD[i].name), cash ? `${cash} ريال` : '', cards ? `بطاقة خروج${cards > 1 ? ` ${cards}` : ''}` : '',
  ].filter(Boolean).join(' و') || 'لا شي';
  return `يعطي ${side(o.give, o.giveCash, o.giveCards)}، ويبي ${side(o.get, o.getCash, o.getCards)}`;
}

export function notesText(s: MallakState, names: string[]): string[] {
  return s.notes.map((n) => noteText(n, names)).filter(Boolean);
}
