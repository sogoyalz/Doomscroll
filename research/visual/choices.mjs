// Every choice and pass mark of the visual experiments, written and committed
// before the results that use them. Research only: nothing here is imported by
// the extension.

/**
 * Clips and pictures for choosing settings, and unseen ones that are measured
 * once. The first test narrowly missed two marks. The detector was then set
 * again on `train` and `test` together, the reader got the stricter bar the
 * project already uses for scattered words, and `second` was made to judge that
 * with new seeds and new photographs. Its sentences are those of `test`.
 */
export const SEEDS = { train: [101], test: [201, 202], second: [301, 302] };
export const CLIP = { width: 540, height: 960, fps: 8, seconds: 10, bitrate: '900k' };

/** A text counts as covered when a kept frame shows it at 90% strength or more. A scene, when half or more of the frame is that scene. */
export const VISIBLE = 0.9;
/** How long the made-up viewer stays, in ms. */
export const VIEWS = [3000, 6000, 10000];

/** Today's sampling, from src/content/media.ts. */
export const FIXED_LOOKS = [450, 1800, 3600];
/** The new sampling looks this often, at most this many times, and never keeps more frames than its budget. */
export const LOOK_EVERY = 300;
export const MAX_LOOKS = 34;
export const BUDGETS = [1, 3];

/** Two frames are duplicates when both numbers are below 1. Settings chosen on the training clips. */
export const SELECT = {
  scene: 24, // mean brightness change per grid cell (0 to 255) that makes another scene
  ink: 0.2, // share of lettering that must differ to be another text
  settled: 1, // a look this unlike the one before it is still moving, and waits
  patience: 2, // looks in a row that may wait
};

/** Same text read twice: similarity of the letters from 0 to 1. */
export const SAME_TEXT = 0.75;

export const PASS = {
  // 1. Frame selection, unseen clips, same number of frames or fewer.
  frames: 'At least 10 points more distinct texts than the same budget of fixed looks, no fewer scenes, and one look at most 10 ms (95th percentile).',
  // 2. Text-region detection, unseen clips and photographs.
  regions: 'Skipping frames without a region loses at most 2% of the words the recognizer would have read, and saves at least 25% of all reading time.',
  // 3. Preparing the frame, unseen clips.
  reading: 'Character error rate at least 5 points lower in English, Hindi and Hinglish each, no more invented words on frames without text, and at most twice the median time.',
  // 3b. Lines from several frames.
  lines: 'Removes at least 80% of repeated lines, joins at most 2% of different texts, drops at least 80% of interface lines and at most 2% of real ones.',
  // 4. Image model, small set of openly licensed photographs.
  images: 'Right group first for at least 80% of pictures and at least 60% in every measured group, image part at most 30 MB, median at most 500 ms on one WASM thread.',
};

/** The one sentence per group that a picture is compared with. Written before any picture was scored, and never tuned. */
export const GROUPS = {
  movies: 'a scene from a live-action movie',
  gaming: 'a screenshot of a video game',
  sports: 'people playing a sport',
  nature: 'a photo of nature, such as a forest, a mountain or a wild animal',
  travel: 'a photo of a tourist place or a trip',
  fashion: 'a photo of clothes and fashion',
  food: 'a photo of food',
  pets: 'a photo of a pet',
  technology: 'a photo of a computer, a phone or electronics',
  animated: 'a frame of an animated cartoon',
  'talking head': 'a person talking to the camera',
  'educational demo': 'a teacher or a scientist demonstrating something to a class',
};
/** Fewer pictures than this in a group: "not measured". */
export const MIN_PICTURES = 5;
/** An answer counts as sure from this share of the softmax over all groups (scale 100). Fixed beforehand, not fitted. */
export const SURE = 0.6;
