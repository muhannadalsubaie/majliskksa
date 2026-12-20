// من يحمل اسم مستخدم معيّن (للتشخيص، قراءة فقط): Actions ← Who name ← Run workflow
// المستودع عام: ما نطبع إيميل ولا جوال، والمعرّف أول ٤ حروف بس
import { accessToken, Firestore, parseServiceAccount } from '../worker/src/firestore';
import { cleanUsername, usernameKey } from '../shared/username';

const sa = process.env.FIREBASE_SERVICE_ACCOUNT ?? '';
const pid = parseServiceAccount(sa).project_id;
const db = new Firestore(pid, sa);
const name = cleanUsername(process.env.WHO_NAME || 'مهند');
const key = usernameKey(name);
const tok = await accessToken(sa);
const H = { Authorization: `Bearer ${tok}`, 'Content-Type': 'application/json' };
const short = (u: string) => `${u.slice(0, 4)}…`;
const when = (v: unknown) => (v ? new Date(typeof v === 'number' || /^\d+$/.test(String(v)) ? Number(v) : String(v)).toISOString().slice(0, 16).replace('T', ' ') : '-');

// WHO_NAME=reset: اللي انطلب منهم يختارون اسم جديد، وش اختاروا
if (process.env.WHO_NAME === 'reset') {
  const r = await fetch(`https://firestore.googleapis.com/v1/projects/${pid}/databases/(default)/documents:runQuery`, {
    method: 'POST', headers: H,
    body: JSON.stringify({ structuredQuery: { from: [{ collectionId: 'users' }], where: { fieldFilter: { field: { fieldPath: 'nameReset' }, op: 'EQUAL', value: { booleanValue: true } } }, limit: 20 } }),
  });
  const rows = ((await r.json()) as { document?: { name: string; fields?: { username?: { stringValue?: string } } } }[]).filter((x) => x.document);
  console.log('### الأسماء الجديدة');
  for (const x of rows) console.log(`- ${short(x.document!.name.split('/').pop()!)}: ${x.document!.fields?.username?.stringValue || 'لسا ما اختار'}`);
  process.exit(0);
}
const holder = await db.get('usernames', key);
console.log(`### الاسم «${name}»`);
console.log(`- الحجز الرسمي (usernames): ${holder?.uid ? short(String(holder.uid)) : 'ما فيه'}`);

// كل الحسابات اللي ملفها مكتوب فيه هالاسم (بأي شكل مكتوب)
const uids = new Set<string>();
if (holder?.uid) uids.add(String(holder.uid));
const forms = [...new Set([name, key])];
for (const f of forms) {
  const r = await fetch(`https://firestore.googleapis.com/v1/projects/${pid}/databases/(default)/documents:runQuery`, {
    method: 'POST', headers: H,
    body: JSON.stringify({ structuredQuery: { from: [{ collectionId: 'users' }], where: { fieldFilter: { field: { fieldPath: 'username' }, op: 'EQUAL', value: { stringValue: f } } }, limit: 20 } }),
  });
  const rows = (await r.json()) as { document?: { name: string } }[];
  for (const x of rows) if (x.document) uids.add(x.document.name.split('/').pop()!);
}
console.log(`- عدد الحسابات اللي اسمها «${name}» في ملفاتها: ${uids.size}`);

for (const u of uids) {
  const p = await db.getFull('users', u);
  const a = await fetch(`https://identitytoolkit.googleapis.com/v1/projects/${pid}/accounts:lookup`, { method: 'POST', headers: H, body: JSON.stringify({ localId: [u] }) });
  const acc = ((await a.json()) as { users?: { providerUserInfo?: { providerId: string }[]; createdAt?: string; lastLoginAt?: string; lastRefreshAt?: string; disabled?: boolean; phoneNumber?: string }[] }).users?.[0];
  const prov = acc ? [...new Set([...(acc.providerUserInfo ?? []).map((x) => x.providerId), ...(acc.phoneNumber ? ['phone'] : [])])].join('+') || 'مجهول' : 'محذوف من الدخول';
  console.log(`\n**${short(u)}**${holder?.uid === u ? ' (صاحب الحجز)' : ''}`);
  console.log(`- الاسم في الملف: ${p?.username ?? '-'} · مطوّر: ${p?.dev ? 'نعم' : 'لا'}`);
  console.log(`- الدخول بـ: ${prov}${acc?.disabled ? ' (موقوف)' : ''}`);
  console.log(`- إنشاء الحساب: ${when(acc?.createdAt)} · آخر دخول: ${when(acc?.lastLoginAt)} · آخر نشاط: ${when(acc?.lastRefreshAt)}`);
  console.log(`- آخر تغيير اسم: ${when(p?.usernameChangedMs)}`);
  // وش الأسماء المحجوزة باسم هالحساب (وتاريخ حجزها)
  const q = await fetch(`https://firestore.googleapis.com/v1/projects/${pid}/databases/(default)/documents:runQuery`, {
    method: 'POST', headers: H,
    body: JSON.stringify({ structuredQuery: { from: [{ collectionId: 'usernames' }], where: { fieldFilter: { field: { fieldPath: 'uid' }, op: 'EQUAL', value: { stringValue: u } } }, limit: 10 } }),
  });
  const held = ((await q.json()) as { document?: { name: string; createTime?: string; fields?: { username?: { stringValue?: string } } } }[]).filter((x) => x.document);
  console.log(`- الأسماء المحجوزة له: ${held.map((x) => `${x.document!.fields?.username?.stringValue ?? decodeURIComponent(x.document!.name.split('/').pop()!)} (${when(x.document!.createTime)})`).join('، ') || 'ولا اسم'}`);
}
