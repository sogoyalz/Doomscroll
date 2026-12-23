# A smaller text model

## Rules set before measuring (23 December 2026)

The candidate is E5 Small with words of other languages removed ([how](../../scripts/shrink-encoder.py)). The number of Latin word pieces is chosen on the captions already in this repository. The result is then measured once on captions not used for the choice. It passes if all of these hold:

1. Files at most 60 MB together (E5 today: 135 MB).
2. Browser memory added at peak at most half of E5's, measured the same day.
3. Typical caption at most 150 ms and slow caption (95th percentile) at most 500 ms.
4. The same first topic as the full model for at least 98% of captions, and at least 95% in each of English, Hindi and Hinglish.

This compares the small model with the large one. It says nothing about whether either is **right**.
