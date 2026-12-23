"""Makes a small copy of a multilingual sentence model by dropping words of other languages.

    python scripts/shrink-encoder.py SOURCE_FOLDER TARGET_FOLDER [--latin 30000]

Needs `pip install onnx numpy`. Research tool: nothing here is part of the extension.

Most of such a model is one table with a row for each of 250,000 word pieces in
about 100 languages. Rows are removed and nothing is recalculated, so a caption
made only of kept pieces gets the same numbers as before, bit for bit. Another
word is spelled with smaller kept pieces, or becomes "unknown".

Kept: digits, punctuation, emoji, every Devanagari piece, every short piece of
plain Latin letters (so any English or Hinglish word can still be spelled), and
the --latin most frequent plain Latin pieces. The file lists pieces from most to
least frequent, over all its languages together.
"""
import argparse
import json
import re
import unicodedata
from pathlib import Path

SHORT = 2


def script_of(piece):
    """'plain' for a-z only, 'devanagari', 'none' without letters, else 'other'."""
    found = set()
    for ch in piece.replace('▁', ''):
        if unicodedata.category(ch)[0] not in 'LM':
            continue
        if re.fullmatch('[A-Za-z]', ch):
            found.add('plain')
        elif 'DEVANAGARI' in unicodedata.name(ch, ''):
            found.add('devanagari')
        elif unicodedata.category(ch) in ('Mn', 'Me') and not found:
            found.add('none')  # emoji joiners and variation marks
        else:
            return 'other'
    found.discard('none')
    if not found:
        return 'none'
    return found.pop() if len(found) == 1 else 'other'


def pieces_to_keep(vocab, special, latin):
    """Indexes into vocab, in their old order."""
    keep, used = [], 0
    for i, (piece, _) in enumerate(vocab):
        script = script_of(piece)
        if i in special or script in ('none', 'devanagari'):
            keep.append(i)
        elif script == 'plain':
            used += 1
            if used <= latin or len(piece.replace('▁', '')) <= SHORT:
                keep.append(i)
    return keep


def shrink_tokenizer(tokenizer, latin):
    model = tokenizer['model']
    if model['type'] != 'Unigram':
        raise ValueError('only Unigram vocabularies are supported')
    special = {t['id'] for t in tokenizer['added_tokens']}
    keep = pieces_to_keep(model['vocab'], special, latin)
    new_id = {old: new for new, old in enumerate(keep)}
    model['vocab'] = [model['vocab'][i] for i in keep]
    model['unk_id'] = new_id[model['unk_id']]
    for token in tokenizer['added_tokens']:
        token['id'] = new_id[token['id']]
    for token in tokenizer['post_processor']['special_tokens'].values():
        token['ids'] = [new_id[i] for i in token['ids']]
    return tokenizer, keep


def shrink_table(model, keep):
    """Drops rows of the one table that input_ids look up."""
    from onnx import numpy_helper

    [lookup] = [n for n in model.graph.node if n.op_type == 'Gather' and n.input[1] == 'input_ids']
    if sum(lookup.input[0] in n.input for n in model.graph.node) != 1:
        raise ValueError('the word table is used in more than one place')
    [table] = [t for t in model.graph.initializer if t.name == lookup.input[0]]
    table.CopyFrom(numpy_helper.from_array(numpy_helper.to_array(table)[keep], table.name))
    return model


def main():
    import onnx

    parser = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    parser.add_argument('source', type=Path)
    parser.add_argument('target', type=Path)
    parser.add_argument('--latin', type=int, default=30000)
    args = parser.parse_args()
    if args.target.exists():
        parser.error('the target folder already exists')
    read = lambda name: json.loads((args.source / name).read_text(encoding='utf-8'))
    tokenizer, keep = shrink_tokenizer(read('tokenizer.json'), args.latin)
    model = shrink_table(onnx.load(args.source / 'onnx/model_quantized.onnx'), keep)
    onnx.checker.check_model(model)
    (args.target / 'onnx').mkdir(parents=True)
    onnx.save(model, args.target / 'onnx/model_quantized.onnx')
    write = lambda name, value: (args.target / name).write_text(
        json.dumps(value, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
    write('tokenizer.json', tokenizer)
    write('tokenizer_config.json', read('tokenizer_config.json'))
    write('config.json', {**read('config.json'), 'vocab_size': len(keep)})
    size = sum(f.stat().st_size for f in args.target.rglob('*') if f.is_file())
    print(f'{len(keep)} pieces kept, {size / 1e6:.1f} MB')


if __name__ == '__main__':
    main()
