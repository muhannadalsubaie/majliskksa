// سجل ألعاب الورق الجديدة: الطاولة تحفظ { game, state } وتتعامل مع أي لعبة عن طريق محركها.
import type { CardEngine, CardGameKind } from './types';
import { shayebEngine } from './shayeb';
import { tarneebEngine } from './tarneeb';
import { trixEngine } from './trix';
import { konkanEngine } from './konkan';

export const CARD_ENGINES: Record<CardGameKind, CardEngine<unknown>> = {
  tarneeb: tarneebEngine as CardEngine<unknown>,
  trix: trixEngine as CardEngine<unknown>,
  konkan: konkanEngine as CardEngine<unknown>,
  shayeb: shayebEngine as CardEngine<unknown>,
};
export const CARD_KINDS = Object.keys(CARD_ENGINES) as CardGameKind[];
export const isCardKind = (k: string): k is CardGameKind => k in CARD_ENGINES;
export const CARD_NAMES: Record<CardGameKind, string> = { tarneeb: 'طرنيب', trix: 'تريكس', konkan: 'كنكان', shayeb: 'شايب' };

/** لعبة ورق جارية على الطاولة */
export interface CardsTable { game: CardGameKind; state: unknown }

export type { CardAction, CardsUi, CardGameKind } from './types';
