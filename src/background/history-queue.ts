// A single writer, including while pruning. A committed prune batch can let
// live captures through without letting them overtake an earlier pause or wipe.
export function createHistoryQueue() {
  const jobs: { live: boolean; run: () => Promise<void> }[] = [];
  let busy = false;

  async function drain() {
    if (busy) return;
    busy = true;
    try {
      while (jobs.length) await jobs.shift()!.run();
    } finally {
      busy = false;
    }
  }

  function enqueue<T>(operation: () => Promise<T>, live = false): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      jobs.push({ live, async run() {
        try { resolve(await operation()); } catch (error) { reject(error); }
      } });
      if (!busy) void Promise.resolve().then(drain);
    });
  }

  async function yieldToCaptures() {
    // A flood of views must not starve retention. Never cross a queued barrier.
    for (let n = 0; n < 8 && jobs[0]?.live; n++) await jobs.shift()!.run();
  }

  return { enqueue, yieldToCaptures };
}
