// يعيد إنتاج تعليق الصوت على Cloudflare Realtime بجلسات تجريبية: ناشر ومستمع في Chrome
import { chromium } from 'playwright-core';
const B = `https://rtc.live.cloudflare.com/v1/apps/${process.env.APP}`;
const api = async (label, method, path, body) => {
  const t = Date.now();
  const r = await fetch(B + path, { method, headers: { Authorization: `Bearer ${process.env.SECRET}`, ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body && JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  console.log(`### ${label}: ${r.status} ${Date.now() - t}ms offer=${j.sessionDescription?.type ?? '-'} need=${j.requiresImmediateRenegotiation ?? '-'} err=${j.errorCode ?? '-'} ${(j.errorDescription ?? '').slice(0, 90)} tracks=${(j.tracks ?? []).map((x) => `mid:${x.mid ?? '-'} ${x.errorCode ?? 'ok'}`).join('|')}`);
  return j;
};
const br = await chromium.launch({ channel: 'chrome', args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--no-sandbox'] });
const page = await (await br.newContext({ permissions: ['microphone'] })).newPage();
await page.goto('https://example.com');
await page.evaluate(() => {
  globalThis.P = {};
  globalThis.mk = async (k) => { const pc = new RTCPeerConnection({ iceServers: [{ urls: 'stun:stun.cloudflare.com:3478' }], bundlePolicy: 'max-bundle' }); P[k] = pc; pc.createDataChannel('keep'); await pc.setLocalDescription(await pc.createOffer()); return { type: 'offer', sdp: pc.localDescription.sdp }; };
  globalThis.ans = async (k, d) => { await P[k].setRemoteDescription(d); };
  globalThis.reply = async (k, d) => { const pc = P[k]; await pc.setRemoteDescription(d); await pc.setLocalDescription(await pc.createAnswer()); return { type: 'answer', sdp: pc.localDescription.sdp }; };
  globalThis.mic = async (k) => { const pc = P[k]; const s = await navigator.mediaDevices.getUserMedia({ audio: true }); const tx = pc.addTransceiver(s.getAudioTracks()[0], { direction: 'sendonly' }); await pc.setLocalDescription(await pc.createOffer()); return { mid: tx.mid, d: { type: 'offer', sdp: pc.localDescription.sdp } }; };
  globalThis.st = async (k) => { for (let i = 0; i < 50 && P[k].connectionState !== 'connected'; i++) await new Promise((r) => setTimeout(r, 100)); return P[k].connectionState; };
  globalThis.bytes = async (k) => { let o = []; (await P[k].getStats()).forEach((r) => { if (r.type === 'inbound-rtp') o.push(`${r.mid}:${r.packetsReceived}`); }); return o.join(' '); };
});
const join = async (k) => {
  const offer = await page.evaluate((x) => mk(x), k);
  const j = await api(`join ${k}`, 'POST', '/sessions/new', { sessionDescription: offer });
  await page.evaluate(([x, d]) => ans(x, d), [k, j.sessionDescription]);
  console.log(`### ${k} ${await page.evaluate((x) => st(x), k)}`);
  return j.sessionId;
};
const publish = async (k, s) => { const m = await page.evaluate((x) => mic(x), k); const j = await api(`publish ${k}`, 'POST', `/sessions/${s}/tracks/new`, { sessionDescription: m.d, tracks: [{ location: 'local', mid: m.mid, trackName: 'mic' }] }); await page.evaluate(([x, d]) => ans(x, d), [k, j.sessionDescription]); };
const pull = (label, me, other) => api(label, 'POST', `/sessions/${me}/tracks/new`, { tracks: [{ location: 'remote', sessionId: other, trackName: 'mic' }] });
const answer = async (label, k, s, d) => { const a = await page.evaluate(([x, y]) => reply(x, y), [k, d]); return api(label, 'PUT', `/sessions/${s}/renegotiate`, { sessionDescription: a }); };
const close = (label, s, mid) => api(label, 'PUT', `/sessions/${s}/tracks/close`, { tracks: [{ mid }], force: true });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const step = async (n, f) => { try { console.log(`### -- ${n}`); await f(); } catch (e) { console.log(`### FAIL ${n}: ${String(e.message).slice(0, 200)}`); } };

const [a, b, q] = [await join('A'), await join('B'), await join('Q')];
await publish('A', a); await publish('B', b);
await wait(1000);
await step('1 normal pull', async () => { const l = await join('L1'); const r = await pull('pull A', l, a); await answer('answer', 'L1', l, r.sessionDescription); await wait(1500); console.log('### audio', await page.evaluate(() => bytes('L1'))); });
await step('2 lost answer, then replay the same offer', async () => {
  const l = await join('L2'); const r = await pull('pull A (answer lost)', l, a);
  await pull('pull B while waiting', l, b); await pull('pull A again', l, a);
  await answer('replayed offer answered', 'L2', l, r.sessionDescription);
  const r2 = await pull('pull B after', l, b); if (r2.sessionDescription) await answer('answer B', 'L2', l, r2.sessionDescription);
  await wait(1500); console.log('### audio', await page.evaluate(() => bytes('L2')));
  await answer('answer same offer twice', 'L2', l, r.sessionDescription).catch((e) => console.log('### local', e.message.slice(0, 120)));
});
await step('3 lost answer, then force close the mid', async () => {
  const l = await join('L3'); const r = await pull('pull A (answer lost)', l, a);
  await close('close mid', l, r.tracks[0].mid);
  const r2 = await pull('pull B after close', l, b); if (r2.sessionDescription) { await answer('answer B', 'L3', l, r2.sessionDescription); await wait(1500); console.log('### audio', await page.evaluate(() => bytes('L3'))); }
});
await step('4 pull someone who has no mic track', async () => {
  const l = await join('L4'); const t0 = Date.now(); await pull('pull Q (no track)', l, q); console.log('### took', Date.now() - t0);
  const r2 = await pull('pull B after', l, b); if (r2.sessionDescription) await answer('answer B', 'L4', l, r2.sessionDescription);
});
await step('5 listener gone, then close', async () => {
  const l = await join('L5'); const r = await pull('pull A', l, a); await answer('answer', 'L5', l, r.sessionDescription);
  await page.evaluate(() => P.L5.close()); await close('close right after leaving', l, r.tracks[0].mid); await close('close again', l, r.tracks[0].mid);
});
await step('6 speaker gone', async () => {
  await page.evaluate(() => P.A.close()); const l = await join('L6'); await pull('pull A (gone)', l, a);
  const r2 = await pull('pull B after', l, b); if (r2.sessionDescription) await answer('answer B', 'L6', l, r2.sessionDescription);
});
await step('7 the fix: answer the empty offer, then others are heard', async () => {
  const l = await join('L7');
  for (const n of [1, 2, 3]) { const r = await pull(`pull Q ${n}`, l, q); if (r.sessionDescription) await answer(`answer the empty offer ${n}`, 'L7', l, r.sessionDescription); }
  const r2 = await pull('pull B after', l, b); if (r2.sessionDescription) await answer('answer B', 'L7', l, r2.sessionDescription);
  await wait(1500); console.log('### audio', await page.evaluate(() => bytes('L7')));
});
await br.close();
