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
SOURCE = {
    'config.json': '69137736cab8b8903a07fe8afaafdda25aac55415a12a55d1bffa9f581abf959',
    'tokenizer.json': '0b44a9d7b51c3c62626640cda0e2c2f70fdacdc25bbbd68038369d14ebdf4c39',
    'tokenizer_config.json': 'a1d6bc8734a6f635dc158508bef000f8e2e5a759c7d92f984b2c86e5ff53425b',
    'onnx/model.onnx': 'ca456c06b3a9505ddfd9131408916dd79290368331e7d76bb621f1cba6bc8665',
}
QUANTIZED = 'f96cd792597e0b3eb5d34225936bdb4fbc0c6f89a652b21f4b0d323b4e78cb9c'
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
