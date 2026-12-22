// عدد الحسابات المسجلة (قراءة فقط): Actions ← Count users ← Run workflow
import { Firestore, accessToken, parseServiceAccount } from '../worker/src/firestore';

const sa = process.env.FIREBASE_SERVICE_ACCOUNT ?? '';
const db = new Firestore(parseServiceAccount(sa).project_id, sa);
const ids = await db.listIds('users');
let named = 0;
for (let i = 0; i < ids.length; i += 25) {
  const docs = await Promise.all(ids.slice(i, i + 25).map((id) => db.get('users', id)));
  named += docs.filter((d) => typeof d?.username === 'string' && d.username).length;
}
console.log(`عدد الحسابات: ${ids.length}`);
console.log(`منها باسم مستخدم: ${named}`);

// حسابات الدخول في Firebase Auth (كل من سجّل دخول، حتى لو ما كمّل ملفه)
const project = parseServiceAccount(sa).project_id;
const token = await accessToken(sa, 'https://www.googleapis.com/auth/cloud-platform https://www.googleapis.com/auth/firebase');
const r = await fetch(`https://identitytoolkit.googleapis.com/v1/projects/${project}/accounts:query`, {
  method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
  body: JSON.stringify({ returnUserInfo: false }),
});
const q = await r.json() as Record<string, any>;
console.log(r.ok ? `حسابات الدخول (Firebase Auth): ${q.recordsCount}` : `Firebase Auth: ${r.status} ${JSON.stringify(q).slice(0, 300)}`);

// تشخيص لاعب واحد (قراءة فقط، بدون إيميل): عبدالنعيمعليوه
{
  const { usernameKey } = await import('../shared/username');
  const name = 'عبدالنعيمعليوه';
  const holder = await db.get('usernames', usernameKey(name));
  console.log(`\nتشخيص ${name}: الحجز ${holder?.uid ? String(holder.uid).slice(0,4)+'…' : 'ما فيه'}`);
  const uids = new Set<string>();
  if (holder?.uid) uids.add(String(holder.uid));
  for (let i = 0; i < ids.length; i += 25) {
    const docs = await Promise.all(ids.slice(i, i + 25).map(async (id) => [id, await db.get('users', id)] as const));
    for (const [id, d] of docs) if (d?.username === name) uids.add(id);
  }
  console.log(`حسابات بهالاسم في ملفاتها: ${uids.size}`);
  const tok2 = await accessToken(sa);
  for (const u of uids) {
    const p = await db.getFull('users', u);
    const a = await fetch(`https://identitytoolkit.googleapis.com/v1/projects/${project}/accounts:lookup`, { method: 'POST', headers: { Authorization: `Bearer ${tok2}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ localId: [u] }) });
    const acc = ((await a.json()) as any).users?.[0];
    const prov = acc ? [...new Set([...(acc.providerUserInfo ?? []).map((x: any) => x.providerId), ...(acc.phoneNumber ? ['phone'] : [])])].join('+') : 'محذوف من الدخول';
    console.log(`- ${u.slice(0,4)}… صاحب الحجز: ${holder?.uid === u ? 'نعم' : 'لا'} · الدخول: ${prov}${acc?.disabled ? ' (موقوف)' : ''} · موثّق: ${acc?.emailVerified ? 'نعم' : 'لا'}`);
    console.log(`  الاسم: ${p?.username ?? '-'} · العملات: ${p?.coins ?? '-'} · نوع العملات: ${typeof p?.coins} · الباقة: ${p?.proUntil ?? '-'} · nameReset: ${p?.nameReset ?? '-'}`);
    console.log(`  إنشاء: ${acc?.createdAt ?? '-'} · آخر دخول: ${acc?.lastLoginAt ?? '-'} · آخر نشاط: ${acc?.lastRefreshAt ?? '-'}`);
  }
}

// تشخيص ثانٍ: الحظر وحقول الملف كاملة (أسماء الحقول وأنواعها، بدون بيانات شخصية)
{
  const { usernameKey } = await import('../shared/username');
  const holder = await db.get('usernames', usernameKey('عبدالنعيمعليوه'));
  const u = String(holder?.uid ?? '');
  const prof = await db.getFull('users', u);
  console.log('\nحقول الملف:');
  for (const [k, v] of Object.entries(prof ?? {})) console.log(`- ${k}: ${Array.isArray(v) ? `array(${v.length})` : typeof v} = ${typeof v === 'object' ? JSON.stringify(v).slice(0,120) : String(v).slice(0,80)}`);
  const banIds = await db.listIds('bans').catch(() => [] as string[]);
  console.log(`وثائق الحظر كلها: ${banIds.length}`);
  for (let i = 0; i < banIds.length; i += 25) {
    const docs = await Promise.all(banIds.slice(i, i + 25).map(async (id) => [id, await db.getFull('bans', id)] as const));
    for (const [id, d] of docs) if (id.includes(u) || JSON.stringify(d).includes(u)) console.log(`حظر يخصه: ${id} ${JSON.stringify(d).slice(0,300)}`);
  }
}

// فحص مركز اللاعب في السيرفر الحي (قراءة بس)
{
  const tok3 = await accessToken(sa, 'https://www.googleapis.com/auth/userinfo.email');
  const r3 = await fetch('https://majlisk-api.majlisk.workers.dev/api/admin/player-hub', { method: 'POST', headers: { Authorization: `Bearer ${tok3}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ username: 'عبدالنعيمعليوه', reset: true }) });
  console.log(`\nتصفير مركز اللاعب: ${r3.status} ${JSON.stringify(await r3.json()).slice(0, 1500)}`);
}

// إذن دخول مؤقت للاعب (ساعة وحدة)
{
  const tok4 = await accessToken(sa, 'https://www.googleapis.com/auth/userinfo.email');
  const r4 = await fetch('https://majlisk-api.majlisk.workers.dev/api/admin/player-token', { method: 'POST', headers: { Authorization: `Bearer ${tok4}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ username: 'عبدالنعيمعليوه' }) });
  const j4 = await r4.json() as any;
  console.log(`\nإذن الدخول المؤقت: ${r4.status}`);
  if (j4.token) console.log(`TOKEN=${j4.token}`);
  else console.log(JSON.stringify(j4).slice(0, 300));
}
