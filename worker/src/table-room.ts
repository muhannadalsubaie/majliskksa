import { poolGrid } from '../../shared/pool/words';
import { statChanges } from '../../shared/stats';
import { recordMatch } from './stats';
import { type PwLockState, emptyPwLock, pwLocked, pwRecord } from './pinned-lock';
import { STAGING, configureStaging } from './staging';
import { type BanType, banMessage } from '../../shared/ban';
import { SUPPORT_USERNAMES, isPro } from '../../shared/pro';
import { qaidSnapshot } from '../../shared/baloot/qaidReport';
import { REPORT_REASONS, pushRecent, reportText, verifyReport, type RecentLine } from '../../shared/report';
import { hasBadWord, maskBadWords } from '../../shared/badwords';
import { cleanTableTitle, usernameKey } from '../../shared/username';
import { DurableObject } from 'cloudflare:workers';
import type { Card, Rank, Seat, Suit } from '../../shared/baloot/cards';
import { parseAction } from '../../shared/baloot/parse';
import { type Action, type Bid, IllegalAction, isQaidKind, availableBids, availableDouble, handOver, isDoublingTurn, isLockChoiceTurn, needsRedeal, playableCardsFor } from '../../shared/baloot/game';
import { BOT_REPLACE_AFTER_MS, COINS, LOBBY_LEAVE_AFTER_MS } from '../../shared/economy';
import {
  type TableData, TableError, addBot, addInvite, applyWithEvents, assignSeat, daqWalad, DRAW_KINDS, drawAnnouncement, seatBot, stopGame, kick, setVoiceBlocked, isMember as inTable, lobbyExpired, stampMatchOptions, pinnedPass, emptyPinned, emptySeats, markLobbyAway, markLobbyBack, nextLobbyDeadline, sweepLobbyGhosts, hasHumans, vacateSeat, isFull, join, leave, newTable, nextAutoStep, peopleCount,
  type TableView, awayExpired, markAway, markBack, memberName, setGameOptions, gameOptions, nextAwayDeadline, replaceWithBot, runAutoStep, seatOf, holding, changeGame, startAny, viewFor, type VoiceMember,
  JOIN_REQUEST_HOLD_MS, JOIN_REJECT_BLOCK_MS, isJoinApproved, hasGame, voiceBlockedOf, validQaidSecs,
} from '../../shared/table';
import { optText, setOpt } from '../../shared/gameopts';
import { newOnly, oldKonkanWords, tableGen } from './old-app';
import type { PoolState } from '../../shared/cards/pool';
import { type GameKind, type GameVariant, BETA_KINDS, NEW_KINDS, minGen, GAME_NAMES, VARIANTS, gameTitle, applyOther, queueSeven, kindOf, otherActive, otherStatus, parseCards, parseDomino, parseJackaroo, parseLudo, scoreSummary } from '../../shared/games';
import { cardsSig, isBetaUser } from '../../shared/cards';
import { CardsError } from '../../shared/cards/types';
import { LudoError } from '../../shared/ludo/engine';
import { personalize as personalizeLudo } from '../../shared/ludo/labels';
import { DominoError } from '../../shared/domino/engine';
import { JackarooError } from '../../shared/jackaroo/engine';
import type { VoiceInfo } from './voice-room';
import type { Env } from './env';
import { Firestore } from './firestore';
import { refreshClock, timeoutAction, validTurnLimit } from '../../shared/turnClock';
import { chessDeadline, chessFlag, newChessClock, refreshChessClock, validChessMins } from '../../shared/chessClock';
import { lonoDeadline, lonoTick, refreshLonoTimer } from '../../shared/lonoTimer';
import { type TourReport, type TourTableInfo, allReady, earlyDeclined, canWatch, markInstantAway, markStarted, newTourTable, tourAbort, tourDeadline, tourOnSave, tourRestore, tourView } from '../../shared/tourTable';
import { absentDeadline, strictForfeit } from '../../shared/tourTable';
import { QUICK_CHESS_MINS, QUICK_GEN, QUICK_TURN, newQuickTable, quickAt, quickFill, quickHumans, quickLeft, quickOpen, quickOver, quickReady, quickSit, quickStarted, quickView, quickYes } from '../../shared/quick';

/**
 * غرفة طاولة واحدة: تحفظ حالة اللعبة، تستقبل حركات اللاعبين عبر WebSocket،
 * تتحقق منها بمحرك القواعد، تشغّل الروبوتات، وترسل لكل شخص ما يحق له رؤيته فقط.
 */

type ClientMessage =
  | { type: 'setViewers'; uids: unknown }
  | { type: 'action'; action: unknown }
  | { type: 'domino'; action: unknown }
  | { type: 'jackaroo'; action: unknown }
  | { type: 'ludo'; action: unknown }
  | { type: 'cards'; action: unknown }
  | { type: 'addBot'; seat: number }
  | { type: 'start'; turnLimit?: number; chessClock?: number; manualProjects?: boolean; qaid?: boolean; freeQaid?: boolean; qaidSecs?: number; pickProject?: boolean; sawa?: boolean; autoLast?: boolean; twos?: boolean; theme?: string }
  | { type: 'setPassword'; password?: unknown }
  | { type: 'removePassword' }
  | { type: 'deleteTable' }
  | { type: 'turnLimit'; turnLimit?: number }
  | { type: 'leave' }
  | { type: 'replace'; seat: number; uid: string }
  | { type: 'vacate'; seat: number }
  | { type: 'daqWalad'; uids?: unknown }
  | { type: 'botNow'; seat: number }
  | { type: 'stop' }
  /** المالك يغيّر لعبة الطاولة (ينتقل الكل للعبة الجديدة) */
  | { type: 'changeGame'; kind: string; variant?: string }
  | { type: 'setOptions'; teams?: boolean; complex?: boolean; target?: number; level?: number; key?: string; value?: unknown }
  | { type: 'kick'; uid: string }
  | { type: 'ban'; uid: string }
  | { type: 'voiceBlock'; uid: string; blocked: boolean }
  | { type: 'setPrivate'; isPrivate: boolean }
  | { type: 'setTitle'; title: string }
  /** المالك يرد على طلب انضمام لطاولته الخاصة */
  | { type: 'joinAnswer'; uid: string; accept?: boolean; answer?: 'accept' | 'ignore' | 'reject' }
  | { type: 'setOwner'; uid: string }
  /** الدردشة الكتابية: رسالة، أو اختيار هذا الاتصال (off = ما توصله الرسائل ولا يرسل) */
  | { type: 'chat'; text: string }
  | { type: 'chatPref'; off: boolean }
  /** بلاغ عن لاعب: السبب (من REPORT_REASONS) وملاحظة اختيارية */
  | { type: 'report'; uid: string; reason: string; note?: string }
  /** التطبيق يفهم رسالة «voice» الخفيفة (قائمة المحادثة الصوتية بدون الطاولة كاملة) */
  | { type: 'caps'; voice?: boolean }
  /** طاولة البطولة: اللاعب جاهز (أو ألغى) */
  | { type: 'tourReady'; on?: boolean; no?: boolean }
  /** اللعب السريع: «ابدأ الآن مع البوتات»، أو «العب مرة ثانية» بعد نهاية اللعبة */
  | { type: 'quickYes' };

/** طاولة البطولة: المسموح للاعبين (اللعب بس)، والباقي يديره السيرفر */
/** الساعة بتوقيت السعودية للرسائل: «٩:٣٠ م» */
function tourClock(at: number): string {
  const d = new Date(at + 3 * 3600_000);
  const h = d.getUTCHours(), m = d.getUTCMinutes();
  return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'ص' : 'م'}`;
}

const TOUR_ALLOWED = new Set<string>(['action', 'domino', 'jackaroo', 'ludo', 'cards', 'tourReady', 'leave']);
/** طاولة اللعب السريع: اللعب والموافقة والطلعة بس */
const QUICK_ALLOWED = new Set<string>(['action', 'domino', 'jackaroo', 'ludo', 'cards', 'quickYes', 'leave']);

/** الدردشة الكتابية: حد طول الرسالة، وأقل مدة بين رسالتين لنفس الشخص */
const CHAT_MAX = 200;
const CHAT_GAP_MS = 2000;
/** البلاغات تنحفظ في الدعم باسم هذا (مو باسم المبلِّغ): توصل للمطور، وما تطلع في تذاكر المبلِّغ */
const REPORTS_UID = 'reports';

/**
 * عشوائية آمنة لخلط الورق والتوزيع: من مولّد التشفير في النظام (crypto.getRandomValues)،
 * لا يمكن توقعه ولا التلاعب به، وكل توزيع مستقل تماماً عن الذي قبله.
 */
const rng = () => crypto.getRandomValues(new Uint32Array(1))[0] / 2 ** 32;

/** مقعد موجود في هالطاولة (الكنكان والشايب فيها 7 مقاعد، والباقي 4) */
const seatIn = (t: TableData, n: unknown): n is Seat => typeof n === 'number' && Number.isInteger(n) && n >= 0 && n < t.seats.length;

const ERRORS: Record<string, string> = {
  'tour-locked': 'هذا مقفل في طاولة البطولة',
  'quick-locked': 'هذا مقفل في اللعب السريع',
  'tour-watch': 'التفرج على هذي البطولة للمشاركين بس',
  'pro-only': 'لازم كل اللاعبين يكونون مشتركين في الباقة',
  'need-four': 'اختر أربعة لاعبين أو أكثر',
  'need-two': 'اختر لاعبين اثنين أو أكثر',
  'owner-pro-only': 'هذي الميزة للمشتركين في الباقة الاحترافية',
  'bad-password': 'كلمة المرور لازم تكون ٦ أرقام',
  'not-enough-coins': 'رصيدك من العملات لا يكفي',
  'owner-not-enough-coins': 'رصيد مالك الطاولة لا يكفي',
  'table-full': 'الطاولة ممتلئة',
  'game-started': 'اللعبة بدأت بالفعل',
  'seat-taken': 'المقعد محجوز',
  'not-full': 'يجب أن تكتمل المقاعد الأربعة',
  'qaid-window': 'انتظر لين تخلص مهلة التسجيلة (عشر ثواني)',
  'konkan-teams-seats': 'الكنكان فرق: املأ مقاعد الفريقين (1 إلى 4) بس، وانقل اللي في المقاعد الثانية',
  'bad-count': 'عدد اللاعبين لا يناسب هذه اللعبة: الدومينو واللودو لاعبين أو ثلاثة أو أربعة (لودو الفرق أربعة)',
  'not-owner': 'هذا الإجراء لمالك الطاولة فقط',
  'not-a-spectator': 'هذا الشخص لم يعد في الطاولة',
  'not-a-member': 'هذا الشخص لم يعد في الطاولة',
  'bad-title': 'اسم الطاولة من حرفين إلى ٢٤ حرف: حروف وأرقام ومسافات',
  'bad-title-word': 'اسم الطاولة فيه كلمة غير لائقة، اختر اسماً آخر',
};


/** مهلة قبل إغلاق طاولة لم يبق فيها أحد متصل (تحديث الصفحة أو انقطاع قصير لا يغلقها) */
const EMPTY_GRACE_MS = 180_000;
/** غرفة انتظار البطولة وهي فاضية (الكل يلعب): تبقى لين تنتهي البطولة، وكل ساعتين نتأكد إن البطولة لسا شغالة */
const WAIT_ROOM_GRACE_MS = 2 * 3600_000;
/** غرفة الانتظار تستقبل: شغالة، أو في دقيقتها الأخيرة بعد نهاية البطولة */
const ROUND_NOT_STARTED = 'الجولة لم تبدأ، حاول بعد قليل';
const waitOpen = (t: TableData | null) => !!t?.tourWait && (!t.tourWait.closeAt || t.tourWait.closeAt > Date.now() + 2000);
/** آخر إنسان طلع (أو قفل الشاشة) وبقيت الروبوتات: مهلة الرجوع قبل إغلاق الطاولة (٣ دقائق) */
const BOTS_ALONE_GRACE_MS = 180_000;
/**
 * التطبيق ينبض كل 3 ثوانٍ ("ping"): من انقطعت نبضته أكثر من هذا نعتبره انقطع (انقطع نته بلا إغلاق للاتصال)
 * فيُعلن انقطاعه فوراً بدل انتظار النظام دقائق ليكتشف ذلك. النسخ القديمة اللي ما تنبض ما تتأثر.
 */
const STALE_AFTER_MS = 25_000;
/**
 * خارج اللعب (صفحة الانتظار): فحص النبضات أبطأ عشان الطاولة تنام أكثر وتقل مدة تشغيلها.
 * اللي يقفل التطبيق ينعلن فوراً زي قبل؛ هذا بس لمن انقطع نته بصمت.
 */
const STALE_AFTER_LOBBY_MS = 60_000;
/**
 * فحص النبضات ما يكون كل كم ثانية: المنبه المتكرر يمنع الطاولة من النوم (السبات) فتُحسب مدة تشغيلها طول الوقت.
 * نضبط المنبه على أقدم نبضة + المهلة فقط، فتنام الطاولة بين الفحوص.
 */
const STALE_CHECK_MS = 1_000;
/**
 * سجل اللعب: كل كم ثانية ترسل الطاولة أسطرها المتجمعة دفعة وحدة. كل الطاولات ترسل لغرفة سجل وحدة،
 * فكل ما قلّت الدفعات قلّ صحيان هالغرفة ومدة تشغيلها (كانت ٨ ثواني). وقت اللعب الطاولة صاحية أصلاً، فالمؤقت ما يزيد عليها
 */
const GL_FLUSH_MS = 45_000;
/** أقصى عدد أسطر قبل ما نرسل الدفعة بدون انتظار المؤقت */
const GL_FLUSH_LINES = 150;
/** سجل المتابعة القديم (/tables/slow): مقفل، سجل اللعب الشامل ياخذ نفس الأسطر (كان يكررها بطلب ثاني لكل سطر) */
const DIAG_LOG = false;
/**
 * انقطاع قصير (شبكة الجوال تتقطع ثواني، أو التطبيق يعيد الاتصال) ما يُعلن ولا يحجز المقعد:
 * ننتظر هذي المهلة، وإن رجع خلالها ما نقول شي (لا "انقطع" ولا "عاد")، ولا يلعب الروبوت عنه.
 */
const OFFLINE_GRACE_MS = 20_000;


/** أوامر المالك اللي ما يقدر عليها وارث الطاولة الثابتة (لصاحبها الأصلي بس) */
const HEIR_BLOCKED = new Set<string>(['kick', 'ban', 'setOwner', 'setPrivate', 'changeGame', 'setOptions', 'turnLimit', 'stop', 'voiceBlock', 'removePassword', 'deleteTable', 'setPassword']);

/** طلع كل اللاعبين من اللعب السريع: المتفرج يعرف ليش رجع للرئيسية */
const QUICK_EMPTY = 'انتهى اللعب السريع، غادر كل اللاعبين';

export class TableRoom extends DurableObject<Env> {
  private table: TableData | null = null;
  /** آخر رسالة دردشة لكل شخص (لمنع الإغراق) */
  private lastChat = new Map<string, number>();
  /** ذاكرة الطاولة للتحقق من البلاغات (آخر ربع ساعة، ما تنحفظ): الدردشة بنصها الأصلي، والتسجيلات الخاطئة */
  private recent: RecentLine[] = [];
  private rec(kind: RecentLine['kind'], text: string, uid: string) {
    this.recent = pushRecent(this.recent, { at: Date.now(), kind, text, uid });
  }
  /** آخر بلاغ من كل مبلِّغ على كل لاعب (ما يتكرر قبل ١٠ دقايق)، وكم بلاغ أرسل بالساعة */
  private lastReport = new Map<string, number>();
  /** رقم المباراة الحالية (يزيد مع كل بداية مباراة): التسجيلات الخاطئة تنحسب لكل مباراة لحالها */
  private matchNo = 0;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    configureStaging(env);
    // النبضة يرد عليها النظام دون إيقاظ الطاولة، ونقرأ وقتها لنعرف أن الاتصال حي
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
  }

  /**
   * كل ما يغيّر الطاولة يمشي واحد ورا الثاني: الطاولة تنتظر خدمات برا (المحادثة الصوتية، العملات، Firestore)،
   * وفي هالانتظار كان يدخل طلب ثاني (ورقة لاعب أو روبوت)، وبعدها نحفظ نسخة الطاولة القديمة فوقه:
   * ترجع الورقة لصاحبها ويطلع صوت التوزيع. التسلسل يمنع هذا.
   */
  private chain: Promise<unknown> = Promise.resolve();
  private serial<T>(fn: () => Promise<T>, label = 'task'): Promise<T> {
    // لو علّق طلب قبله (خدمة برا ما ردّت) ما ننتظره للأبد: بعد 20 ثانية نكمل
    const queued = Date.now();
    const prev = Promise.race([this.chain, new Promise((r) => setTimeout(r, 20000))]);
    const timed = async () => {
      const started = Date.now();
      try { return await fn(); } finally {
        const wait = started - queued, run = Date.now() - started;
        // تشخيص: أي طلب انتظر أو أخذ وقت طويل (يأخر حركات اللعب) نسجله بدون أي بيانات شخصية
        if (wait > 800 || run > 800) this.noteSlow(`${label} wait=${wait} run=${run}`);
      }
    };
    const run = prev.then(timed, timed);
    this.chain = run.catch(() => {});
    return run;
  }

  /** وصف الاتصال للسجل بدون بيانات شخصية: رقم المقعد (أو مشاهد) ونوع الجهاز ورمز الطاولة */
  private who(ws: WebSocket): string {
    const a = ws.deserializeAttachment() as { uid: string; plat?: string; at?: number };
    const seat = this.table ? seatOf(this.table, a.uid) : null;
    return `t=${this.ctx.id.toString().slice(0, 4)} ${seat === null ? 'مشاهد' : `مقعد${seat + 1}`} ${a.plat ?? '?'}`;
  }

  // ───── سجل اللعب الشامل (/admin/gamelog): كل حركة وإعلان ومهلة وخطأ وتعليق، بوقته ─────
  private gl(line: string) {
    const t = this.table;
    const id = this.ctx.id.toString().slice(0, 4);
    const out = `${new Date().toISOString()} t=${id} ${line}${t ? ` | ${stateSig(t)}` : ''}`;
    // الأسطر تتجمّع وتنرسل دفعة وحدة (بدل طلب لكل سطر يصحّي مكان الحفظ طول الوقت ويزيد مدة التشغيل)
    this.glBuf.push(out);
    // خارج اللعب الأسطر قليلة: ترسل فوراً بدل مؤقت يبقي الطاولة صاحية
    // بدون مؤقت (المؤقت يبقي الطاولة صاحية وقت الهدوء): ترسل مع أول حدث بعد ٤٥ ثانية، أو مع منبه الطاولة
    if (this.glBuf.length === 1) this.glSince = Date.now();
    if (this.glBuf.length >= GL_FLUSH_LINES || !t || !hasGame(t) || Date.now() - this.glSince >= GL_FLUSH_MS) this.glFlush();
  }
  private glBuf: string[] = [];
  private glSince = 0;
  private glFlush() {
    if (!this.glBuf.length) return;
    const lines = this.glBuf;
    this.glBuf = [];
    void this.env.HUBS.get(this.env.HUBS.idFromName('__game__')).logPush(lines).catch(() => {});
  }
  private seatTag(uid: string): string {
    const seat = this.table ? seatOf(this.table, uid) : null;
    return seat === null ? 'مشاهد' : `م${seat + 1}`;
  }
  /** فحص التعليق: الدور عند أحد وما عنده أي حركة، أو دور روبوت وما فيه خطوة تلقائية */
  private lastStuck = '';
  private checkStuck(t: TableData) {
    const why = stuckReason(t, rng);
    const key = why ? `${why}|${stateSig(t)}` : '';
    if (why && key !== this.lastStuck) this.gl(`⚠️ تعليق: ${why}`);
    this.lastStuck = key;
  }

  private noteSlow(line: string) {
    // سجل اللعب الشامل ياخذ كل سطر تشخيص بعد (اتصال وانقطاع وتأخير)
    this.gl(line);
    // سجل المتابعة مقفل (انحلت المشكلة). للتشغيل مرة ثانية: DIAG_LOG = true
    if (!DIAG_LOG) return;
    console.log('slow', line);
    void this.env.HUBS.get(this.env.HUBS.idFromName('__slow__')).appendNote(`${new Date().toISOString()} ${line}`).catch(() => {});
  }

  /** اتصالات تنبض (نسخ التطبيق الجديدة) وانقطعت نبضتها */
  /** مهلة النبضة: وقت اللعب سريعة، وفي الانتظار أبطأ */
  private staleAfter(): number {
    return this.table && hasGame(this.table) ? STALE_AFTER_MS : STALE_AFTER_LOBBY_MS;
  }

  private staleSockets(): WebSocket[] {
    const now = Date.now();
    const after = this.staleAfter();
    return this.ctx.getWebSockets().filter((w) => {
      if (w.readyState !== WebSocket.OPEN) return false;
      const beat = this.ctx.getWebSocketAutoResponseTimestamp(w)?.getTime();
      return beat !== undefined && now - beat > after;
    });
  }

  /** موعد الفحص القادم: أقدم نبضة + المهلة (null لو ما فيه اتصالات تنبض) */
  private nextStaleCheck(): number | null {
    let oldest = Infinity;
    for (const w of this.ctx.getWebSockets()) {
      if (w.readyState !== WebSocket.OPEN) continue;
      const beat = this.ctx.getWebSocketAutoResponseTimestamp(w)?.getTime();
      if (beat !== undefined && beat < oldest) oldest = beat;
    }
    return Number.isFinite(oldest) ? Math.max(oldest + this.staleAfter() + STALE_CHECK_MS, Date.now() + STALE_CHECK_MS) : null;
  }

  /** نغلق الاتصالات الميتة ونعاملها كانقطاع (إعلان "انقطع اتصال فلان" ونغمته، وحجز المقعد...) */
  private async dropStale() {
    for (const ws of this.staleSockets()) {
      const beat = this.ctx.getWebSocketAutoResponseTimestamp(ws)?.getTime();
      this.noteSlow(`الخادم قطع اتصال (ما نبض) ${this.who(ws)} آخر_نبضة=${beat ? Date.now() - beat : '?'}ms`);
      try { ws.close(4000, 'stale'); } catch { /* already closed */ }
      await this.webSocketCloseInner(ws);
    }
  }

  /** مهلة الإغلاق (قصيرة في التطوير المحلي للاختبار) */
  private grace() {
    if (this.env.DEV_AUTH === '1') return 3000;
    // أثناء المباراة ننتظر أطول من مهلة حجز المقعد، حتى لا تُغلق الطاولة على لاعب في مكالمة
    const t = this.table;
    // غرفة انتظار البطولة: تبقى واللاعبين في مبارياتهم (تنقفل لما تنتهي البطولة)
    if (t?.tourWait) return WAIT_ROOM_GRACE_MS;
    // فيها روبوتات ولا أحد متصل: آخر إنسان طلع، تُغلق بعد ٣ دقائق (مهلة الرجوع التلقائي للطاولة)
    if (t?.seats.some((s) => s?.isBot)) return BOTS_ALONE_GRACE_MS;
    const playing = !!t && (Boolean(t.game && t.game.phase !== 'matchOver') || otherActive(t));
    // طاولة البطولة قبل ما تبدأ: تنتظر اللاعبين لين تخلص مهلة الحضور (ما تنقفل قبلها)
    if (t?.tour && !t.tour.done && !t.tour.started) return Math.max(EMPTY_GRACE_MS, absentDeadline(t.tour) - Date.now() + 30_000);
    return playing ? BOT_REPLACE_AFTER_MS + 30_000 : EMPTY_GRACE_MS;
  }

  /** الطاولة الثابتة تبقى؟ صاحبها مشترك، وهي لسا طاولته الثابتة (ما سوّى غيرها) */
  private async keepPinned(t: TableData): Promise<boolean> {
    try {
      const p = await this.db().get('users', t.pinned!.owner);
      return isPro(p?.proUntil) && p?.pinnedTable === t.id;
    } catch { return true; } // خطأ مؤقت في القراءة: ما نحذف طاولة أحد بسببه
  }

  /** مشترك في الباقة الاحترافية الحين؟ (أي خطأ في القراءة = لا) */
  /** ملف اللاعب «أنثى» (لأسماء الروبوتات) */
  private async female(uid: string): Promise<boolean> {
    try { return (await this.env.HUBS.get(this.env.HUBS.idFromName(uid)).getGender()) === 'f'; } catch { return false; }
  }

  private async isPro(uid: string): Promise<boolean> {
    try { return isPro((await this.db().get('users', uid))?.proUntil); } catch { return false; }
  }

  private db() {
    if (this.env.DEV_AUTH === '1') {
      // تطوير محلي: بدون Firestore
      return { adjustCoins: async () => 99, canPay: async () => true, set: async () => {}, remove: async () => {}, get: async () => ({ proUntil: Number.MAX_SAFE_INTEGER }) } as unknown as Firestore;
    }
    return new Firestore(this.env.FIREBASE_PROJECT_ID, this.env.FIREBASE_SERVICE_ACCOUNT);
  }

  private async load(): Promise<TableData | null> {
    if (!this.table) {
      const stored = (await this.ctx.storage.get<TableData>('table')) ?? null;
      // الصوت انتقل لغرفته المستقلة: ما يبقى داخل حالة اللعب
      if (stored?.voice) { const { voice: _v, voiceSince: _s, ...rest } = stored; void _v; void _s; this.table = rest as TableData; } else this.table = stored;
      // طاولة محفوظة على لعبة انحذفت من التطبيق: ترجع بلوت
      if (this.table?.kind && !Object.hasOwn(GAME_NAMES, this.table.kind)) this.table = changeGame({ ...this.table, kind: 'baloot' }, 'baloot', 'classic');
      await this.loadVoice();
    }
    return this.table;
  }

  private publishedScore?: string;
  private async save(t00: TableData) {
    let t0 = t00;
    const t1 = t0.voice ? (({ voice: _v, voiceSince: _s, ...rest }) => { void _v; void _s; return rest as TableData; })(t0) : t0;
    // مؤقت الدور: وقت جديد لو تغيّر الدور
    const t2 = refreshLonoTimer(refreshChessClock(refreshClock(stampMatchOptions(t1))));
    const prev = this.table;
    // البطولة: خلصت مباراة؟ تنحسب للطرف الفايز (والسلسلة لو خلصت تطلع للبطولة)
    const tourOut = t2.tour ? tourOnSave(prev, t2, Date.now()) : null;
    const t = tourOut ? tourOut.table : t2;
    this.table = t;
    await this.ctx.storage.put('table', t);
    // إحصائيات الشهر: انتهت المباراة، أو طلع شخص وسطها (خسارة عليه)
    const ch = statChanges(prev ?? undefined, t);
    if (ch?.entries.length) void recordMatch(this.env, ch.kind, ch.entries).catch((e) => console.log('stats', String(e)));
    if (tourOut?.events.length) this.eventsAll(tourOut.events);
    if (tourOut?.report && t.tour) this.tourReport(t.tour.id, t.tour.match, tourOut.report);
    // النتيجة تغيّرت (انتهت صكة أو جولة): نحدّث الملخص العام في الخلفية، عشان تطلع في قائمة الطاولات
    const score = t.isPrivate ? '' : scoreSummary(t);
    if (this.publishedScore !== undefined && score !== this.publishedScore) void this.publishNow(t);
    else this.publishedScore = score;
  }

  /** ملخص عام في Firestore لقائمة الطاولات (أفضل جهد — لا يوقف اللعب إن فشل). */
  /** الملخص العام يتحدث في الخلفية: ما ننتظر Firestore (الانتظار كان يأخر حركات اللعب اللي بعده) */
  private publish(t: TableData): Promise<void> {
    void this.publishNow(t);
    return Promise.resolve();
  }

  private pubNext: TableData | null = null;
  private pubRun: Promise<void> | null = null;
  /** المجموعة اللي الطاولة فيها الحين (undefined = ما ندري: الغرفة توها صحت، فنمسح من الباقي مرة وحدة) */
  private pubIn?: string;
  /**
   * نشر الملخص واحد ورا الثاني، وآخر حالة هي اللي تنكتب. قبل كانت تمشي مع بعض، فلو تغيّرت اللعبة بسرعة
   * يوصل القديم بعد الجديد وتطلع الطاولة مرتين أو بلعبتها القديمة.
   */
  private publishNow(t: TableData): Promise<void> {
    this.pubNext = t;
    this.publishedScore = t.isPrivate ? '' : scoreSummary(t);
    return (this.pubRun ??= (async () => {
      try { while (this.pubNext) { const x = this.pubNext; this.pubNext = null; await this.publishOne(x); } } finally { this.pubRun = null; }
    })());
  }
  private async publishOne(t: TableData) {
    try {
      // الطاولة الثابتة مخفية عن قائمة الانضمام: تنحفظ في مجموعة ما يقراها العميل، والخادم يعطيها لصاحبها واللي اختارهم بس
      // طاولة البطولة اللي تفرجها للمشاركين بس: ما تطلع في القائمة العامة (يوصلونها من صفحة البطولة)
      if (t.tour?.watch === 'players' || t.tourWait) { await this.unpublish(t.id, ''); return; }
      // اللعب السريع وطاولات البطولات مخفية عن النسخة القديمة: مجموعة ما يقراها العميل، والخادم يعطيها للنسخة الجديدة.
      // الألعاب الجديدة تبقى في القائمة العادية (ما تنتقل من قائمة لقائمة كل ما تغيّرت لعبتها، فما تختفي ولا تتكرر)
      // بس بعلامة locked اللي كل النسخ القديمة تخفيها، ومعها gen: الجيل ٤ وفوق يعرفها ويعرضها لو نسخته تدعمها.
      // والنسخ اللي بينهم (تدعم اللعبة وما تعرف العلامة) توصلها نسخة ثانية (copy) من الخادم
      const hide = !STAGING && this.env.HIDE_NEW === '1' && !!(t.quick || t.tour);
      const coll = t.pinned ? 'pinnedTables' : hide ? 'newTables' : 'tables';
      const gen = !STAGING && this.env.HIDE_NEW === '1' && coll === 'tables' ? tableGen(t) : 0;
      const place = gen ? 'tables+newTables' : coll;
      if (this.pubIn !== place) await this.unpublish(t.id, place);
      const row = {
        ...(t.pinned ? { owner: t.pinned.owner, viewers: JSON.stringify(t.pinned.viewers ?? []) } : {}),
        ownerName: memberName(t, t.ownerUid) ?? t.seats.find((m) => m && !m.isBot)?.username ?? '',
        isPrivate: t.isPrivate,
        // الطاولة الثابتة: تطلع في القائمة بقفل، والدخول بكلمة مرور
        locked: !!t.pinned,
        ...(t.pinned ? { ownerName: t.pinned.ownerName } : {}),
        // اسم الطاولة (للمشترك): يظهر في القائمة بدل اسم المالك
        title: t.title ?? '',
        // اللعب السريع: التفرج بس من القائمة
        ...(t.quick ? { quick: true, watchOnly: true, gen: QUICK_GEN } : {}),
        // طاولة بطولة: في القائمة للتفرج بس (بدون طلب انضمام): «البطولة · الدور · فلان ضد فلان»
        ...(t.tour ? { tour: JSON.stringify({ name: t.tour.tourName, label: t.tour.label, sides: t.tour.sides }), watchOnly: true } : {}),
        players: t.seats.filter(Boolean).length,
        // عدد كراسي الطاولة (قائمة الطاولات ترسم الكراسي الفاضية)
        seats: t.seats.length,
        people: peopleCount(t),
        // قائمة الموجودين (ضغطة مطولة على الطاولة في قائمة الانضمام): اللاعبين بالترتيب ثم المشاهدين
        // (نص JSON: [{name, role: player|bot|spectator}])
        // الطاولة الخاصة ما تنشر أسماء الموجودين (ما تظهر في القائمة أصلاً)
        // نتيجة اللعب الجاري (للطاولة العامة بس)
        score: t.isPrivate ? '' : scoreSummary(t),
        members: t.isPrivate ? '[]' : JSON.stringify([
          ...t.seats.filter((m): m is NonNullable<typeof m> => !!m).map((m) => ({ name: m.username, role: m.isBot ? 'bot' : 'player' })),
          ...t.spectators.map((m) => ({ name: m.username, role: 'spectator' })),
        ]),
        kind: kindOf(t),
        variant: t.variant ?? 'classic',
        status: kindOf(t) !== 'baloot' ? otherStatus(t) : !t.game ? 'waiting' : t.game.phase === 'matchOver' ? 'finished' : 'playing',
        updatedAt: new Date(),
      };
      await this.db().set(coll, t.id, gen ? { ...row, locked: true, gen } : row);
      if (gen) await this.db().set('newTables', t.id, { ...row, gen, copy: true });
    } catch (e) {
      console.error('publish failed', e);
    }
  }

  /** يشيل ملخص الطاولة من كل المجموعات إلا اللي في keep (بينها +، و'' = من الكل) */
  private async unpublish(id: string, keep: string): Promise<void> {
    const from = ['tables', 'newTables', 'pinnedTables'].filter((c) => !keep.split('+').includes(c) && !(STAGING && c === 'newTables'));
    const done = await Promise.all(from.map((c) => this.db().remove(c, id).then(() => true, (e) => { console.error('remove failed', c, e); return false; })));
    this.pubIn = done.every(Boolean) ? keep : undefined;
  }

  // ───── البطولات ─────

  /** الحالة لكل شخص: في طاولة البطولة اللاعبين ما يشوفون أسماء المتفرجين (عددهم بس)، وما فيه صوت */
  private vf(t: TableData, uid: string, ws: WebSocket): TableView & { tour?: ReturnType<typeof tourView> } {
    // البلياردو: أماكن الكور تنقال على مربعات نسخته (الجيل ٤: 9 في 17، والقديم 8 في 16)
    poolGrid(((ws.deserializeAttachment() as { gen?: number } | null)?.gen ?? 0) < 4);
    const v = viewFor(this.withVoice(t), uid);
    if (t.tourWait) return { ...v, wait: { id: t.tourWait.id, name: t.tourWait.name, ...(t.tourWait.closeAt ? { left: Math.max(0, t.tourWait.closeAt - Date.now()) } : {}) } } as TableView;
    if (t.quick) return { ...v, ownerName: '', quick: quickView(t, uid, Date.now()) } as TableView;
    if (!t.tour) return v;
    const player = t.tour.uids.includes(uid);
    // طاولة البطولة ما لها مالك عند أحد: ما يطلع «مباراة جديدة» ولا «إيقاف اللعبة» ولا «تغيير اللعبة»، الكل لاعبين عاديين
    return { ...v, ownerUid: `tour:${t.tour.id}`, ownerName: '', spectators: player ? [] : v.spectators, voice: this.voiceFor(t, uid, v.voice), tour: tourView(t, uid, t.spectators.length) };
  }

  /** إعلان لكل المتصلين (بدون الحالة) */
  private eventsAll(events: string[]) {
    const out = JSON.stringify({ type: 'events', events });
    for (const ws of this.ctx.getWebSockets()) { if (this.live(ws)) { try { this.out(ws, out); } catch { /* مغلق */ } } }
  }

  /** غرفة الانتظار الفاضية ما تنقفل إلا لما تنتهي البطولة: نسأل البطولة، ولو لسا شغالة نجدد المهلة */
  private async roomStays(t: TableData): Promise<boolean> {
    if (!t.tourWait || t.tourWait.closeAt) return false;
    const stub = this.tourStub(t.tourWait.id);
    if (!stub) return false;
    const tour = (await stub.get().catch(() => undefined)) as { phase?: string } | null | undefined;
    // ما قدرنا نسأل (عطل مؤقت): تبقى ونسأل مرة ثانية
    if (tour !== undefined && !(tour && (tour.phase === 'run' || tour.phase === 'invite'))) return false;
    await this.ctx.storage.put('emptySince', Date.now());
    await this.ctx.storage.setAlarm(Date.now() + this.grace());
    return true;
  }

  private async liveMatch(tourId: string): Promise<string | null> {
    return (await this.tourStub(tourId)?.liveTable().catch(() => null)) ?? null;
  }
  private tourStub(id: string) {
    return this.env.TOURS?.get(this.env.TOURS.idFromString(id));
  }

  /** نتيجة المباراة للبطولة (في الخلفية) */
  private tourReport(tourId: string, match: string, r: TourReport) {
    const stub = this.tourStub(tourId);
    if (stub) this.ctx.waitUntil(stub.result(match, r).catch((e: unknown) => console.log('tour report', String(e))));
  }

  /** الكل جاهز: تبدأ المباراة بإعدادات المنظّم */
  private async tourStart(t: TableData) {
    const tt = t.tour!;
    const chess = kindOf(t) === 'chess';
    const first = tt.wins[0] + tt.wins[1] === 0 && !tt.seatSide;
    await this.handle(t, t.ownerUid, {
      type: 'start', turnLimit: chess ? 0 : tt.turnLimit, chessClock: chess ? tt.turnLimit : 0,
      manualProjects: tt.pro.manualProjects, qaid: tt.pro.qaid, sawa: tt.pro.sawa, autoLast: tt.pro.autoLast,
    } as ClientMessage, true);
    const cur = this.table;
    if (!cur?.tour) return;
    const live = (uid: string) => this.ctx.getWebSockets().some((w) => w.readyState === WebSocket.OPEN && (w.deserializeAttachment() as { uid: string }).uid === uid);
    await this.save(markInstantAway(markStarted(cur), live, Date.now()));
    this.broadcast([]);
    if (first) { const stub = this.tourStub(tt.id); if (stub) this.ctx.waitUntil(stub.live(tt.match, this.ctx.id.toString()).catch(() => {})); }
  }

  /** مواعيد البطولة: مهلة الحضور، المباراة الجاية في السلسلة، وقفل الطاولة */
  private tourAt(t: TableData | null): number | null {
    if (t?.tourWait) return t.tourWait.closeAt ?? null;
    const tt = t?.tour;
    if (!tt) return quickAt(t);
    if (tt.done) return tt.closeAt ?? null;
    if (tt.nextAt) return tt.nextAt;
    if (!tt.started && tt.wins[0] + tt.wins[1] === 0) return absentDeadline(tt);
    return null;
  }

  /** منبه البطولة: يرجع true لو انقفلت الطاولة */
  private async tourTick(): Promise<boolean> {
    const t = this.table;
    if (t?.tourWait?.closeAt && Date.now() >= t.tourWait.closeAt - 200) { await this.closeTable(); return true; }
    const tt = t?.tour;
    if (!t || !tt) return false;
    const now = Date.now();
    if (tt.done && tt.closeAt && now >= tt.closeAt - 200) { await this.closeTable(); return true; }
    const dl = tourDeadline(t, now);
    if (dl) {
      await this.save(dl.table);
      this.broadcast(dl.events);
      this.tourReport(tt.id, tt.match, dl.report);
      return false;
    }
    if (tt.nextAt && now >= tt.nextAt - 200 && !tt.started && !tt.done) {
      // البطولة العامة الفورية: الطرف اللي ما دخل منه أحد ينحسب غايب
      const live = (uid: string) => this.ctx.getWebSockets().some((w) => w.readyState === WebSocket.OPEN && (w.deserializeAttachment() as { uid: string }).uid === uid);
      const sf = strictForfeit(t, live, now);
      if (sf) {
        await this.save(sf.table);
        this.broadcast(sf.events);
        this.tourReport(tt.id, tt.match, sf.report);
        return false;
      }
      try { await this.tourStart(t); } catch (e) {
        // ما قدرت تبدأ (مثلاً الكل طلع): تنقفل والنتيجة حسب الفوزات
        console.log('tour next', String(e));
        await this.save({ ...t, tour: { ...tt, nextAt: undefined } });
      }
    }
    return false;
  }

  /** البطولة: المباراة الجاية انفتحت، الطاولة القديمة تنقفل بعد شوي */
  async tourMoved(afterMs = 30_000): Promise<void> {
    return this.serial(async () => {
      const t = await this.load();
      const tt = t?.tour;
      if (!t || !tt?.done) return;
      const closeAt = Date.now() + afterMs;
      await this.save({ ...t, tour: { ...tt, waitNext: undefined, closeAt } });
      await this.ctx.storage.setAlarm(closeAt);
    }, 'tourMoved');
  }

  /** المنظّم لغى البطولة: الطاولة تنقفل بدون نتيجة */
  async tourCancel(): Promise<void> {
    return this.serial(async () => {
      const t = await this.load();
      const tt = t?.tour;
      if (!t || !tt || tt.cancelled) return;
      const closeAt = Date.now() + 20_000;
      const next: TableData = { ...t, game: t.game, tour: { ...tt, done: true, started: false, nextAt: undefined, cancelled: true, closeAt } };
      await this.save(next);
      this.broadcast(['المنظّم لغى البطولة. الطاولة تنقفل بعد ٢٠ ثانية']);
      await this.ctx.storage.setAlarm(closeAt);
    }, 'tourCancel');
  }

  // ───── غرفة انتظار البطولة الفورية ─────

  /** طاولة بدون لعب ولا مالك (المالك اسمي «tour:…» ما أحد يقدر يكونه): المشاركين يدخلونها بس */
  async createWait(id: string, info: { tourId: string; name: string; kind: GameKind; members: string[]; names?: Record<string, string> }): Promise<void> {
    return this.serial(async () => {
      const t: TableData = { ...newTable(id, { uid: `tour:${info.tourId}`, username: info.name }, true, Date.now(), info.kind, 'classic'), title: info.name,
        // المالك الاسمي ما يجلس: كان ينحسب لاعب منقطع، وبعد ٥ دقائق يطلع وتنتقل الملكية لأول مشارك (وتوصله طلبات انضمام)
        seats: emptySeats(info.kind), paid: [], joinOrder: [],
        tourWait: { id: info.tourId, name: info.name, members: info.members, names: info.names } };
      await this.save(t);
      await this.publish(t);
      await this.ctx.storage.put('emptySince', Date.now());
      await this.ctx.storage.setAlarm(Date.now() + this.grace());
    }, 'createWait');
  }

  /** الغرفة شغالة؟ (دقيقة النهاية محسوبة. لو انقفلت لأنها فضت، البطولة تفتح غيرها) */
  async waitAlive(): Promise<boolean> {
    const t = await this.load();
    return waitOpen(t);
  }

  /** المشاركين تغيروا (أحد وافق) */
  async waitSet(members: string[], names?: Record<string, string>): Promise<void> {
    return this.serial(async () => {
      const t = await this.load();
      if (!t?.tourWait || t.tourWait.closeAt) return;
      await this.save({ ...t, tourWait: { ...t.tourWait, members, ...(names ? { names } : {}) } });
    }, 'waitSet');
  }

  /** البطولة خلصت أو انلغت: الكل يطلع والغرفة تنقفل */
  async waitEnd(text: string, afterMs = 1500): Promise<void> {
    return this.serial(async () => {
      const t = await this.load();
      if (!t?.tourWait || t.tourWait.closeAt) return;
      const closeAt = Date.now() + afterMs;
      await this.save({ ...t, tourWait: { ...t.tourWait, closeAt } });
      this.broadcast([text]);
      await this.ctx.storage.setAlarm(closeAt);
    }, 'waitEnd');
  }

  private async waitJoin(user: { uid: string; username: string }): Promise<{ ok: true } | { error: string }> {
    return this.serial(async () => {
      const t = await this.load();
      if (!t?.tourWait || !waitOpen(t)) return { error: 'not-found' };
      if (inTable(t, user.uid)) { await this.save(markBack(markLobbyBack(t, user.uid), user.uid)); return { ok: true }; }
      if (!t.tourWait.members.includes(user.uid)) return { error: 'tour-wait' };
      await this.save({ ...t, spectators: [...t.spectators, { uid: user.uid, username: user.username, isBot: false }] });
      this.broadcast([]);
      return { ok: true };
    }, 'waitJoin');
  }

  /** السيرفر (البطولة) يفتح طاولة المباراة: اللاعبين في مقاعدهم، وبعدها ينتظر «جاهز» */
  async createTour(id: string, info: TourTableInfo): Promise<void> {
    return this.serial(async () => {
      const t = newTourTable(id, info, Date.now());
      await this.save(t);
      await this.publish(t);
      await this.ctx.storage.put('emptySince', Date.now());
      await this.ctx.storage.setAlarm(Math.min(Date.now() + this.grace(), absentDeadline(t.tour!), t.tour!.nextAt ?? Infinity));
    }, 'createTour');
  }

  /** دخول طاولة البطولة: لاعب المباراة يرجع لمقعده، وغيره يتفرج بصمت (بدون عملات) */
  private async tourJoin(user: { uid: string; username: string }): Promise<{ ok: true } | { error: string }> {
    return this.serial(async () => {
      const t = await this.load();
      if (!t?.tour) return { error: 'not-found' };
      const back = tourRestore(t, user.uid, user.username);
      if (back) {
        if (back.table !== t) {
          await this.save(markBack(markLobbyBack(back.table, user.uid), user.uid));
          this.broadcast(back.back ? [`رجع ${user.username} لمقعده`] : []);
        }
        return { ok: true };
      }
      if (t.tour.uids.includes(user.uid)) return { error: 'seat-taken' };
      if (inTable(t, user.uid)) return { ok: true };
      if (!canWatch(t.tour, user.uid)) return { error: 'tour-watch' };
      const next = { ...t, spectators: [...t.spectators, { uid: user.uid, username: user.username, isBot: false }] };
      await this.save(next);
      // المتفرجين مفصولين: ما ينعلن دخولهم للاعبين (العدد بس يتغير)
      this.broadcast([]);
      return { ok: true };
    }, 'tourJoin');
  }

  // ───── اللعب السريع ─────

  async createQuick(id: string, user: { uid: string; username: string }, kind: GameKind): Promise<void> {
    return this.serial(async () => {
      const t = newQuickTable(id, user, kind, Date.now());
      await this.save(t);
      await this.publish(t);
      await this.ctx.storage.put('emptySince', Date.now());
      await this.schedule();
    }, 'createQuick');
  }

  /** mine: جالس فيها أصلاً (يرجع لها بدون عملة)، wait: ينتظر لاعبين، play: فيه روبوت ينفع أحد يدخل مكانه، busy: ما فيها مكان الحين، null: ما عادت موجودة */
  async quickState(uid: string): Promise<'mine' | 'wait' | 'play' | 'busy' | null> {
    const t = await this.load();
    if (!t?.quick) return null;
    if (seatOf(t, uid) !== null) return 'mine';
    return !quickOpen(t, Date.now()) ? 'busy' : t.quick.phase === 'wait' ? 'wait' : 'play';
  }

  /** زر اللعب السريع: يجلس في مقعد فاضي أو مكان روبوت (والمحظورين بينهم ما يجتمعون) */
  async quickJoin(user: { uid: string; username: string }): Promise<boolean> {
    const t0 = await this.load();
    if (!t0?.quick || t0.banned?.includes(user.uid)) return false;
    const hub = (u: string) => this.env.HUBS.get(this.env.HUBS.idFromName(u));
    const bans = await Promise.all(quickHumans(t0).filter((u) => u !== user.uid).flatMap((u) => [hub(u).isBanned(user.uid), hub(user.uid).isBanned(u)]).map((p) => Promise.resolve(p).catch(() => false)));
    if (bans.some(Boolean)) return false;
    return this.serial(async () => {
      const t = await this.load();
      const r = t && quickSit(t, user, Date.now());
      if (!r) return false;
      if (r.table !== t) {
        await this.save(r.table);
        this.broadcast(r.events);
        await this.publish(r.table);
        await this.schedule();
      }
      return true;
    }, 'quickJoin');
  }

  /** كلهم موافقين أو خلص العداد: الروبوتات تكمّل وتبدأ اللعبة بالإعدادات الثابتة */
  private async quickGo(): Promise<void> {
    const t = this.table;
    if (!t?.quick || !quickReady(t, Date.now())) return;
    const chess = kindOf(t) === 'chess';
    const full = quickFill(t, rng);
    await this.save(full);
    await this.handle(full, full.ownerUid, { type: 'start', turnLimit: chess ? 0 : QUICK_TURN, chessClock: chess ? QUICK_CHESS_MINS : 0 }, true);
    if (!this.table?.quick) return;
    // اللي مو متصل وقت البداية: مقعده محجوز المهلة العادية، وبعدها روبوت مكانه
    const live = new Set(this.ctx.getWebSockets().filter((w) => w.readyState === WebSocket.OPEN).map((w) => (w.deserializeAttachment() as { uid: string }).uid));
    let next = quickStarted(this.table, Date.now());
    for (const u of quickHumans(next)) if (!live.has(u)) next = markAway(next, u, Date.now());
    await this.save(next);
    this.broadcast([]);
    await this.publish(next);
  }

  /** منبه اللعب السريع: العداد، ونهاية اللعبة، وقفل الطاولة. true = انقفلت */
  private async quickTick(): Promise<boolean> {
    const t = this.table;
    if (!t?.quick) return false;
    const now = Date.now();
    // ما بقى لاعب جالس، أو خلصت وما أحد يبي يعيد، أو خلص العداد وما فيه أحد متصل
    const due = (at?: number) => at !== undefined && now >= at - 50;
    if (!quickHumans(t).length) { await this.closeTable(QUICK_EMPTY); return true; }
    if (due(t.quick.closeAt) || (due(t.quick.until) && this.connectedCount() === 0)) { await this.closeTable('انتهى اللعب السريع'); return true; }
    await this.quickGo();
    return false;
  }

  // ───── استدعاءات من الخادم الرئيسي (RPC) ─────

  async create(id: string, owner: { uid: string; username: string }, isPrivate: boolean, kind: GameKind = 'baloot', variant: GameVariant = 'classic', password?: string, title?: string): Promise<void> {
    return this.serial(() => this.createInner(id, owner, isPrivate, kind, variant, password, title), 'create');
  }

  private async createInner(id: string, owner: { uid: string; username: string }, isPrivate: boolean, kind: GameKind = 'baloot', variant: GameVariant = 'classic', password?: string, title?: string): Promise<void> {
    const t0 = { ...newTable(id, owner, isPrivate, Date.now(), kind, variant), ...(title ? { title } : {}) };
    // الطاولة الثابتة بكلمة مرور (الخادم الرئيسي تأكد إن صاحبها مشترك)
    const t: TableData = password ? { ...t0, pinned: { owner: owner.uid, ownerName: owner.username, pass: await pinnedPass(id, password) } } : t0;
    await this.save(t);
    await this.publish(t);
    // إن لم يتصل أحد خلال المهلة تُغلق الطاولة
    await this.ctx.storage.put('emptySince', Date.now());
    await this.ctx.storage.setAlarm(Date.now() + this.grace());
  }

  async joinTable(user: { uid: string; username: string }, invite?: string, password?: string): Promise<{ ok: true } | { error: string }> {
    // كل اللي يحتاج خدمات برا (الحظر، الرصيد) يصير برا طابور اللعب: كان دخول أي أحد للطاولة يوقف حركات اللاعبين ثواني
    const t0 = await this.load();
    if (!t0) return { error: 'not-found' };
    if (t0.tour) return this.tourJoin(user);
    if (t0.tourWait) return this.waitJoin(user);
    if (t0.quick && inTable(t0, user.uid)) return { ok: true };
    // دعوة حقيقية موجودة في الطاولة (مو أي نص يرسله العميل)
    const invited = !!invite && (t0.invites ?? []).some((i) => (typeof i === 'string' ? i : i.code) === invite);
    // الطاولة الثابتة: كلمة المرور (إلا صاحبها، واللي فيها أصلاً، والمدعو)
    if (t0.pinned && t0.pinned.owner !== user.uid && !inTable(t0, user.uid) && !invited) {
      if (!password) return { error: 'password-required' };
      // حد للتخمين: لكل حساب (٥ غلط = ١٥ دقيقة) وللطاولة كلها (٢٠ غلط خلال ساعة = ساعة)، داخل الطابور عشان الطلبات المتزامنة ما تضيّع العدّ
      const pw = await this.serial(async () => {
        const now = Date.now();
        const st: PwLockState = (await this.ctx.storage.get<PwLockState>('pwLock'))
          ?? { ...emptyPwLock(), users: (await this.ctx.storage.get<PwLockState['users']>('pwFails')) ?? {} };
        if (pwLocked(st, user.uid, now)) return 'too-many-attempts' as const;
        const correct = await pinnedPass(t0.id, password) === t0.pinned!.pass;
        await this.ctx.storage.put('pwLock', pwRecord(st, user.uid, correct, now));
        await this.ctx.storage.delete('pwFails');
        return correct ? 'ok' as const : 'wrong-password' as const;
      }, 'password');
      if (pw !== 'ok') return { error: pw };
    }
    let friendsBlock = false;
    let charged = false;
    try {
      // من حظره مالك هذه الطاولة لا يدخل أي طاولة يملكها
      if (!t0.quick && !inTable(t0, user.uid) && await this.env.HUBS.get(this.env.HUBS.idFromName(t0.ownerUid)).isBanned(user.uid)) {
        return { error: 'banned-by-owner' };
      }
      // خصوصية اللاعب: صاحب الطاولة العامة مفعّلها = للأصدقاء فقط (والمدعو يدخل عادي)
      friendsBlock = !t0.quick && !t0.isPrivate && user.uid !== t0.ownerUid && !inTable(t0, user.uid)
        && await this.env.HUBS.get(this.env.HUBS.idFromName(t0.ownerUid)).blocksJoin(user.uid);
      if (friendsBlock && !invited) return { error: 'friends-only' };
      // عملة الدخول تنخصم قبل الدخول (كانت بعده وتفشل بصمت: دخول طاولات كثيرة بنفس الوقت بعملة وحدة)
      if (join(t0, user, invite).charge) {
        try { charged = await this.db().charge(user.uid, COINS.joinTable); } catch { return { error: 'not-enough-coins' }; }
      }
    } catch (e) {
      return { error: (e as Error).message };
    }
    const r = await this.serial(() => this.joinTableInner(user, invite, friendsBlock), 'join');
    // ما دخل، أو تغيّر الحال وصار الدخول مجاني: نرجع العملة
    if (charged && ('error' in r || !r.charge)) await this.db().adjustCoins(user.uid, COINS.joinTable).catch((e) => console.log('join refund', (e as Error).message));
    if ('error' in r) return r;

    // جاء المدعو: الحين تنخصم عملة الدعوة من صاحبها (لو ما عنده، المدعو يدخل عادي)
    if (r.invitedBy) await this.db().adjustCoins(r.invitedBy, -COINS.inviteFriend).catch((e) => console.log('invite charge', (e as Error).message));
    return { ok: true };
  }

  private async joinTableInner(user: { uid: string; username: string }, invite?: string, friendsBlock = false): Promise<{ ok: true; charge: boolean; invitedBy?: string } | { error: string }> {
    const t = await this.load();
    if (!t) return { error: 'not-found' };
    // خصوصية اللاعب: دخل بدعوة؟ نتأكد إنها للحين موجودة (ما استخدمها غيره قبله)
    if (friendsBlock && !(!!invite && (t.invites ?? []).some((i) => (typeof i === 'string' ? i : i.code) === invite))) return { error: 'friends-only' };
    try {
      const r = join(t, user, invite);
      // دخول جديد للطاولة (لا رجوع اتصال): لا نعلن "عاد اتصال" عند فتح الطاولة
      const offline = (await this.ctx.storage.get<Record<string, number>>('offline')) ?? {};
      if (offline[user.uid] !== undefined) { delete offline[user.uid]; await this.ctx.storage.put('offline', offline); }
      await this.save(r.table);
      this.broadcast([`انضم ${user.username}`]);
      await this.publish(r.table);
      return { ok: true, charge: !!r.charge, ...(r.invitedBy ? { invitedBy: r.invitedBy } : {}) };
    } catch (e) {
      return { error: (e as Error).message };
    }
  }

  /**
   * فحص دوري من التنظيف: هل الطاولة ما زالت حية؟
   * إن لم يكن فيها أحد متصل نبدأ مهلة الإغلاق (إن لم تكن بدأت).
   */
  async checkAlive(): Promise<boolean> {
    return this.serial(() => this.checkAliveInner(), 'checkAlive');
  }

  private async checkAliveInner(): Promise<boolean> {
    const t = await this.load();
    if (!t) return false;
    if (this.onlyBots(t)) { await this.closeTable(); return false; }
    const emptySince = await this.ctx.storage.get<number>('emptySince');
    // تأخر المنبه أو تغيّرت المهلة: انتهت مهلة الطاولة الفارغة فتُغلق الآن
    if (emptySince && this.connectedCount() === 0 && Date.now() - emptySince >= this.grace()) { if (await this.roomStays(t)) return true; await this.closeTable(); return false; }
    if (this.connectedCount() === 0 && !emptySince) {
      await this.ctx.storage.put('emptySince', Date.now());
      await this.ctx.storage.setAlarm(Date.now() + this.grace());
    }
    return true;
  }

  /** طلب انضمام لطاولة خاصة: يوصل للمالك تنبيه «فلان يريد الانضمام» (موافق / تجاهل) */
  /** notice: تنبيه يطلع للطالب فوق الشاشة (النسخ الحالية ما تعرف نص الخطأ) */
  async requestJoin(user: { uid: string; username: string }): Promise<{ ok: true; status: string; minutes?: number } | { error: string; notice?: string }> {
    return this.serial(async () => {
      const t = await this.load();
      if (!t) return { error: 'not-found' };
      if (inTable(t, user.uid)) return { ok: true, status: 'accepted' };
      // طاولة البطولة: ما فيها طلب انضمام للمنظم، الدخول تفرج بس (والسيرفر يقرر من يتفرج)
      // والجولة ما بدت: تنبيه بس
      if (t.tour) {
        const waiting = !t.tour.started && !t.tour.done && t.tour.wins[0] + t.tour.wins[1] === 0;
        return waiting && !t.tour.uids.includes(user.uid) ? { error: 'tour-wait', notice: ROUND_NOT_STARTED } : { ok: true, status: 'accepted' };
      }
      // غرفة انتظار البطولة: المشارك يدخل على طول، وغيره ما له طلب (ما يوصل لأحد شي)
      if (t.tourWait) {
        if (t.tourWait.members.includes(user.uid)) return { ok: true, status: 'accepted' };
        // بدت مباراة بعد ما انجابت قائمته: القائمة تتحدث كل ثواني، والضغطة الثانية تدخله
        const live = await this.liveMatch(t.tourWait.id);
        return { error: 'tour-wait', notice: live ? 'الجولة بدأت، اضغط مرة ثانية للمشاهدة' : ROUND_NOT_STARTED };
      }
      if (!t.isPrivate || user.uid === t.ownerUid || isJoinApproved(t, user.uid)) return { ok: true, status: 'accepted' };
      if (t.banned?.includes(user.uid)) return { error: 'banned' };
      const prev = t.joinRequests?.[user.uid];
      const now = Date.now();
      const minutesLeft = (ms: number) => Math.max(1, Math.ceil((prev!.at + ms - now) / 60_000));
      // مرفوض: ما يرسل طلب جديد إلا بعد نصف ساعة من طلبه
      if (prev?.status === 'rejected' && now - prev.at < JOIN_REJECT_BLOCK_MS) return { ok: true, status: 'rejected', minutes: minutesLeft(JOIN_REJECT_BLOCK_MS) };
      // طلبه السابق لسا معلّق (ينتظر أو تجاهله المالك): ما يرسل طلب ثاني لين تخلص الخمس دقائق
      if ((prev?.status === 'pending' || prev?.status === 'ignored') && now - prev.at < JOIN_REQUEST_HOLD_MS) return { ok: true, status: 'waiting', minutes: minutesLeft(JOIN_REQUEST_HOLD_MS) };
      const requests = Object.fromEntries(Object.entries(t.joinRequests ?? {}).filter(([, r]) => now - r.at < JOIN_REJECT_BLOCK_MS + 5 * 60_000));
      await this.save({ ...t, approved: (t.approved ?? []).filter((u) => u !== user.uid), joinRequests: { ...requests, [user.uid]: { name: user.username, at: now, status: 'pending' } } });
      const out = JSON.stringify({ type: 'joinRequest', uid: user.uid, name: user.username });
      for (const w of this.ctx.getWebSockets()) {
        if (w.readyState === WebSocket.OPEN && (w.deserializeAttachment() as { uid: string }).uid === t.ownerUid) { try { w.send(out); } catch { /* closed */ } }
      }
      return { ok: true, status: 'pending' };
    });
  }

  async joinRequestStatus(uid: string): Promise<{ status: string; minutes?: number }> {
    const t = await this.load();
    if (!t) return { status: 'gone' };
    if (t.tourWait) return { status: t.tourWait.members.includes(uid) ? 'accepted' : 'none' };
    if (inTable(t, uid) || uid === t.ownerUid || isJoinApproved(t, uid) || !t.isPrivate) return { status: 'accepted' };
    const r = t.joinRequests?.[uid];
    if (!r) return { status: 'none' };
    const now = Date.now();
    if (r.status === 'rejected') return now - r.at < JOIN_REJECT_BLOCK_MS ? { status: 'rejected', minutes: Math.max(1, Math.ceil((r.at + JOIN_REJECT_BLOCK_MS - now) / 60_000)) } : { status: 'none' };
    // تجاهل: يبقى الطلب معلّقاً عند صاحبه خمس دقائق، بعدها ينتهي
    if (r.status === 'pending' || r.status === 'ignored') return now - r.at < JOIN_REQUEST_HOLD_MS ? { status: 'pending' } : { status: 'expired' };
    return { status: r.status };
  }

  /** المالك ينشئ رابط دعوة: عملة منه فوراً، والمدعو يدخل مجاناً */
  async createInvite(uid: string, seat?: number, toName?: string): Promise<{ code: string } | { error: string }> {
    // ما تنخصم العملة الحين: تنخصم لما يدخل المدعو فعلاً. بس لازم رصيده يكفي كل دعواته المعلّقة مع هالدعوة
    // (كانت دعوات كثيرة تنرسل بعملة وحدة، وخصم الباقي يفشل بصمت)
    // الدعوة صالحة ١٠ دقائق عند المدعو: نحسب المعلّقة من آخر ١٠ دقائق بس
    const pending = ((await this.load())?.invites ?? []).filter((i) => typeof i !== 'string' && i.by === uid && (i.at ?? 0) > Date.now() - 10 * 60_000).length;
    if (!(await this.db().canPay(uid, COINS.inviteFriend * (pending + 1)))) return { error: 'not-enough-coins' };
    return this.serial(() => this.createInviteInner(uid, seat, toName), 'invite');
  }

  private async createInviteInner(uid: string, seat?: number, toName?: string): Promise<{ code: string } | { error: string }> {
    const t = await this.load();
    if (!t) return { error: 'not-found' };
    if (t.ownerUid !== uid) return { error: 'not-owner' };
    const bytes = crypto.getRandomValues(new Uint8Array(6));
    const code = [...bytes].map((b) => b.toString(36).padStart(2, '0')).join('').slice(0, 10);
    await this.save(addInvite(t, code, seatIn(t, seat) && t.seats[seat] === null ? seat : undefined, uid));
    // كل اللي على الطاولة: صوت «أُرسلت دعوة»، وقارئ الشاشة يقرأ «فلان أرسل دعوة إلى فلان»، وتنكتب في الدردشة
    const from = memberName(t, uid) ?? 'مالك الطاولة';
    const line = toName ? `${from} أرسل دعوة إلى ${toName}${seatIn(t, seat) ? ` للمقعد ${seat + 1}` : ''}` : `${from} أرسل دعوة`;
    this.broadcast([line], undefined, ['invite']);
    this.systemChat(line);
    return { code };
  }

  /** طاولة صديق: هل ما زال فيها، وهل هي مقفلة */
  /** الطاولة من الأشياء الجديدة (لعبة جديدة أو بطولة) اللي ما تشوفها النسخة القديمة؟ */
  private hiddenFromOld(t: TableData): boolean {
    return !STAGING && this.env.HIDE_NEW === '1' && newOnly(t);
  }
  /** اتصال هاللاعب بالطاولة من النسخة الجديدة من التطبيق؟ */
  private newApp(uid: string, min = 2): boolean {
    return this.ctx.getWebSockets().some((w) => { const a = w.deserializeAttachment() as { uid: string; gen?: number }; return a.uid === uid && (a.gen ?? 0) >= min; });
  }
  /**
   * فيه أحد في الطاولة (لاعب أو متفرج) نسخته ما تعرف الجيل المطلوب؟ اللي اتصاله مفصول الحين (جواله مقفل أو نته طاح)
   * نسأل عن آخر نسخة دخل منها، وما نحسبه نسخة قديمة
   */
  private async oldApps(t: TableData, min: number): Promise<string[]> {
    const people = [...t.seats.filter((m): m is NonNullable<typeof m> => !!m && !m.isBot), ...t.spectators];
    const off = people.filter((m) => !this.newApp(m.uid, min));
    const gens = await Promise.all(off.map((m) => this.env.HUBS.get(this.env.HUBS.idFromName(m.uid)).appGen().catch(() => 0)));
    return off.filter((_, i) => gens[i] < min).map((m) => m.username);
  }
  /**
   * فيه أحد نسخته قديمة: رسالة لصاحب الطلب بس، خفيفة أسفل الشاشة ثانية ونص وقارئ الشاشة يقراها على طول
   * (tip من الجيل ٤، واللي قبله ما يعرفها فتطلع له تنبيه). true = ممنوع
   */
  private async blockedByOld(t: TableData, uid: string, min: number, what: string): Promise<boolean> {
    const old = await this.oldApps(t, min);
    if (!old.length) return false;
    const message = `${old.join(' و')} ${old.length === 1 ? 'لم يحدث' : 'لم يحدثوا'} التطبيق، لا يمكنك ${what}`;
    for (const w of this.ctx.getWebSockets()) {
      const a = w.deserializeAttachment() as { uid?: string; gen?: number } | null;
      if (a?.uid === uid) this.out(w, JSON.stringify({ type: (a.gen ?? 0) >= 4 ? 'tip' : 'notice', message }));
    }
    return true;
  }
  /** القيد الحر يحتاج التطبيق الجديد (الجيل ٤): القديم ما عنده شاشة تحديد الورقة */
  private async needFreeQaidApp(uid: string, name: string) {
    if (this.newApp(uid, 4)) return;
    const gen = await this.env.HUBS.get(this.env.HUBS.idFromName(uid)).appGen().catch(() => 0);
    if (gen < 4) throw new IllegalAction(`القيد الحر: لازم ${name} يحدّث التطبيق`);
  }
  /** عرض التعادل في الشطرنج: لازم الخصم من التطبيق الجديد (القديم ما عنده زر القبول) */
  private async needDrawApp(t: TableData, seat: number) {
    const s = t.cards?.state as { seats?: number[] } | undefined;
    const other = s?.seats?.find((x) => x !== seat);
    const p = other === undefined ? null : t.seats[other];
    if (!p || p.isBot || this.newApp(p.uid, 4)) return;
    const gen = await this.env.HUBS.get(this.env.HUBS.idFromName(p.uid)).appGen().catch(() => 0);
    if (gen < 4) throw new IllegalAction(`عرض التعادل: لازم ${p.username} يحدّث التطبيق`);
  }
  /** أقل جيل من التطبيق يعرف يشغّل الطاولة (لعبة جديدة أو بطولة، دائماً حتى بعد فتح الإخفاء) */
  /** النتيجة الحالية (صفحة البطولات، تبويب مباشر) */
  async liveScore(): Promise<string> { const t = await this.load(); return t ? scoreSummary(t) : ''; }
  async needsGen(): Promise<number> { const t = await this.load(); return t && !STAGING ? tableGen(t) : 0; }

  /** tableId: طاولة ثانية بدل هذي (صديقه في غرفة انتظار البطولة وهو مو مشارك: يتفرج على مباراة شغالة منها) */
  async friendTable(uid: string, viewer?: string): Promise<{ isPrivate: boolean; kind: GameKind; variant: GameVariant; gen?: number; tableId?: string; tour?: 'in' | 'watch' } | null> {
    const t = await this.load();
    if (!t || !(seatOf(t, uid) !== null || t.spectators.some((m) => m.uid === uid))) return null;
    // الطاولة الثابتة مخفية: ما نكشف إنه فيها إلا لصاحبها واللي يقدرون يشوفونها
    if (t.pinned && viewer && viewer !== t.pinned.owner && !(t.pinned.viewers ?? []).includes(viewer) && !inTable(t, viewer)) return null;
    const live = t.tourWait && viewer && !t.tourWait.members.includes(viewer) ? await this.liveMatch(t.tourWait.id) : null;
    // في بطولة: يلعب فيها (أو في غرفة انتظارها)، أو يتفرج عليها بس
    const tour = t.tour ? (t.tour.uids.includes(uid) ? 'in' as const : 'watch' as const) : t.tourWait ? 'in' as const : undefined;
    return { isPrivate: t.isPrivate, kind: kindOf(t), variant: t.variant ?? 'classic', ...(this.hiddenFromOld(t) ? { gen: tableGen(t) } : {}), ...(live ? { tableId: live } : {}), ...(tour ? { tour } : {}) };
  }

  /** اسم لعبة الطاولة (لنص إشعار الدعوة) */
  async gameName(): Promise<string> {
    const t = await this.load();
    // اسم اللعبة بس (بلوت، لودو، جاكارو، دومينو) بدون النسخة (فرق، كمبلكس، 150)
    return t ? GAME_NAMES[kindOf(t)] : '';
  }

  async isMember(uid: string): Promise<boolean> {
    const t = await this.load();
    // لاعب البطولة عضو دايم (يرجع لمقعده لو انفتح الاتصال)
    return !!t && (seatOf(t, uid) !== null || t.spectators.some((m) => m.uid === uid) || !!t.tour?.uids.includes(uid));
  }

  // ───── المحادثة الصوتية: في غرفة مستقلة (VoiceRoom) ─────
  // الطاولة ما تحفظ ولا تنتظر شي من الصوت: تعطي غرفة الصوت «مين عضو» (قراءة فقط)،
  // وتستقبل منها قائمة المتكلمين في مكان منفصل عن حالة اللعب (voiceList) وتعرضها

  private voiceMap: Record<string, VoiceMember> = {};
  private voiceVer = -1;

  private voiceRoom() {
    return this.env.VOICES.get(this.env.VOICES.idFromName(this.ctx.id.toString()));
  }

  /** أمر لغرفة الصوت بدون انتظار (اللعب ما يوقف لأجله) */
  private toVoice(fn: (room: ReturnType<TableRoom['voiceRoom']>, id: string) => Promise<unknown>) {
    this.ctx.waitUntil(fn(this.voiceRoom(), this.ctx.id.toString()).catch((e) => console.error('voice room', (e as Error).message)));
  }

  private async loadVoice() {
    if (this.voiceVer < 0) {
      this.voiceMap = (await this.ctx.storage.get<Record<string, VoiceMember>>('voiceList')) ?? {};
      this.voiceVer = (await this.ctx.storage.get<number>('voiceVer')) ?? 0;
      // المحظورين من المطوّر من الصوت: محفوظين (الطاولة تنام وتصحى وتنسى اللي في الذاكرة)
      this.devVoiceBanned = new Set((await this.ctx.storage.get<string[]>('devVoice')) ?? []);
    }
  }

  /** الطاولة مع قائمة المحادثة الصوتية (للعرض فقط — ما تنحفظ داخل حالة اللعب) */
  private withVoice(t: TableData): TableData {
    // من طلع من الطاولة ما يظهر في قائمة الصوت (لو غرفة الصوت ما لحقت تحذفه)
    const voice = Object.fromEntries(Object.entries(this.voiceMap).filter(([u]) => memberName(t, u) !== null));
    // المحظور من المطوّر من الصوت يظهر للكل مكتوم: تطبيقه يقفل المايك، والباقين ما يسحبون صوته
    const dev = [...this.devVoiceBanned].filter((u) => !(t.voiceBlocked ?? []).includes(u));
    return dev.length ? { ...t, voice, voiceBlocked: [...(t.voiceBlocked ?? []), ...dev] } : { ...t, voice };
  }

  /** المحظورين من المطوّر من المحادثة الصوتية (للعرض بس، ما ينحفظ: يتحدث من حظر المطوّر وطلبات الصوت) */
  private devVoiceBanned = new Set<string>();

  /** نرسل قائمة الصوت للكل (بعد تغيّر الكتم) */
  private pushVoice(t: TableData) {
    const view = viewFor(this.withVoice(t), '').voice;
    for (const ws of this.ctx.getWebSockets()) {
      const a = ws.deserializeAttachment() as { uid: string; caps?: { voice?: boolean } };
      try { this.out(ws, JSON.stringify(a.caps?.voice ? { type: 'voice', voice: this.voiceFor(t, a.uid, view) } : { type: 'state', view: this.vf(t, a.uid, ws) })); } catch { /* اتصال مغلق */ }
    }
  }

  /** غرفة الصوت تسأل: هل هو عضو، وش اسمه، ومين مكتوم (قراءة فقط، ما تمر بطابور اللعب) */
  async voiceInfo(uid: string): Promise<VoiceInfo> {
    const t = await this.load();
    if (!t) return { name: null, blocked: [] };
    // طاولة البطولة: اللاعبين يتكلمون بينهم لو سمح المنظّم (والمتفرجين يسمعونهم)،
    // والمتفرجين لهم صوت بينهم دايم، واللاعبين ما يسمعونهم
    const tourPlayer = !!t.tour?.uids.includes(uid);
    if (t.tour && tourPlayer && !t.tour.voice) return { name: null, blocked: [] };
    await this.loadVoice();
    // المحظورين من المطوّر من المحادثة الصوتية: مثل المكتوم من المالك (ما ينسمع صوته أبداً، حتى لو كان فاتح المايك قبل الحظر)
    const inVoice = [...new Set([uid, ...Object.keys(this.voiceMap)])];
    const devBanned = await this.env.PRESENCE.get(this.env.PRESENCE.idFromName('global')).bannedFrom('voice', inVoice).catch(() => [] as string[]);
    // نحدّث المحفوظ: من انتهى حظره ينشال، والجديد ينضاف
    const next = new Set([...this.devVoiceBanned].filter((u) => !inVoice.includes(u)).concat(devBanned));
    if (next.size !== this.devVoiceBanned.size || [...next].some((u) => !this.devVoiceBanned.has(u))) {
      this.devVoiceBanned = next;
      await this.ctx.storage.put('devVoice', [...next]);
    }
    return { name: memberName(t, uid), blocked: [...new Set([...voiceBlockedOf(t), ...devBanned])], ...(tourPlayer ? { only: t.tour!.uids.filter(Boolean) } : {}) };
  }

  /** قائمة الصوت لكل شخص: في طاولة البطولة اللاعب يشوف اللاعبين بس */
  private voiceFor(t: TableData, uid: string, list: TableView['voice']): TableView['voice'] {
    if (!t.tour || !t.tour.uids.includes(uid)) return list;
    return t.tour.voice ? list.filter((m) => t.tour!.uids.includes(m.uid)) : [];
  }

  /**
   * المطوّر حظر (أو فك حظر) حساب موجود في هالطاولة: يطبق على طول بدون انتظار.
   * ننسى المحفوظ عنه، ولو الحظر يشمل الصوت ينكتم في المحادثة الحين، ويوصله تنبيه واضح
   */
  async devBan(uid: string, notices: string[], voice: boolean): Promise<void> {
    this.banCache.delete(uid);
    await this.loadVoice();
    const had = this.devVoiceBanned.has(uid);
    if (voice) this.devVoiceBanned.add(uid); else this.devVoiceBanned.delete(uid);
    if (voice !== had) await this.ctx.storage.put('devVoice', [...this.devVoiceBanned]);
    if (voice) { await this.loadVoice(); this.toVoice((v, id) => v.block(id, uid)); }
    if (voice || had) { const t = this.table ?? (await this.load()); if (t) this.pushVoice(t); }
    if (!notices.length) return;
    for (const w of this.ctx.getWebSockets()) {
      if (w.readyState !== WebSocket.OPEN || (w.deserializeAttachment() as { uid: string }).uid !== uid) continue;
      for (const message of notices) { try { w.send(JSON.stringify({ type: 'notice', message })); } catch { /* closed */ } }
    }
  }

  /** غرفة الصوت تغيّرت قائمتها: نحفظها لحالها ونرسلها (ما نلمس حالة اللعب) */
  async voiceChanged(list: Record<string, VoiceMember>, ver: number, events: string[], except?: string, about: string[] = except ? [except] : []): Promise<void> {
    await this.loadVoice();
    if (ver <= this.voiceVer) return;
    this.voiceMap = list;
    this.voiceVer = ver;
    await this.ctx.storage.put({ voiceList: list, voiceVer: ver });
    const t = this.table ?? (await this.load());
    if (!t) return;
    const view = viewFor(this.withVoice(t), '').voice;
    for (const ws of this.ctx.getWebSockets()) {
      const a = ws.deserializeAttachment() as { uid: string; caps?: { voice?: boolean } };
      try {
        // البطولة: اللاعبين ما يوصلهم شي عن صوت المتفرجين
        // (انضم أو غادر متفرج، أو انقطع: أي حدث صوت عن غير اللاعبين ما يوصلهم أبداً)
        const hide = !!t.tour && t.tour.uids.includes(a.uid) && (!about.length || about.some((u) => !t.tour!.uids.includes(u)));
        if (events.length && a.uid !== except && !hide) this.out(ws, JSON.stringify({ type: 'events', events }));
        // التطبيقات الجديدة: رسالة صغيرة فيها القائمة بس. القديمة: الحالة كاملة كالسابق
        this.out(ws, JSON.stringify(a.caps?.voice ? { type: 'voice', voice: this.voiceFor(t, a.uid, view) } : { type: 'state', view: this.vf(t, a.uid, ws) }));
      } catch { /* اتصال مغلق */ }
    }
  }

  // ───── WebSocket ─────

  async fetch(request: Request): Promise<Response> {
    return this.serial(() => this.fetchInner(request), 'connect');
  }

  private async fetchInner(request: Request): Promise<Response> {
    const uid = request.headers.get('X-Uid');
    if (!uid || request.headers.get('Upgrade') !== 'websocket') return new Response('bad request', { status: 400 });
    // العضوية تنفحص مرة ثانية هنا (داخل الطابور): الفحص الأول قبل الطابور، ولو انطرد بينهم كان ينفتح له اتصال بعد الطرد
    {
      let cur = await this.load();
      // لاعب البطولة رجع (حل مكانه روبوت): ياخذ مقعده على طول
      if (cur?.tour && !inTable(cur, uid)) {
        const k = cur.tour.uids.indexOf(uid);
        const back = k >= 0 ? tourRestore(cur, uid, cur.tour.names?.[k] || 'لاعب') : null;
        if (back && back.table !== cur) {
          cur = markBack(markLobbyBack(back.table, uid), uid);
          await this.save(cur);
          this.broadcast(back.back ? [`رجع ${memberName(cur, uid) ?? 'لاعب'} لمقعده`] : []);
        }
      }
      // غرفة انتظار البطولة: المشارك اللي رجع من مباراته يدخل على طول (كان ينتظر ثلاث محاولات، ولو فشلت تطلع له «أُغلقت الطاولة»)
      const wname = cur?.tourWait && waitOpen(cur) && cur.tourWait.members.includes(uid) ? cur.tourWait.names?.[uid] : undefined;
      if (cur && wname && !inTable(cur, uid)) {
        cur = { ...cur, spectators: [...cur.spectators, { uid, username: wname, isBot: false }] };
        await this.save(cur);
        this.broadcast([]);
      }
      if (cur && !inTable(cur, uid)) return new Response('not-a-member', { status: 403 });
    }
    const pair = new WebSocketPair();
    this.ctx.acceptWebSocket(pair[1]);
    const ua = request.headers.get('User-Agent') ?? '';
    const plat = /okhttp|android/i.test(ua) ? 'أندرويد' : /cfnetwork|darwin|iphone|ios/i.test(ua) ? 'آيفون' : 'آخر';
    pair[1].serializeAttachment({ uid, plat, at: Date.now(), gen: Number(new URL(request.url).searchParams.get('gen') ?? 0) || 0 });
    // مركز اللاعب يعرف طاولته الحالية (حظر المطوّر يوصل لها على طول، مهما كانت طريقة دخوله)
    this.ctx.waitUntil(this.env.HUBS.get(this.env.HUBS.idFromName(uid)).setTable(this.ctx.id.toString()).catch(() => {}));
    const t = await this.load();
    await this.loadVoice();
    if (t) pair[1].send(JSON.stringify({ type: 'state', view: this.vf(t, uid, pair[1]) }));
    this.sendCue(pair[1]);
    // نسخة قديمة: نافذة «حدّث التطبيق» مرة في اليوم (لو المطور مشغّلها). مباراة البطولة ما يقطعها شي
    if (!t?.tour && (Number(new URL(request.url).searchParams.get('gen') ?? 0) || 0) < QUICK_GEN) {
      this.ctx.waitUntil((async () => {
        const message = await this.env.HUBS.get(this.env.HUBS.idFromName(uid)).oldAppBox();
        if (!message) return;
        await new Promise((ok) => setTimeout(ok, 1500));
        pair[1].send(JSON.stringify({ type: 'notice', message }));
      })().catch(() => {}));
    }
    // القيد والقطع: نجهز حظر التسجيلة من الحين عشان التسجيلة توقف اللعب بدون أي انتظار
    if (t && kindOf(t) === 'baloot') this.ctx.waitUntil(this.banOf(uid));
    // طاولة البطولة: المتفرج يسمع إنه دخل يتفرج (والباقين ما يدرون)
    if (t?.tour && !t.tour.uids.includes(uid)) pair[1].send(JSON.stringify({ type: 'events', events: ['دخلت تتفرج'] }));
    // المالك رجع (أو فتح الطاولة): يوصله أي طلب انضمام لسا ينتظر رده (آخر 5 دقائق)
    if (t && uid === t.ownerUid) {
      for (const [rid, r] of Object.entries(t.joinRequests ?? {})) {
        if (r.status === 'pending' && Date.now() - r.at < JOIN_REQUEST_HOLD_MS) pair[1].send(JSON.stringify({ type: 'joinRequest', uid: rid, name: r.name }));
      }
    }
    // عاد لاعب منقطع قبل انتهاء المهلة: يستعيد مقعده
    if (t?.away?.[uid] !== undefined) await this.save(markBack(t, uid));
    // رجع خلال مهلة الانقطاع القصير: ولا كأنه انقطع (ما أُعلن شي، فما نعلن رجوعه)
    const pending = (await this.ctx.storage.get<Record<string, number>>('pendingOffline')) ?? {};
    if (pending[uid] !== undefined) {
      this.noteSlow(`رجع الاتصال ${this.who(pair[1])} بعد=${((Date.now() - pending[uid]) / 1000).toFixed(1)}s`);
      delete pending[uid];
      await this.ctx.storage.put('pendingOffline', pending);
    }
    // كان منقطعاً (شبكة أو أُغلق التطبيق) ورجع: نعلن رجوعه للبقية
    const offline = (await this.ctx.storage.get<Record<string, number>>('offline')) ?? {};
    if (offline[uid] !== undefined) {
      delete offline[uid];
      await this.ctx.storage.put('offline', offline);
      const silent = !!t?.tour && !t.tour.uids.includes(uid);
      if (t && inTable(this.table ?? t, uid) && !silent) this.broadcast([`عاد اتصال ${memberName(this.table ?? t, uid) ?? 'لاعب'}`], uid);
    }
    // خارج اللعب: عاد قبل مهلة الخروج، ومن ليس متصلاً من الحاضرين تبدأ مهلته
    const cur = this.table;
    if (cur) {
      const connected = new Set(this.ctx.getWebSockets().filter((w) => w.readyState === WebSocket.OPEN)
        .map((w) => (w.deserializeAttachment() as { uid: string }).uid));
      connected.add(uid);
      const next = sweepLobbyGhosts(markLobbyBack(cur, uid), connected, Date.now());
      if (next !== cur) await this.save(next);
    }
    // عاد قبل انتهاء مهلة المحادثة الصوتية: يبقى فيها
    if (this.voiceMap[uid]) this.toVoice((v) => v.back(uid));
    await this.ctx.storage.delete('emptySince');
    await this.schedule();
    // أول فحص للنبضات (الاتصال الجديد ما نبض بعد، فقد لا يكون في المنبه فحص)
    const next = await this.ctx.storage.getAlarm();
    const firstCheck = Date.now() + this.staleAfter() + STALE_CHECK_MS;
    if (next === null || next > firstCheck) await this.ctx.storage.setAlarm(firstCheck);
    return new Response(null, { status: 101, webSocket: pair[0] });
  }

  async webSocketMessage(ws: WebSocket, raw: string | ArrayBuffer) {
    // قدرات التطبيق: تنحفظ على الاتصال نفسه (بدون طابور)
    if (typeof raw === 'string' && raw.startsWith('{"type":"caps"')) {
      try { const m = JSON.parse(raw) as { voice?: boolean; z?: boolean; lock?: boolean }; ws.serializeAttachment({ ...(ws.deserializeAttachment() as object), caps: { voice: m.voice === true, z: m.z === true, lock: m.lock === true } }); } catch { /* تجاهل */ }
      return;
    }
    // عصا البلياردو وهي تتحرك: تنرسل للخصم والمتفرجين على طول (بدون طابور ولا حفظ)
    if (typeof raw === 'string' && raw.startsWith('{"type":"cue"')) { this.relayCue(ws, raw); return; }
    let label = 'message';
    try { const m = JSON.parse(typeof raw === 'string' ? raw : new TextDecoder().decode(raw)) as { type?: string; action?: { type?: string } }; label = `msg:${m.type}${m.action?.type ? `:${m.action.type}` : ''}`; } catch { /* label only */ }
    return this.serial(() => this.webSocketMessageInner(ws, raw), label);
  }

  /** آخر مكان لعصا البلياردو (في الذاكرة بس): اللي يدخل في نص الدور يشوفها على طول */
  private lastCue: { seat: number; no: number; text: string } | null = null;
  private poolTurn(): { seat: number; no: number } | null {
    const t = this.table;
    if (!t || kindOf(t) !== 'pool' || !t.cards) return null;
    const s = t.cards.state as PoolState;
    return s.phase === 'playing' ? { seat: s.seats[s.turn], no: s.no } : null;
  }
  private relayCue(ws: WebSocket, raw: string) {
    if (raw.length > 200) return;
    let m: { n?: unknown; a?: unknown; p?: unknown; x?: unknown; y?: unknown };
    try { m = JSON.parse(raw); } catch { return; }
    const now = this.poolTurn();
    const { uid } = ws.deserializeAttachment() as { uid: string };
    // صاحب الدور بس، وللضربة الجاية بس (المتأخرة عن ضربة خلصت ما تنفع)
    if (!now || m.n !== now.no || this.table!.seats[now.seat]?.uid !== uid) return;
    const num = (v: unknown, lo: number, hi: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, Math.round(v))) : null);
    const a = num(m.a, 0, 3600), p = num(m.p, 0, 100);
    if (a === null || p === null) return;
    const x = num(m.x, 0, 1270), y = num(m.y, 0, 2540);
    const text = JSON.stringify({ type: 'cue', n: now.no, a, p, ...(x !== null && y !== null ? { x, y } : {}) });
    this.lastCue = { ...now, text };
    for (const w of this.ctx.getWebSockets()) {
      if (w === ws || (w.deserializeAttachment() as { uid: string }).uid === uid || !this.live(w)) continue;
      this.out(w, text);
    }
  }
  private sendCue(ws: WebSocket) {
    const now = this.poolTurn();
    if (now && this.lastCue && this.lastCue.no === now.no && this.lastCue.seat === now.seat) this.out(ws, this.lastCue.text);
  }

  private async webSocketMessageInner(ws: WebSocket, raw: string | ArrayBuffer) {
    const { uid } = ws.deserializeAttachment() as { uid: string };
    let msg: ClientMessage;
    try { msg = JSON.parse(typeof raw === 'string' ? raw : new TextDecoder().decode(raw)); } catch { return; }
    const t = await this.load();
    if (!t) return;
    // الدردشة الكتابية: الاختيار يُحفظ على الاتصال نفسه، فلا تُرسل له الرسائل إن أطفأها
    if (msg.type === 'chatPref') {
      ws.serializeAttachment({ ...(ws.deserializeAttachment() as object), chatOff: msg.off === true });
      return;
    }
    // التطبيق يطلب الحالة الحالية (ما وصله شي من الطاولة فترة، أو رجع للتطبيق): نرسلها له هو بس.
    // تضمن إن شاشته ما تبقى على حالة قديمة (مثل: صار دوره وما درى)، وتكشف الاتصال الميت بسرعة
    if ((msg as { type?: string }).type === 'sync') {
      this.out(ws, JSON.stringify({ type: 'state', view: this.vf(t, uid, ws) }));
      this.sendCue(ws);
      return;
    }
    if (msg.type === 'chat') {
      // حظر المطوّر من الدردشة الكتابية: الرسالة ما تنرسل، وصاحبها يجيه تنبيه واضح
      const banned = (await this.banOf(uid)).chat;
      if (banned !== undefined) { ws.send(JSON.stringify({ type: 'notice', message: banMessage('chat', banned, Date.now()) })); return; }
      const error = this.chat(ws, t, uid, msg.text);
      if (error) ws.send(JSON.stringify({ type: 'error', message: error }));
      return;
    }
    if (msg.type === 'report') {
      const r = await this.report(t, uid, msg);
      ws.send(JSON.stringify(r.error ? { type: 'error', message: r.error } : { type: 'events', events: ['تم إرسال بلاغك'] }));
      return;
    }
    // رقم الحركة (mid): التطبيق يعيد إرسال الحركة لو انقطع النت قبل ما يوصله الرد.
    // لو كانت وصلت ونُفذت قبل، ما تنحسب مرتين: نرد بالحالة الحالية والتأكيد بس
    const rawMid = (msg as { mid?: unknown }).mid;
    const mid = typeof rawMid === 'string' ? rawMid.slice(0, 40) : null;
    if (mid && this.seenMid(uid, mid)) {
      this.out(ws, JSON.stringify({ type: 'state', view: this.vf(t, uid, ws) }));
      this.out(ws, JSON.stringify({ type: 'ack', mid, dup: true }));
      return;
    }
    try {
      await this.handle(t, uid, msg);
      if (mid) { this.rememberMid(uid, mid); this.out(ws, JSON.stringify({ type: 'ack', mid })); }
    } catch (e) {
      const code = (e as Error).message;
      const text = e instanceof IllegalAction || e instanceof DominoError || e instanceof JackarooError || e instanceof LudoError || e instanceof CardsError ? code : ERRORS[code] ?? 'تعذّر تنفيذ الطلب';
      this.gl(`${this.seatTag(uid)} ❌ رفض ${msg.type}${'action' in msg && msg.action && typeof msg.action === 'object' ? `:${String((msg.action as { type?: unknown }).type)}` : ''}: ${code}`);
      if (mid) this.rememberMid(uid, mid);
      this.out(ws, JSON.stringify({ type: 'error', message: text, ...(mid ? { mid } : {}) }));
    }
  }

  /** أرقام آخر الحركات لكل لاعب (لتجاهل الحركة المعادة) — في الذاكرة، تكفي لدقائق الانقطاع */
  private mids = new Map<string, string[]>();
  private seenMid(uid: string, mid: string) { return this.mids.get(uid)?.includes(mid) ?? false; }
  private rememberMid(uid: string, mid: string) {
    const list = this.mids.get(uid) ?? [];
    list.push(mid);
    if (list.length > 30) list.shift();
    this.mids.set(uid, list);
  }

  /**
   * إرسال لاتصال: التطبيقات اللي تدعم الضغط (caps.z) توصلها الرسائل الكبيرة (حالة الطاولة) مضغوطة deflate-raw
   * (أصغر ٣–٤ مرات، فتوصل أسرع على النت الضعيف). الضغط غير متزامن، فكل رسائل الاتصال تمشي بطابور واحد
   * عشان توصل بنفس ترتيبها.
   */
  private outQ = new WeakMap<WebSocket, Promise<void>>();
  private out(ws: WebSocket, text0: string) {
    // النسخة القديمة من التطبيق: كلام الكنكان القديم (قبل «مشروع» و«أول نزول»)
    const text = !STAGING && this.table && kindOf(this.table) === 'konkan' && ((ws.deserializeAttachment() as { gen?: number } | null)?.gen ?? 0) < 2 ? oldKonkanWords(text0) : text0;
    const z = (ws.deserializeAttachment() as { caps?: { z?: boolean } }).caps?.z === true;
    const prev = this.outQ.get(ws);
    // رسالة صغيرة (أو تطبيق ما يدعم الضغط) وما قبلها شي ينتظر: ترسل على طول
    if (!prev && (!z || text.length < 600)) { try { ws.send(text); } catch { /* مغلق */ } return; }
    const next = (prev ?? Promise.resolve()).then(async () => {
      try { ws.send(z && text.length >= 600 ? await deflateRaw(text) : text); } catch { /* مغلق */ }
    });
    this.outQ.set(ws, next);
    void next.then(() => { if (this.outQ.get(ws) === next) this.outQ.delete(ws); });
  }

  /**
   * اتصال صاحبه ما عاد في الطاولة (انطرد أو طلع وبقى اتصاله): ما يستلم شي، وينقفل.
   * يرجع true لو الاتصال لعضو حالي ومفتوح.
   */
  private live(ws: WebSocket): boolean {
    if (ws.readyState !== WebSocket.OPEN) return false;
    const t = this.table;
    const { uid } = ws.deserializeAttachment() as { uid: string };
    if (t && !inTable(t, uid)) {
      try { ws.close(1000, 'not-a-member'); } catch { /* مغلق */ }
      return false;
    }
    return true;
  }

  /** سطر من الطاولة نفسها في الدردشة (مثل الدعوات): uid = system، والتطبيق ما يقرأه مرة ثانية */
  private systemChat(text: string) {
    const out = JSON.stringify({ type: 'chat', uid: 'system', name: 'الطاولة', text });
    for (const w of this.ctx.getWebSockets()) {
      if (!this.live(w) || (w.deserializeAttachment() as { chatOff?: boolean }).chatOff) continue;
      try { w.send(out); } catch { /* مغلق */ }
    }
  }

  /**
   * بلاغ عن لاعب (أي أحد في الطاولة): السيرفر يتحقق منه بنفسه من ذاكرة الطاولة،
   * ولو تحقق يوصل للدعم على طول ومعه الدليل بس. «أخرى» ما يتحقق منه: يروح بملاحظة المبلِّغ.
   * ما يبلّغ على نفسه أو روبوت، ونفس البلاغ ما يتكرر قبل ١٠ دقايق، وبحد ٥ بلاغات بالساعة
   */
  private async report(t: TableData, uid: string, msg: { uid?: unknown; reason?: unknown; note?: unknown }): Promise<{ error?: string }> {
    if (!inTable(t, uid)) return { error: 'لست في هذه الطاولة' };
    const target = typeof msg.uid === 'string' ? msg.uid : '';
    if (!target || target === uid || target.startsWith('bot-')) return { error: 'ما تقدر تبلّغ على هذا' };
    const targetName = memberName(t, target);
    if (!targetName) return { error: 'اللاعب ما عاد في الطاولة' };
    const reason = REPORT_REASONS.some((x) => x.id === msg.reason) ? String(msg.reason) : 'other';
    const note = typeof msg.note === 'string' ? msg.note.replace(/\s+/g, ' ').trim().slice(0, 300) : '';
    if (reason === 'other' && note.length < 3) return { error: 'اكتب وش صار في الملاحظة' };
    const now = Date.now();
    const key = `${uid}>${target}>${reason}`;
    // تكرار نفس البلاغ قبل ١٠ دقايق: نفس الرد (ما يوصل الدعم مرتين)
    if (now - (this.lastReport.get(key) ?? 0) < 10 * 60_000) return {};
    const hourKey = `${uid}#${Math.floor(now / 3600_000)}`;
    const count = this.lastReport.get(hourKey) ?? 0;
    if (count >= 5) return { error: 'أرسلت بلاغات كثيرة، جرّب بعد شوي' };
    this.lastReport.set(hourKey, count + 1);
    const evidence = verifyReport(reason, target, this.recent, now, this.matchNo);
    this.gl(`${this.seatTag(uid)} بلّغ على ${this.seatTag(target)} (${reason}) — ${evidence ? 'تحقق' : 'ما تحقق'}`);
    // ما تحقق: ما يوصل الدعم، والمبلِّغ يجيه نفس الرد (ما نقول له تحقق أو لا)
    if (!evidence) return {};
    const seat = seatOf(t, target);
    const text = reportText({
      reporter: memberName(t, uid) ?? 'لاعب', target: targetName, reason, note,
      game: GAME_NAMES[kindOf(t)] ?? kindOf(t), tableId: t.id, seat: seat === null ? 'مشاهد' : `المقعد ${seat + 1}`, at: now, evidence,
    });
    try {
      await this.env.HUBS.get(this.env.HUBS.idFromName('__support__')).supportCreate({ uid: REPORTS_UID, username: memberName(t, uid) ?? '', kind: 'complaint', text, target: { uid: target, name: targetName } }, []);
    } catch { return { error: 'تعذّر إرسال البلاغ، حاول مرة ثانية' }; }
    this.lastReport.set(key, now);
    // تنبيه للمطور على طول (لو كان فاتح التطبيق): البلاغ في الدعم
    void (async () => {
      // المطور من قائمة حساباته (بالإيميل) والدعم بأسمائهم
      const devUids = await this.db().listIds('devs').catch(() => [] as string[]);
      const supUids = await Promise.all(SUPPORT_USERNAMES.map(async (n) => String((await this.db().get('usernames', usernameKey(n)).catch(() => null))?.uid ?? '')));
      for (const devUid of new Set([...devUids, ...supUids])) {
        if (devUid) await this.env.HUBS.get(this.env.HUBS.idFromName(devUid)).notify(`🚩 بلاغ ${reason === 'other' ? '' : 'متحقق منه '}على ${targetName} (${REPORT_REASONS.find((x) => x.id === reason)?.label}) — في الدعم`).catch(() => {});
      }
    })();
    return {};
  }

  /** رسالة دردشة: تصل لكل الموجودين إلا من أطفأ الدردشة عنده. يرجع نص الخطأ إن رُفضت */
  /** حظر المطوّر (من غرفة Presence)، محفوظ ١٠ ثواني عشان ما نسأل مع كل رسالة (والحظر الجديد يمسحه على طول) */
  private banCache = new Map<string, { at: number; ban: Partial<Record<BanType, number>> }>();
  private async banOf(uid: string): Promise<Partial<Record<BanType, number>>> {
    const hit = this.banCache.get(uid);
    if (hit && Date.now() - hit.at < 10_000) return hit.ban;
    const ban = await this.env.PRESENCE.get(this.env.PRESENCE.idFromName('global')).banGet(uid).catch(() => hit?.ban ?? {});
    this.banCache.set(uid, { at: Date.now(), ban });
    return ban;
  }

  private chat(ws: WebSocket, t: TableData, uid: string, raw: unknown): string | null {
    // البطولة: اللاعبين يكتبون لو سمح المنظّم، والمتفرجين يقرون بس
    if (t.tour && !(t.tour.chat && t.tour.uids.includes(uid))) return t.tour.chat ? 'الكتابة للاعبين بس' : 'الدردشة مقفلة في طاولة البطولة';
    if ((ws.deserializeAttachment() as { chatOff?: boolean }).chatOff) return 'الدردشة غير مفعّلة عندك';
    if (!inTable(t, uid)) return 'لست في هذه الطاولة';
    // الكلمات البذيئة تنستبدل بنجوم (والسجل يحفظ النص الأصلي للبلاغات)
    const original = String(raw ?? '').replace(/\s+/g, ' ').trim().slice(0, CHAT_MAX);
    const text = maskBadWords(original);
    if (!text) return null;
    const now = Date.now();
    if (now - (this.lastChat.get(uid) ?? 0) < CHAT_GAP_MS) return 'انتظر لحظة قبل الرسالة الجاية';
    this.lastChat.set(uid, now);
    this.rec('chat', original, uid);
    const out = JSON.stringify({ type: 'chat', uid, name: memberName(t, uid) ?? 'لاعب', text });
    for (const w of this.ctx.getWebSockets()) {
      if (!this.live(w) || (w.deserializeAttachment() as { chatOff?: boolean }).chatOff) continue;
      try { w.send(out); } catch { /* closed */ }
    }
    return null;
  }

  private async handle(t: TableData, uid: string, msg: ClientMessage, system = false) {
    // طاولة البطولة: اللاعب يلعب بس، والإدارة كلها للسيرفر
    if (t.tour && !system && !TOUR_ALLOWED.has(msg.type)) throw new Error('tour-locked');
    // غرفة الانتظار: ما فيها لعب ولا إدارة، الطلعة بس
    if (t.tourWait && !system && msg.type !== 'leave') throw new Error('tour-locked');
    if (t.quick && !system && !QUICK_ALLOWED.has(msg.type)) throw new Error('quick-locked');
    const isOwner = uid === t.ownerUid;
    // الطاولة الثابتة وصاحبها غايب: اللي ورث الملكية (الأقدم) يبدأ اللعب ويختار اللاعبين ويدعو بس،
    // وما يقدر يغيّر الرقم السري ولا يحذف الطاولة ولا يطرد/يحظر ولا يغيّر اللعبة أو إعداداتها
    if (isOwner && t.pinned && uid !== t.pinned.owner && HEIR_BLOCKED.has(msg.type)) throw new Error('not-owner');
    switch (msg.type) {
      case 'action': {
        const seat = seatOf(t, uid);
        if (seat === null || !t.game) throw new Error('not-a-player');
        const action = parseAction(msg.action, seat);
        if (!action) throw new Error('bad-action');
        // خلال المهلة بين قرار اللاعب السابق وانتقال الدور (أو كشف أوراق «سوا») لا يُقبل قرار جديد
        // (التسجيلة تنقبل في أي وقت، حتى وقت كشف أوراق سوا)
        // حظر المطوّر من تسجيل القيد
        if (action.type === 'qaid' || action.type === 'qaidOpen') {
          // الحظر محفوظ من وقت دخوله: اللعب يوقف على طول، ما ننتظر خدمة ثانية (والتحديث في الخلفية)
          const known = this.banCache.get(uid)?.ban;
          const fresh = this.banOf(uid);
          const banned = (known ?? await fresh).qaid;
          if (banned !== undefined) {
            const m = banMessage('qaid', banned, Date.now());
            for (const w of this.ctx.getWebSockets()) if ((w.deserializeAttachment() as { uid?: string } | null)?.uid === uid) { try { w.send(JSON.stringify({ type: 'notice', message: m })); } catch { /* مغلق */ } }
            throw new IllegalAction(m);
          }
        }
        // (وبعد نهاية الصكة أو التسجيلة: ورقة لعبها وهي في الطريق ما تنحسب، وترجع ليده بهدوء)
        if ((holding(t) || t.sawa || t.pick || t.game.lastHand) && action.type !== 'qaid' && action.type !== 'qaidOpen') { this.gl(`${this.seatTag(uid)} حركة متجاهلة (مهلة/سوا/نهاية الصكة): ${actionSig(action)}`); break; }
        this.gl(`${this.seatTag(uid)} حركة: ${actionSig(action)}`);
        const r = applyWithEvents(t, action, rng);
        // تسجيلة خاطئة: تنحفظ في ذاكرة الطاولة (للتحقق لو أحد بلّغ عليه)
        const qr = r.table.game?.qaidResult;
        if (action.type === 'qaid' && qr && qr.by === seat && !qr.correct) {
          const now = Date.now();
          this.recent = pushRecent(this.recent, { at: now, uid, kind: 'wrongQaid', match: this.matchNo,
            text: qaidSnapshot(t.game, r.table.game!, t.seats.map((m, i) => m?.username ?? `المقعد ${i + 1}`), seat, qr.target, qr.kind, now) });
        }
        await this.save(r.table);
        this.broadcast(r.events, undefined, r.voices);
        if (r.table.game?.phase === 'matchOver') await this.publish(r.table);
        break;
      }
      case 'domino':
      case 'jackaroo':
      case 'ludo': {
        const seat = seatOf(t, uid);
        if (seat === null || !t[msg.type]) throw new Error('not-a-player');
        const action = msg.type === 'domino' ? parseDomino(msg.action, seat) : msg.type === 'jackaroo' ? parseJackaroo(msg.action, seat) : parseLudo(msg.action, seat);
        if (!action) throw new Error('bad-action');
        // الحجر لسه يمشي: ما يُقبل لعب جديد لين يوصل
        if (holding(t)) {
          // السبعة: اختار الحجر الثاني والأول لسه يمشي
          const q = msg.type === 'jackaroo' ? queueSeven(t, action) : null;
          if (q) { await this.save(q); this.broadcast([]); }
          break;
        }
        const r = applyOther(this.withLockCaps(t), action, rng);
        await this.save(r.table);
        this.broadcast(r.events);
        if (!otherActive(r.table)) await this.publish(r.table);
        break;
      }
      case 'cards': {
        const seat = seatOf(t, uid);
        if (seat === null || !t.cards) throw new Error('not-a-player');
        const move = parseCards(msg.action, seat);
        if (!move) throw new Error('bad-action');
        if (kindOf(t) === 'chess' && move.action.op === 'button' && move.action.id === 'draw') await this.needDrawApp(t, seat);
        this.gl(`${this.seatTag(uid)} حركة: ${move.action.op === 'card' ? `ورقة ${move.action.id}` : move.action.id}`);
        const r = applyOther(t, move, rng);
        await this.save(r.table);
        this.broadcast(r.events);
        if (!otherActive(r.table)) await this.publish(r.table);
        break;
      }
      case 'addBot': {
        if (!isOwner) throw new Error('not-owner');
        if (!seatIn(t, msg.seat)) throw new Error('bad-seat');
        // أسماء الروبوتات حسب ملف اللي ضغط «إضافة روبوت» (أنثى: أسماء بنات)
        const next = addBot(t, msg.seat, Math.random, await this.female(uid));
        try {
          await this.db().adjustCoins(uid, -COINS.addBot);
        } catch (e) {
          throw new Error((e as Error).message);
        }
        await this.save(next);
        this.broadcast([`أُضيف ${next.seats[msg.seat]!.username}`]);
        await this.publish(next);
        break;
      }
      case 'start': {
        if (!isOwner) throw new Error('not-owner');
        if (kindOf(t) === 'baloot' && !isFull(t)) throw new TableError('not-full');
        // مؤقت الدور: اللي اختاره المالك من القائمة (بدونه يبقى اختيار المباراة السابقة)
        // الشطرنج: بدل مؤقت الدور ساعة لكل لاعب (دقايق)
        const chessMins = kindOf(t) === 'chess' ? (validChessMins(msg.chessClock) ?? 0) : 0;
        const limit = kindOf(t) === 'chess' ? 0 : validTurnLimit(msg.turnLimit);
        // خيارات الباقة الاحترافية (البلوت): تنضبط قبل البداية بس، ولو المالك مشترك
        const baloot = kindOf(t) === 'baloot';
        const ownerPro = baloot && await this.isPro(t.ownerUid);
        // مقاعد المشتركين: زر «ورق» متاح لهم حتى لو مو دورهم
        const proSeats = baloot ? (await Promise.all(t.seats.map(async (m, i) => (m && !m.isBot && await this.isPro(m.uid) ? i : -1)))).filter((i) => i >= 0) : [];
        // الخيارات الإضافية (القيد والقطع، وإعلان المشاريع يدوي، وقفل سوا) ما تتفعل إلا لو كل اللاعبين مشتركين
        // (الروبوت ما يمنعها)
        const allPro = ownerPro && t.seats.every((m, i) => !m || m.isBot || proSeats.includes(i));
        const wanted = msg.manualProjects === true || msg.qaid === true || msg.sawa === false || msg.autoLast === false;
        // تحديد المشروع يدوي: مع القيد الحر بس، ويشغّل معه الإعلان اليدوي
        const pickProject = allPro && msg.qaid === true && msg.freeQaid === true && msg.pickProject === true;
        const manualProjects = allPro && (msg.manualProjects === true || pickProject);
        const qaid = allPro && msg.qaid === true;
        // القيد الحر: شاشته في التطبيق الجديد بس، فلازم كل اللاعبين محدّثين
        const freeQaid = qaid && msg.freeQaid === true;
        const qaidSecs = validQaidSecs(msg.qaidSecs);
        if (freeQaid) for (const m of t.seats) if (m && !m.isBot) await this.needFreeQaidApp(m.uid, m.username);
        // زر سوا: يطلع للكل تلقائياً، ويتقفل بس لو كل اللاعبين مشتركين
        const sawaOff = allPro && msg.sawa === false;
        // السحب التلقائي للورقة الأخيرة: مفعّل افتراضياً، ويتقفل بس لو كل اللاعبين مشتركين
        const autoLastOff = allPro && msg.autoLast === false;
        this.matchNo++;
        // التريكس فرق: كشف أوراق ٢ أو بدون (يختاره المالك مع المؤقت)
        const twos = kindOf(t) === 'trix' && typeof msg.twos === 'boolean' ? { trixTwos: msg.twos } : {};
        const started = startAny({ ...t, ...twos, ...(limit === null ? {} : { turnLimit: limit }), manualProjects, qaid, freeQaid, qaidSecs, pickProject, sawaOff, autoLastOff, proSeats }, rng);
        const { events, voices } = started;
        if (limit) events.push(`وقت كل دور ${limit} ثانية`);
        if (chessMins) events.push(`ساعة الشطرنج: ${chessMins} دقيقة لكل لاعب`);
        if (manualProjects) events.push('إعلان المشاريع يدوي');
        if (qaid) events.push('القيد والقطع مفعّل: اللعب حر، والغلط يتسجّل');
        if (freeQaid) events.push('القيد الحر مفعّل: المسجّل يحدد الورقة بنفسه', `مؤقت التسجيل ${qaidSecs} ثانية`);
        if (pickProject) events.push('تحديد المشروع يدوي: كل لاعب يحدد أوراق مشروعه بنفسه');
        if (sawaOff) events.push('زر سوا مقفل');
        if (autoLastOff) events.push('السحب التلقائي للورقة الأخيرة مقفل');
        if (ownerPro && wanted && !allPro) events.push('الخيارات الإضافية ما تفعّلت: لازم كل اللاعبين يكونون مشتركين في الباقة');
        const stamped = stampMatchOptions(started.table);
        const { chessClock: _oldClock, ...noClock } = stamped;
        void _oldClock;
        const clock = newChessClock(chessMins);
        const next: TableData = clock ? { ...noClock, chessClock: clock } : noClock;
        await this.save(next);
        this.broadcast(events, undefined, voices);
        await this.publish(next);
        break;
      }
      case 'removePassword':
      case 'deleteTable': {
        // الطاولة الثابتة (برقم سري): صاحبها يلغي الرقم السري فترجع عامة عادية (تنحذف تلقائي لو غادرها الكل)، أو يحذفها على طول
        if (!t.pinned) throw new Error('bad-request');
        // صاحبها الأصلي بس (مو اللي انتقلت له الملكية وهو غايب)
        if (uid !== t.pinned.owner) throw new Error('not-owner');
        const owner = t.pinned.owner;
        const { pinned: _p, ...rest } = t; void _p;
        const next = { ...(rest as TableData), isPrivate: false };
        if (this.env.DEV_AUTH !== '1') await this.db().update('users', owner, { pinnedTable: '' }).catch(() => {});
        await this.save(next);
        if (msg.type === 'deleteTable') {
          this.gl('حذف المالك الطاولة الثابتة');
          this.broadcast(['حذف المالك الطاولة']);
          await this.closeTable();
          return;
        }
        this.gl('أُلغي الرقم السري للطاولة الثابتة');
        this.broadcast(['أُلغي الرقم السري: الطاولة صارت عامة عادية']);
        await this.publish(next);
        break;
      }
      case 'setViewers': {
        // الطاولة الثابتة: صاحبها يختار من أصدقائه مين يشوفها في القائمة
        if (!t.pinned || uid !== t.pinned.owner) throw new Error('not-owner');
        const want = Array.isArray(msg.uids) ? msg.uids.filter((u): u is string => typeof u === 'string').slice(0, 100) : [];
        const owner = this.env.HUBS.get(this.env.HUBS.idFromName(uid));
        const friends = new Set(await owner.friendIds());
        const viewers = [...new Set(want)].filter((u) => friends.has(u));
        const before = new Set(t.pinned.viewers ?? []);
        const next = { ...t, pinned: { ...t.pinned, viewers } };
        await this.save(next);
        for (const u of viewers) if (!before.has(u)) await this.env.HUBS.get(this.env.HUBS.idFromName(u)).addVisiblePinned(t.id).catch(() => {});
        for (const u of before) if (!viewers.includes(u)) await this.env.HUBS.get(this.env.HUBS.idFromName(u)).removeVisiblePinned(t.id).catch(() => {});
        this.broadcast([]);
        await this.publish(next);
        break;
      }
      case 'setPassword': {
        // الطاولة الثابتة: المالك يغيّر كلمة المرور (٦ أرقام) من إعدادات الطاولة
        if (!t.pinned) throw new Error('bad-request');
        // صاحبها الأصلي بس (مو اللي انتقلت له الملكية وهو غايب)
        if (uid !== t.pinned.owner) throw new Error('not-owner');
        const pw = typeof msg.password === 'string' ? msg.password.trim() : '';
        if (!/^\d{6}$/.test(pw)) throw new TableError('bad-password');
        // كلمة مرور جديدة: نصفّر أقفال التخمين (القديمة كانت على الكلمة القديمة)
        await this.ctx.storage.delete('pwLock');
        await this.save({ ...t, pinned: { ...t.pinned, pass: await pinnedPass(t.id, pw) } });
        this.gl(`تغيّرت كلمة مرور الطاولة الثابتة`);
        for (const w of this.ctx.getWebSockets()) {
          if ((w.deserializeAttachment() as { uid: string }).uid !== uid) continue;
          try { w.send(JSON.stringify({ type: 'events', events: ['تغيّرت كلمة مرور الطاولة'] })); } catch { /* مغلق */ }
        }
        break;
      }
      case 'turnLimit': {
        // تغيير المؤقت أو إيقافه والمباراة شغالة: للمالك المشترك في الباقة الاحترافية
        if (!isOwner) throw new Error('not-owner');
        const limit = validTurnLimit(msg.turnLimit);
        if (limit === null) throw new Error('bad-request');
        // ولازم كل اللاعبين (غير الروبوتات) مشتركين
        const humans = t.seats.filter((m) => m && !m.isBot);
        if (!(await this.isPro(uid)) || !(await Promise.all(humans.map((m) => this.isPro(m!.uid)))).every(Boolean)) throw new TableError('pro-only');
        const { clock: _c, ...rest } = t;
        void _c;
        // الوقت الجديد يبدأ من الدور الحالي
        await this.save({ ...rest, turnLimit: limit } as TableData);
        this.broadcast([limit ? `وقت كل دور ${limit} ثانية` : 'أُوقف مؤقت الدور']);
        break;
      }
      case 'replace': {
        if (!isOwner) throw new Error('not-owner');
        if (!seatIn(t, msg.seat) || typeof msg.uid !== 'string') throw new Error('bad-request');
        const before = t.seats[msg.seat];
        // «روبوت»: يحل روبوت مكان اللي في المقعد (قبل اللعب أو أثناءه)
        if (msg.uid === 'bot') {
          if (before?.isBot) break;
          const withBot = seatBot(t, msg.seat, rng, await this.female(uid));
          await this.db().adjustCoins(uid, -COINS.addBot);
          await this.save(withBot);
          const bot = withBot.seats[msg.seat]!.username;
          this.broadcast([before ? `${bot} جلس مكان ${before.username}` : `أُضيف ${bot}`]);
          await this.publish(withBot);
          break;
        }
        if (t.game && t.freeQaid) await this.needFreeQaidApp(msg.uid, memberName(t, msg.uid) ?? 'اللاعب');
        let next = assignSeat(t, msg.seat, msg.uid);
        const incoming = next.seats[msg.seat]!.username;
        const events = [before ? `${incoming} جلس مكان ${before.username}` : `${incoming} جلس في المقعد ${msg.seat + 1}`];
        // دخل لاعب غير مشترك والمباراة شغالة بالخيارات الإضافية: تتوقف الخيارات على طول
        const extras = next.game && (next.qaid || next.manualProjects || next.sawaOff || next.autoLastOff);
        if (extras && !(await this.isPro(msg.uid))) {
          next = stampMatchOptions({ ...next, qaid: false, freeQaid: false, pickProject: false, manualProjects: false, sawaOff: false, autoLastOff: false, proSeats: (next.proSeats ?? []).filter((i) => i !== msg.seat) });
          events.push('الخيارات الإضافية توقفت: لازم كل اللاعبين يكونون مشتركين في الباقة');
        }
        await this.save(next);
        this.broadcast(events);
        await this.publish(next);
        break;
      }
      case 'botNow': {
        // المالك لا يريد انتظار لاعب منقطع: روبوت مكانه الآن (بعملة من المالك)
        if (!isOwner) throw new Error('not-owner');
        if (!seatIn(t, msg.seat)) throw new Error('bad-request');
        const who = t.seats[msg.seat];
        if (!who || who.isBot || t.away?.[who.uid] === undefined) throw new Error('bad-request');
        await this.db().adjustCoins(uid, -COINS.addBot);
        const next = replaceWithBot(t, who.uid, rng);
        await this.save(next);
        this.broadcast([`حلّ ${next.seats[msg.seat]!.username} مكان ${who.username}`]);
        await this.publish(next);
        break;
      }
      case 'kick':
      case 'ban': {
        // المالك يُخرج حاضراً، أو يحظره فلا يعود لهذه الطاولة
        if (!isOwner) throw new Error('not-owner');
        if (typeof msg.uid !== 'string') throw new Error('bad-request');
        const who = memberName(t, msg.uid) ?? 'أحد الحاضرين';
        const seat = seatOf(t, msg.uid);
        const r = kick(t, msg.uid, msg.type === 'ban', rng);
        { const out = msg.uid; this.toVoice((v, id) => v.remove(id, out)); }
        // الحظر عند المالك نفسه: يشمل كل طاولاته الحالية والقادمة
        if (msg.type === 'ban') await this.env.HUBS.get(this.env.HUBS.idFromName(uid)).ban(msg.uid, who);
        await this.save(r.table);
        // نبلغه ونغلق اتصاله بالطاولة
        for (const w of this.ctx.getWebSockets()) {
          if ((w.deserializeAttachment() as { uid: string }).uid !== msg.uid) continue;
          try { w.send(JSON.stringify({ type: 'kicked', banned: msg.type === 'ban' })); w.close(1000, 'kicked'); } catch { /* مغلق أصلاً */ }
        }
        this.broadcast([
          msg.type === 'ban' ? `حظر مالك الطاولة ${who}` : `أخرج مالك الطاولة ${who}`,
          ...(r.botReplaced && seat !== null ? [`حلّ ${r.table.seats[seat]!.username} مكانه`] : []),
        ]);
        await this.publish(r.table);
        break;
      }
      case 'setOwner': {
        // المالك يعيّن شخصاً حقيقياً حاضراً مالكاً للطاولة
        if (!isOwner) throw new Error('not-owner');
        if (typeof msg.uid !== 'string' || msg.uid === t.ownerUid || msg.uid.startsWith('bot-')) throw new Error('bad-request');
        const name = memberName(t, msg.uid);
        if (!name) throw new Error('not-a-member');
        // المالك الجديد لو كان مكتوم: ينفك كتمه (المالك يتحكم بصوته)
        const next = { ...t, ownerUid: msg.uid, voiceBlocked: (t.voiceBlocked ?? []).filter((u) => u !== msg.uid) };
        await this.save(next);
        this.broadcast([`أصبح ${name} مالك الطاولة`]);
        await this.publish(next);
        break;
      }
      case 'joinAnswer': {
        // قبول: يدخل على طول (بعملة الدخول)؛ تجاهل: يبقى طلبه معلّقاً 5 دقائق؛ رفض: ممنوع نصف ساعة
        if (!isOwner) throw new Error('not-owner');
        const req = typeof msg.uid === 'string' ? t.joinRequests?.[msg.uid] : undefined;
        if (!req) break;
        const answer = msg.answer === 'accept' || msg.answer === 'reject' || msg.answer === 'ignore' ? msg.answer : msg.accept === true ? 'accept' : 'ignore';
        const accept = answer === 'accept';
        const next: TableData = {
          ...t,
          joinRequests: { ...t.joinRequests, [msg.uid]: { ...req, status: accept ? 'accepted' : answer === 'reject' ? 'rejected' : 'ignored' } },
          ...(accept && !t.approved?.includes(msg.uid) ? { approved: [...(t.approved ?? []), msg.uid] } : {}),
          // رفض: نشيل موافقة قديمة إن وجدت
          ...(answer === 'reject' ? { approved: (t.approved ?? []).filter((u) => u !== msg.uid) } : {}),
        };
        await this.save(next);
        break;
      }
      case 'setPrivate': {
        // المالك يجعل الطاولة خاصة (بالدعوة فقط، لا تظهر في القائمة العامة) أو عامة
        if (!isOwner) throw new Error('not-owner');
        const next = { ...t, isPrivate: msg.isPrivate === true };
        await this.save(next);
        this.broadcast([next.isPrivate ? 'أصبحت الطاولة خاصة: الدخول بالدعوة فقط' : 'أصبحت الطاولة عامة: تظهر لكل اللاعبين']);
        await this.publish(next);
        break;
      }
      case 'setTitle': {
        // المالك يغيّر اسم الطاولة (حتى والمباراة شغالة). الاسم للمشترك (مثل إنشاء الطاولة)، وشيله متاح للكل
        if (!isOwner) throw new Error('not-owner');
        const title = cleanTableTitle(msg.title);
        if (title === undefined) throw new TableError('bad-title');
        if (title && hasBadWord(title)) throw new TableError('bad-title-word');
        if (title && this.env.DEV_AUTH !== '1' && !(await this.isPro(uid))) throw new TableError('owner-pro-only');
        if ((title ?? '') === (t.title ?? '')) break;
        const next: TableData = { ...t, title: title || undefined };
        await this.save(next);
        this.broadcast([title ? `غيّر مالك الطاولة اسمها إلى «${title}»` : 'شال مالك الطاولة اسم الطاولة']);
        await this.publish(next);
        break;
      }
      case 'voiceBlock': {
        // المالك يكتم حاضراً في المحادثة الصوتية (أو يلغي كتمه)
        if (!isOwner) throw new Error('not-owner');
        if (typeof msg.uid !== 'string') throw new Error('bad-request');
        const who = memberName(t, msg.uid) ?? 'أحد الحاضرين';
        await this.save(setVoiceBlocked(t, msg.uid, msg.blocked === true));
        if (msg.blocked === true) { const target = msg.uid; this.toVoice((v, id) => v.block(id, target)); }
        this.broadcast([msg.blocked ? `كتم مالك الطاولة ${who} في المحادثة الصوتية` : `ألغى مالك الطاولة كتم ${who}`]);
        break;
      }
      case 'changeGame': {
        if (!isOwner) throw new Error('not-owner');
        const kind = msg.kind as GameKind;
        if (!Object.hasOwn(GAME_NAMES, kind)) throw new Error('bad-request');
        // الألعاب التجريبية: لأسماء المستخدمين المحددة بس
        if (BETA_KINDS.includes(kind) && !isBetaUser(this.env.BETA_GAME_USERS, memberName(t, uid) ?? '')) throw new Error('bad-request');
        // الألعاب الجديدة: للنسخة اللي تعرفها بس
        if (!STAGING && NEW_KINDS.includes(kind) && !this.newApp(uid, minGen(kind))) throw new Error('bad-request');
        // لعبة جديدة والطاولة فيها أحد بالنسخة القديمة (لاعب أو متفرج): ما تعرفها، فلازم يحدّث أول
        if (!STAGING && NEW_KINDS.includes(kind) && await this.blockedByOld(t, uid, minGen(kind), 'الانتقال للعبة')) break;
        const variant = (VARIANTS[kind].includes(msg.variant as GameVariant) ? msg.variant : 'classic') as GameVariant;
        const next = changeGame(t, kind, variant);
        // عملتين من المالك (المشترك مجاناً): للنسخة اللي تعرض السعر على الزر بس
        if (kind !== kindOf(t) && this.newApp(uid, QUICK_GEN)) await this.db().charge(uid, COINS.changeGame);
        await this.save(next);
        this.broadcast([`غيّر مالك الطاولة اللعبة إلى ${gameTitle(kind, variant)}`]);
        await this.publish(next);
        break;
      }
      case 'setOptions': {
        // خيارات اللعبة من صفحة المقاعد (المالك، وقبل ما تبدأ اللعبة)
        if (!isOwner) throw new Error('not-owner');
        if (t.game || otherActive(t)) throw new Error('game-running');
        // كنكان أول نزول ٧٢: جديد، والنسخة القديمة من التطبيق ما تعرفه
        if (!STAGING && kindOf(t) === 'konkan' && msg.key === 'open' && Number(msg.value) && await this.blockedByOld(t, uid, 2, 'اختيار أول نزول 72')) break;
        const next = typeof msg.key === 'string' ? setOpt(t, msg.key, msg.value) : setGameOptions(t, { teams: msg.teams, complex: msg.complex, target: typeof msg.target === 'number' ? msg.target : undefined, level: typeof msg.level === 'number' ? msg.level : undefined });
        if (next === t) break;
        await this.save(next);
        this.broadcast([`اللعبة: ${gameTitle(kindOf(next), next.variant)}${optText(next) ? `، ${optText(next)}` : ''}${next.kind === 'domino' && gameOptions(next).target !== gameOptions(t).target ? `، نهاية المباراة: ${gameOptions(next).target}` : ''}${next.kind === 'domino' && t.dominoTeams !== next.dominoTeams ? (next.dominoTeams === false ? '، فردي' : '، فرق') : ''}`]);
        // الكنكان صار فرق: اللي بعد المقعد الرابع قاموا
        const moved = t.seats.filter((m, i) => m && !next.seats[i]).map((m) => m!.username);
        if (moved.length) this.broadcast([`الفرق أربعة لاعبين: ${moved.join(' و')} ${moved.length === 1 ? 'صار مشاهد' : 'صاروا مشاهدين'}`]);
        await this.publish(next);
        break;
      }
      case 'stop': {
        // المالك يوقف اللعبة نهائياً: النتيجة صفر صفر والمقاعد فارغة، ثم يختار من يلعب
        if (!isOwner) throw new Error('not-owner');
        const next = stopGame(t);
        await this.save(next);
        this.broadcast(['أوقف مالك الطاولة اللعبة. النتيجة صفر صفر والمقاعد فارغة، والمالك يختار من يلعب']);
        await this.publish(next);
        break;
      }
      case 'daqWalad': {
        // «دق ولد» (البلوت) / «قرعة» (التركس والطرنيب والدومينو): المالك يختار من الموجودين، وينختار اللاعبين عشوائياً
        if (!isOwner) throw new Error('not-owner');
        if (!(DRAW_KINDS as readonly string[]).includes(kindOf(t))) throw new Error('bad-request');
        const uids = Array.isArray(msg.uids) ? msg.uids.filter((u): u is string => typeof u === 'string').slice(0, 20) : [];
        const next = daqWalad(t, uids, rng);
        await this.save(next);
        this.broadcast([drawAnnouncement(next)]);
        await this.publish(next);
        break;
      }
      case 'vacate': {
        if (!isOwner) throw new Error('not-owner');
        if (!seatIn(t, msg.seat)) throw new Error('bad-request');
        const who = t.seats[msg.seat];
        const next = vacateSeat(t, msg.seat);
        await this.save(next);
        if (who) this.broadcast([who.isBot ? `أُزيل ${who.username}` : `${who.username} أصبح مشاهداً`]);
        await this.publish(next);
        break;
      }
      case 'quickYes': {
        const q = t.quick;
        const seat = seatOf(t, uid);
        if (!q || q.phase === 'play' || seat === null) throw new Error('bad-request');
        if (q.yes.includes(uid)) break;
        // «العب مرة ثانية» لعبة جديدة: عملة (والمشترك مجاناً)
        if (q.phase === 'over') await this.db().charge(uid, COINS.quickPlay);
        const next = quickYes(t, uid, Date.now());
        await this.save(next);
        const all = quickHumans(next).length;
        if (!quickReady(next, Date.now())) this.broadcast([`${memberName(t, uid) ?? 'لاعب'} ${q.phase === 'over' ? 'يبي يلعب مرة ثانية' : 'موافق يبدأ مع البوتات'}، ${next.quick!.yes.length} من ${all}`]);
        await this.quickGo();
        break;
      }
      case 'tourReady': {
        const tt = t.tour;
        if (!tt || tt.started || tt.done || tt.nextAt || !tt.uids.includes(uid) || seatOf(t, uid) === null) throw new Error('bad-request');
        const on = msg.on !== false;
        // البداية بدري: «لا، في الموعد»
        const no = !on && msg.no === true && !!tt.early && tt.wins[0] + tt.wins[1] === 0;
        const ready = on ? [...new Set([...tt.ready, uid])] : tt.ready.filter((u) => u !== uid);
        const noList = no ? [...new Set([...(tt.no ?? []), uid])] : (tt.no ?? []).filter((u) => u !== uid);
        const next: TableData = { ...t, tour: { ...tt, ready, ...(tt.early ? { no: noList } : {}) } };
        if (earlyDeclined(next)) {
          // ردوا كلهم وما اتفقوا يبدون بدري: الطاولة تنقفل والمباراة ترجع لموعدها
          const closed: TableData = { ...next, tour: { ...next.tour!, done: true, closeAt: Date.now() + 15_000 } };
          await this.save(closed);
          this.broadcast([`${memberName(t, uid) ?? 'لاعب'} يبي يلعب في الموعد`, `ما بدأت بدري. المباراة في موعدها ${tourClock(tt.at)}، والطاولة تنقفل الحين`]);
          const stub = this.tourStub(tt.id);
          if (stub) this.ctx.waitUntil(stub.earlyNo(tt.match).catch(() => {}));
          await this.ctx.storage.setAlarm(Date.now() + 15_000);
          break;
        }
        await this.save(next);
        this.broadcast([`${memberName(t, uid) ?? 'لاعب'} ${on ? 'جاهز' : no ? 'يبي يلعب في الموعد' : 'ألغى الجاهزية'}`]);
        if (allReady(next)) await this.tourStart(next);
        break;
      }
      case 'leave': {
        const seat = seatOf(t, uid);
        const who = seat !== null ? t.seats[seat]!.username : t.spectators.find((m) => m.uid === uid)?.username ?? 'أحد الحاضرين';
        const r = leave(t, uid);
        if (seat !== null) r.table = quickLeft(r.table, Date.now());
        this.toVoice((v, id) => v.remove(id, uid));
        // لم يبق إلا روبوتات (أو لا أحد): تُغلق الطاولة فوراً.
        // الحاضرون غير المتصلين (مشاهد قفل التطبيق) لا يُبقونها، ولا يُبقيها إلا لاعب جالس أو متصل آخر
        const humanSeated = r.table.seats.some((s) => s && !s.isBot);
        const othersConnected = this.ctx.getWebSockets().some((w) => w.readyState === WebSocket.OPEN && (w.deserializeAttachment() as { uid: string }).uid !== uid);
        if (!t.tourWait && (!hasHumans(r.table) || (!humanSeated && !othersConnected))) { await this.closeTable(); return; }
        // اللعب السريع: طلع آخر لاعب، تنقفل الطاولة
        if (t.quick && !humanSeated) { await this.closeTable(QUICK_EMPTY); return; }
        await this.save(r.table);
        // متفرج البطولة يطلع بصمت
        if (t.tour && seat === null) this.broadcast([]);
        else this.broadcast([
          r.botReplaced && seat !== null ? `غادر ${who} وحلّ مكانه ${r.table.seats[seat]!.username}` : `غادر ${who}`,
          ...(r.newOwner ? [`أصبح ${r.newOwner} مالك الطاولة`] : []),
        ]);
        await this.publish(r.table);
        // غادر: نقفل اتصاله بالطاولة (ما يظل يستقبل الدردشة والأحداث وهو مو موجود)
        for (const w of this.ctx.getWebSockets()) {
          if ((w.deserializeAttachment() as { uid: string }).uid !== uid) continue;
          try { w.close(1000, 'left'); } catch { /* مغلق أصلاً */ }
        }
        // الباقين كلهم موافقين: تبدأ على طول
        if (t.quick) await this.quickGo();
        break;
      }
    }
    await this.schedule();
  }

  async webSocketClose(ws: WebSocket, code?: number, reason?: string, wasClean?: boolean) {
    // سجل المتابعة: مين قطع الاتصال (1000/1001 = التطبيق قفله، 1006 = انقطع فجأة: نت أو التطبيق ألغاه، 4000 = الخادم)
    const a = ws.deserializeAttachment() as { at?: number };
    const kind = code === 4000 ? 'الخادم' : code === 1000 || code === 1001 ? 'التطبيق' : code === 1006 ? 'انقطاع مفاجئ' : 'غير معروف';
    if (code !== 4000 && code !== 4001) this.noteSlow(`انقطع اتصال (${kind}) ${this.who(ws)} code=${code ?? '?'} clean=${wasClean ?? '?'} مدة_الاتصال=${a.at ? Math.round((Date.now() - a.at) / 1000) : '?'}s${reason ? ` reason=${reason.slice(0, 30)}` : ''}`);
    return this.serial(() => this.webSocketCloseInner(ws), 'disconnect');
  }

  async webSocketError(ws: WebSocket, error: unknown) {
    this.noteSlow(`خطأ اتصال ${this.who(ws)} ${String((error as Error)?.message ?? error).slice(0, 60)}`);
  }

  /**
   * الدومينو: اللاعبين اللي نسخة تطبيقهم ما فيها زر «قفلة» (ما أرسلت caps.lock) ما تنحسب عليهم قفلة غشيم.
   * الروبوت يعلن القفلة بنفسه، فما يدخل فيهم
   */
  private withLockCaps(t: TableData): TableData {
    if (!t.domino) return t;
    const capable = new Set(this.ctx.getWebSockets().filter((w) => w.readyState === WebSocket.OPEN)
      .map((w) => w.deserializeAttachment() as { uid: string; caps?: { lock?: boolean } })
      .filter((a) => a.caps?.lock === true).map((a) => a.uid));
    const noLockSeats = t.seats.map((m, i) => (m && !m.isBot && !capable.has(m.uid) ? i : -1)).filter((i) => i >= 0);
    return { ...t, domino: { ...t.domino, noLockSeats } };
  }

  private async webSocketCloseInner(ws: WebSocket) {
    try { ws.close(); } catch { /* already closed */ }
    // انقطع اتصاله بالطاولة: يخرج من المحادثة الصوتية (إن لم يكن متصلاً من جهاز آخر)
    const { uid } = ws.deserializeAttachment() as { uid: string };
    const stillHere = this.ctx.getWebSockets().some((w) => w !== ws && w.readyState === WebSocket.OPEN && (w.deserializeAttachment() as { uid: string }).uid === uid);
    const t = await this.load();
    // لا نخرجه فوراً: انقطاع قصير لا يُخرجه من المحادثة، ويخرج إن لم يعد خلال المهلة
    void t;
    if (this.voiceMap[uid] && !stillHere) this.toVoice((v, id) => v.gone(id, uid));
    // انقطع اتصاله وهو في الطاولة: ما نعلن ولا نحجز مقعده فوراً، ننتظر مهلة قصيرة (OFFLINE_GRACE_MS)
    // لأن أغلب الانقطاعات ثواني ويرجع التطبيق لحاله. إن ما رجع خلالها يُعلن ويُحجز مقعده (في المنبه)
    const current = this.table;
    if (current && !stillHere && inTable(current, uid)) {
      const pending = (await this.ctx.storage.get<Record<string, number>>('pendingOffline')) ?? {};
      if (pending[uid] === undefined) pending[uid] = Date.now();
      await this.ctx.storage.put('pendingOffline', pending);
      await this.schedule();
    }
    // خارج اللعب: من لا يعود خلال المهلة يخرج من الطاولة (لا تبقى حسابات مغلقة أو محذوفة جالسة)
    const latest = this.table;
    if (latest && !stillHere) {
      const next = markLobbyAway(latest, uid, Date.now());
      if (next !== latest) {
        await this.save(next);
        await this.schedule();
      }
    }
    // خرج آخر إنسان وبقيت الروبوتات وحدها: تُحذف الطاولة فوراً
    if (this.table && this.onlyBots(this.table, ws)) { await this.closeTable(); return; }
    // آخر متصل خرج: نبدأ مهلة الإغلاق
    if (this.connectedCount(ws) === 0) {
      await this.ctx.storage.put('emptySince', Date.now());
      await this.ctx.storage.setAlarm(Date.now() + this.grace());
    }
  }

  /**
   * لم يبق في الطاولة إنسان: المقاعد كلها روبوتات (أو فارغة وفيها روبوت) ولا أحد متصل يشاهد.
   * تُحذف فوراً حتى لو كانت الروبوتات في منتصف مباراة.
   */
  private onlyBots(t: TableData, except?: WebSocket) {
    if (t.tourWait) return false;
    if (!hasHumans(t)) return true;
    const botsOnly = t.seats.some((s) => s?.isBot) && t.seats.every((s) => !s || s.isBot);
    return botsOnly && this.connectedCount(except) === 0;
  }

  private connectedCount(except?: WebSocket) {
    return this.ctx.getWebSockets().filter((w) => w !== except && w.readyState === WebSocket.OPEN).length;
  }

  /** إغلاق الطاولة نهائياً: إشعار المتصلين، حذف الحالة، وإزالتها من قائمة الطاولات. */
  /** say: ليش انقفلت (يقوله التطبيق بعد ما يرجع للرئيسية) */
  private async closeTable(say?: string) {
    this.glFlush();
    const current = this.table ?? (await this.load());
    // البطولة: انقفلت قبل ما تخلص المباراة، النتيجة حسب الحال
    const aborted = current?.tour ? tourAbort(current) : null;
    if (aborted && current?.tour) this.tourReport(current.tour.id, current.tour.match, aborted);
    // الطاولة الثابتة: ما تنقفل طول ما صاحبها مشترك وهي طاولته الثابتة — ترجع فاضية بانتظار أحد
    if (current?.pinned && await this.keepPinned(current)) {
      for (const ws of this.ctx.getWebSockets()) {
        try { ws.send(JSON.stringify({ type: 'closed' })); ws.close(1000, 'table emptied'); } catch { /* already closed */ }
      }
      this.toVoice((v) => v.closeAll());
      const empty = emptyPinned(current);
      this.table = empty;
      await this.ctx.storage.deleteAlarm();
      await this.ctx.storage.delete(['emptySince', 'offline']);
      await this.ctx.storage.put('table', empty);
      await this.publish(empty);
      return;
    }
    this.toVoice((v) => v.closeAll());
    const id = current?.id;
    // غرفة انتظار البطولة وطاولاتها: يرجعون للرئيسية على طول (بدون شاشة «أُغلقت الطاولة»)
    const home = !!(current?.tourWait || current?.tour || current?.quick);
    for (const ws of this.ctx.getWebSockets()) {
      try {
        ws.send(JSON.stringify(home ? { type: 'closed', home: true, ...(say ? { say } : {}) } : { type: 'closed' }));
        ws.close(1000, 'table closed');
      } catch { /* already closed */ }
    }
    this.table = null;
    await this.ctx.storage.deleteAlarm();
    await this.ctx.storage.deleteAll();
    if (id && this.env.DEV_AUTH !== '1') {
      // نشر لسا في الطريق: ينتظر يخلص، وإلا يرجّع الطاولة بعد ما انحذفت. وتنحذف من كل القوايم (كانت تبقى في قائمة الألعاب الجديدة)
      this.pubNext = null;
      await this.pubRun;
      await this.unpublish(id, '');
    }
  }

  // ───── الروبوتات والتوزيع التلقائي ─────

  /** متى تنتهي أقرب مهلة انقطاع قصير */
  private async nextPendingOffline(): Promise<number | null> {
    const pending = (await this.ctx.storage.get<Record<string, number>>('pendingOffline')) ?? {};
    const times = Object.values(pending);
    return times.length ? Math.min(...times) + OFFLINE_GRACE_MS : null;
  }

  /**
   * انتهت مهلة الانقطاع القصير وما رجع: الحين نحجز مقعده (أثناء المباراة) ونعلن انقطاعه للبقية،
   * ونعلن رجوعه إن رجع بعدها
   */
  private async settlePendingOffline() {
    const pending = (await this.ctx.storage.get<Record<string, number>>('pendingOffline')) ?? {};
    const now = Date.now();
    let changed = false;
    for (const [uid, since] of Object.entries(pending)) {
      if (now - since < OFFLINE_GRACE_MS - 200) continue;
      delete pending[uid];
      changed = true;
      const connected = this.ctx.getWebSockets().some((w) => w.readyState === WebSocket.OPEN && (w.deserializeAttachment() as { uid: string }).uid === uid);
      const cur = this.table;
      if (connected || !cur || !inTable(cur, uid)) continue;
      // مهلة حجز المقعد (ثلاث دقائق) تبدأ من الإعلان
      const next = markAway(cur, uid, now);
      if (next !== cur) await this.save(next);
      const offline = (await this.ctx.storage.get<Record<string, number>>('offline')) ?? {};
      offline[uid] = now;
      await this.ctx.storage.put('offline', offline);
      if (cur.tour && !cur.tour.uids.includes(uid)) continue;
      this.broadcast([`انقطع اتصال ${memberName(cur, uid) ?? 'لاعب'}${next !== cur ? `، مقعده محجوز ${cur.tour ? 'أربع' : 'ثلاث'} دقائق` : ''}`]);
    }
    if (changed) await this.ctx.storage.put('pendingOffline', pending);
  }

  /** بصمة الخطوة التلقائية وحالة اللعب: لو ما تغيّرت، موعدها ما يتأجل */
  private stepKey(t: TableData, step: { kind: string; seat?: number }): string {
    const g = t.game;
    const game = g ? `${g.phase}|${g.scores}|${g.trickNo}|${g.trick.length}|${g.bidRound}|${g.bidsInRound}|${g.turn}|${g.qaidResult ? 1 : 0}`
      : t.domino ? `d|${t.domino.phase}|${t.domino.handNo}|${t.domino.line.length}|${t.domino.turn}|${t.domino.passes}|${t.domino.hands.map((h) => h.length)}`
        : t.jackaroo ? `j|${t.jackaroo.phase}|${t.jackaroo.dealNo}|${t.jackaroo.turn}|${JSON.stringify(t.jackaroo.lastMove ?? null).length}|${t.jackaroo.hands.map((h) => h.length)}|${t.jackaroo.seven?.left ?? ''}${t.jackaroo.seven?.then ? '+' : ''}`
          : t.ludo ? `l|${t.ludo.phase}|${t.ludo.turn}|${t.ludo.lastRolled?.seq ?? 0}|${t.ludo.lastMove ? JSON.stringify(t.ludo.lastMove).length : 0}|${t.ludo.tokens}`
            : t.cards ? `c|${t.cards.game}|${cardsSig(t.cards.state)}` : '';
    return `${t.matchNo}|${step.kind}|${step.seat ?? ''}|${game}`;
  }

  private async schedule() {
    // اللعب السريع: خلصت اللعبة، يطلع للكل «العب مرة ثانية»
    const over = this.table && quickOver(this.table, Date.now());
    if (over) { await this.save(over); this.broadcast([]); await this.publish(over); }
    const t = await this.load();
    if (t) { try { this.checkStuck(t); } catch { /* التشخيص ما يوقف اللعب */ } }
    // لا أحد متصل: لا داعي لتشغيل الروبوتات، ننتظر مهلة الإغلاق فقط
    const emptySince = await this.ctx.storage.get<number>('emptySince');
    if (emptySince) {
      // تشخيص: دور روبوت والطاولة تحسب ما فيه أحد متصل (فيوقف الروبوت)
      if (t && nextAutoStep(t, rng)) this.noteSlow(`روبوت موقوف (ما فيه متصلين) t=${t.id.slice(0, 4)} ${kindOf(t)}`);
      await this.ctx.storage.setAlarm(Math.max(Date.now() + 100, Math.min(emptySince + this.grace(), this.tourAt(t) ?? Infinity)));
      return;
    }
    const step = t ? nextAutoStep(t, rng) : null;
    // في التطوير المحلي نسرّع الروبوتات للاختبار
    // الروبوت يفكّر بعد انتهاء مهلة القرار السابق (ينتقل له الدور أولاً)
    const holdUntil = t && holding(t) ? t.hold!.until : 0;
    // موعد الخطوة التلقائية (الصكة الجاية، دور روبوت…) ثابت لنفس الحالة: أي حدث ثاني بالطاولة
    // (مشاهد دخل أو طلع، اتصال رجع، دردشة) كان يعيد العدّاد من الصفر، فتتأخر الصكة الجاية دقيقة وأكثر
    const stepKey = step && t ? this.stepKey(t, step) : null;
    const prevKey = await this.ctx.storage.get<string>('botKey');
    const prevAt = await this.ctx.storage.get<number>('botAt');
    const fresh = step ? Math.max(Date.now() + (this.env.DEV_AUTH === '1' ? 5 : step.delayMs), holdUntil ? holdUntil + 400 : 0) : null;
    const botAt = fresh !== null && stepKey !== null && stepKey === prevKey && prevAt ? Math.max(prevAt, holdUntil ? holdUntil + 400 : 0) : fresh;
    if (botAt) { await this.ctx.storage.put('botAt', botAt); await this.ctx.storage.put('botKey', stepKey ?? ''); }
    else { await this.ctx.storage.delete('botAt'); await this.ctx.storage.delete('botKey'); }
    const awayAt = t ? nextAwayDeadline(t) : null;
    const lobbyAt = t ? nextLobbyDeadline(t) : null;
    // فحص النبضات ما دام فيه اتصالات تنبض
    const staleAt = this.nextStaleCheck();
    const pendingAt = await this.nextPendingOffline();
    const clockAt = Math.min(t?.clock?.deadline ?? Infinity, (t && chessDeadline(t)) ?? Infinity, (t && lonoDeadline(t)) ?? Infinity);
    const at = Math.min(holdUntil || Infinity, botAt ?? Infinity, awayAt ?? Infinity, lobbyAt ?? Infinity, staleAt ?? Infinity, pendingAt ?? Infinity, clockAt, this.tourAt(t) ?? Infinity);
    // منبه في الماضي (وخصوصاً من داخل المنبه نفسه) ممكن ما يشتغل لين يصحّي الطاولة شي ثاني: دايماً بعد لحظة من الحين
    if (Number.isFinite(at)) await this.ctx.storage.setAlarm(Math.max(at, Date.now() + 100));
    else await this.ctx.storage.deleteAlarm();
  }

  async alarm() {
    return this.serial(() => this.alarmInner(), 'alarm');
  }

  private async alarmInner() {
    // منبه الطاولة (فحص الاتصالات، مهلة الدور…): فرصة نرسل أسطر السجل المتجمعة
    this.glFlush();
    const t = await this.load();
    if (!t) return;
    await this.dropStale();
    if (!this.table) return;
    await this.settlePendingOffline();
    if (!this.table) return;
    if (await this.tourTick()) return;
    if (!this.table) return;
    if (await this.quickTick()) return;
    const emptySince = await this.ctx.storage.get<number>('emptySince');
    if (emptySince) {
      if (this.connectedCount() === 0 && Date.now() - emptySince >= this.grace() - 500) {
        if (await this.roomStays(this.table ?? t)) return;
        await this.closeTable();
        return;
      }
      if (this.connectedCount() > 0) await this.ctx.storage.delete('emptySince');
      await this.schedule();
      return;
    }
    // انتهت مهلة لاعب منقطع: روبوت مكانه (عملة من المالك إن توفرت — اللعب لا يتوقف لأجلها)
    let cur = this.table ?? t;
    for (const uid of awayExpired(cur, Date.now())) {
      const seat = seatOf(cur, uid);
      const name = memberName(cur, uid) ?? 'لاعب';
      cur = quickLeft(replaceWithBot(cur, uid, rng), Date.now());
      // ما رجع خلال حجز المقعد: ما يبقى اسمه معلقاً بين الحاضرين، يخرج من الطاولة الآن (لو رجع يدخل من جديد)
      cur = markLobbyAway(cur, uid, Date.now() - LOBBY_LEAVE_AFTER_MS);
      await this.save(cur);
      if (seat !== null) {
        if (!cur.tour && !cur.quick) void this.db().adjustCoins(cur.ownerUid, -COINS.addBot).catch(() => {}); // في الخلفية: ما يوقف اللعب
        this.broadcast([`انتهت مهلة ${name}، وحلّ مكانه ${cur.seats[seat]!.username}`]);
      }
      await this.publish(cur);
    }
    // حلّت الروبوتات مكان آخر لاعب حقيقي ولا أحد متصل: تُحذف الطاولة
    if (this.onlyBots(cur) || (cur.quick && !quickHumans(cur).length)) { await this.closeTable(cur.quick ? QUICK_EMPTY : undefined); return; }
    // انتهت مهلة منقطع (خارج اللعب، أو مشاهد أثناء المباراة): يخرج من الطاولة
    for (const uid of lobbyExpired(cur, Date.now())) {
      const name = memberName(cur, uid) ?? 'أحد الحاضرين';
      const r = leave(cur, uid);
      this.toVoice((v, id) => v.remove(id, uid, false));
      if (!hasHumans(r.table) && !cur.tourWait) { await this.closeTable(); return; }
      const quiet = !!cur.tour && !cur.tour.uids.includes(uid);
      cur = r.table;
      await this.save(cur);
      this.broadcast(quiet ? [] : [`خرج ${name} من الطاولة لانقطاع اتصاله`, ...(r.newOwner ? [`أصبح ${r.newOwner} مالك الطاولة`] : [])]);
      await this.publish(cur);
    }
    // انتهت مهلة القرار: ينتقل الدور لمن بعده
    if (cur.hold && !holding(cur, Date.now() + 50)) {
      this.gl(`انتهت المهلة (م${cur.hold.seat + 1}${cur.hold.deal ? '، توزيع' : ''})`);
      const { hold: _h, ...rest } = cur;
      void _h;
      cur = rest;
      await this.save(cur);
      this.broadcast([]);
    }
    // لونو: خلصت ثانية السماح (صار مكشوف) أو خلصت ثواني الكشف
    const lono = lonoTick(cur);
    if (lono) {
      await this.save(lono);
      this.broadcast([]);
      await this.schedule();
      return;
    }
    // ساعة الشطرنج خلصت: تنتهي المباراة (خسارة بالوقت، أو تعادل لو الخصم ما يقدر يكسب)
    const flag = chessFlag(cur);
    if (flag) {
      this.gl(`خلص وقت الشطرنج م${cur.chessClock!.side}`);
      await this.save(flag.table);
      this.broadcast(flag.events);
      await this.publish(flag.table);
      await this.schedule();
      return;
    }
    // خلص وقت الدور: الروبوت يلعب عن اللاعب أفضل حركة
    const timeout = timeoutAction(cur);
    if (timeout) {
      const seat = cur.clock!.seat;
      const name = cur.seats[seat]?.username ?? 'اللاعب';
      this.gl(`خلص وقت م${seat + 1}: ${actionSig(timeout.action)}`);
      let r: { table: TableData; events: string[]; voices?: string[] };
      try {
        r = timeout.game === 'baloot'
          ? applyWithEvents(cur, timeout.action as Parameters<typeof applyWithEvents>[1], rng)
          : applyOther(this.withLockCaps(cur), timeout.action as Parameters<typeof applyOther>[1], rng);
      } catch {
        // الحركة ما نفعت: نوقف المؤقت لهالدور بدل ما يعيد المحاولة على طول
        r = { table: { ...cur, clock: { ...cur.clock!, deadline: Infinity } }, events: [] };
      }
      await this.save(r.table);
      this.broadcast(r.events.length ? [`خلص وقت ${name}`, ...r.events] : [], undefined, r.voices);
      if (r.table.game?.phase === 'matchOver' || ((r.table.domino || r.table.jackaroo || r.table.ludo) && !otherActive(r.table))) await this.publish(r.table);
      await this.schedule();
      return;
    }
    // دور الروبوت (قد يوقظنا المنبه مبكراً لمهلة منقطع، فلا نسبق وقت تفكيره)
    const botAt = await this.ctx.storage.get<number>('botAt');
    const step = !botAt || botAt <= Date.now() + 50 ? nextAutoStep(cur, rng) : null;
    if (step) {
      // تشخيص: الروبوت تأخر عن وقته (السجل: /tables/slow)
      const late = botAt ? Date.now() - botAt : 0;
      if (late > 2500) this.noteSlow(`روبوت تأخر ${late}ms t=${cur.id.slice(0, 4)} ${kindOf(cur)}`);
      this.gl(`آلي ${step.kind}${step.kind === 'bot' ? ` م${step.seat + 1} ${actionSig(step.action)}` : ''}${late > 2500 ? ` (تأخر ${late}ms)` : ''}`);
      const r = runAutoStep(this.withLockCaps(cur), step, rng);
      // نفّذنا الخطوة: الخطوة الجاية (مثل لعب الورقة بعد إعلان الروبوت مشروعه) تاخذ وقتها من جديد،
      // ما ترث موعد اللي قبلها (موعد فات = منبه في الماضي، وكان يتأخر الروبوت ٣٧ ثانية)
      await this.ctx.storage.delete('botKey');
      await this.save(r.table);
      this.broadcast(r.events, undefined, r.voices);
      if (r.table.game?.phase === 'matchOver' || ((r.table.domino || r.table.jackaroo || r.table.ludo) && !otherActive(r.table))) await this.publish(r.table);
    }
    if (step || !botAt || botAt <= Date.now() + 50) await this.schedule();
    else {
      await this.ctx.storage.setAlarm(Math.min(botAt, this.tourAt(this.table) ?? Infinity, cur.hold?.until ?? Infinity, nextAwayDeadline(cur) ?? Infinity, nextLobbyDeadline(cur) ?? Infinity, this.nextStaleCheck() ?? Infinity, this.table?.clock?.deadline ?? Infinity, (this.table && chessDeadline(this.table)) ?? Infinity, (this.table && lonoDeadline(this.table)) ?? Infinity));
    }
  }

  /** يرسل لكل متصل حالته الخاصة + الإعلانات. */
  /** except: لا تُرسل الإعلانات لهذا اللاعب (يسمع إعلانه الخاص من تطبيقه)، لكن تصله الحالة */
  /** voices: أصوات منطوقة للمزايدة والدبل يشغّلها التطبيق (تصل حتى بلا نص إعلان) */
  private broadcast(events: string[], except?: string, voices?: string[]) {
    const t = this.table;
    if (!t) return;
    if (events.length) this.gl(`إعلان: ${events.join(' ؛ ')}`);
    const names = t.seats.map((m, i) => m?.username ?? `المقعد ${i + 1}`);
    for (const ws of this.ctx.getWebSockets()) {
      if (!this.live(ws)) continue;
      const { uid } = ws.deserializeAttachment() as { uid: string };
      try {
        // إعلانات اللودو تُكمَّل لكل واحد: أرقام الخانات من خانة بدايته، و"أنت" بدل اسمه
        const mine = t.ludo || t.cards ? events.map((e) => personalizeLudo(e, names, seatOf(t, uid) ?? -1)) : events;
        if ((events.length || voices?.length) && uid !== except) this.out(ws, JSON.stringify({ type: 'events', events: mine, ...(voices?.length ? { voices } : {}) }));
        this.out(ws, JSON.stringify({ type: 'state', view: this.vf(t, uid, ws) }));
      } catch { /* اتصال مغلق */ }
    }
  }
}

// ───── تشخيص سجل اللعب ─────

/** وصف قصير لحالة الطاولة: اللعبة، المرحلة، رقم الأكلة، الدور، والمهلة */
function stateSig(t: TableData): string {
  const g = t.game;
  const hold = t.hold ? ` مهلة=م${t.hold.seat + 1}${t.hold.deal ? '/توزيع' : ''}:${Math.max(0, t.hold.until - Date.now())}ms` : '';
  const sawa = t.sawa ? ` سوا=م${t.sawa.seat + 1}` : '';
  if (g) {
    const opts = [g.qaid ? 'قيد' : '', g.manualProjects ? 'يدوي' : ''].filter(Boolean).join('+');
    return `بلوت ${g.phase} لفة=${g.trickNo} أرض=${g.trick.length} دور=م${g.turn + 1}${hold}${sawa}${opts ? ` [${opts}]` : ''} مقاعد=${t.seats.map((m) => (m ? (m.isBot ? 'R' : 'H') : '-')).join('')}`;
  }
  if (t.domino || t.jackaroo || t.ludo) return `${kindOf(t)}${hold} مقاعد=${t.seats.map((m) => (m ? (m.isBot ? 'R' : 'H') : '-')).join('')}`;
  return `لوبي مقاعد=${t.seats.map((m) => (m ? (m.isBot ? 'R' : 'H') : '-')).join('')}`;
}

/** وصف قصير لحركة */
function actionSig(a: unknown): string {
  const o = a as Record<string, unknown>;
  const c = o.card as { rank?: string; suit?: string } | undefined;
  const bid = o.bid as { type?: string; suit?: string } | undefined;
  const parts = [String(o.type ?? '?')];
  if (c) parts.push(`${c.rank}${c.suit}`);
  if (bid) parts.push(`${bid.type}${bid.suit ? `-${bid.suit}` : ''}`);
  for (const k of ['kind', 'target', 'locked', 'call']) if (k in o) parts.push(`${k}=${String(o[k])}`);
  if (Array.isArray(o.cards)) parts.push((o.cards as { rank: string; suit: string }[]).map((x) => `${x.rank}${x.suit}`).join(','));
  return parts.join(' ');
}

/** ليش اللعب واقف؟ (null = ماشي طبيعي) */
function stuckReason(t: TableData, r: () => number): string | null {
  const g = t.game;
  if (!g || g.phase === 'matchOver' || holding(t) || t.sawa) return null;
  if (nextAutoStep(t, r)) return null;
  if (handOver(g) || needsRedeal(g)) return 'نهاية صكة أو إعادة توزيع وما فيه خطوة تلقائية';
  const seats: Seat[] = g.phase === 'doubling'
    ? ([0, 1, 2, 3] as Seat[]).filter((x) => isDoublingTurn(g, x) || isLockChoiceTurn(g, x))
    : [g.turn];
  if (!seats.length) return `مرحلة ${g.phase} وما أحد عليه الدور`;
  for (const x of seats) {
    const m = t.seats[x];
    if (!m) return `الدور عند م${x + 1} والمقعد فاضي`;
    if (m.isBot) return `الدور عند روبوت م${x + 1} وما عنده حركة`;
    const can = availableBids(g, x).length > 0 || !!availableDouble(g, x) || isDoublingTurn(g, x) || isLockChoiceTurn(g, x)
      || playableCardsFor(g, x).length > 0 || (g.phase === 'waraq' && g.turn === x);
    if (can) return null;
  }
  return `الدور عند م${seats.map((x) => x + 1).join('/')} وما عنده أي حركة متاحة`;
}

/** ضغط deflate-raw (التطبيق يفكه: Inflater(nowrap) في أندرويد، و zlib في آيفون) */
async function deflateRaw(text: string): Promise<ArrayBuffer> {
  const cs = new CompressionStream('deflate-raw');
  const w = cs.writable.getWriter();
  void w.write(new TextEncoder().encode(text));
  void w.close();
  return new Response(cs.readable).arrayBuffer();
}
