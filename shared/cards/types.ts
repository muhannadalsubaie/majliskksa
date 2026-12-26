// الواجهة المشتركة لألعاب الورق الجديدة: كل لعبة محرك مستقل، والخادم والتطبيقات تتعامل معها بنفس الشكل.
// التطبيقات ما تعرف قوانين أي لعبة: الخادم يرسل لكل لاعب «ما يشوفه» (CardsUi) — أوراقه وأزرار
// حركاته المسموحة ونصوص قارئ الشاشة — والتطبيق يرسم ويرسل الحركة كما هي.
import type { Card, Rank, Rng, Suit } from './deck';

export type CardGameKind = 'tarneeb' | 'trix' | 'konkan' | 'shayeb' | 'chess' | 'lono' | 'n99' | 'farkle' | 'scopa' | 'pool';

/** حركة من التطبيق: ضغط ورقة من يدك، أو زر (ومعه الأوراق المحددة في الكنكان) */
export type CardAction =
  | { op: 'card'; id: number }
  | { op: 'button'; id: string; cards?: number[] };

/** lono: ورقة لونو (اللون والقيمة)، والتطبيق يرسمها بدل ورق البلوت */
export interface CardFace { id: number; r: Rank; s: Suit; lono?: { c: string; v: string } }
export const face = (c: Card): CardFace => ({ id: c.id, r: c.r, s: c.s });

/** لوحة خاصة باللعبة فوق الطاولة وعليها (عقد التريكس، سحب وأرض الكنكان): كل جزء اختياري */
export interface CardsBoard {
  /** اسم العقد أو الجولة، وتحته وش تتجنب أو وش الهدف */
  title: string;
  sub?: string;
  /** لون العقد */
  tone?: 'red' | 'gold' | 'green' | 'blue' | 'purple';
  /** عقود المملكة: انلعب، الحين، باقي */
  steps?: { label: string; state: 'done' | 'now' | 'left' }[];
  /** عداد صغير على الطاولة (الديمن الباقي، رقم الأكلة) */
  counter?: string;
  /** الأوراق الخطرة في العقد (شايب الهاص، البنات): مين أكلها */
  /** dblBy: اسم اللي دبّل الورقة (التريكس) */
  marks?: { card: CardFace; by: string | null; doubled?: boolean; dblBy?: string }[];
  /** صفوف التركس على الطاولة: الأوراق النازلة، والورقة اللي تنزل بعدها تحت وفوق (وهل معك) */
  rows?: { id: string; title: string; text: string; cards: CardFace[]; low: string | null; high: string | null; lowMine: boolean; highMine: boolean }[];
  /** الكنكان: كومة السحب وكومة الأرض (can = تقدر تسحب منها الحين) */
  stock?: { count: number; can: boolean; text: string };
  discard?: { card: CardFace | null; count: number; can: boolean; text: string };
  /** الكنكان: مجموع تنزيلك قبل الفتح */
  progress?: { value: number; need: number; text: string };
  /** الشايب: أوراق اللي تسحب منه (مقلوبة): تضغط وحدة منها، والحركة draw:رقمها */
  draw?: { seat: number; name: string; count: number };
  /** لونو: اللون المطلوب والاتجاه والعقوبة المتجمعة */
  lono?: { color: string; dir: 1 | -1; penalty: number };
  /** 99 مجلسك (العدّ): المجموع والاتجاه وعدد الأرواح في البداية */
  total?: { value: number; dir: 1 | -1; lives: number };
  /** فاركل: نرد اللي عليه الدور (فاضي = ما رمى)، المحدد، اللي يجيب نقاط، والمحفوظ في هالدور */
  dice?: {
    seat: number; name: string; values: number[]; held: boolean[]; scoring: boolean[]; kept: number[];
    turnPts: number; sel: number; can: boolean; farkle: boolean; hot: boolean; rolls: number; labels: string[];
  };
  /** سكوبا: أوراق الأرض، واللي تقدر تاكلها الحين (وقت الاختيار)، والمأكول لكل جهة */
  ground?: CardFace[];
  groundSel?: number[];
  taken?: { name: string; count: number; scopas: number; text: string }[];
  lastCap?: { seat: number; scopa: boolean; cards?: CardFace[]; key?: string };
  /** كل اللوحة بجملة وحدة لقارئ الشاشة */
  read: string;
}

export interface CardsUi {
  game: CardGameKind;
  myTurn: boolean;
  /** نص بداية دورك (ينقال مرة لما يجيك الدور) */
  prompt: string;
  /** سطر الحالة الثابت: العقد، الطرنيب، المشتري… */
  status: string;
  /** النقاط: اسم الفريق/اللاعب وقيمته */
  scores: { name: string; value: number }[];
  /** ثلاث فرق (٦ لاعبين): النقاط توصل لكل مقعد (النسخ القديمة)، والتطبيق الجديد يجمعها مربع لكل فريق */
  teams?: number;
  /** اللاعبين حول الطاولة: عدد أوراقهم وملاحظة قصيرة (طلبه، خلص…) */
  seats: { seat: number; name: string; count: number; note: string; turn: boolean }[];
  /** الأكلة الحالية في وسط الطاولة */
  center: { seat: number; card: CardFace }[];
  /** الأكلة اكتملت (الأوراق الأربع على الطاولة): التطبيق يعرضها لحظة ثم يشيلها مع صوت الأخذ */
  centerDone?: boolean;
  /** مجموعات على الطاولة: تنزيلات الكنكان، صفوف التركس، المكب */
  piles: { id: string; title: string; text: string; cards: CardFace[]; group?: string }[];
  board?: CardsBoard;
  /** أوراقك بالترتيب: نصها لقارئ الشاشة، وهل تقدر تلعبها الحين */
  hand: { id: number; r: Rank; s: Suit; label: string; legal: boolean; lono?: { c: string; v: string }; tip?: string }[];
  /** الكنكان: تحدد أكثر من ورقة ثم تضغط زر (بدل ما الضغط يلعب الورقة على طول) */
  select: boolean;
  /** أزرار الحركات المتاحة الحين (مكانها محجوز في التطبيق) */
  buttons: { id: string; label: string; primary?: boolean; needsSelection?: boolean }[];
  /** كشف مؤقت جنب أسماء اللاعبين (التريكس فرق: مين معه رقم ٢): التطبيق يعرضه طول ما هو موجود */
  reveal?: { key: string; items: { seat: number; text: string; cards: CardFace[] }[] };
  /** إيماءات القراءة السريعة (سحب بإصبعين) */
  reads: { up: string; down: string; left: string; right: string };
  /** الشطرنج: اللوحة والحركات المسموحة */
  chess?: ChessUi;
  /** البلياردو: الطاولة وآخر ضربة */
  pool?: PoolUi;
}

/** البلياردو: الأماكن بالمتر (العرض 1.27 والطول 2.54، والصف 1 فوق) */
export interface PoolUi {
  /** cell: اسم المربع، way: وش في الطريق من البيضاء، near: أقرب جيب، at: مكانها داخل المربع */
  balls: { n: number; x: number; y: number; name: string; cell: string; mine: boolean; way: string; near: string; at: string }[];
  /** نوع كل لاعب ونصه («سادة، باقي 4») حسب ترتيب seats */
  groups: ('solid' | 'stripe' | null)[];
  info: string[];
  me: number | null;
  turn: number;
  /** رقم آخر ضربة (يزيد مع كل ضربة) */
  no: number;
  brk: boolean;
  practice: boolean;
  /** تقدر تضرب الحين، وتحريك البيضاء (ورا الخط أو أي مكان)، ولازم تحدد جيب السوداء */
  can: boolean;
  hand: 'kitchen' | 'any' | null;
  call: boolean;
  undo: boolean;
  pockets: string[];
  /** وصف الطاولة كاملة */
  all: string;
  last: {
    no: number; seat: number; angle: number; power: number; dur: number;
    before: { n: number; x: number; y: number }[];
    path: { n: number; pts: number[] }[];
    potted: { n: number; p: number; t: number }[];
    text: string;
    /** متى تأكد الفاول (ثواني)، وبدونه لما توقف الكور */
    foulAt?: number;
    sounds: { t: number; k: string; x: number; v: number }[];
  } | null;
}

/** الشطرنج: ٦٤ مربع (الصف ٠ = الصف 1 جهة الأبيض)، القطعة «wK» = ملك أبيض */
export interface ChessUi {
  board: (string | null)[];
  /** لونك: 0 أبيض، 1 أسود (اللوحة مقلوبة)، null مشاهد */
  color: 0 | 1 | null;
  /** حركاتك المسموحة الحين: من، إلى، ترقية، ومعرّف الزر */
  moves: { from: number; to: number; promo?: string; id: string }[];
  last: { from: number; to: number } | null;
  /** مربع الملك المكشوف */
  check: number | null;
  side: 0 | 1;
  /** القطع المأخوذة من [الأبيض، الأسود] */
  taken: [string[], string[]];
}

export interface ApplyResult<S> { state: S; events: string[] }

export interface CardEngine<S> {
  kind: CardGameKind;
  /** كم لاعب يقدر يبدأ */
  counts: number[];
  newGame(rng: Rng, seats: number[], names: string[], opts?: Record<string, unknown>): ApplyResult<S>;
  apply(s: S, seat: number, a: CardAction, rng: Rng, names: string[]): ApplyResult<S>;
  /** حركة الروبوت (أو اللاعب الغايب) */
  bot(s: S, seat: number, rng: Rng): CardAction | null;
  /** مين عليه الحركة الحين (null = ما أحد، مثلاً بين الجولات) */
  turn(s: S): number | null;
  /** حركات بدون دور (مثل رمي الأزواج أول الشايب): اللاعبين اللي لسا ينتظر منهم شي */
  waiting?(s: S): number[];
  /** خطوة تلقائية بدون لاعب (توزيع جولة جديدة…) ومتى */
  autoDelay(s: S): number | null;
  auto(s: S, rng: Rng, names: string[]): ApplyResult<S>;
  over(s: S): boolean;
  ui(s: S, mySeat: number | null, names: string[]): CardsUi;
  /** نتيجة مختصرة لقائمة الطاولات */
  summary(s: S, names: string[]): string;
}

export class CardsError extends Error {}
export const fail = (m: string): never => { throw new CardsError(m); };

/** نقاط اللوحة: فردي رقم لكل لاعب. فريقين (٤ لاعبين): رقم لكل فريق. ثلاث فرق: لكل مقعد مع عدد الفرق (teams) */
export function teamScores(seats: number[], team: Record<number, number> | null | undefined, names: string[], value: Record<number, number>): { scores: CardsUi['scores']; teams?: number } {
  if (!team) return { scores: seats.map((x) => ({ name: names[x], value: value[x] })) };
  // ترتيب الفرق مثل ترتيب المقاعد (الشريكين بينهم عدد الفرق)
  const ids = [...new Set(seats.map((x) => team[x]))];
  const title = (k: number) => seats.filter((x) => team[x] === k).map((x) => names[x]).join(' و');
  if (ids.length === 2 && seats.length === 4) return { scores: ids.map((k) => ({ name: title(k), value: value[seats.find((x) => team[x] === k)!] })) };
  return { scores: seats.map((x) => ({ name: names[x], value: value[x] })), teams: ids.length };
}
