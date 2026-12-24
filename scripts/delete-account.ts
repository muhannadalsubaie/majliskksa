// حذف حساب بطلب صاحبه (ما يقدر يفتح التطبيق). CONFIRM=1 يحذف نهائياً، وغيره يتأكد إن الحساب موجود بس
import { accessToken } from '../worker/src/firestore';
const confirm = process.env.CONFIRM === '1';
const tok = await accessToken(process.env.FIREBASE_SERVICE_ACCOUNT ?? '', 'https://www.googleapis.com/auth/userinfo.email');
const call = async (c: boolean) => {
  const r = await fetch('https://majlisk-api.majlisk.workers.dev/api/admin/delete-account', {
    method: 'POST', headers: { Authorization: `Bearer ${tok}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: process.env.NAME, uidStart: process.env.UID_START, confirm: c }),
  });
  console.log(`### ${c ? 'الحذف' : 'التأكد'}: ${r.status} ${(await r.text()).slice(0, 200)}`);
  return r.ok;
};
if (!(await call(false))) process.exit(confirm ? 1 : 0);
if (confirm) { if (!(await call(true))) process.exit(1); await call(false); }
