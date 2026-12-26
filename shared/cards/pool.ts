// البلياردو (8 كور) بالقوانين المعتمدة: سادة 1-7 ومخططة 9-15 والسوداء 8.
// الخادم يحسب الضربة كاملة (shared/pool/physics.ts) ويرسل المسار والأصوات، والتطبيقات تعرضها.
//
// القوانين:
// - الكسر: الكورة البيضاء من ورا خط البداية. كسر صحيح = دخلت كورة، أو 4 كور لمست الحافة.
//   كسر ضعيف: الخصم يختار يكمل على الطاولة، أو يعيد الرصّة ويكسر هو.
// - السوداء دخلت في الكسر: ترجع مكانها ويكمل اللعب.
// - بعد الكسر الطاولة مفتوحة: أول كورة تدخل بضربة صحيحة تحدد نوعك.
// - الفاول: دخلت البيضاء، أو ما لمست شي، أو لمست كورة مو لك (أو السوداء قبل وقتها) أول شي،
//   أو بعد اللمسة ما دخلت كورة ولا لمست أي كورة حافة. الخصم يحط البيضاء وين ما يبي (بعد الكسر: ورا الخط).
// - السوداء: بعد ما تخلص كورك تحدد جيبها ثم تضربها. تخسر لو دخلت قبل وقتها، أو في جيب ثاني، أو مع فاول.
// - التدريب: لاعب واحد بدون فاول ولا دور، ويقدر يحرك البيضاء ويرجع قبل الضربة ويعيد الرصّة.
import type { Rng } from './deck';
import type { CardEngine, CardsUi, PoolUi } from './types';
import { fail } from './types';
import { H, POCKETS, R, type ShotResult, type Spot, W, aimAt, simulate } from '../pool/physics';
import { type Group, GROUP_NAMES, POCKET_NAMES, ballName, cellName, changes, describe, groupOf, inCell, nearText, wayText } from '../pool/words';

/** خط البداية (تحته تنحط البيضاء وقت الكسر)، ونقطة الرصّة */
export const HEAD_Y = H * 0.75, FOOT_Y = H * 0.25;

export interface PoolShotInfo {
  no: number; seat: number; angle: number; power: number; sx: number; sy: number; call: number | null;
  /** الطاولة قبل الضربة، والمسار */
  before: Spot[];
  path: ShotResult['path']; dur: number;
  sounds: ShotResult['sounds'];
  potted: ShotResult['potted'];
  first: number | null;
  foul: string | null;
  /** متى تأكد الفاول (ثواني من الضربة). بدونه: لما توقف الكور */
  foulAt?: number;
  brk: boolean;
}
export interface PoolState {
  seats: number[];
  practice: boolean;
  /** مين عليه الدور (ترتيبه في seats) */
  turn: number;
  phase: 'playing' | 'choice' | 'over';
  balls: Spot[];
  /** نوع كل لاعب (null = الطاولة مفتوحة) */
  groups: (Group | null)[];
  /** الضربة الجاية كسرة */
  brk: boolean;
  /** البيضاء بيد اللاعب: وين يقدر يحطها */
  hand: 'kitchen' | 'any' | null;
  placed?: boolean;
  no: number;
  last: PoolShotInfo | null;
  result: { winner: number; reason: string } | null;
  /** التدريب: قبل آخر ضربة */
  prev?: Spot[] | null;
}

const legalSpot = (balls: Spot[], x: number, y: number) =>
  x >= R && x <= W - R && y >= R && y <= H - R && balls.every((b) => b.n === 0 || Math.hypot(b.x - x, b.y - y) >= 2 * R + 0.0005);

/** أقرب مكان فاضي للنقطة */
function freeSpot(balls: Spot[], x: number, y: number, minY = R): { x: number; y: number } {
  for (let r = 0; r < 1; r += 0.01) for (let k = 0; k < (r ? 24 : 1); k++) {
    const a = (k / 24) * 2 * Math.PI, px = x + r * Math.cos(a), py = y + r * Math.sin(a);
    if (py >= minY && legalSpot(balls, px, py)) return { x: px, y: py };
  }
  return { x, y };
}

/** الرصّة: السوداء في النص، وركن سادة وركن مخططة، والباقي عشوائي */
export function rack(rng: Rng): Spot[] {
  const mix = (a: number[]) => { const b = [...a]; for (let i = b.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [b[i], b[j]] = [b[j], b[i]]; } return b; };
  const solids = mix([1, 2, 3, 4, 5, 6, 7]), stripes = mix([9, 10, 11, 12, 13, 14, 15]);
  const flip = rng() < 0.5;
  const c1 = (flip ? stripes : solids).pop()!, c2 = (flip ? solids : stripes).pop()!;
  const rest = mix([...solids, ...stripes]);
  const out: Spot[] = [{ n: 0, x: W / 2, y: HEAD_Y }];
  const gap = 2 * R + 0.0002;
  for (let row = 0; row < 5; row++) for (let k = 0; k <= row; k++) {
    const n = row === 2 && k === 1 ? 8 : row === 4 && k === 0 ? c1 : row === 4 && k === 4 ? c2 : rest.pop()!;
    // فرق بسيط جداً بين الكور (مثل الواقع) عشان ما تتكرر نفس الكسرة
    out.push({ n, x: W / 2 + (k - row / 2) * gap + (rng() - 0.5) * 0.0001, y: FOOT_Y - row * gap * Math.sqrt(3) / 2 + (rng() - 0.5) * 0.0001 });
  }
  return out;
}

const cueOf = (s: PoolState) => s.balls.find((b) => b.n === 0)!;
const left = (s: PoolState, i: number) => (s.groups[i] ? s.balls.filter((b) => groupOf(b.n) === s.groups[i]).length : 7);
/** عليه السوداء الحين؟ */
const onEight = (s: PoolState, i: number) => !s.practice && !!s.groups[i] && left(s, i) === 0;
/** هالكورة مسموح يلمسها أول؟ */
const legalFirst = (s: PoolState, i: number, n: number) => (s.practice ? true : onEight(s, i) ? n === 8 : s.groups[i] ? groupOf(n) === s.groups[i] : n !== 8);

function parseShot(id: string) {
  const m = /^s:(-?\d{1,6}):(\d{1,3}):(-?\d{1,3}):(-?\d{1,3}):([0-5]|-)$/.exec(id);
  if (!m) return null;
  return {
    angle: (((Number(m[1]) / 1000) % 360) + 360) % 360,
    power: Math.min(100, Math.max(1, Number(m[2]))),
    sx: Math.min(100, Math.max(-100, Number(m[3]))) / 100, sy: Math.min(100, Math.max(-100, Number(m[4]))) / 100,
    call: m[5] === '-' ? null : Number(m[5]),
  };
}
export const shotId = (angle: number, power: number, sx = 0, sy = 0, call: number | null = null) =>
  `s:${Math.round((((angle % 360) + 360) % 360) * 1000)}:${Math.round(power)}:${Math.round(sx * 100)}:${Math.round(sy * 100)}:${call ?? '-'}`;

/** يطبق الضربة بالقوانين */
function shoot(s: PoolState, i: number, shot: { angle: number; power: number; sx: number; sy: number; call: number | null }): PoolState {
  const r = simulate(s.balls, shot);
  const got = r.potted.map((p) => p.n);
  const scratch = got.includes(0);
  let balls = r.balls;
  const info: PoolShotInfo = {
    no: s.no + 1, seat: s.seats[i], ...shot, before: s.balls, path: r.path, dur: r.dur, sounds: r.sounds, potted: r.potted, first: r.first, foul: null, brk: s.brk,
  };
  const withCue = (y = HEAD_Y) => { if (!balls.some((b) => b.n === 0)) balls = [{ n: 0, ...freeSpot(balls, W / 2, y) }, ...balls]; };
  const base = { ...s, no: s.no + 1, placed: false, prev: s.practice ? s.balls : undefined };

  if (s.practice) {
    withCue();
    return { ...base, balls, brk: false, hand: scratch ? 'any' : null, last: info };
  }

  const foul = scratch ? 'دخلت البيضاء'
    : r.first === null ? 'البيضاء ما لمست أي كورة'
      : !s.brk && !legalFirst(s, i, r.first) ? `لمس ${ballName(r.first)} أول`
        : !s.brk && !r.railAfter ? 'ما دخلت كورة ولا لمست حافة'
          : null;
  info.foul = foul;
  // يتأكد قبل ما توقف الكور: لحظة سقوط البيضاء، أو لحظة لمس كورة غلط (الأسبق)
  const sure = [
    ...r.potted.filter((p) => p.n === 0).map((p) => p.t),
    ...(!s.brk && r.first !== null && !legalFirst(s, i, r.first) ? [r.firstT] : []),
  ];
  if (sure.length) info.foulAt = Math.min(...sure);
  const other = 1 - i;

  if (s.brk) {
    // السوداء في الكسر: ترجع لنقطة الرصّة
    if (got.includes(8)) balls = [...balls, { n: 8, ...freeSpot(balls, W / 2, FOOT_Y) }];
    const legal = got.some((n) => n !== 0) || r.railed.length >= 4;
    if (!legal) {
      // ما وصل الكسر: الخصم يختار
      withCue();
      return { ...base, balls, turn: other, phase: 'choice', hand: scratch ? 'kitchen' : null, last: info };
    }
    withCue();
    const again = !foul && got.length > 0;
    return { ...base, balls, brk: false, turn: again ? i : other, hand: foul ? 'kitchen' : null, last: info };
  }

  if (got.includes(8)) {
    const ok = !foul && onEight(s, i) && r.potted.find((p) => p.n === 8)!.p === shot.call;
    const reason = ok ? 'دخّل السوداء في جيبها'
      : !onEight(s, i) ? 'السوداء دخلت قبل وقتها' : foul ? `السوداء دخلت مع فاول: ${foul}` : 'السوداء دخلت في جيب ثاني';
    withCue();
    return { ...base, balls, phase: 'over', hand: null, last: info, result: { winner: s.seats[ok ? i : other], reason } };
  }

  let groups = s.groups;
  const objs = got.filter((n) => n !== 0);
  if (!foul && !groups[i] && objs.length) {
    const g = groupOf(objs[0])!;
    const o: Group = g === 'solid' ? 'stripe' : 'solid';
    groups = i === 0 ? [g, o] : [o, g];
  }
  const mineIn = !foul && objs.some((n) => groupOf(n) === groups[i]);
  withCue();
  return { ...base, balls, groups, turn: mineIn ? i : other, hand: foul ? 'any' : null, last: info };
}

// ───── الكلام ─────

/** وصف آخر ضربة ثم وش تحرك. me: ترتيب السامع (أو null مشاهد) */
function lastText(s: PoolState, me: number | null, names: string[]): string {
  const l = s.last;
  if (!l) return '';
  const mine = me !== null && s.seats[me] === l.seat;
  const out: string[] = [];
  const who = names[l.seat];
  if (l.first === null) out.push(mine ? 'ضربت وما لمست شي' : `${who} ضرب وما لمس شي`);
  else if (l.brk) out.push(mine ? 'كسرت' : `${who} كسر`);
  else out.push(mine ? `ضربت ${ballName(l.first)}` : `${who} ضرب ${ballName(l.first)}`);
  for (const p of l.potted) out.push(`${p.n === 0 ? 'البيضاء دخلت' : `${ballName(p.n)} دخلت`} في الجيب ${POCKET_NAMES[p.p]}`);
  if (!l.potted.length && l.first !== null) out.push('ما دخل شي');
  const parts = [out.join('، ')];
  if (l.foul && !s.practice && s.phase !== 'over') parts.push(`فاول: ${l.foul}`);
  if (s.phase === 'over') parts.push(overText(s, me, names));
  else {
    // السوداء رجعت بعد الكسر
    if (l.potted.some((p) => p.n === 8) && !s.practice) parts.push('السوداء رجعت لمكانها');
    parts.push(changes(l.before, s.balls));
  }
  return parts.join('. ');
}
function overText(s: PoolState, me: number | null, names: string[]): string {
  const w = s.result!.winner;
  return `${s.result!.reason}. ${me !== null ? (s.seats[me] === w ? 'فزت بالمباراة' : `فاز ${names[w]}`) : `فاز ${names[w]}`}`;
}
/** أول ما تتحدد الأنواع */
function groupText(s: PoolState, i: number): string {
  return onEight(s, i) ? 'عليك السوداء' : s.groups[i] ? `كورك ${GROUP_NAMES[s.groups[i]!]}، باقي ${left(s, i)}` : 'الطاولة مفتوحة';
}

function ui(s: PoolState, mySeat: number | null, names: string[]): CardsUi {
  const at = mySeat === null ? -1 : s.seats.indexOf(mySeat);
  const me = at >= 0 ? at : null;
  const myTurn = s.phase !== 'over' && me === s.turn;
  const can = myTurn && s.phase === 'playing';
  const turnName = names[s.seats[s.turn]];
  const callEight = can && onEight(s, s.turn);
  const prompt = !myTurn || s.practice ? ''
    : s.phase === 'choice' ? 'الكسر ضعيف: تكمل على الطاولة، أو تعيد الرصّة وتكسر أنت'
      : [
        s.brk ? 'دورك، الكسر عليك' : `دورك، ${groupText(s, s.turn)}`,
        s.brk ? 'تقدر تحرك البيضاء ورا الخط' : s.hand === 'kitchen' ? 'البيضاء بيدك، حطها ورا الخط' : s.hand ? 'البيضاء بيدك، حطها وين ما تبي' : '',
        callEight ? 'حدد الجيب قبل ما تضرب' : '',
      ].filter(Boolean).join('. ');
  const status = s.phase === 'over' ? overText(s, me, names)
    : s.practice ? 'تدريب لحالك'
      : myTurn ? (s.phase === 'choice' ? 'اختر: تكمل أو تعيد الرصّة' : s.brk ? 'دورك، الكسر عليك' : `دورك، ${groupText(s, s.turn)}`) : `دور ${turnName}`;
  const sideText = (i: number) => (s.practice ? `باقي ${s.balls.length - 1}` : s.groups[i] ? (left(s, i) ? `${GROUP_NAMES[s.groups[i]!]}، باقي ${left(s, i)}` : 'باقي السوداء') : 'مفتوحة');
  const l = s.last;
  const pool: PoolUi = {
    balls: s.balls.map((b) => ({
      ...b, cell: cellName(b.x, b.y), name: ballName(b.n),
      mine: b.n !== 0 && me !== null && legalFirst(s, me, b.n),
      way: b.n ? wayText(s.balls, b) : '', near: nearText(b), at: inCell(b.x, b.y),
    })),
    groups: s.seats.map((_, i) => s.groups[i] ?? null),
    info: s.seats.map((_, i) => sideText(i)),
    me, turn: s.turn, no: s.no, brk: s.brk, practice: s.practice,
    can, hand: can ? (s.practice ? 'any' : s.hand) : null, call: callEight,
    undo: s.practice && can && !!s.prev,
    pockets: POCKET_NAMES,
    all: describe(s.balls),
    last: l ? { no: l.no, seat: l.seat, angle: l.angle, power: l.power, dur: l.dur, before: l.before, path: l.path, potted: l.potted, text: lastText(s, me, names), sounds: l.sounds, ...(l.foulAt === undefined ? {} : { foulAt: l.foulAt }) } : null,
  };
  return {
    game: 'pool', myTurn, prompt, status,
    scores: s.practice ? [] : s.seats.map((x, i) => ({ name: names[x], value: s.groups[i] ? 7 - left(s, i) : 0 })),
    seats: s.seats.map((x, i) => ({ seat: x, name: names[x], count: s.groups[i] ? left(s, i) : 7, note: sideText(i), turn: s.phase !== 'over' && s.turn === i })),
    center: [], piles: [], hand: [], select: false,
    buttons: s.phase === 'choice' && myTurn ? [{ id: 'accept', label: 'كمّل على الطاولة', primary: true }, { id: 'rebreak', label: 'أعد الرصّة واكسر أنت' }] : [],
    reads: {
      // فوق: الدور والأنواع. تحت: آخر ضربة. من اليمين لليسار: الطاولة كاملة. من اليسار لليمين: كورك
      up: `${status}. ${s.practice ? sideText(0) : s.seats.map((x, i) => `${names[x]}: ${sideText(i)}`).join('. ')}`,
      down: l ? lastText(s, me, names) : 'ما فيه ضربات بعد',
      left: describe(s.balls),
      right: me === null || !s.groups[me] ? describe(s.balls) : myBalls(s, me),
    },
    pool,
  };
}
function myBalls(s: PoolState, i: number): string {
  const mine = s.balls.filter((b) => legalFirst(s, i, b.n) && b.n !== 0);
  return `${groupText(s, i)}. ${mine.map((b) => `${ballName(b.n)} في ${cellName(b.x, b.y)}`).join('، ')}`;
}

// ───── الروبوت ─────
const deg = (dx: number, dy: number) => (Math.atan2(dy, dx) * 180) / Math.PI;
/** الطريق فاضي لكورة تمشي من أ إلى ب؟ */
function clear(balls: Spot[], ax: number, ay: number, bx: number, by: number, skip: number[]): boolean {
  const dx = bx - ax, dy = by - ay, d2 = dx * dx + dy * dy;
  return balls.every((b) => {
    if (skip.includes(b.n)) return true;
    const t = Math.min(1, Math.max(0, ((b.x - ax) * dx + (b.y - ay) * dy) / (d2 || 1)));
    return Math.hypot(b.x - ax - dx * t, b.y - ay - dy * t) >= 2 * R - 0.0005;
  });
}
interface Plan { n: number; p: number; gx: number; gy: number; ux: number; uy: number; d: number }
/** كل كورة مسموحة وجيب طريقه فاضي: مكان لمسة البيضاء */
function plans(s: PoolState, i: number): Plan[] {
  const out: Plan[] = [];
  for (const b of s.balls) {
    if (b.n === 0 || !legalFirst(s, i, b.n)) continue;
    for (let p = 0; p < 6; p++) {
      const o = POCKETS[p], dx = o.ax - b.x, dy = o.ay - b.y, d = Math.hypot(dx, dy) || 1e-9;
      const ux = dx / d, uy = dy / d;
      // جيوب النص ما تقبل زاوية ضيقة
      if ((p === 2 || p === 3) && Math.abs(ux) < 0.5) continue;
      if (!clear(s.balls, b.x, b.y, o.ax, o.ay, [0, b.n])) continue;
      const gx = b.x - ux * 2 * R, gy = b.y - uy * 2 * R;
      if (gx < R || gx > W - R || gy < R || gy > H - R) continue;
      out.push({ n: b.n, p, gx, gy, ux, uy, d });
    }
  }
  return out;
}
/** أحسن زاوية من مكان البيضاء الحالي: الأسهل أول (قص أقل ومسافة أقصر) */
function lines(s: PoolState, i: number, cx: number, cy: number): (Plan & { angle: number; cut: number; dist: number; ease: number })[] {
  return plans(s, i).map((q) => {
    const dx = q.gx - cx, dy = q.gy - cy, dist = Math.hypot(dx, dy) || 1e-9;
    const cut = (dx * q.ux + dy * q.uy) / dist;
    return { ...q, angle: deg(dx, dy), cut, dist, ease: cut / (0.35 + dist * q.d) };
  }).filter((q) => q.cut > 0.3 && clear(s.balls, cx, cy, q.gx, q.gy, [0, q.n])).sort((a, b) => b.ease - a.ease);
}

/** تقييم الضربة: كم تنفع الروبوت */
function rate(s: PoolState, i: number, shot: { angle: number; power: number; sx: number; sy: number; call: number | null }): number {
  const r = simulate(s.balls, shot, true);
  const got = r.potted.map((p) => p.n);
  if (got.includes(8)) return onEight(s, i) && !got.includes(0) && r.first === 8 && r.potted.find((p) => p.n === 8)!.p === shot.call ? 1000 : -1000;
  if (got.includes(0) || r.first === null || !legalFirst(s, i, r.first) || !r.railAfter) return -120;
  const g = s.groups[i] ?? groupOf(got[0] ?? 0);
  const mine = got.filter((n) => groupOf(n) === g).length, his = got.length - mine;
  const after: PoolState = { ...s, balls: r.balls, groups: s.groups[i] ? s.groups : [g, g] };
  const cue = r.balls.find((b) => b.n === 0)!;
  const next = mine ? lines(after, i, cue.x, cue.y)[0]?.ease ?? -0.5 : 0;
  // ما دخلت: الأفضل ما نخلي للخصم ضربة سهلة
  const foe = mine || !s.groups[i] ? 0 : lines(s.groups[1 - i] ? { ...s, balls: r.balls } : s, 1 - i, cue.x, cue.y)[0]?.ease ?? 0;
  return mine * 100 - his * 30 + next * 20 - foe * 12;
}

/** رقم حول الصفر، أغلبه قريب منه (مثل خطأ اليد) */
const near0 = (rng: Rng) => (rng() + rng() + rng() - 1.5) * 2;
/**
 * الروبوت يغلط مثل اللاعب العادي: يد مو ثابتة تماماً، والضربة القوية والبعيدة والقص الرقيق أصعب عليه،
 * وأحياناً يسهى ويغلط أكثر.
 */
function miss(rng: Rng, power: number, dist: number, cut: number): number {
  const hard = 0.6 + 0.35 * Math.min(2, dist) + 0.5 * (1 - Math.min(1, cut)) + (power > 55 ? 0.3 : 0);
  return near0(rng) * BOT_HAND * hard * (rng() < 0.12 ? 2.5 : 1);
}
const BOT_HAND = 0.6;
/** القوة اللي تطلع من يده غير اللي نواها شوي */
const push = (rng: Rng, power: number) => Math.min(100, Math.max(5, power * (1 + near0(rng) * 0.09)));

export function botShot(s: PoolState, i: number, rng: Rng): string {
  const cue = cueOf(s);
  if (s.brk) return shotId(deg(W / 2 - cue.x, FOOT_Y - cue.y) + near0(rng) * 0.3, 92 + rng() * 8, 0, 0);
  const tries: { v: number; angle: number; power: number; sy: number; call: number | null; dist: number; cut: number }[] = [];
  const eight = onEight(s, i);
  for (const q of lines(s, i, cue.x, cue.y).slice(0, 5)) {
    const need = Math.min(75, 24 + 16 * (q.dist + q.d) / Math.max(0.4, q.cut));
    for (const power of [need, Math.min(85, need * 1.35)]) for (const sy of [0, -0.6]) {
      const call = eight ? q.p : null;
      tries.push({ v: rate(s, i, { angle: q.angle, power, sx: 0, sy, call }), angle: q.angle, power, sy, call, dist: q.dist, cut: q.cut });
    }
  }
  tries.sort((a, b) => b.v - a.v);
  // مو دايم يشوف أحسن ضربة: أحياناً ياخذ ضربة ثانية تنفع
  const others = tries.filter((x) => x.v > 0 && x.angle !== tries[0].angle);
  let best = others.length && rng() < 0.2 ? others[0] : tries[0];
  if (!best || best.v < 0) {
    // ما فيه إدخال واضح: أي لمسة صحيحة (مباشرة أو من الحافة)
    for (let k = 0; k < 72; k++) {
      const angle = k * 5 + rng() * 5;
      const hit = aimAt(s.balls, angle);
      if (hit && !legalFirst(s, i, hit.n)) continue;
      const power = hit ? 34 : 50, call = eight ? 0 : null;
      const v = rate(s, i, { angle, power, sx: 0, sy: 0, call });
      if (!best || v > best.v) best = { v, angle, power, sy: 0, call, dist: 0.5, cut: 1 };
    }
  }
  return shotId(best.angle + miss(rng, best.power, best.dist, best.cut), push(rng, best.power), 0, best.sy, best.call);
}
/** البيضاء بيد الروبوت: يحطها ورا أسهل كورة على خط الجيب */
function botPlace(s: PoolState, i: number): { x: number; y: number } | null {
  const minY = s.hand === 'kitchen' ? HEAD_Y : R;
  let best: { x: number; y: number; e: number } | null = null;
  for (const q of plans(s, i)) for (const back of [0.25, 0.4, 0.6]) {
    const x = q.gx - q.ux * back, y = q.gy - q.uy * back;
    if (y < minY || !legalSpot(s.balls, x, y) || !clear(s.balls, x, y, q.gx, q.gy, [0, q.n])) continue;
    const e = 1 / (0.35 + back * q.d);
    if (!best || e > best.e) best = { x, y, e };
  }
  return best;
}

const act = (id: string) => ({ op: 'button' as const, id });

export const poolEngine: CardEngine<PoolState> = {
  kind: 'pool',
  counts: [2],
  newGame(rng, seats, names, opts) {
    const practice = opts?.practice === true;
    const turn = practice ? 0 : Math.floor(rng() * 2);
    const s: PoolState = {
      seats, practice, turn, phase: 'playing', balls: rack(rng), groups: [null, null], brk: true, hand: 'kitchen', no: 0, last: null, result: null,
    };
    return { state: s, events: [practice ? 'بدأ التدريب: الكور مرصوصة' : `بدأ البلياردو، الكسر على ${names[seats[turn]]}`] };
  },
  apply(s, seat, a, rng, names) {
    if (s.phase === 'over') fail('المباراة انتهت');
    const i = s.seats.indexOf(seat);
    if (i < 0) fail('مو لاعب');
    if (i !== s.turn) fail('ليس دورك');
    if (a.op !== 'button') return fail('حركة غير معروفة');
    const id = a.id;
    if (s.phase === 'choice') {
      if (id === 'accept') return { state: { ...s, phase: 'playing', brk: false }, events: [`⟦v|${seat}|كملت على الطاولة|%n كمّل على الطاولة⟧`] };
      if (id === 'rebreak') return { state: { ...s, phase: 'playing', brk: true, balls: rack(rng), hand: 'kitchen', placed: false }, events: [`⟦v|${seat}|أعدت الرصّة، الكسر عليك|%n أعاد الرصّة، والكسر عليه⟧`] };
      return fail('اختر: تكمل أو تعيد الرصّة');
    }
    const p = /^p:(\d{1,4}):(\d{1,4})$/.exec(id);
    if (p) {
      if (!s.hand && !s.practice) fail('البيضاء مو بيدك');
      const x = Number(p[1]) / 1000, y = Number(p[2]) / 1000;
      if (!s.practice && s.hand === 'kitchen' && y < HEAD_Y - 0.001) fail('حطها ورا الخط: الصفوف من 13 إلى 16');
      if (!legalSpot(s.balls, x, y)) fail('المكان مو فاضي');
      return { state: { ...s, balls: s.balls.map((b) => (b.n === 0 ? { n: 0, x, y } : b)), placed: true }, events: [] };
    }
    if (s.practice && id === 'rack') return { state: { ...s, balls: rack(rng), brk: true, hand: 'kitchen', prev: null, last: null }, events: ['انرصّت الكور من جديد'] };
    if (s.practice && id === 'undo') {
      if (!s.prev) fail('ما فيه ضربة ترجع لها');
      return { state: { ...s, balls: s.prev!, prev: null, last: null }, events: ['رجعت الكور قبل الضربة'] };
    }
    const shot = parseShot(id);
    if (!shot) return fail('حركة غير معروفة');
    if (onEight(s, i) && shot.call === null) fail('حدد جيب السوداء أول');
    void names;
    // النتيجة تنقال في التطبيق بعد ما توقف الكور (last.text)
    return { state: shoot(s, i, shot), events: [] };
  },
  bot(s, seat, rng) {
    const i = s.seats.indexOf(seat);
    if (s.phase === 'over' || i !== s.turn) return null;
    if (s.phase === 'choice') return act('accept');
    if (s.hand && !s.brk && !s.placed) {
      const at = botPlace(s, i);
      if (at) return act(`p:${Math.round(at.x * 1000)}:${Math.round(at.y * 1000)}`);
    }
    return act(botShot(s, i, rng));
  },
  turn: (s) => (s.phase === 'over' ? null : s.seats[s.turn]),
  autoDelay: () => null,
  auto: (s) => ({ state: s, events: [] }),
  over: (s) => s.phase === 'over',
  ui,
  summary: (s, names) => (s.phase === 'over' ? `فاز ${names[s.result!.winner]}`
    : s.practice ? 'تدريب' : s.seats.map((x, i) => `${names[x]}: ${s.groups[i] ? `باقي ${left(s, i)}` : 'مفتوحة'}`).join('، ')),
};
