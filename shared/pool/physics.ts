// فيزياء البلياردو: الخادم يحسب الضربة كاملة، والتطبيقات تعرض المسار الجاهز (فالكل يشوف ويسمع نفس الشي).
// الوحدات: متر وثانية. الطاولة بالطول: س من 0 إلى W (العرض)، ص من 0 (فوق، جهة الرصّة) إلى H (تحت، جهة البيضاء).
// المحاور: س يمين، ص تحت، والدوران حول المحور الرأسي wz موجب = مع عقارب الساعة (من فوق).

export const W = 1.27, H = 2.54, R = 0.028575;
const G = 9.81;
/** احتكاك القماش: انزلاق، دحرجة، وتباطؤ الدوران الجانبي (راد/ث²) */
const MU_SLIDE = 0.2, MU_ROLL = 0.011, SPIN_DECEL = 11;
/** ارتداد كورة بكورة، واحتكاكهم */
const E_BALL = 0.95, MU_BALL = 0.06;
/** احتكاك الحافة */
const MU_RAIL = 0.17;
/** خطوة الوقت: الأسرع ياخذ خطوات أصغر (ما تمشي كورة أكثر من 4 مم بالخطوة) */
const stepFor = (v: number) => Math.min(1 / 500, Math.max(1 / 2500, 0.004 / (v + 0.001)));
/** أقصى مدة للضربة (أمان) */
const MAX_T = 25;

export interface Spot { n: number; x: number; y: number }
export interface Shot {
  /** اتجاه البيضاء بالدرجات: 0 = يمين، 90 = تحت، 270 = فوق */
  angle: number;
  /** القوة من 1 إلى 100 */
  power: number;
  /** نقطة الضرب على البيضاء من -1 إلى 1: يمين موجب، وفوق موجب */
  sx: number; sy: number;
}
export type Hit = 'cue' | 'ball' | 'rail' | 'pocket';
/** صوت: الوقت، النوع، المكان على العرض (0 إلى 1)، القوة (0 إلى 1) */
export interface Snd { t: number; k: Hit; x: number; v: number }
export interface ShotResult {
  balls: Spot[];
  /** الكور اللي دخلت بالترتيب: رقم الكورة والجيب والوقت */
  potted: { n: number; p: number; t: number }[];
  /** أول كورة لمستها البيضاء */
  first: number | null;
  /** متى لمستها */
  firstT: number;
  /** بعد أول لمسة: لمست كورة حافة أو دخلت؟ */
  railAfter: boolean;
  /** كم كورة مرقّمة لمست الحافة (لقانون الكسر) */
  railed: number[];
  sounds: Snd[];
  dur: number;
  /** المسار: لكل كورة تحركت نقاط (وقت، س، ص) */
  path: { n: number; pts: number[] }[];
}

/** الجيوب: 0 فوق يسار، 1 فوق يمين، 2 نص يسار، 3 نص يمين، 4 تحت يسار، 5 تحت يمين */
export const POCKETS: { x: number; y: number; r: number; ax: number; ay: number }[] = [
  // (x,y,r): دائرة السقوط، (ax,ay): نقطة التصويب داخل فتحة الجيب
  { x: -0.018, y: -0.018, r: 0.058, ax: 0.012, ay: 0.012 },
  { x: W + 0.018, y: -0.018, r: 0.058, ax: W - 0.012, ay: 0.012 },
  { x: -0.045, y: H / 2, r: 0.056, ax: -0.002, ay: H / 2 },
  { x: W + 0.045, y: H / 2, r: 0.056, ax: W + 0.002, ay: H / 2 },
  { x: -0.018, y: H + 0.018, r: 0.058, ax: 0.012, ay: H - 0.012 },
  { x: W + 0.018, y: H + 0.018, r: 0.058, ax: W - 0.012, ay: H - 0.012 },
];

/** الحواف: قطع مستقيمة، وفكوك الجيوب المايلة */
interface Seg { x1: number; y1: number; x2: number; y2: number }
const C = 0.083, S = 0.066, J = 0.055;
const SEGS: Seg[] = (() => {
  const out: Seg[] = [];
  const add = (x1: number, y1: number, x2: number, y2: number) => out.push({ x1, y1, x2, y2 });
  add(C, 0, W - C, 0); add(C, H, W - C, H);
  for (const x of [0, W]) { add(x, C, x, H / 2 - S); add(x, H / 2 + S, x, H - C); }
  const a = (38 * Math.PI) / 180, b = (76 * Math.PI) / 180;
  for (const mx of [0, 1]) {
    const X = (x: number) => (mx ? W - x : x);
    for (const my of [0, 1]) {
      const Y = (y: number) => (my ? H - y : y);
      add(X(C), Y(0), X(C - J * Math.cos(a)), Y(-J * Math.sin(a)));
      add(X(0), Y(C), X(-J * Math.sin(a)), Y(C - J * Math.cos(a)));
    }
    add(X(0), H / 2 - S, X(-J * Math.sin(b)), H / 2 - S + J * Math.cos(b));
    add(X(0), H / 2 + S, X(-J * Math.sin(b)), H / 2 + S - J * Math.cos(b));
  }
  return out;
})();

interface Ball { n: number; x: number; y: number; vx: number; vy: number; wx: number; wy: number; wz: number; on: boolean; still: boolean; pts: number[] }

/** سرعة البيضاء (م/ث) لكل قوة: 1 لمسة خفيفة، 100 كسرة قوية */
export const cueSpeed = (power: number) => 0.35 + 7.9 * Math.pow(Math.min(100, Math.max(1, power)) / 100, 1.9);

/** يمشّي كورة وحدة خطوة: انزلاق ثم دحرجة ثم وقوف */
function roll(b: Ball, dt: number) {
  // سرعة نقطة التلامس مع القماش
  const ux = b.vx - R * b.wy, uy = b.vy + R * b.wx;
  const u = Math.hypot(ux, uy);
  if (u > 0.004) {
    const a = MU_SLIDE * G;
    // ما نتجاوز لحظة الدحرجة (الانزلاق ينقص 3.5 مرات أسرع من السرعة)
    const step = Math.min(a * dt, u / 3.5);
    b.vx -= (step * ux) / u; b.vy -= (step * uy) / u;
    b.wy += (2.5 * step * ux) / (u * R); b.wx -= (2.5 * step * uy) / (u * R);
  } else {
    const v = Math.hypot(b.vx, b.vy);
    const nv = Math.max(0, v - MU_ROLL * G * dt);
    const k = v > 0 ? nv / v : 0;
    b.vx *= k; b.vy *= k;
    b.wy = b.vx / R; b.wx = -b.vy / R;
  }
  b.wz = Math.sign(b.wz) * Math.max(0, Math.abs(b.wz) - SPIN_DECEL * dt);
  b.x += b.vx * dt; b.y += b.vy * dt;
  if (b.vx === 0 && b.vy === 0 && u <= 0.004) { b.still = true; b.wz = 0; b.wx = 0; b.wy = 0; }
}

/** ارتداد من الحافة: (nx, ny) متجه لداخل الطاولة */
function bounce(b: Ball, nx: number, ny: number): number {
  const vn = b.vx * nx + b.vy * ny;
  if (vn >= 0) return 0;
  const s = -vn;
  const e = Math.max(0.6, 0.88 - 0.035 * s);
  const tx = -ny, ty = nx;
  const vt = b.vx * tx + b.vy * ty;
  // نقطة التلامس على جهة الحافة (‎-n): سرعتها على طول الحافة = vt - R*wz
  const slip = vt - R * b.wz;
  const jn = (1 + e) * s;
  const jt = Math.sign(slip) * Math.min(MU_RAIL * jn, Math.abs(slip) * (2 / 7));
  const nvt = vt - jt;
  b.wz += (2.5 * jt) / R;
  b.vx = e * s * nx + nvt * tx; b.vy = e * s * ny + nvt * ty;
  // دوران الدحرجة باتجاه الحافة يضيع أغلبه في الضربة، واللي على طولها يبقى
  const wt = b.wx * tx + b.wy * ty, wn = b.wx * nx + b.wy * ny;
  b.wx = 0.12 * wt * tx + 0.9 * wn * nx; b.wy = 0.12 * wt * ty + 0.9 * wn * ny;
  b.still = false;
  return s;
}

function collide(a: Ball, b: Ball, dt: number): number {
  // نرجع للحظة اللمس بالضبط (زاوية القص تعتمد عليها)، وبعد الصدمة نكمل الباقي من الخطوة
  let dx = b.x - a.x, dy = b.y - a.y, back = 0;
  const rvx = b.vx - a.vx, rvy = b.vy - a.vy, vv = rvx * rvx + rvy * rvy, dv = dx * rvx + dy * rvy;
  if (vv > 1e-8 && dv < 0) {
    const q = dv * dv - vv * (dx * dx + dy * dy - 4 * R * R);
    back = Math.min(dt, (dv + Math.sqrt(Math.max(0, q))) / vv);
    if (back > 0) { a.x -= a.vx * back; a.y -= a.vy * back; b.x -= b.vx * back; b.y -= b.vy * back; dx -= rvx * back; dy -= rvy * back; } else back = 0;
  }
  const d = Math.hypot(dx, dy) || 1e-9;
  const nx = dx / d, ny = dy / d;
  const over = 2 * R - d;
  if (over > 0) { a.x -= (nx * over) / 2; a.y -= (ny * over) / 2; b.x += (nx * over) / 2; b.y += (ny * over) / 2; }
  const rel = (a.vx - b.vx) * nx + (a.vy - b.vy) * ny;
  if (rel <= 0) return 0;
  const jn = ((1 + E_BALL) / 2) * rel;
  // انزلاق السطحين عند التلامس (الدوران الجانبي يرمي الكورة شوي)
  const tx = -ny, ty = nx;
  const slip = (a.vx - b.vx) * tx + (a.vy - b.vy) * ty + R * (a.wz + b.wz);
  const jt = Math.sign(slip) * Math.min(MU_BALL * jn, Math.abs(slip) / 7);
  a.vx -= jn * nx + jt * tx; a.vy -= jn * ny + jt * ty;
  b.vx += jn * nx + jt * tx; b.vy += jn * ny + jt * ty;
  a.wz -= (2.5 * jt) / R; b.wz -= (2.5 * jt) / R;
  a.x += a.vx * back; a.y += a.vy * back; b.x += b.vx * back; b.y += b.vy * back;
  a.still = false; b.still = false;
  return rel;
}

/** يختصر المسار: يشيل النقاط اللي على نفس الخط تقريباً (الخطأ أقل من tol متر) */
function simplify(p: number[], tol = 0.0018): number[] {
  const n = p.length / 3;
  if (n <= 2) return p;
  const keep = new Uint8Array(n); keep[0] = 1; keep[n - 1] = 1;
  const stack: [number, number][] = [[0, n - 1]];
  while (stack.length) {
    const [i, j] = stack.pop()!;
    if (j - i < 2) continue;
    const t0 = p[i * 3], t1 = p[j * 3], span = t1 - t0 || 1e-9;
    let worst = -1, at = -1;
    for (let k = i + 1; k < j; k++) {
      const f = (p[k * 3] - t0) / span;
      const ex = p[k * 3 + 1] - (p[i * 3 + 1] + (p[j * 3 + 1] - p[i * 3 + 1]) * f);
      const ey = p[k * 3 + 2] - (p[i * 3 + 2] + (p[j * 3 + 2] - p[i * 3 + 2]) * f);
      const e = ex * ex + ey * ey;
      if (e > worst) { worst = e; at = k; }
    }
    if (worst > tol * tol) { keep[at] = 1; stack.push([i, at], [at, j]); }
  }
  const out: number[] = [];
  for (let k = 0; k < n; k++) if (keep[k]) out.push(p[k * 3], p[k * 3 + 1], p[k * 3 + 2]);
  return out;
}

const r3 = (v: number) => Math.round(v * 1000) / 1000;
const r4 = (v: number) => Math.round(v * 10000) / 10000;

/** يلعب الضربة كاملة. quick: بدون مسار ولا أصوات (لتفكير الروبوت) */
export function simulate(spots: Spot[], shot: Shot, quick = false): ShotResult {
  const balls: Ball[] = spots.map((s) => ({ n: s.n, x: s.x, y: s.y, vx: 0, vy: 0, wx: 0, wy: 0, wz: 0, on: true, still: true, pts: [0, s.x, s.y] }));
  const cue = balls.find((b) => b.n === 0)!;
  const v = cueSpeed(shot.power), a = (shot.angle * Math.PI) / 180;
  const cx = Math.cos(a), cy = Math.sin(a);
  cue.vx = v * cx; cue.vy = v * cy; cue.still = false;
  // نقطة الضرب: أقصى بعد نص نصف القطر (بعدها العصا تزلق)
  const off = Math.min(1, Math.hypot(shot.sx, shot.sy)) / (Math.hypot(shot.sx, shot.sy) || 1);
  const ox = shot.sx * off * 0.5, oy = shot.sy * off * 0.5;
  const w = (2.5 * v) / R;
  cue.wy = w * oy * cx; cue.wx = -w * oy * cy;
  // ضرب يمين البيضاء يلفها عكس عقارب الساعة من فوق
  cue.wz = -w * ox;

  const sounds: Snd[] = [{ t: 0, k: 'cue', x: r3(cue.x / W), v: r3(Math.min(1, v / 7)) }];
  const potted: ShotResult['potted'] = [];
  const railed = new Set<number>();
  let first: number | null = null, firstT = 0, railAfter = false, t = 0, sampled = 0;
  const snd = (kind: Hit, x: number, force: number) => {
    if (quick || force < 0.03) return;
    const vol = r3(Math.min(1, Math.max(0.04, Math.pow(force / 6, 0.6))));
    const near = sounds.find((s) => s.k === kind && t - s.t < 0.02);
    if (near) { near.v = Math.max(near.v, vol); return; }
    sounds.push({ t: r3(t), k: kind, x: r3(Math.min(1, Math.max(0, x / W))), v: vol });
  };
  const mark = (b: Ball) => { if (!quick) b.pts.push(t, b.x, b.y); };

  while (t < MAX_T) {
    let top = 0;
    for (const b of balls) if (b.on && !b.still) top = Math.max(top, b.vx * b.vx + b.vy * b.vy);
    const dt = stepFor(Math.sqrt(top));
    t += dt;
    let moving = false;
    for (const b of balls) if (b.on && !b.still) { moving = true; roll(b, dt); }
    if (!moving) break;
    for (let i = 0; i < balls.length; i++) {
      const p = balls[i];
      if (!p.on) continue;
      for (let j = i + 1; j < balls.length; j++) {
        const q = balls[j];
        if (!q.on || (p.still && q.still)) continue;
        const dx = q.x - p.x, dy = q.y - p.y;
        if (dx * dx + dy * dy >= 4 * R * R) continue;
        mark(p); mark(q);
        const f = collide(p, q, dt);
        if (f > 0) {
          if (first === null && (p === cue || q === cue)) { first = p === cue ? q.n : p.n; firstT = r3(t); }
          snd('ball', (p.x + q.x) / 2, f);
        }
      }
    }
    for (const b of balls) {
      if (!b.on || b.still) continue;
      if (b.x > 0.09 && b.x < W - 0.09 && b.y > 0.09 && b.y < H - 0.09) continue;
      let fell = -1;
      for (let i = 0; i < 6; i++) { const o = POCKETS[i]; if (Math.hypot(b.x - o.x, b.y - o.y) < o.r) { fell = i; break; } }
      // أمان: كورة طلعت برا الحدود تنحسب في أقرب جيب
      if (fell < 0 && (b.x < -0.06 || b.x > W + 0.06 || b.y < -0.06 || b.y > H + 0.06)) fell = nearestPocket(b.x, b.y).p;
      if (fell >= 0) {
        mark(b);
        if (!quick) b.pts.push(t + 0.09, POCKETS[fell].x, POCKETS[fell].y);
        b.on = false;
        potted.push({ n: b.n, p: fell, t: r3(t) });
        if (first !== null) railAfter = true;
        snd('pocket', POCKETS[fell].x, 1 + Math.hypot(b.vx, b.vy));
        continue;
      }
      for (const s of SEGS) {
        const lx = s.x2 - s.x1, ly = s.y2 - s.y1;
        const f = Math.min(1, Math.max(0, ((b.x - s.x1) * lx + (b.y - s.y1) * ly) / (lx * lx + ly * ly)));
        const dx = b.x - (s.x1 + lx * f), dy = b.y - (s.y1 + ly * f), d = Math.hypot(dx, dy);
        if (d >= R || d === 0) continue;
        const nx = dx / d, ny = dy / d;
        mark(b);
        const force = bounce(b, nx, ny);
        b.x += nx * (R - d); b.y += ny * (R - d);
        if (force > 0) {
          if (first !== null) railAfter = true;
          if (b.n !== 0) railed.add(b.n);
          snd('rail', b.x, force * 0.8);
        }
      }
    }
    if (!quick && t - sampled > 1 / 60) { sampled = t; for (const b of balls) if (b.on && !b.still) mark(b); }
  }
  const path = quick ? [] : balls.filter((b) => b.pts.length > 3).map((b) => {
    if (b.on) mark(b);
    const pts = simplify(b.pts);
    // الوقت لأقرب جزء من ألف، والمكان لأقرب عُشر مليمتر
    return { n: b.n, pts: pts.map((x, i) => (i % 3 === 0 ? r3(x) : r4(x))) };
  });
  return {
    balls: settle(balls.filter((b) => b.on).map((b) => ({ n: b.n, x: r4(b.x), y: r4(b.y) }))),
    potted, first, firstT, railAfter, railed: [...railed], sounds, dur: r3(t), path,
  };
}

/** بعد التقريب: ما فيه كورتين داخلات في بعض */
function settle(b: Spot[]): Spot[] {
  for (let k = 0; k < 4; k++) for (let i = 0; i < b.length; i++) for (let j = i + 1; j < b.length; j++) {
    const dx = b[j].x - b[i].x, dy = b[j].y - b[i].y, d = Math.hypot(dx, dy) || 1e-6, o = 2 * R - d;
    if (o > 0.0002) { b[i].x -= (dx / d) * o / 2; b[i].y -= (dy / d) * o / 2; b[j].x += (dx / d) * o / 2; b[j].y += (dy / d) * o / 2; }
  }
  return b;
}

export function nearestPocket(x: number, y: number): { p: number; d: number } {
  let p = 0, d = Infinity;
  POCKETS.forEach((o, i) => { const e = Math.hypot(x - o.ax, y - o.ay); if (e < d) { d = e; p = i; } });
  return { p, d };
}

/** أول كورة على خط البيضاء بهالزاوية: رقمها، وانحراف اللمسة (-1 طرفها اليسار، 0 نصها، 1 طرفها اليمين) */
export function aimAt(spots: Spot[], angle: number): { n: number; off: number; dist: number } | null {
  const cue = spots.find((s) => s.n === 0);
  if (!cue) return null;
  const a = (angle * Math.PI) / 180, dx = Math.cos(a), dy = Math.sin(a);
  let best: { n: number; off: number; dist: number } | null = null;
  for (const s of spots) {
    if (s.n === 0) continue;
    const rx = s.x - cue.x, ry = s.y - cue.y, along = rx * dx + ry * dy;
    if (along <= 0) continue;
    // بعد مركز الكورة عن الخط: موجب = الكورة يمين الخط، يعني نصيبها من يسارها
    const side = rx * -dy + ry * dx;
    if (Math.abs(side) >= 2 * R) continue;
    const dist = along - Math.sqrt(4 * R * R - side * side);
    if (!best || dist < best.dist) best = { n: s.n, off: -side / (2 * R), dist };
  }
  return best;
}
