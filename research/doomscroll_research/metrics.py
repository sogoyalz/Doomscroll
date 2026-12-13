"""Sequence and diversity metrics over one session's category sequence.

Observation unit: one exposure (a row of the reels export). ``None`` means the
reel had no usable text (unclassified). Every function defines its empty-input
result instead of raising, and none treats ``None`` as a category.
"""
from __future__ import annotations

import math
from collections import Counter
from typing import Iterable, Optional, Sequence

Label = Optional[str]


def coverage(labels: Sequence[Label]) -> Optional[float]:
    """Share of exposures with a usable label. Report it beside every metric."""
    return None if not labels else sum(l is not None for l in labels) / len(labels)


def shares(labels: Iterable[Label]) -> dict[str, float]:
    """Category share among labelled exposures (unlabelled excluded)."""
    counts = Counter(l for l in labels if l is not None)
    total = sum(counts.values())
    return {} if total == 0 else {c: n / total for c, n in counts.items()}


def weighted_shares(labels: Sequence[Label], durations_ms: Sequence[float]) -> dict[str, float]:
    """Category share weighted by focused duration (RQ3: served vs. watched)."""
    weights: Counter = Counter()
    for label, d in zip(labels, durations_ms):
        if label is not None and d > 0:
            weights[label] += d
    total = sum(weights.values())
    return {} if total == 0 else {c: w / total for c, w in weights.items()}


def normalized_entropy(labels: Iterable[Label], k: Optional[int] = None, miller_madow: bool = False) -> Optional[float]:
    """Shannon entropy / log(K), in [0, 1].

    K is the taxonomy size if given, else the observed number of categories.
    Small samples bias entropy downward; ``miller_madow`` adds (m-1)/(2n).
    Undefined (None) for no labels or K < 2.
    """
    counts = Counter(l for l in labels if l is not None)
    n = sum(counts.values())
    k = k or len(counts)
    if n == 0 or k < 2:
        return None
    h = -sum((c / n) * math.log(c / n) for c in counts.values())
    if miller_madow:
        h += (len(counts) - 1) / (2 * n)
    return min(1.0, h / math.log(k))


def run_lengths(labels: Sequence[Label]) -> list[tuple[str, int]]:
    """Consecutive same-category runs. Unlabelled exposures neither extend nor
    break a run — the same rule the extension's streak counter uses."""
    runs: list[tuple[str, int]] = []
    for label in labels:
        if label is None:
            continue
        if runs and runs[-1][0] == label:
            runs[-1] = (label, runs[-1][1] + 1)
        else:
            runs.append((label, 1))
    return runs


def longest_run(labels: Sequence[Label], category: Optional[str] = None) -> int:
    lengths = [n for c, n in run_lengths(labels) if category is None or c == category]
    return max(lengths, default=0)


def transition_matrix(labels: Sequence[Label]) -> dict[str, dict[str, float]]:
    """First-order P(next | current) over consecutive labelled exposures."""
    seq = [l for l in labels if l is not None]
    counts: dict[str, Counter] = {}
    for a, b in zip(seq, seq[1:]):
        counts.setdefault(a, Counter())[b] += 1
    return {a: {b: n / sum(row.values()) for b, n in row.items()} for a, row in counts.items()}
