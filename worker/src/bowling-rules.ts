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


/** كود الغرفة: 5 حروف وأرقام بدون المتشابهة (O و0 و I و1 و L) */
export function roomCode(): string {
  const abc = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  const b = crypto.getRandomValues(new Uint8Array(5));
  return Array.from(b, (x) => abc[x % abc.length]).join('');
}
export const ROOM_CODE = /^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{5}$/;
