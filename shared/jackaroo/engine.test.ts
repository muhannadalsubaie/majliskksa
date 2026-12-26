import { describe, expect, it } from 'vitest';
import { seededRng } from '../baloot/testing';
import { jackarooBotAction } from './bot';
import {
  type Card, type JackarooState, type Marble, COMPLEX_RULES, JackarooError, applyJackaroo, fullDeck, legalMoves,
  movesForCard, mustBurn, newGame, nextPlayer, startOf, trackLen,
} from './engine';
import { boardSummary, cardName, moveAnnouncement, moveText } from './labels';

const card = (rank: Card['rank'], suit: Card['suit'] = 'S'): Card => ({ rank, suit });
const home: Marble = { zone: 'home' };
const track = (pos: number): Marble => ({ zone: 'track', pos });

/** حالة مصنوعة: أحجار محددة وورقة في يد اللاعب 0 */
function setup(marbles: Marble[][], hand: Card[], extra: Partial<JackarooState> = {}): JackarooState {
  const base = newGame(seededRng(1));
  const full = marbles.map((row) => [...row, ...Array(4 - row.length).fill(home)]);
  return { ...base, marbles: full, hands: [hand, [card('2', 'H')], [card('2', 'D')], [card('2', 'C')]], turn: 0, ...extra };
}

describe('jackaroo', () => {
  it('البداية: عند نفس اللاعب لين تخلص الـ٥٢، ثم تنتقل للي بعده', () => {
    for (const [seats, sizes] of [[[0, 1, 2, 3], [4, 4, 5]], [[0, 1, 2], [4, 4, 5, 5]], [[0, 2], [4, 4, 5, 4, 4, 5]]] as const) {
      const rng = seededRng(7);
      let s = newGame(rng, undefined, [...seats]);
      const seen: string[] = [], want: string[] = [];
      for (let round = 0; round < seats.length + 1; round++) for (const n of sizes) {
        want.push(`${seats[(seats.length * 2 - round) % seats.length]}:${n}`); // المقعد الأول، ثم اللي على يمينه
        const starter = nextPlayer(s, s.dealer);
        seen.push(`${starter}:${n === Math.max(...s.hands.map((h) => h.length)) ? n : '?'}`);
        for (const h of s.hands) expect(new Set(h.map((c) => c.rank + c.suit)).size).toBe(h.length);
        // آخر ورقة تنحرق: توزيعة جديدة
        const last = seats[0];
        s = applyJackaroo({
          ...s, turn: last, forcedBurn: last, hands: s.hands.map((_, i) => (i === last ? [card('2')] : [])),
          marbles: s.marbles.map((_, i) => [track(startOf(s.rules, i) + 3), home, home, home]),
        }, { type: 'burn', seat: last, card: card('2') }, rng);
      }
      expect(seen).toEqual(want);
    }
    expect(newGame(seededRng(3), undefined, [0, 1, 2, 3]).dealer).toBe(1);
  });
  it('uses one 52-card deck dealt 4, 4 then 5 cards', () => {
    expect(fullDeck()).toHaveLength(52);
    const s = newGame(seededRng(2));
    // 4 لكل لاعب (اللي ما عنده لعب انحرقت أوراقه تلقائياً)
    expect(s.hands.map((h) => h.length + 0).reduce((x, y) => x + y, 0) + s.pile.length).toBe(16);
    for (const i of s.autoBurned ?? []) expect(s.hands[i]).toHaveLength(0);
    expect(s.deck).toHaveLength(36);
  });

  it('a player with no legal move burns all cards automatically and is skipped', () => {
    // كل الأحجار في البيت ومعه أوراق بلا أص ولا شايب
    const s = setup([[], [], [], []], [card('5'), card('Q'), card('9')]);
    const s1 = { ...s, turn: 1, hands: [[card('5')], [card('2')], [card('7')], [card('A')]] };
    const after = applyJackaroo(s1, { type: 'burn', seat: 1, card: card('2') }, seededRng(1));
    // الدور على 0: ما عنده لعب (5 وكل أحجاره في البيت) فتنحرق ورقته ويروح الدور لـ3 (اللي على يمينه)
    expect(after.autoBurned).toEqual([0]);
    expect(after.hands[0]).toHaveLength(0);
    expect(after.turn).toBe(3);
  });

  it('no auto-burn when a marble is outside home: the player picks the card to burn', () => {
    // حجر واحد برا البيت (في آخر خانات الأمان) وما فيه لعب: ما تنحرق تلقائياً، يختار هو
    const s = setup([[{ zone: 'safe', pos: 3 }], [], [], []], [card('5'), card('Q'), card('9')]);
    const s1 = { ...s, turn: 1, hands: [[card('5')], [card('2')], [card('7')], [card('A')]] };
    const after = applyJackaroo(s1, { type: 'burn', seat: 1, card: card('2') }, seededRng(1));
    expect(after.autoBurned ?? []).toEqual([]);
    expect(after.turn).toBe(0);
    expect(mustBurn(after, 0)).toBe(true);
  });

  it('only Ace or King brings a marble out to its base', () => {
    const s = setup([[], [], [], []], [card('A'), card('5'), card('Q')]);
    expect(movesForCard(s, 0, card('A'))).toEqual([{ kind: 'out', marble: { owner: 0, index: 0 } }]);
    expect(movesForCard(s, 0, card('Q'))).toEqual([]);
    const out = applyJackaroo(s, { type: 'play', seat: 0, card: card('A'), move: { kind: 'out', marble: { owner: 0, index: 0 } } }, seededRng(3));
    expect(out.marbles[0][0]).toEqual(track(startOf(out.rules, 0)));
  });

  it('a marble on its own base cannot be passed or captured', () => {
    // حجر اللاعب 1 على قاعدته (19)، وحجرنا قبله بخانتين
    const s = setup([[track(17)], [track(19)], [], []], [card('3'), card('2')]);
    expect(movesForCard(s, 0, card('3'))).toEqual([]); // يتخطاه: ممنوع
    expect(movesForCard(s, 0, card('2'))).toEqual([]); // يقف عليه: ممنوع
  });

  it('landing on a marble sends it home, even your own: you choose which marble moves', () => {
    const s = setup([[track(5), track(8)], [track(10)], [], []], [card('5', 'H'), card('3')]);
    // 3 من 5 → 8 حجري: يرجع حجري اللي في 8 للبيت، أو أحرك اللي في 8
    const mine = movesForCard(s, 0, card('3'));
    expect(mine.map((m) => m.kind === 'forward' && m.marble.index)).toEqual([0, 1]);
    expect(moveText(mine[0], ['أ', 'ب', 'ج', 'د'], 0, 0, 1, s)).toBe('حجرك من 5 إلى 8، يتقدم 3، ويرجع حجرك اللي في 8 للبيت');
    const own = applyJackaroo(s, { type: 'play', seat: 0, card: card('3'), move: mine[0] }, seededRng(4));
    expect(own.marbles[0].slice(0, 2)).toEqual([track(8), home]);
    expect(own.lastMove!.captured).toEqual([{ owner: 0, index: 1 }]);
    const after = applyJackaroo(s, { type: 'play', seat: 0, card: card('5', 'H'), move: { kind: 'forward', marble: { owner: 0, index: 0 }, steps: 5 } }, seededRng(4));
    expect(after.marbles[1][0]).toEqual(home);
    expect(after.lastMove!.captured).toEqual([{ owner: 1, index: 0 }]);
  });

  it('enters the safe zone only by the exact count, without jumping over safe marbles', () => {
    const L = 76;
    const s = setup([[track(L - 2)], [], [], []], [card('3'), card('5'), card('6')]);
    // من خانة 74: خطوة لآخر المسار، ثم الأمان — 3 → الأمان 2، 5 → الأمان 4 (آخرها)، 6 → تتعدّاها: ممنوع
    expect(movesForCard(s, 0, card('3'))).toHaveLength(1);
    expect(movesForCard(s, 0, card('5')).filter((m) => m.kind === 'forward' && m.marble.owner === 0)).toHaveLength(1);
    expect(movesForCard(s, 0, card('6'))).toHaveLength(0);
    // حجر في الأمان 2: لا يُتخطّى
    const blocked = setup([[track(L - 2), { zone: 'safe', pos: 1 }], [], [], []], [card('6', 'H'), card('5')]);
    expect(movesForCard(blocked, 0, card('5')).filter((m) => m.kind === 'forward' && m.marble.index === 0)).toHaveLength(0);
  });

  it('seven can be split between two marbles; four moves backward; five can move an opponent', () => {
    const s = setup([[track(30), track(40)], [track(50)], [], []], [card('7'), card('4'), card('5')]);
    const sevens = movesForCard(s, 0, card('7'));
    expect(sevens.some((m) => m.kind === 'split')).toBe(true);
    expect(movesForCard(s, 0, card('4'))).toContainEqual({ kind: 'back', marble: { owner: 0, index: 0 }, steps: 4 });
    expect(movesForCard(s, 0, card('5'))).toContainEqual({ kind: 'forward', marble: { owner: 1, index: 0 }, steps: 5 });
  });

  it('jack swaps with another player marble (not one on its base); ten can make the next player burn', () => {
    const s = setup([[track(30)], [track(50), track(19)], [], []], [card('J'), card('10')]);
    const jacks = movesForCard(s, 0, card('J'));
    expect(jacks).toEqual([{ kind: 'swap', mine: { owner: 0, index: 0 }, other: { owner: 1, index: 0 } }]);
    const after = applyJackaroo(s, { type: 'play', seat: 0, card: card('10'), move: { kind: 'skipNext' } }, seededRng(5));
    expect(after.forcedBurn).toBe(3);
    expect(mustBurn(after, 3)).toBe(true);
    expect(legalMoves(after, 3)).toEqual([]);
  });

  it('burning is only allowed when nothing can be played', () => {
    const s = setup([[], [], [], []], [card('Q'), card('9')]);
    expect(mustBurn(s, 0)).toBe(true);
    const ok = setup([[], [], [], []], [card('A')]);
    expect(() => applyJackaroo(ok, { type: 'burn', seat: 0, card: card('A') }, seededRng(6))).toThrow(JackarooError);
  });

  it('a finished player moves his partner marbles', () => {
    const safe: Marble[] = [0, 1, 2, 3].map((pos) => ({ zone: 'safe', pos }));
    const s = setup([safe, [], [track(startOf(newGame(seededRng(1)).rules, 2) + 3)], []], [card('2')]);
    expect(movesForCard(s, 0, card('2'))).toEqual([{ kind: 'forward', marble: { owner: 2, index: 0 }, steps: 2 }]);
  });

  it('bots play complete games until one team brings all 8 marbles home', () => {
    for (let seed = 1; seed <= 12; seed++) {
      const rng = seededRng(seed);
      let s = newGame(rng);
      let steps = 0;
      while (s.phase === 'playing') {
        const a = jackarooBotAction(s, s.turn);
        expect(a, `seed ${seed}: stuck`).not.toBeNull();
        s = applyJackaroo(s, a!, rng);
        // لا تتكرر خانة بحجرين، والأوراق كلها محفوظة
        const occupied = s.marbles.flat().filter((m) => m.zone === 'track').map((m) => (m as { pos: number }).pos);
        expect(new Set(occupied).size).toBe(occupied.length);
        expect(s.hands.flat().length + s.deck.length + s.pile.length).toBe(52);
        if (++steps > 20000) throw new Error(`seed ${seed}: too long`);
      }
      expect(s.winnerTeam).not.toBeNull();
      const t = s.winnerTeam!;
      expect([t, t + 2].every((o) => s.marbles[o].every((m) => m.zone === 'safe'))).toBe(true);
      expect(trackLen(s.rules)).toBe(76);
    }
  });

  it('speaks moves and the board in Arabic', () => {
    const s = setup([[], [track(10)], [], []], [card('A')]);
    const names = ['أنت', 'سالم', 'فهد', 'علي'];
    const after = applyJackaroo(s, { type: 'play', seat: 0, card: card('A'), move: { kind: 'out', marble: { owner: 0, index: 0 } } }, seededRng(7));
    expect(cardName(card('K'))).toBe('شايب سبيت');
    expect(moveAnnouncement(after, names, 0)[0]).toBe('أنت لعب أكة سبيت: إنزال حجرك 1');
    expect(boardSummary(after, names, 0)).toMatch(/^أحجارك: 1 في الخانة 0، على قاعدته/);
    // رقم الخانة نفسه للجميع
    expect(boardSummary(after, names, 1)).toMatch(/أحجار أنت: 1 في الخانة 0،/);
    expect(moveAnnouncement(after, names, 0)[1]).toBe('حجرك 1 في الخانة 0، على قاعدته');
  });
});

describe('jackaroo complex', () => {
  const cx = (marbles: Marble[][], hand: Card[]) => ({ ...setup(marbles, hand), rules: COMPLEX_RULES });

  it('king runs 13 and captures every marble it passes', () => {
    // حجر للاعب 1 في الطريق (مو على قاعدته)، وحجر للاعب 2 مكان الوقوف
    const s = cx([[track(10)], [track(15)], [track(23)], []], [card('K')]);
    const runs = movesForCard(s, 0, card('K')).filter((m) => m.kind === 'kingRun');
    expect(runs).toHaveLength(1);
    const after = applyJackaroo(s, { type: 'play', seat: 0, card: card('K'), move: runs[0] }, seededRng(1));
    expect(after.marbles[0][0]).toEqual(track(23));
    expect(after.marbles[1][0]).toEqual(home);
    expect(after.marbles[2][0]).toEqual(home);
    expect(after.lastMove!.captured).toHaveLength(2);
  });

  it('king run rejects a step count the server did not offer (client cannot pick its own steps)', () => {
    const s = cx([[track(5)], [track(30)], [], [track(60)]], [card('K')]);
    const marble = { owner: 0, index: 0 };
    for (const steps of [71, 30, 14, 0, -3]) {
      expect(() => applyJackaroo(s, { type: 'play', seat: 0, card: card('K'), move: { kind: 'kingRun', marble, steps } }, seededRng(1)))
        .toThrow(JackarooError);
    }
    const after = applyJackaroo(s, { type: 'play', seat: 0, card: card('K'), move: { kind: 'kingRun', marble, steps: 13 } }, seededRng(1));
    expect(after.marbles[0][0]).toEqual(track(18));
    expect(after.marbles[1][0]).toEqual(track(30));
    expect(after.marbles[3][0]).toEqual(track(60));
  });

  it('extra fields the client adds to a move are ignored (the server-generated move is executed and recorded)', () => {
    const s = cx([[track(30)], [], [], []], [card('Q', 'D')]);
    const sneaky = { kind: 'forward', marble: { owner: 0, index: 0 }, steps: 12, extra: 'x' } as unknown as Parameters<typeof applyJackaroo>[1] extends { move: infer M } ? M : never;
    const after = applyJackaroo(s, { type: 'play', seat: 0, card: card('Q', 'D'), move: sneaky }, seededRng(1));
    expect(after.lastMove!.move).toEqual({ kind: 'forward', marble: { owner: 0, index: 0 }, steps: 12 });
  });

  it('king captures your own marbles on the way too, but not one still on its base', () => {
    const s = cx([[track(10), track(15), track(23)], [], [], []], [card('K')]);
    const run = movesForCard(s, 0, card('K')).find((m) => m.kind === 'kingRun' && m.marble.index === 0)!;
    const after = applyJackaroo(s, { type: 'play', seat: 0, card: card('K'), move: run }, seededRng(1));
    expect(after.marbles[0].slice(0, 3)).toEqual([track(23), home, home]);
    // حجري على قاعدتي (0) في الطريق: محمي حتى مني
    const kept = cx([[track(70), track(0)], [], [], []], [card('K')]);
    expect(movesForCard(kept, 0, card('K')).some((m) => m.kind === 'kingRun' && m.marble.index === 0)).toBe(false);
  });

  it('king cannot jump over or land on a marble just entered on its base', () => {
    // حجر اللاعب 1 على قاعدته (19) في الطريق: الشايب ما يتخطاه
    const s = cx([[track(10)], [track(19)], [], []], [card('K')]);
    expect(movesForCard(s, 0, card('K')).filter((m) => m.kind === 'kingRun')).toHaveLength(0);
  });

  it('red jack moves 11, black jack swaps', () => {
    const s = cx([[track(30)], [track(50)], [], []], [card('J', 'H'), card('J', 'S')]);
    expect(movesForCard(s, 0, card('J', 'H'))).toEqual([{ kind: 'forward', marble: { owner: 0, index: 0 }, steps: 11 }]);
    expect(movesForCard(s, 0, card('J', 'S'))).toEqual([{ kind: 'swap', mine: { owner: 0, index: 0 }, other: { owner: 1, index: 0 } }]);
  });

  it('red queen moves 12; black queen makes the next player burn the card you pick (he keeps his turn)', () => {
    const s = cx([[track(30)], [], [], []], [card('Q', 'D'), card('Q', 'C')]);
    expect(movesForCard(s, 0, card('Q', 'D'))).toEqual([{ kind: 'forward', marble: { owner: 0, index: 0 }, steps: 12 }]);
    const picks = movesForCard(s, 0, card('Q', 'C'));
    expect(picks).toEqual([{ kind: 'discardNext', index: 0 }]);
    const after = applyJackaroo(s, { type: 'play', seat: 0, card: card('Q', 'C'), move: picks[0] }, seededRng(2));
    expect(after.hands[3]).toHaveLength(0);
    expect(after.lastMove!.discarded).toEqual(card('2', 'C'));
  });

  it('bots finish complete complex games', () => {
    for (let seed = 1; seed <= 10; seed++) {
      const rng = seededRng(seed * 7);
      let s = newGame(rng, COMPLEX_RULES);
      let steps = 0;
      while (s.phase === 'playing') {
        const a = jackarooBotAction(s, s.turn);
        expect(a, `seed ${seed}: stuck`).not.toBeNull();
        s = applyJackaroo(s, a!, rng);
        expect(s.hands.flat().length + s.deck.length + s.pile.length).toBe(52);
        if (++steps > 20000) throw new Error('too long');
      }
      expect(s.winnerTeam).not.toBeNull();
    }
  });
});

describe('five', () => {
  it('moves your own marble off its base, never another player marble still on its base', () => {
    const s0 = newGame(seededRng(3));
    const L = trackLen(s0.rules);
    const five = { rank: '5' as const, suit: 'S' as const };
    // أحجاري وأحجار سالم توها نازلة على القاعدة
    let s = { ...s0, turn: 0, forcedBurn: null, hands: s0.hands.map((h, i) => (i === 0 ? [five] : h)) };
    s = { ...s, marbles: s.marbles.map((row, o) => (o === 0 || o === 1 ? row.map((m, i) => (i === 0 ? { zone: 'track' as const, pos: startOf(s.rules, o) } : m)) : row)) };
    expect(movesForCard(s, 0, five)).toEqual([{ kind: 'forward', marble: { owner: 0, index: 0 }, steps: 5 }]);
    expect(mustBurn(s, 0)).toBe(false);
    const after = applyJackaroo(s, { type: 'play', seat: 0, card: five, move: movesForCard(s, 0, five)[0] }, seededRng(2));
    expect(after.marbles[0][0]).toEqual({ zone: 'track', pos: (startOf(s.rules, 0) + 5) % L });
    // حجري في البيت، وما على اللوحة إلا حجر سالم على قاعدته: ما فيه حركة
    const home = { ...s, marbles: s.marbles.map((row, o) => (o === 0 ? row.map(() => ({ zone: 'home' as const, pos: 0 })) : row)) };
    expect(movesForCard(home, 0, five)).toEqual([]);
    expect(mustBurn(home, 0)).toBe(true);
    s = home;
    // يوسف (مقعد 2) عنده حجر تحرك عن قاعدته: الخمسة تمشيه
    s = { ...s, marbles: s.marbles.map((row, o) => (o === 2 ? row.map((m, i) => (i === 0 ? { zone: 'track' as const, pos: (startOf(s.rules, 2) + 3) % L } : m)) : row)) };
    const moves = movesForCard(s, 0, five);
    expect(moves.length).toBeGreaterThan(0);
    expect(moves.every((m) => m.kind === 'forward' && m.marble.owner === 2)).toBe(true);
  });
});

describe('الخمسة على حجر غيرك', () => {
  // حجر المقعد 1 قبل منطقة أمانه بثلاث خانات (قاعدته 19، وآخر خانة قبل الأمان 18)
  const near = (s: JackarooState) => (startOf(s.rules, 1) - 3 + trackLen(s.rules)) % trackLen(s.rules);

  it('ما يدخل منطقة أمان صاحبه: يكمل على المسار ويلف لفة ثانية', () => {
    const base = newGame(seededRng(1));
    const s = setup([[track(40)], [track(near(base))], [], []], [card('5')]);
    const move = movesForCard(s, 0, card('5')).find((m) => m.kind === 'forward' && m.marble.owner === 1)!;
    expect(move).toBeDefined();
    const after = applyJackaroo(s, { type: 'play', seat: 0, card: card('5'), move }, seededRng(2));
    expect(after.marbles[1][0]).toEqual(track((near(base) + 5) % trackLen(base.rules)));
  });

  it('صاحب الحجر نفسه بالخمسة يدخل منطقة أمانه عادي', () => {
    const base = newGame(seededRng(1));
    const s = setup([[], [track(near(base))], [], []], [card('5')], { turn: 1, hands: [[card('2', 'H')], [card('5')], [card('2', 'D')], [card('2', 'C')]] });
    const move = movesForCard(s, 1, card('5')).find((m) => m.kind === 'forward' && m.marble.owner === 1)!;
    const after = applyJackaroo(s, { type: 'play', seat: 1, card: card('5'), move }, seededRng(2));
    expect(after.marbles[1][0]).toEqual({ zone: 'safe', pos: 2 });
  });

  it('الحجر اللي داخل منطقة الأمان ما يحركه غير صاحبه', () => {
    const s = setup([[track(40)], [{ zone: 'safe', pos: 0 }], [], []], [card('5')]);
    expect(movesForCard(s, 0, card('5')).some((m) => m.kind === 'forward' && m.marble.owner === 1)).toBe(false);
  });
});
