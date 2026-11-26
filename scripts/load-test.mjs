// اختبار تحمّل على السيرفر الفعلي: حسابات اختبار مؤقتة (اسمها يبدأ بـ test) تتصل مثل التطبيق بالضبط
// (المتصلين + مركز اللاعب + الطاولة)، كل ٤ منهم على طاولة، والطاولات موزعة على كل الألعاب وتلعب حركات حقيقية.
// المدة محدودة، وبعدها يطلعون من الطاولات وتنحذف الحسابات كلها (ملفاتها وحسابات الدخول).
// المخرج: تقرير بالاتصالات والأخطاء وسرعة الرد.
import { createPrivateKey, createSign } from 'node:crypto';
const API = 'https://majlisk-api.majlisk.workers.dev/api';
const WS = API.replace('https', 'wss');
const WEB_KEY = 'AIzaSyC0w2ECqZgz8yWpid9vgKsnVuXGnRypL8A'; // مفتاح Firebase العام للتطبيق (ليس سراً)
const USERS = Math.min(400, Math.max(4, Math.floor(Number(process.env.LT_USERS || 400) / 4) * 4));
// يشتغل لين ينوقف (إلغاء التشغيل) أو تخلص المدة (الحد ساعتين)
const MINUTES = Math.min(120, Math.max(1, Number(process.env.LT_MINUTES || 120)));
// وضع التنظيف بس: يحذف حسابات تشغيلة سابقة (خطوة التنظيف في GitHub تشغله حتى لو انلغى الاختبار في النص)
const CLEAN_ONLY = process.env.LT_CLEAN_RUN || '';
const PUBLIC = process.env.LT_PUBLIC === '1';
// الطاولات موزعة على كل الألعاب بالتساوي، ونسخة كل طاولة عشوائية.
// البلوت: الحسابات تلعب بنفسها (ورقة نظامية)، وباقي الألعاب: كل حركة تنلعب بمؤقت الدور (١٠ ثواني) من السيرفر نفسه
const GAMES = { baloot: ['classic'], domino: ['classic', 't150', 't200'], jackaroo: ['classic', 'complex'], ludo: ['classic', 'teams'],
  tarneeb: ['classic'], trix: ['classic', 'teams', 'complex', 'cteams'], konkan: ['classic'], shayeb: ['classic'] };
const KINDS = Object.keys(GAMES);

function parseKey(raw) {
  let out = '', inStr = false, esc = false;
  for (const ch of raw.trim()) {
    if (inStr) { if (esc) { esc = false; out += ch; continue; } if (ch === '\\') { esc = true; out += ch; continue; } if (ch === '"') { inStr = false; out += ch; continue; } if (ch === '\n') { out += '\\n'; continue; } if (ch === '\r') continue; out += ch; }
    else { if (ch === '"') inStr = true; out += ch; }
  }
  return JSON.parse(out);
}
const sa = parseKey(process.env.FIREBASE_SERVICE_ACCOUNT || '{}');
const b64u = (x) => Buffer.from(x).toString('base64url');
const pem = String(sa.private_key).replace(/\\n/g, '\n').replace(/-----(BEGIN|END) PRIVATE KEY-----/g, '').replace(/[^A-Za-z0-9+/=]/g, '');
const key = createPrivateKey({ key: Buffer.from(pem, 'base64'), format: 'der', type: 'pkcs8' });
const sign = (claims) => { const now = Math.floor(Date.now() / 1000); const u = `${b64u(JSON.stringify({ alg: 'RS256', typ: 'JWT' }))}.${b64u(JSON.stringify({ iat: now, exp: now + 3000, ...claims }))}`; return `${u}.${createSign('RSA-SHA256').update(u).sign(key, 'base64url')}`; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const rnd = (a, b) => a + Math.floor(Math.random() * (b - a));

const oauth = (await (await fetch('https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
  body: `grant_type=urn:ietf:params:oauth:grant-type:jwt-bearer&assertion=${sign({ iss: sa.client_email, scope: 'https://www.googleapis.com/auth/datastore https://www.googleapis.com/auth/identitytoolkit', aud: 'https://oauth2.googleapis.com/token' })}` })).json()).access_token;
const FS = `https://firestore.googleapis.com/v1/projects/${sa.project_id}/databases/(default)/documents`;
const run = CLEAN_ONLY || Date.now().toString(36).slice(-4);
if (!CLEAN_ONLY && process.env.LT_RUN_FILE) (await import('node:fs')).writeFileSync(process.env.LT_RUN_FILE, run);
const users = Array.from({ length: USERS }, (_, i) => ({ i, uid: `loadtest-${run}-${i}`, name: `test${run}_${i}` }));

// ───── المقاييس ─────
const M = { updates: 0, byKind: {}, tokenFail: 0, createFail: 0, joinFail: 0, wsFail: 0, wsClosed: 0, serverErrors: {}, moves: 0, gaps: [], pongs: [], onlineMax: 0, matches: 0, http5xx: 0 };
const errOf = (k) => { M.serverErrors[k] = (M.serverErrors[k] ?? 0) + 1; };

async function pool(items, n, fn) { let k = 0; await Promise.all(Array.from({ length: n }, async () => { while (k < items.length) { const x = items[k++]; await fn(x); } })); }

async function idToken(uid) {
  const custom = sign({ iss: sa.client_email, sub: sa.client_email, aud: 'https://identitytoolkit.googleapis.com/google.identity.identitytoolkit.v1.IdentityToolkit', uid });
  for (let a = 0; a < 3; a++) {
    const r = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:signInWithCustomToken?key=${WEB_KEY}`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Android-Package': 'com.majlisk.app' }, body: JSON.stringify({ token: custom, returnSecureToken: true }) });
    const j = await r.json().catch(() => ({}));
    if (j.idToken) return j.idToken;
    await sleep(500 * (a + 1));
  }
  throw new Error('no id token');
}
async function cleanup() {
  await pool(users, 16, async (u) => {
    await fetch(`${FS}/users/${u.uid}`, { method: 'DELETE', headers: { Authorization: `Bearer ${oauth}` } }).catch(() => {});
    await fetch(`https://identitytoolkit.googleapis.com/v1/projects/${sa.project_id}/accounts:delete`, { method: 'POST', headers: { Authorization: `Bearer ${oauth}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ localId: u.uid }) }).catch(() => {});
  });
}
const post = async (path, body, u) => {
  const t0 = Date.now();
  const r = await fetch(API + path, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${u.token}` }, body: JSON.stringify(body ?? {}) });
  if (r.status >= 500) M.http5xx++;
  return { status: r.status, json: await r.json().catch(() => ({})), ms: Date.now() - t0 };
};
const httpMs = [];

function openWs(url, onMsg, pingMs) {
  return new Promise((res) => {
    let done = false;
    const w = new WebSocket(url);
    let pingAt = 0, timer = null;
    w.onopen = () => { done = true; timer = setInterval(() => { pingAt = Date.now(); try { w.send('ping'); } catch {} }, pingMs); res(w); };
    w.onmessage = (e) => { if (e.data === 'pong') { if (pingAt) M.pongs.push(Date.now() - pingAt); return; } try { onMsg(JSON.parse(e.data)); } catch {} };
    w.onerror = () => { if (!done) { done = true; M.wsFail++; res(null); } };
    w.onclose = () => { clearInterval(timer); if (done && !w.closing) M.wsClosed++; };
  });
}

if (CLEAN_ONLY) { await cleanup(); console.log(`- تنظيف: انحذفت حسابات الاختبار (${USERS})`); process.exit(0); }

// إيقاف (إلغاء التشغيل): نطلع من الطاولات ونقفل الاتصالات بسرعة، والتقرير يطلع، والحذف تكمله خطوة التنظيف
let stopNow = null, halt = false;
const stopped = new Promise((r) => { stopNow = r; });
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => { if (halt) return; halt = true; console.log('- وصل أمر الإيقاف'); stopNow(); });

const tables = [];
let stopping = false;
const sockets = [];

try {
  console.log(`### اختبار التحمّل: ${USERS} حساب اختبار، ${USERS / 4} طاولة موزعة على ${KINDS.length} ألعاب، حد أقصى ${MINUTES} دقيقة`);
  // ١) الحسابات المؤقتة
  const t0 = Date.now();
  await pool(users, 16, async (u) => {
    const r = await fetch(`${FS}/users/${u.uid}`, { method: 'PATCH', headers: { Authorization: `Bearer ${oauth}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ fields: { username: { stringValue: u.name }, coins: { integerValue: '50' }, unlimited: { booleanValue: true } } }) });
    if (!r.ok) { M.tokenFail++; return; }
    try { u.token = await idToken(u.uid); } catch { M.tokenFail++; }
  });
  console.log(`- تجهيز الحسابات: ${((Date.now() - t0) / 1000).toFixed(0)} ثانية (فشل ${M.tokenFail})`);

  // ٢) كل حساب يتصل مثل التطبيق: المتصلين + مركز اللاعب
  await pool(users.filter((u) => u.token), 25, async (u) => {
    const p = await openWs(`${WS}/presence/ws?token=${encodeURIComponent(u.token)}`, (m) => { if (m.type === 'online') M.onlineMax = Math.max(M.onlineMax, m.count); }, 15000);
    const h = await openWs(`${WS}/me/ws?token=${encodeURIComponent(u.token)}&device=loadtest-${u.i}`, () => {}, 15000);
    sockets.push(p, h);
  });
  console.log(`- اتصالات المتصلين ومركز اللاعب: ${sockets.filter(Boolean).length} من ${users.filter((u) => u.token).length * 2}`);

  // ٣) الطاولات: ١٠ طاولات كل ٣ ثواني (مثل ناس يدخلون تدريجياً)
  const groups = [];
  for (let g = 0; g < USERS / 4; g++) groups.push(users.slice(g * 4, g * 4 + 4));
  for (let k = 0; k < groups.length && !halt; k += 10) {
    await Promise.all(groups.slice(k, k + 10).map(async (grp) => {
      if (grp.some((u) => !u.token)) { M.createFail++; return; }
      const kind = KINDS[groups.indexOf(grp) % KINDS.length];
      const variant = GAMES[kind][Math.floor(Math.random() * GAMES[kind].length)];
      const c = await post('/tables', { isPrivate: false, kind, variant }, grp[0]); httpMs.push(c.ms);
      if (!c.json.id) { M.createFail++; errOf(`create:${kind}:${c.json.error ?? c.status}`); return; }
      const tb = { id: c.json.id, kind, grp, S: {}, last: null, owner: grp[0], startAt: 0 };
      for (const u of grp.slice(1)) { const j = await post(`/tables/${tb.id}/join`, {}, u); httpMs.push(j.ms); if (j.status !== 200) { M.joinFail++; errOf(`join:${j.json.error ?? j.status}`); return; } }
      for (const u of grp) {
        const w = await openWs(`${WS}/tables/${tb.id}/ws?token=${encodeURIComponent(u.token)}`, (m) => onTable(tb, u, m), 3000);
        if (!w) return;
        tb.S[u.uid] = { w, v: null };
      }
      tables.push(tb);
      M.byKind[kind] = (M.byKind[kind] ?? 0) + 1;
      // الخاصة ما يدخلها أحد بدون دعوة: تنشأ عامة، وأول ما يكتمل الأربعة يقفلها المالك
      if (!PUBLIC) { try { tb.S[tb.owner.uid].w.send(JSON.stringify({ type: 'setPrivate', isPrivate: true })); } catch {} }
      await sleep(400);
      startTable(tb);
      // باقي الألعاب: لو خلصت المباراة يبدأ المالك وحدة جديدة (لو المباراة شغالة الطلب ينرفض وما ينحسب خطأ)
      if (kind !== 'baloot') tb.timer = setInterval(() => { if (!stopping) startTable(tb); }, 30_000);
    }));
    await sleep(3000);
  }
  console.log(`- طاولات شغالة: ${tables.length} من ${groups.length} (فشل إنشاء ${M.createFail}، فشل انضمام ${M.joinFail})`);

  // ٤) اللعب للمدة المحددة
  const end = Date.now() + MINUTES * 60_000;
  while (Date.now() < end) { if (await Promise.race([sleep(60_000).then(() => false), stopped.then(() => true)])) break; console.log(`  … ${new Date().toISOString().slice(11, 16)}: حركات ${M.moves}، مباريات خلصت ${M.matches}، انقطاعات ${M.wsClosed}`); }
} finally {
  stopping = true;
  for (const tb of tables) clearInterval(tb.timer);
  for (const tb of tables) for (const u of tb.grp) { try { tb.S[u.uid]?.w.send(JSON.stringify({ type: 'leave' })); } catch {} }
  await sleep(3000);
  for (const tb of tables) for (const u of tb.grp) { const w = tb.S[u.uid]?.w; if (w) { w.closing = true; try { w.close(); } catch {} } }
  for (const w of sockets) if (w) { w.closing = true; try { w.close(); } catch {} }
  await sleep(500);
  report();
  await cleanup();
}
process.exit(0);

function startTable(tb) {
  tb.startAt = Date.now();
  try { tb.S[tb.owner.uid].w.send(JSON.stringify({ type: 'start', turnLimit: 10 })); } catch {}
}

function onTable(tb, u, m) {
  if (stopping) return;
  if (m.type === 'error') { if (Date.now() - tb.startAt > 2000) errOf(`${tb.kind}:${String(m.message ?? m.error ?? 'error').slice(0, 60)}`); return; }
  if (m.type !== 'state') return;
  if (u.uid === tb.owner.uid) M.updates++;
  const st = tb.S[u.uid]; if (!st) return;
  st.v = m.view;
  const g = m.view.game;
  if (tb.last && Date.now() - tb.last.t < 60_000) { M.gaps.push(Date.now() - tb.last.t); tb.last = null; }
  if (!g) return;
  if (g.phase === 'matchOver') {
    if (u.uid === tb.owner.uid && !tb.restart) { tb.restart = true; M.matches++; setTimeout(() => { tb.restart = false; startTable(tb); }, 4000); }
    return;
  }
  const A = g.actions; if (!A) return;
  if (!(A.legal?.length || A.bids?.length || A.canPassDouble || A.chooseLock)) return;
  if (st.busy) return;
  st.busy = true;
  // لاعب يفكر: بين نص ثانية وثلاث ثواني
  setTimeout(() => {
    st.busy = false;
    if (stopping) return;
    const cur = st.v?.game?.actions; if (!cur) return;
    let a;
    if (cur.legal?.length) a = { type: 'play', card: cur.legal[Math.floor(Math.random() * cur.legal.length)] };
    else if (cur.chooseLock) a = { type: 'doubleLock', locked: false };
    else if (cur.canPassDouble) a = { type: 'doublePass' };
    else if (cur.bids?.length) { const b = cur.bids.find((x) => x.type === 'hokm') ?? cur.bids.find((x) => x.type === 'confirmHokm') ?? cur.bids.find((x) => x.type === 'secondHokm') ?? cur.bids.find((x) => x.type === 'pass') ?? cur.bids[0]; a = { type: 'bid', bid: b }; }
    if (!a) return;
    tb.last = { t: Date.now() };
    M.moves++;
    try { st.w.send(JSON.stringify({ type: 'action', action: a })); } catch {}
  }, rnd(500, 3000));
}

function report() {
  const stat = (a) => { a = [...a].sort((x, y) => x - y); return a.length ? `عدد ${a.length}، الوسط ${a[a.length >> 1]}، ٩٠٪ أقل من ${a[Math.floor(a.length * 0.9)]}، ٩٩٪ أقل من ${a[Math.floor(a.length * 0.99)]}، الأعلى ${a.at(-1)}` : 'ما فيه'; };
  console.log('');
  console.log('### النتيجة');
  console.log(`- أعلى عدد متصلين شافه السيرفر وقت الاختبار: ${M.onlineMax}`);
  console.log(`- الطاولات اللي اشتغلت: ${tables.length} — ${Object.entries(M.byKind).map(([k, n]) => `${k} ${n}`).join('، ')}`);
  console.log(`- حركات البلوت اللي لعبتها الحسابات: ${M.moves}، ومباريات البلوت اللي خلصت: ${M.matches}، وتحديثات الطاولات (كل الألعاب): ${M.updates}`);
  console.log(`- فشل تجهيز حسابات: ${M.tokenFail}، فشل اتصال: ${M.wsFail}، انقطاع اتصال أثناء اللعب: ${M.wsClosed}، أخطاء خادم 5xx: ${M.http5xx}`);
  console.log(`- رد السيرفر على الحركة (من الإرسال لين توصل الحالة الجديدة، بالملي ثانية): ${stat(M.gaps)}`);
  console.log(`- زمن النبضة (الشبكة، بالملي ثانية): ${stat(M.pongs)}`);
  console.log(`- طلبات إنشاء الطاولة والانضمام (بالملي ثانية): ${stat(httpMs)}`);
  console.log(`- أخطاء رجعت من السيرفر: ${JSON.stringify(M.serverErrors)}`);
  console.log('- حسابات الاختبار تنحذف الحين كلها.');
}
