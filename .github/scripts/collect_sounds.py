"""يجمع أصواتاً مرشحة لفئات جديدة (للاستماع والاختيار فقط — لا يغيّر أصوات اللعبة):
  table-change: تغيير اللعبة داخل الطاولة (باب ينفتح، صرير، انتقال)
  domino-jalla: جلّة الدومينو (قريب من صوت «غير مسموح» وما حوله)
  qaid-right: التسجيلة صحيحة
  qaid-wrong: التسجيلة غلط
المصادر: Kenney (CC0)، و Mixkit (رخصة Mixkit المجانية).
الناتج في public/sounds/candidates/ مع catalog.json.
"""
import html, json, os, re, subprocess, urllib.request, zipfile

OUT = 'public/sounds/candidates'
TMP = '/tmp/cand-src'
UA = {'User-Agent': 'Mozilla/5.0 (compatible; majlisk-sound-candidates)'}
os.makedirs(OUT, exist_ok=True)
os.makedirs(TMP, exist_ok=True)
catalog = []
count = {}

def get(url):
    with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=60) as r:
        return r.read()

def to_mp3(src, name, seconds=4):
    subprocess.run(['ffmpeg', '-nostdin', '-loglevel', 'error', '-y', '-i', src, '-t', str(seconds),
                    '-ac', '1', '-ar', '44100', '-b:a', '64k', f'{OUT}/{name}.mp3'], check=True)
    return f'{name}.mp3'

def add(cat, title, path, source, lic, limit=14):
    if count.get(cat, 0) >= limit:
        return
    count[cat] = count.get(cat, 0) + 1
    catalog.append({'cat': cat, 'title': title, 'file': path, 'source': source, 'license': lic})

# ───── Kenney (CC0) ─────
KENNEY = {
    'rpg-audio': [('table-change', r'^(doorOpen|doorClose|creak|metalLatch)')],
    'interface-sounds': [
        ('table-change', r'^(open_00|maximize_00|switch_00)'),
        ('domino-jalla', r'^(error_00|back_00|glitch_00|scratch_00)'),
        ('qaid-right', r'^(confirmation_00|glass_00)'),
        ('qaid-wrong', r'^(error_00|minimize_00)'),
    ],
    'digital-audio': [
        ('qaid-right', r'^(powerUp|threeTone)'),
        ('qaid-wrong', r'^(lowDown|phaserDown)'),
        ('domino-jalla', r'^(pepSound|lowRandom)'),
    ],
    'impact-sounds': [('domino-jalla', r'^(impactWood_heavy|impactPlank_medium)')],
}
for pack, rules in KENNEY.items():
    try:
        page = get(f'https://kenney.nl/assets/{pack}').decode('utf-8', 'replace')
        z = re.search(rf'https://kenney\.nl/media/pages/assets/{pack}/[^"]+\.zip', page).group(0)
        local = f'{TMP}/{pack}.zip'
        open(local, 'wb').write(get(z))
        zipfile.ZipFile(local).extractall(f'{TMP}/{pack}')
    except Exception as e:
        print('kenney skip', pack, e)
        continue
    oggs = []
    for root, _, names in os.walk(f'{TMP}/{pack}'):
        oggs += [os.path.join(root, x) for x in names if x.lower().endswith('.ogg')]
    for cat, pattern in rules:
        for f in sorted(x for x in oggs if re.search(pattern, os.path.basename(x)))[:6]:
            base = os.path.splitext(os.path.basename(f))[0]
            add(cat, base, to_mp3(f, f'k-{cat}-{base}'), 'Kenney', 'CC0')

# ───── Mixkit: صفحة كل فئة ─────
MIXKIT = {
    'table-change': ['door', 'whoosh', 'transition'],
    'domino-jalla': ['error', 'wrong'],
    'qaid-right': ['correct', 'success'],
    'qaid-wrong': ['wrong', 'fail', 'buzzer'],
}
seen = set()
for cat, slugs in MIXKIT.items():
    for slug in slugs:
        try:
            page = get(f'https://mixkit.co/free-sound-effects/{slug}/').decode('utf-8', 'replace')
        except Exception as e:
            print('mixkit skip', slug, e)
            continue
        n = 0
        for c in re.split(r'(?=<div[^>]+class="[^"]*item-grid__item)', page):
            m = re.search(r'https://assets\.mixkit\.co/active_storage/sfx/(\d+)/\1-preview\.mp3', c)
            t = re.search(r'item-grid-card__title[^>]*>\s*([^<]+?)\s*<', c)
            if not m or m.group(0) in seen:
                continue
            seen.add(m.group(0))
            local = f'{TMP}/mixkit-{m.group(1)}.mp3'
            try:
                open(local, 'wb').write(get(m.group(0)))
                add(cat, html.unescape(t.group(1)) if t else f'Mixkit {m.group(1)}', to_mp3(local, f'm-{cat}-{m.group(1)}'), 'Mixkit', 'Mixkit License')
            except Exception as e:
                print('mixkit fail', m.group(0), e)
                continue
            n += 1
            if n >= 5:
                break
        print('mixkit', slug, n)

json.dump(catalog, open(f'{OUT}/catalog.json', 'w'), ensure_ascii=False, indent=1)
print('total', len(catalog), count)
