import { SUITS,
  type Card, type GameMode, type Seat, type Suit, type Team,
  LAST_TRICK_BONUS, SUN_DOUBLE_THRESHOLD, cardPoints, cardStrength, createDeck, nextSeat, otherTeam, sameCard, teamOf,
} from './cards';
import { type PlayedCard, legalCards, trickWinner } from './play';
import { type DeclaredProjects, type Project, type ProjectKind, type ProjectResolution, PROJECT_NAMES, autoProjectCards, nearestProject, compareProjects, findProjects, hasBaloot, projectFromCards, projectValue, resolveProjects } from './projects';
import { type HandScore, type MatchOutcome, BALOOT_ABNAT, BALOOT_POINTS, RULES, abnatToPoints, matchOutcome, scoreHand } from './scoring';

/** آلة حالة اللعبة — تعمل في Cloud Functions، والعميل يرسل "أفعالاً" فقط. */

export type Rng = () => number;

/** waraq: بعد الشراء وقبل توزيع باقي الورق — اللي معه «ورق» يختار بس أو ورق */
export type Phase = 'bidding' | 'waraq' | 'doubling' | 'playing' | 'matchOver';

export type Bid =
  | { type: 'pass' }
  | { type: 'hokm'; suit: Suit }
  | { type: 'sun' }
  | { type: 'ashkal' }
  | { type: 'secondHokm' }
  | { type: 'qablak' }
  /** بعد أن قال الجميع بس على حكمه: المشتري يؤكد الحكم (أو يحوّل صن) */
  | { type: 'confirmHokm' }
  /** خصم صاحب الحكم يدبّل قبل تأكيد الشراء: يصير الحكم لصاحبه مدبّلاً، ثم يختار المدبّل مقفل أو مفتوح */
  | { type: 'double' };

export interface Contract {
  mode: GameMode;
  trump: Suit | null;
  /** المشتري الأساسي */
  buyer: Seat;
  /** من يأخذ القبلة (في الأشكل: شريك المشتري) */
  qabaTo: Seat;
  /** أخذ الصن من غيره بـ«قبلك» (ينكتب تحت اسمه) */
  qablak?: true;
}

export interface DoublingState {
  /** 1 بدون، 2 دبل، 3 ثري، 4 فور */
  level: 1 | 2 | 3 | 4;
  gahwa: boolean;
  locked: boolean;
  doublerTeam: Team | null;
  awaitingTeam: Team | null;
  passed: Seat[];
  /** من دبّل أولاً: بعد الدبل تصبح المزايدة بينه وبين المشتري فقط */
  doubler: Seat | null;
  /** صاحب القرار الآن (بعد الدبل الأول) — null في الدبل الأول حيث يقرر أيٌّ من فريق الخصم */
  awaitingSeat: Seat | null;
  /** أعلن الدبل (أو الفور) وبقي أن يختار مقفل أو مفتوح — لا يتحرك أحد غيره حتى يختار */
  lockPending?: Seat | null;
}

export interface Discard { seat: Seat; card: Card; led: Suit; toPartner: boolean }

export interface GameState {
  phase: Phase;
  dealer: Seat;
  scores: [number, number];
  turn: Seat;
  hands: Card[][];
  qaba: Card | null;
  stock: Card[];
  bidRound: 1 | 2;
  bidsInRound: number;
  hokmBid: { seat: Seat; suit: Suit } | null;
  /** قال الجميع بس على الحكم: الدور للمشتري ليؤكد الحكم أو يحوّل صن */
  hokmConfirm?: boolean;
  /**
   * "حكم ثاني" في اللفة الأولى: يمر الدور على البقية (بس أو صن فقط)،
   * فإن قالوا كلهم بس يعود لصاحبه ليختار حكماً بغير لون القبلة.
   * remaining = عدد من بقي عليهم الدور، 0 = صاحب الثاني يختار اللون الآن.
   */
  /** confirmed: أكّد صاحب الثاني الحكم (بعد أن قال الجميع بس) ويختار اللون الآن */
  /** doubledBy: خصمٌ دبّل قبل أن يختار صاحب الثاني اللون؛ يُطبَّق الدبل لحظة اختياره */
  secondHokm: { seat: Seat; remaining: number; confirmed?: boolean; doubledBy?: Seat } | null;
  /**
   * "قبلك": عندما يقول لاعب صن، يُعطى اللاعب الذي قبله مباشرة (وقد تكلّم في نفس اللفة)
   * فرصة أخذ الصن والقبلة بدلاً منه، فيصبح هو المشتري.
   */
  /** ashkal: صاحب الشراء الحالي (caller) اشترى أشكل — إن لم يأخذه أحد بـ"قبلك" تروح القبلة لشريكه */
  sunClaim: { caller: Seat; challenger: Seat; ashkal?: boolean; qablak?: true } | null;
  contract: Contract | null;
  doubling: DoublingState;
  initialHands: Card[][];
  declared: DeclaredProjects[];
  projects: ProjectResolution | null;
  balootSeat: Seat | null;
  /** رقم الأكلة اللي انعلن فيها البلوت (مع ورقته الثانية) */
  balootTrick?: number;
  trick: PlayedCard[];
  /** آخر أكلة مكتملة ومن أكلها */
  lastTrick: { cards: PlayedCard[]; winner: Seat } | null;
  /** (علني) مين بدأ كل لفة في الصكة وبأي نوع: يقرأه الروبوت عشان يرجع لنوع شريكه */
  leads?: { seat: Seat; suit: Suit }[];
  trickNo: number;
  /**
   * ما ظهر علناً أثناء اللعب: الألوان اللي خلصت عند كل لاعب (ما تبع اللون المطلوب،
   * أو في الحكم ما قطع والقطع إجباري عليه). يستخدمها الروبوت ليلعب كما يلعب الناس.
   */
  voids?: Suit[][];
  /**
   * التهريب (علني): كل ورقة رماها لاعب من غير اللون المطلوب وبغير الحكم، بالترتيب،
   * ومعها هل كان شريكه ماسك الأكلة وقتها. يقرأها الروبوت كما يقرأها الناس.
   */
  discards?: Discard[];
  tricksWon: [number, number];
  cardAbnat: [number, number];
  lastHand: HandScore | null;
  outcome: MatchOutcome;
  /** «ورق» بعد الشراء: من بقي يُسأل (بالترتيب)، ووش يجي بعدهم (الدبل أو توزيع باقي الورق) */
  waraqAsk?: Seat[];
  waraqThen?: 'doubling' | 'deal';
  /** من أعلن «ورق» (للإعلان)، وهل يعيد التوزيع نفس الموزع (ما اشترى أحد) أو اللي بعده */
  waraqBy?: Seat;
  redealSame?: boolean;
  /** خيار المباراة (الباقة الاحترافية): إعلان المشاريع يدوي — اللي ما يعلن مشروعه قبل ورقته الأولى يروح عليه */
  manualProjects?: boolean;
  /** مقاعد المشتركين: زر «ورق» متاح لهم حتى لو مو دورهم، لين تتوزع باقي الأوراق */
  waraqFree?: Seat[];
  /**
   * القيد والقطع (خيار المباراة): اللعب حر (أي ورقة)، والغلط ينسجل هنا بدون ما أحد يدري،
   * والخصم يمسكه بـ«تسجيلة». والمشاريع تنعلن بنوعها وتنفرش أوراقها يدوي في اللفة الثانية.
   */
  qaid?: boolean;
  /** القيد الحر (خيار مع القيد والقطع): المسجّل يشوف كل الأوراق ويحدد بنفسه نوع الغلط والورقة اللي تثبته */
  freeQaid?: boolean;
  /** تحديد المشروع يدوي (مع القيد الحر والإعلان اليدوي): يحدد أوراق مشروعه بنفسه، والناقص أو الغلط ما يتنبه له إلا الخصم بـ«مشروع غلط» */
  pickProject?: boolean;
  /** القيد: الأكلات اللي راحت بالترتيب (شاشة القيد الحر) */
  tricks?: PlayedCard[][];
  /** زر «سوا» مقفل في هالمباراة (خيار المالك) */
  noSawa?: boolean;
  /** الغلطات في الصكة (سرية): مين، ووش نوعها */
  /** kaboot: وقت الغلطة كان الفريق الثاني ضامن الكبوت (الثمان أكلات بين لاعبيه) — القيد عليها كبوت */
  fouls?: { seat: Seat; kind: FoulKind; trickNo: number; kaboot?: boolean; /** القيد الحر: الأوراق اللي تثبت الغلط (كانت معه وقتها) */ proof?: Card[] }[];
  /** مشاريع القيد: النوع اللي أعلنه، وهل فرشه صح (ok) أو غلط (ok=false)، وبدون shown = ما فرشه */
  qaidProjects?: { seat: Seat; kind: ProjectKind; shown?: boolean; ok?: boolean; cards?: Card[] }[];
  /** الإعلان اليدوي: اللي جاه الدور وهو يحق له يفرش ولعب بدون ما يفرش = راح عليه مشروعه */
  qaidForfeit?: Seat[];
  /** آخر تسجيلة انحسمت فيها الصكة */
  qaidResult?: { by: Seat; target: Seat; kind: QaidKind; correct: boolean; card?: Card };
  /** القيد: النقاط قبل حساب الصكة اللي خلصت للحين (التسجيلة بعد آخر أكلة تنحسب منها) */
  qaidLate?: [number, number];
}

/** غلطات اللعب: ما طلع بالحكم، ما دق بالحكم، قاطع، تربيع بحكم مقفل */
export type FoulKind = 'noRaise' | 'noTrump' | 'revoke' | 'lockedLead';
/** أنواع التسجيلة: غلطات اللعب، ومشروع غلط، وسوا غلط */
/** none: القيد الحر، خلص الوقت وما اختار */
export type QaidKind = FoulKind | 'badProject' | 'badSawa' | 'kaboot' | 'none';
export const QAID_NAMES: Record<QaidKind, string> = {
  noRaise: 'ما طلع بالحكم', noTrump: 'ما دق بالحكم', revoke: 'قاطع', lockedLead: 'تربيع بحكم مقفل', badProject: 'مشروع غلط', badSawa: 'سوا غلط', kaboot: 'كبوت', none: 'خلص الوقت وما اختار',
};
/** الأنواع اللي تحتاج تحديد ورقة في القيد الحر */
export const FREE_QAID_KINDS: QaidKind[] = ['noTrump', 'noRaise', 'revoke', 'badProject'];
export const QAID_KINDS: QaidKind[] = ['noRaise', 'noTrump', 'revoke', 'lockedLead', 'badSawa', 'badProject'];
/** «قيد كبوت»: الفريق ضامن كل الأكلات الباقية (حتى لو الضمان مشترك بين اللاعبين) */
const isQaidKind = (k: unknown): k is QaidKind => typeof k === 'string' && (QAID_KINDS as string[]).includes(k);
export { isQaidKind };

export type Action =
  | { type: 'bid'; seat: Seat; bid: Bid }
  | { type: 'double'; seat: Seat; locked?: boolean }
  | { type: 'doublePass'; seat: Seat }
  /** بعد إعلان الدبل/الفور: اختيار مقفل أو مفتوح */
  | { type: 'doubleLock'; seat: Seat; locked: boolean }
  | { type: 'declareProject'; seat: Seat }
  | { type: 'declareBaloot'; seat: Seat }
  | { type: 'play'; seat: Seat; card: Card }
  /** سوا: كل أوراقك مضمونة تاكل، فتنلعب كلها وتنحسب الأكلات الباقية لك */
  | { type: 'sawa'; seat: Seat }
  /** «ورق»: أوراقك الخمس الأولى كلها ٧ و٨ و٩ بس — يعاد التوزيع. call=false = بس (في نافذة ما بعد الشراء) */
  | { type: 'waraq'; seat: Seat; call: boolean }
  /** القيد: أعلن نوع مشروعك (قبل ورقتك الأولى) */
  | { type: 'declareKind'; seat: Seat; kind: ProjectKind }
  /** القيد: فرش أوراق مشروعك (في اللفة الثانية) */
  | { type: 'showProject'; seat: Seat; cards?: Card[] }
  /** القيد: تسجيلة على لاعب من الفريق الثاني. sawaSeat = اللي ضغط سوا وأوراقه مكشوفة الحين (تحطه الطاولة) */
  | { type: 'qaid'; seat: Seat; target: Seat; kind: QaidKind; card?: Card; sawaSeat?: Seat | null }
  /** القيد الحر: فتح شاشة التسجيلة على لاعب (تديرها الطاولة: اللعب يوقف والوقت يمشي) */
  | { type: 'qaidOpen'; seat: Seat; target: Seat }
  /** القيد: «قيد كبوت» — فريقي ياكل كل الأكلات الباقية مهما لعب الخصم */

export class IllegalAction extends Error {}

const fail = (msg: string): never => { throw new IllegalAction(msg); };

export function shuffle(cards: Card[], rng: Rng): Card[] {
  const a = [...cards];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

const freshDoubling = (): DoublingState => ({ level: 1, gahwa: false, locked: false, doublerTeam: null, awaitingTeam: null, passed: [], doubler: null, awaitingSeat: null });

/** توزيع أولي: 3 ثم 2 لكل لاعب بدءاً من يمين الموزع، والورقة 21 هي القبلة. */
export function dealHand(dealer: Seat, scores: [number, number], rng: Rng): GameState {
  const deck = shuffle(createDeck(), rng);
  const hands: Card[][] = [[], [], [], []];
  let i = 0;
  for (const count of [3, 2]) {
    for (let n = 1; n <= 4; n++) {
      const seat = nextSeat(dealer, n);
      for (let k = 0; k < count; k++) hands[seat].push(deck[i++]);
    }
  }
  return {
    phase: 'bidding', dealer, scores, turn: nextSeat(dealer), hands, qaba: deck[20], stock: deck.slice(21),
    bidRound: 1, bidsInRound: 0, hokmBid: null, secondHokm: null, sunClaim: null, contract: null, doubling: freshDoubling(),
    initialHands: [], declared: [], projects: null, balootSeat: null,
    trick: [], lastTrick: null, trickNo: 0, tricksWon: [0, 0], cardAbnat: [0, 0], lastHand: null, outcome: { status: 'ongoing' },
  };
}

export function newMatch(rng: Rng, dealer: Seat = 0): GameState {
  return dealHand(dealer, [0, 0], rng);
}

/** الأزرار المتاحة للاعب في المزايدة. */
export function availableBids(s: GameState, seat: Seat): Bid[] {
  if (s.phase !== 'bidding' || s.turn !== seat || !s.qaba) return [];
  // "قبلك": اللاعب الذي قبل قائل الصن يقرر
  if (s.sunClaim) return seat === s.sunClaim.challenger ? [{ type: 'pass' }, { type: 'qablak' }] : [];
  // رجع الدور للمشتري بعد أن قال الجميع بس: تأكيد الحكم أو صن
  if (s.hokmConfirm) return seat === s.hokmBid?.seat ? [{ type: 'confirmHokm' }, { type: 'sun' }] : [];
  const otherSuits = (['S', 'H', 'C', 'D'] as Suit[]).filter((suit) => suit !== s.qaba!.suit);
  // صاحب "حكم ثاني" بعد أن قال الجميع بس: تأكيد الحكم أو صن، وبعد التأكيد يختار لوناً غير لون القبلة
  if (s.secondHokm?.remaining === 0) {
    return s.secondHokm.confirmed ? otherSuits.map((suit): Bid => ({ type: 'hokm', suit })) : [{ type: 'confirmHokm' }, { type: 'sun' }];
  }
  const bids: Bid[] = [{ type: 'pass' }, { type: 'sun' }];
  // أشكل: للموزع وللاعب الذي قبله فقط، في اللفتين
  const ashkal = seat === s.dealer || seat === nextSeat(s.dealer, 3);
  // بعد الحكم أو الثاني: بس أو صن، وأشكل لمن يحق له، ودبل لخصم صاحبه (وفي الثاني قبل أن يختار اللون)
  if (s.hokmBid || s.secondHokm) {
    const bidder = s.hokmBid?.seat ?? s.secondHokm!.seat;
    const canDouble = teamOf(seat) !== teamOf(bidder);
    return [...bids, ...(ashkal ? [{ type: 'ashkal' } as Bid] : []), ...(canDouble ? [{ type: 'double' } as Bid] : [])];
  }
  if (s.bidRound === 1) bids.push({ type: 'hokm', suit: s.qaba.suit });
  // اللفة الثانية (بعد أن قال الجميع بس): حكم ثاني
  else bids.push({ type: 'secondHokm' });
  if (ashkal) bids.push({ type: 'ashkal' });
  return bids;
}

/**
 * من يُسأل "قبلك" بعد from: اللاعبون الذين يسبقونه في ترتيب الكلام (بدءاً من الذي بعد الموزع)، بعكس سريان الدور.
 * لا يُسأل الموزع أبداً، ولا شريك صاحب الصن الحالي (فإن أخذها خصمٌ بـ"قبلك" صار شريك الأول يحق له).
 */
function nextQablak(s: GameState, from: Seat, holder: Seat): Seat | null {
  const pos = (x: Seat) => (x - s.dealer + 4) % 4 || 4; // الذي بعد الموزع = 1، والموزع = 4
  for (let p = pos(from) - 1; p >= 1; p--) {
    const seat = nextSeat(s.dealer, p);
    if (seat !== s.dealer && teamOf(seat) !== teamOf(holder)) return seat;
  }
  return null;
}

/** «قبلك» على الصن أو الأشكل: دائماً في اللفة الأولى، وفي الثانية بس لو ورقة الأرض إكة */
const qablakAllowed = (s: GameState) => s.bidRound === 1 || s.qaba?.rank === 'A';

const bidEquals = (a: Bid, b: Bid) => a.type === b.type && (a.type !== 'hokm' || a.suit === (b as typeof a).suit);

/**
 * بعد الشراء: إن كان الدبل ممكناً يبدأ الدبل والكل ما زال بخمس أوراق (وورقة الأرض على الطاولة)،
 * ولا تُوزّع بقية الأوراق إلا بعد انتهاء الدبل. وإلا تُوزّع مباشرة ويبدأ اللعب.
 */
function finalizeContract(s: GameState, contract: Contract, noDouble = false, skipWaraq = false): GameState {
  const buyerTeam = teamOf(contract.buyer);
  const opp = otherTeam(buyerTeam);
  // الحكم: دبل عادي، إلا بعد تأكيد الحكم الأول (noDouble): ما فيه دبل أبداً، مهما كانت النتيجة
  // (كان شرط الصن ينطبق عليه بالغلط فيطلع الدبل لو المشتري فوق المية)
  // الصن: الدبل بس لو المشتري فوق المية والخصم تحتها
  const canDouble = contract.mode === 'hokm'
    ? !noDouble
    : s.scores[buyerTeam] > SUN_DOUBLE_THRESHOLD && s.scores[opp] < SUN_DOUBLE_THRESHOLD;
  const base: GameState = { ...s, contract, turn: nextSeat(s.dealer), doubling: freshDoubling() };
  // قبل الدبل وتوزيع باقي الورق: اللي معه «ورق» (بالترتيب من بعد الموزع) يختار بس أو ورق
  // (دبّل أحد قبل التأكيد: ندخل الدبل على طول، واللي معه ورق يقدر يقوله أثناء الدبل)
  const ask = skipWaraq ? [] : waraqSeats({ ...base, phase: 'waraq' });
  if (ask.length) return { ...base, phase: 'waraq', waraqAsk: ask, waraqThen: canDouble ? 'doubling' : 'deal', turn: ask[0] };
  return afterContract(base, canDouble);
}

function afterContract(base: GameState, canDouble: boolean): GameState {
  const opp = otherTeam(teamOf(base.contract!.buyer));
  if (canDouble) return { ...base, phase: 'doubling', turn: nextSeat(base.dealer), doubling: { ...freshDoubling(), awaitingTeam: opp } };
  return dealRest({ ...base, turn: nextSeat(base.dealer) });
}

// ───── «ورق» ─────

/** أوراقه الخمس الأولى كلها ٧ و٨ و٩ (ما فيها صورة ولا عشرة ولا إكة) */
export function hasWaraq(s: GameState, seat: Seat): boolean {
  const h = s.hands[seat];
  // كل أوراقه الخمس ٧ أو ٨ أو ٩ بس (لو معه ولو ورقة وحدة صورة أو عشرة أو أكة: ما فيه ورق)
  return h.length === 5 && h.every((c) => c.rank === '7' || c.rank === '8' || c.rank === '9');
}

/** هل اشترى أحد (حكم، صن، أشكل، حكم ثاني) — قبل توزيع باقي الورق */
const purchased = (s: GameState) => !!(s.contract || s.hokmBid || s.secondHokm || s.sunClaim);

/** من يُسأل «بس أو ورق» بعد الشراء: كل من معه ورق، بالترتيب من بعد الموزع */
function waraqSeats(s: GameState): Seat[] {
  return [1, 2, 3, 4].map((n) => nextSeat(s.dealer, n)).filter((seat) => hasWaraq(s, seat));
}

/**
 * يقدر يقول «ورق» الحين؟
 *  • ما اشترى أحد: في دوره (اللفة الأولى أو الثانية) → يعاد التوزيع من نفس الموزع
 *  • اشترى أحد ولسا ما توزع باقي الورق: في أي وقت (أو لما يجي دوره في نافذة بس/ورق) → التوزيع للي بعد الموزع
 */
export function canWaraq(s: GameState, seat: Seat): boolean {
  if (!hasWaraq(s, seat) || !s.qaba && s.phase === 'bidding') return false;
  // المشترك: يقدر يقولها حتى لو مو دوره، طول ما باقي الأوراق ما توزعت
  if (s.waraqFree?.includes(seat) && (s.phase === 'waraq' || s.phase === 'doubling' || s.phase === 'bidding')) return true;
  if (s.phase === 'waraq') return s.turn === seat;
  if (s.phase === 'doubling') return true;
  if (s.phase !== 'bidding') return false;
  return purchased(s) || s.turn === seat;
}

function applyWaraq(s: GameState, seat: Seat, call: boolean): GameState {
  if (!call) {
    // بس (في نافذة ما بعد الشراء): ننتقل للي بعده، وإذا خلصوا نكمل (الدبل أو توزيع باقي الورق)
    if (s.phase !== 'waraq' || s.turn !== seat) fail('ليس دورك');
    const rest = (s.waraqAsk ?? []).filter((x) => x !== seat);
    if (rest.length) return { ...s, waraqAsk: rest, turn: rest[0] };
    const { waraqAsk: _a, waraqThen, ...base } = s;
    void _a;
    return afterContract({ ...base, phase: 'bidding' } as GameState, waraqThen === 'doubling');
  }
  if (!canWaraq(s, seat)) fail('ما تقدر تقول ورق الحين');
  // يعاد التوزيع: ما اشترى أحد → نفس الموزع، اشترى أحد → اللي بعده (الخادم يوزّع مثل «الكل قال بس»)
  return {
    ...s, phase: 'bidding', qaba: null, contract: null, hokmBid: null, hokmConfirm: false, secondHokm: null, sunClaim: null,
    waraqAsk: undefined, waraqThen: undefined, waraqBy: seat, redealSame: !purchased(s), outcome: { status: 'ongoing' },
  };
}

/**
 * توزيع تجريبي (إداري): كل لاعب من الأربعة أوراقه الخمس الأولى فيها سرا — واحد من الإكة (إكة شايب بنت)،
 * واحد من الولد (ولد عشرة تسعة)، واثنين من التسعة (تسعة ثمانية سبعة). الأوراق اللي تكبّر السرا لخمسين
 * تروح للاعبين ثانيين. كل جولة يدور ترتيبهم (n = رقم الجولة). الباقي عشوائي زي ما هو.
 */
export function rigProjectsDeal(s: GameState, n = 0): GameState {
  const all = [...s.hands.flat(), ...(s.qaba ? [s.qaba] : []), ...s.stock];
  if (all.length !== 32 || s.hands.some((h) => h.length !== 5)) return s;
  // كل سطر: السرا ثم ورقتين (فيها الأوراق اللي كانت بتكبّر سرا لاعب ثاني)
  const sets = [
    ['SA', 'SK', 'SQ', 'H10', 'C8'],
    ['H7', 'H8', 'H9', 'SJ', 'CQ'],
    ['C9', 'C10', 'CJ', 'D10', 'S7'],
    ['D7', 'D8', 'D9', 'C7', 'HK'],
  ];
  const hands: Card[][] = [[], [], [], []];
  sets.forEach((set, p) => { hands[(p + n) % 4] = set.map((id) => all.find((c) => c.suit + c.rank === id)!); });
  const used = new Set(hands.flat());
  const rest = all.filter((c) => !used.has(c));
  return { ...s, hands, qaba: rest[0], stock: rest.slice(1) };
}

/** توزيع بقية الأوراق: ورقة الأرض لصاحبها، والباقي حتى يصبح مع كل لاعب ثماني أوراق، ثم يبدأ اللعب */
function dealRest(s: GameState): GameState {
  const contract = s.contract!;
  const stock = [...s.stock];
  const hands = s.hands.map((h) => [...h]);
  hands[contract.qabaTo].push(s.qaba!);
  for (let n = 1; n <= 4; n++) {
    const seat = nextSeat(s.dealer, n);
    const count = seat === contract.qabaTo ? 2 : 3;
    hands[seat].push(...stock.splice(0, count));
  }
  return { ...s, hands, stock, initialHands: hands.map((h) => [...h]), turn: nextSeat(s.dealer), phase: 'playing' };
}

function applyBid(s: GameState, seat: Seat, bid: Bid): GameState {
  if (!availableBids(s, seat).some((b) => bidEquals(b, bid))) fail('مزايدة غير مسموحة');

  // ───── قبلك ─────
  if (s.sunClaim) {
    const { caller, challenger } = s.sunClaim;
    const holder = bid.type === 'qablak' ? challenger : caller;
    // أشكل يبقى أشكل ما دام صاحبه محتفظاً به؛ من يأخذه بـ"قبلك" يصير صناً له وتروح له ورقة الأرض
    const ashkal = !!s.sunClaim.ashkal && holder === caller;
    // يستمر "قبلك" بعكس سريان الدور على من تكلّم قبله، حتى لا يبقى أحد يحق له
    const taken = bid.type === 'qablak' || s.sunClaim.qablak ? { qablak: true as const } : {};
    const next = nextQablak(s, challenger, holder);
    if (next !== null) return { ...s, sunClaim: { caller: holder, challenger: next, ashkal, ...taken }, turn: next };
    return finalizeContract({ ...s, sunClaim: null }, { mode: 'sun', trump: null, buyer: holder, qabaTo: ashkal ? nextSeat(holder, 2) : holder, ...taken });
  }

  // ───── دبل على الحكم قبل تأكيده: الحكم لصاحبه، والدبل من هذا الخصم ─────
  if (bid.type === 'double') {
    // الحكم الثاني: اللون ما اختير بعد — ينتهي الدور على صاحبه ليختار اللون، ويُطبَّق الدبل بعده
    if (s.secondHokm) return { ...s, secondHokm: { seat: s.secondHokm.seat, remaining: 0, confirmed: true, doubledBy: seat }, turn: s.secondHokm.seat };
    const { seat: buyer, suit } = s.hokmBid!;
    const bought = finalizeContract(s, { mode: 'hokm', trump: suit, buyer, qabaTo: buyer }, false, true);
    return applyDouble(bought, seat);
  }

  // ───── تأكيد الحكم ─────
  if (s.hokmConfirm) {
    const { seat: buyer, suit } = s.hokmBid!;
    const after = { ...s, hokmConfirm: false };
    return bid.type === 'sun'
      ? finalizeContract(after, { mode: 'sun', trump: null, buyer, qabaTo: buyer })
      // الحكم الأول بعد تأكيده: ما فيه دبل — توزّع بقية الأوراق ويبدأ اللعب مباشرة
      : finalizeContract(after, { mode: 'hokm', trump: suit, buyer, qabaTo: buyer }, true);
  }

  if (bid.type === 'sun') {
    // إن تكلّم أحد قبله في هذه اللفة: يُعطى من قبله (بعكس سريان الدور) فرصة "قبلك"
    // (في اللفة الثانية: ما فيه «قبلك» لللي قالوا ولا، إلا إذا كانت ورقة الأرض إكة)
    if (!s.secondHokm && s.bidsInRound > 0 && qablakAllowed(s)) {
      const challenger = nextQablak(s, seat, seat);
      if (challenger !== null) return { ...s, sunClaim: { caller: seat, challenger }, turn: challenger };
    }
    return finalizeContract(s, { mode: 'sun', trump: null, buyer: seat, qabaTo: seat });
  }
  if (bid.type === 'ashkal') {
    // نفس قاعدة "قبلك" في الصن: من تكلّم قبله (بعكس سريان الدور) يقدر يأخذه صناً له
    if (!s.secondHokm && s.bidsInRound > 0 && qablakAllowed(s)) {
      const challenger = nextQablak(s, seat, seat);
      if (challenger !== null) return { ...s, sunClaim: { caller: seat, challenger, ashkal: true }, turn: challenger };
    }
    return finalizeContract(s, { mode: 'sun', trump: null, buyer: seat, qabaTo: nextSeat(seat, 2) });
  }

  // ───── حكم ثاني ─────
  // الحكم الثاني: اللي قالوا «ولا» قبله ما ينسألون مرة ثانية — يُسأل بس اللي بعده (لين الموزع).
  // إلا لو ورقة الأرض إكة: يكمل الدور على الباقين ويرجع حتى للي قالوا «ولا» قبله (بس أو صن أو دبل، وأشكل لمن يحق له)
  if (bid.type === 'secondHokm') {
    const remaining = s.qaba?.rank === 'A' ? 3 : 3 - s.bidsInRound;
    return { ...s, secondHokm: { seat, remaining }, turn: remaining === 0 ? seat : nextSeat(seat) };
  }
  if (s.secondHokm) {
    const owner = s.secondHokm.seat;
    if (s.secondHokm.remaining === 0 && bid.type === 'confirmHokm') return { ...s, secondHokm: { ...s.secondHokm, confirmed: true } };
    if (s.secondHokm.remaining === 0 && bid.type === 'hokm') {
      const doubledBy = s.secondHokm.doubledBy;
      const bought = finalizeContract(s, { mode: 'hokm', trump: bid.suit, buyer: owner, qabaTo: owner }, false, doubledBy != null);
      return doubledBy != null ? applyDouble(bought, doubledBy) : bought;
    }
    // بس من أحد البقية
    const remaining = s.secondHokm.remaining - 1;
    return { ...s, secondHokm: { seat: owner, remaining }, turn: remaining === 0 ? owner : nextSeat(seat) };
  }

  const next: GameState = { ...s, bidsInRound: s.bidsInRound + 1, turn: nextSeat(seat) };
  // شراء حكم: يلف الدور على الثلاثة الباقين كلهم (حتى من قال بس قبله) ليقولوا بس أو صن،
  // ثم يرجع للمشتري ليؤكد الحكم أو يحوّل صن
  if (bid.type === 'hokm') { next.hokmBid = { seat, suit: bid.suit }; next.bidsInRound = 1; }

  if (next.bidsInRound < 4) return next;
  // انتهت الجولة
  // قال الجميع بس على الحكم: يرجع الدور للمشتري ليؤكد الحكم أو يحوّل صن
  if (next.hokmBid) return { ...next, hokmConfirm: true, turn: next.hokmBid.seat };
  if (s.bidRound === 1) return { ...next, bidRound: 2, bidsInRound: 0, turn: nextSeat(s.dealer) };
  // صكة: الجميع مرّ مرتين — إعادة توزيع
  return { ...next, phase: 'bidding', qaba: null, outcome: { status: 'ongoing' } };
}

/** هل انتهت المزايدة بصكة وتحتاج إعادة توزيع؟ */
export const needsRedeal = (s: GameState) => s.phase === 'bidding' && s.qaba === null;

export function redeal(s: GameState, rng: Rng): GameState {
  // «ورق» قبل أي شراء: نفس الموزع يعيد التوزيع
  return dealHand(s.redealSame ? s.dealer : nextSeat(s.dealer), s.scores, rng);
}

/** خيارات الدبل المتاحة لهذا المقعد الآن. */
/**
 * سلسلة الدبل في الحكم:
 *   دبل (الخصم، يختار مقفل/مفتوح) → ثري ×3 (المشتري، مفتوح تلقائياً)
 *   → فور ×4 (الخصم، يختار مقفل/مفتوح) → قهوة (المشتري، مفتوح تلقائياً، تحسم اللعبة)
 * في الصن: دبل واحد فقط بلا مقفل/مفتوح.
 */
/**
 * هل على هذا اللاعب قرار في الدبل الآن؟
 * الدبل الأول: أيٌّ من فريق الخصم (ولا ينتهي إلا إذا مرّر الاثنان). بعده المزايدة بين المدبّل والمشتري فقط.
 */
export function isDoublingTurn(s: GameState, seat: Seat): boolean {
  if (s.phase !== 'doubling') return false;
  const d = s.doubling;
  if (d.lockPending != null) return false; // ننتظر اختياره مقفل أو مفتوح
  if (d.awaitingSeat != null) return d.awaitingSeat === seat; // != null: الطاولات القديمة بلا هذا الحقل
  return d.awaitingTeam === teamOf(seat) && !d.passed.includes(seat);
}

/** هل على هذا اللاعب أن يختار مقفل أو مفتوح الآن؟ */
export const isLockChoiceTurn = (s: GameState, seat: Seat) => s.phase === 'doubling' && s.doubling.lockPending === seat;

export function availableDouble(s: GameState, seat: Seat): { label: 'دبل' | 'ثري' | 'فور' | 'قهوة'; needsLockChoice: boolean } | null {
  if (!isDoublingTurn(s, seat)) return null;
  const hokm = s.contract!.mode === 'hokm';
  switch (s.doubling.level) {
    case 1: return { label: 'دبل', needsLockChoice: hokm };
    case 2: return hokm ? { label: 'ثري', needsLockChoice: false } : null;
    case 3: return { label: 'فور', needsLockChoice: true };
    case 4: return s.doubling.gahwa ? null : { label: 'قهوة', needsLockChoice: false };
  }
}

function applyDouble(s: GameState, seat: Seat, locked?: boolean): GameState {
  const option = availableDouble(s, seat);
  if (!option) fail('الدبل غير متاح');
  const d = { ...s.doubling, passed: [] as Seat[] };
  const hokm = s.contract!.mode === 'hokm';
  if (d.level === 1) {
    d.level = 2;
    d.doublerTeam = teamOf(seat);
    d.doubler = seat;
    d.locked = hokm && !!locked;
  } else if (d.level === 2) {
    d.level = 3; // ثري: مفتوح تلقائياً
    d.locked = false;
  } else if (d.level === 3) {
    d.level = 4; // فور: الخصم يختار مقفل/مفتوح من جديد
    d.locked = !!locked;
  } else {
    d.gahwa = true; // قهوة: مفتوح تلقائياً
    d.locked = false;
  }
  // بلا اختيار بعد: يُعلن الدبل الآن، ثم يختار صاحبه مقفل أو مفتوح (doubleLock)
  if (option!.needsLockChoice && locked === undefined) {
    return { ...s, doubling: { ...d, locked: false, lockPending: seat, awaitingSeat: null, awaitingTeam: null }, phase: 'doubling' };
  }
  return settleDoubling(s, d);
}

function applyDoubleLock(s: GameState, seat: Seat, locked: boolean): GameState {
  if (!isLockChoiceTurn(s, seat)) fail('ليس وقت اختيار مقفل أو مفتوح');
  const hokm = s.contract!.mode === 'hokm';
  return settleDoubling(s, { ...s.doubling, locked: hokm && locked, lockPending: null });
}

/** بعد اكتمال الدبل: من يرد عليه، أو انتهى الدبل ونوزع بقية الورق */
function settleDoubling(s: GameState, d: DoublingState): GameState {
  const hokm = s.contract!.mode === 'hokm';
  const finished = !hokm || d.gahwa;
  // التالي: المشتري يرد على الدبل والفور، والمدبّل يرد على الثري
  const buyer = s.contract!.buyer;
  d.awaitingSeat = finished ? null : d.level === 3 ? d.doubler : buyer;
  d.awaitingTeam = d.awaitingSeat === null ? null : teamOf(d.awaitingSeat);
  return finished ? dealRest({ ...s, doubling: d }) : { ...s, doubling: d, phase: 'doubling' };
}

function applyDoublePass(s: GameState, seat: Seat): GameState {
  if (!isDoublingTurn(s, seat)) fail('ليس دورك في الدبل');
  // بعد الدبل الأول: تمرير صاحب القرار ينهي الدبل
  if (s.doubling.awaitingSeat != null) {
    return dealRest({ ...s, doubling: { ...s.doubling, awaitingSeat: null, awaitingTeam: null } });
  }
  const passed = [...new Set([...s.doubling.passed, seat])];
  if (passed.length < 2) return { ...s, doubling: { ...s.doubling, passed } };
  return dealRest({ ...s, doubling: { ...s.doubling, passed, awaitingTeam: null } });
}

/** القيد مع «إعلان المشاريع يدوي»: تعلن نوع مشروعك وتفرش أوراقه بنفسك */
/** إعلان المشاريع يدوي (مع القيد أو بدونه): تختار نوع مشروعك في اللفة الأولى، وتضغط «فرش المشروع» في الثانية */
export const kindDeclare = (s: GameState) => !!s.manualProjects;

export function canDeclareProject(s: GameState, seat: Seat): boolean {
  return !kindDeclare(s) && s.phase === 'playing' && s.trickNo === 0 && s.turn === seat
    && !s.declared.some((d) => d.seat === seat)
    && findProjects(s.initialHands[seat], s.contract!.mode).length > 0;
}

/**
 * البلوت: تلقائي مع لعب الورقة الثانية منه. مع «إعلان المشاريع يدوي» يصير يدوي:
 * لعبت الأولى (الشايب أو البنت من الحكم)، وقبل ما تلعب الثانية يطلع زر «إعلان بلوت».
 * لو لعبت الثانية بدون ما تضغطه، ما ينعلن وما تنحسب نقاطه.
 */
export function canDeclareBaloot(s: GameState, seat: Seat): boolean {
  const c = s.contract;
  if (!s.manualProjects || !c || c.mode !== 'hokm' || s.phase !== 'playing' || s.balootSeat !== null || s.lastHand) return false;
  if (s.turn !== seat || s.trick.some((p) => p.seat === seat) || !hasBaloot(s.initialHands[seat], c.trump)) return false;
  const left = s.hands[seat].filter((x) => x.suit === c.trump && (x.rank === 'K' || x.rank === 'Q')).length;
  return left === 1;
}

export function lockedSeat(s: GameState): Seat | null {
  return s.doubling.locked ? s.contract!.buyer : null;
}

export function legalCardsFor(s: GameState, seat: Seat): Card[] {
  // الصكة خلصت (التسجيلة تنهيها والأوراق باقية في الأيدي): ما ينلعب شي لين الصكة الجاية
  if (s.phase !== 'playing' || s.turn !== seat || s.lastHand) return [];
  const c = s.contract!;
  return legalCards({ mode: c.mode, trump: c.trump, trick: s.trick, hand: s.hands[seat], seat, lockedSeat: lockedSeat(s), outstanding: s.hands.filter((_, i) => i !== seat).flat() });
}

/** الأوراق اللي تقدر تلعبها: مع القيد والقطع اللعب حر (أي ورقة في يدك) */
export function playableCardsFor(s: GameState, seat: Seat): Card[] {
  if (!s.qaid) return legalCardsFor(s, seat);
  return s.phase === 'playing' && s.turn === seat && !s.lastHand ? s.hands[seat] : [];
}

/** وش الغلط في هالورقة (مع القيد): null = ورقة مسموحة */
function foulOf(s: GameState, seat: Seat, card: Card): FoulKind | null {
  if (legalCardsFor(s, seat).some((c) => sameCard(c, card))) return null;
  const c = s.contract!;
  if (!s.trick.length) return 'lockedLead';
  const led = s.trick[0].card.suit;
  const hand = s.hands[seat];
  if (card.suit !== led && hand.some((x) => x.suit === led)) return 'revoke';
  if (c.mode === 'hokm' && led === c.trump) return 'noRaise';
  return 'noTrump';
}

/** الأوراق اللي تثبت الغلط: القاطع = أي ورقة معه من النوع المطلوب، وغيره = الحكم اللي كان لازم يلعب منه */
function foulProof(s: GameState, seat: Seat, foul: FoulKind): Card[] {
  if (foul === 'revoke') return s.hands[seat].filter((c) => c.suit === s.trick[0].card.suit);
  return legalCardsFor(s, seat);
}

function applyPlay(s: GameState, seat: Seat, card: Card): GameState {
  if (!playableCardsFor(s, seat).some((c) => sameCard(c, card))) fail('ورقة غير مسموحة');
  // الإعلان اليدوي: كان يحق له يفرش في دوره ولعب بدون فرش = راح عليه مشروعه
  if (canShowProject(s, seat)) s = { ...s, qaidForfeit: [...(s.qaidForfeit ?? []), seat] };
  const foul = s.qaid ? foulOf(s, seat, card) : null;
  if (foul) s = { ...s, fouls: [...(s.fouls ?? []), { seat, kind: foul, trickNo: s.trickNo, proof: foulProof(s, seat, foul) }] };
  const c = s.contract!;
  const hands = s.hands.map((h, i) => (i === seat ? h.filter((x) => !sameCard(x, card)) : h));
  const trick = [...s.trick, { seat, card }];
  // الإعلان عن المشاريع إجباري وتلقائي: يُسجَّل مع أول ورقة يلعبها صاحبه
  // (مع خيار «إعلان المشاريع يدوي» ما ينسجل شيء تلقائياً: اللاعب يعلنه بنفسه قبل ورقته)
  const declared = !s.manualProjects && s.trickNo === 0 && !s.declared.some((d) => d.seat === seat)
    && findProjects(s.initialHands[seat], c.mode).length > 0
    ? [...s.declared, { seat, projects: findProjects(s.initialHands[seat], c.mode) }]
    : s.declared;
  // البلوت تلقائي: يُعلن عندما يلعب صاحب الشايب والبنت من الحكم ثانيهما
  const isKQ = c.mode === 'hokm' && card.suit === c.trump && (card.rank === 'K' || card.rank === 'Q');
  // (مع «إعلان المشاريع يدوي» يعلنه صاحبه بالزر، وإلا يروح عليه)
  const balootSeat = !s.manualProjects && s.balootSeat === null && isKQ && hasBaloot(s.initialHands[seat], c.trump)
    && !hands[seat].some((x) => x.suit === c.trump && (x.rank === 'K' || x.rank === 'Q'))
    ? seat : s.balootSeat;
  let next: GameState = { ...s, hands, trick, declared, balootSeat, ...(s.trick.length === 0 ? { leads: [...(s.leads ?? []), { seat, suit: card.suit }] } : {}), ...(balootSeat !== s.balootSeat ? { balootTrick: s.trickNo } : {}), turn: nextSeat(seat), voids: noteVoids(s, seat, card), discards: noteDiscard(s, seat, card) };
  if (trick.length < 4) return next;

  const winner = trickWinner(trick, c.mode, c.trump);
  const team = teamOf(winner);
  const tricksWon: [number, number] = [...s.tricksWon];
  const cardAbnat: [number, number] = [...s.cardAbnat];
  tricksWon[team]++;
  cardAbnat[team] += trick.reduce((sum, p) => sum + cardPoints(p.card, c.mode, c.trump), 0);
  if (s.trickNo === 7) cardAbnat[team] += LAST_TRICK_BONUS;

  next = { ...next, trick: [], ...(s.qaid ? { tricks: [...(s.tricks ?? []), trick] } : {}), lastTrick: { cards: trick, winner }, trickNo: s.trickNo + 1, tricksWon, cardAbnat, turn: winner };
  // القيد: المشاريع تنحسب بعد ما تنفرش في اللفة الثانية (المفروش صح بس)
  if (s.trickNo === (kindDeclare(s) ? 1 : 0)) next.projects = resolveProjects(next.declared, nextSeat(s.dealer), c.mode);
  if (next.trickNo < 8) return next;
  return finishHand(next);
}

/** ما تكشفه الورقة الملعوبة علناً: لم يتبع اللون (خلص عنده)، أو في الحكم لم يقطع والقطع إجباري (خلص حكمه) */
function noteVoids(s: GameState, seat: Seat, card: Card): Suit[][] | undefined {
  if (!s.trick.length) return s.voids;
  const led = s.trick[0].card.suit;
  if (card.suit === led) return s.voids;
  const c = s.contract!;
  const add: Suit[] = [led];
  const opponentWinning = teamOf(trickWinner(s.trick, c.mode, c.trump)) !== teamOf(seat);
  const tableHasTrump = s.trick.some((p) => c.mode === 'hokm' && p.card.suit === c.trump);
  if (c.mode === 'hokm' && card.suit !== c.trump && opponentWinning && !tableHasTrump) add.push(c.trump!);
  const voids = (s.voids ?? [[], [], [], []]).map((v) => [...v]);
  for (const suit of add) if (!voids[seat].includes(suit)) voids[seat].push(suit);
  return voids;
}

/** تهريب: ورقة من غير اللون المطلوب وبغير الحكم */
function noteDiscard(s: GameState, seat: Seat, card: Card): Discard[] | undefined {
  if (!s.trick.length) return s.discards;
  const c = s.contract!;
  const led = s.trick[0].card.suit;
  if (card.suit === led || (c.mode === 'hokm' && card.suit === c.trump)) return s.discards;
  const toPartner = teamOf(trickWinner(s.trick, c.mode, c.trump)) === teamOf(seat);
  return [...(s.discards ?? []), { seat, card, led, toPartner }];
}

function finishHand(s: GameState): GameState {
  const c = s.contract!;
  const result = scoreHand({
    mode: c.mode,
    buyerTeam: teamOf(c.buyer),
    cardAbnat: s.cardAbnat,
    tricksWon: s.tricksWon,
    projectAbnat: s.projects?.abnat ?? [0, 0],
    balootTeam: s.balootSeat === null ? null : teamOf(s.balootSeat),
    multiplier: s.doubling.level,
    gahwa: s.doubling.gahwa,
    doublerTeam: s.doubling.doublerTeam,
  });
  const scores: [number, number] = [s.scores[0] + result.points[0], s.scores[1] + result.points[1]];
  const outcome = matchOutcome(scores, result.gahwaWinner);
  // القيد والقطع: بعد آخر أكلة تبقى التسجيلة متاحة (عشر ثواني في الطاولة) — نحفظ النقاط قبل الصكة عشان تنحسب من جديد
  return { ...s, scores, lastHand: result, outcome, phase: outcome.status === 'won' ? 'matchOver' : s.phase, ...(s.qaid ? { qaidLate: [...s.scores] as [number, number] } : {}) };
}

/** هل انتهت الصكة وتنتظر توزيع الصكة التالية؟ */
export const handOver = (s: GameState) => s.lastHand !== null && s.trickNo === 8;

/** الصكة التالية (أو الجولة الفاصلة عند التعادل). */
export function nextHand(s: GameState, rng: Rng): GameState {
  if (!handOver(s) || s.phase === 'matchOver') fail('لا يمكن بدء صكة جديدة الآن');
  return dealHand(nextSeat(s.dealer), s.scores, rng);
}

export function applyAction(s: GameState, a: Action): GameState {
  // التسجيلة بعد آخر أكلة تنقبل حتى لو الصكة خلّصت المباراة (تنحسب من جديد)
  if (s.phase === 'matchOver' && !(a.type === 'qaid' && s.qaidLate)) fail('انتهت المباراة');
  switch (a.type) {
    case 'bid': return applyBid(s, a.seat, a.bid);
    case 'double': return applyDouble(s, a.seat, a.locked);
    case 'doubleLock': return applyDoubleLock(s, a.seat, a.locked);
    case 'doublePass': return applyDoublePass(s, a.seat);
    case 'declareProject': {
      if (!canDeclareProject(s, a.seat)) fail('لا يوجد مشروع');
      const projects = findProjects(s.initialHands[a.seat], s.contract!.mode);
      return { ...s, declared: [...s.declared, { seat: a.seat, projects }] };
    }
    case 'declareBaloot':
      if (!canDeclareBaloot(s, a.seat)) fail('لا يوجد بلوت');
      return { ...s, balootSeat: a.seat, balootTrick: s.trickNo };
    case 'play': return applyPlay(s, a.seat, a.card);
    case 'sawa': return applySawa(s, a.seat);
    case 'waraq': return applyWaraq(s, a.seat, a.call);
    case 'declareKind': return applyDeclareKind(s, a.seat, a.kind);
    case 'showProject': return applyShowProject(s, a.seat, a.cards ?? []);
    case 'qaid': return applyQaid(s, a.seat, a.target, a.kind, a.sawaSeat ?? null, a.card);
    case 'qaidOpen':
      if (!qaidTargets(s, a.seat).includes(a.target)) fail('ما تقدر تسجّل الحين');
      return s;
  }
}

// ───── القيد والقطع ─────

/** القيد: أنواع المشاريع اللي تقدر تعلنها الحين (اللفة الأولى قبل ما تلعب ورقتك) */
export function declarableKinds(s: GameState, seat: Seat): ProjectKind[] {
  if (!kindDeclare(s) || s.phase !== 'playing' || s.trickNo !== 0 || s.lastHand || s.turn !== seat || s.trick.some((p) => p.seat === seat)) return [];
  const kinds: ProjectKind[] = ['sira', 'fifty', 'hundred'];
  if (s.contract?.mode === 'sun') kinds.push('fourHundred');
  // كل نوع يتعلن بعدد اللي في يده منه (ومرة وحدة لو ما عنده منه)، عشان التكرار ما يضاعف النقاط
  return kinds.filter((k) => declaredCount(s, seat, k) < Math.max(1, realCount(s, seat, k)));
}

/** كم مشروع من هالنوع فعلاً في يد اللاعب الأصلية */
const realCount = (s: GameState, seat: Seat, kind: ProjectKind) =>
  findProjects(s.initialHands[seat], s.contract!.mode).filter((x) => x.kind === kind).length;
const declaredCount = (s: GameState, seat: Seat, kind: ProjectKind) =>
  (s.qaidProjects ?? []).filter((p) => p.seat === seat && p.kind === kind).length;

function applyDeclareKind(s: GameState, seat: Seat, kind: ProjectKind): GameState {
  if (!declarableKinds(s, seat).includes(kind)) fail(declaredCount(s, seat, kind) ? 'أعلنت هالمشروع' : 'ما تقدر تعلن مشروع الحين');
  return { ...s, qaidProjects: [...(s.qaidProjects ?? []), { seat, kind }] };
}

/**
 * القيد مع الإعلان اليدوي: الفريق صاحب المشروع الأقوى (من المشاريع المعلنة). الأقوى بالنوع،
 * وعند تساوي النوع بأعلى ورقة في المشروع، وعند التساوي التام الأسبق في اللعب.
 * المقارنة بأوراقه الفعلية، والمشروع الغلط (أعلن نوع ما عنده) ما يدخل في المقارنة.
 */
export function qaidWinningTeam(s: GameState): Team | null {
  const mode = s.contract?.mode ?? 'hokm';
  const first = nextSeat(s.dealer);
  const order = (x: Seat) => [0, 1, 2, 3].findIndex((n) => nextSeat(first, n) === x);
  let best: { seat: Seat; p: Project } | null = null;
  for (const d of s.qaidProjects ?? []) {
    // أقوى مشروع عنده من النوع اللي أعلنه: لو معه سرتين (وحدة من البنت ووحدة من الشايب) تنقارن اللي من الشايب.
    // (كانت تاخذ أول وحدة تلقاها، فتطلع سرا البنت وتتعادل مع سرا الخصم، فيفوز الأسبق في اللعب غلط)
    const mine = findProjects(s.initialHands[d.seat], mode).filter((x) => x.kind === d.kind).sort((a, b) => compareProjects(b, a));
    // المشروع الغلط (أعلن شي ما عنده) ما يدخل في المقارنة. ومع التحديد اليدوي ينحسب مثل ما أعلنه
    const p = s.pickProject ? claimedProject(s, d) : mine[0];
    if (!p) continue;
    const cmp = best ? compareProjects(p, best.p) : 1;
    if (cmp > 0 || (cmp === 0 && best && order(d.seat) < order(best.seat))) best = { seat: d.seat, p };
  }
  return best ? teamOf(best.seat) : null;
}

/** الإعلان اليدوي: أقوى مشروع عند اللاعب من النوع اللي أعلنه (بأوراقه الفعلية). أعلن شي ما عنده = null */
function realQaidProject(s: GameState, d: { seat: Seat; kind: ProjectKind }): Project | null {
  const mine = findProjects(s.initialHands[d.seat], s.contract?.mode ?? 'hokm').filter((x) => x.kind === d.kind).sort((a, b) => compareProjects(b, a));
  return mine[0] ?? null;
}
/**
 * تحديد المشروع يدوي: المشروع مثل ما يشوفه الكل. المفروش بأوراقه (ولو ناقص: أقرب مشروع له)، واللي ما انفرش مثل ما أعلنه،
 * ولو ما هو معه فهو أضعف مشروع من نوعه.
 */
function claimedProject(s: GameState, d: { seat: Seat; kind: ProjectKind; shown?: boolean; cards?: Card[] }): Project {
  const mode = s.contract?.mode ?? 'hokm';
  if (d.shown && d.cards) return projectFromCards(d.cards, mode) ?? nearestProject(d.cards, d.kind, mode).project;
  return realQaidProject(s, d) ?? { kind: d.kind, cards: d.kind === 'hundred' ? SUITS.map((suit) => ({ suit, rank: '10' })) : [], topRank: d.kind === 'hundred' ? '10' : '7' };
}
function qaidProject(s: GameState, d: { seat: Seat; kind: ProjectKind }): Project {
  if (s.pickProject) return claimedProject(s, d);
  return realQaidProject(s, d) ?? { kind: d.kind, cards: [], topRank: '7' };
}

/**
 * الإعلان اليدوي: أقوى مشروع حي على الطاولة (والتساوي للأسبق في اللعب)، مع مشروعك أنت.
 * الحي: مفروش صح، أو معلن لسا ما راح على صاحبه وهو فعلاً معه (المشروع الغلط ما يدخل في المقارنة).
 * المقارنة بين الفريقين: الفريق صاحب أقوى مشروع تنحسب كل مشاريعه (حتى الأضعف من مشروع الخصم).
 */
function qaidBest(s: GameState, d: { seat: Seat; kind: ProjectKind }): { seat: Seat; shown: boolean } {
  const first = nextSeat(s.dealer);
  const order = (x: Seat) => [0, 1, 2, 3].findIndex((n) => nextSeat(first, n) === x);
  let best = { seat: d.seat, shown: false, p: qaidProject(s, d) };
  for (const o of s.qaidProjects ?? []) {
    const live = o.shown ? o.ok === true || !!s.pickProject : !(s.qaidForfeit ?? []).includes(o.seat);
    if (!live) continue;
    const theirs = s.pickProject ? claimedProject(s, o) : realQaidProject(s, o);
    if (!theirs) continue;
    const cmp = compareProjects(theirs, best.p);
    if (cmp > 0 || (cmp === 0 && order(o.seat) < order(best.seat))) best = { seat: o.seat, shown: !!o.shown, p: theirs };
  }
  return { seat: best.seat, shown: best.shown };
}

/**
 * الإعلان اليدوي: مشروعه ممنوع يتفرش الحين لأن أقوى مشروع حي عند الخصم.
 * مثال: معك سرا وشريكك معه خمسين، والخصم معه خمسين وشريكك أسبق منه: فريقك هو الأقوى، فتفرش سراك في دورك
 * (حتى لو جاك الدور قبل ما يفرش شريكك).
 */
function qaidBlocked(s: GameState, d: { seat: Seat; kind: ProjectKind }): boolean {
  return teamOf(qaidBest(s, d).seat) !== teamOf(d.seat);
}

/**
 * الإعلان اليدوي: يفرش في دوره قبل ما يلعب ورقته، في اللفة الثانية (أو الثالثة)، لو ما عند الخصم مشروع أقوى منه
 * لسا ممكن ينفرش. مثال: الأول والثاني والثالث عندهم مشاريع والثاني أقواهم: الأول ما يفرش في الثانية.
 * لو الثاني جاه دوره وما فرش راح عليه، ويحق للثالث يفرش في نفس اللفة (إلا لو الرابع بعده عنده أقوى)،
 * والأول يفرش في اللفة الثالثة.
 */
export function canShowProject(s: GameState, seat: Seat): boolean {
  if (!kindDeclare(s) || s.phase !== 'playing' || s.lastHand || !s.contract || s.turn !== seat) return false;
  if (s.trickNo !== 1 && s.trickNo !== 2) return false;
  if (s.trick.some((p) => p.seat === seat) || (s.qaidForfeit ?? []).includes(seat)) return false;
  const pending = (s.qaidProjects ?? []).find((p) => p.seat === seat && !p.shown);
  if (!pending) return false;
  // تحديد المشروع يدوي: الزر يطلع له حتى لو ما هو معه (الخصم هو اللي يمسك الغلط)
  if (s.pickProject) return !qaidBlocked(s, pending);
  // اللي أعلن مشروع ما هو معه: ما يطلع له زر الفرش
  const used = (s.qaidProjects ?? []).filter((p) => p.seat === seat && p.shown).flatMap((p) => p.cards ?? []);
  if (autoProjectCards(s.initialHands[seat], pending.kind, s.contract.mode, used) === null) return false;
  return !qaidBlocked(s, pending);
}

/** مين يحق له يفرش (للإعلانات): فريق أي مشروع معلن لسا ممكن ينفرش وما عند الخصم أقوى منه */
export function qaidSpreadTeam(s: GameState): Team | null {
  if (s.trickNo !== 1 && s.trickNo !== 2) return null;
  const p = (s.qaidProjects ?? []).find((x) => !x.shown && !(s.qaidForfeit ?? []).includes(x.seat) && !qaidBlocked(s, x));
  return p ? teamOf(p.seat) : null;
}

/** مشروع معلن انلغى (ما ينفرش): راح على صاحبه، أو فرش الخصم أقوى منه، أو فات وقت الفرش */
export function qaidCancelled(s: GameState, p: { seat: Seat; kind?: ProjectKind; shown?: boolean }): boolean {
  if (p.shown || s.trickNo < 1) return false;
  if ((s.qaidForfeit ?? []).includes(p.seat) || s.trickNo >= 3) return true;
  const d = { seat: p.seat, kind: p.kind ?? (s.qaidProjects ?? []).find((x) => x.seat === p.seat)?.kind ?? 'sira' };
  // فرش الخصم مشروع أقوى من كل مشاريع فريقك
  const best = qaidBest(s, d);
  if (best.shown && teamOf(best.seat) !== teamOf(p.seat)) return true;
  // اللفة الثالثة: دوره راح وهو ممنوع (خصمه أقوى)، أو ممنوع وما بقى له فرصة
  if (s.trickNo === 2 && (qaidBlocked(s, d) || s.trick.some((x) => x.seat === p.seat))) return true;
  return false;
}

function applyShowProject(s: GameState, seat: Seat, picked: Card[]): GameState {
  if (!canShowProject(s, seat)) fail('ما عندك مشروع تفرشه');
  const pending = (s.qaidProjects ?? []).filter((p) => p.seat === seat && !p.shown);
  const mode = s.contract!.mode;
  // الفرش تلقائي: أوراق المشروع اللي أعلنه تنفرش لحالها (أعلن سرا ومعه خمسين = ينفرش سرا من الأكبر وينحسب سرا).
  // ما معه اللي أعلنه = مشروع غلط (بدون أوراق)
  const usedCards = (s.qaidProjects ?? []).filter((p) => p.seat === seat && p.shown).flatMap((p) => p.cards ?? []);
  // أوراق انفرشت قبل ما تنفرش مرة ثانية (كان الروبوت يفرش نفس السرا مرتين): نتجاهل المختار وناخذ التلقائي
  const reused = picked.some((c) => usedCards.some((u) => sameCard(u, c)));
  if (s.pickProject) return showPicked(s, seat, picked, usedCards);
  const cards = picked.length && !reused ? picked : autoProjectCards(s.initialHands[seat], pending[0].kind, mode, usedCards) ?? [];
  const inHand = cards.length > 0 && cards.every((c) => s.initialHands[seat].some((x) => sameCard(x, c)))
    && new Set(cards.map((c) => c.rank + c.suit)).size === cards.length;
  const got = inHand ? projectFromCards(cards, mode) : null;
  // أوراقه تطابق واحد من المشاريع اللي أعلنها؟ وإلا ينحسب أول مشروع معلن «مفروش غلط»
  const match = got ? pending.find((p) => p.kind === got.kind) : undefined;
  const target = match ?? pending[0];
  // الأوراق اللي فرشها تنكشف قدام الكل (صح أو غلط — الخصم هو اللي يمسك الغلط)
  const qaidProjects = (s.qaidProjects ?? []).map((p) => (p === target ? { ...p, shown: true, ok: !!match, cards } : p));
  if (!match) return { ...s, qaidProjects };
  const prev = s.declared.find((d) => d.seat === seat);
  const declared = prev
    ? s.declared.map((d) => (d.seat === seat ? { seat, projects: [...d.projects, got!] } : d))
    : [...s.declared, { seat, projects: [got as Project] }];
  // فرش في اللفة الثالثة (فريق المشروع الأقوى ما فرش): المشاريع تنحسب من جديد بعد ما انحسمت اللفة الثانية
  if (s.trickNo >= 2) return { ...s, qaidProjects, declared, projects: resolveProjects(declared, nextSeat(s.dealer), s.contract!.mode) };
  return { ...s, qaidProjects, declared };
}

/** تحديد المشروع يدوي: ينفرش اللي حدده مثل ما هو. الناقص أو الغلط ينحسب له، إلا لو سجّل عليه الخصم «مشروع غلط» */
function showPicked(s: GameState, seat: Seat, cards: Card[], used: Card[]): GameState {
  const mode = s.contract!.mode;
  const pending = (s.qaidProjects ?? []).filter((p) => p.seat === seat && !p.shown);
  if (!cards.length || new Set(cards.map((c) => c.rank + c.suit)).size !== cards.length || used.some((u) => cards.some((c) => sameCard(u, c)))
    || !cards.every((c) => s.initialHands[seat].some((x) => sameCard(x, c)))) fail('حدد أوراق مشروعك');
  const got = projectFromCards(cards, mode);
  const match = got ? pending.find((p) => p.kind === got.kind) : undefined;
  // معه أكثر من مشروع معلن: اللي فرشه هو الأقرب لأوراقه
  const target = match ?? [...pending].sort((a, b) => nearestProject(cards, a.kind, mode).off - nearestProject(cards, b.kind, mode).off)[0];
  const project: Project = match ? got! : { ...nearestProject(cards, target.kind, mode).project, kind: target.kind };
  const qaidProjects = (s.qaidProjects ?? []).map((p) => (p === target ? { ...p, shown: true, ok: !!match, cards } : p));
  const declared = s.declared.some((d) => d.seat === seat)
    ? s.declared.map((d) => (d.seat === seat ? { seat, projects: [...d.projects, project] } : d))
    : [...s.declared, { seat, projects: [project] }];
  return { ...s, qaidProjects, declared, ...(s.trickNo >= 2 ? { projects: resolveProjects(declared, nextSeat(s.dealer), mode) } : {}) };
}

/** القيد: تقدر تسجّل (الصكة شغالة بعد الشراء)، وعلى مين */
export function qaidTargets(s: GameState, seat: Seat): Seat[] {
  // بعد آخر أكلة: التسجيلة متاحة لين تبدأ الصكة اللي بعدها (مرة وحدة)
  const late = !!s.lastHand && !!s.qaidLate && !s.qaidResult;
  if (!s.qaid || (s.phase !== 'playing' && !(late && s.phase === 'matchOver')) || (s.lastHand && !late)) return [];
  return ([0, 1, 2, 3] as Seat[]).filter((x) => teamOf(x) !== teamOf(seat));
}

/** هل التسجيلة صحيحة؟ */
export function qaidCorrect(s: GameState, target: Seat, kind: QaidKind, sawaSeat: Seat | null, card?: Card): boolean {
  if (kind === 'badSawa') return sawaSeat === target && !canSawa(s, target);
  // مشروع غلط: فرش أوراق ما تطابق المشروع اللي أعلنه (اللي ما فرش أصلاً يروح عليه مشروعه بس)
  if (kind === 'badProject') return (s.qaidProjects ?? []).some((p) => p.seat === target && p.ok === false
    // تحديد المشروع يدوي: ولازم يحدد الورقة الناقصة (أو الزايدة)
    && (!s.pickProject || (!!card && nearestProject(p.cards ?? [], p.kind, s.contract!.mode).proof.some((c) => sameCard(c, card)))));
  // القيد الحر: لازم النوع صح والورقة كانت معه وقت الغلط (أي ورقة تثبته)
  const needCard = !!s.freeQaid && FREE_QAID_KINDS.includes(kind);
  return (s.fouls ?? []).some((f) => f.seat === target && f.kind === kind && (!needCard || (!!card && (f.proof ?? []).some((c) => sameCard(c, card)))));
}

/**
 * التسجيلة: تنتهي الصكة على طول. صحيحة = القيد لفريق المسجّل، غلط = القيد على المسجّل (للفريق الثاني).
 * القيد: نقاط الجولة كاملة (حكم ١٦، صن ٢٦) مضروبة في الدبل، ومعها مشاريع الفريق اللي ياخذ القيد بس
 * (اللي أعلنها). مشاريع الفريق الثاني ما تنحسب لأحد — حتى لو كان هو المشتري.
 */
function applyQaid(s: GameState, seat: Seat, target: Seat, kind: QaidKind, sawaSeat: Seat | null, card?: Card): GameState {
  if (!qaidTargets(s, seat).includes(target)) fail('ما تقدر تسجّل الحين');
  if (kind === 'badSawa' && s.noSawa) fail('سوا مقفل');
  const correct = qaidCorrect(s, target, kind, sawaSeat, card);
  // القيد العادي: ما يحدد ورقة بنفسه، فالورقة اللي تثبت الغلط تطلع في بطاقة النتيجة (لو التسجيلة صحيحة)
  if (!s.freeQaid) card = correct ? (s.fouls ?? []).find((f) => f.seat === target && f.kind === kind)?.proof?.[0] : undefined;
  const winner: Team = correct ? teamOf(seat) : teamOf(target);
  const c = s.contract!;
  const resolved = resolveProjects(s.declared, nextSeat(s.dealer), c.mode);
  const projectPoints = abnatToPoints(teamProjectAbnat(s, winner)) + (c.mode === 'hokm' && s.balootSeat !== null && teamOf(s.balootSeat) === winner ? BALOOT_POINTS : 0);
  const base = c.mode === 'sun' ? 26 : 16;
  const points: [number, number] = [0, 0];
  points[winner] = base * s.doubling.level + projectPoints;
  const credited: [number, number] = [0, 0];
  credited[winner] = projectPoints;
  const lastHand: HandScore = {
    points, cardAbnat: [...s.cardAbnat], projectPoints: credited,
    buyerFailed: winner !== teamOf(c.buyer), kaboot: null, gahwaWinner: s.doubling.gahwa ? winner : null,
  };
  // تسجيلة بعد آخر أكلة: نتيجة الصكة تنحسب من جديد بدل اللي انحسبت
  const base0 = s.qaidLate ?? s.scores;
  const scores: [number, number] = [base0[0] + points[0], base0[1] + points[1]];
  const outcome = matchOutcome(scores, lastHand.gahwaWinner);
  return {
    ...s, scores, lastHand, outcome, trick: [], trickNo: 8, projects: resolved, qaidLate: undefined,
    qaidResult: { by: seat, target, kind, correct, ...(card ? { card } : {}) },
    phase: outcome.status === 'won' ? 'matchOver' : 'playing',
  };
}

/**
 * مشاريع الفريق اللي أعلنها: المفروشة صح، أو (قبل وقت الفرش) المعلنة وهي فعلاً في يده.
 * بدون إعلان يدوي: المشاريع التلقائية المسجلة.
 */
const teamProjectAbnat = (s: GameState, team: Team) => teamProjectKinds(s, team).reduce((a, k) => a + projectValue(k, s.contract!.mode), 0);

function teamProjectKinds(s: GameState, team: Team): ProjectKind[] {
  const kinds: ProjectKind[] = [];
  for (const d of s.declared) if (teamOf(d.seat) === team) kinds.push(...d.projects.map((p) => p.kind));
  if (kindDeclare(s) && s.trickNo <= 1) {
    // كل إعلان يقابله مشروع حقيقي مختلف: ما يُحتسب من نوع أكثر من اللي في اليد
    const credited = new Map<string, number>();
    for (const p of s.qaidProjects ?? []) {
      if (p.shown || teamOf(p.seat) !== team) continue;
      const key = `${p.seat}:${p.kind}`;
      const n = credited.get(key) ?? 0;
      if (n >= realCount(s, p.seat, p.kind)) continue;
      credited.set(key, n + 1);
      kinds.push(p.kind);
    }
  }
  return kinds;
}

/** شاشة النقاط بين الجولتين: نقاط كل فريق ومشاريعه وأبناط أكلاته والمجموع */
export interface RoundResult {
  points: [number, number];
  projects: [RoundProject[], RoundProject[]];
  cards: [number, number];
  total: [number, number];
}
export interface RoundProject { name: string; abnat: number }

/**
 * الأبناط كما تنعد على الأرض: الصن من ١٣٠ ومشاريعه بقيمتها قبل المضاعفة (سرا ٢٠)، عشان تنجمع مع بعض صح.
 * المشاريع الملغية ما تنكتب. والتسجيلة: أبناط الجولة كاملة ومشاريعه للي أخذ القيد، والثاني صفر.
 */
export function roundResult(s: GameState): RoundResult | null {
  const r = s.lastHand, c = s.contract;
  if (!r || !c) return null;
  const q = s.qaidResult;
  const winner: Team | null = q ? (q.correct ? teamOf(q.by) : teamOf(q.target)) : null;
  const scale = c.mode === 'sun' ? 2 : 1;
  const side = (team: Team) => {
    const own = winner === null ? s.projects?.winningTeam === team : winner === team;
    const kinds = !own ? [] : winner === null ? s.declared.filter((d) => teamOf(d.seat) === team).flatMap((d) => d.projects.map((p) => p.kind)) : teamProjectKinds(s, team);
    const projects: RoundProject[] = kinds.map((k) => ({ name: PROJECT_NAMES[k], abnat: projectValue(k, c.mode) / scale }));
    if (c.mode === 'hokm' && s.balootSeat !== null && teamOf(s.balootSeat) === team && (winner === null || winner === team)) projects.push({ name: 'بلوت', abnat: BALOOT_ABNAT });
    const cards = winner === null ? s.cardAbnat[team] : winner === team ? (c.mode === 'sun' ? 130 : 162) : 0;
    return { projects, cards, total: cards + projects.reduce((a, p) => a + p.abnat, 0) };
  };
  const a = side(0), b = side(1);
  return { points: r.points, projects: [a.projects, b.projects], cards: [a.cards, b.cards], total: [a.total, b.total] };
}

/** زر سوا: مع القيد يطلع كل ما بديت الأكلة (والغلط يمسكه الخصم)، وبدونه لو سوا مضمونة */
/** «سوا» ما يطلع إلا في آخر ثلاث أوراق كحد أقصى (في كل الحالات) */
export const SAWA_MAX_CARDS = 3;

export function sawaAvailable(s: GameState, seat: Seat): boolean {
  if (s.noSawa) return false;
  if (!s.qaid) return canSawa(s, seat);
  return s.phase === 'playing' && s.turn === seat && s.trick.length === 0 && !!s.contract && s.hands[seat].length >= 2 && s.hands[seat].length <= SAWA_MAX_CARDS && !s.lastHand;
}

/**
 * سوا: دورك تبدأ الأكلة، وكل أوراقك (أنت بس، بدون شريكك) مضمونة تاكل مهما لعب الباقين:
 *  • كل ورقة معك أعلى من كل أوراق الباقين من نفس النوع (حكم أو صن).
 *  • في الحكم ومعك أوراق غير حكم: ما يبقى حكم عند أحد بعد ما تلعب حكمك (كل واحد مجبور يتبع الحكم لما تلعبه)،
 *    فما أحد يقدر يقطع أوراقك الثانية.
 */
export function canSawa(s: GameState, seat: Seat): boolean {
  if (s.phase !== 'playing' || s.turn !== seat || s.trick.length > 0 || !s.contract || s.lastHand) return false;
  const mine = s.hands[seat];
  if (mine.length < 2 || mine.length > SAWA_MAX_CARDS) return false;
  const mode = s.contract.mode;
  const trump = mode === 'hokm' ? s.contract.trump ?? null : null;
  const str = (c: Card) => cardStrength(c, mode, trump);
  const others = ([0, 1, 2, 3] as Seat[]).filter((x) => x !== seat).map((x) => s.hands[x]);
  for (const k of mine) for (const h of others) for (const o of h) if (o.suit === k.suit && str(o) > str(k)) return false;
  if (trump && mine.some((k) => k.suit !== trump)) {
    const myTrumps = mine.filter((k) => k.suit === trump).length;
    for (const h of others) if (h.filter((o) => o.suit === trump).length > myTrumps) return false;
  }
  return true;
}

/** سوا: تنلعب الأكلات الباقية كلها (أنت تبدأ كل أكلة بحكمك أول، والباقين أي ورقة مسموحة) وتنتهي الصكة */
function applySawa(s: GameState, seat: Seat): GameState {
  if (!sawaAvailable(s, seat)) fail('سوا غير ممكن');
  // القيد: سوا غلط وما أحد سجّلها خلال الكشف — تمشي، والأكلات الباقية كلها لفريقه
  if (!canSawa(s, seat)) return awardRest(s, seat);
  const trump = s.contract!.mode === 'hokm' ? s.contract!.trump ?? null : null;
  let cur = s;
  for (let guard = 0; guard < 40 && cur.phase === 'playing' && cur.lastHand === null; guard++) {
    const p = cur.turn;
    let card: Card;
    if (p === seat && cur.trick.length === 0) {
      const hand = cur.hands[seat];
      card = hand.find((c) => c.suit === trump) ?? hand[0];
    } else {
      card = legalCardsFor(cur, p)[0];
    }
    cur = applyPlay(cur, p, card);
  }
  return cur;
}

/** باقي الأكلات كلها لفريق اللاعب (سوا غلط ما انمسكت) */
function awardRest(s: GameState, seat: Seat): GameState {
  const c = s.contract!;
  const team = teamOf(seat);
  const left = s.hands.flat().concat(s.trick.map((p) => p.card));
  const tricksWon: [number, number] = [...s.tricksWon];
  const cardAbnat: [number, number] = [...s.cardAbnat];
  tricksWon[team] += 8 - s.trickNo;
  cardAbnat[team] += left.reduce((sum, x) => sum + cardPoints(x, c.mode, c.trump), 0) + LAST_TRICK_BONUS;
  let next: GameState = { ...s, hands: [[], [], [], []], trick: [], trickNo: 8, tricksWon, cardAbnat };
  if (s.trickNo <= (kindDeclare(s) ? 1 : 0)) next = { ...next, projects: resolveProjects(next.declared, nextSeat(s.dealer), c.mode) };
  return finishHand(next);
}

// ───── قيد الكبوت ─────

/**
 * هل الفريق ضامن كل الأكلات الباقية مهما لعب الخصم؟ (الأوراق مكشوفة للحساب، واللعب بالقوانين)
 * الفريق يختار أحسن ورقة (والشريكين يتعاونون: مثلاً يروح لزميله اللي معه سوا على الباقي)،
 * والخصم يجرب كل ورقة مسموحة له. الورقة المعلّقة (مثل عشرة وحيدة عند الخصم) تنجبر تنزل.
 */
const SUIT_IDS = ['S', 'H', 'C', 'D'];
const RANK_IDS = ['A', 'K', 'Q', 'J', '10', '9', '8', '7'];
export function kabootGuaranteed(s: GameState, team: Team, budget = 2_000_000): boolean {
  const c = s.contract!;
  const memo = new Map<string, boolean>();
  let nodes = 0;
  // رقم لكل ورقة (للمفتاح السريع)
  const id = (x: Card) => SUIT_IDS.indexOf(x.suit) * 8 + RANK_IDS.indexOf(x.rank);
  const str = (x: Card) => cardStrength(x, c.mode, c.trump);
  const mask = (h: Card[]) => h.reduce((m, x) => m | (1 << id(x)), 0) >>> 0;
  const locked = lockedSeat(s);
  /**
   * أوراق متساوية: من نفس النوع في نفس اليد وما بينها بالقوة أي ورقة باقية مع غيره — نجرب وحدة منها بس
   * (الأكلة تحسب مين ياخذها، والأبناط ما تهم هنا)
   */
  const distinct = (legal: Card[], hands: Card[][], turn: Seat, trick: PlayedCard[]): Card[] => {
    // اللي مع الباقين، واللي على الأرض الحين (لو ورقة على الأرض بين ورقتين، ما هي متساوية)
    const others = [...hands.filter((_, i) => i !== turn).flat(), ...trick.map((p) => p.card)];
    const out: Card[] = [];
    const bySuit = new Map<string, Card[]>();
    for (const x of legal) bySuit.set(x.suit, [...(bySuit.get(x.suit) ?? []), x]);
    for (const [suit, list] of bySuit) {
      const sorted = [...list].sort((a, b) => str(b) - str(a));
      const otherStr = others.filter((o) => o.suit === suit).map(str);
      let prev: Card | null = null;
      for (const x of sorted) {
        if (prev && !otherStr.some((v) => v < str(prev!) && v > str(x))) continue;
        out.push(x);
        prev = x;
      }
    }
    return out;
  };
  const go = (hands: Card[][], trick: PlayedCard[], turn: Seat, done: number): boolean => {
    if (++nodes > budget) throw new Error('budget');
    if (done >= 8) return true;
    const k = hands.map(mask).join(',') + '#' + trick.map((p) => p.seat * 32 + id(p.card)).join('.') + '#' + turn;
    const hit = memo.get(k);
    if (hit !== undefined) return hit;
    const outstanding = hands.filter((_, i) => i !== turn).flat();
    const all = legalCards({ mode: c.mode, trump: c.trump, trick, hand: hands[turn], seat: turn, lockedSeat: locked, outstanding });
    let legal = distinct(all, hands, turn, trick);
    const mine = teamOf(turn) === team;
    // فريقنا: الأقوى أول (أسرع وصول لطريق مضمون)؛ الخصم: الأقوى أول بعد (أسرع كسر للضمان)
    legal = legal.sort((a, b) => str(b) - str(a));
    let result = !mine;
    for (const card of legal) {
      const nh = hands.map((h, i) => (i === turn ? h.filter((x) => !sameCard(x, card)) : h));
      const nt = [...trick, { seat: turn, card }];
      let ok: boolean;
      if (nt.length < 4) ok = go(nh, nt, nextSeat(turn), done);
      else {
        const w = trickWinner(nt, c.mode, c.trump);
        ok = teamOf(w) === team && go(nh, [], w, done + 1);
      }
      if (mine && ok) { result = true; break; }
      if (!mine && !ok) { result = false; break; }
    }
    memo.set(k, result);
    return result;
  };
  try {
    return go(s.hands.map((h) => [...h]), [...s.trick], s.turn, s.trickNo);
  } catch {
    // حساب طويل جداً (نادر): ما نقدر نجزم إنه مضمون
    return false;
  }
}

