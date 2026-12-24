"""The word table loses rows and nothing else (scripts/shrink-encoder.py). Made-up vocabulary."""
import importlib.util
from pathlib import Path

spec = importlib.util.spec_from_file_location(
    'shrink', Path(__file__).parents[2] / 'scripts' / 'shrink-encoder.py')
shrink = importlib.util.module_from_spec(spec)
spec.loader.exec_module(shrink)

PIECES = ['<s>', '<pad>', '</s>', '<unk>', '▁', '▁the', '▁घर', '▁дом', 'é', '▁recipe', '家', '😂', '▁zyx', 'q', '123', '<mask>']


def tokenizer():
    special = [(0, '<s>'), (1, '<pad>'), (2, '</s>'), (3, '<unk>'), (15, '<mask>')]
    return {
        'added_tokens': [{'id': i, 'content': c} for i, c in special],
        'post_processor': {'special_tokens': {'<s>': {'ids': [0]}, '</s>': {'ids': [2]}}},
        'model': {'type': 'Unigram', 'unk_id': 3, 'vocab': [[p, -float(i)] for i, p in enumerate(PIECES)]},
    }


def test_scripts():
    assert [shrink.script_of(p) for p in ['▁the', '▁घर', '▁дом', 'é', '😂', '❤️', 'aघ']] == [
        'plain', 'devanagari', 'other', 'other', 'none', 'none', 'other']


def test_keeps_the_wanted_pieces_in_order_and_renumbers():
    small, keep = shrink.shrink_tokenizer(tokenizer(), latin=2)
    kept = [p for p, _ in small['model']['vocab']]
    # "▁zyx" is past the limit of two frequent pieces; "q" stays so that words can be spelled.
    assert kept == [p for p in PIECES if p not in ('▁дом', 'é', '家', '▁zyx')]
    assert [PIECES[i] for i in keep] == kept
    assert {t['content']: kept.index(t['content']) for t in small['added_tokens']} == {
        t['content']: t['id'] for t in small['added_tokens']}
    assert small['model']['unk_id'] == 3
    assert all(score == -float(PIECES.index(p)) for p, score in small['model']['vocab'])
