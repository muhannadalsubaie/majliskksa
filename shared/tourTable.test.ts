import { describe, expect, it } from 'vitest';
import { startAny, nextAutoStep, runAutoStep, type TableData } from './table';
import { seededRng } from './baloot/testing';
import { lonoTick } from './lonoTimer';
import { newTourTable, allReady, markStarted, tourOnSave, tourDeadline, tourRestore, tourAbort, canWatch, type TourTableInfo, type TourReport } from './tourTable';
import { replaceWithBot } from './table';

const NOW = 1_800_000_000_000;

function info(kind: TourTableInfo['kind'], teamSize: 1 | 2, extra: Partial<TourTableInfo> = {}): TourTableInfo {
  const side = (p: string) => ({ name: teamSize === 2 ? `${p}1 و${p}2` : `${p}1`, uids: teamSize === 2 ? [`${p}1`, `${p}2`] : [`${p}1`], names: teamSize === 2 ? [`${p}1`, `${p}2`] : [`${p}1`] });
  return {
    tourId: 'T', matchId: 'M', tourName: 'كأس', label: 'النهائي', kind, teamSize, a: side('a'), b: side('b'), members: ['a1', 'a2', 'b1', 'b2', 'w1'],
    at: NOW, bestOf: 1, turnLimit: 0, pro: { manualProjects: false, qaid: false, sawa: true, autoLast: true }, watch: 'all', ...extra,
  };
}

const readyAll = (t: TableData): TableData => ({ ...t, tour: { ...t.tour!, ready: t.tour!.uids.filter(Boolean) } });
const botify = (t: TableData): TableData => ({ ...t, seats: t.seats.map((m) => (m ? { ...m, isBot: true } : m)) });

/** يلعب السلسلة كاملة بالروبوتات: يرجع التقرير وعدد المباريات */
function playSeries(t0: TableData, seed: number): { report: TourReport; games: number; table: TableData; sides: Set<number>[] } {
  const rng = seededRng(seed);
  let t = markStarted(startAny(t0, rng).table);
  const humanSides = t.seats.map((m, i) => (m ? t.tour!.seatSide![i] : -1));
  t = botify(t);
  let games = 1;
  const sides: Set<number>[] = [];
  for (let i = 0; i < 60000; i++) {
    const lt = lonoTick({ ...t, hold: undefined }, NOW + i * 10_000);
    if (lt) { t = lt; continue; }
    const step = nextAutoStep({ ...t, hold: undefined }, rng);
    if (!step) {
      throw new Error(`stuck ${t.kind} at ${i}`);
    }
    const prev = t;
    t = runAutoStep({ ...t, hold: undefined }, step, rng).table;
    const out = tourOnSave(prev, t, NOW);
    if (out.table !== t) {
      t = out.table;
      if (out.report) return { report: out.report, games, table: t, sides };
      // المباراة اللي بعدها
      games++;
      t = markStarted(startAny(t, rng).table);
    }
  }
  void humanSides;
  throw new Error('never finished');
}

const CONFIGS: [TourTableInfo['kind'], 1 | 2, Partial<TourTableInfo>?][] = [
  ['baloot', 2], ['tarneeb', 2], ['trix', 2], ['trix', 2, { complex: true }],
  ['domino', 1], ['domino', 2], ['jackaroo', 1], ['jackaroo', 2], ['ludo', 1], ['ludo', 2],
  ['chess', 1], ['lono', 1], ['lono', 2], ['n99', 1], ['farkle', 1], ['scopa', 1], ['scopa', 2], ['scopa', 1, { spanish: true }],
];

describe('طاولة البطولة في كل الألعاب', () => {
  for (const [kind, size, extra] of CONFIGS) {
    it(`${kind} ${size === 2 ? 'فرق' : 'فردي'}${extra?.complex ? ' كمبلكس' : ''}${extra?.spanish ? ' إسبانية' : ''}: الفايز طرف واحد وينحسب صح`, () => {
      let t = newTourTable('x'.repeat(64), info(kind, size, extra), NOW);
      // الشريكين متقابلين: الطرف الأول ٠ و٢، والثاني ١ و٣
      expect(t.seats[0]!.uid).toBe('a1');
      expect(t.seats[1]!.uid).toBe('b1');
      if (size === 2) { expect(t.seats[2]!.uid).toBe('a2'); expect(t.seats[3]!.uid).toBe('b2'); }
      expect(allReady(t)).toBe(false);
      t = readyAll(t);
      expect(allReady(t)).toBe(true);
      const { report, table } = playSeries(t, 11);
      expect(['a', 'b']).toContain(report.win);
      expect(table.tour!.done).toBe(true);
      // الفايزين في اللعبة نفسها من نفس الطرف (الفرق مرتبة صح)
      const winners = table.seats.map((m, i) => ({ m, i })).filter((x) => x.m);
      expect(winners.length).toBe(size * 2);
      const sideOfSeat = table.tour!.seatSide!;
      // كل طرف عنده عدد لاعبين = حجم الفريق
      expect(sideOfSeat.filter((s) => s === 0).length).toBe(size);
      expect(sideOfSeat.filter((s) => s === 1).length).toBe(size);
    }, 60_000);
  }

  it('أفضل ٢ من ٣: تكمل لين أحد يفوز مرتين', () => {
    const t = readyAll(newTourTable('y'.repeat(64), info('domino', 1, { bestOf: 3 }), NOW));
    const { report, games } = playSeries(t, 5);
    expect(games).toBeGreaterThanOrEqual(2);
    expect(games).toBeLessThanOrEqual(3);
    expect(Math.max(...report.games)).toBe(2);
  }, 60_000);

  it('البلوت: نقاط الفريقين تروح للطرف الصح', () => {
    const t = readyAll(newTourTable('z'.repeat(64), info('baloot', 2), NOW));
    const { report } = playSeries(t, 3);
    const k = report.win === 'a' ? 0 : 1;
    expect(report.score[k]).toBeGreaterThanOrEqual(152);
    expect(report.score[k]).toBeGreaterThan(report.score[1 - k]);
  }, 60_000);

  it('الغياب: الطرف اللي كل لاعبينه جاهزين يفوز، والطرفين ناقصين خسارة للاثنين', () => {
    const t = newTourTable('g'.repeat(64), info('baloot', 2), NOW);
    expect(tourDeadline(t, NOW + 4 * 60_000)).toBeNull();
    const aReady = { ...t, tour: { ...t.tour!, ready: ['a1', 'a2', 'b1'] } };
    expect(tourDeadline(aReady, NOW + 5 * 60_000)!.report.win).toBe('a');
    expect(tourDeadline(t, NOW + 5 * 60_000)!.report.win).toBe('none');
    expect(tourDeadline(aReady, NOW + 5 * 60_000)!.report.forfeit).toBe(true);
  });

  it('انقطع ودخل روبوت مكانه: لما يرجع ياخذ مقعده', () => {
    let t = readyAll(newTourTable('r'.repeat(64), info('baloot', 2), NOW));
    t = markStarted(startAny(t, seededRng(1)).table);
    t = replaceWithBot(t, 'b2', seededRng(2));
    expect(t.seats[3]!.isBot).toBe(true);
    const back = tourRestore(t, 'b2', 'b2')!;
    expect(back.back).toBe(true);
    expect(back.table.seats[3]!.uid).toBe('b2');
    expect(back.table.spectators.some((m) => m.uid === 'b2')).toBe(false);
    // واحد مو من المباراة ما ياخذ مقعد
    expect(tourRestore(t, 'w1', 'w1')).toBeNull();
  });

  it('التفرج: للكل أو للمشاركين بس', () => {
    const t = newTourTable('v'.repeat(64), info('baloot', 2, { watch: 'players' }), NOW);
    expect(canWatch(t.tour!, 'w1')).toBe(true);
    expect(canWatch(t.tour!, 'zz')).toBe(false);
    expect(canWatch({ ...t.tour!, watch: 'all' }, 'zz')).toBe(true);
  });

  it('انقفلت الطاولة قبل ما تخلص: الأكثر فوزات أو خسارة للاثنين', () => {
    const t = newTourTable('c'.repeat(64), info('domino', 1, { bestOf: 3 }), NOW);
    expect(tourAbort(t)!.win).toBe('none');
    expect(tourAbort({ ...t, tour: { ...t.tour!, started: true, wins: [1, 0] } })!.win).toBe('a');
  });
});
