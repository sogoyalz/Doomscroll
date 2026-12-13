"""Per-session repetition and diversity analysis of a Doomscroll reels export.

    python research/analyze.py export.csv [--out results.json] [--permutations 2000]
    python research/analyze.py --synthetic [--stickiness 0.3]

Reads only id, sessionId, startedAt, watchDurationMs, category and
measurementVersion. Writes aggregates only (no captions, creators or IDs).
"""
from __future__ import annotations

import argparse
import csv
import json
import statistics
import sys
from collections import defaultdict
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
from doomscroll_research import metrics, permutation, synthetic  # noqa: E402

REQUIRED = {"id", "sessionId", "startedAt", "watchDurationMs", "category"}
SUSTAINED_MS = 3000  # mirrors src/shared/measurement.ts


def load(path: str) -> list[dict]:
    with open(path, newline="", encoding="utf-8") as f:
        rows = list(csv.DictReader(f))
    missing = REQUIRED - set(rows[0] if rows else {})
    if missing:
        raise SystemExit(f"export is missing columns: {sorted(missing)}")
    return rows


def analyze(rows: list[dict], permutations: int, seed: int) -> dict:
    sessions: dict[str, list[dict]] = defaultdict(list)
    for r in rows:
        sessions[r["sessionId"]].append(r)
    out = []
    for i, (sid, rs) in enumerate(sorted(sessions.items())):
        rs.sort(key=lambda r: r["startedAt"])
        labels = [r["category"] or None for r in rs]
        durations = [float(r["watchDurationMs"]) for r in rs]
        sustained = [l for l, d in zip(labels, durations) if d >= SUSTAINED_MS]
        perm = permutation.permutation_test(labels, permutations=permutations, seed=seed + i)
        out.append({
            "session": i,  # index, not the stored id
            "exposures": len(rs),
            "coverage": metrics.coverage(labels),
            "normalized_entropy": metrics.normalized_entropy(labels, miller_madow=True),
            "longest_run": perm["observed"],
            "longest_run_expected_under_shuffle": perm["expected"],
            "longest_run_p": perm["p_value"],
            "shares_all_exposures": metrics.shares(labels),
            "shares_sustained": metrics.shares(sustained),
            "shares_duration_weighted": metrics.weighted_shares(labels, durations),
            "legacy_measurement_rows": sum(1 for r in rs if str(r.get("measurementVersion", "1")) in ("", "1")),
        })
    ps = [s["longest_run_p"] for s in out if s["longest_run_p"] is not None]
    return {
        "sessions": out,
        "summary": {
            "sessions": len(out),
            "exposures": sum(s["exposures"] for s in out),
            "median_coverage": statistics.median([s["coverage"] for s in out if s["coverage"] is not None]) if out else None,
            "share_sessions_p_below_0.05": (sum(p < 0.05 for p in ps) / len(ps)) if ps else None,
            "note": "Per-session p-values are exploratory; correct for multiple sessions before any claim.",
        },
    }


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("export", nargs="?")
    ap.add_argument("--synthetic", action="store_true")
    ap.add_argument("--stickiness", type=float, default=0.0)
    ap.add_argument("--permutations", type=int, default=2000)
    ap.add_argument("--seed", type=int, default=20261213)
    ap.add_argument("--out")
    a = ap.parse_args()
    if a.synthetic:
        rows, source = synthetic.generate(seed=a.seed, stickiness=a.stickiness), "SYNTHETIC"
    elif a.export:
        rows, source = load(a.export), "export"
    else:
        ap.error("give an export CSV or --synthetic")
    result = {"source": source, "seed": a.seed, **analyze(rows, a.permutations, a.seed)}
    text = json.dumps(result, indent=2)
    if a.out:
        Path(a.out).write_text(text)
    print(json.dumps({"source": source, **result["summary"]}, indent=2))


if __name__ == "__main__":
    main()
