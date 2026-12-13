/** قوانين أدوار البولينج (بدون Cloudflare: تنختبر لحالها) */

export const FULL = 0x3ff;

export interface Card { frame: number; ball: number; standing: number; tenthStrike: boolean; done: boolean }
/** يطبّق نتيجة رمية على بطاقة اللاعب (قوانين البولينج، والإطار العاشر فيه رمية ثالثة بعد السترايك أو السبير) */
export function applyResult(c: Card, standingAfter: number): { frameOver: boolean } {
  const after = standingAfter & c.standing & FULL;
  if (c.frame < 9) {
    if (c.ball === 0 && after === 0) { c.frame++; c.ball = 0; c.standing = FULL; return { frameOver: true }; }
    if (c.ball === 0) { c.ball = 1; c.standing = after; return { frameOver: false }; }
    c.frame++; c.ball = 0; c.standing = FULL; return { frameOver: true };
  }
  // الإطار العاشر
  if (c.ball === 0) {
    c.tenthStrike = after === 0;
    c.ball = 1; c.standing = after === 0 ? FULL : after;
    return { frameOver: false };
  }
  if (c.ball === 1) {
    if (c.tenthStrike || after === 0) { c.ball = 2; c.standing = after === 0 ? FULL : after; return { frameOver: false }; }
    c.done = true; return { frameOver: true };
  }
  c.done = true; return { frameOver: true };
}

export function newCard(): Card { return { frame: 0, ball: 0, standing: FULL, tenthStrike: false, done: false }; }

/** اللاعب اللي بعده (يتخطى اللي خلص) أو -1 لو كلهم خلصوا */
export function nextTurn(cards: Card[], from: number): number {
  for (let i = 1; i <= cards.length; i++) {
    const p = (from + i) % cards.length;
    if (!cards[p].done) return p;
  }
  return -1;
}


const pins = (m: number) => { let n = 0; for (let x = m & FULL; x; x &= x - 1) n++; return n; };
/** كم دبوس طاح في رمية (من الواقفة قبلها وبعدها) */
export function knocked(before: number, after: number): number { return pins(before) - pins(after & before); }

/** مجموع البولينج من الدبابيس اللي طاحت في كل رمية (السترايك والسبير ياخذون رميات بعدها) */
export function bowlingTotal(rolls: number[]): number {
  let total = 0;
  let i = 0;
  for (let frame = 0; frame < 10 && i < rolls.length; frame++) {
    const a = rolls[i] ?? 0, b = rolls[i + 1] ?? 0, c = rolls[i + 2] ?? 0;
    if (a === 10) { total += 10 + b + c; i += 1; }
    else if (a + b === 10) { total += 10 + c; i += 2; }
    else { total += a + b; i += 2; }
  }
  return total;
}
