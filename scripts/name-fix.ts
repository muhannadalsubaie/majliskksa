// إصلاح لمرة وحدة (اسم «مهند» المكرر): NAME_FIX=dry يعرض الخطة بس، NAME_FIX=yes ينفّذ
// 1) حساب الحجز الجديد (so1s…) يرجع بدون اسم: التطبيق يطلب منه اسم جديد، ويوصله إشعار اعتذار
// 2) الحساب القديم (0fwR…) اللي انشال حجزه: يصير mk1 (أداة الإدارة تحدّث أصدقاءه والمتصلين)
// 3) «مهند» يبقى محجوز لحساب المطور (يغيّر له مع النشر الرسمي)
import { accessToken, Firestore, parseServiceAccount } from '../worker/src/firestore';
import { usernameKey } from '../shared/username';

const go = process.env.NAME_FIX === 'yes';
const sa = process.env.FIREBASE_SERVICE_ACCOUNT ?? '';
const pid = parseServiceAccount(sa).project_id;
const db = new Firestore(pid, sa);
const API = 'https://majlisk-api.majlisk.workers.dev/api';
const short = (u: string) => `${u.slice(0, 4)}…`;
const key = usernameKey('مهند');

async function usersNamed(n: string): Promise<string[]> {
  const r = await fetch(`https://firestore.googleapis.com/v1/projects/${pid}/databases/(default)/documents:runQuery`, {
    method: 'POST', headers: { Authorization: `Bearer ${await accessToken(sa)}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ structuredQuery: { from: [{ collectionId: 'users' }], where: { fieldFilter: { field: { fieldPath: 'username' }, op: 'EQUAL', value: { stringValue: n } } }, limit: 20 } }),
  });
  return ((await r.json()) as { document?: { name: string } }[]).filter((x) => x.document).map((x) => x.document!.name.split('/').pop()!);
}
// أداة الإدارة في الخادم تقبل رمز Google لحساب الخدمة (بصلاحية الإيميل)
async function admin(path: string, body: unknown) {
  const tok = await accessToken(sa, 'https://www.googleapis.com/auth/userinfo.email');
  const res = await fetch(`${API}${path}`, { method: 'POST', headers: { Authorization: `Bearer ${tok}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const t = await res.text();
  console.log(`- ${path}: ${res.status} ${t.slice(0, 200)}`);
  if (!res.ok) throw new Error(path);
}

const holder = String((await db.get('usernames', key))?.uid ?? '');
const dev = String((await db.get('usernames', usernameKey('المطور')))?.uid ?? '');
const named = await usersNamed('مهند');
const fresh = holder.startsWith('so1s') ? holder : '';
const old = named.find((u) => u.startsWith('0fwR') && u !== holder) ?? '';
console.log(`### إصلاح «مهند» (${go ? 'تنفيذ' : 'تجربة بدون تغيير'})`);
console.log(`- صاحب الحجز: ${short(holder)} · القديم: ${old ? short(old) : '-'} · المطور: ${dev ? short(dev) : '-'}`);
if (!fresh || !old || !dev || dev === old || dev === fresh) { console.log('- الحالة مو مثل المتوقع، ما سويت شي'); process.exit(1); }
if (await db.get('usernames', 'mk1')) { console.log('- «mk1» محجوز لأحد، ما سويت شي'); process.exit(1); }
if (!go) { console.log('- الخطة سليمة'); process.exit(0); }

// 1) الجديد يرجع بلا اسم، و«مهند» ينحجز مؤقتاً للقديم عشان أداة الإدارة تغيّره لـ mk1 (مع أصدقائه والمتصلين)
await db.update('users', fresh, { username: '', nameReset: true });
await db.set('usernames', key, { uid: old, username: 'مهند', createdAt: new Date() });
await admin('/admin/rename', { from: 'مهند', to: 'mk1' });
// 2) «مهند» محجوز للمطور (اسمه ما يتغير الحين)
if (!(await db.createIfMissing('usernames', key, { uid: dev, username: 'مهند', createdAt: new Date() }))) {
  const h = String((await db.get('usernames', key))?.uid ?? '');
  console.log(`- تنبيه: «مهند» انحجز قبلنا لـ ${short(h)}`);
}
// 3) إشعار الاعتذار للجديد
await admin('/admin/push-batch', { uids: [fresh], type: 'notice', msgs: {
  ar: { title: 'نعتذر، حدث خطأ', body: 'يجب اختيار اسم مستخدم مختلف لوجود نفس اسم المستخدم مسبقاً. افتح التطبيق واختر اسماً جديداً.' },
  en: { title: 'Sorry, something went wrong', body: 'That username already belonged to another account. Please open the app and choose a new username.' },
  fr: { title: 'Désolé, une erreur est survenue', body: "Ce nom d'utilisateur appartenait déjà à un autre compte. Ouvrez l'application et choisissez un nouveau nom." },
} });
const after = await usersNamed('مهند');
console.log(`- بعد الإصلاح: حسابات باسم «مهند» = ${after.length} · الحجز لـ ${short(String((await db.get('usernames', key))?.uid ?? ''))}`);
