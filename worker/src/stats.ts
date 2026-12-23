import type { Env } from './env';
import { sendPush } from './push';
import { GAME_NAMES, minGen, type GameKind } from '../../shared/games';
import { MEDAL_NAMES, monthKey, prevMonthKey, type StatEntry } from '../../shared/stats';

const hub = (env: Env, uid: string) => env.HUBS.get(env.HUBS.idFromName(uid));
const boardHub = (env: Env) => env.HUBS.get(env.HUBS.idFromName('__board__'));

export async function pushTo(env: Env, uid: string, title: string, body: string, type: string) {
  const tokens = await hub(env, uid).pushTokens().catch(() => [] as string[]);
  if (!tokens.length) return;
  const dead = await sendPush(env.FIREBASE_PROJECT_ID, env.FIREBASE_SERVICE_ACCOUNT ?? '', tokens, { title, body, data: { type } }).catch(() => [] as string[]);
  if (dead.length) await hub(env, uid).removePushTokens(dead).catch(() => {});
}

/** يشوف الأشياء الجديدة؟ قبل نزول التحديث (HIDE_NEW) النسخة القديمة ما يوصلها شي عن الأرقام القياسية والأبطال */
async function seesNew(env: Env, uid: string, kind: string): Promise<boolean> {
  if (env.HIDE_NEW !== '1') return true;
  return (await hub(env, uid).appGen().catch(() => 0)) >= Math.max(2, minGen(kind as GameKind));
}

/** نص الإعلان: «فلان كسر الرقم القياسي في البلوت: 12 فوز متتالي، وأخذ الميدالية الذهبية» */
export const recordText = (name: string, kind: string, best: number) =>
  `${name} كسر الرقم القياسي في ${GAME_NAMES[kind as GameKind] ?? kind}: ${best} فوز متتالي، وأخذ الميدالية ${MEDAL_NAMES[3]}`;

/** يحسب نتيجة مباراة لكل شخص فيها، ويحدّث لوحة المتصدرين، ويعلن الرقم القياسي */
export async function recordMatch(env: Env, kind: GameKind, entries: StatEntry[], now = Date.now()): Promise<void> {
  const month = monthKey(now);
  await ensureChampions(env, now).catch(() => {});
  for (const e of entries) {
    try {
      const { stat } = await hub(env, e.uid).recordResult(month, kind, e.res);
      if (e.res !== 'w') continue;
      const { record } = await boardHub(env).boardUpdate(month, kind, { uid: e.uid, username: e.username, best: stat.best, at: now });
      if (!record) continue;
      const text = recordText(e.username, kind, stat.best);
      const online = await env.PRESENCE.get(env.PRESENCE.idFromName('global')).players().catch(() => [] as { uid: string }[]);
      await Promise.all(online.slice(0, 1000).map(async (p) => { if (await seesNew(env, p.uid, kind)) await hub(env, p.uid).sendEvent({ type: 'record', text, uid: e.uid, kind, best: stat.best }).catch(() => {}); }));
      if (await seesNew(env, e.uid, kind)) await pushTo(env, e.uid, 'مبروك! رقم قياسي 🥇', `كسرت الرقم القياسي في ${GAME_NAMES[kind] ?? kind}: ${stat.best} فوز متتالي، وأخذت الميدالية ${MEDAL_NAMES[3]}`, 'record');
    } catch (err) { console.log('stats', String(err)); }
  }
}

/** أول طلب بعد ما يخلص الشهر: بطل كل لعبة ياخذ تاج في سجل ميدالياته وإشعار تهنئة */
export async function ensureChampions(env: Env, now = Date.now()) {
  const month = prevMonthKey(now);
  const r = await boardHub(env).finalizeChampions(month);
  if (!r.first) return r.list;
  for (const c of r.list) {
    if (await hub(env, c.uid).addCrown(month, c.kind, c.best).catch(() => false) && (await seesNew(env, c.uid, c.kind))) {
      await pushTo(env, c.uid, 'مبروك! بطل الشهر 👑', `أنت بطل ${GAME_NAMES[c.kind as GameKind] ?? c.kind} لشهر ${monthName(month)}: ${c.best} فوز متتالي`, 'champion').catch(() => {});
    }
  }
  return r.list;
}

const MONTHS = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
export const monthName = (m: string) => `${MONTHS[Number(m.slice(5, 7)) - 1] ?? ''} ${m.slice(0, 4)}`;
