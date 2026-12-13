"""Synthetic sessions in the extension's reels-export schema. Clearly marked:
every row's id starts with ``SYNTHETIC-`` and captions are placeholders."""
from __future__ import annotations

import random
from datetime import datetime, timedelta, timezone

CATEGORIES = ["sad", "joyful", "romantic", "motivational", "comedy", "music", "food", "neutral", None]
WEIGHTS = [0.08, 0.04, 0.05, 0.05, 0.2, 0.18, 0.12, 0.04, 0.24]


def generate(sessions: int = 20, length: int = 60, seed: int = 0, stickiness: float = 0.0) -> list[dict]:
    rng = random.Random(seed)
    rows, start = [], datetime(2026, 12, 1, 18, tzinfo=timezone.utc)
    for s in range(sessions):
        t = start + timedelta(days=s // 2, hours=3 * (s % 2))
        prev = None
        for i in range(length):
            label = prev if prev is not None and rng.random() < stickiness else rng.choices(CATEGORIES, WEIGHTS)[0]
            prev = label
            dur = int(rng.lognormvariate(8.0, 1.1))  # median ≈ 3 s
            rows.append({
                "id": f"SYNTHETIC-{s}-{i}",
                "sessionId": f"SYNTHETIC-session-{s}",
                "startedAt": t.isoformat(),
                "watchDurationMs": max(250, min(dur, 600_000)),
                "category": label or "",
                "measurementVersion": 2,
                "captionText": "[synthetic]",
            })
            t += timedelta(milliseconds=rows[-1]["watchDurationMs"] + rng.randint(200, 2000))
    return rows
