import { DurableObject } from 'cloudflare:workers';
import { VOICE_MONTHLY_LISTEN_HOURS } from '../../shared/economy';
import type { VoiceMember } from '../../shared/table';
import type { Env } from './env';
import { Realtime, type SessionDescription } from './realtime';

/**
 * غرفة المحادثة الصوتية لطاولة واحدة — منفصلة تماماً عن غرفة الطاولة (اللعب):
 * لها حفظها وطابورها الخاص، فما تقدر توقف حركات اللعب ولا تكتب فوقها، ولو تعطّلت يكمل اللعب عادي.
 * الطاولة تعطيها بس «مين عضو وش اسمه ومين مكتوم» (قراءة فقط)، وهي ترسل للطاولة قائمة المتكلمين لتعرضها.
 */

/** اسم مسار الميكروفون داخل جلسة كل شخص */
const VOICE_TRACK = 'mic';
/** انقطاع قصير لا يُخرج الشخص من المحادثة الصوتية إلا إن لم يعد خلال هذه المدة */
export const VOICE_DROP_GRACE_MS = 60_000;

export interface VoiceRequest {
  op: 'session' | 'publish' | 'pull' | 'renegotiate' | 'close' | 'mute' | 'leave';
  sessionId?: unknown;
  offer?: unknown;
  answer?: unknown;
  mid?: unknown;
  mids?: unknown;
  uid?: unknown;
  muted?: unknown;
}

/** ما تعطيه الطاولة عن الشخص: اسمه (null = مو في الطاولة) والمكتومين من المالك */
export interface VoiceInfo {
  name: string | null; blocked: string[];
  /** طاولة البطولة: اللاعب يسمع اللاعبين بس (ما يسمع المتفرجين) */
  only?: string[];
}

type Member = VoiceMember & { name: string };

/** خطأ Realtime لجلسة انتهت لخمولها (لم يتصل بها أي اتصال صوتي بعد) */
const isStaleSession = (e: unknown) => /session_error|disconnected/i.test(String((e as Error)?.message ?? e));

/** الجلسة علقت أو انقطعت عند الخدمة: ما ترجع أبداً، وكل طلب عليها بعد كذا ينتظر ٥ ثواني ويفشل */
const isDeadSession = (e: unknown) => /disconnected|expecting a remote answer/i.test(String((e as Error)?.message ?? e));

/**
 * رقم مكان وهمي لصوت ما لقته الخدمة (المتكلم انقطع): الخدمة ترسل عرض وتنتظر جوابه، والتطبيقات ما تجاوب بدون رقم مكان
 * فتعلق جلسة المستمع وما يسمع أحد بعدها. بالرقم الوهمي يجاوب التطبيق وتبقى جلسته سليمة.
 */
const NO_TRACK_MID = 'none';
/** كم مرة نخلي التطبيق يعيد المحاولة قبل ما نعتبر المتكلم انقطع (لو رجع فبجلسة جديدة، ويُسحب من جديد) */
const NO_TRACK_TRIES = 3;

const isSdp = (d: unknown, type: 'offer' | 'answer'): d is SessionDescription =>
  typeof d === 'object' && d !== null && (d as SessionDescription).type === type
  && typeof (d as SessionDescription).sdp === 'string' && (d as SessionDescription).sdp.length < 20_000;

export class VoiceRoom extends DurableObject<Env> {
  private members: Record<string, Member> | null = null;
  private ver = 0;
  /** جلسات عرفنا إنها ميتة عند الخدمة: نرفض طلباتها على طول بدون انتظار */
  private dead = new Set<string>();
  /** مستمع سحب صوت مو موجود وننتظر جوابه: كم مرة تكرر لنفس المتكلم */
  private missing = new Map<string, { s: string; remote: string; tries: number; waiting: boolean }>();

  private async load(): Promise<Record<string, Member>> {
    if (!this.members) {
      this.members = (await this.ctx.storage.get<Record<string, Member>>('members')) ?? {};
      this.ver = (await this.ctx.storage.get<number>('ver')) ?? 0;
    }
    return this.members;
  }

  private usage() {
    return this.env.HUBS.get(this.env.HUBS.idFromName('__voice_usage__'));
  }

  /** العدّاد الشهري العام للاستماع (في الخلفية): يُحسب قبل أي تغيير في المنضمين */
  private async account(members: Record<string, Member>) {
    const now = Date.now();
    const list = Object.values(members);
    const listening = list.filter((m) => m.mic !== false).length * (list.length - 1);
    const since = (await this.ctx.storage.get<number>('since')) ?? now;
    if (listening > 0 && now > since) void this.usage().addVoiceUsage(((now - since) / 1000) * listening).catch((e) => console.error('voice usage', e));
    await this.ctx.storage.put('since', now);
  }

  /**
   * تعديل القائمة: على النسخة الحالية في الذاكرة مباشرة (بدون انتظار بين القراءة والكتابة) فما يضيع تعديل،
   * ثم نرسل القائمة الجديدة للطاولة لتعرضها (برقم نسخة: ما تعتمد قائمة أقدم لو وصلت متأخرة)
   */
  private async change(tableId: string, fn: (m: Record<string, Member>) => void, events: string[] = [], except?: string, about?: string[]) {
    const members = await this.load();
    await this.account(members);
    fn(members);
    this.ver += 1;
    await this.ctx.storage.put({ members, ver: this.ver, tableId });
    await this.push(tableId, events, except, about ?? (except ? [except] : []));
  }

  private async push(tableId: string, events: string[] = [], except?: string, about: string[] = []) {
    const members = await this.load();
    const list: Record<string, VoiceMember> = Object.fromEntries(Object.entries(members).map(([u, m]) => [u, { sessionId: m.sessionId, muted: m.muted, mic: m.mic }]));
    await this.env.TABLES.get(this.env.TABLES.idFromString(tableId)).voiceChanged(list, this.ver, events, except, about)
      .catch((e) => console.error('voice push', (e as Error).message));
  }

  /** كل طلبات الصوت: الطاولة تأكدت قبلها إنه عضو (info) */
  async voice(tableId: string, uid: string, req: VoiceRequest, info: VoiceInfo): Promise<unknown> {
    const name = info.name;
    if (!name) throw new Error('not-a-member');
    if (!this.env.REALTIME_APP_ID || !this.env.REALTIME_APP_SECRET) throw new Error('voice-not-configured');
    const rt = new Realtime(this.env.REALTIME_APP_ID, this.env.REALTIME_APP_SECRET);
    const members = await this.load();
    const mine = members[uid];
    const blocked = (u: string) => info.blocked.includes(u);
    const own = (sessionId: unknown) => {
      if (!mine || mine.sessionId !== sessionId) throw new Error('bad-session');
      return mine.sessionId;
    };

    switch (req.op) {
      case 'session': {
        // الانضمام (تلقائياً عند دخول الطاولة): استماع فقط بلا ميكروفون، ويُعلن للبقية
        if ((await this.usage().voiceUsageSeconds()) >= VOICE_MONTHLY_LISTEN_HOURS * 3600) throw new Error('voice-limit');
        const connected = isSdp(req.offer, 'offer')
          ? await rt.connectedSession(req.offer).catch((e) => { console.error('voice session offer', (e as Error).message); return undefined; })
          : undefined;
        const sessionId = connected?.sessionId ?? await rt.newSession();
        // جلسة جديدة: الأصوات المسحوبة في الجلسات القديمة تنقفل (ما تظل تبث لجلسة ما عاد يتابعها الخادم)
        await this.closePulls(uid, mine?.sessionId, sessionId);
        await this.back(uid);
        // إعادة اتصال صامتة (كان في المحادثة): لا نعلن "انضم" مرة أخرى
        await this.change(tableId, (m) => { m[uid] = { sessionId, muted: true, mic: false, name }; }, mine ? [] : [`${name} انضم للمحادثة الصوتية`], uid);
        return connected ? { sessionId, answer: connected.answer } : { sessionId };
      }
      case 'publish': {
        let sessionId = own(req.sessionId);
        if (blocked(uid)) throw new Error('voice-blocked');
        if (!isSdp(req.offer, 'offer') || typeof req.mid !== 'string') throw new Error('bad-request');
        const offer = req.offer, mid = req.mid;
        let answer: SessionDescription;
        try {
          answer = await rt.pushTrack(sessionId, offer, mid, VOICE_TRACK);
        } catch (e) {
          // جلسة الاستماع انتهت لخمولها قبل أن يفتح الميكروفون: جلسة جديدة بالميكروفون مباشرة
          if (!isStaleSession(e)) throw e;
          ({ sessionId, answer } = await rt.publish(offer, mid, VOICE_TRACK));
        }
        await this.change(tableId, (m) => { m[uid] = { ...(m[uid] ?? mine!), sessionId, muted: false, mic: true }; });
        return { answer, sessionId };
      }
      case 'pull': {
        const sessionId = own(req.sessionId);
        const remote = typeof req.uid === 'string' ? members[req.uid] : undefined;
        if (!remote || remote.mic === false || req.uid === uid) throw new Error('bad-request');
        if (blocked(req.uid as string)) throw new Error('voice-blocked');
        if (info.only && !info.only.includes(req.uid as string)) throw new Error('voice-blocked');
        // سحب بعرض من التطبيق (نسخ قديمة): نرفضه قبل ما يوصل للخدمة عشان الاتصال يبقى سليم
        if (req.offer !== undefined) throw new Error('bad-request');
        if (this.dead.has(sessionId)) throw new Error('bad-session');
        try {
          const r = await rt.pull(sessionId, remote.sessionId, VOICE_TRACK);
          const track = r.tracks?.[0];
          if (track?.errorCode && !track.mid) {
            console.error('voice pull no-track', track.errorCode);
            const prev = this.missing.get(uid);
            const tries = prev?.s === sessionId && prev.remote === remote.sessionId ? prev.tries + 1 : 1;
            this.missing.set(uid, { s: sessionId, remote: remote.sessionId, tries, waiting: !!r.sessionDescription });
            // بدون عرض (المكان جاهز من محاولة قبل): ما فيه جواب ننتظره
            if (!r.sessionDescription && tries < NO_TRACK_TRIES) throw new Error('voice-no-track');
            return { ...r, tracks: [{ ...track, mid: NO_TRACK_MID }] };
          }
          this.missing.delete(uid);
          return await this.notePulls(uid, sessionId, r);
        } catch (e) {
          if (isDeadSession(e)) this.dead.add(sessionId);
          // جلسة المستمع انتهت لخمولها: جلسة جديدة له ثم نسحب الصوت إليها
          if (!isStaleSession(e) || mine!.mic) throw e;
          const fresh = await rt.newSession();
          await this.change(tableId, (m) => { m[uid] = { ...(m[uid] ?? mine!), sessionId: fresh }; });
          return { ...(await this.notePulls(uid, fresh, await rt.pull(fresh, remote.sessionId, VOICE_TRACK))), sessionId: fresh };
        }
      }
      case 'renegotiate': {
        if (!isSdp(req.answer, 'answer')) throw new Error('bad-request');
        const sessionId = own(req.sessionId);
        const out = await rt.renegotiate(sessionId, req.answer);
        const miss = this.missing.get(uid);
        if (miss?.waiting && miss.s === sessionId) {
          miss.waiting = false;
          // الجواب وصل والجلسة سليمة، بس صوت المتكلم ما انوجد: التطبيق يعيد المحاولة بعد ثواني
          if (miss.tries < NO_TRACK_TRIES) throw new Error('voice-no-track');
        }
        return out;
      }
      case 'close': {
        const mids = Array.isArray(req.mids) ? req.mids.filter((m): m is string => typeof m === 'string' && m !== NO_TRACK_MID).slice(0, 20) : [];
        if (mids.length && !this.dead.has(own(req.sessionId))) await rt.close(own(req.sessionId), mids);
        return { ok: true };
      }
      case 'mute': {
        own(req.sessionId);
        if (req.muted !== true && blocked(uid)) throw new Error('voice-blocked');
        await this.change(tableId, (m) => { if (m[uid]) m[uid] = { ...m[uid], muted: req.muted === true }; });
        return { ok: true };
      }
      case 'leave': {
        await this.closePulls(uid, mine?.sessionId);
        if (!mine) return { ok: true };
        await this.change(tableId, (m) => { delete m[uid]; }, [`${name} غادر المحادثة الصوتية`], uid);
        return { ok: true };
      }
      default:
        throw new Error('bad-request');
    }
  }

  // ───── أوامر من الطاولة (ما تنتظرها الطاولة: تُرسل وتكمل لعبها) ─────

  /** نحفظ الأصوات اللي سحبها مع رقم جلستها (عشان نقفلها في جلستها الصح لو طلع، حتى لو تطبيقه ما قفلها) */
  private async notePulls<T extends { tracks?: { mid?: string }[] }>(uid: string, sessionId: string, r: T): Promise<T> {
    const mids = (r.tracks ?? []).map((t) => t.mid).filter((m): m is string => !!m);
    if (mids.length) {
      const prev = await this.pullsOf(uid);
      await this.ctx.storage.put(`pulls:${uid}`, [...prev, ...mids.map((mid) => ({ s: sessionId, mid }))].slice(-40));
    }
    return r;
  }

  /** الأصوات المسحوبة المحفوظة (الصيغة القديمة كانت أرقام بلا جلسة: نعتبرها في جلسته الحالية) */
  private async pullsOf(uid: string, fallbackSession?: string): Promise<{ s: string; mid: string }[]> {
    const raw = (await this.ctx.storage.get<(string | { s: string; mid: string })[]>(`pulls:${uid}`)) ?? [];
    return raw.flatMap((x) => (typeof x === 'string' ? (fallbackSession ? [{ s: fallbackSession, mid: x }] : []) : [x]));
  }

  /** يقفل الأصوات اللي سحبها في كل جلساته (إلا جلسة keep لو أعطيناها)، ويحذفها من السجل */
  private async closePulls(uid: string, currentSession?: string, keep?: string): Promise<void> {
    const all = await this.pullsOf(uid, currentSession);
    const drop = all.filter((p) => p.s !== keep);
    const rest = all.filter((p) => p.s === keep);
    if (rest.length) await this.ctx.storage.put(`pulls:${uid}`, rest); else await this.ctx.storage.delete(`pulls:${uid}`);
    if (!drop.length || !this.env.REALTIME_APP_ID || !this.env.REALTIME_APP_SECRET) return;
    const rt = new Realtime(this.env.REALTIME_APP_ID, this.env.REALTIME_APP_SECRET);
    const bySession = new Map<string, string[]>();
    for (const p of drop) bySession.set(p.s, [...(bySession.get(p.s) ?? []), p.mid]);
    // في الخلفية: الجلسة المقطوعة تاخذ ٥ ثواني، وكان الداخل ينتظرها كل مرة
    for (const [sid, mids] of bySession) if (!this.dead.has(sid)) this.ctx.waitUntil(rt.close(sid, mids).catch(() => {}));
  }

  /** خرج من الطاولة (غادر، أُخرج، انتهت مهلته): يخرج من الصوت */
  async remove(tableId: string, uid: string, quiet = true): Promise<void> {
    const members = await this.load();
    const m = members[uid];
    // نقفل الأصوات اللي يستقبلها من الخادم في كل جلساته (المطرود بتطبيق معدّل ما يظل يسمع،
    // حتى لو طلع من الصوت أو بدّل جلسته قبل الطرد)
    await this.closePulls(uid, m?.sessionId);
    if (!m) return;
    await this.back(uid);
    await this.change(tableId, (x) => { delete x[uid]; }, quiet ? [] : [`${m.name} غادر المحادثة الصوتية`], uid);
  }

  /** كتمه المالك: نسكّر ميكروفونه */
  async block(tableId: string, uid: string): Promise<void> {
    const members = await this.load();
    if (!members[uid] || members[uid].muted) return;
    await this.change(tableId, (x) => { if (x[uid]) x[uid] = { ...x[uid], muted: true }; });
  }

  /** انقطع اتصاله بالطاولة: يبقى في الصوت مهلة، وإن ما رجع يخرج */
  async gone(tableId: string, uid: string): Promise<void> {
    const members = await this.load();
    if (!members[uid]) return;
    const gone = (await this.ctx.storage.get<Record<string, number>>('gone')) ?? {};
    gone[uid] = Date.now();
    await this.ctx.storage.put({ gone, tableId });
    await this.scheduleDrop(gone);
  }

  /** رجع اتصاله: يبقى في المحادثة */
  async back(uid: string): Promise<void> {
    const gone = (await this.ctx.storage.get<Record<string, number>>('gone')) ?? {};
    if (gone[uid] === undefined) return;
    delete gone[uid];
    await this.ctx.storage.put('gone', gone);
  }

  /** الطاولة انقفلت: نحسب الاستهلاك ونمسح كل شي */
  async closeAll(): Promise<void> {
    const members = await this.load();
    await this.account(members);
    this.members = {};
    await this.ctx.storage.deleteAll();
  }

  /** الطاولة تطلب القائمة الحالية (بعد ما تصحى أو لو فاتها تحديث) */
  async current(tableId: string): Promise<void> {
    await this.load();
    await this.push(tableId);
  }

  private async scheduleDrop(gone: Record<string, number>) {
    const times = Object.values(gone);
    if (times.length) await this.ctx.storage.setAlarm(Math.min(...times) + VOICE_DROP_GRACE_MS);
  }

  async alarm() {
    const gone = (await this.ctx.storage.get<Record<string, number>>('gone')) ?? {};
    const tableId = await this.ctx.storage.get<string>('tableId');
    const now = Date.now();
    const members = await this.load();
    const expired = Object.entries(gone).filter(([, at]) => now - at >= VOICE_DROP_GRACE_MS - 500).map(([u]) => u);
    for (const u of expired) delete gone[u];
    await this.ctx.storage.put('gone', gone);
    const leaving = expired.filter((u) => members[u]);
    if (tableId && leaving.length) {
      const names = leaving.map((u) => members[u].name);
      await this.change(tableId, (x) => { for (const u of leaving) delete x[u]; }, names.map((n) => `${n} غادر المحادثة الصوتية`), undefined, leaving);
    }
    await this.scheduleDrop(gone);
  }
}
