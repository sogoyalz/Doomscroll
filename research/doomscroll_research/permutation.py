"""Within-session permutation baseline for repetition (RQ2).

Null hypothesis: given the session's own category counts, the order is
exchangeable. Shuffling preserves the counts, so a small p-value says the
sequence is more clustered than its own mix implies — NOT that a recommender
"caused" it (user behaviour, creator batches and Instagram's ranking all
produce clustering). Adjacent reels are not independent in reality, which is
exactly what this tests; it cannot say why.
"""
from __future__ import annotations

import random
from typing import Callable, Optional, Sequence

from .metrics import Label, longest_run


def permutation_test(
    labels: Sequence[Label],
    statistic: Callable[[Sequence[Label]], float] = longest_run,
    permutations: int = 2000,
    seed: int = 0,
) -> dict:
    """One-sided empirical p = (1 + #{null ≥ observed}) / (1 + permutations).

    Unlabelled exposures keep their positions; only labelled ones are shuffled.
    """
    labelled_positions = [i for i, l in enumerate(labels) if l is not None]
    observed = statistic(labels)
    if len(labelled_positions) < 2:
        return {"observed": observed, "expected": None, "p_value": None, "permutations": 0}
    rng = random.Random(seed)
    values = [labels[i] for i in labelled_positions]
    at_least, total = 0, 0.0
    work = list(labels)
    for _ in range(permutations):
        rng.shuffle(values)
        for pos, v in zip(labelled_positions, values):
            work[pos] = v
        s = statistic(work)
        total += s
        at_least += s >= observed
    return {
        "observed": observed,
        "expected": total / permutations,
        "p_value": (1 + at_least) / (1 + permutations),
        "permutations": permutations,
    }
