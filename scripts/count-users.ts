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
