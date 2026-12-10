// إشعار لكل الحسابات يوصل لجوالاتهم حتى لو التطبيق مقفل + إعلان داخل التطبيق (نفس طريقة إشعار الهدية)
// Actions ← Notify everyone ← Run workflow. DRY=1 يحسب بس بدون ما يرسل. يطبع الأعداد فقط (بلا أي بيانات شخصية).
import { accessToken, parseServiceAccount } from '../worker/src/firestore';

const sa = process.env.FIREBASE_SERVICE_ACCOUNT ?? '';
const PROJECT = parseServiceAccount(sa).project_id;
const DRY = process.env.DRY === '1';
const base = `https://firestore.googleapis.com/v1/projects/${PROJECT}/databases/(default)/documents`;

const MSGS = {
  ar: { title: '🎉 مجلسك نزل رسمياً!', body: 'صار في App Store وGoogle Play 💛\nحمّله من المتجر وشاركه مع أخوياك عشان تلعبون سوا 🃏' },
  en: { title: '🎉 Majlisk is officially out!', body: 'Now on the App Store and Google Play 💛\nGet it from the store and share it with your friends to play together 🃏' },
  fr: { title: '🎉 Majlisk est officiellement disponible !', body: 'Sur l’App Store et Google Play 💛\nTéléchargez-le et partagez-le avec vos amis pour jouer ensemble 🃏' },
};
const ANNOUNCE = '🎉 مجلسك نزل رسمياً!\nصار في App Store وGoogle Play 💛\nحمّله من المتجر وشاركه مع أخوياك عشان تلعبون سوا 🃏\nmajlisk.app';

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
  console.log(`### الحسابات: ${users.length}${DRY ? ' (تجربة بدون إرسال)' : ''}`);
  if (DRY) return;
  const tok = await accessToken(sa, 'https://www.googleapis.com/auth/userinfo.email');
  let sent = 0, none = 0, batchFail = 0;
  for (let i = 0; i < users.length; i += 50) {
    const res = await fetch('https://majlisk-api.majlisk.workers.dev/api/admin/push-batch', {
      method: 'POST', headers: { Authorization: `Bearer ${tok}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ uids: users.slice(i, i + 50), msgs: MSGS, type: 'notice', ...(i === 0 ? { announce: ANNOUNCE } : {}) }),
    });
    if (!res.ok) { batchFail++; console.log('push batch', res.status, (await res.text()).slice(0, 200)); continue; }
    const r = (await res.json()) as { sent: number; none: number };
    sent += r.sent; none += r.none;
  }
  console.log(`### الإشعارات: انرسلت لـ${sent} — بدون إشعارات مفعّلة ${none} — دفعات فشلت ${batchFail}`);
}
main().catch((e) => { console.log('### فشل:', String(e).slice(0, 200)); process.exit(1); });
