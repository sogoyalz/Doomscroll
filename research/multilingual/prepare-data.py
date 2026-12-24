"""Fetches the pinned models and open word data into one folder, and keeps only what run.mjs reads.

    python3 research/multilingual/prepare-data.py .dev/multi

Standard library only. Files already there are checked, not fetched again. Nothing
from it is committed. Sources, all ungated:
- COMI-LINGUA (CC-BY-4.0): Hindi and English sentences, a language for each word from three
  annotators, and translations. Mostly news, not captions.
- Aksharantar, Hindi (CC-BY and CC0): words in both scripts.
- The encoders in encoders.json and scripts/encoder-models.json.
"""
import collections
import csv
import hashlib
import json
import re
import sys
import urllib.request
import zipfile
from pathlib import Path

HUB = 'https://huggingface.co'
COMI = f'{HUB}/datasets/LingoIITGN/COMI-LINGUA/resolve/0214cb358e59e36da60e01d3d59ddd24df897749'
DATA = {
    'comi/LID_train.csv': (f'{COMI}/LID_train.csv', 'd17e256c92604bbadd4fcbcc7e82035985349551f9889e39afabbde8be8bc85f'),
    'comi/LID_test.csv': (f'{COMI}/LID_test.csv', 'decd0dfd90c03f4366af82360e4b52d01214435beb5e1b519784bd294770faa2'),
    'comi/MT_test.csv': (f'{COMI}/MT_test.csv', '4160eb08b8db47fcc8925791c523746a73ea645b4b6c2f04f1fc0593f9e3c3e8'),
    'words/hin.zip': (f'{HUB}/datasets/ai4bharat/Aksharantar/resolve/e418c1fc928d9f5393af33268472cf20c1891be8/hin.zip',
                      '208c2d1b128234e6dc777b750779b4f5e6214ab43244039349b530bf9868bdaf'),
}
ENCODERS = ('multilingual-e5-small', 'paraphrase-multilingual-MiniLM-L12-v2', 'indic-e5-small', 'hinglish-embed-small')
ROOT = Path(__file__).resolve().parents[2]
TAG = re.compile(r"""\{'key': ['"]([A-Za-z]+)['"], 'value': '(\w+)', 'index': (\d+)\}""")


def fetch(file, url, expected):
    if not file.exists():
        file.parent.mkdir(parents=True, exist_ok=True)
        urllib.request.urlretrieve(url, file)
    if hashlib.sha256(file.read_bytes()).hexdigest() != expected:
        sys.exit(f'{file} is not the pinned file')


def rows(file):
    csv.field_size_limit(10**9)
    with open(file, encoding='utf-8-sig', newline='') as stream:
        yield from csv.DictReader(stream)


def tagged(file):
    """[word, times English, times Hindi] for words in Latin letters, where two of three annotators agree."""
    counts = collections.defaultdict(lambda: [0, 0])
    for row in rows(file):
        votes = collections.defaultdict(list)
        for name, text in row.items():
            if name.startswith('Annotated'):
                for word, tag, at in TAG.findall(text or ''):
                    votes[word.lower(), at].append(tag)
        for (word, _), tags in votes.items():
            for i, tag in enumerate(('en', 'hi')):
                counts[word][i] += tags.count(tag) >= 2
    return sorted([w, *c] for w, c in counts.items() if sum(c))


def sentences(file):
    """Up to 500 sentences of 4 to 20 words in English, Devanagari and Latin letters, as one annotator left them."""
    out = {}
    for row in rows(file):
        en, roman, hi = ((row[f'Annotator_1_{k}_translation'] or '').strip() for k in ('en', 'RH', 'DH'))
        devanagari = lambda text: bool(re.search('[\u0900-\u097f]', text))
        if 4 <= len(en.split()) <= 20 and roman and devanagari(hi) and not devanagari(en + roman):
            out.setdefault(en.lower(), {'en': en, 'hi': hi, 'roman': roman})
    for form in ('hi', 'roman'):
        out = {v[form].lower(): v for v in out.values()}
    ordered = sorted(out.values(), key=lambda v: hashlib.sha256(v['en'].encode()).hexdigest())
    return ordered[:500]


def main(folder):
    for name, (url, expected) in DATA.items():
        fetch(folder / name, url, expected)
    with zipfile.ZipFile(folder / 'words/hin.zip') as archive:
        for part in ('train', 'valid', 'test'):
            archive.extract(f'hin_{part}.json', folder / 'words')
    pinned = json.loads((ROOT / 'scripts/encoder-models.json').read_text()) | json.loads((ROOT / 'research/multilingual/encoders.json').read_text())
    for name in ENCODERS:
        spec = pinned[name]
        for file, expected in spec['files'].items():
            fetch(folder / 'set' / name / file, f"{HUB}/{spec['repository']}/resolve/{spec['revision']}/{file}", expected)
    words = {part: tagged(folder / f'comi/LID_{part}.csv') for part in ('train', 'test')}
    (folder / 'words/tagged.json').write_text(json.dumps(words))
    (folder / 'words/sentences.json').write_text(json.dumps(sentences(folder / 'comi/MT_test.csv'), ensure_ascii=False))
    print({k: len(v) for k, v in words.items()}, 'tagged words')


if __name__ == '__main__':
    main(Path(sys.argv[1]))
