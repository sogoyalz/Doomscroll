import math
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from doomscroll_research import metrics, permutation, synthetic  # noqa: E402


def test_empty_inputs_are_defined():
    assert metrics.coverage([]) is None
    assert metrics.shares([]) == {}
    assert metrics.normalized_entropy([]) is None
    assert metrics.longest_run([]) == 0
    assert metrics.transition_matrix([]) == {}


def test_entropy_bounds_and_known_values():
    assert metrics.normalized_entropy(["a", "b", "a", "b"]) == 1.0
    assert metrics.normalized_entropy(["a", "a", "a"], k=4) == 0.0
    h = metrics.normalized_entropy(["a", "a", "b", "c"], k=3)
    expected = -(0.5 * math.log(0.5) + 2 * 0.25 * math.log(0.25)) / math.log(3)
    assert abs(h - expected) < 1e-12
    assert 0 <= metrics.normalized_entropy(["a", "b", "c"], miller_madow=True) <= 1


def test_runs_skip_unlabelled_like_the_extension():
    seq = ["sad", None, "sad", "food", "sad", "sad", "sad"]
    assert metrics.run_lengths(seq) == [("sad", 2), ("food", 1), ("sad", 3)]
    assert metrics.longest_run(seq) == 3
    assert metrics.longest_run(seq, "food") == 1


def test_shares_and_weighting():
    labels = ["a", "b", None, "a"]
    assert metrics.shares(labels) == {"a": 2 / 3, "b": 1 / 3}
    assert metrics.coverage(labels) == 0.75
    w = metrics.weighted_shares(labels, [1000, 3000, 9999, 0])
    assert w == {"a": 0.25, "b": 0.75}


def test_transitions_sum_to_one():
    t = metrics.transition_matrix(["a", "b", "a", "a", None, "b"])
    for row in t.values():
        assert abs(sum(row.values()) - 1) < 1e-12


def test_permutation_is_seeded_and_detects_clustering():
    clustered = ["a"] * 10 + ["b"] * 10
    r1 = permutation.permutation_test(clustered, permutations=500, seed=1)
    r2 = permutation.permutation_test(clustered, permutations=500, seed=1)
    assert r1 == r2
    assert r1["observed"] == 10 and r1["p_value"] < 0.01
    alternating = ["a", "b"] * 10
    assert permutation.permutation_test(alternating, permutations=500, seed=1)["p_value"] > 0.5


def test_permutation_keeps_unlabelled_positions_and_counts():
    seen = []
    def stat(seq):
        seen.append(list(seq))
        return 0
    permutation.permutation_test(["a", None, "b", "a"], statistic=stat, permutations=20, seed=2)
    for seq in seen:
        assert seq[1] is None and sorted(x for x in seq if x) == ["a", "a", "b"]


def test_synthetic_rows_are_marked():
    rows = synthetic.generate(sessions=2, length=5, seed=3)
    assert len(rows) == 10 and all(r["id"].startswith("SYNTHETIC-") for r in rows)
    assert all(250 <= r["watchDurationMs"] <= 600_000 for r in rows)
