import { expect, it } from 'vitest';
import { FULL, ROOM_CODE, applyResult, newCard, nextTurn, roomCode } from './bowling-rules';

/** يلعب رميات لاعب واحد لين تخلص بطاقته ويرجع عددها */
function play(results: number[]) {
  const c = newCard();
  let n = 0;
  for (const r of results) { if (c.done) break; applyResult(c, r); n++; }
  return { c, n };
}

it('perfect game is 12 throws', () => {
  const { c, n } = play(Array(20).fill(0));
  expect(n).toBe(12); expect(c.done).toBe(true);
});

it('all gutters is 20 throws', () => {
  const { c, n } = play(Array(30).fill(FULL));
  expect(n).toBe(20); expect(c.done).toBe(true);
});

it('spare in the tenth earns a third ball', () => {
  // 9 إطارات قناة، بعدين في العاشر: 7 ثم سبير ثم رمية
  const r = Array(18).fill(FULL).concat([0b111, 0, FULL]);
  const { c, n } = play(r);
  expect(n).toBe(21); expect(c.done).toBe(true);
});

it('strike then open in the tenth keeps the leftover pins for the third ball', () => {
  const c = newCard();
  for (let i = 0; i < 18; i++) applyResult(c, FULL);
  applyResult(c, 0);            // سترايك
  applyResult(c, 0b11);         // طيّح 8
  expect(c.done).toBe(false);
  expect(c.standing).toBe(0b11);
  applyResult(c, 0b1);
  expect(c.done).toBe(true);
});

it('turns rotate per frame and skip finished players', () => {
  const cards = [newCard(), newCard(), newCard()];
  expect(nextTurn(cards, 0)).toBe(1);
  expect(nextTurn(cards, 2)).toBe(0);
  cards[0].done = true;
  expect(nextTurn(cards, 2)).toBe(1);
  cards[1].done = true; cards[2].done = true;
  expect(nextTurn(cards, 0)).toBe(-1);
});

it('a result cannot stand up pins that already fell', () => {
  const c = newCard();
  applyResult(c, 0b1111);
  applyResult(c, FULL); // يحاول يرجّع الدبابيس: ما ينقبل
  expect(c.frame).toBe(1);
});

it('room codes are 5 unambiguous characters', () => {
  for (let i = 0; i < 200; i++) expect(ROOM_CODE.test(roomCode())).toBe(true);
  expect(ROOM_CODE.test('ABC1O')).toBe(false);
});
