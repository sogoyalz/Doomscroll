"""Collect short public recordings for scripts/compare-speech.mjs.

    python3 scripts/collect-speech.py .dev/speech

Needs numpy and ffmpeg. Research tool: nothing here is part of the extension, and
the recordings stay out of the repository. Sources and sizes are listed in
docs/research/SMALL_SPEECH_MODEL.md.
"""
import concurrent.futures as pool
import io, json, pathlib, random, re, subprocess, sys, tarfile, threading, time, urllib.parse, urllib.request
import numpy as np

OUT = pathlib.Path(sys.argv[1])
RATE, SHORT, LONG = 16000, 2.1, 5.1
SEED = 20261223
API = 'https://datasets-server.huggingface.co/'
FLEURS = 'https://huggingface.co/datasets/google/fleurs/resolve/70bb2e84b976b7e960aa89f1c648e09c59f894dd/data/'
EDACC, VOICE = 'edinburghcstr/edacc', 'DTU54DL/common-accent'
MUSIC = 'benjamin-paine/free-music-archive-commercial-16khz-full'
INDIAN = 'India and South Asia (India, Pakistan, Sri Lanka)'


GATE = threading.Lock()


def fetch(url, tries=6):
    for n in range(tries):
        try:
            return urllib.request.urlopen(url, timeout=90).read()
        except Exception as problem:
            if n == tries - 1:
                raise
            wait = getattr(problem, 'headers', None) and problem.headers.get('Retry-After')
            time.sleep(min(float(wait), 120) if wait and wait.isdigit() else 5 * 2 ** n)


def rows(dataset, split, offset, length=100, where=None):
    q = dict(dataset=dataset, config='default', split=split, offset=offset, length=length)
    if where:
        q['where'] = where
    with GATE:  # one page at a time: the server limits how often it can be asked
        time.sleep(1)
        return json.loads(fetch(API + ('filter?' if where else 'rows?') + urllib.parse.urlencode(q)))


def decode(data, start=None, seconds=None):
    cut = (['-ss', str(start)] if start else []) + (['-t', str(seconds)] if seconds else [])
    raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', 'pipe:0', *cut, '-f', 's16le', '-ac', '1', '-ar', str(RATE), '-'],
                         input=data, capture_output=True).stdout
    return np.frombuffer(raw, dtype='<i2')


def fits(sound):
    return SHORT <= len(sound) / RATE <= LONG and np.abs(sound).max() > 300


def spoken(text):
    clean = re.sub(r'<(LAUGH|LAUGHTER|BREATH|CLICK|COUGH|LIPSMACK)>', ' ', text.upper())
    return None if '<' in clean or 'IGNORE_TIME' in clean or len(clean.split()) < 4 else ' '.join(clean.split())


def sentences(items, wanted):
    """Download in the shuffled order and keep the first clips that fit."""
    kept = []
    for at in range(0, len(items), 24):
        with pool.ThreadPoolExecutor(8) as team:
            for (text, _), sound in zip(items[at:at + 24], team.map(lambda i: decode(fetch(i[1])), items[at:at + 24])):
                if fits(sound) and len(kept) < wanted:
                    kept.append((sound, text))
        if len(kept) >= wanted:
            break
    return kept


def edacc(split, indian, wanted, rng):
    where = '"accent"=\'Indian English\'' if indian else '"accent"<>\'Indian English\''
    total = rows(EDACC, split, 0, 1, where)['num_rows_total']
    offsets = range(0, total, 100)
    # Links to the sound expire, so take a page, then its sound, in a shuffled order.
    kept, pages = [], rng.sample(list(offsets), len(offsets))
    share = wanted if indian else max(4, wanted // 12)
    for offset in pages:
        page = [(spoken(r['row']['text']), r['row']['audio'][0]['src']) for r in rows(EDACC, split, offset, 100, where)['rows']]
        page = [i for i in page if i[0]]
        rng.shuffle(page)
        kept += sentences(page, min(share, wanted - len(kept)))
        if len(kept) >= wanted:
            break
    return kept


def voice(split, wanted, rng):
    kept, seen = [], set()
    total = rows(VOICE, split, 0, 1)['num_rows_total']
    offsets = list(range(0, total, 100))
    for offset in rng.sample(offsets, len(offsets)):
        page = []
        for r in rows(VOICE, split, offset)['rows']:
            text = spoken(r['row']['sentence'])
            if r['row']['accent'] == INDIAN and text and text not in seen:
                seen.add(text)
                page.append((text, r['row']['audio'][0]['src']))
        rng.shuffle(page)
        kept += sentences(page, min(12, wanted - len(kept)))
        if len(kept) >= wanted:
            break
    return kept


def fleurs(language, split, wanted, rng):
    kept = []
    with urllib.request.urlopen(f'{FLEURS}{language}/audio/{split}.tar.gz', timeout=120) as web:
        with tarfile.open(fileobj=web, mode='r|gz') as box:
            for item in box:
                if not item.isfile():
                    continue
                sound = decode(box.extractfile(item).read())
                size = int(rng.uniform(SHORT, LONG) * RATE)
                if len(sound) < size + RATE:
                    continue
                start = rng.randrange(RATE // 2, len(sound) - size - RATE // 2 + 1)
                piece = sound[start:start + size]
                if fits(piece):
                    kept.append((piece, ''))
                if len(kept) >= wanted:
                    return kept
    return kept


def music(first, wanted, rng):
    kept = []
    for offset in rng.sample(range(first, first + 4000, 10), wanted):
        for item in rng.sample(rows(MUSIC, 'train', offset, 10)['rows'], 5):
            sound = decode(fetch(item['row']['audio'][0]['src']), rng.uniform(15, 40), rng.uniform(SHORT, LONG))
            if fits(sound):
                kept.append((sound, ''))
            if len(kept) >= wanted:
                return kept
    return kept


def mixed(speech, tunes, wanted, rng):
    kept = []
    for sound, text in rng.sample(speech, min(wanted, len(speech))):
        tune = np.resize(rng.choice(tunes)[0], len(sound)).astype(float)
        voice_ = sound.astype(float)
        gain = np.sqrt((voice_ ** 2).mean() / max((tune ** 2).mean(), 1)) * 10 ** (-10 / 20)
        kept.append((np.clip(voice_ + tune * gain, -32768, 32767).astype('<i2'), text))
    return kept


SETS = {
    'first': dict(edacc='validation', voice='train', fleurs='dev', tunes=0, indian=120, sentences=80, other=80, hi=60, more=20, music=40, mix=60),
    'second': dict(edacc='test', voice='test', fleurs='test', tunes=4400, indian=150, sentences=100, other=100, hi=100, more=30, music=60, mix=80),
}


def build(name):
    plan = SETS[name]
    folder = OUT / name
    folder.mkdir(parents=True, exist_ok=True)
    seed = lambda part: random.Random(f'{SEED}-{name}-{part}')
    jobs = {
        'indian-talk': lambda: edacc(plan['edacc'], True, plan['indian'], seed('indian')),
        'indian-sentences': lambda: voice(plan['voice'], plan['sentences'], seed('voice')),
        'other-talk': lambda: edacc(plan['edacc'], False, plan['other'], seed('other')),
        'hindi': lambda: fleurs('hi_in', plan['fleurs'], plan['hi'], seed('hi')),
        'punjabi': lambda: fleurs('pa_in', plan['fleurs'], plan['more'], seed('pa')),
        'tamil': lambda: fleurs('ta_in', plan['fleurs'], plan['more'], seed('ta')),
        'music': lambda: music(plan['tunes'], plan['music'], seed('music')),
    }

    def group(part):
        """Finished groups are kept, so an interrupted run can go on."""
        listing = folder / f'{part}.json'
        if listing.exists():
            return [(np.frombuffer((folder / c['file']).read_bytes(), dtype='<i2'), c['text']) for c in json.loads(listing.read_text())]
        items = jobs[part]()
        clips = []
        for n, (sound, text) in enumerate(items):
            file = f'{part}-{n:03}.pcm'
            (folder / file).write_bytes(sound.astype('<i2').tobytes())
            clips.append(dict(file=file, group=part, seconds=round(len(sound) / RATE, 2), text=text))
        listing.write_text(json.dumps(clips, indent=1))
        print(name, part, len(items), flush=True)
        return items

    with pool.ThreadPoolExecutor(7) as team:
        groups = dict(zip(list(jobs), team.map(group, list(jobs))))
    speech = groups['indian-talk'] + groups['indian-sentences'] + groups['other-talk']
    jobs['with-music'] = lambda: mixed(speech, groups['music'], plan['mix'], seed('mix'))
    group('with-music')
    clips = [c for part in jobs for c in json.loads((folder / f'{part}.json').read_text())]
    (folder / 'clips.json').write_text(json.dumps(clips, indent=1))


if __name__ == '__main__':
    for name in sys.argv[2:] or SETS:
        build(name)
