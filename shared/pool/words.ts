// كلام البلياردو: أسماء المربعات والجيوب والكور، ووصف الطاولة لقارئ الشاشة.
// الطاولة مقسمة للكفيف مثل الشطرنج: 9 أعمدة (ألف إلى طاء، من اليمين لليسار) و17 صف (1 فوق جهة الرصّة، 17 تحت).
// التطبيق القديم (قبل الجيل ٤) مربعاته 8 في 16: poolGrid تختار التقسيم قبل كتابة الكلام، فالكلام يطابق المربعات عند كل واحد.
import { H, POCKETS, R, type Spot, W, nearestPocket } from './physics';

/** اسم الحرف مكتوب (الحرف لحاله ينقرأ غلط في قارئ الشاشة) */
const FILES = ['ألف', 'باء', 'جيم', 'دال', 'هاء', 'واو', 'زاي', 'حاء', 'طاء'];
let cols = 9, rows = 17, SQ = W / 9, RH = H / 17;
/** old: السامع على تطبيق قديم. تنادى قبل كل حالة تنرسل (الكتابة كلها متزامنة) */
export function poolGrid(old: boolean) { cols = old ? 8 : 9; rows = old ? 16 : 17; SQ = W / cols; RH = H / rows; }
export const POCKET_NAMES = ['فوق يسار', 'فوق يمين', 'النص يسار', 'النص يمين', 'تحت يسار', 'تحت يمين'];

export const colOf = (x: number) => Math.min(cols - 1, Math.max(0, cols - 1 - Math.floor(x / SQ)));
export const rowOf = (y: number) => Math.min(rows - 1, Math.max(0, Math.floor(y / RH)));
export const cellName = (x: number, y: number) => `${FILES[colOf(x)]} ${rowOf(y) + 1}`;

export type Group = 'solid' | 'stripe';
export const groupOf = (n: number): Group | null => (n >= 1 && n <= 7 ? 'solid' : n >= 9 ? 'stripe' : null);
export const GROUP_NAMES: Record<Group, string> = { solid: 'سادة', stripe: 'مخططة' };
export const ballName = (n: number) => (n === 0 ? 'البيضاء' : n === 8 ? 'الكورة 8 السوداء' : `الكورة ${n} ${GROUP_NAMES[groupOf(n)!]}`);

const squares = (k: number) => (k === 1 ? 'مربع' : k === 2 ? 'مربعين' : k <= 10 ? `${k} مربعات` : `${k} مربع`);
/** «7 مربعات لفوق و3 يسار» */
export function away(from: { x: number; y: number }, to: { x: number; y: number }): string {
  // بعدد المربعات نفسها اللي يمشيها المؤشر (نفس العمود = ما ينقال يمين ولا يسار)
  const dc = colOf(from.x) - colOf(to.x), dr = rowOf(to.y) - rowOf(from.y);
  const v = dr ? `${squares(Math.abs(dr))} ${dr < 0 ? 'لفوق' : 'لتحت'}` : '';
  const h = dc ? `${squares(Math.abs(dc))} ${dc < 0 ? 'يسار' : 'يمين'}` : '';
  return v && h ? `${v}، و${h}` : v || h || (Math.hypot(to.x - from.x, to.y - from.y) < 2.2 * R ? 'لاصقة فيها' : 'في نفس المربع');
}

/** الكور اللي في طريق البيضاء لنص الكورة المستهدفة، بالترتيب */
export function inWay(balls: Spot[], target: Spot): Spot[] {
  const cue = balls.find((b) => b.n === 0);
  if (!cue) return [];
  const dx = target.x - cue.x, dy = target.y - cue.y, d = Math.hypot(dx, dy) || 1e-9;
  return balls.filter((b) => b.n !== 0 && b.n !== target.n).map((b) => {
    const along = ((b.x - cue.x) * dx + (b.y - cue.y) * dy) / d;
    const side = Math.abs((b.x - cue.x) * dy - (b.y - cue.y) * dx) / d;
    return { b, along, side };
  }).filter((q) => q.along > 0 && q.along < d && q.side < 2 * R).sort((a, b) => a.along - b.along).map((q) => q.b);
}

export function wayText(balls: Spot[], target: Spot): string {
  const cue = balls.find((b) => b.n === 0);
  if (!cue) return '';
  const w = inWay(balls, target);
  return `المسافة: ${away(cue, target)}. ${w.length ? `في الطريق: ${w.map((b) => `${ballName(b.n)} في ${cellName(b.x, b.y)}`).join('، و')}` : 'الطريق فاضي'}`;
}

/** مكان الكورة داخل مربعها: «أعلى يمين المربع» */
export function inCell(x: number, y: number): string {
  const fx = (x / SQ) % 1, fy = (y / RH) % 1;
  const v = fy < 0.34 ? 'أعلى' : fy > 0.66 ? 'أسفل' : '', h = fx < 0.34 ? 'يسار' : fx > 0.66 ? 'يمين' : '';
  return !v && !h ? 'في نص المربع' : `${[v, h].filter(Boolean).join(' ')} المربع`;
}

export const nearText = (b: Spot) => {
  const p = nearestPocket(b.x, b.y);
  return `أقرب جيب: ${POCKET_NAMES[p.p]}، ${squares(Math.max(1, Math.round(p.d / SQ)))}`;
};

/** الكور مرتبة من فوق لتحت ومن اليمين لليسار */
export const ordered = (balls: Spot[]) => [...balls].sort((a, b) => rowOf(a.y) - rowOf(b.y) || colOf(a.x) - colOf(b.x));
const list = (bs: Spot[]) => ordered(bs).map((b) => `${b.n} في ${cellName(b.x, b.y)}`).join('، ');

/** وصف الطاولة كاملة */
export function describe(balls: Spot[]): string {
  const cue = balls.find((b) => b.n === 0), eight = balls.find((b) => b.n === 8);
  const s = balls.filter((b) => groupOf(b.n) === 'solid'), t = balls.filter((b) => groupOf(b.n) === 'stripe');
  return [
    cue ? `البيضاء في ${cellName(cue.x, cue.y)}` : '',
    s.length ? `السادة: ${list(s)}` : 'ما بقى سادة',
    t.length ? `المخططة: ${list(t)}` : 'ما بقى مخططة',
    eight ? `السوداء في ${cellName(eight.x, eight.y)}` : '',
  ].filter(Boolean).join('. ');
}

/** وش تحرك بين حالتين: اللي غيّرت مربعها بس */
export function changes(before: Spot[], after: Spot[]): string {
  const out = after.filter((b) => {
    const o = before.find((x) => x.n === b.n);
    return o && cellName(o.x, o.y) !== cellName(b.x, b.y);
  });
  if (!out.length) return 'ما تغيّر مكان أي كورة';
  // أكثر من ست كور (مثل الكسرة): العدد ومكان البيضاء، والباقي في وصف الطاولة
  const cue = out.find((b) => b.n === 0);
  const rest = ordered(out.filter((b) => b.n !== 0));
  if (rest.length > 6) return `تحركت ${rest.length} كور${cue ? `، والبيضاء صارت في ${cellName(cue.x, cue.y)}` : ''}`;
  return `تحركت: ${[...rest, ...(cue ? [cue] : [])].map((b) => `${ballName(b.n)} صارت في ${cellName(b.x, b.y)}`).join('، ')}`;
}

export const POCKET_SPOTS = POCKETS.map((p) => ({ x: p.ax, y: p.ay }));
