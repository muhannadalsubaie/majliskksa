import { type Card, type GameMode, type Rank, type Seat, type Suit, type Team, nextSeat, teamOf } from './cards';

export type ProjectKind = 'sira' | 'fifty' | 'hundred' | 'hundredFifty' | 'fourHundred';

export const PROJECT_ABNAT: Record<ProjectKind, number> = {
  sira: 20,
  fifty: 50,
  hundred: 100,
  hundredFifty: 150, // لم يعد يُستخدم (الأربعة أولاد صارت مية) — باقٍ لصكات قديمة محفوظة فقط
  fourHundred: 400, // أربع إكك في الصن (وفي الحكم مية)
};

export const PROJECT_NAMES: Record<ProjectKind, string> = {
  sira: 'سرا', fifty: 'خمسين', hundred: 'مية', hundredFifty: 'مية وخمسين', fourHundred: 'أربعمية',
};

export const BALOOT_ABNAT = 10;

export interface Project {
  kind: ProjectKind;
  cards: Card[];
  /** أعلى ورقة في المشروع (للمفاضلة بين مشروعين متساويين) */
  topRank: Rank;
}

// ترتيب التسلسل الطبيعي للمشاريع (بغض النظر عن الحكم)
const SEQ_ORDER: Rank[] = ['A', 'K', 'Q', 'J', '10', '9', '8', '7'];
const seqIndex = (r: Rank) => SEQ_ORDER.indexOf(r);

const SEQ_KIND: Record<number, ProjectKind> = { 3: 'sira', 4: 'fifty', 5: 'hundred' };

function candidates(hand: Card[], mode: GameMode): Project[] {
  const out: Project[] = [];
  const suits = [...new Set(hand.map((c) => c.suit))] as Suit[];
  for (const suit of suits) {
    const idx = hand.filter((c) => c.suit === suit).map((c) => seqIndex(c.rank)).sort((a, b) => a - b);
    // كل تسلسل فرعي بطول 3 أو 4 أو 5 داخل سلاسل متتالية
    for (let start = 0; start < idx.length; start++) {
      let end = start;
      while (end + 1 < idx.length && idx[end + 1] === idx[end] + 1) end++;
      for (let len = 3; len <= 5; len++) {
        for (let i = start; i + len - 1 <= end; i++) {
          const ranks = idx.slice(i, i + len).map((n) => SEQ_ORDER[n]);
          out.push({ kind: SEQ_KIND[len], cards: ranks.map((rank) => ({ suit, rank })), topRank: ranks[0] });
        }
      }
      start = end;
    }
  }
  const byRank = new Map<Rank, Card[]>();
  for (const c of hand) byRank.set(c.rank, [...(byRank.get(c.rank) ?? []), c]);
  for (const [rank, cards] of byRank) {
    if (cards.length !== 4) continue;
    let kind: ProjectKind | null = null;
    // أربع إكك: أربعمية في الصن، ومية في الحكم
    if (rank === 'A') kind = mode === 'sun' ? 'fourHundred' : 'hundred';
    // أربعة أولاد أو شياب أو بنات أو عشرات: مية (في الحكم والصن)
    else if (rank === 'J' || rank === 'K' || rank === 'Q' || rank === '10') kind = 'hundred';
    if (kind) out.push({ kind, cards, topRank: rank });
  }
  return out;
}

const cardKey = (c: Card) => `${c.rank}${c.suit}`;

/** أفضل مجموعة مشاريع غير متداخلة في يد اللاعب (أعلى مجموع أبناط). */
export function findProjects(hand: Card[], mode: GameMode): Project[] {
  const cands = candidates(hand, mode);
  let best: Project[] = [];
  let bestValue = 0;
  const search = (from: number, used: Set<string>, chosen: Project[], value: number) => {
    if (value > bestValue) { bestValue = value; best = [...chosen]; }
    for (let i = from; i < cands.length; i++) {
      const keys = cands[i].cards.map(cardKey);
      if (keys.some((k) => used.has(k))) continue;
      keys.forEach((k) => used.add(k));
      chosen.push(cands[i]);
      search(i + 1, used, chosen, value + PROJECT_ABNAT[cands[i].kind]);
      chosen.pop();
      keys.forEach((k) => used.delete(k));
    }
  };
  search(0, new Set(), [], 0);
  return best;
}

/**
 * أبناط المشروع حسب نوع اللعب: الصن يضاعف السرا والخمسين والمية
 * (سرا 4 نقاط، خمسين 10، مية 20)، والأربعمية 40 كما هي. في الحكم: سرا 2، خمسين 5، مية 10.
 */
export function projectValue(kind: ProjectKind, mode: GameMode = 'hokm'): number {
  const doubled = mode === 'sun' && (kind === 'sira' || kind === 'fifty' || kind === 'hundred');
  return PROJECT_ABNAT[kind] * (doubled ? 2 : 1);
}

export function projectsAbnat(projects: Project[], mode: GameMode = 'hokm'): number {
  return projects.reduce((s, p) => s + projectValue(p.kind, mode), 0);
}

/** مقارنة مشروعين: موجب إذا a أقوى. */
export function compareProjects(a: Project, b: Project): number {
  const byValue = PROJECT_ABNAT[a.kind] - PROJECT_ABNAT[b.kind];
  if (byValue !== 0) return byValue;
  // المية: السرد (خمس أوراق متتالية) يغلب الأربع المتشابهة (أربع شياب أو بنات أو أولاد أو عشرات…)
  if (a.kind === 'hundred') {
    const fa = isFourKind(a), fb = isFourKind(b);
    if (fa !== fb) return fa ? -1 : 1;
  }
  return seqIndex(b.topRank) - seqIndex(a.topRank);
}

/** مشروع أربع أوراق من نفس الرقم (مو سرد) */
const isFourKind = (p: Project) => p.cards.length === 4 && p.cards.every((c) => c.rank === p.cards[0].rank);

export interface DeclaredProjects { seat: Seat; projects: Project[] }

export interface ProjectResolution {
  /** الفريق صاحب المشروع الأقوى — تُحتسب مشاريعه كلها وتُلغى مشاريع الخصم */
  winningTeam: Team | null;
  abnat: [number, number];
}

/**
 * المشروع الأقوى يلغي الأضعف بين الفريقين.
 * عند التساوي التام يفوز الأسبق في ترتيب اللعب (بدءاً من firstSeat).
 */
export function resolveProjects(declared: DeclaredProjects[], firstSeat: Seat, mode: GameMode = 'hokm'): ProjectResolution {
  const order = (s: Seat) => [0, 1, 2, 3].findIndex((n) => nextSeat(firstSeat, n) === s);
  let bestSeat: Seat | null = null;
  let bestProject: Project | null = null;
  for (const d of declared) {
    for (const p of d.projects) {
      const cmp = bestProject ? compareProjects(p, bestProject) : 1;
      if (cmp > 0 || (cmp === 0 && bestSeat !== null && order(d.seat) < order(bestSeat))) {
        bestProject = p;
        bestSeat = d.seat;
      }
    }
  }
  const abnat: [number, number] = [0, 0];
  if (bestSeat === null) return { winningTeam: null, abnat };
  const winningTeam = teamOf(bestSeat);
  for (const d of declared) {
    if (teamOf(d.seat) === winningTeam) abnat[winningTeam] += projectsAbnat(d.projects, mode);
  }
  return { winningTeam, abnat };
}

export function hasBaloot(hand: Card[], trump: Suit | null): boolean {
  if (!trump) return false;
  if (!(hand.some((c) => c.suit === trump && c.rank === 'K') && hand.some((c) => c.suit === trump && c.rank === 'Q'))) return false;
  // مية الشياب (الأربعة شيبان) أو مية البنات في الحكم تلغي البلوت: الشايب أو البنت محسوبة في المية
  const four = (r: Card['rank']) => hand.filter((c) => c.rank === r).length === 4;
  return !four('K') && !four('Q');
}

/**
 * القيد: الأوراق اللي فرشها اللاعب تكوّن مشروع واحد بالضبط؟ (سرا/خمسين/مية بالتسلسل من نفس النوع،
 * أو أربع أوراق من نفس الرقم) — null لو ما تكوّن مشروع
 */
/**
 * فرش المشروع التلقائي: أوراق المشروع اللي أعلنه اللاعب من أوراقه (بدون الأوراق المفروشة قبل).
 * لو معه أكبر من اللي أعلنه (أعلن سرا ومعه خمسين) ينفرش من الأكبر بقدر اللي أعلنه بس. null = ما معه هالمشروع.
 */
export function autoProjectCards(hand: Card[], kind: ProjectKind, mode: GameMode, used: Card[] = []): Card[] | null {
  const free = hand.filter((c) => !used.some((u) => u.suit === c.suit && u.rank === c.rank));
  const four = (ranks: Rank[]) => {
    for (const r of ranks) { const cs = free.filter((c) => c.rank === r); if (cs.length === 4) return cs; }
    return null;
  };
  if (kind === 'fourHundred') return mode === 'sun' ? four(['A']) : null;
  const need = kind === 'sira' ? 3 : kind === 'fifty' ? 4 : kind === 'hundred' ? 5 : 0;
  if (!need) return null;
  // أعلى تسلسل طوله يكفي (الأكبر أول): ناخذ من راسه بقدر المشروع المعلن
  let best: Card[] | null = null;
  for (const suit of ['S', 'H', 'C', 'D'] as Suit[]) {
    const idx = free.filter((c) => c.suit === suit).map((c) => SEQ_ORDER.indexOf(c.rank)).sort((a, b) => a - b);
    for (let i = 0; i + need <= idx.length; i++) {
      if (idx[i + need - 1] - idx[i] !== need - 1) continue;
      const run = idx.slice(i, i + need).map((k) => ({ suit, rank: SEQ_ORDER[k] }));
      if (!best || SEQ_ORDER.indexOf(run[0].rank) < SEQ_ORDER.indexOf(best[0].rank)) best = run;
      break;
    }
  }
  if (best) return best;
  // المية بأربع أوراق من نفس الرقم (والإكك في الحكم)
  return kind === 'hundred' ? four(mode === 'sun' ? ['K', 'Q', 'J', '10'] : ['A', 'K', 'Q', 'J', '10']) : null;
}

/** كل المشاريع الممكنة من نوع معيّن (من الورق كامل) */
const DECK: Card[] = (['S', 'H', 'C', 'D'] as Suit[]).flatMap((suit) => SEQ_ORDER.map((rank) => ({ suit, rank })));

/**
 * تحديد المشروع يدوي: وش كان المفروض يفرش؟ أقرب مشاريع من النوع اللي أعلنه للأوراق اللي فرشها.
 * off = كم ورقة ناقصة أو زايدة، وproof = الأوراق اللي تثبت الغلط (الناقصة، أو الزايدة اللي مو من المشروع).
 */
export function nearestProject(cards: Card[], kind: ProjectKind, mode: GameMode): { project: Project; off: number; proof: Card[] } {
  const same = (a: Card) => (b: Card) => a.suit === b.suit && a.rank === b.rank;
  let best: { project: Project; off: number; proof: Card[] } | null = null;
  for (const project of candidates(DECK, mode)) {
    if (project.kind !== kind) continue;
    const wrong = [...project.cards.filter((c) => !cards.some(same(c))), ...cards.filter((c) => !project.cards.some(same(c)))];
    if (!best || wrong.length < best.off) best = { project, off: wrong.length, proof: wrong };
    else if (wrong.length === best.off) best.proof.push(...wrong.filter((c) => !best!.proof.some(same(c))));
  }
  return best ?? { project: { kind, cards, topRank: '7' }, off: 99, proof: [] };
}

export function projectFromCards(cards: Card[], mode: GameMode): Project | null {
  const n = cards.length;
  if (n === 4 && cards.every((c) => c.rank === cards[0].rank)) {
    const rank = cards[0].rank;
    if (rank === 'A') return { kind: mode === 'sun' ? 'fourHundred' : 'hundred', cards, topRank: rank };
    if (rank === 'J' || rank === 'K' || rank === 'Q' || rank === '10') return { kind: 'hundred', cards, topRank: rank };
    return null;
  }
  if (n < 3 || n > 5 || !cards.every((c) => c.suit === cards[0].suit)) return null;
  const idx = cards.map((c) => seqIndex(c.rank)).sort((a, b) => a - b);
  for (let i = 1; i < n; i++) if (idx[i] !== idx[i - 1] + 1) return null;
  return { kind: SEQ_KIND[n], cards: idx.map((k) => ({ suit: cards[0].suit, rank: SEQ_ORDER[k] })), topRank: SEQ_ORDER[idx[0]] };
}
