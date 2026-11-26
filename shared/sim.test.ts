import { describe, expect, it } from 'vitest';
import { SIM_DEFAULT, SIM_GAMES, cleanSimConfig, simState } from './sim';

const ON = { ...SIM_DEFAULT, on: true };
const MIN = 60_000;
const T0 = Date.UTC(2026, 10, 26, 0, 0);

describe('نشاط المجلس (المحاكاة)', () => {
  it('مطفية: ما يطلع شي', () => {
    expect(simState(SIM_DEFAULT, T0)).toEqual({ players: [], tables: [] });
  });

  it('على مدار يوم كامل: العدد والطاولات داخل الحدود، وما يتكرر اسم ولا صورة', () => {
    const counts: number[] = [];
    const kinds = new Set<string>();
    for (let t = T0; t < T0 + 86_400_000; t += 7 * MIN) {
      const s = simState(ON, t);
      counts.push(s.players.length);
      expect(s.players.length).toBeGreaterThanOrEqual(ON.minPlayers - 1);
      expect(s.players.length).toBeLessThanOrEqual(ON.maxPlayers);
      expect(s.tables.length).toBeLessThanOrEqual(ON.maxTables);
      expect(new Set(s.players.map((p) => p.name)).size).toBe(s.players.length);
      expect(new Set(s.players.map((p) => `${p.avatar}|${p.tone}`)).size).toBe(s.players.length);
      for (const tb of s.tables) {
        kinds.add(tb.kind);
        expect(tb.id.startsWith('sim-')).toBe(true);
        expect(tb.people).toBeGreaterThanOrEqual(1);
        expect(tb.people).toBeLessThanOrEqual(6);
        expect(tb.members[0].name).toBe(tb.ownerName);
        expect(['playing', 'waiting']).toContain(tb.status);
      }
      // كل جالس على طاولة يطلع في القائمة مرة وحدة مع لعبته
      const seated = s.tables.flatMap((tb) => tb.members.map((m) => m.name));
      expect(s.players.filter((p) => p.tableId).map((p) => p.name).sort()).toEqual([...seated].sort());
    }
    // يتغير خلال اليوم (مو رقم ثابت)، ويغطي الألعاب
    expect(Math.max(...counts) - Math.min(...counts)).toBeGreaterThan(10);
    expect(kinds.size).toBe(SIM_GAMES.length);
  });

  it('أغلب اليوم فيه ١٠ طاولات أو أكثر', () => {
    let ok = 0, n = 0;
    for (let t = T0; t < T0 + 86_400_000; t += 11 * MIN, n++) if (simState(ON, t).tables.length >= 10) ok++;
    expect(ok / n).toBeGreaterThan(0.8);
  });

  it('نفس الوقت = نفس النتيجة (تكمل بعد إعادة تشغيل الخادم)، والتغيير تدريجي', () => {
    expect(simState(ON, T0 + 123_456)).toEqual(simState(ON, T0 + 123_456));
    const a = simState(ON, T0), b = simState(ON, T0 + MIN);
    const same = a.tables.filter((x) => b.tables.some((y) => y.id === x.id && y.ownerName === x.ownerName)).length;
    expect(same).toBeGreaterThanOrEqual(a.tables.length - 3);
  });

  it('الألعاب المختارة بس', () => {
    const s = simState({ ...ON, games: ['baloot', 'domino'] }, T0);
    expect(s.tables.every((tb) => tb.kind === 'baloot' || tb.kind === 'domino')).toBe(true);
  });

  it('تصحيح الإعدادات', () => {
    const c = cleanSimConfig({ minPlayers: 200, maxPlayers: 80, minTables: -3, maxTables: 99, games: ['baloot', 'x'], everyMin: 0 });
    expect(c).toMatchObject({ minPlayers: 80, maxPlayers: 80, minTables: 0, maxTables: 40, games: ['baloot'], everyMin: 2 });
    expect(cleanSimConfig({ games: [] }).games).toEqual(SIM_GAMES);
  });

  it('إعادة الضبط (بذرة جديدة) تغيّر الأسماء', () => {
    const a = simState(ON, T0).players.map((p) => p.name).join();
    const b = simState({ ...ON, seed: 99 }, T0).players.map((p) => p.name).join();
    expect(a).not.toBe(b);
  });
});
