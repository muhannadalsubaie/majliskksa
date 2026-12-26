import { describe, expect, it } from 'vitest';
import { H, POCKETS, R, type Spot, W, simulate } from '../pool/physics';
import { away, cellName, describe as say, inWay, poolGrid } from '../pool/words';
import { type PoolState, HEAD_Y, botShot, poolEngine, rack, shotId } from './pool';

const seeded = (seed: number) => () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
const names = ['سعد', 'فهد'];
const btn = (id: string) => ({ op: 'button' as const, id });
const base = (balls: Spot[], more: Partial<PoolState> = {}): PoolState => ({
  seats: [0, 1], practice: false, turn: 0, phase: 'playing', balls, groups: ['solid', 'stripe'], brk: false, hand: null, no: 5, last: null, result: null, ...more,
});
/** كورة قدام الجيب والبيضاء وراها على نفس الخط */
const easy = (n: number, p: number, back = 0.35): { balls: Spot[]; angle: number } => {
  const o = POCKETS[p], cx = W / 2, cy = p < 2 ? 0.5 : p > 3 ? H - 0.5 : H / 2, d = Math.hypot(cx - o.ax, cy - o.ay);
  const ux = (cx - o.ax) / d, uy = (cy - o.ay) / d;
  const b = { n, x: o.ax + ux * 0.2, y: o.ay + uy * 0.2 };
  return { balls: [{ n: 0, x: b.x + ux * back, y: b.y + uy * back }, b], angle: (Math.atan2(-uy, -ux) * 180) / Math.PI };
};
const go = (s: PoolState, id: string) => poolEngine.apply(s, s.seats[s.turn], btn(id), seeded(1), names).state;

describe('البلياردو', () => {
  it('كل جيب ياخذ الكورة المستقيمة', () => {
    for (let p = 0; p < 6; p++) {
      const e = easy(3, p);
      expect(simulate(e.balls, { angle: e.angle, power: 35, sx: 0, sy: -0.5 }).potted.map((x) => [x.n, x.p])).toEqual([[3, p]]);
    }
  });
  it('الفيزياء: وقف ومتابعة ورجوع، والدوران الجانبي يغيّر الارتداد', () => {
    const c = { n: 0, x: W / 2, y: 1.9 }, o = { n: 1, x: W / 2, y: 1.5 };
    const y = (sy: number) => simulate([c, o], { angle: 270, power: 42, sx: 0, sy }).path.find((q) => q.n === 0)!.pts;
    const at = (pts: number[], t: number) => { for (let i = 3; i < pts.length; i += 3) if (pts[i] >= t) return pts[i + 2]; return pts[pts.length - 1]; };
    expect(at(y(0.9), 0.8)).toBeLessThan(at(y(-0.9), 0.8));
    const r = (sx: number) => simulate([c], { angle: 270, power: 42, sx, sy: 0 }).balls[0].x;
    expect(r(1)).toBeGreaterThan(W / 2 + 0.1);
    expect(r(-1)).toBeLessThan(W / 2 - 0.1);
  });
  it('ما تتداخل الكور ولا تطلع من الطاولة', () => {
    for (let k = 0; k < 15; k++) {
      const r = simulate(rack(seeded(k + 1)), { angle: 270 + (k - 7) * 0.3, power: 100, sx: 0, sy: 0 });
      for (const a of r.balls) {
        expect(a.x).toBeGreaterThan(-0.02); expect(a.x).toBeLessThan(W + 0.02);
        for (const b of r.balls) if (a.n < b.n) expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThan(2 * R - 0.001);
      }
      expect(JSON.stringify(r).length).toBeLessThan(16000);
    }
  });
  it('الدخول يخليك تكمل، والأنواع تتحدد بأول كورة', () => {
    const e = easy(11, 0);
    const s = go(base([...e.balls, { n: 2, x: 0.9, y: 2 }, { n: 8, x: 0.3, y: 2 }], { groups: [null, null] }), shotId(e.angle, 35, 0, -0.5));
    expect(s.groups).toEqual(['stripe', 'solid']);
    expect(s.turn).toBe(0);
    expect(s.hand).toBeNull();
  });
  it('الفاول: كورة الخصم أول، وما لمس شي، والبيضاء دخلت', () => {
    const e = easy(11, 0);
    const wrong = go(base([...e.balls, { n: 2, x: 0.9, y: 2 }]), shotId(e.angle, 35, 0, -0.5));
    expect(wrong.last!.foul).toContain('الكورة 11');
    expect(wrong.last!.foulAt).toBeGreaterThan(0);
    expect(wrong.last!.foulAt).toBeLessThan(wrong.last!.dur);
    expect([wrong.turn, wrong.hand]).toEqual([1, 'any']);
    const miss = go(base([{ n: 0, x: 0.3, y: 2 }, { n: 2, x: 0.9, y: 0.5 }]), shotId(90, 10));
    expect(miss.last!.foul).toContain('ما لمست');
    expect(miss.last!.foulAt).toBeUndefined(); // ما يتأكد إلا لما توقف
    const f = easy(2, 0, 0.12);
    const scr = go(base([...f.balls, { n: 3, x: 0.9, y: 2 }]), shotId(f.angle, 45, 0, 1));
    expect(scr.last!.potted.map((p) => p.n)).toContain(0);
    expect([scr.turn, scr.hand]).toEqual([1, 'any']);
    expect(scr.balls.some((b) => b.n === 0)).toBe(true);
  });
  it('السوداء: لازم الجيب، والفوز في جيبها، والخسارة في غيره أو قبل وقتها', () => {
    const e = easy(8, 1);
    const s = base([...e.balls, { n: 9, x: 0.3, y: 2 }]);
    expect(() => go(s, shotId(e.angle, 35, 0, -0.5))).toThrow('حدد جيب');
    expect(go(s, shotId(e.angle, 35, 0, -0.5, 1)).result!.winner).toBe(0);
    expect(go(s, shotId(e.angle, 35, 0, -0.5, 0)).result!.winner).toBe(1);
    const early = base([...e.balls, { n: 2, x: 0.3, y: 2 }]);
    expect(go(early, shotId(e.angle, 35, 0, -0.5)).result!.winner).toBe(1);
  });
  it('الكسر الضعيف: الخصم يختار', () => {
    const { state } = poolEngine.newGame(seeded(3), [0, 1], names) as { state: PoolState };
    const s = go(state, shotId(270, 20));
    expect(s.phase).toBe('choice');
    const again = go(s, 'rebreak');
    expect([again.brk, again.turn, again.balls.length]).toEqual([true, 1 - state.turn, 16]);
    expect(go(s, 'accept').phase).toBe('playing');
  });
  it('تحريك البيضاء: وقت الكسر ورا الخط بس، وما تنحط على كورة', () => {
    const { state } = poolEngine.newGame(seeded(3), [0, 1], names) as { state: PoolState };
    expect(() => go(state, 'p:600:1000')).toThrow('ورا الخط');
    expect(go(state, `p:400:${Math.round(HEAD_Y * 1000) + 50}`).balls.find((b) => b.n === 0)!.x).toBe(0.4);
    const s = base([{ n: 0, x: 0.3, y: 2 }, { n: 2, x: 0.9, y: 0.5 }], { hand: 'any' });
    expect(() => go(s, 'p:900:510')).toThrow('مو فاضي');
    expect(() => go({ ...s, hand: null }, 'p:500:500')).toThrow('مو بيدك');
  });
  it('التدريب: لحالك، بدون فاول، ورجوع قبل الضربة', () => {
    const { state } = poolEngine.newGame(seeded(3), [0], names, { practice: true }) as { state: PoolState };
    const s = go(state, shotId(270, 90));
    expect([s.turn, s.phase, s.last!.foul]).toEqual([0, 'playing', null]);
    expect(go(s, 'undo').balls).toEqual(state.balls);
    expect(go(s, 'rack').balls).toHaveLength(16);
  });
  it('الوصف: المربعات واللي في الطريق', () => {
    expect(cellName(W - 0.01, 0.01)).toBe('ألف 1');
    expect(cellName(0.01, H - 0.01)).toBe('طاء 17');
    // النص بالضبط: عمود هاء والصف 9. والتطبيق القديم يسمع مربعاته هو
    expect(cellName(W / 2, H / 2)).toBe('هاء 9');
    poolGrid(true); expect([cellName(0.01, H - 0.01), cellName(W - 0.01, 0.01)]).toEqual(['حاء 16', 'ألف 1']); poolGrid(false);
    const b = [{ n: 0, x: 0.6, y: 2 }, { n: 14, x: 0.62, y: 1.5 }, { n: 3, x: 0.6, y: 1 }, { n: 5, x: 1.1, y: 1.5 }];
    expect(inWay(b, b[2]).map((x) => x.n)).toEqual([14]);
    expect(say(b)).toContain('البيضاء في');
    // المسافة بعدد المربعات اللي يمشيها المؤشر: ألف 7 إلى ألف 10 بدون «يمين»
    expect(away({ x: 1.1399, y: 1.0301 }, { x: 1.2289, y: 1.4193 })).toBe('3 مربعات لتحت');
    expect(away({ x: 0.7, y: 1.2 }, { x: 0.58, y: 1.2 })).toBe('في نفس المربع');
  });
  it('روبوت ضد روبوت: المباراة تخلص وبسرعة', () => {
    const shots: number[] = []; let pots = 0, fouls = 0, slow = 0, n = 0;
    for (let g = 0; g < 6; g++) {
      const rng = seeded(100 + g);
      let s = poolEngine.newGame(rng, [0, 1], names).state as PoolState;
      let k = 0;
      while (s.phase !== 'over' && k++ < 200) {
        const seat = poolEngine.turn(s)!;
        const t = performance.now();
        const a = poolEngine.bot(s, seat, rng)!;
        slow = Math.max(slow, performance.now() - t);
        const no = s.no;
        s = poolEngine.apply(s, seat, a, rng, names).state;
        poolEngine.ui(s, 0, names);
        if (s.no > no) { n++; if (s.last!.foul) fouls++; if (s.last!.potted.some((p) => p.n)) pots++; }
      }
      expect(s.phase).toBe('over');
      shots.push(k);
    }
    process.stderr.write(`ضربات ${shots.join(',')} دخول ${(pots / n).toFixed(2)} فاول ${(fouls / n).toFixed(2)} أبطأ ${slow.toFixed(0)}ms\n`);
    void botShot;
  }, 60000);
});
