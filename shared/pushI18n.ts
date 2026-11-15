// نصوص الإشعارات بلغة المستلم (عربي، إنجليزي، فرنسي): الإشعار يعرضه الجوال، فلازم يوصل جاهز باللغة
export type Lang = 'ar' | 'en' | 'fr';
export const asLang = (v: unknown): Lang => (v === 'en' || v === 'fr' ? v : 'ar');

const GAMES: Record<string, [string, string]> = { 'بلوت': ['Baloot', 'Baloot'], 'جاكارو': ['Jackaroo', 'Jackaroo'], 'لودو': ['Ludo', 'Ludo'], 'دومينو': ['Dominoes', 'Dominos'] };
const game = (g: string, l: Lang) => (l === 'ar' ? g : (GAMES[g] ?? [g, g])[l === 'en' ? 0 : 1]);

export function invitePush(l: Lang, from: string | null | undefined, g: string) {
  if (l === 'en') return { title: 'Game invite', body: `${from || 'Your friend'} invited you to play ${game(g, l)}` };
  if (l === 'fr') return { title: 'Invitation à jouer', body: `${from || 'Votre ami'} vous invite à jouer au ${game(g, l)}` };
  return { title: 'دعوة للعب', body: `${from ?? 'صديقك'} دعاك للعب ${g}` };
}
export function supportPush(l: Lang, complaint: boolean) {
  if (l === 'en') return { title: 'Support', body: `Support replied to your ${complaint ? 'complaint' : 'question'}` };
  if (l === 'fr') return { title: 'Assistance', body: `L'assistance a répondu à votre ${complaint ? 'réclamation' : 'question'}` };
  return { title: 'الدعم', body: `وصلك رد من الدعم على ${complaint ? 'شكواك' : 'استفسارك'}` };
}
export function giftPush(l: Lang, from: string) {
  if (l === 'en') return { title: 'Gift', body: `${from || 'A player'} gifted you the Pro plan for one month` };
  if (l === 'fr') return { title: 'Cadeau', body: `${from || 'Un joueur'} vous a offert l'abonnement Pro pour un mois` };
  return { title: 'هدية', body: `${from || 'لاعب'} أهداك الباقة الاحترافية لمدة شهر` };
}
