# Performance on synthetic history, 23 December 2026

On this Apple M5 (16 GB), the biggest gain came from looking up days with missing
summaries before loading their views. Relabelling also uses an index of words and
defers unfinished days across chunks. These measurements compare the rules builds
from `142b075` (`5203b539f035`) and `f4d23d0` (`e30392c55409`), before daily limits
and reliability changes. Chromium ran locally with synthetic data and varying
background load. Treat the ranges as observations on one computer.

| Views | Update wait before → after, ms | Relabel before → after, seconds |
| ---: | ---: | ---: |
| 10,000 | 61–76 → 6–8 | 4.1–6.5 → 2.5–3.1 |
| 50,000 | 335–349 → 6–11 | 23.3–27.3 → 17.1–17.6 |
| 100,000 | 736–1,147 → 9–12 | 59.8–80.3 → 21.3–38.3 |

Each range spans three runs per build at 10,000 and two at each larger size.
Update wait is the median of five requests made just after simulated update events
with summaries already present. Relabelling includes 20 concurrent incoming saves.
At 100,000, dashboard opening varied from 73–76 to 60–104 ms, and rebuilding all
summaries from 0.78–0.86 to 0.85–1.71 s. Neither shows a clear improvement.
Retaining 30 days removed 65,156 views on both builds. A separate comparison
on 6,000 rows including legacy records found only the relabelling timestamps
differed after relabelling, rebuilding and pruning.

A separate Node 22.20.0 check found identical detailed classifications and
analysis on 27,062 inputs from fixtures, lexicon entries and generated variations.
On seven rotating synthetic English, Hindi and Hinglish captions with numbered
suffixes, median classification time across five batches of 3,000 fell from
733 to 218 microseconds per input. This isolated timing excludes storage and
browser messaging. It measures throughput on those captions only.

## Sustained load

- Both builds saved all 1,000 sequential messages plus five warmups twice, leaving
  zero pending. Median save latency went from 5.1–5.3 to 5.6–11.5 ms. Worker
  JavaScript heap after collection grew from 1.73 to 1.91–1.92 MiB at the end.
- Across six runs per build, bursts at ten messages per second per tab saved
  all 200 and 500 views from two and five tabs respectively. Five-tab p95 reached
  2.69 s before and 3.01 s after under load. Queue delay remains a risk.
- Stopping the worker during batches of 100 and 1,000 left the correct stored
  counts and summary totals on both builds. Recovery of 1,000 took 4.6–6.8 s
  before and 5.2–8.9 s after. This simulates worker termination only.
- A separate foreground test advanced the synthetic feed 100 times at 400 ms
  intervals and recorded 100 views with no observed long tasks. The earlier
  extended scrolling run stalled at three saved views. Discard its memory
  results. The harness now simulates wheel input even when recycled DOM keeps
  scroll position fixed, disables the count reminder for sustained scrolling
  and fails if a whole segment has no new saves.
- One later run per build scrolled 1,000 Reels at 400 ms and left and re-entered
  the feed four times. Both saved all 1,011 views. From the first measurement to
  the last, page heap went from 1.74 to 1.86–1.87 MiB and worker heap from 1.51
  to 1.69 before and 1.66 to 1.84 after. DOM nodes (about 2,535), listeners (13)
  and extension storage keys (7) stayed level, with no long tasks. This is about
  seven minutes of fast scrolling, not hours of real use.

## Integrated release check

One synthetic run of `fb0d09438e89` on the same Mac. At 100,000 rows the update
scan took 8 ms, relabelling 23.0 s with no save errors, history reports 643 ms
and export 1.62 s. Pruning 65,156 rows took 7.85 s. Check that delay on slower
hardware before choosing a different retention strategy.

All 1,000 sequential saves plus five warmups finished with zero pending.
Two and five tabs saved 200 and 500 views respectively. With 893 pending at
worker termination, recovery took 9.69 s and counted all 1,000 exactly once.
Across four feed returns, the DOM fixture added 100 views, kept 13 listeners
and recorded no long tasks. The separate 1,000-view run injected messages.

## Reproduce

Build each revision with `npm ci && npm run build` and keep each resulting
`dist` directory separately. With the project Chromium installed, run from
the checkout containing the benchmark, substituting each build directory.

```sh
node scripts/bench-performance.mjs --dist /path/to/dist --parts history --sizes 100000
node scripts/bench-performance.mjs --dist /path/to/dist --parts views,recovery --views 1000
node scripts/bench-performance.mjs --dist /path/to/dist --parts page --reels 100
```

Repeat history with 10000 and 50000. Add `--json output.json` for raw results.
The views test injects messages through the content script. Only the page test
exercises DOM detection. Repeat with `--reels 1000` for a longer memory check.

## Shortening retention during a save

Run `node scripts/bench-performance.mjs --parts retention --sizes 10000,100000`
with each build. The test switches from 90 to 30 days and starts a view save
100 ms later. It checks the incoming ID, remaining count and expired count.

On this Mac, the earlier build `fb0d09438e89` took 7.79–8.17 s to remove 65,156
of 100,000 synthetic views. The final branch build `844b3bb36c08` took 5.51 s
in one run, with the incoming save waiting 5.41 s. Both operations still
share the history queue. Restarting each batch from the beginning took 15.25 s
and was discarded. The chosen approach advances the lower timestamp inclusively.

At 10,000 views two alternating runs each took 669–684 ms before and 362–363 ms
after. One additional new-build run during the full suite took 925 ms.
These are observations under variable load, not guaranteed latency bounds.

## Live saves during retention cleanup

Run `node scripts/bench-performance.mjs --parts retention --sizes 100000 --arrivals 20 --dist dist`
against each build. The final paired run used one synthetic tab on the M5 Mac
with 20 saves spaced 100 ms apart, starting 100 ms after the retention change.
Both builds removed exactly 65,156 expired records and retained every incoming ID.

| Build | Median save | Slowest save | Total cleanup |
|---|---:|---:|---:|
| Single transaction, `844b3bb36c08` | 4,501 ms | 5,356.7 ms | 5,450.6 ms |
| Cooperative batches, `a65faec18c06` | 98.6 ms | 183 ms | 5,429.3 ms |

Cleanup commits up to 1,000 views at a time with session repairs and archived
watch time. Between commits the queue admits up to eight eligible operations
without overtaking a pending pause, deletion or other ordinary history request.
An earlier queued operation can still delay a save. Reports requested during
cleanup wait for completion. The timings are observations, not latency bounds.
