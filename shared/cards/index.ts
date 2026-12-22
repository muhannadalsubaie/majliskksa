// سجل ألعاب الورق الجديدة: الطاولة تحفظ { game, state } وتتعامل مع أي لعبة عن طريق محركها.
import type { CardEngine, CardGameKind } from './types';
import type { CardsFx } from './sfx';
import { shayebEngine } from './shayeb';
import { tarneebEngine } from './tarneeb';
import { trixEngine } from './trix';
import { konkanEngine } from './konkan';
import { chessEngine } from './chess';
import { lonoEngine } from './lono';
import { n99Engine } from './n99';
import { farkleEngine } from './farkle';
import { scopaEngine } from './scopa';
import { poolEngine } from './pool';

export const CARD_ENGINES: Record<CardGameKind, CardEngine<unknown>> = {
  tarneeb: tarneebEngine as CardEngine<unknown>,
  trix: trixEngine as CardEngine<unknown>,
  konkan: konkanEngine as CardEngine<unknown>,
  shayeb: shayebEngine as CardEngine<unknown>,
  chess: chessEngine as CardEngine<unknown>,
  lono: lonoEngine as CardEngine<unknown>,
  n99: n99Engine as CardEngine<unknown>,
  farkle: farkleEngine as CardEngine<unknown>,
  scopa: scopaEngine as CardEngine<unknown>,
  pool: poolEngine as CardEngine<unknown>,
};
export const CARD_KINDS = Object.keys(CARD_ENGINES) as CardGameKind[];
export const isCardKind = (k: string): k is CardGameKind => k in CARD_ENGINES;
export const CARD_NAMES: Record<CardGameKind, string> = { tarneeb: 'طرنيب', trix: 'تريكس', konkan: 'كنكان', shayeb: 'شايب', chess: 'شطرنج', lono: 'لونو', n99: '99', farkle: 'فاركل', scopa: 'سكوبا', pool: 'بلياردو' };

/** بصمة الحالة: تتغير مع أي حركة (لمؤقت الدور وموعد الروبوت) */
export function cardsSig(state: unknown): string {
  const raw = JSON.stringify(state);
  let h = 0;
  for (let i = 0; i < raw.length; i++) h = (h * 31 + raw.charCodeAt(i)) | 0;
  return `${raw.length}:${h}`;
}

/** هل المستخدم من اللي يشوفون الألعاب التجريبية (القائمة: أسماء مفصولة بفاصلة، بدون فرق كبير/صغير، أو «*» للكل) */
export function isBetaUser(list: string | undefined, username: string): boolean {
  // «*»: الألعاب مفتوحة للكل
  if ((list ?? '').trim() === '*') return true;
  const u = username.trim().toLowerCase();
  return !!u && (list ?? '').split(',').map((x) => x.trim().toLowerCase()).filter(Boolean).includes(u);
}

/** لعبة ورق جارية على الطاولة */
/** fx: أصوات آخر حركة (رقمها يزيد مع كل حركة فيها صوت) */
export interface CardsTable { game: CardGameKind; state: unknown; fx?: CardsFx }

export type { CardAction, CardsUi, CardGameKind } from './types';
export type { CardsFx } from './sfx';
