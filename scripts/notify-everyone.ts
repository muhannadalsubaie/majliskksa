// إشعار لكل الحسابات يوصل لجوالاتهم حتى لو التطبيق مقفل + إعلان داخل التطبيق (نفس طريقة إشعار الهدية)
// Actions ← Notify everyone ← Run workflow. DRY=1 يحسب بس بدون ما يرسل. يطبع الأعداد فقط (بلا أي بيانات شخصية).
import { accessToken, parseServiceAccount } from '../worker/src/firestore';

const sa = process.env.FIREBASE_SERVICE_ACCOUNT ?? '';
const PROJECT = parseServiceAccount(sa).project_id;
const DRY = process.env.DRY === '1';
const base = `https://firestore.googleapis.com/v1/projects/${PROJECT}/databases/(default)/documents`;

type Msg = { title: string; body: string };
const ALL: Record<string, { msgs: Record<string, Msg>; announce: string }> = {
  games: {
    msgs: {
      ar: { title: '🎉 ألعاب جديدة في مجلسك!', body: 'شطرنج، لونو، ٩٩، فاركل، وسكوبا، ومعها البطولات 🏆\nحدّث الآن من المتجر واستمتع مع أخوياك' },
      en: { title: '🎉 New games in Majlisk!', body: 'Chess, Lono, 99, Farkle and Scopa, plus tournaments 🏆\nUpdate now from the store and enjoy them with your friends' },
      fr: { title: '🎉 Nouveaux jeux dans Majlisk !', body: 'Échecs, Lono, 99, Farkle et Scopa, et des tournois 🏆\nMettez à jour depuis le store et amusez-vous avec vos amis' },
    },
    announce: '🎉 ألعاب جديدة في مجلسك!\nشطرنج، لونو، ٩٩، فاركل، وسكوبا، ومعها البطولات 🏆\nحدّث الآن من المتجر واستمتع مع أخوياك',
  },
  beta: {
    msgs: {
      ar: { title: '💛 شكراً لكل من جرّب مجلسك معنا', body: 'النسخة التجريبية تنقفل قريباً. حمّل الرسمية من آبل ستور أو جوجل بلاي وكمّل بنفس حسابك وعملاتك، وإذا نسختك من المتجر فأنت جاهز 👌\nوتابعونا على إنستغرام ومنصة إكس وتليجرام: @playmajlisak' },
      en: { title: '💛 Thank you for testing Majlisk with us', body: 'The test version is closing soon. Get the official version from the App Store or Google Play and carry on with the same account and coins. Already on the store version? You are all set 👌\nFollow us on Instagram, X and Telegram: @playmajlisak' },
      fr: { title: '💛 Merci d’avoir testé Majlisk avec nous', body: 'La version de test ferme bientôt. Téléchargez la version officielle sur l’App Store ou Google Play et continuez avec le même compte et les mêmes pièces. Déjà sur la version du store ? Rien à faire 👌\nSuivez-nous sur Instagram, X et Telegram : @playmajlisak' },
    },
    announce: '💛 شكراً لكل من جرّب مجلسك معنا\nالنسخة التجريبية تنقفل قريباً.\nحمّل النسخة الرسمية من آبل ستور أو جوجل بلاي، وكمّل بنفس حسابك وعملاتك.\nوإذا نسختك من المتجر فأنت جاهز 👌\n\nولا تفوتك الألعاب الجديدة: شطرنج، لونو، ٩٩، فاركل، وسكوبا 🎉\n\n📲 تابعونا عشان يصلكم الجديد\nإنستغرام ومنصة إكس وتليجرام:\n@playmajlisak',
  },
  pool: {
    msgs: {
      ar: { title: '🔥 الطاولة انفرشت… والكور ترتّبت 🎱', body: 'باقي بس تمسك عصاك وتكسر!\nالبلياردو قريباً في مجلسك، لا يسبقونك أخوياك 👀' },
      en: { title: '🔥 The table is set… and the balls are racked 🎱', body: 'All that is left is to grab your cue and break!\nBilliards is coming soon to Majlisk. Don’t let your friends beat you to it 👀' },
      fr: { title: '🔥 La table est prête… et les billes sont en place 🎱', body: 'Il ne reste plus qu’à prendre votre queue et casser !\nLe billard arrive bientôt dans Majlisk. Ne laissez pas vos amis vous devancer 👀' },
    },
    announce: '🔥 الطاولة انفرشت… والكور ترتّبت 🎱\nباقي بس تمسك عصاك وتكسر!\nالبلياردو قريباً في مجلسك، لا يسبقونك أخوياك 👀',
  },
  count: {
    msgs: {
      ar: { title: '😏 مين في أخوياك يقول ما أحد يغلبه؟', body: 'خله يجهّز أعذاره من الحين.\nبدأ العد التنازلي للبلياردو في مجلسك 🎱⏳' },
      en: { title: '😏 Which of your friends says nobody can beat them?', body: 'Tell them to get their excuses ready now.\nThe countdown to billiards in Majlisk has begun 🎱⏳' },
      fr: { title: '😏 Lequel de vos amis se dit imbattable ?', body: 'Qu’il prépare déjà ses excuses.\nLe compte à rebours du billard dans Majlisk a commencé 🎱⏳' },
    },
    announce: '😏 مين في أخوياك يقول ما أحد يغلبه؟\nخله يجهّز أعذاره من الحين…\n\n⏳ بدأ العد التنازلي للبلياردو في مجلسك 🎱\nواحد ضد واحد، والطاولة هي اللي تحكم 🔥\n\nتابعونا عشان ما تفوتك الكسرة الأولى:\nإنستغرام ومنصة إكس وتليجرام\n@playmajlisak',
  },
  live: {
    msgs: {
      ar: { title: '💥 انتهى العد… والبلياردو وصل! 🎱', body: 'خلصت الأعذار، الطاولة تنتظرك.\nحدّث مجلسك الحين واكسر قبل أخوياك 🔥' },
      en: { title: '💥 The countdown is over… billiards is here! 🎱', body: 'No more excuses, the table is waiting.\nUpdate Majlisk now and break before your friends do 🔥' },
      fr: { title: '💥 Le compte à rebours est fini… le billard est là ! 🎱', body: 'Plus d’excuses, la table vous attend.\nMettez Majlisk à jour et cassez avant vos amis 🔥' },
    },
    announce: '💥 انتهى العد التنازلي… والبلياردو وصل! 🎱\n\nوينه اللي يقول ما أحد يغلبه؟ 😏\nخلصت الأعذار، والطاولة تنتظركم.\n\nحدّث مجلسك من آبل ستور أو جوجل بلاي،\nنادِ خويّك، واكسر أول وحدة 🔥\n\n📲 تابعونا، وصوّروا لنا أقوى ضرباتكم:\nإنستغرام ومنصة إكس وتليجرام\n@playmajlisak',
  },
};
const WHICH = process.env.WHICH ?? '';
// «-ad» في آخر الاسم: يبدّل الإعلان داخل التطبيق بس، بدون إشعارات للجوالات
const AD_ONLY = WHICH.endsWith('-ad');
const PICK = ALL[WHICH.replace(/-(ad|drop)$/, '')];
if (!PICK) { console.log('### فشل: اختر الرسالة'); process.exit(1); }
const MSGS = PICK.msgs;
const ANNOUNCE = PICK.announce;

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
  // حذف إعلان من صفحة التنبيهات بس (الإعلان اللي كان فيه هالسطر)
  if (WHICH === 'live-drop') {
    const tok = await accessToken(sa, 'https://www.googleapis.com/auth/userinfo.email');
    const res = await fetch('https://majlisk-api.majlisk.workers.dev/api/admin/push-batch', {
      method: 'POST', headers: { Authorization: `Bearer ${tok}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ dropNote: 'ما لقيت التحديث؟ انتظر شوي' }),
    });
    console.log(`### حذف التنبيه: ${res.status} ${(await res.text()).slice(0, 100)}`);
    if (!res.ok) process.exit(1);
    return;
  }
  const users = await allUsers();
  console.log(`### ${WHICH}: ${MSGS.ar.title}\n${MSGS.ar.body}`);
  console.log(`### داخل التطبيق:\n${ANNOUNCE}`);
  console.log(`### الحسابات: ${users.length}${DRY ? ' (تجربة بدون إرسال)' : ''}`);
  if (DRY) return;
  const tok = await accessToken(sa, 'https://www.googleapis.com/auth/userinfo.email');
  if (AD_ONLY) {
    const res = await fetch('https://majlisk-api.majlisk.workers.dev/api/admin/push-batch', {
      method: 'POST', headers: { Authorization: `Bearer ${tok}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ uids: [], announce: ANNOUNCE }),
    });
    console.log(`### الإعلان بس: ${res.status}`);
    if (!res.ok) process.exit(1);
    return;
  }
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
