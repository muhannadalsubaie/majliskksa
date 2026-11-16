// نشر قواعد Firestore (firestore.rules) بحساب الخدمة: ينشئ نسخة قواعد جديدة ويربطها بقاعدة البيانات
import { createPrivateKey, createSign } from 'node:crypto';
// المفتاح أحياناً منسوخ بأسطر حقيقية داخل النص: نصلحها قبل القراءة
function parseKey(raw) {
  let out = '', inStr = false, esc = false;
  for (const ch of raw.trim()) {
    if (inStr) {
      if (esc) { esc = false; out += ch; continue; }
      if (ch === '\\') { esc = true; out += ch; continue; }
      if (ch === '"') { inStr = false; out += ch; continue; }
      if (ch === '\n') { out += '\\n'; continue; }
      if (ch === '\r') continue;
      out += ch;
    } else { if (ch === '"') inStr = true; out += ch; }
  }
  return JSON.parse(out);
}
const sa = parseKey(process.env.FIREBASE_SERVICE_ACCOUNT || '{}');
const b64u = (x) => Buffer.from(x).toString('base64url');
const now = Math.floor(Date.now() / 1000);
const unsigned = `${b64u(JSON.stringify({ alg: 'RS256', typ: 'JWT' }))}.${b64u(JSON.stringify({ iss: sa.client_email, scope: 'https://www.googleapis.com/auth/cloud-platform https://www.googleapis.com/auth/firebase', aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 600 }))}`;
// المفتاح الخاص: نأخذ الجزء المشفّر بس (مهما كانت الأسطر أو المسافات حوله) ونبنيه من جديد
const body = String(sa.private_key).replace(/\\n/g, '\n').replace(/-----(BEGIN|END) PRIVATE KEY-----/g, '').replace(/[^A-Za-z0-9+/=]/g, '');
const key = createPrivateKey({ key: Buffer.from(body, 'base64'), format: 'der', type: 'pkcs8' });
const sig = createSign('RSA-SHA256').update(unsigned).sign(key, 'base64url');
const tok = (await (await fetch('https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: `grant_type=urn:ietf:params:oauth:grant-type:jwt-bearer&assertion=${unsigned}.${sig}` })).json()).access_token;
import { readFileSync } from 'node:fs';
const project = sa.project_id;
const H = { Authorization: `Bearer ${tok}`, 'Content-Type': 'application/json' };
const rules = readFileSync('firestore.rules', 'utf8');
// ١) نسخة قواعد جديدة
const rs = await fetch(`https://firebaserules.googleapis.com/v1/projects/${project}/rulesets`, {
  method: 'POST', headers: H, body: JSON.stringify({ source: { files: [{ name: 'firestore.rules', content: rules }] } }),
});
const ruleset = await rs.json();
if (!rs.ok) { console.log('فشل إنشاء القواعد:', rs.status, JSON.stringify(ruleset.error ?? ruleset).slice(0, 500)); process.exit(1); }
// ٢) نربطها بقاعدة البيانات (cloud.firestore)
const name = `projects/${project}/releases/cloud.firestore`;
const up = await fetch(`https://firebaserules.googleapis.com/v1/${name}`, {
  method: 'PATCH', headers: H, body: JSON.stringify({ release: { name, rulesetName: ruleset.name } }),
});
const rel = await up.json();
if (!up.ok) { console.log('فشل نشر القواعد:', up.status, JSON.stringify(rel.error ?? rel).slice(0, 500)); process.exit(1); }
console.log('تم نشر قواعد Firestore الجديدة');
