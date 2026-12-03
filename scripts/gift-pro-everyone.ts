// هدية الباقة الاحترافية لكل الحسابات (مرة وحدة لكل حساب) + إشعار يوصل لجوالاتهم حتى لو التطبيق مقفل، وإعلان داخل التطبيق.
// Actions ← Gift pro everyone ← Run workflow. DRY=1 يحسب بس بدون ما يعطي ولا يرسل.
// المدة تنضاف بعد نهاية باقتهم الحالية (اشتراك أو هدية) لو لسا شغالة، وإلا من الحين.
// يطبع الأعداد فقط (بلا أي بيانات شخصية).
import { Firestore, accessToken, parseServiceAccount } from '../worker/src/firestore';
import { PRO_3M_ID, proUntilOf } from '../shared/pro';

const sa = process.env.FIREBASE_SERVICE_ACCOUNT ?? '';
const PROJECT = parseServiceAccount(sa).project_id;
const db = new Firestore(PROJECT, sa);
const DAYS = Math.min(365, Math.max(1, Number(process.env.DAYS) || 90));
const DRY = process.env.DRY === '1';
const PUSH = process.env.PUSH !== '0';
// نفس سجل هدية الخادم (اللي ياخذها الحساب لما يفتح التطبيق): الحساب ياخذها مرة وحدة بس من الطريقين
const GIFT_ID = process.env.GIFT_ID || PRO_3M_ID;
const base = `https://firestore.googleapis.com/v1/projects/${PROJECT}/databases/(default)/documents`;

const MSGS = {
  ar: { title: '👑 هديتك وصلت!', body: 'تستاهلون الأحسن 💛\n٣ شهور من النسخة الذهبية مجاناً، مفعّلة الحين في حسابك ✨' },
  en: { title: '👑 Your gift has arrived!', body: 'You deserve the best 💛\n3 months of the Gold version for free, active now on your account ✨' },
  fr: { title: '👑 Votre cadeau est arrivé !', body: 'Vous méritez le meilleur 💛\n3 mois de la version Gold gratuits, activés maintenant sur votre compte ✨' },
};
const ANNOUNCE = '👑 هديتك وصلت!\nتستاهلون الأحسن 💛\n٣ شهور من النسخة الذهبية مجاناً، مفعّلة الحين في حسابك ✨';

async function allUsers(): Promise<string[]> {
  const out: string[] = [];
  let page = '';
  do {
    const res = await fetch(`${base}/users?pageSize=300&mask.fieldPaths=coins${page ? `&pageToken=${page}` : ''}`, { headers: { Authorization: `Bearer ${await accessToken(sa)}` } });
    if (!res.ok) throw new Error(`list ${res.status}: ${await res.text()}`);
    const j = (await res.json()) as { documents?: { name: string }[]; nextPageToken?: string };
    for (const d of j.documents ?? []) out.push(d.name.split('/').pop()!);
    page = j.nextPageToken ?? '';
  } while (page);
  return out;
}

async function main() {
  const users = await allUsers();
  console.log(`### الحسابات: ${users.length}${DRY ? ' (تجربة بدون تنفيذ)' : ''} — المدة ${DAYS} يوم`);
  let granted = 0, already = 0, failed = 0;
  const now = Date.now();
  for (const uid of users) {
    try {
      if (DRY) { granted++; continue; }
      if (!(await db.createIfMissing('gifts', `${GIFT_ID}-${uid}`, { uid, coins: 0, at: new Date() }))) { already++; continue; }
      const p = await db.get('users', uid);
      const sub = typeof p?.proSubUntil === 'number' ? p.proSubUntil : 0;
      const gift = typeof p?.proGiftUntil === 'number' ? p.proGiftUntil : 0;
      const proGiftUntil = Math.max(sub, gift, now) + DAYS * 86_400_000;
      await db.update('users', uid, { proAccess: true, proGiftUntil, proUntil: proUntilOf(sub, proGiftUntil) });
      granted++;
    } catch (e) { failed++; console.log('failed:', String(e).slice(0, 120)); }
  }
  console.log(`### الهدية: انضافت ${granted} — كانت واصلة قبل ${already} — فشل ${failed}`);
  if (DRY || !PUSH) return;
  // الإشعارات والإعلان عن طريق الخادم (رموز الإشعارات محفوظة عنده)
  const tok = await accessToken(sa, 'https://www.googleapis.com/auth/userinfo.email');
  let sent = 0, none = 0, batchFail = 0;
  for (let i = 0; i < users.length; i += 50) {
    const res = await fetch('https://majlisk-api.majlisk.workers.dev/api/admin/push-batch', {
      method: 'POST', headers: { Authorization: `Bearer ${tok}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ uids: users.slice(i, i + 50), msgs: MSGS, type: 'gift', ...(i === 0 ? { announce: ANNOUNCE } : {}) }),
    });
    if (!res.ok) { batchFail++; console.log('push batch', res.status, (await res.text()).slice(0, 200)); continue; }
    const r = (await res.json()) as { sent: number; none: number };
    sent += r.sent; none += r.none;
  }
  console.log(`### الإشعارات: انرسلت لـ${sent} — بدون إشعارات مفعّلة ${none} — دفعات فشلت ${batchFail}`);
}
main().catch((e) => { console.log('### فشل:', String(e).slice(0, 200)); process.exit(1); });
