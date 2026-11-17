// مساعدات العرض للتطبيقات الأصلية (أندرويد وآيفون) في الدومينو والجاكارو واللودو:
// الخادم يحسب لكل لاعب حركاته المسموحة ونصوصها بالعربي، وقراءات اللوحة، ونص بداية دوره،
// فلا تحتاج التطبيقات تعيد كتابة قوانين الألعاب — ترسم اللوحة وتعرض الأزرار وترسل الحركة كما هي.
import { type DominoState, type Tile, canDraw, canPass, ends, fits, playable, sameTile, sideOf } from './domino/engine';
import { endsLabel, handTileLabel, lineLabel, sideName as dominoSideName } from './domino/labels';
import { type JackarooState, controlledOwner as jkOwner, movesForCard, mustBurn, nextPlayer as jkNext } from './jackaroo/engine';
import { boardSummary as jkBoard, opponentsSummary as jkOpp, cardHint, cardName, marblePlace, moveText } from './jackaroo/labels';
import { type LudoState, controlledOwner as ludoOwner, moveOptions, poolOf } from './ludo/engine';
import { boardSummary as ludoBoard, optionText, rollName, squareText } from './ludo/labels';
import { type MallakState, MAX_TRADES_PER_TURN, MIN_BID, actor as mallakActor, canBuild as mallakCanBuild, canMortgage as mallakCanMortgage, canSell as mallakCanSell, canUnmortgage as mallakCanUnmortgage, liquidValue as mallakLiquid, ownedBy as mallakOwned } from './mallak/engine';
import { BOARD as MALLAK_BOARD, JAIL_FINE } from './mallak/board';
import { offerText as mallakOfferText, playerSummary as mallakPlayerSummary, squareInfo as mallakSquareInfo } from './mallak/labels';

export interface DominoUi {
  myTurn: boolean;
  /** الفريق الفائز يختار من يبدأ الصكة: خياراتك (أنت أو شريكك) لو الاختيار لك */
  starterOptions: { seat: number; text: string }[];
  canDraw: boolean;
  canPass: boolean;
  /** قطعك مرتبة (الأكبر أولاً): نصها لقارئ الشاشة، وهل تصلح، وعلى أي طرف */
  hand: { tile: Tile; label: string; legal: boolean; sides: ('left' | 'right')[]; askSide: boolean }[];
  ends: { left: number; right: number } | null;
  endsText: string;
  lineText: string;
  scoreText: string;
  /** اسم كل جانب (فريق أو لاعب) للنقاط */
  sideNames: string[];
  mySide: number;
  /** نص بداية دورك */
  prompt: string;
}

export interface JackarooUi {
  myTurn: boolean;
  burning: boolean;
  hand: { label: string; usable: boolean; moves: { move: unknown; text: string }[] }[];
  boardText: string;
  /** أحجار الخصم فقط (للسحب من اليمين لليسار) */
  oppText: string;
  mineText: string;
  prompt: string;
}

export interface LudoUi {
  myTurn: boolean;
  /** قائمة الأماكن: كل لاعب وأحجاره في أي خانة */
  positions: { name: string; color: number; tokens: string[] }[];
  /** الدور عند مين */
  turnText: string;
  /** آخر رمية نرد ولمن */
  diceText: string;
  /** تقدر ترمي النرد الحين */
  canRoll: boolean;
  /** كل حركة ممكنة: الحجر، والرقم اللي يمشيه، ونصها لقارئ الشاشة */
  options: { token: number; die: number; text: string }[];
  /** الأرقام المتجمعة بانتظار الحركة (الستة ومعها اللي بعدها) */
  pool: number[];
  /** الأحجار اللي تتحرك الآن (للتمييز على اللوحة) */
  movableOwner: number;
  boardText: string;
  mineText: string;
  prompt: string;
}

export function dominoUi(s: DominoState, mySeat: number | null, names: string[]): DominoUi {
  const me = mySeat ?? undefined;
  const myTurn = mySeat !== null && s.phase === 'playing' && s.turn === mySeat;
  const legal = mySeat === null ? [] : playable(s, mySeat);
  const e = ends(s);
  const sideNames = s.scores.map((_, side) => dominoSideName(s, side, names, me));
  const hand = mySeat === null ? [] : [...s.hands[mySeat]]
    .sort((x, y) => Math.max(y.a, y.b) - Math.max(x.a, x.b) || Math.min(y.a, y.b) - Math.min(x.a, x.b))
    .map((tile) => {
      const ok = myTurn && legal.some((l) => sameTile(l, tile));
      const sides = fits(s, tile);
      return { tile, label: handTileLabel(s, tile, sides, ok), legal: ok, sides, askSide: ok && s.line.length > 0 && sides.length === 2 && !!e && e.left !== e.right };
    });
  const draw = mySeat !== null && canDraw(s, mySeat);
  const pass = mySeat !== null && canPass(s, mySeat);
  const choosing = mySeat !== null && s.phase === 'chooseStarter' && s.chooser === mySeat;
  const starterOptions = choosing ? [{ seat: mySeat!, text: 'أبدأ أنا' }, { seat: (mySeat! + 2) % 4, text: `يبدأ شريكي ${names[(mySeat! + 2) % 4]}` }] : [];
  return {
    // الاختيار لك يُعد دورك (فيُنقال «دورك» مع نص الاختيار)
    myTurn: myTurn || choosing, starterOptions, canDraw: draw, canPass: pass, hand, ends: e, endsText: endsLabel(s), lineText: lineLabel(s),
    scoreText: `النقاط: ${s.scores.map((n, side) => `${sideNames[side]} ${n}`).join('، ')}. الهدف ${s.rules.target}`,
    sideNames, mySide: mySeat === null ? -1 : sideOf(s.rules, mySeat),
    prompt: choosing ? (s.handNo === 1 ? 'معك دوس الستة: اختر من يبدأ، أنت أو شريكك' : 'فاز فريقك بالصكة: اختر من يبدأ، أنت أو شريكك') : !myTurn ? '' : legal.length ? `دورك. ${endsLabel(s)}` : draw ? `دورك. لا قطعة تصلح، اسحب من البنك. ${endsLabel(s)}` : `دورك. لا قطعة تصلح، جلا. ${endsLabel(s)}`,
  };
}

export function jackarooUi(s: JackarooState, mySeat: number | null, names: string[]): JackarooUi {
  const me = mySeat ?? -1;
  const myTurn = mySeat !== null && s.phase === 'playing' && s.turn === mySeat;
  const burning = myTurn && mustBurn(s, me);
  const hand = mySeat === null ? [] : s.hands[mySeat].map((c) => {
    const moves = myTurn && !burning ? movesForCard(s, me, c) : [];
    return {
      label: `${cardName(c)}، ${burning ? 'احرق ورقة' : cardHint(c, s.rules.kingThirteen, s.rules.complex)}`,
      usable: myTurn && (burning || moves.length > 0),
      moves: moves.map((m) => ({ move: m, text: moveText(m, names, me, me, jkNext(s, me), s) })),
    };
  });
  let mineText = jkBoard(s, names, me);
  if (mySeat !== null) {
    const owner = jkOwner(s, mySeat);
    mineText = `${owner === mySeat ? 'أحجارك' : `أنهيت أحجارك، تلعب بأحجار ${names[owner]}`}: ${
      s.marbles[owner].map((_, index) => `${index + 1} ${marblePlace(s, { owner, index })}`).join('، ')}`;
  }
  return {
    myTurn, burning, hand, boardText: jkBoard(s, names, me), oppText: jkOpp(s, names, me), mineText,
    prompt: !myTurn ? '' : s.forcedBurn === me ? 'دورك: عليك أن تحرق ورقة' : burning ? 'دورك: لا لعب صالح، احرق ورقة' : 'دورك',
  };
}

export function ludoUi(s: LudoState, mySeat: number | null, names: string[]): LudoUi {
  const me = mySeat ?? -1;
  const myTurn = mySeat !== null && s.phase !== 'over' && s.turn === mySeat;
  const options = mySeat === null ? [] : moveOptions(s, mySeat);
  const pool = poolOf(s);
  const poolText = pool.map(rollName).join(' و');
  // أكثر من رقم مختلف: كل خيار يقول بأي رقم
  const multi = new Set(options.map((o) => o.die)).size > 1;
  let mineText = ludoBoard(s, names, me);
  if (mySeat !== null) {
    const owner = ludoOwner(s, mySeat);
    mineText = `${owner === mySeat ? 'أحجارك' : `أنهيت أحجارك، تلعب بأحجار ${names[owner]}`}: ${s.tokens[owner].map((p, i) => `${i + 1} ${squareText(s, owner, p, me)}`).join('، ')}`;
  }
  const who = (seat: number) => (seat === me ? 'أنت' : names[seat]);
  const turnText = s.phase === 'over' ? 'انتهت اللعبة'
    : s.turn === me ? (s.phase === 'roll' ? 'دورك، ارمِ النرد' : 'دورك، اختر الحجر')
    : `دور ${names[s.turn]}${s.phase === 'move' ? '، يختار الحجر' : ''}`;
  const last = s.lastMove;
  const diceText = (s.phase === 'move' || pool.length) && pool.length
    ? `${s.turn === me ? 'رميت' : `${names[s.turn]} رمى`} ${poolText}${s.phase === 'roll' ? '، ويرمي مرة ثانية' : ''}`
    : last ? `آخر رمية: ${last.seat === me ? 'رميت' : `${names[last.seat]} رمى`} ${rollName(last.roll)}` : 'ما رمى أحد بعد';
  return {
    myTurn,
    positions: s.seats.map((o) => ({ name: who(o), color: o, tokens: s.tokens[o].map((p, i) => `حجر ${i + 1}: ${squareText(s, o, p, me)}`) })),
    turnText, diceText, canRoll: myTurn && s.phase === 'roll',
    options: options.map(({ token, die }) => ({ token, die, text: `${multi ? `بالـ${rollName(die)}: ` : ''}${optionText(s, me, token, names, die)}` })),
    pool,
    movableOwner: mySeat === null ? -1 : ludoOwner(s, mySeat),
    boardText: ludoBoard(s, names, me), mineText,
    // نص الدور يكمّل الإعلان وما يكرره (كان قارئ الشاشة يقرأ «رميت ستة، ارمِ مرة ثانية» مرتين فيتأخر عن اللعب):
    // الرمية نفسها انقالت في الإعلان، فهنا بس «اختر الحجر»، ورجوع الدور لك (ستة أو أكل) انقال «ترمي مرة أخرى»
    prompt: !myTurn ? '' : s.phase === 'roll' ? (pool.length || s.lastRolled?.seat === me ? '' : 'دورك، ارمِ النرد') : options.length > 1 ? 'اختر الحجر' : '',
  };
}

// ───── ملّاك ─────

export interface MallakUi {
  /** عليك تتصرف الحين (رمي، شراء، مزايدة، رد على عرض، دين) */
  myTurn: boolean;
  /** نص يكمّل الإعلان (ما يكرره) */
  prompt: string;
  /** الأزرار المتاحة الحين: النوع والنص (والمبلغ للمزايدة) */
  actions: { type: string; label: string; amount?: number }[];
  /** إدارة عقاراتك (في دورك): بناء وبيع ورهن وفك رهن */
  myProps: { square: number; name: string; houses: number; mortgaged: boolean; build: boolean; sell: boolean; mortgage: boolean; unmortgage: boolean }[];
  /** تقدر تفاوض الحين (في دورك قبل الرمي أو بعده) */
  canTrade: boolean;
  /** وصف كل الخانات الأربعين (لقائمة اللوحة ولمس الخانة) */
  squares: string[];
  /** ملخص كل لاعب: فلوسه ومكانه وأملاكه */
  players: { seat: number; text: string; cash: number; pos: number; bankrupt: boolean; inJail: boolean }[];
  /** وين أنا الحين */
  hereText: string;
  turnText: string;
  /** العرض المطروح الحين (لو فيه تفاوض) */
  tradeText: string;
  /** حالة المزاد الحين */
  auctionText: string;
  /** آخر بطاقة انسحبت */
  cardText: string;
}

export function mallakUi(s: MallakState, mySeat: number | null, names: string[]): MallakUi {
  const me = mySeat ?? -1;
  const act = mallakActor(s);
  const myTurn = mySeat !== null && act === mySeat;
  const p = mySeat !== null ? s.players[mySeat] : null;
  const actions: MallakUi['actions'] = [];
  let prompt = '';
  if (myTurn && p) {
    switch (s.phase) {
      case 'roll':
        actions.push({ type: 'roll', label: 'ارمِ النرد' });
        if (p.inJail) {
          if (p.cash >= JAIL_FINE) actions.push({ type: 'payJail', label: `ادفع ${JAIL_FINE} واطلع` });
          if (p.jailCards > 0) actions.push({ type: 'useCard', label: 'استخدم بطاقة الخروج' });
          prompt = `أنت في السجن، المحاولة ${p.jailTries + 1} من 3: ارمِ دبل، أو ادفع ${JAIL_FINE}${p.jailCards ? '، أو استخدم بطاقة الخروج' : ''}`;
        }
        break;
      case 'buy': {
        const price = MALLAK_BOARD[p.pos].price!;
        if (p.cash >= price) actions.push({ type: 'buy', label: `اشترِ بـ ${price}` });
        actions.push({ type: 'decline', label: 'اتركه للمزاد' });
        prompt = `${MALLAK_BOARD[p.pos].name} للبيع بـ ${price}، معك ${p.cash}${p.cash < price ? '، فلوسك ما تكفي (ارهن أو اتركه للمزاد)' : ': تشتري؟'}`;
        break;
      }
      case 'auction': {
        const au = s.auction!;
        const min = Math.max(MIN_BID, au.bid + MIN_BID);
        for (const n of [...new Set([min, au.bid + 50, au.bid + 100])].filter((n) => n >= min && n <= p.cash)) actions.push({ type: 'bid', label: `زايد ${n}`, amount: n });
        actions.push({ type: 'pass', label: 'انسحب' });
        prompt = `دورك في مزاد ${MALLAK_BOARD[au.square].name}: ${au.bidder === null ? 'ما أحد زايد' : `أعلى مزايدة ${au.bid} ${au.bidder === me ? 'لك' : `لـ ${names[au.bidder] ?? ''}`}`}، معك ${p.cash}`;
        break;
      }
      case 'trade':
        actions.push({ type: 'accept', label: 'اقبل العرض' }, { type: 'reject', label: 'ارفض' });
        prompt = 'تقبل العرض؟';
        break;
      case 'debt':
        if (mallakLiquid(s, me) >= s.debt!.amount) actions.push({ type: 'autoRaise', label: 'بِع وارهن تلقائياً وادفع' });
        actions.push({ type: 'bankrupt', label: 'أعلن الإفلاس' });
        break;
      case 'end':
        actions.push({ type: 'endTurn', label: 'أنهِ الدور' });
        break;
    }
  }
  const manage = myTurn && (s.phase === 'roll' || s.phase === 'end' || s.phase === 'buy' || s.phase === 'debt');
  const build = myTurn && (s.phase === 'roll' || s.phase === 'end');
  const myProps = mySeat === null ? [] : mallakOwned(s, mySeat).map((i) => ({
    square: i, name: MALLAK_BOARD[i].name, houses: s.houses[i], mortgaged: s.mortgaged[i],
    build: build && mallakCanBuild(s, mySeat, i), sell: manage && mallakCanSell(s, mySeat, i),
    mortgage: manage && mallakCanMortgage(s, mySeat, i), unmortgage: build && mallakCanUnmortgage(s, mySeat, i),
  }));
  return {
    myTurn, prompt, actions, myProps,
    canTrade: myTurn && (s.phase === 'roll' || s.phase === 'end') && s.tradesThisTurn < MAX_TRADES_PER_TURN,
    squares: MALLAK_BOARD.map((_, i) => mallakSquareInfo(s, i, names, me)),
    players: s.seats.map((x) => ({ seat: x, text: mallakPlayerSummary(s, x, names, me), cash: s.players[x]!.cash, pos: s.players[x]!.pos, bankrupt: s.players[x]!.bankrupt, inJail: s.players[x]!.inJail })),
    hereText: p ? mallakSquareInfo(s, p.pos, names, me) : '',
    tradeText: s.trade ? `${s.trade.from === me ? 'عرضك على' : `عرض ${names[s.trade.from] ?? ''} على`} ${s.trade.to === me ? 'أنت' : names[s.trade.to] ?? ''}: ${mallakOfferText(s.trade, names)}` : '',
    auctionText: s.auction ? `مزاد ${MALLAK_BOARD[s.auction.square].name}: ${s.auction.bidder === null ? 'ما أحد زايد' : `أعلى مزايدة ${s.auction.bid} ${s.auction.bidder === me ? 'لك' : `لـ ${names[s.auction.bidder] ?? ''}`}`}` : '',
    cardText: s.lastCard ? `${s.lastCard.deck === 'chance' ? 'فرصة' : 'صندوق المجلس'}: ${s.lastCard.text}` : '',
    turnText: s.phase === 'over' ? (s.winner === me ? 'فزت!' : `فاز ${names[s.winner ?? 0] ?? ''}`)
      : act === me ? 'دورك' : s.phase === 'auction' ? `مزاد، دور ${names[act ?? 0] ?? ''}` : s.phase === 'trade' ? `${names[act ?? 0] ?? ''} يفكر في العرض` : `دور ${names[s.turn] ?? ''}`,
  };
}
