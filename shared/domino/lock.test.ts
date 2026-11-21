import { describe, expect, it } from 'vitest';
import { seededRng } from '../baloot/testing';
import { type DominoState, type Tile, applyDomino, canLock, locksAfter, newMatch, nextHand } from './engine';
import { dominoBotAction } from './bot';

const t = (a: number, b: number) => ({ a, b }) as Tile;
// الطاولة: الطرفين 5 و6 (خط 5-6)، وكل لاعب معه قطع نحددها
function table(players: 2 | 3 | 4, hands: Tile[][], teams = true): DominoState {
  const base = newMatch(seededRng(3), { players, target: 1000, teams });
  return {
    ...base, phase: 'playing', chooser: null, handNo: 2, turn: 0, boneyard: [], passes: 0,
    line: [{ tile: t(5, 6), seat: 1, outer: 6, side: 'first' }], hands, lockCall: null, lockClaim: null, lastChanger: 1,
  };
}
const passAll = (s: DominoState, from: number, n: number) => {
  // تنتهي الصكة أول ما يرجع الدور لصاحب القفلة المعلنة (ما يحتاج يدقّ هو)
  for (let i = 0; i < n && s.phase === 'playing'; i++) s = applyDomino(s, { type: 'pass', seat: (from + i) % s.rules.players });
  return s;
};

describe('domino قفلة', () => {
  it('correct normal lock (3 players): lowest takes the others pips in full', () => {
    // 0 يعلن ويلعب 6-5 فتصير الجهتين 5 و5، وما أحد عنده 5
    let s = table(3, [[t(6, 5), t(1, 1)], [t(2, 3)], [t(4, 4)]], false);
    expect(canLock(s, 0)).toBe(true);
    s = applyDomino(s, { type: 'lock', seat: 0, double: false });
    s = applyDomino(s, { type: 'play', seat: 0, tile: t(6, 5), side: 'right' });
    s = passAll(s, 1, 3);
    expect(s.lastHand!.kind).toBe('lock');
    // 0 معه 2، 1 معه 5، 2 معه 8: الأقل 0 ياخذ 5 + 8
    expect(s.lastHand!.points).toEqual([13, 0, 0]);
  });

  it('correct double lock: the lowest takes double even if not the locker', () => {
    let s = table(3, [[t(6, 5), t(6, 6)], [t(0, 1)], [t(4, 4)]], false);
    s = applyDomino(s, { type: 'lock', seat: 0, double: true });
    s = applyDomino(s, { type: 'play', seat: 0, tile: t(6, 5), side: 'right' });
    s = passAll(s, 1, 3);
    // الأقل 1 (مجموع 1) ياخذ (12 + 8) × 2
    expect(s.lastHand!.points).toEqual([0, 40, 0]);
  });

  it('a double on the locked number after the lock keeps it correct', () => {
    let s = table(3, [[t(6, 5), t(2, 2)], [t(5, 5), t(1, 0)], [t(4, 4)]], false);
    s = applyDomino(s, { type: 'lock', seat: 0, double: false });
    s = applyDomino(s, { type: 'play', seat: 0, tile: t(6, 5), side: 'right' });
    s = applyDomino(s, { type: 'play', seat: 1, tile: t(5, 5), side: 'right' });
    s = passAll(s, 2, 3);
    expect(s.lastHand!.kind).toBe('lock');
  });

  it('wrong lock: another player changes an end — 25 (50 for double) to every other player, hand ends at once', () => {
    let s = table(3, [[t(6, 5), t(2, 2)], [t(5, 3), t(1, 0)], [t(4, 4)]], false);
    s = applyDomino(s, { type: 'lock', seat: 0, double: true });
    s = applyDomino(s, { type: 'play', seat: 0, tile: t(6, 5), side: 'right' });
    s = applyDomino(s, { type: 'play', seat: 1, tile: t(5, 3), side: 'right' });
    expect(s.phase).not.toBe('playing');
    expect(s.lastHand!.kind).toBe('lockWrong');
    expect(s.lastHand!.points).toEqual([0, 50, 50]);
  });

  it('ghashim: blocking without pressing — 25 to every other player (3 players), no pip points', () => {
    let s = table(3, [[t(6, 5), t(6, 6)], [t(0, 1)], [t(4, 4)]], false);
    s = applyDomino(s, { type: 'play', seat: 0, tile: t(6, 5), side: 'right' });
    s = passAll(s, 1, 3);
    expect(s.lastHand!.kind).toBe('ghashim');
    expect(s.lastHand!.points).toEqual([0, 25, 25]);
  });

  it('teams: ghashim and wrong lock give the penalty to the other team', () => {
    let s = table(4, [[t(6, 5), t(6, 6)], [t(0, 1)], [t(4, 4)], [t(2, 3)]]);
    s = applyDomino(s, { type: 'play', seat: 0, tile: t(6, 5), side: 'right' });
    s = passAll(s, 1, 4);
    expect(s.lastHand!.points).toEqual([0, 25]);
    let w = table(4, [[t(6, 5), t(6, 6)], [t(5, 1), t(3, 3)], [t(4, 4)], [t(2, 3)]]);
    w = applyDomino(w, { type: 'lock', seat: 0, double: false });
    w = applyDomino(w, { type: 'play', seat: 0, tile: t(6, 5), side: 'right' });
    w = applyDomino(w, { type: 'play', seat: 1, tile: t(5, 1), side: 'right' });
    expect(w.lastHand!.kind).toBe('lockWrong');
    expect(w.lastHand!.points).toEqual([0, 25]);
  });

  it('playing your last tile is going out (domino), even if it blocks the game', () => {
    // آخر حجر معه يخلي الطرفين نفس الرقم وما أحد يقدر يلعب: وصول، مو قفلة ولا غشيم
    let s = table(2, [[t(6, 5)], [t(0, 2), t(1, 1)]], false);
    expect(canLock(s, 0)).toBe(false);
    s = applyDomino(s, { type: 'play', seat: 0, tile: t(6, 5), side: 'right' });
    expect(s.lastHand!.kind).toBe('domino');
    // وصول بعد قفلة معلنة من غيره: برضو وصول
    let w = table(4, [[t(6, 5), t(6, 6)], [t(5, 1)], [t(4, 4)], [t(2, 3)]]);
    w = applyDomino(w, { type: 'lock', seat: 0, double: false });
    w = applyDomino(w, { type: 'play', seat: 0, tile: t(6, 5), side: 'right' });
    w = applyDomino(w, { type: 'play', seat: 1, tile: t(5, 1), side: 'right' });
    expect(w.lastHand!.kind).toBe('domino');
  });

  it('two tiles: one makes both ends the same, the other goes out — going out unless you pressed lock', () => {
    // بدون قفلة: يلعب 6-5 (الطرفين 5 و5)، البقية يدقّون، ويرجع له يلعب 5-2 = وصول
    let s = table(4, [[t(6, 5), t(5, 2)], [t(0, 1)], [t(4, 4)], [t(2, 3)]]);
    s = applyDomino(s, { type: 'play', seat: 0, tile: t(6, 5), side: 'right' });
    s = passAll(s, 1, 3);
    expect(s.turn).toBe(0);
    s = applyDomino(s, { type: 'play', seat: 0, tile: t(5, 2), side: 'right' });
    expect(s.lastHand!.kind).toBe('domino');
    // ضغط «قفلة» قبل ما يلعب 6-5: البقية يدقّون، ولما يرجع له الدور تنتهي الصكة قفلة صحيحة
    let w = table(4, [[t(6, 5), t(5, 2)], [t(0, 1)], [t(4, 4)], [t(2, 3)]]);
    w = applyDomino(w, { type: 'lock', seat: 0, double: false });
    w = applyDomino(w, { type: 'play', seat: 0, tile: t(6, 5), side: 'right' });
    w = passAll(w, 1, 3);
    expect(w.lastHand!.kind).toBe('lock');
  });

  it('two tiles: one makes both ends 3, the other is 3-3 — lock only if pressed before, otherwise going out', () => {
    // الخط 3-6 (البابين 3 و6): 0 يلعب 6-3 على اليمين فيصير البابين 3 و3، ومعه 3-3
    const base = (hands: Tile[][]) => ({ ...table(4, hands), line: [{ tile: t(3, 6), seat: 1, outer: 6, side: 'first' as const }] });
    // ما ضغط قفلة: يلعب 6-3 (البابين 3)، البقية يدقّون، وبعدها ما يقدر يعلن قفلة، يلعب 3-3 = وصول
    let s = base([[t(6, 3), t(3, 3)], [t(0, 1)], [t(4, 4)], [t(2, 2)]]);
    s = applyDomino(s, { type: 'play', seat: 0, tile: t(6, 3), side: 'right' });
    s = passAll(s, 1, 3);
    expect(s.turn).toBe(0);
    expect(canLock(s, 0)).toBe(false);
    expect(() => applyDomino(s, { type: 'lock', seat: 0, double: false })).toThrow();
    s = applyDomino(s, { type: 'play', seat: 0, tile: t(3, 3), side: 'right' });
    expect(s.lastHand!.kind).toBe('domino');
    // ضغط قفلة قبل 6-3: ترجع له والصكة قفلة صحيحة
    let w = base([[t(6, 3), t(3, 3)], [t(0, 1)], [t(4, 4)], [t(2, 2)]]);
    w = applyDomino(w, { type: 'lock', seat: 0, double: false });
    w = applyDomino(w, { type: 'play', seat: 0, tile: t(6, 3), side: 'right' });
    w = passAll(w, 1, 3);
    expect(w.lastHand!.kind).toBe('lock');
  });

  it('bot only calls a lock when nobody at all can change the ends (not just the next player)', () => {
    // 0 يلعب 6-5 فيصير البابين 5 و5: اللي بعده (1) ما عنده شي، بس 2 عنده 5-3 = مو قفلة
    const s = table(4, [[t(6, 5), t(1, 1)], [t(0, 0)], [t(5, 3)], [t(2, 2)]]);
    expect(locksAfter(s, 0, t(6, 5), 'right')).toBe(false);
    // لو أعلن الروبوت قفلة، الحركة اللي بعدها لازم تكون قفلة حقيقية
    if (dominoBotAction(s, 0)?.type === 'lock') {
      const after = applyDomino(s, { type: 'lock', seat: 0, double: false });
      const mv = dominoBotAction(after, 0);
      expect(mv?.type).toBe('play');
      if (mv?.type === 'play') expect(locksAfter(s, 0, mv.tile, mv.side)).toBe(true);
    }
    // ما أحد عنده 5: قفلة حقيقية
    const r = table(4, [[t(6, 5), t(1, 1)], [t(0, 0)], [t(4, 3)], [t(2, 2)]]);
    expect(locksAfter(r, 0, t(6, 5), 'right')).toBe(true);
  });

  it('tie for the lowest after a correct lock: nobody scores', () => {
    let s = table(2, [[t(6, 5), t(1, 1)], [t(0, 2)]], false);
    s = applyDomino(s, { type: 'lock', seat: 0, double: false });
    s = applyDomino(s, { type: 'play', seat: 0, tile: t(6, 5), side: 'right' });
    s = passAll(s, 1, 2);
    expect(s.lastHand!.kind).toBe('lock');
    expect(s.lastHand!.points).toEqual([0, 0]);
  });

  it('the lock cannot be cancelled or called twice, only on your turn', () => {
    let s = table(3, [[t(6, 5), t(1, 1)], [t(2, 3)], [t(4, 4)]], false);
    expect(() => applyDomino(s, { type: 'lock', seat: 1, double: false })).toThrow();
    s = applyDomino(s, { type: 'lock', seat: 0, double: false });
    expect(() => applyDomino(s, { type: 'lock', seat: 0, double: true })).toThrow();
  });

  it('after any lock the next hand starts with the double-six holder (teams: he chooses)', () => {
    let s = table(4, [[t(6, 5), t(6, 6)], [t(0, 1)], [t(4, 4)], [t(2, 3)]]);
    s = applyDomino(s, { type: 'play', seat: 0, tile: t(6, 5), side: 'right' });
    s = passAll(s, 1, 4);
    const n = nextHand(s, seededRng(9));
    const holder = n.hands.findIndex((h) => h.some((x) => x.a === 6 && x.b === 6));
    expect(n.phase).toBe('chooseStarter');
    expect(n.chooser).toBe(holder);
  });

  it('a player on an old app (no lock button) is not charged ghashim: plain blocked scoring instead', () => {
    let s = { ...table(3, [[t(6, 5), t(6, 6)], [t(0, 1)], [t(4, 4)]], false), noLockSeats: [0] };
    s = applyDomino(s, { type: 'play', seat: 0, tile: t(6, 5), side: 'right' });
    s = passAll(s, 1, 3);
    expect(s.lastHand!.kind).toBe('blocked');
  });

  it('the bot announces the lock before a blocking move (never ghashim)', () => {
    const s = table(3, [[t(6, 5), t(1, 1)], [t(2, 3)], [t(4, 4)]], false);
    expect(dominoBotAction(s, 0)).toEqual({ type: 'lock', seat: 0, double: false });
  });
});
