"""Download, 8-bit numbers, fewer words: called by make-small-encoder.sh.

The settings are the ones that give exactly the numbers of the converted copy
used until now, whose licence was never stated.
"""
import hashlib
import json
import subprocess
import sys
import urllib.request
from pathlib import Path

NAME = 'multilingual-e5-small-en-hi-original'
LATIN = 75000
REPOSITORY = 'https://huggingface.co/intfloat/multilingual-e5-small/resolve'
REVISION = '614241f622f53c4eeff9890bdc4f31cfecc418b3'  # MIT, read 23 December 2026
SOURCE = json.loads(Path(__file__).with_name('original-files.json').read_text(encoding='utf-8'))
QUANTIZED = SOURCE.pop('onnx/model_quantized.onnx')
ROOT = Path(__file__).resolve().parents[2]


def sha256(file):
    digest = hashlib.sha256()
    with open(file, 'rb') as stream:
        while block := stream.read(1 << 20):
            digest.update(block)
    return digest.hexdigest()


def check(file, expected):
    if sha256(file) != expected:
        sys.exit(f'{file.name} is not the pinned file')


def main(folder):
    from onnxruntime.quantization import QuantType, quantize_dynamic

    source, target = folder / 'original', folder / NAME
    (source / 'onnx').mkdir(parents=True)
    for name, expected in SOURCE.items():
        urllib.request.urlretrieve(f'{REPOSITORY}/{REVISION}/{name}', source / name)
        check(source / name, expected)
    quantized = source / 'onnx/model_quantized.onnx'
    quantize_dynamic(source / 'onnx/model.onnx', quantized, weight_type=QuantType.QInt8, per_channel=True,
                     reduce_range=True, extra_options={'MatMulConstBOnly': True})
    check(quantized, QUANTIZED)
    subprocess.run([sys.executable, ROOT / 'scripts/shrink-encoder.py', source, target, '--latin', str(LATIN)], check=True)
    pinned = json.loads((ROOT / 'scripts/small-encoder.json').read_text(encoding='utf-8'))[NAME]['files']
    for name, expected in pinned.items():
        print(sha256(target / name), name)
        check(target / name, expected)
    print(f'every file is the pinned one: {target}')


if __name__ == '__main__':
    main(Path(sys.argv[1]))
