# Save first, improve later (experimental build)

The model, image and sound take seconds and run one view at a time. Before, a view was saved only when they finished. Now:

1. The view is saved at once with the rules, marked `pending`.
2. The model, image and sound run in the same queue as before.
3. Only the label fields of the saved view are replaced. Session, time watched, text and any correction made meanwhile stay.

The rules build is unchanged: it was already immediate. Minimal mode keeps the old order, because it stores no text to come back to.

- **Reel limit:** counts at step 1.
- **Reminders about content:** still wait for the final labels, and as before are not shown for a view that ended over ten seconds ago.
- **Deleted, or minimal mode chosen, while waiting:** the result is dropped and nothing comes back.
- **Worker stopped while waiting:** the view stays saved with its rule labels, marked `pending`. It is not analysed again.

## Measured

Same test as in [media schedule](media-schedule.md): 30 views, 0.7 s apart, one run each, Apple M5, headless Chrome 156.

| | Before | After |
|---|---|---|
| Time to save a view, typical | 13.0 s | 0.002 s |
| Time to save a view, slowest | 14.7 s | 0.013 s |
| All final labels ready | 33.4 s | 32.3 s |
| Peak memory, all browser processes | 2.9 GB | 2.7 GB |

One run each, so small differences in the last two rows mean nothing. Not measured: an ordinary laptop, or real Instagram.
