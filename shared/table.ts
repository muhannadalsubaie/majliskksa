// منطق الطاولة (المقاعد، الأعضاء، الروبوتات، نصوص الإعلانات) — دوال نقية يستخدمها الخادم.
import { type Card, type Seat, type Suit, type Team, MAX_PEOPLE_AT_TABLE, SUIT_NAMES, SUN_ORDER, cardLabel, nextSeat, teamOf } from './baloot/cards';
import { botAction } from './baloot/bot';
import {
  type Action, type Bid, type GameState, type Rng, applyAction, availableBids, availableDouble, canDeclareBaloot, canSawa, isDoublingTurn, isLockChoiceTurn,
  canDeclareProject, canWaraq, handOver, legalCardsFor, needsRedeal, newMatch, nextHand, redeal,
  FREE_QAID_KINDS, IllegalAction, QAID_NAMES, canShowProject, kindDeclare, qaidWinningTeam, qaidCancelled, qaidSpreadTeam, declarableKinds, playableCardsFor, qaidTargets, sawaAvailable,
  type RoundResult, roundResult,
} from './baloot/game';
import { type DeclaredProjects, PROJECT_NAMES, compareProjects } from './baloot/projects';
import { type GameKind, type GameVariant, dominoViewFor, jackarooViewFor, otherActive, otherAutoDelay, runOtherAuto, startOther } from './games';
import type { DominoState } from './domino/engine';
import type { JackarooState } from './jackaroo/engine';
import type { LudoState } from './ludo/engine';
import { personalize as personalizeLudo } from './ludo/labels';
import { human } from './botPace';
import { type TurnClock, clockView } from './turnClock';
import { type ChessClock, chessClockView } from './chessClock';
import { type DominoUi, type JackarooUi, type LudoUi, dominoUi, jackarooUi, ludoUi } from './gameUi';
import { type CardsFx, type CardsTable, type CardsUi, CARD_ENGINES, isCardKind } from './cards';
import { type OptControl, optControls, optCounts } from './gameopts';

/** أسماء المقاعد (للنصوص) */
export const seatNames = (t: TableData) => t.seats.map((m, i) => m?.username ?? `المقعد ${i + 1}`);
import { BOT_REPLACE_AFTER_MS, KICK_BLOCK_MS, LOBBY_LEAVE_AFTER_MS, SPECTATOR_LEAVE_AFTER_MS } from './economy';
import { INSTANT_AWAY_MS, TOUR_AWAY_MS } from './tour';
import type { TourTable } from './tourTable';
/** مهلة حجز المقعد: البطولة ٤ دقايق (بعد ٢٠ ثانية الانقطاع القصير)، والعادي ٣ */
export const awayMs = (t: { tour?: { instant?: boolean } }) => (t.tour ? (t.tour.instant ? INSTANT_AWAY_MS : TOUR_AWAY_MS) - 20_000 : BOT_REPLACE_AFTER_MS);

export interface Member { uid: string; username: string; isBot: boolean }

/** مباراة البولينج على الطاولة: no = رقم المباراة (اسم غرفتها)، totals بترتيب اللاعبين الجالسين */
export interface BowlingTable { no: number; over: boolean; totals: number[]; theme: string; /** غرفة المباراة (BowlingRoom) اللي تتصل فيها الأجوال */ room: string; /** اللاعبين بترتيب الأدوار (أسماءهم ومقاعدهم وقت البداية) */ names: string[]; seats: number[] }

export interface TableData {
  id: string;
  ownerUid: string;
  isPrivate: boolean;
  createdAt: number;
  seats: (Member | null)[];
  spectators: Member[];
  /** من دفع رسوم الدخول (حتى لا يُخصم مرتين) */
  paid: string[];
  game: GameState | null;
  botCount: number;
  /** دعوات صالحة (لمرة واحدة) — مدفوعة مسبقاً من المالك، وقد تحجز مقعداً محدداً */
  /** by: صاحب الدعوة — تنخصم منه عملة الدعوة بس لما يدخل المدعو */
  invites?: (string | { code: string; seat?: Seat; by?: string; at?: number })[];
  /** وافق المالك على طلب انضمامهم للطاولة الخاصة (يدخلون بعملة الدخول العادية) */
  approved?: string[];
  /** طلبات الانضمام للطاولة الخاصة (من قائمة الأصدقاء): المالك يوافق أو يتجاهل */
  joinRequests?: Record<string, { name: string; at: number; status: 'pending' | 'accepted' | 'ignored' | 'rejected' }>;
  /** المحادثة الصوتية: من انضم (جلسة Cloudflare Realtime الخاصة به) وهل ميكروفونه مكتوم */
  voice?: Record<string, VoiceMember>;
  /** آخر لحظة حُسب فيها استهلاك الصوت (للسقف الشهري) */
  voiceSince?: number;
  /** لاعبون انقطع اتصالهم أثناء المباراة: uid → وقت الانقطاع (مقعدهم محجوز 3 دقائق) */
  away?: Record<string, number>;
  /** سجل المباراة الحالية: نتيجة كل صكة فيها (بلا أوراق) — يبدأ من جديد مع كل مباراة */
  history?: HandRecord[];
  /** رقم المباراة الحالية */
  matchNo?: number;
  /** خارج اللعب: من انقطع اتصاله ومتى (يخرج من الطاولة إن لم يعد خلال LOBBY_LEAVE_AFTER_MS) */
  lobbyAway?: Record<string, number>;
  /** مهلة بعد شراء حكم أو صن قبل انتقال الدور: حتى هذا الوقت يبقى الدور ظاهراً عند صاحب القرار ولا أزرار لأحد */
  /** deal: مهلة بعد التوزيع (تنسمع ورقة الأرض قبل ما يبدأ الدور) */
  hold?: { until: number; seat: Seat; deal?: true };
  /** مؤقت الدور (ثواني لكل دور، ٠ أو بدون = بلا وقت): يختاره المالك لما يبدأ المباراة */
  turnLimit?: number;
  /** وقت الدور الحالي: لو خلص، الروبوت يلعب عن اللاعب */
  clock?: TurnClock;
  /** ساعة الشطرنج (رصيد وقت لكل لاعب) */
  chessClock?: ChessClock;
  /** لونو: متى صار اللاعب على ورقة وحدة بدون ما يعلن (ثانية سماح ثم ٣ ثواني للكشف) */
  lonoAt?: { seat: number; at: number };
  /** خيارات مباراة البلوت (مالك مشترك في الباقة الاحترافية، تنضبط قبل البداية بس) */
  manualProjects?: boolean;
  /**
   * الطاولة الثابتة (الباقة الاحترافية): ما تتقفل لو فضيت طول ما صاحبها مشترك، وتدخلها بكلمة مرور.
   * owner = صاحبها الدائم (يرجع مالكها كل ما دخل)، pass = بصمة كلمة المرور (ما نحفظ الكلمة نفسها)
   */
  /** الطاولة الثابتة: مخفية عن القائمة، وتطلع بس لصاحبها واللي يختارهم من أصدقائه (viewers) */
  pinned?: { owner: string; ownerName: string; pass: string; viewers?: string[] };
  /** اسم الطاولة اللي كتبه المشترك وقت الإنشاء (يظهر للناس بدل اسم المالك) */
  title?: string;
  /** القيد والقطع: اللعب حر، والغلط يمسكه الخصم بـ«تسجيلة» */
  qaid?: boolean;
  /** القيد الحر (مع القيد والقطع): المسجّل يحدد نوع الغلط والورقة بنفسه */
  freeQaid?: boolean;
  /** تحديد المشروع يدوي (مع القيد الحر): اللاعب يحدد أوراق مشروعه بنفسه */
  pickProject?: boolean;
  /** القيد الحر: لاعب فتح شاشة التسجيلة. اللعب واقف عند الكل لين يختار أو يخلص وقته */
  pick?: { seat: Seat; target: Seat; until: number };
  /** زر «سوا» مقفل في هالمباراة (خيار المالك قبل البداية) */
  sawaOff?: boolean;
  /** ترتيب دخول الحاضرين (الأقدم أول): لو غادر المالك تنتقل الملكية للأقدم */
  joinOrder?: string[];
  /** مقاعد المشتركين وقت بداية المباراة (زر «ورق» متاح لهم حتى لو مو دورهم) */
  proSeats?: number[];
  /** تجربة التعادل جارية في هالصكة (توزيع محسوب + توجيه كل لاعب بدوره) */
  tieRig?: boolean;
  /** توزيع إداري: هالمقعد ياخذ الأكات والعشرات (يكتمل أول ما يبدأ اللعب) */
  rigAT?: Seat;
  /** «السحب التلقائي للورقة الأخيرة» مقفل في هالمباراة (خيار المالك قبل البداية): كل واحد يلعب ورقته الأخيرة بنفسه */
  autoLastOff?: boolean;
  /** «سوا» انضغط: أوراق الكل الباقية مكشوفة قدام أصحابها ثانيتين، وبعدها تنحسب الصكة */
  sawa?: { seat: Seat; hands: Card[][] };
  /** محظورون من الطاولة (حظرهم المالك): لا يستطيعون الدخول مرة أخرى */
  banned?: string[];
  /** مطرودون: uid → متى يُسمح له بالعودة لهذه الطاولة */
  kicked?: Record<string, number>;
  /** كتمهم المالك في المحادثة الصوتية: لا يصل صوتهم لأحد ولا يستطيعون فتح الميكروفون */
  voiceBlocked?: string[];
  /** نوع اللعبة على الطاولة (الافتراضي بلوت) ونسختها (الجاكارو: عادي أو كمبلكس) */
  kind?: GameKind;
  variant?: GameVariant;
  /** الدومينو: هدف المباراة (يكتبه المالك) والأربعة فرق أو فردي */
  dominoTarget?: number;
  /** نهاية مباراة الطرنيب (يكتبها المالك، الافتراضي 31) */
  tarneebTarget?: number;
  /** التريكس فرق: كشف أوراق ٢ في عقد التركس (الافتراضي نعم) */
  trixTwos?: boolean;
  /** نهاية مباراة الكونكان (يكتبها المالك، الافتراضي 501) */
  konkanTarget?: number;
  /** الشطرنج: مستوى الروبوت (1 سهل، 2 متوسط، 3 صعب) */
  chessLevel?: number;
  /** خيارات الألعاب الجديدة (لونو، 99، فاركل، سكوبا) */
  gopts?: Record<string, number | boolean>;
  dominoTeams?: boolean;
  domino?: DominoState | null;
  jackaroo?: JackarooState | null;
  ludo?: LudoState | null;
  /** ألعاب الورق الجديدة (طرنيب، تريكس، كنكان، شايب) */
  cards?: CardsTable | null;
  /** البولينج (الخادم التجريبي بس): المباراة نفسها في غرفة البولينج، وهنا رقمها ونتيجتها */
  bowling?: BowlingTable | null;
  /** كورة كل لاعب في طاولة البولينج (من «المظهر» في جواله): uid → معرّف الكورة */
  bowlingBalls?: Record<string, string>;
  /** سجل الدومينو: حركات كل جولة (صكة) بالترتيب ونتيجتها */
  dominoLog?: { hand: number; lines: string[] }[];
  /** سجل اللودو: الرميات والحركات بالترتيب */
  ludoLog?: string[];
  /** طاولة مباراة بطولة: السيرفر يديرها (جاهز، الغياب، أفضل ٢ من ٣) */
  tour?: TourTable;
  /** غرفة انتظار البطولة الفورية: بدون لعب ولا مالك، للمشاركين بس، والصوت مفتوح للكل */
  tourWait?: { id: string; name: string; members: string[]; names?: Record<string, string>; closeAt?: number };
}

/** سطر في السجل: نوع اللعب والمشتري وأبناط ونقاط كل فريق */
export interface HandRecord {
  /** رقم المباراة على هذه الطاولة (السجل يحفظ كل المباريات، كل واحدة لحالها) */
  match?: number;
  /** نقاط المشاريع (والبلوت) لكل فريق — تُعرض في السجل منفصلة عن الأبناط */
  projects?: [number, number];
  /** أسماء الفريقين وقت الصكة */
  teams: [string, string];
  contract: string;
  /** 1 بدون، 2 دبل، 3 ثري، 4 فور */
  level: number;
  gahwa: boolean;
  buyer: string;
  buyerTeam: Team;
  abnat: [number, number];
  points: [number, number];
  buyerFailed: boolean;
  kaboot: Team | null;
  /** القيد والقطع: تسجيلة الصكة (مين سجّل، على مين، نوعها، وهل هي صحيحة) */
  qaid?: { by: string; target: string; kind: string; correct: boolean };
}

const gameActive = (t: TableData) => Boolean(t.game && t.game.phase !== 'matchOver') || otherActive(t);
/** بدأت لعبة على الطاولة (حتى لو انتهت المباراة) */
export const hasGame = (t: TableData) => Boolean(t.game || t.domino || t.jackaroo || t.ludo || t.cards || t.bowling);

/** انقطع اتصال لاعب جالس أثناء المباراة: نحجز مقعده */
export function markAway(t: TableData, uid: string, now: number): TableData {
  if (!gameActive(t) || seatOf(t, uid) === null || t.away?.[uid] !== undefined) return t;
  return { ...t, away: { ...(t.away ?? {}), [uid]: now } };
}

// ───── خارج اللعب: المنقطع طويلاً يخرج من الطاولة ─────

const humanMembers = (t: TableData) => [...t.seats.filter((m): m is Member => m !== null && !m.isBot), ...t.spectators];

/** انقطع اتصال حاضر والطاولة ليست في مباراة: نبدأ مهلة خروجه */
export function markLobbyAway(t: TableData, uid: string, now: number): TableData {
  // أثناء المباراة: الجالس له حجز المقعد (away)، والمشاهد المنقطع تبدأ مهلة خروجه مثل خارج اللعب
  if ((gameActive(t) && seatOf(t, uid) !== null) || t.lobbyAway?.[uid] !== undefined || !humanMembers(t).some((m) => m.uid === uid)) return t;
  return { ...t, lobbyAway: { ...(t.lobbyAway ?? {}), [uid]: now } };
}

export function markLobbyBack(t: TableData, uid: string): TableData {
  if (t.lobbyAway?.[uid] === undefined) return t;
  const lobbyAway = { ...t.lobbyAway };
  delete lobbyAway[uid];
  return { ...t, lobbyAway };
}

/** كل حاضر غير متصل الآن تبدأ مهلته (يلتقط من انقطع قبل وجود هذه الميزة) */
export function sweepLobbyGhosts(t: TableData, connected: Set<string>, now: number): TableData {
  let cur = t;
  for (const m of humanMembers(t)) if (!connected.has(m.uid)) cur = markLobbyAway(cur, m.uid, now);
  return cur;
}

/** المنقطعون اللي تبدأ مهلة خروجهم: أثناء المباراة المشاهدون فقط (الجالس محجوز مقعده) */
const lobbyWaiting = (t: TableData) => Object.entries(t.lobbyAway ?? {}).filter(([uid]) => !gameActive(t) || seatOf(t, uid) === null);

/** مهلة خروج المنقطع: المشاهد دقيقتين، والجالس خارج اللعب ٥ دقائق */
const leaveAfter = (t: TableData, uid: string) => (seatOf(t, uid) === null ? SPECTATOR_LEAVE_AFTER_MS : LOBBY_LEAVE_AFTER_MS);

export function lobbyExpired(t: TableData, now: number): string[] {
  return lobbyWaiting(t).filter(([uid, at]) => now - at >= leaveAfter(t, uid)).map(([uid]) => uid);
}

export function nextLobbyDeadline(t: TableData): number | null {
  const times = lobbyWaiting(t).map(([uid, at]) => at + leaveAfter(t, uid));
  return times.length ? Math.min(...times) : null;
}

/** عاد اللاعب قبل انتهاء المهلة */
export function markBack(t: TableData, uid: string): TableData {
  if (t.away?.[uid] === undefined) return t;
  const away = { ...t.away };
  delete away[uid];
  return { ...t, away };
}

/** من انتهت مهلته (يُستبدل بروبوت) */
export function awayExpired(t: TableData, now: number): string[] {
  return Object.entries(t.away ?? {}).filter(([, at]) => now - at >= awayMs(t)).map(([uid]) => uid);
}

/** أقرب موعد لانتهاء مهلة لاعب منقطع (null إن لم يوجد) */
export function nextAwayDeadline(t: TableData): number | null {
  const times = Object.values(t.away ?? {});
  return times.length ? Math.min(...times) + awayMs(t) : null;
}

/** يحل روبوت مكان لاعب منقطع، ويصبح اللاعب مشاهداً (يستطيع المالك إعادته لاحقاً) */
export function replaceWithBot(t: TableData, uid: string, rng: () => number = Math.random): TableData {
  const seat = seatOf(t, uid);
  const base = withoutVoice(markBack(t, uid), uid);
  if (seat === null) return base;
  const human = base.seats[seat]!;
  const n = base.botCount + 1;
  const seats = [...base.seats];
  seats[seat] = { uid: `bot-${n}`, username: botName(base, rng), isBot: true };
  const spectators = base.spectators.some((m) => m.uid === uid) ? base.spectators : [...base.spectators, human];
  return { ...base, seats, spectators, botCount: n };
}

/** mic: نشر ميكروفونه (يبدأ الجميع مستمعين فقط حتى يفتح أحدهم الميكروفون أول مرة) */
export interface VoiceMember { sessionId: string; muted: boolean; mic?: boolean }

/** اسم أي حاضر بالطاولة (لاعب أو مشاهد) */
export function memberName(t: TableData, uid: string): string | null {
  return t.seats.find((m) => m?.uid === uid && !m.isBot)?.username ?? t.spectators.find((m) => m.uid === uid)?.username ?? null;
}

/** يزيل الشخص من المحادثة الصوتية */
export function withoutVoice(t: TableData, uid: string): TableData {
  if (!t.voice?.[uid]) return t;
  const voice = { ...t.voice };
  delete voice[uid];
  return { ...t, voice };
}

/** عدد المقاعد: الكنكان والشايب حتى 7 لاعبين، والباقي 4 */
export const seatCount = (kind?: GameKind | null) => (kind === 'konkan' || kind === 'shayeb' ? 7 : kind === 'lono' || kind === 'n99' || kind === 'farkle' ? 6 : kind === 'chess' || kind === 'pool' ? 2 : 4);
export const emptySeats = (kind?: GameKind | null): (Member | null)[] => Array.from({ length: seatCount(kind) }, () => null);

export function newTable(
  id: string, owner: { uid: string; username: string }, isPrivate: boolean, now: number, kind: GameKind = 'baloot', variant: GameVariant = 'classic',
): TableData {
  return {
    id, ownerUid: owner.uid, isPrivate, createdAt: now, kind, variant,
    seats: [{ uid: owner.uid, username: owner.username, isBot: false }, ...emptySeats(kind).slice(1)],
    spectators: [], paid: [owner.uid], game: null, botCount: 0, joinOrder: [owner.uid],
  };
}

export const seatOf = (t: TableData, uid: string): Seat | null => {
  const i = t.seats.findIndex((m) => m?.uid === uid && !m.isBot);
  return i < 0 ? null : (i as Seat);
};

export const isMember = (t: TableData, uid: string) => seatOf(t, uid) !== null || t.spectators.some((m) => m.uid === uid);
export const peopleCount = (t: TableData) => t.seats.filter((m) => m && !m.isBot).length + t.spectators.length;
export const isFull = (t: TableData) => t.seats.every(Boolean);
/** هل بقي على الطاولة أي إنسان (لاعب أو مشاهد)؟ */
export const hasHumans = (t: TableData) => peopleCount(t) > 0;

export class TableError extends Error {}

/** أسماء عربية للروبوتات (رجال) */
export const BOT_NAMES = [
  'فهد', 'سلطان', 'عبدالله', 'خالد', 'ناصر', 'تركي', 'فيصل', 'سعود', 'ماجد', 'بندر',
  'راشد', 'منصور', 'يوسف', 'عبدالرحمن', 'محمد', 'سلمان', 'نايف', 'عمر', 'حمد', 'بدر',
  'مشعل', 'عبدالعزيز', 'طلال', 'زياد', 'نواف', 'ثامر', 'سامي', 'وليد', 'هشام', 'إبراهيم',
  'صالح', 'علي', 'أحمد', 'مساعد', 'عادل', 'سعد', 'حسن', 'ياسر', 'عبدالمجيد', 'متعب',
];

/** أسماء الروبوتات (بنات): لما اللي يضيف الروبوت ملفه «أنثى» */
export const BOT_NAMES_F = [
  'نورة', 'سارة', 'ريم', 'لمى', 'جود', 'هيا', 'دانة', 'شهد', 'العنود', 'لولوة',
  'منيرة', 'الجوهرة', 'نوف', 'غادة', 'رهف', 'أريج', 'مها', 'عبير', 'هند', 'أمل',
  'رنا', 'لين', 'جنى', 'ديما', 'وعد', 'بشاير', 'فاطمة', 'مريم', 'عائشة', 'حصة',
  'موضي', 'نجلاء', 'ريما', 'تالا', 'غلا', 'روان', 'شوق', 'أثير', 'جواهر', 'بدور',
];

/** اسم عشوائي غير مستخدم على هذه الطاولة (female: أسماء بنات) */
function botName(t: TableData, rng: () => number, female = false): string {
  const taken = new Set(t.seats.filter(Boolean).map((m) => m!.username));
  const free = (female ? BOT_NAMES_F : BOT_NAMES).filter((n) => !taken.has(n));
  return free[Math.floor(rng() * free.length)] ?? `روبوت ${t.botCount + 1}`;
}

/**
 * ينضم مستخدم: مقعد فارغ إن وُجد وإلا مشاهد. يرجع هل يجب خصم رسوم الدخول.
 * بدعوة صالحة: لا رسوم (دفعها المالك)، ويمكن دخول الطاولة الخاصة. الدعوة تُستهلك.
 */
/** طلب الانضمام المتجاهَل يبقى معلّقاً 5 دقائق، والمرفوض يمنعه نصف ساعة (من وقت الطلب) */
export const JOIN_REQUEST_HOLD_MS = 5 * 60_000;
export const JOIN_REJECT_BLOCK_MS = 30 * 60_000;
/** موافقة المالك على طلب الانضمام صالحة 3 دقائق من الطلب، ومرة وحدة (الموافقات القديمة ما تنفع) */
export const JOIN_APPROVAL_MS = 3 * 60_000;
export function isJoinApproved(t: TableData, uid: string, now = Date.now()): boolean {
  const r = t.joinRequests?.[uid];
  return !!t.approved?.includes(uid) && r?.status === 'accepted' && now - r.at < JOIN_APPROVAL_MS;
}
export function isJoinRejected(t: TableData, uid: string, now = Date.now()): boolean {
  const r = t.joinRequests?.[uid];
  return r?.status === 'rejected' && now - r.at < JOIN_REJECT_BLOCK_MS;
}

export function join(t: TableData, user: { uid: string; username: string }, invite?: string, now = Date.now()): { table: TableData; charge: boolean; invitedBy?: string } {
  if (isMember(t, user.uid)) return { table: t, charge: false };
  if (t.banned?.includes(user.uid)) throw new TableError('banned');
  if (peopleCount(t) >= MAX_PEOPLE_AT_TABLE) throw new TableError('table-full');
  const invites = (t.invites ?? []).map((i) => (typeof i === 'string' ? { code: i } : i));
  const inv = invite ? invites.find((i) => i.code === invite) : undefined;
  const invited = !!inv;
  // المطرود: ما يرجع قبل ساعة، إلا لو أرسل له المالك دعوة — يدخل على طول
  if ((t.kicked?.[user.uid] ?? 0) > now && !invited) throw new TableError('kicked');
  if (t.kicked?.[user.uid]) {
    const { [user.uid]: _k, ...rest } = t.kicked;
    void _k;
    t = { ...t, kicked: rest };
  }
  // رفض المالك طلبه: ما يدخل الطاولة الخاصة إلا بدعوة أو بعد نصف ساعة من طلبه (والعامة يدخلها عادي)
  if (t.isPrivate && !invited && isJoinRejected(t, user.uid, now)) throw new TableError('join-rejected');
  // الطاولة الخاصة: بدعوة، أو موافقة المالك على طلب انضمام (مرة وحدة)، أو صاحبها — حتى اللي دخلها قبل يطلب من جديد
  if (t.isPrivate && !invited && user.uid !== t.ownerUid && !isJoinApproved(t, user.uid, now)) throw new TableError('private');
  // الموافقة تنستخدم مرة وحدة: لو طلع ورجع يطلب مرة ثانية
  if (t.approved?.includes(user.uid)) {
    const { [user.uid]: _used, ...rest } = t.joinRequests ?? {};
    t = { ...t, approved: t.approved.filter((u) => u !== user.uid), joinRequests: rest };
  }
  // صاحب الطاولة الثابتة: يرجع مالكها كل ما دخل
  if (t.pinned?.owner === user.uid) t = { ...t, ownerUid: user.uid };
  // عملة مع كل دخول (حتى لو رجع بعد ما غادر أو طار بانقطاع الاتصال) — صاحب الطاولة والمدعو مجاناً
  const charge = !invited && user.uid !== t.ownerUid;
  const paid = t.paid.includes(user.uid) ? t.paid : [...t.paid, user.uid];
  if (invited) t = { ...t, invites: invites.filter((i) => i.code !== invite) };
  // المقعد المحجوز في الدعوة أولاً، ثم أول مقعد فارغ (قبل بدء اللعب فقط)
  const reserved = inv?.seat !== undefined && !hasGame(t) && t.seats[inv.seat] === null ? inv.seat : -1;
  const free = hasGame(t) ? -1 : reserved >= 0 ? reserved : t.seats.findIndex((m) => m === null);
  const member: Member = { uid: user.uid, username: user.username, isBot: false };
  // يدخل آخر الترتيب (اللي طلع ورجع يصير الأحدث)
  // (طاولة قديمة بدون ترتيب: نبدأه بالحاضرين الحين — المالك، ثم الجالسين، ثم المشاهدين)
  const known = t.joinOrder ?? [t.ownerUid, ...t.seats.filter((m): m is Member => !!m && !m.isBot).map((m) => m.uid), ...t.spectators.map((m) => m.uid)];
  t = { ...t, joinOrder: [...new Set(known)].filter((u) => u !== user.uid).concat(user.uid) };
  // الدعوة: عملتها تنخصم من صاحبها الحين (لما يدخل المدعو فعلاً)، والمدعو يدخل مجاناً
  const invitedBy = inv?.by && inv.by !== user.uid ? inv.by : undefined;
  if (free >= 0) {
    const seats = [...t.seats];
    seats[free] = member;
    return { table: { ...t, seats, paid }, charge, invitedBy };
  }
  return { table: { ...t, spectators: [...t.spectators, member], paid }, charge, invitedBy };
}

/** المالك يُخرج حاضراً (ويحظره إن طلب): أثناء اللعب يحل روبوت مكانه */
export function kick(t: TableData, uid: string, ban: boolean, rng: () => number = Math.random, now = Date.now()) {
  // صاحب الطاولة الثابتة الأصلي ما ينطرد ولا ينحظر من طاولته
  if (uid === t.ownerUid || uid === t.pinned?.owner || !memberName(t, uid)) throw new TableError('bad-request');
  const r = leave(t, uid, rng);
  const table = ban
    ? { ...r.table, banned: [...new Set([...(r.table.banned ?? []), uid])] }
    : { ...r.table, kicked: { ...pruneKicked(r.table.kicked, now), [uid]: now + KICK_BLOCK_MS } };
  return { ...r, table };
}

/** نحذف من انتهت مدة منعه */
const pruneKicked = (k: TableData['kicked'], now: number) => Object.fromEntries(Object.entries(k ?? {}).filter(([, until]) => until > now));

/** المالك يكتم حاضراً في المحادثة الصوتية أو يلغي كتمه */
export function setVoiceBlocked(t: TableData, uid: string, blocked: boolean): TableData {
  if (uid === t.ownerUid || !memberName(t, uid)) throw new TableError('bad-request');
  const list = (t.voiceBlocked ?? []).filter((u) => u !== uid);
  const voice = blocked && t.voice?.[uid] ? { ...t.voice, [uid]: { ...t.voice[uid], muted: true } } : t.voice;
  return { ...t, voice, voiceBlocked: blocked ? [...list, uid] : list };
}

/** مكتوم في المحادثة الصوتية (مالك الطاولة ما ينكتم أبداً: لو صار مالك وهو مكتوم ينفك كتمه) */
export const isVoiceBlocked = (t: TableData, uid: string) => uid !== t.ownerUid && Boolean(t.voiceBlocked?.includes(uid));
export const voiceBlockedOf = (t: TableData) => (t.voiceBlocked ?? []).filter((u) => u !== t.ownerUid);

/** يغادر مستخدم. أثناء اللعب يحل مكانه روبوت. يرجع هل حلّ روبوت مكانه. */
export function leave(t0: TableData, uid: string, rng: () => number = Math.random): { table: TableData; botReplaced: boolean; newOwner?: string } {
  const left = markLobbyBack(markBack(withoutVoice(t0, uid), uid), uid);
  // الكتم يبقى حتى يلغيه المالك أو يغادر صاحبه الطاولة
  const t = left.voiceBlocked?.includes(uid) ? { ...left, voiceBlocked: left.voiceBlocked.filter((u) => u !== uid) } : left;
  const seat = seatOf(t, uid);
  let table: TableData;
  let botReplaced = false;
  if (seat === null) {
    table = { ...t, spectators: t.spectators.filter((m) => m.uid !== uid) };
  } else {
    const seats = [...t.seats];
    if (gameActive(t)) {
      const n = t.botCount + 1;
      seats[seat] = { uid: `bot-${n}`, username: botName(t, rng), isBot: true };
      table = { ...t, seats, botCount: n };
      botReplaced = true;
    } else {
      seats[seat] = null;
      table = { ...t, seats };
    }
  }
  table = { ...table, joinOrder: (table.joinOrder ?? []).filter((u) => u !== uid) };
  // غادر المالك: تنتقل الملكية للأقدم دخولاً بعده (لاعب أو مشاهد)، ثم اللي بعده، وهكذا
  if (uid === t.ownerUid && !t.tourWait) {
    const present = [...table.seats.filter((m): m is Member => !!m && !m.isBot), ...table.spectators];
    const byOrder = (table.joinOrder ?? []).map((u) => present.find((m) => m.uid === u)).find(Boolean);
    // طاولات قديمة بدون ترتيب: أول لاعب جالس، وإلا أقدم مشاهد
    const heir = byOrder ?? table.seats.find((m) => m && !m.isBot) ?? table.spectators[0];
    if (heir) return { table: { ...table, ownerUid: heir.uid }, botReplaced, newOwner: heir.username };
  }
  return { table, botReplaced };
}

/** دعوة جديدة (يدفعها المالك)، ويمكن أن تحجز مقعداً */
export function addInvite(t: TableData, code: string, seat?: Seat, by?: string, at = Date.now()): TableData {
  return { ...t, invites: [...(t.invites ?? []), { code, seat, ...(by ? { by } : {}), at }].slice(-30) };
}

const inLobby = (t: TableData) => !gameActive(t);

/**
 * المالك يضع شخصاً في مقعد:
 * - مشاهد → يجلس (حتى أثناء اللعب)، ومن كان في المقعد يصبح مشاهداً (أو يُزال إن كان روبوتاً)
 * - جالس في مقعد آخر → يتبادلان المقعدين (قبل بدء اللعب فقط)
 */
export function assignSeat(t: TableData, seat: Seat, uid: string): TableData {
  if (t.spectators.some((m) => m.uid === uid)) return replaceSeat(t, seat, uid);
  const from = t.seats.findIndex((m) => m?.uid === uid);
  if (from < 0) throw new TableError('not-a-member');
  if (!inLobby(t)) throw new TableError('game-started');
  if (from === seat) return t;
  const seats = [...t.seats];
  [seats[seat], seats[from]] = [seats[from], seats[seat]];
  return { ...t, seats };
}

/**
 * «دق ولد» (البلوت) أو «قرعة» (التركس والطرنيب والدومينو)، قبل البداية: من اللي اختارهم المالك من الموجودين
 * ينختار عدد اللاعبين عشوائياً (٤، والدومينو من ٢ إلى ٤ حسب المختارين) ويتوزعون عشوائياً على المقاعد.
 * الباقي مشاهدين، والروبوتات تنشال.
 */
export const DRAW_KINDS = ['baloot', 'trix', 'tarneeb', 'domino', 'konkan'] as const;
export const drawName = (t: TableData) => ((t.kind ?? 'baloot') === 'baloot' ? 'دق ولد' : 'قرعة');
export function daqWalad(t: TableData, uids: string[], rng: Rng): TableData {
  if (!inLobby(t)) throw new TableError('game-started');
  const domino = t.kind === 'domino';
  // الكنكان: القرعة في الفرق بس (فريقين من 4)
  const konkan = t.kind === 'konkan';
  if (konkan && t.variant !== 'teams') throw new TableError('bad-request');
  const present = humanMembers(t);
  const picked = [...new Set(uids)].map((u) => present.find((m) => m.uid === u)).filter((m): m is Member => !!m);
  if (domino ? picked.length < 2 : picked.length < 4) throw new TableError(domino ? 'need-two' : 'need-four');
  // خلط عشوائي (Fisher–Yates) ثم أول أربعة (أو أقل في الدومينو) بالترتيب على المقاعد
  const pool = [...picked];
  for (let i = pool.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [pool[i], pool[j]] = [pool[j], pool[i]]; }
  const chosen = pool.slice(0, 4);
  const seats = t.seats.map((_, i) => chosen[i] ?? null) as TableData['seats'];
  const spectators = present.filter((m) => !chosen.some((c) => c.uid === m.uid));
  return { ...t, seats, spectators };
}

/** نص الإعلان بعد «دق ولد» / «قرعة»: الفريقين إن كانت اللعبة فرق، وإلا ترتيب اللاعبين */
export function drawAnnouncement(t: TableData): string {
  const names = t.seats.filter((m): m is Member => !!m).map((m) => m.username);
  const teams = names.length === 4 && gameOptions(t).teams;
  if (teams) return `${drawName(t)}: الفريق الأول ${names[0]} و${names[2]}، والفريق الثاني ${names[1]} و${names[3]}`;
  return `${drawName(t)}: ${names.join('، ')}`;
}

/** المالك يُخلي مقعداً (قبل بدء اللعب): الإنسان يصبح مشاهداً، والروبوت يُزال */
export function vacateSeat(t: TableData, seat: Seat): TableData {
  if (!inLobby(t)) throw new TableError('game-started');
  const m = t.seats[seat];
  if (!m) return t;
  const seats = [...t.seats];
  seats[seat] = null;
  return { ...t, seats, spectators: m.isBot ? t.spectators : [...t.spectators, m] };
}

/**
 * المالك يستبدل من في المقعد بأحد المشاهدين (حتى أثناء اللعب: يأخذ البديل أوراق المقعد).
 * إن كان المُستبدَل إنساناً يصبح مشاهداً، وإن كان روبوتاً يُزال.
 */
export function replaceSeat(t: TableData, seat: Seat, spectatorUid: string): TableData {
  const incoming = t.spectators.find((m) => m.uid === spectatorUid);
  if (!incoming) throw new TableError('not-a-spectator');
  const outgoing = t.seats[seat];
  const seats = [...t.seats];
  seats[seat] = incoming;
  let spectators = t.spectators.filter((m) => m.uid !== spectatorUid);
  if (outgoing && !outgoing.isBot) spectators = [...spectators, outgoing];
  const cleared = outgoing && !outgoing.isBot ? markBack(t, outgoing.uid) : t;
  return { ...cleared, seats, spectators };
}

/**
 * إيقاف اللعبة نهائياً (المالك): تُلغى المباراة وسجلها، ويصبح كل الجالسين مشاهدين
 * وتُزال الروبوتات، فيختار المالك من يجلس. من دفع رسوم الدخول لا يدفعها مرة أخرى.
 */
export function stopGame(t: TableData): TableData {
  const humans = t.seats.filter((m): m is Member => m !== null && !m.isBot);
  return {
    ...t, game: null, domino: null, jackaroo: null, ludo: null, cards: null, bowling: null, history: [], matchNo: 0, away: {}, pick: undefined,
    seats: emptySeats(t.kind),
    spectators: [...humans, ...t.spectators.filter((s) => !humans.some((h) => h.uid === s.uid))],
  };
}

/**
 * المالك يحط روبوت مكان اللي في المقعد (حتى أثناء اللعب: الروبوت ياخذ أوراق المقعد).
 * إن كان في المقعد إنسان يصبح مشاهداً.
 */
export function seatBot(t: TableData, seat: Seat, rng: () => number = Math.random, female = false): TableData {
  const outgoing = t.seats[seat];
  if (outgoing?.isBot) return t;
  const base = outgoing ? withoutVoice(markBack(t, outgoing.uid), outgoing.uid) : t;
  const n = base.botCount + 1;
  const seats = [...base.seats];
  seats[seat] = { uid: `bot-${n}`, username: botName(base, rng, female), isBot: true };
  const spectators = outgoing && !base.spectators.some((m) => m.uid === outgoing.uid) ? [...base.spectators, outgoing] : base.spectators;
  return { ...base, seats, spectators, botCount: n };
}

export function addBot(t: TableData, seat: Seat, rng: () => number = Math.random, female = false): TableData {
  if (!inLobby(t)) throw new TableError('game-started');
  if (t.seats[seat]) throw new TableError('seat-taken');
  const n = t.botCount + 1;
  const seats = [...t.seats];
  seats[seat] = { uid: `bot-${n}`, username: botName(t, rng, female), isBot: true };
  return { ...t, seats, botCount: n };
}

export function removeBot(t: TableData, seat: Seat): TableData {
  if (hasGame(t)) throw new TableError('game-started');
  if (!t.seats[seat]?.isBot) throw new TableError('not-a-bot');
  const seats = [...t.seats];
  seats[seat] = null;
  return { ...t, seats };
}

/** مهلة التسجيلة بعد آخر أكلة في المباراة (القيد والقطع): الفوز ما ينعلن ولا تبدأ مباراة جديدة لين تخلص */
export const qaidWindow = (g: GameState | null | undefined) => !!g && g.phase === 'matchOver' && !!g.qaidLate && !g.qaidResult;

export function start(t: TableData, rng: Rng): TableData {
  if (qaidWindow(t.game)) throw new TableError('qaid-window');
  if (!isFull(t)) throw new TableError('not-full');
  if (gameActive(t)) throw new TableError('game-started');
  // مباراة جديدة: سجل جديد لها وحدها (سجل المباراة السابقة يُمسح)
  return { ...t, game: newMatch(rng, 0), matchNo: (t.matchNo ?? 0) + 1, history: [], lobbyAway: {} };
}

/** عدد اللاعبين المسموح لكل لعبة: البلوت 4، الدومينو والجاكارو 2 أو 3 أو 4، اللودو 2 أو 3 أو 4 (الفرق 4) */
export function allowedPlayers(t: TableData): number[] {
  const kind = t.kind ?? 'baloot';
  // الكنكان فرق: فريقين (2 ضد 2)
  if (kind === 'konkan' && t.variant === 'teams') return [4];
  // الدومينو: لاعبين أو ثلاثة (كل واحد لنفسه، مع السحب من البنك) أو أربعة (فريقين)
  if (kind === 'domino') return [2, 3, 4];
  if (kind === 'ludo') return t.variant === 'teams' ? [4] : [2, 3, 4];
  // الجاكارو: لاعبين أو ثلاثة (كل واحد لنفسه) أو أربعة (فريقين)
  if (kind === 'jackaroo') return [2, 3, 4];
  // البولينج: من 2 إلى 4، كل واحد لنفسه
  if (kind === 'bowling') return [2, 3, 4];
  const oc = optCounts(t);
  if (oc) return oc;
  if (isCardKind(kind)) return CARD_ENGINES[kind].counts;
  return [4];
}
export const seatedCount = (t: TableData) => t.seats.filter(Boolean).length;
/** الكنكان فرق: لازم مقاعد الفريقين (1 إلى 4) هي المليانة */
const konkanTeamsSeated = (t: TableData) => t.kind !== 'konkan' || t.variant !== 'teams'
  || t.seats.every((m, i) => (i < 4) === !!m);
export const canStart = (t: TableData) => allowedPlayers(t).includes(seatedCount(t)) && konkanTeamsSeated(t);

/** نرتّب الجالسين على المقاعد اللي تلعبها اللعبة: الدومينو المقاعد الأولى، واللودو مقعدين متقابلين أو ثلاثة متتالية */
/** ألعاب الفرق اللي الفريق فيها حسب المقعد (مثل صفحة المقاعد) */
function seatTeams(t: TableData): boolean {
  const g = (t.gopts ?? {}) as Record<string, unknown>;
  const on = typeof g.teams === 'number' ? g.teams >= 1 : g.teams === true;
  return on && ((t.kind === 'n99' && (t.variant ?? 'classic') === 'classic') || t.kind === 'farkle');
}

function compactSeats(t: TableData): TableData {
  const n = seatedCount(t);
  if (n === t.seats.length) return t;
  // الكنكان فرق: كل لاعب في مقعده (المقعد يحدد فريقه)، والبولينج: كل واحد في المقعد اللي اختاره
  if ((t.kind === 'konkan' && t.variant === 'teams') || t.kind === 'bowling') return t;
  // فرق 99 الكلاسيك وفاركل: الفريق يتحدد بالمقعد ([0،3] [1،4] [2،5])، فما نرصهم (كان يكسر الفرق وما تبدأ)
  if (seatTeams(t)) return t;
  const members = t.seats.filter((m): m is Member => m !== null);
  // اللودو والجاكارو: لاعبين متقابلين أو ثلاثة متتالية
  const targets = (t.kind === 'ludo' || t.kind === 'jackaroo' ? (n === 2 ? [0, 2] : [0, 1, 2]) : [...Array(n).keys()]);
  const seats: (Member | null)[] = emptySeats(t.kind);
  members.forEach((m, i) => { seats[targets[i]] = m; });
  return { ...t, seats };
}

/** بدء مباراة بحسب نوع الطاولة، مع إعلانات البداية */
export function startAny(t: TableData, rng: Rng): { table: TableData; events: string[]; voices?: Voice[] } {
  if ((t.kind ?? 'baloot') === 'baloot') {
    const table = withDealHold(start(t, rng));
    return { table, events: ['بدأت المباراة', dealAnnouncement(table)], voices: ['first'] };
  }
  if (allowedPlayers(t).includes(seatedCount(t)) && !konkanTeamsSeated(t)) throw new TableError('konkan-teams-seats');
  if (!canStart(t)) throw new TableError('bad-count');
  if (gameActive(t)) throw new TableError('game-started');
  const r = startOther(compactSeats({ ...t, matchNo: (t.matchNo ?? 0) + 1, history: [], lobbyAway: {} }), rng);
  return r;
}

/**
 * عدد المقاعد يتغير مع اللعبة (4 أو 7): الزيادة مقاعد فاضية، ولما تنقص ينقل اللي في المقاعد الزايدة لمقعد فاضي،
 * وإن ما فيه يصير مشاهد (والروبوت ينشال)
 */
function resizeSeats(t: TableData, n: number): TableData {
  if (t.seats.length === n) return t;
  if (t.seats.length < n) return { ...t, seats: [...t.seats, ...Array.from({ length: n - t.seats.length }, () => null)] };
  const seats = t.seats.slice(0, n);
  const spectators = [...t.spectators];
  for (const m of t.seats.slice(n)) {
    if (!m) continue;
    const free = seats.indexOf(null);
    if (free >= 0) seats[free] = m;
    else if (!m.isBot && !spectators.some((x) => x.uid === m.uid)) spectators.push(m);
  }
  return { ...t, seats, spectators };
}

/** المالك يغيّر لعبة الطاولة: تنتهي اللعبة الحالية، ويبقى الكل في أماكنهم للعبة الجديدة */
export function changeGame(t: TableData, kind: GameKind, variant: GameVariant): TableData {
  return {
    ...resizeSeats(t, seatCount(kind)), kind, variant,
    game: null, domino: null, jackaroo: null, ludo: null, cards: null, bowling: null, history: [], matchNo: 0, away: {}, hold: undefined, pick: undefined,
    dominoLog: undefined, ludoLog: undefined, dominoTarget: undefined, dominoTeams: undefined, gopts: undefined,
  };
}

/** خيارات اللعبة من صفحة المقاعد (قبل البدء): فردي/فرق، عادي/كمبلكس، وهدف الدومينو */
/**
 * الكنكان صار فرق (قبل البداية): يبقى اللي في المقاعد 1 إلى 4، واللي بعدها يصيرون مشاهدين (والروبوت ينشال).
 * المالك بعدين يستبدل اللي يحتاجه
 */
function konkanTeamsSeats(t: TableData): TableData {
  if (t.variant !== 'teams' || !inLobby(t) || t.seats.every((m, i) => i < 4 || !m)) return t;
  const out = t.seats.slice(4).filter((m): m is Member => !!m && !m.isBot);
  return { ...t, seats: t.seats.map((m, i) => (i < 4 ? m : null)), spectators: [...t.spectators, ...out] };
}

export function setGameOptions(t: TableData, o: { teams?: boolean; complex?: boolean; target?: number; level?: number }): TableData {
  const kind = t.kind ?? 'baloot';
  // الشطرنج: مستوى الروبوت
  if (kind === 'chess' && typeof o.level === 'number' && Number.isFinite(o.level)) return { ...t, chessLevel: Math.min(3, Math.max(1, Math.round(o.level))) };
  if (kind === 'ludo' && typeof o.teams === 'boolean') return { ...t, variant: o.teams ? 'teams' : 'classic' };
  if (kind === 'konkan' && typeof o.teams === 'boolean') return konkanTeamsSeats({ ...t, variant: o.teams ? 'teams' : 'classic' });
  // التريكس: فردي أو فرق، وعادي أو كمبلكس (أربع نسخ)
  if (kind === 'trix' && (typeof o.teams === 'boolean' || typeof o.complex === 'boolean')) {
    const cur = gameOptions(t);
    const teams = typeof o.teams === 'boolean' ? o.teams : cur.teams;
    const complex = typeof o.complex === 'boolean' ? o.complex : cur.complex;
    return { ...t, variant: complex ? (teams ? 'cteams' : 'complex') : (teams ? 'teams' : 'classic') };
  }
  if (kind === 'jackaroo' && typeof o.complex === 'boolean') return { ...t, variant: o.complex ? 'complex' : 'classic' };
  // الطرنيب: المالك يكتب الرقم اللي تنتهي عنده المباراة
  if (kind === 'tarneeb' && typeof o.target === 'number' && Number.isFinite(o.target)) return { ...t, tarneebTarget: Math.min(500, Math.max(5, Math.round(o.target))) };
  // الكونكان: الرقم اللي تنتهي عنده المباراة (والفردي/الفرق مع بعض)
  if (kind === 'konkan' && typeof o.target === 'number' && Number.isFinite(o.target)) {
    const next = typeof o.teams === 'boolean' ? konkanTeamsSeats({ ...t, variant: (o.teams ? 'teams' : 'classic') as GameVariant }) : t;
    return { ...next, konkanTarget: Math.min(5000, Math.max(50, Math.round(o.target))) };
  }
  if (kind === 'domino') {
    let next = t;
    if (typeof o.teams === 'boolean') next = { ...next, dominoTeams: o.teams };
    if (typeof o.target === 'number' && Number.isFinite(o.target)) next = { ...next, dominoTarget: Math.min(1000, Math.max(10, Math.round(o.target))) };
    return next;
  }
  return t;
}

/** الخيارات الحالية للعرض في صفحة المقاعد */
export function gameOptions(t: TableData): { teams: boolean; complex: boolean; target: number; twos: boolean; level: number } {
  const kind = t.kind ?? 'baloot';
  return {
    teams: kind === 'ludo' || kind === 'konkan' ? t.variant === 'teams' : kind === 'trix' ? t.variant === 'teams' || t.variant === 'cteams' : kind === 'domino' ? t.dominoTeams !== false : true,
    complex: t.variant === 'complex' || t.variant === 'cteams',
    twos: t.trixTwos !== false,
    target: kind === 'tarneeb' ? t.tarneebTarget ?? 31 : kind === 'konkan' ? t.konkanTarget ?? 501 : t.dominoTarget ?? (t.variant === 't150' ? 150 : t.variant === 't200' ? 200 : 100),
    level: t.chessLevel ?? 2,
  };
}

// ───── أسماء ونصوص الإعلانات ─────

const nameOf = (t: TableData, seat: Seat) => t.seats[seat]?.username ?? `المقعد ${seat + 1}`;
export const teamName = (t: TableData, team: Team) => `فريق ${nameOf(t, team as Seat)} و${nameOf(t, (team + 2) as Seat)}`;

/** نص المزايدة بعد اسم صاحبها: "خالد اشترى صن"، "خالد بس" */
function bidText(b: Bid, round: 1 | 2 = 1): string {
  switch (b.type) {
    // اللفة الثانية: "ولا" بدل "بس"
    case 'pass': return round === 2 ? 'ولا' : 'بس';
    case 'sun': return 'اشترى صن';
    case 'ashkal': return 'اشترى أشكل';
    case 'secondHokm': return 'اشترى حكم ثاني';
    case 'qablak': return 'قال قبلك';
    case 'confirmHokm': return 'أكد الحكم';
    case 'double': return 'دبّل';
    // «فلان اشترى حكم سبيت» — في الحكم الأول النوع لون ورقة الأرض
    case 'hokm': return `اشترى حكم ${SUIT_NAMES[b.suit]}`;
  }
}

/** إعلان بداية كل توزيع: الموزع وورقة الأرض (القبلة) */
export function dealAnnouncement(t: TableData): string {
  const g = t.game;
  if (!g?.qaba) return '';
  return `${nameOf(t, g.dealer)} الموزع. ورقة الأرض: ${cardLabel(g.qaba)}`;
}

export function contractText(g: GameState): string {
  const c = g.contract;
  if (!c) return '';
  return c.mode === 'sun' ? 'صن' : `حكم ${SUIT_NAMES[c.trump!]}`;
}

/**
 * مشروع أُعلن بعد مشروع بنفس قوته من **خصم** سبقه: لا يُعلن (يُعلن مشروع الأسبق فقط، وهو الفائز).
 * مشروع الشريك المساوي ما يلغي مشروعك: مشاريع الفريق الفائز كلها تُحسب، فتُعلن وتنكشف كلها.
 */
function equalsEarlier(d: DeclaredProjects, earlier: DeclaredProjects[]): boolean {
  const best = (x: DeclaredProjects) => x.projects.reduce((a, b) => (compareProjects(b, a) > 0 ? b : a));
  if (!d.projects.length) return false;
  const opp = earlier.filter((e) => teamOf(e.seat) !== teamOf(d.seat) && e.projects.length > 0);
  if (!opp.some((e) => compareProjects(best(d), best(e)) === 0)) return false;
  // فريقك فايز أصلاً بمشروع أقوى من مشاريع الخصم (مثل خمسين شريكك): مشاريع فريقك كلها تنحسب، فينعلن
  const mine = [d, ...earlier.filter((e) => teamOf(e.seat) === teamOf(d.seat) && e.projects.length > 0)].map(best);
  const ourBest = mine.reduce((a, b) => (compareProjects(b, a) > 0 ? b : a));
  const theirBest = opp.map(best).reduce((a, b) => (compareProjects(b, a) > 0 ? b : a));
  return compareProjects(ourBest, theirBest) <= 0;
}

/** يطبق حركة ويرجع نصوص الإعلانات المناسبة لكل اللاعبين. */
/**
 * الأصوات المنطوقة للمزايدة والدبل (يشغّلها التطبيق بالترتيب): مفاتيح ملفات صوتية بشرية
 * pass/wala/sun/hokm/hokm2/ashkal/qablak/double/three/four/gahwa/locked/open
 */
export type Voice = 'pass' | 'wala' | 'sun' | 'hokm' | 'hokm2' | 'ashkal' | 'qablak' | 'double' | 'three' | 'four' | 'gahwa' | 'locked' | 'open' | 'confirm' | `hokm2-${Suit}`
  /** أول (بداية الجولة)، ثاني (الكل قال بس في اللفة الأولى)، ورق (الكل قال بس مرتين: إعادة توزيع) */
  | 'first' | 'second' | 'paper'
  /** سوا */
  | 'sawa'
  /** «إكة»: في الحكم بدأت الأكلة بورقة صارت الأكبر في نوعها (اللي فوقها نزل كله) — شريكك ما يقطعها */
  | 'ekka';
const BID_VOICE: Partial<Record<Bid['type'], Voice>> = { sun: 'sun', hokm: 'hokm', secondHokm: 'hokm2', ashkal: 'ashkal', qablak: 'qablak', confirmHokm: 'confirm', double: 'double' };
const DOUBLE_VOICE: Record<string, Voice> = { دبل: 'double', ثري: 'three', فور: 'four', قهوة: 'gahwa' };

/** المهلة بين شراء حكم أو صن وانتقال الدور */
const HOLD_BIDS = new Set<Bid['type']>(['hokm', 'secondHokm', 'sun', 'ashkal', 'qablak', 'confirmHokm']);
export const DECISION_GAP_MS = 1500;
/** بعد كل توزيع: ثانية ونص قبل ما يبدأ الدور عند أحد، عشان تنسمع ورقة الأرض كاملة */
export const DEAL_GAP_MS = 1500;
/** كشف المشروع في اللفة الثانية: كم يوقف الدور عند صاحبه قبل ما يلعب (عشان الكل يشوف المشروع) */
export const REVEAL_GAP_MS = 3000;
/** الأكلة المكتملة تبقى ظاهرة في التطبيقات ثانية ونص (والمشروع يظهر بعدها) */
const TRICK_SHOW_MS = 1500;

/** جاء دور صاحب مشروع في اللفة الثانية (وما لعب بعد): إعلان أوراق مشروعه، أو إلغاؤه */
function revealProject(t: TableData, before: GameState, after: GameState): { seat: Seat; events: string[]; cancelled?: true } | null {
  if (after.phase !== 'playing' || after.trickNo !== 1 || !after.projects) return null;
  const seat = after.turn;
  if (before.trickNo === 1 && before.turn === seat) return null;
  if (after.trick.some((p) => p.seat === seat)) return null;
  const d = after.declared.find((x) => x.seat === seat);
  if (!d) return null;
  const who = nameOf(t, seat);
  // مشروع الفريق الفائز ينكشف دائماً (كل مشاريعه محسوبة)
  if (after.projects.winningTeam === teamOf(seat)) {
    return { seat, events: d.projects.map((p) => `مشروع ${who}: ${PROJECT_NAMES[p.kind]} — ${p.cards.map(cardLabel).join('، ')}`) };
  }
  // مساوٍ لمشروع خصم سبقه: ما انعلن أصلاً، فما نقول «أُلغي»
  if (equalsEarlier(d, after.declared.slice(0, after.declared.indexOf(d)))) return null;
  return { seat, events: [`أُلغي مشروع ${who}`], cancelled: true };
}

/**
 * «إكة»: في الحكم، أول ورقة في الأكلة من نوع غير الحكم (غير الإكة نفسها) وكل الأوراق الأكبر منها في نوعها
 * نزلت قبل (ما هي في يد أي أحد)، فصارت هي الأكبر وتاكل — يسمعها شريكك فما يقطعها بالحكم.
 */
export function isBossLead(g: GameState, card: Card): boolean {
  const c = g.contract;
  if (g.phase !== 'playing' || !c || c.mode !== 'hokm' || card.suit === c.trump || card.rank === 'A' || g.trick.length > 0) return false;
  const higher = SUN_ORDER.slice(0, SUN_ORDER.indexOf(card.rank));
  return !g.hands.some((h) => h.some((x) => x.suit === card.suit && higher.includes(x.rank)));
}

/** مهلة التوزيع: ما أحد يلعب ولا ينعلن دور أحد لين تخلص */
export function withDealHold(t: TableData, now = Date.now()): TableData {
  return t.game ? { ...t, hold: { until: now + DEAL_GAP_MS, seat: t.game.turn, deal: true } } : t;
}
/** هل الدور ما زال موقوفاً عند صاحب القرار الأخير */
export const holding = (t: TableData, now = Date.now()) => !!t.hold && now < t.hold.until;

/** كشف الأوراق بعد «سوا» قبل ما تنحسب الصكة (مع القيد ١٥ ثانية: الخصم يقدر يسجّل «سوا غلط») */
export const SAWA_SHOW_MS = 2000;
export const SAWA_SHOW_QAID_MS = 15000;

/** القيد الحر: كم ثانية عند المسجّل يحدد النوع والورقة */
export const FREE_QAID_MS = 15000;

export function applyWithEvents(t: TableData, action: Action, rng: Rng, now = Date.now()): { table: TableData; events: string[]; voices?: Voice[] } {
  const before = t.game!;
  // تسجيلة (القيد العادي والحر): ضغط اسم اللاعب — اللعب يوقف عند الكل ويمشي وقت المسجّل. وفي الحر تنكشف له (بس) الأوراق
  if (action.type === 'qaidOpen') {
    if (t.pick) throw new IllegalAction(`${nameOf(t, t.pick.seat)} يسجّل الحين`);
    applyAction(before, action);
    const until = now + FREE_QAID_MS;
    return {
      table: { ...t, pick: { seat: action.seat, target: action.target, until }, hold: { until, seat: before.turn } },
      events: [`${nameOf(t, action.seat)} يسجّل على ${nameOf(t, action.target)}، اللعب متوقف`],
    };
  }
  if (action.type === 'qaid' && action.kind === 'badProject' && !before.pickProject) throw new IllegalAction('المشاريع تنفرش لحالها');
  if (action.type === 'qaid' && before.freeQaid) {
    if (t.pick && t.pick.seat !== action.seat) throw new IllegalAction(`${nameOf(t, t.pick.seat)} يسجّل الحين`);
    // بعد ما انكشفت له الأوراق: النوع مع الورقة بس. وبدون ما تنكشف: الأنواع اللي ما تحتاج ورقة بس
    const needs = FREE_QAID_KINDS.includes(action.kind);
    if (t.pick ? action.kind !== 'none' && (!needs || !action.card || action.target !== t.pick.target) : needs || action.kind === 'none') throw new IllegalAction('حدد نوع الغلط والورقة');
  }
  // القيد العادي: فلان يختار نوع الغلط الحين، فما أحد غيره يسجّل
  if (action.type === 'qaid' && !before.freeQaid && t.pick) {
    if (t.pick.seat !== action.seat) throw new IllegalAction(`${nameOf(t, t.pick.seat)} يسجّل الحين`);
    if (action.target !== t.pick.target) throw new IllegalAction('اختر نوع الغلط');
  }
  // التسجيلة على «سوا غلط»: الطاولة تعرف مين أوراقه مكشوفة الحين
  if (action.type === 'qaid') action = { ...action, sawaSeat: t.sawa?.seat ?? null };
  let after = applyAction(before, action);
  // «سوا» انحسبت بعد مهلة الكشف (١٥ ثانية مع القيد، والتسجيلة كانت متاحة فيها): ما نعطي مهلة تسجيلة ثانية (١٠ ثواني)
  // فوقها، فالصكة الجاية تبدأ بعد الـ٨ ثواني العادية بس
  if (action.type === 'sawa' && t.sawa && after.qaidLate && !after.qaidResult) {
    const { qaidLate: _ql, ...g2 } = after; void _ql;
    after = g2 as GameState;
  }
  // «سوا»: أول شي تنكشف أوراق الكل الباقية ثانيتين (الصكة ما تنحسب الحين)، وبعدها الخطوة التلقائية تحسبها
  if (action.type === 'sawa' && !t.sawa) {
    return {
      table: { ...t, sawa: { seat: action.seat, hands: before.hands.map((h) => [...h]) }, hold: { until: now + (before.qaid ? SAWA_SHOW_QAID_MS : SAWA_SHOW_MS), seat: action.seat } },
      // قارئ الشاشة يقرأ كل الأوراق اللي انكشفت: صاحب السوا أول، ثم الباقين بالترتيب
      events: [
        `${nameOf(t, action.seat)}: سوا — ${before.hands[action.seat].map(cardLabel).join('، ')}`,
        ...[1, 2, 3].map((k) => nextSeat(action.seat, k)).filter((s) => before.hands[s].length)
          .map((s) => `أوراق ${nameOf(t, s)}: ${before.hands[s].map(cardLabel).join('، ')}`),
      ],
      voices: ['sawa'],
    };
  }
  const events: string[] = [];
  const voices: Voice[] = [];
  let history: HandRecord[] | undefined;
  /** صاحب المشروع اللي انكشف الحين (يوقف الدور عنده) */
  let reveal: Seat | null = null;
  const who = 'seat' in action ? nameOf(t, action.seat) : '';
  /** نهاية الصكة: سجل الجولة والنتيجة (بعد آخر ورقة، أو بعد «سوا») */
  const handEnd = () => {
    // (التسجيلة بعد آخر أكلة: نتيجة الصكة تتبدل بدل ما ينضاف سطر جديد)
    if (after.lastHand && after.lastHand !== before.lastHand) {
      const r = after.lastHand;
      const c = after.contract!;
      const buyerTeam = teamOf(c.buyer);
      // أبناط الأوراق مع الأرض كما هي (الصن من 130)، والمشاريع منفصلة
      const abnat = r.cardAbnat ?? r.abnat ?? [0, 0];
      const level = after.doubling.level;
      const record: HandRecord = {
        match: t.matchNo ?? 1,
        teams: [teamName(t, 0), teamName(t, 1)], contract: contractText(after), level, gahwa: after.doubling.gahwa,
        buyer: nameOf(t, c.buyer), buyerTeam, abnat, projects: r.projectPoints ?? [0, 0], points: r.points, buyerFailed: r.buyerFailed, kaboot: r.kaboot,
      };
      const q = after.qaidResult;
      if (q && q !== before.qaidResult) record.qaid = { by: nameOf(t, q.by), target: nameOf(t, q.target), kind: QAID_NAMES[q.kind], correct: q.correct };
      history = before.lastHand ? [...(t.history ?? []).slice(0, -1), record] : [...(t.history ?? []), record];
      // يُنطق نقاط كل فريق فقط — الفائز والأبناط وباقي التفاصيل في السجل
      events.push(`انتهت الصكة. نتيجة الصكة: ${teamName(t, 0)} ${r.points[0]}، ${teamName(t, 1)} ${r.points[1]}`);
      events.push(`المجموع: ${after.scores[0]} مقابل ${after.scores[1]}`);
      // القيد والقطع: الفوز ما ينعلن لين تخلص مهلة التسجيلة (عشر ثواني)، عشان اللي يبي يسجّل يلحق
      if (after.outcome.status === 'won' && qaidWindow(after)) events.push('باقي عشر ثواني للتسجيلة قبل إعلان النتيجة');
      else if (after.outcome.status === 'won') events.push(`انتهت المباراة — فاز ${teamName(t, after.outcome.winner)}`);
      if (after.outcome.status === 'tiebreak') events.push('تعادل — جولة فاصلة');
    }
  };

  switch (action.type) {
    case 'bid': {
      // إعلانات قصيرة بما حدث فقط (اشترى، أكد، بس) — بلا "بانتظار" ولا "من عليه القرار"
      // اختيار نوع الحكم الثاني: «حكم ثاني هاص» وغيره
      const v: Voice | undefined = action.bid.type === 'pass' ? (before.bidRound === 2 ? 'wala' : 'pass')
        : action.bid.type === 'hokm' && before.secondHokm ? `hokm2-${action.bid.suit}` : BID_VOICE[action.bid.type];
      if (v) voices.push(v);
      const bought = !before.contract && after.contract;
      if (bought) {
        const c = after.contract!;
        events.push(action.bid.type === 'confirmHokm'
          ? `${nameOf(t, c.buyer)} أكد الحكم، ${contractText(after)}`
          : `${nameOf(t, c.buyer)} اشترى ${contractText(after)}`);
        if (c.qabaTo !== c.buyer) events.push(`ورقة الأرض لـ${nameOf(t, c.qabaTo)}`);
        // دبل قبل تأكيد الحكم: الحكم لصاحبه، ثم إعلان الدبل
        if (action.bid.type === 'double') events.push(`${who} اشترى دبل`);
      } else if (action.bid.type === 'confirmHokm') {
        events.push(`${who} أكد الحكم`);
      } else {
        events.push(`${who} ${bidText(action.bid, before.bidRound)}`);
      }
      if (needsRedeal(after) && after.waraqBy === undefined) { events.push('الكل مرّ مرتين — صكة، إعادة توزيع'); voices.push('paper'); }
      // الكل قال بس في اللفة الأولى: تبدأ اللفة الثانية
      else if (before.bidRound === 1 && after.bidRound === 2 && after.phase === 'bidding') voices.push('second');
      break;
    }
    case 'double': {
      const d = after.doubling;
      const label = d.gahwa ? 'قهوة' : ({ 2: 'دبل', 3: 'ثري', 4: 'فور' } as const)[d.level as 2 | 3 | 4];
      events.push(`${who} اشترى ${label}`);
      voices.push(DOUBLE_VOICE[label]);
      if (d.lockPending == null && after.contract!.mode === 'hokm' && !d.gahwa) {
        events.push(d.locked ? 'مقفل' : 'مفتوح');
        voices.push(d.locked ? 'locked' : 'open');
      }
      break;
    }
    case 'doubleLock': {
      events.push(after.doubling.locked ? `${who}: مقفل` : `${who}: مفتوح`);
      voices.push(after.doubling.locked ? 'locked' : 'open');
      break;
    }
    case 'doublePass':
      voices.push('pass');
      break;
    case 'declareProject': {
      const mine = after.declared.find((d) => d.seat === action.seat)!;
      // كل مشروع ينعلن، حتى لو خصم قبله عنده مشروع بنفس قوته (ينعلن بس وما ينكشف: الكشف للأقوى)
      events.push(`${who}: مشروع ${mine.projects.map((p) => PROJECT_NAMES[p.kind]).join(' و')}`);
      break;
    }
    case 'declareBaloot':
      events.push(`${who}: بلوت`);
      break;
    case 'declareKind':
      events.push(`${who}: مشروع ${PROJECT_NAMES[action.kind]}`);
      break;
    case 'showProject': {
      const p = (after.qaidProjects ?? []).filter((x) => x.seat === action.seat && x.shown).pop();
      events.push(`${who} فرش ${p ? `مشروع ${PROJECT_NAMES[p.kind]}` : 'مشروعه'}: ${(p?.cards ?? action.cards ?? []).map(cardLabel).join('، ') || 'ما معه المشروع اللي أعلنه'}`);
      // فرش فريق المشروع الأقوى: مشاريع الفريق الثاني تنلغي
      for (const x of after.qaidProjects ?? []) if (qaidCancelled(after, x) && !qaidCancelled(before, x)) events.push(`أُلغي مشروع ${nameOf(t, x.seat)}`);
      break;
    }
    case 'qaid': {
      const r = after.qaidResult!;
      if (action.kind === 'none') events.push(`خلص وقت ${who} وما اختار — تسجيلة غلط`);
      else events.push(`${who} سجّل على ${nameOf(t, action.target)}: ${QAID_NAMES[action.kind]}${r.card ? `، ${cardLabel(r.card)}` : ''} — ${r.correct ? 'تسجيلة صحيحة' : 'تسجيلة غلط'}`);
      handEnd();
      break;
    }
    case 'waraq':
      if (action.call) { events.push(`${who}: ورق — يعاد التوزيع${after.redealSame ? '' : ' من الموزع اللي بعده'}`); voices.push('paper'); }
      else events.push(`${who}: بس`);
      break;
    case 'sawa': {
      // سوا (بعد كشف الأوراق): تنلعب وتنحسب الأكلات الباقية لفريقه وتنتهي الصكة
      handEnd();
      break;
    }
    case 'play': {
      // إعلان المشروع التلقائي قبل الورقة
      const newly = after.declared.find((d) => d.seat === action.seat && !before.declared.some((b) => b.seat === action.seat));
      // كل مشروع ينعلن، حتى لو خصم قبله عنده مشروع بنفس قوته (ينعلن بس وما ينكشف: الكشف للأقوى)
      if (newly) events.push(`${who}: مشروع ${newly.projects.map((p) => PROJECT_NAMES[p.kind]).join(' و')}`);
      events.push(`${who}: ${cardLabel(action.card)}`);
      if (isBossLead(before, action.card)) voices.push('ekka');
      // البلوت تلقائي مع الورقة الثانية منه (الشايب أو البنت)
      if (after.balootSeat !== null && before.balootSeat === null) events.push(`${who}: بلوت`);
      // آخر أكلة في الصكة: بعد ما يلعب أولهم، أوراق الباقين (ورقة وحدة مع كل واحد) تنزل تلقائياً وتنقرأ كلها
      // (إلا لو المالك قفل «السحب التلقائي للورقة الأخيرة» في خيارات المباراة)
      while (!t.autoLastOff && after.phase === 'playing' && after.trickNo === 7 && after.trick.length > 0 && after.hands[after.turn].length === 1) {
        const seat = after.turn;
        const card = after.hands[seat][0];
        const prev = after;
        after = applyAction(after, { type: 'play', seat, card });
        events.push(`${nameOf(t, seat)}: ${cardLabel(card)}`);
        if (after.balootSeat !== null && prev.balootSeat === null) events.push(`${nameOf(t, seat)}: بلوت`);
      }
      if (after.lastTrick && after.trickNo !== before.trickNo) {
        events.push(`الأكلة لـ${nameOf(t, after.lastTrick.winner)}`);
      }
      // القيد مع الإعلان اليدوي: المشاريع اللي فات وقت فرشها تنلغي، ولو فريق المشروع الأقوى ما فرش
      // في اللفة الثانية يحق للفريق الثاني يفرش في اللفة الثالثة
      if (kindDeclare(after) && before.trickNo !== after.trickNo) {
        for (const p of after.qaidProjects ?? []) if (qaidCancelled(after, p) && !qaidCancelled(before, p)) events.push(`أُلغي مشروع ${nameOf(t, p.seat)}`);
        if (after.trickNo === 2 && qaidSpreadTeam(after) !== null) {
          for (const p of after.qaidProjects ?? []) if (canShowProject(after, p.seat) && !events.some((e) => e.endsWith(nameOf(t, p.seat)))) {
            events.push(`${nameOf(t, p.seat)} يقدر يفرش مشروعه`);
          }
        }
      }
      // كشف المشروع في اللفة الثانية: أول ما يجي دور صاحبه (قبل ما يلعب ورقته) تُنطق أوراق مشروعه
      // (أو يُعلن إلغاؤه إن كان مشروع الفريق الآخر أقوى)، ويوقف الدور عنده لحظات عشان الكل يشوفه
      const shown = revealProject(t, before, after);
      // المشروع الملغي (مشروع الخصم أقوى) يُعلن بس، بدون مهلة: صاحبه يلعب على طول
      if (shown) { events.push(...shown.events); if (!shown.cancelled) reveal = shown.seat; }
      handEnd();
      break;
    }
  }
  void rng;
  // كشف مشروع: الدور يوقف عند صاحبه ٣ ثواني قبل ما يقدر يلعب
  if (reveal !== null && after.phase === 'playing') {
    const { hold: _o, ...rest0 } = t;
    void _o;
    return { table: { ...rest0, game: after, ...(history ? { history } : {}), hold: { until: now + REVEAL_GAP_MS + (before.trickNo !== after.trickNo ? TRICK_SHOW_MS : 0), seat: reveal } }, events, ...(voices.length ? { voices } : {}) };
  }
  // ثانية ونص بعد شراء حكم أو صن (أو أشكل/قبلك/تأكيد الحكم) قبل ما ينتقل الدور لمن بعده يختار — لا بعد «بس» ولا الدبل ولا لعب الورق
  const decision = action.type === 'bid' && HOLD_BIDS.has(action.bid.type);
  const hold = decision && after.phase !== 'matchOver' && !needsRedeal(after) ? { until: now + DECISION_GAP_MS, seat: action.seat } : undefined;
  const { hold: _old, sawa: _sawa, pick: _pick, ...rest } = t;
  void _old; void _sawa; void _pick;
  return { table: { ...rest, game: after, ...(history ? { history } : {}), ...(hold ? { hold } : {}) }, events, ...(voices.length ? { voices } : {}) };
}

// ───── الخطوة التلقائية التالية (روبوت أو توزيع) ─────

export type AutoStep =
  | { kind: 'bot'; seat: Seat; action: Action; delayMs: number }
  | { kind: 'redeal'; delayMs: number }
  | { kind: 'nextHand'; delayMs: number }
  /** القيد والقطع: نهاية المباراة، مهلة التسجيلة (عشر ثواني) خلصت */
  | { kind: 'closeQaid'; delayMs: number }
  /** القيد الحر: خلص وقت المسجّل */
  | { kind: 'pickTimeout'; delayMs: number }
  /** دومينو أو جاكارو: دور روبوت أو صكة جديدة */
  | { kind: 'other'; delayMs: number };

/** القيد والقطع: مهلة التسجيلة بعد آخر أكلة في المباراة */
export const QAID_LATE_MS = 10_000;

/** ما الذي يجب أن يحدث تلقائياً بعد الآن؟ (null = ننتظر لاعباً بشرياً) */
export function nextAutoStep(t: TableData, rng: Rng, now = Date.now()): AutoStep | null {
  if (t.domino || t.jackaroo || t.ludo || t.cards) {
    const delayMs = otherAutoDelay(t, rng);
    return delayMs === null ? null : { kind: 'other', delayMs };
  }
  const g = t.game;
  // خلص وقت المسجّل وما اختار (تنحسب عليه)
  if (g && t.pick) return { kind: 'pickTimeout', delayMs: Math.max(0, t.pick.until - now) };
  // القيد والقطع: بعد آخر أكلة في المباراة، زر التسجيلة يبقى عشر ثواني ثم ينقفل
  if (g && g.phase === 'matchOver' && g.qaidLate && !g.qaidResult) return { kind: 'closeQaid', delayMs: QAID_LATE_MS };
  if (!g || g.phase === 'matchOver') return null;
  if (needsRedeal(g)) return { kind: 'redeal', delayMs: 2500 };
  // بين نهاية الجولة والجولة اللي بعدها 8 ثوانٍ
  // (القيد والقطع: ٧ ثواني زيادة بعد آخر أكلة عشان التسجيلة، المجموع ١٥)
  if (handOver(g)) return { kind: 'nextHand', delayMs: g.qaidLate && !g.qaidResult ? 15000 : 8000 };
  // «سوا» انكشفت أوراقه: تنحسب الصكة بعد ما تخلص مهلة الكشف
  if (t.sawa) return { kind: 'bot', seat: t.sawa.seat, action: { type: 'sawa', seat: t.sawa.seat }, delayMs: 0 };
  // نعطي الأولوية لمن عليه الدور، ثم إعلان البلوت لأي روبوت
  const order: Seat[] = [];
  if (g.phase === 'doubling') {
    for (const s of [0, 1, 2, 3] as Seat[]) if (isDoublingTurn(g, s) || isLockChoiceTurn(g, s)) order.push(s);
  } else {
    order.push(g.turn, nextSeat(g.turn), nextSeat(g.turn, 2), nextSeat(g.turn, 3));
  }
  for (const seat of order) {
    if (!t.seats[seat]?.isBot) continue;
    const action = botAction(g, seat);
    if (action) return { kind: 'bot', seat, action, delayMs: balootPace(g, seat, action, rng) };
  }
  return null;
}

/** وقت تفكير الروبوت في البلوت مثل اللاعب الحقيقي */
function balootPace(g: GameState, seat: Seat, action: Action, rng: Rng): number {
  switch (action.type) {
    // «بس» و«ولا» أسرع، والشراء (حكم، صن، أشكل، تأكيد...) ياخذ تفكير
    case 'bid': return action.bid.type === 'pass' ? human(rng, 2000, 3800) : human(rng, 3000, 5500);
    case 'double': return human(rng, 2600, 4800);
    case 'doublePass': return human(rng, 1600, 3000);
    case 'doubleLock': return human(rng, 2000, 3600);
    case 'play': {
      const options = legalCardsFor(g, seat).length;
      if (options <= 1) return human(rng, 1400, 2400); // ورقة وحدة مسموحة
      if (g.trickNo >= 7) return human(rng, 1300, 2200); // آخر أكلة
      // بعد آخر ورقة في الأكلة تبقى الأكلة ظاهرة ٣ ثواني قبل ما تنسحب: الروبوت ما يبدأ الأكلة الجاية قبلها
      if (!g.trick.length && g.trickNo > 0) return human(rng, 1900, 3200); // بعد ما تنسحب الأكلة (ثانية ونص)
      if (!g.trick.length) return human(rng, 2200, 4200); // بداية الأكلة
      return human(rng, 1800, 3600);
    }
    default: return human(rng, 900, 1600); // إعلان مشروع أو بلوت
  }
}

export function runAutoStep(t: TableData, step: AutoStep, rng: Rng): { table: TableData; events: string[]; voices?: Voice[] } {
  if (step.kind === 'other') return runOtherAuto(t, rng);
  if (step.kind === 'redeal') {
    const table = withDealHold({ ...t, game: redeal(t.game!, rng) });
    return { table, events: ['توزيع جديد', dealAnnouncement(table)], voices: ['first'] };
  }
  if (step.kind === 'pickTimeout') {
    const p = t.pick!;
    // توقف القيد وهو يختار (دخل لاعب غير مشترك): نقفل الشاشة ويكمل اللعب
    if (!t.game?.qaid || !qaidTargets(t.game, p.seat).includes(p.target)) {
      const { pick: _p, hold: _h, ...rest } = t; void _p; void _h;
      return { table: rest, events: [] };
    }
    return applyWithEvents(t, { type: 'qaid', seat: p.seat, target: p.target, kind: 'none' }, rng);
  }
  if (step.kind === 'closeQaid') {
    const { qaidLate: _q, ...game } = t.game!; void _q;
    // خلصت مهلة التسجيلة: الحين ينعلن الفائز
    const won = game.outcome.status === 'won' ? [`انتهت المباراة — فاز ${teamName(t, (game.outcome as { winner: Team }).winner)}`] : [];
    return { table: { ...t, game: game as GameState }, events: won };
  }
  if (step.kind === 'nextHand') {
    const table = withDealHold({ ...t, game: nextHand(t.game!, rng) });
    return { table, events: ['صكة جديدة', dealAnnouncement(table)], voices: ['first'] };
  }
  return applyWithEvents(t, step.action, rng);
}

// ───── ما يراه كل شخص (بدون كشف أوراق الآخرين) ─────

export interface GameView {
  phase: GameState['phase'];
  dealer: Seat;
  scores: [number, number];
  turn: Seat;
  /** مهلة ما بعد التوزيع: الدور ما بدأ بعد (التطبيق ما يعلن «دور فلان» لين تخلص) */
  dealing: boolean;
  qaba: Card | null;
  bidRound: 1 | 2;
  hokmBid: GameState['hokmBid'];
  /** من اشترى الحكم الثاني (قبل وبعد ما يحدد اللون) */
  secondHokmSeat: Seat | null;
  /** شراء ما تأكد بعد (قبل ما يصير عقد): مين اشترى وعلى وش — للإيماءة «فلان اشترى حكم» */
  pendingBuy: { seat: Seat; kind: 'hokm' | 'sun' | 'ashkal' | 'secondHokm'; qablak?: true } | null;
  /** «سوا»: أوراق الكل الباقية مكشوفة (كل لاعب قدامه أوراقه) لين تنحسب الصكة */
  sawaReveal: { seat: Seat; hands: Card[][] } | null;
  contract: GameState['contract'];
  doubling: GameState['doubling'];
  trick: GameState['trick'];
  lastTrick: GameState['lastTrick'];
  trickNo: number;
  tricksWon: [number, number];
  lastHand: GameState['lastHand'];
  /** شاشة النقاط بين الجولتين (تطلع مع lastHand) */
  roundResult?: RoundResult;
  outcome: GameState['outcome'];
  handCounts: number[];
  myHand: Card[];
  /** أوراقك الثمان كاملة (حتى اللي لعبتها) — تجي بس لما تقدر تفرش مشروعك */
  myInitial?: Card[];
  balootSeat: Seat | null;
  /** الأكلة اللي انعلن فيها البلوت: يطلع في القراءة بس خلالها */
  balootTrick: number | null;
  projects: GameState['projects'];
  /** cards: أوراق كل مشروع (بعد الأكلة الأولى فقط) */
  declared: { seat: Seat; kinds: string[]; cards?: string[]; faces?: Card[]; cancelled?: boolean }[];
  kindDeclared: { seat: Seat; kind: string }[];
  qaidResult: { correct: boolean; by: Seat; target: Seat; free?: true; kind?: string; card?: Card } | null;
  /** القيد الحر: مين يسجّل الحين (tricks وhands للمسجّل بس) */
  qaidPick: { seat: Seat; target: Seat; remainingMs: number; tricks?: GameState['trick'][]; hands?: Card[][] } | null;
  actions: {
    bids: Bid[];
    double: ReturnType<typeof availableDouble>;
    canPassDouble: boolean;
    /** أعلنتَ الدبل: اختر مقفل أو مفتوح */
    chooseLock: boolean;
    legal: Card[];
    canProject: boolean;
    canBaloot: boolean;
    canSawa: boolean;
    declareKinds: string[];
    canShowProject: boolean;
    qaidTargets: number[];
    /** «ورق»: الزر يطلع، وwaraqDecision = دورك في نافذة ما بعد الشراء (بس أو ورق) */
    canWaraq: boolean;
    waraqDecision: boolean;
  };
}

export interface TableView {
  id: string;
  ownerUid: string;
  isPrivate: boolean;
  mySeat: Seat | null;
  /** away: انقطع اتصاله ومقعده محجوز (awayUntil = متى يحل الروبوت مكانه) */
  seats: ({ username: string; isBot: boolean; away?: boolean; awayUntil?: number } | null)[];
  /** معرّفات الجالسين (لترتيب المقاعد من قبل المالك) — فارغ للمقعد الفارغ */
  seatUids: string[];
  spectators: { uid: string; username: string }[];
  /** من في المحادثة الصوتية */
  voice: { uid: string; username: string; sessionId: string; muted: boolean; mic: boolean; blocked?: boolean }[];
  /** من كتمهم المالك في المحادثة الصوتية */
  voiceBlocked?: string[];
  game: GameView | null;
  kind: GameKind;
  variant: GameVariant;
  /** خيارات اللعبة (لصفحة المقاعد): فرق، كمبلكس، هدف الدومينو */
  options: { teams: boolean; complex: boolean; target: number; twos: boolean; level: number };
  /** أدوات خيارات الألعاب الجديدة (التطبيق يرسمها كما هي) */
  optControls: OptControl[];
  /** اسم مالك الطاولة (يتحدث مع تغيّر المالك) */
  ownerName: string;
  /** اسم الطاولة (للمشترك)، فاضي = بدون اسم */
  title: string;
  /** خيارات مباراة البلوت الشغالة */
  manualProjects: boolean;
  qaid: boolean;
  freeQaid: boolean;
  pickProject: boolean;
  /** زر سوا مسموح في هالمباراة */
  sawaOn: boolean;
  pinned: boolean;
  /** صاحب الطاولة الثابتة الأصلي: مين يقدر يشوفها من أصدقائه (له بس) */
  pinnedOwner: boolean;
  pinnedViewers: string[];
  allPro: boolean;
  /** الدومينو والجاكارو: الحالة كاملة مع إخفاء قطع/أوراق الآخرين */
  domino: DominoState | null;
  jackaroo: JackarooState | null;
  /** لودو: لا شيء مخفي (النرد يرميه الخادم) */
  ludo: LudoState | null;
  /** ألعاب الورق الجديدة: اللعبة وما يشوفه هالاعب بس (أوراقه وأزراره ونصوص قارئ الشاشة) */
  cards: { game: string; over: boolean; ui: CardsUi; fx?: CardsFx } | null;
  /** البولينج: المباراة (رقمها لغرفة الرميات) وكورة كل مقعد */
  bowling: BowlingTable | null;
  bowlingBalls: string[];
  /** مساعدات العرض للدومينو والجاكارو واللودو (التطبيقات الأصلية) */
  ui: DominoUi | JackarooUi | LudoUi | null;
  /** كم لاعب يقدر يبدأ اللعبة (البلوت والجاكارو 4، الدومينو 2 أو 4، اللودو 2 أو 3 أو 4) */
  startCounts: number[];
  /** مؤقت الدور: limit = الثواني المختارة (٠ = بدون)، seat = اللي عليه الوقت، remainingMs = الباقي له */
  clock: { limit: number; seat: number | null; remainingMs: number | null };
  /** ساعة الشطرنج: الباقي لكل لون [الأبيض، الأسود] بالملي ثانية لحظة الإرسال، ومين ساعته تمشي */
  chessClock: { mins: number; left: [number, number]; side: 0 | 1 | null } | null;
  /** سجل الدومينو لكل جولة */
  dominoLog: { hand: number; lines: string[] }[];
  /** سجل اللودو */
  ludoLog: string[];
  /** سجل صكات المباراة الحالية */
  history: HandRecord[];
}

/** الشراء الحالي قبل ما يتأكد: صن/أشكل (يمكن ياخذه اللي قبله)، حكم ثاني، أو حكم */
function pendingBuy(g: GameState): GameView['pendingBuy'] {
  if (g.contract) return null;
  if (g.sunClaim) return { seat: g.sunClaim.caller, kind: g.sunClaim.ashkal ? 'ashkal' : 'sun', ...(g.sunClaim.qablak ? { qablak: true as const } : {}) };
  if (g.secondHokm) return { seat: g.secondHokm.seat, kind: 'secondHokm' };
  if (g.hokmBid) return { seat: g.hokmBid.seat, kind: 'hokm' };
  return null;
}

export function viewFor(t: TableData, uid: string): TableView {
  const mySeat = seatOf(t, uid);
  const g = t.game;
  let game: GameView | null = null;
  if (g) {
    const held = holding(t);
    const playing = mySeat !== null && !held && !t.pick && !handOver(g);
    game = {
      phase: g.phase, dealer: g.dealer, scores: g.scores, turn: held ? t.hold!.seat : g.turn, dealing: held && !!t.hold!.deal, qaba: g.qaba, bidRound: g.bidRound,
      hokmBid: g.hokmBid, secondHokmSeat: g.secondHokm?.seat ?? null, pendingBuy: pendingBuy(g), sawaReveal: t.sawa ?? null, contract: g.contract, doubling: g.doubling, trick: g.trick, lastTrick: g.lastTrick,
      // مهلة التسجيلة: النتيجة (الفائز) ما تطلع لين تخلص
      trickNo: g.trickNo, tricksWon: g.tricksWon, lastHand: g.lastHand, ...(g.lastHand ? { roundResult: roundResult(g)! } : {}), outcome: qaidWindow(g) ? { status: 'ongoing' } as GameState['outcome'] : g.outcome,
      handCounts: g.hands.map((h) => h.length),
      myHand: mySeat !== null ? g.hands[mySeat] : [],
      ...(mySeat !== null && canShowProject(g, mySeat) ? { myInitial: g.initialHands[mySeat].filter((c) => !(g.qaidProjects ?? []).some((p) => p.seat === mySeat && p.cards?.some((u) => u.suit === c.suit && u.rank === c.rank))) } : {}),
      balootSeat: g.balootSeat,
      balootTrick: g.balootTrick ?? null,
      projects: g.trickNo > 0 ? g.projects : null,
      // نوع المشروع يُعلن مع أول ورقة لصاحبه، وأوراقه تُكشف في اللفة الثانية بعد أن يلعب صاحبه
      // مشروع بنفس قوة مشروع خصم أُعلن قبله: يظهر إعلانه، وأوراقه ما تنكشف (الكشف لمشروع الأسبق)
      // القيد مع الإعلان اليدوي: المشروع ينكشف أول ما يفرشه صاحبه (أوراقه قدام الكل)، والإلغاء بعد ما تنحسب المشاريع
      declared: kindDeclare(g) ? [
        // المشاريع اللي انلغت (فات وقت فرشها، أو فرش فريق المشروع الأقوى)
        ...(g.trickNo >= 1 ? (g.qaidProjects ?? []).filter((p) => qaidCancelled(g, p))
          .map((p) => ({ seat: p.seat, kinds: [PROJECT_NAMES[p.kind]], cards: undefined, faces: [] as Card[], cancelled: true as const })) : []),
        ...(g.qaidProjects ?? []).filter((p) => p.shown && p.cards).map((p) => {
        // المفروش ينكشف قدام الكل على طول؛ «أُلغي» بس بعد ما تنحسب المشاريع ويطلع مشروع الفريق الثاني أقوى
        const lost = !!g.projects && g.projects.winningTeam !== teamOf(p.seat);
        return {
          seat: p.seat,
          kinds: [PROJECT_NAMES[p.kind]],
          cards: [p.cards!.map(cardLabel).join('، ')],
          faces: p.cards!,
          cancelled: lost ? true : undefined,
        };
      })] : g.declared.map((d) => {
        // تنكشف أول ما يجي دور صاحبها في اللفة الثانية (قبل ما يلعب)
        const shown = g.trickNo > 1 || (g.trickNo === 1 && (g.trick.some((p) => p.seat === d.seat) || g.turn === d.seat));
        const won = g.projects?.winningTeam === teamOf(d.seat);
        return {
          seat: d.seat,
          kinds: d.projects.map((p) => PROJECT_NAMES[p.kind]),
          cards: shown && won ? d.projects.map((p) => p.cards.map(cardLabel).join('، ')) : undefined,
          // أوراق المشروع نفسها (للعرض قدام صاحبه في التطبيق)
          faces: shown && won ? d.projects.flatMap((p) => p.cards) : undefined,
          cancelled: shown && !won ? true : undefined,
        };
      }),
      actions: {
        bids: playing ? availableBids(g, mySeat) : [],
        double: playing ? availableDouble(g, mySeat) : null,
        canPassDouble: playing && isDoublingTurn(g, mySeat),
        chooseLock: playing && isLockChoiceTurn(g, mySeat),
        legal: playing ? playableCardsFor(g, mySeat) : [],
        canProject: playing && canDeclareProject(g, mySeat),
        canBaloot: playing && canDeclareBaloot(g, mySeat),
        // سوا: دورك تبدأ الأكلة وكل أوراقك مضمونة تاكل (اختياري)
        canSawa: playing && sawaAvailable(g, mySeat),
        // القيد والقطع: أنواع المشروع اللي تقدر تعلنها، وهل تفرش أوراقك الحين، وعلى مين تقدر تسجّل (حتى وقت كشف سوا)
        declareKinds: playing ? declarableKinds(g, mySeat) : [],
        canShowProject: playing && canShowProject(g, mySeat),
        qaidTargets: mySeat !== null && !t.pick ? qaidTargets(g, mySeat) : [],
        // قيد كبوت: فريقك أكل كل الأكلات اللي قبل
        canWaraq: playing && canWaraq(g, mySeat),
        waraqDecision: playing && g.phase === 'waraq' && g.turn === mySeat,
      },
      // القيد: نتيجة آخر تسجيلة (صوت التسجيلة الصحيحة أو الغلط)
      qaidResult: g.qaidResult ? { correct: g.qaidResult.correct, by: g.qaidResult.by, target: g.qaidResult.target,
        // بطاقة النتيجة قدام الكل: النوع والورقة (اللي اختارها في القيد الحر، واللي تثبت الغلط في العادي)
        free: true as const, kind: QAID_NAMES[g.qaidResult.kind], ...(g.qaidResult.card ? { card: g.qaidResult.card } : {}) } : null,
      // مين يسجّل على مين والباقي من وقته (وفي القيد الحر الأوراق للمسجّل بس)
      qaidPick: t.pick ? {
        seat: t.pick.seat, target: t.pick.target, remainingMs: Math.max(0, t.pick.until - Date.now()),
        ...(mySeat === t.pick.seat && g.freeQaid ? { tricks: [...(g.tricks ?? []), ...(g.trick.length ? [g.trick] : [])], hands: g.hands } : {}),
      } : null,
      // القيد: أنواع المشاريع اللي أعلنها اللاعبين (يشتغل صوت المشروع أول ما ينعلن)
      kindDeclared: (g.qaidProjects ?? []).map((p) => ({ seat: p.seat, kind: PROJECT_NAMES[p.kind] })),
    };
  }
  return {
    id: t.id, ownerUid: t.ownerUid, isPrivate: t.isPrivate, mySeat,
    seats: t.seats.map((m) => {
      if (!m) return null;
      const at = t.away?.[m.uid];
      return at !== undefined ? { username: m.username, isBot: m.isBot, away: true, awayUntil: at + awayMs(t) } : { username: m.username, isBot: m.isBot };
    }),
    seatUids: t.seats.map((m) => m?.uid ?? ''),
    history: t.history ?? [],
    spectators: t.spectators.map((m) => ({ uid: m.uid, username: m.username })),
    voice: Object.entries(t.voice ?? {}).map(([u, v]) => ({ uid: u, username: memberName(t, u) ?? '', sessionId: v.sessionId, muted: v.muted, mic: v.mic !== false, blocked: isVoiceBlocked(t, u) })),
    voiceBlocked: voiceBlockedOf(t),
    game,
    kind: t.kind ?? 'baloot',
    variant: t.variant ?? 'classic',
    options: gameOptions(t),
    optControls: optControls(t),
    ownerName: memberName(t, t.ownerUid) ?? '',
    title: t.title ?? '',
    domino: t.domino ? dominoViewFor(t.domino, mySeat) : null,
    jackaroo: t.jackaroo ? jackarooViewFor(t.jackaroo, mySeat) : null,
    ludo: t.ludo ?? null,
    cards: t.cards ? { game: t.cards.game, over: CARD_ENGINES[t.cards.game].over(t.cards.state), ui: CARD_ENGINES[t.cards.game].ui(t.cards.state, mySeat, seatNames(t)), ...(t.cards.fx ? { fx: t.cards.fx } : {}) } : null,
    bowling: t.bowling ?? null,
    bowlingBalls: (t.kind ?? 'baloot') === 'bowling' ? t.seats.map((m) => (m && t.bowlingBalls?.[m.uid]) || '') : [],
    // للتطبيقات الأصلية: الحركات المسموحة ونصوصها وقراءات اللوحة
    startCounts: allowedPlayers(t),
    clock: clockView(t),
    chessClock: chessClockView(t),
    manualProjects: t.manualProjects === true, qaid: t.qaid === true, freeQaid: t.qaid === true && t.freeQaid === true, pickProject: pickProjectOn(t), sawaOn: t.sawaOff !== true,
    // طاولة ثابتة بكلمة مرور (المالك يقدر يغيّرها من إعدادات الطاولة)
    pinned: !!t.pinned,
    pinnedOwner: !!t.pinned && t.pinned.owner === uid,
    pinnedViewers: t.pinned && t.pinned.owner === uid ? t.pinned.viewers ?? [] : [],
    // كل اللاعبين (غير الروبوتات) مشتركين في هالمباراة: يطلع للمالك زر تغيير المؤقت أثناء اللعب
    allPro: t.seats.every((m, i) => !m || m.isBot || (t.proSeats ?? []).includes(i)),
    dominoLog: t.domino ? t.dominoLog ?? [] : [],
    // السجل يُكمَّل لكل واحد: أرقام الخانات من خانة بدايته و"أنت" بدل اسمه
    ludoLog: t.ludo ? (t.ludoLog ?? []).map((e) => personalizeLudo(e, seatNames(t), mySeat ?? -1)) : [],
    ui: heldUi(t, t.domino ? dominoUi(t.domino, mySeat, seatNames(t)) : t.jackaroo ? jackarooUi(t.jackaroo, mySeat, seatNames(t)) : t.ludo ? ludoUi(t.ludo, mySeat, seatNames(t)) : null),
  };
}

/** الحجر لسه يمشي (مهلة بعد الحركة): ما أحد يقدر يلعب، ودور اللي بعده يبدأ لما يوصل */
function heldUi(t: TableData, ui: DominoUi | JackarooUi | LudoUi | null): DominoUi | JackarooUi | LudoUi | null {
  if (!ui || t.game || !holding(t)) return ui;
  if (t.jackaroo) { const j = ui as JackarooUi; return { ...j, myTurn: false, burning: false, prompt: '', hand: j.hand.map((h) => ({ ...h, usable: false, moves: [] })) }; }
  if (t.ludo) { const l = ui as LudoUi; return { ...l, myTurn: false, canRoll: false, options: [], prompt: '' }; }
  return ui;
}

/** للعميل: هل بدأت لعبة على الطاولة (أي نوع)، وهل هي جارية الآن */
export const viewHasGame = (v: TableView) => Boolean(v.game || v.domino || v.jackaroo || v.ludo || v.cards || v.bowling);
export const viewPlaying = (v: TableView) => Boolean(
  (v.game && v.game.phase !== 'matchOver') || (v.domino && v.domino.phase !== 'matchOver') || v.jackaroo?.phase === 'playing' || (v.ludo && v.ludo.phase !== 'over')
  || (v.cards && !v.cards.over) || (v.bowling && !v.bowling.over),
);

/** تحديد المشروع يدوي: مع القيد الحر والإعلان اليدوي بس */
const pickProjectOn = (t: TableData) => t.qaid === true && t.freeQaid === true && t.manualProjects === true && t.pickProject === true;

/** خيارات المباراة تنكتب على حالة اللعب (كل صكة جديدة تبدأ بحالة نظيفة، فنرجّعها عليها) */
export function stampMatchOptions(t: TableData): TableData {
  const g = t.game;
  if (!g) return t;
  const manual = t.manualProjects === true;
  const free = (t.proSeats ?? []) as Seat[];
  const qaid = t.qaid === true;
  const freeQaid = qaid && t.freeQaid === true;
  const noSawa = t.sawaOff === true;
  const pickProject = pickProjectOn(t);
  if ((g.manualProjects === true) === manual && (g.waraqFree ?? []).join() === free.join() && (g.qaid === true) === qaid && (g.freeQaid === true) === freeQaid && (g.pickProject === true) === pickProject && (g.noSawa === true) === noSawa) return t;
  return { ...t, game: { ...g, manualProjects: manual, waraqFree: free, qaid, freeQaid, pickProject, noSawa } };
}

/** بصمة كلمة مرور الطاولة الثابتة (مربوطة برقم الطاولة) */
export async function pinnedPass(tableId: string, password: string): Promise<string> {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`majlisk-pin:${tableId}:${password}`));
  return Array.from(new Uint8Array(d), (b) => b.toString(16).padStart(2, '0')).join('');
}

/** فضيت الطاولة الثابتة: ترجع فاضية بانتظار أحد (نفس اللعبة والخيارات وكلمة المرور) */
export function emptyPinned(t: TableData): TableData {
  return {
    id: t.id, ownerUid: t.pinned!.owner, isPrivate: t.isPrivate, createdAt: t.createdAt, kind: t.kind, variant: t.variant,
    seats: emptySeats(t.kind), spectators: [], paid: [], game: null, botCount: 0, pinned: t.pinned,
    ...(t.turnLimit ? { turnLimit: t.turnLimit } : {}),
  };
}
