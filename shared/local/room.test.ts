import { describe, expect, it } from 'vitest';
import { seededRng } from '../baloot/testing';
import { type GameKind, VARIANTS } from '../games';
import { allowedPlayers, hasGame, seatCount } from '../table';
import { otherActive } from '../games';
import { LocalRoom } from './room';

/** طاولة بدون نت كاملة: اللاعب يطلع من مقعده والروبوتات تلعب لين تخلص المباراة */
function play(kind: GameKind, variant = 'classic', seats = 4, maxTicks = 30000) {
  let now = 1_000_000;
  const room = new LocalRoom({ uid: 'me', username: 'أنا' }, kind, variant as never, { now: () => now, rng: seededRng(7) });
  room.sync();
  const m = (o: object) => room.message(JSON.stringify(o));
  for (let i = 1; i < seats; i++) m({ type: 'replace', seat: i, uid: 'bot' });
  m({ type: 'replace', seat: 0, uid: 'bot' });
  m({ type: 'start' });
  const errs = room.drain().filter((x) => x.includes('"error"'));
  expect(errs, kind).toEqual([]);
  expect(hasGame(room.t), kind).toBe(true);
  let ticks = 0;
  let ended = false;
  while (ticks < maxTicks) {
    const at = room.nextAt();
    if (at === null) { ended = true; break; }
    now = Math.max(now, at);
    room.tick();
    room.drain();
    ticks++;
  }
  return { room, ended, ticks };
}

describe('الطاولة بدون نت', () => {
  for (const [kind, seats] of [['baloot', 4], ['domino', 4], ['ludo', 4], ['jackaroo', 4], ['tarneeb', 4], ['trix', 4], ['konkan', 4], ['shayeb', 4],
    ['chess', 2], ['lono', 4], ['n99', 4], ['farkle', 3], ['scopa', 2], ['pool', 2]] as const) {
    it(`${kind}: الروبوتات تكمل المباراة`, () => {
      const r = play(kind, 'classic', seats);
      expect(r.ended, `${kind} ticks=${r.ticks}`).toBe(true);
      const t = r.room.t;
      const over = t.game ? t.game.phase === 'matchOver' : !otherActive(t);
      expect(over, `${kind} انتهت`).toBe(true);
    }, 30000);
  }
  // كل الأنواع (كمبلكس، فرق...) تبدأ وتمشي بدون نت
  for (const [kind, list] of Object.entries(VARIANTS)) for (const v of list) {
    if (v === 'classic') continue;
    it(`${kind} ${v}: يبدأ ويمشي`, () => {
      const room = new LocalRoom({ uid: 'me', username: 'أنا' }, kind as GameKind, v);
      const r = play(kind as GameKind, v, kind === 'pool' ? 1 : Math.max(...allowedPlayers(room.t).filter((n) => n <= seatCount(kind as GameKind))), 60);
      expect(r.room.t.variant).toBe(v);
      expect(r.ticks).toBeGreaterThan(0);
    }, 30_000); // البلياردو: حساب ضربات الروبوت يطوّل أحياناً
  }
  it('اللاعب يلعب حركة ويوصله رد', () => {
    let now = 5_000;
    const room = new LocalRoom({ uid: 'me', username: 'أنا' }, 'farkle', 'classic', { now: () => now });
    room.message(JSON.stringify({ type: 'replace', seat: 1, uid: 'bot' }));
    room.message(JSON.stringify({ type: 'start' }));
    room.drain();
    room.message(JSON.stringify({ type: 'cards', action: { op: 'button', id: 'roll' }, mid: 'a1' }));
    const out = room.drain();
    expect(out.some((x) => x.includes('"ack"'))).toBe(true);
    expect(out.some((x) => x.includes('"state"'))).toBe(true);
    now += 1;
  });

  for (const kind of ['baloot', 'domino', 'ludo', 'jackaroo', 'tarneeb', 'trix', 'konkan', 'shayeb', 'chess', 'lono', 'n99', 'farkle', 'scopa', 'pool'] as const) {
    it(`اللعب السريع بدون نت: ${kind} تبدأ على طول مع الروبوتات وبدون وقت`, () => {
      const room = new LocalRoom({ uid: 'me', username: 'أنا', pro: true }, kind, 'classic', { rng: seededRng(3), quick: true });
      expect(room.drain().filter((x) => x.includes('"error"'))).toEqual([]);
      const t = room.t;
      expect(hasGame(t)).toBe(true);
      expect(t.seats[0]).toMatchObject({ uid: 'me', isBot: false });
      expect(t.seats.filter((m) => m?.isBot)).toHaveLength(kind === 'chess' || kind === 'pool' ? 1 : 3);
      expect(t.clock ?? null).toBeNull();
      expect(t.chessClock ?? null).toBeNull();
    });
  }
});
