// Term tables for the rules classifier.
//
// Two tiers (see taxonomy.ts):
//   - CHARGED categories are emotional registers and drive detection.
//   - TOPIC categories name the rest of the feed so ordinary content
//     (comedy, food, cricket, music, dance…) does not fall into `neutral`.
//
// `neutral` has no table: it is the answer when there was text and nothing in
// either tier matched. `unclassified` (no text at all) is separate again.
//
// Tuning is expected and cheap: edit a table, bump LEXICON_VERSION, reload —
// reclassifyIfLexiconChanged() re-labels all stored history and rebuilds
// aggregates. Judge every edit with `node scripts/eval.mjs eval labeled.csv`,
// not by whether the popup looks nicer.
//
// Terms are lowercase. `words` match whole tokens only (so "ex" can't fire
// inside "example"); `phrases` match on word boundaries. Devanagari and other
// non-Latin words are supported — the tokenizer keeps combining marks.

import { CHARGED_CATEGORIES, TOPIC_CATEGORIES, type Category } from './taxonomy.js';

/**
 * Bump on any edit below to re-label stored history on next load.
 *
 * Also bump it when the classifier's *scoring* changes, not only these tables:
 * stored labels are just as stale either way, and this is the only mechanism
 * that re-derives them. v4 is a scoring change — the general vocabulary now
 * applies to hashtags, so terms that previously scored nothing when written
 * with a '#' are readable in history too. v14 is a scoring change: truncated
 * captions and soundtrack-only reads are no longer labelled confidently.
 * v15 adds the taxonomy v2 topics; they can only replace `neutral` or another
 * topic, so stored emotional labels are unchanged by the re-label.
 * v16 is a scoring change: matching is normalised (text-normalize.ts) for
 * Unicode forms, letter elongation, inflected and possessive English forms,
 * romanised-Hindi spelling variants and compound hashtags, and three
 * heartbreak idioms are added.
 * v22 is a scoring change: watched-tone words with common literal uses
 * ("broken", "closure", "stress") need a cue that the caption is about
 * feelings (tone-evidence.ts), and "mat" negates in Hindi.
 * v23 follows a live test: 📈, 📉 and 🖤 are no longer evidence, "in love
 * with" needs a person, and a written breakup with 💔 or 🥀 can outrank
 * romance words (docs/live-test-label-fixes.md).
 * v24 adds everyday Hindi words for every topic (HINDI_TOPICS). Tones are
 * unchanged.
 */
export const LEXICON_VERSION = 24;

export type ClassifiableCategory = Exclude<Category, 'neutral'>;

export interface CategoryLexicon {
  /** Single tokens, matched whole-word. */
  words: string[];
  /** Multi-word sequences, matched on word boundaries. */
  phrases: string[];
  /** Matched against the reel's hashtags, without the leading '#'. */
  hashtags: string[];
  emoji: string[];
}

// ── charged tier ─────────────────────────────────────────────────────────
// Emotional registers. Hinglish/Devanagari terms are included because the
// feed's captions and audio titles are frequently Hindi; audio counts at half
// weight, so a song title alone will not over-trigger these.

const CHARGED: Record<(typeof CHARGED_CATEGORIES)[number], CategoryLexicon> = {
  joyful: {
    words: [
      'happy',
      'happiness',
      'joy',
      'joyful',
      'खुश',
      'smile',
      'smiling',
      'cheerful',
      'grateful',
      'gratitude',
      'blessed',
      'excited',
      'delighted',
      'wholesome',
      'cute',
      'adorable',
      'celebration',
      'celebrating',
      'khushi',
      'khush',
    ],
    phrases: ['good vibes', 'best day', 'made my day', 'so happy', 'happy tears'],
    hashtags: [
      'happy',
      'joy',
      'wholesome',
      'cute',
      'goodvibes',
      'smile',
      'feelgood',
      'grateful',
      'blessed',
      'positivevibes',
    ],
    emoji: ['😊', '😄', '😁', '🥳', '🎉', '🥰', '☺️'],
  },

  sad: {
    words: [
      'sad',
      'sadness',
      'crying',
      'cry',
      'tears',
      'depressed',
      'depression',
      'lonely',
      'loneliness',
      'grief',
      'grieving',
      'mourning',
      'numb',
      'hopeless',
      'despair',
      'sorrow',
      'miserable',
      'unhappy',
      // Natural-language sadness that carries no obvious keyword — the biggest
      // charged-recall gap found on a real feed.
      'empty',
      'emptiness',
      'hurt',
      'hurts',
      'hurting',
      'aching',
      'broken',
      'drained',
      'worthless',
      'heartache',
      'lost',
      'alone',
      'pain',
      'painful',
      // Hinglish
      'udaas',
      'tanha',
      'tanhai',
      'akela',
      'akeli',
      'dard',
      'gham',
      'dukh',
      'dukhi',
      'aansu',
      'rona',
      // Devanagari
      'उदास',
      'तनहा',
      'अकेला',
      'दर्द',
      'ग़म',
      'गम',
      'दुख',
      'आँसू',
      'रोना',
    ],
    phrases: [
      'i miss',
      'miss you',
      'feeling low',
      'not okay',
      'falling apart',
      'so alone',
      'nobody cares',
      'want to disappear',
      'dil dukhta',
      'why does it hurt',
      'always hurt',
      'so empty',
      'feel nothing',
      'suna suna',
      'sad songs',
      'sad song',
    ],
    hashtags: [
      'sad',
      'sadvibes',
      'depression',
      'depressed',
      'lonely',
      'crying',
      'sadedit',
      'sadsongs',
      'grief',
      'emptiness',
      'sadstatus',
      'sadshayari',
      'sadsong',
      'sadmusic',
    ],
    // No 🖤: it is mostly a style mark.
    emoji: ['😢', '😭', '🥺', '😞', '😔'],
  },

  // The loop most worth catching, kept distinct from `sad` so it is not
  // hidden inside a broader bucket.
  breakup: {
    words: [
      'breakup',
      'heartbreak',
      'heartbroken',
      'ex',
      'exes',
      'cheated',
      'cheating',
      'betrayal',
      'betrayed',
      'closure',
      'situationship',
      'unrequited',
      'dumped',
      'divorce',
      // Hinglish
      'dhoka',
      'dhokha',
      'bewafa',
      'bewafai',
      'judai',
      'juda',
      // Devanagari
      'धोखा',
      'बेवफ़ा',
      'बेवफा',
      'जुदाई',
      'जुदा',
    ],
    phrases: [
      'break up',
      'broke up',
      'broken heart',
      'moving on',
      'move on',
      'he left me',
      'she left me',
      'they left me',
      'left me',
      'get over you',
      'get over him',
      'get over her',
      'toxic relationship',
      'we are over',
      'should have stayed',
      'still not over',
      'toota dil',
      'breakup shayari',
      // The common heartbreak idiom, in both scripts. Spelling variants
      // ("dil tut gaya") reach it through romanised folding.
      'dil toot gaya',
      'dil tod diya',
      'दिल टूट गया',
    ],
    hashtags: [
      'breakup',
      'heartbreak',
      'heartbroken',
      'ex',
      'movingon',
      'situationship',
      'situationships',
      'toxicrelationship',
      'brokenheart',
      'breakupsongs',
      'dhoka',
      'bewafa',
      'breakupshayari',
    ],
    emoji: ['💔', '🥀'],
  },

  anxious: {
    words: [
      'anxiety',
      'anxious',
      'panic',
      'overthinking',
      'overthink',
      'stressed',
      'stress',
      'stressful',
      'panicking',
      'panicked',
      'worried',
      'worry',
      'insomnia',
      'spiraling',
      'overwhelmed',
      'dread',
      'nervous',
      'burnout',
      'restless',
      // Hinglish
      'chinta',
      'ghabrahat',
      'pareshan',
      'tension',
      'चिंता',
      'घबराहट',
      'परेशान',
    ],
    phrases: [
      'cant sleep',
      "can't sleep",
      'panic attack',
      'racing thoughts',
      'on edge',
      'freaking out',
    ],
    hashtags: [
      'anxiety',
      'anxious',
      'panicattack',
      'overthinking',
      'stressed',
      'burnout',
      'mentalhealth',
      'insomnia',
    ],
    emoji: ['😰', '😨', '😬', '😥'],
  },

  angry: {
    words: [
      'angry',
      'anger',
      'rage',
      'furious',
      'mad',
      'outraged',
      'outrageous',
      'disgusting',
      'unacceptable',
      'rant',
      'injustice',
      'infuriating',
      'livid',
      'hate',
      // Hinglish
      'gussa',
      'gusse',
      'naraz',
      'नाराज़',
      'गुस्सा',
    ],
    phrases: [
      'fed up',
      'sick of',
      'had enough',
      'so done with',
      'this is why',
      'bahut hua',
      'bas ab',
      'ab bas',
    ],
    hashtags: ['angry', 'rage', 'rant', 'furious', 'outrage', 'fedup'],
    emoji: ['😡', '🤬', '😤'],
  },

  motivational: {
    words: [
      'motivation',
      'motivated',
      'motivational',
      'discipline',
      'disciplined',
      'grind',
      'hustle',
      'mindset',
      'success',
      'goals',
      'consistency',
      'focus',
      'ambition',
      'transform',
      'achieve',
      'productivity',
      // Hinglish
      'mehnat',
      'safalta',
      'sangharsh',
      'josh',
      'himmat',
      'मेहनत',
      'सफलता',
      'संघर्ष',
      'हिम्मत',
    ],
    phrases: [
      'never give up',
      'keep going',
      'self improvement',
      'level up',
      'no excuses',
      'show up',
      'one percent better',
      'get after it',
    ],
    hashtags: [
      'motivation',
      'motivational',
      'discipline',
      'mindset',
      'success',
      'selfimprovement',
      'grindset',
      'hustle',
      'goals',
      'growthmindset',
    ],
    emoji: ['💪', '🚀', '🎯'],
  },

  // Bare "love"/#love are deliberately absent — the most overloaded tokens on
  // the platform. The phrases carry the meaning without the false positives.
  romantic: {
    words: [
      'romance',
      'romantic',
      'boyfriend',
      'girlfriend',
      'husband',
      'wife',
      'crush',
      'soulmate',
      'anniversary',
      'valentine',
      'adore',
      // Hinglish — the clear ones; broad song-words rely on half-weight audio
      'pyaar',
      'pyar',
      'mohabbat',
      'ishq',
      'sanam',
      'dilbar',
      'प्यार',
      'मोहब्बत',
      'इश्क़',
      'इश्क',
      'proposed',
      'proposal',
      'engaged',
      'engagement',
      'fiance',
      'fiancé',
      'fiancee',
    ],
    phrases: [
      'date night',
      'in love',
      'love you',
      'my love',
      'my person',
      'couple goals',
      'forever with',
      'love story',
      'meri jaan',
    ],
    hashtags: [
      'couple',
      'couplegoals',
      'relationship',
      'romantic',
      'boyfriend',
      'girlfriend',
      'anniversary',
      'lovestory',
      'pyaar',
      'mohabbat',
      'engaged',
      'proposal',
      'engagement',
    ],
    emoji: ['😍', '💕', '💖', '💑', '💏', '💍'],
  },
};

// ── topic tier ───────────────────────────────────────────────────────────
// Names the non-emotional majority of a feed. Broader is fine here: a topic
// false positive never triggers intervention, it only keeps a reel out of
// `neutral`. Several tables are mined from the pre-rewrite lexicon (commit
// 25009a6).

const TOPICS: Record<(typeof TOPIC_CATEGORIES)[number], CategoryLexicon> = {
  comedy: {
    words: [
      'comedy',
      'meme',
      'memes',
      'prank',
      'joke',
      'jokes',
      'troll',
      'lol',
      'lmao',
      'rofl',
      'haha',
      'skit', 'chutkula', 'chutkule', 'चुटकुला', 'मजाक', 'मज़ाक', 'कॉमेडी',
      'standup',
      'satire',
      'parody',
      'funny',
      'hilarious',
      'humor',
      'humour',
      'roast',
      'relatable',
    ],
    phrases: ['try not to laugh', 'caught on camera', 'wait for it'],
    hashtags: [
      'animatedcomedy',
      'cartooncomedy',
      'comedyanimation',
      'comedy',
      'meme',
      'memes',
      'funny',
      'lol',
      'standup',
      'prank',
      'jokes',
      'comedyreels',
      'relatable',
      'funnyvideos',
    ],
    emoji: ['😂', '🤣', '😹', '🤡'],
  },

  music: {
    words: [
      'song',
      'songs', 'gaana', 'gaane', 'गाना', 'गाने', 'संगीत', 'गायक', 'musicvideo',
      'lyrics',
      'track',
      'music',
      'cover',
      'guitar',
      'piano',
      'beat',
      'sing',
      'singer',
      'singing',
      'remix',
      'melody',
      'rap',
      'rapper',
      'album',
      'concert',
      'gaana',
      'geet',
    ],
    phrases: ['new song', 'full song', 'official audio', 'live performance'],
    hashtags: [
      'hindisong', 'hindisongs', 'punjabisong', 'punjabisongs', 'bollywoodsong', 'bollywoodsongs',
      'music',
      'song',
      'singer',
      'cover',
      'guitar',
      'rap',
      'lyrics',
      'remix',
      'newmusic',
      'bollywoodmusic',
      'singing',
      'musician',
    ],
    emoji: ['🎵', '🎶', '🎤', '🎧', '🎼', '🎹', '🥁', '🎸'],
  },

  dance: {
    // No bare "step"/"steps"/"moves" — too generic ("next step", "career
    // moves"). Dance intent comes from the unambiguous words + phrases.
    words: [
      'dance',
      'dancing',
      'dancer',
      'choreography',
      'choreo',
      'reelitfeelit',
      'nach',
      'nachna',
      'bhangra',
      'garba',
    ],
    phrases: ['dance cover', 'dance challenge', 'learn this dance', 'dance moves'],
    hashtags: [
      'dance',
      'dancer',
      'choreography',
      'dancereels',
      'dancechallenge',
      'bhangra',
      'garba',
      'dancevideo',
      'trendingdance',
    ],
    emoji: ['💃', '🕺', '👯'],
  },

  food: {
    words: [
      'recipe',
      'cook',
      'cooking',
      'kitchen',
      'food',
      'foodie',
      'eat',
      'eating',
      'delicious',
      'tasty',
      'restaurant',
      'yummy',
      'snack',
      'dish',
      'meal',
      'खाना',
      'नाश्ता',
      'रसोई',
      'रेसिपी',
      'khana',
      'nashta',
      'chai',
      'paneer',
      'biryani',
      'masala',
      'chocolate',
      'dessert',
      'bake',
      'baking',
      'breakfast',
      'lunch',
      'dinner',
      'cafe',
    ],
    phrases: ['street food', 'easy recipe', 'food review', 'how to cook', 'how to bake'],
    hashtags: [
      'food',
      'foodie',
      'recipe',
      'cooking',
      'streetfood',
      'foodreels',
      'foodlover',
      'homecooking',
      'indianfood',
      'baking',
      'dessert',
    ],
    emoji: ['🍔', '🍟', '🍕', '🍲', '🍩', '🍜', '🥘', '🍣', '🧁', '☕'],
  },

  fitness: {
    words: [
      'जिम',
      'व्यायाम',
      'वर्कआउट',
      'gym',
      'workout',
      'fitness',
      'abs',
      'cardio',
      'pushup',
      'deadlift',
      'squat',
      'transformation',
      'calories',
      'training',
      'exercise',
      'reps',
      'muscle',
      'protein',
      'bodybuilding',
      'yoga',
      'gymrat',
    ],
    phrases: ['leg day', 'gym motivation', 'home workout', 'weight loss'],
    hashtags: [
      'gym',
      'workout',
      'fitness',
      'gymmotivation',
      'bodybuilding',
      'fit',
      'yoga',
      'fitnessreels',
      'weightloss',
      'gymrat',
    ],
    emoji: ['🏋️', '🤸', '🏃', '🚴', '🧘'],
  },

  sports: {
    words: [
      'cricket',
      'football',
      'soccer',
      'goal',
      'match',
      'tournament',
      'ipl',
      'worldcup',
      'batting',
      'bowling',
      'wicket',
      'sixer',
      'kohli',
      'messi',
      'ronaldo',
      'nba',
      'basketball',
      'kabaddi', 'chess', 'शतरंज', 'shatranj', 'क्रिकेट', 'फुटबॉल',
      'hockey',
      'sports',
    ],
    phrases: ['last over', 'match highlights', 'man of the match'],
    hashtags: [
      'cricket',
      'football',
      'ipl',
      'sports',
      'worldcup',
      'messi',
      'ronaldo',
      'kohli',
      'nba',
      'sportsreels',
      'highlights',
    ],
    emoji: ['⚽', '🏏', '🏀', '🏆', '⚾', '🥅'],
  },

  tech: {
    words: [
      'hackathon',
      'hackathons',
      'tech',
      'coding',
      'programming',
      'python',
      'javascript',
      'developer',
      'software',
      'ai',
      'gadget',
      'iphone',
      'android',
      'laptop',
      'startup',
      'productivity',
      'engineering',
    ],
    // Generic instructional phrases ("how to", "guide", "explained", "hack")
    // were removed in v13: they turned news, self-help and relationship
    // advice into "tech". Only programming-specific phrasing remains.
    phrases: [
      'how to code',
      'tech review',
      'coding tips',
      'ai tools',
      'programming tutorial',
      'coding tutorial',
      'software engineering',
    ],
    hashtags: [
      'hackathon',
      'hackathons',
      'tech',
      'coding',
      'programming',
      'developer',
      'ai',
      'gadgets',
      'startup',
      'techreels',
      'python',
      'techtips',
      'technology',
    ],
    emoji: ['💻', '🧠', '🤖', '📱', '⌨️', '🖥️'],
  },

  fashion: {
    words: [
      'fashion',
      'outfit',
      'outfits',
      'clothing',
      'clothes',
      'dress',
      'jeans',
      'sneakers',
      'ootd',
      'style',
      'styling',
      'grwm',
      'makeup',
      'skincare',
      'haul',
      'lookbook',
      'aesthetic',
      'thrift',
      'wardrobe',
      'saree',
      'kurta',
      'lehenga',
      'jewellery',
      'jewelry',
      'runway',
      'vogue',
      'couture',
      'designer',
    ],
    phrases: ['get ready with me', 'outfit of the day', 'styling tips'],
    hashtags: [
      'fashion',
      'ootd',
      'style',
      'grwm',
      'makeup',
      'skincare',
      'fashionreels',
      'outfit',
      'aesthetic',
      'sareelove',
      'fashionista',
      'vogue',
      'vogueworld',
      'runway',
    ],
    emoji: ['👗', '👠', '💄', '👛', '🕶️'],
  },

  travel: {
    words: [
      'travel',
      'travelling',
      'traveling',
      'trip',
      'vacation',
      'wanderlust',
      'adventure',
      'mountains',
      'beach',
      'hiking',
      'trek',
      'trekking',
      'goa',
      'himalayas',
      'manali',
      'flight',
      'roadtrip',
      'cabincrew', 'cabincrewlife', 'flightattendant', 'flightattendantlife', 'airlinelife',
      'passport',
    ],
    phrases: [
      'travel diaries', 'cabin crew', 'flight attendant',
      'places to visit',
      'hidden gem',
      'road trip',
      'back in my home country',
      'back in the motherland',
      'back to my home country',
      'flying home',
      'flew home',
    ],
    hashtags: [
      'travel',
      'wanderlust',
      'travelreels',
      'adventure',
      'mountains',
      'beach',
      'trekking',
      'travelgram',
      'roadtrip',
      'cabincrew', 'cabincrewlife', 'flightattendant', 'flightattendantlife', 'airlinelife',
    ],
    emoji: ['✈️', '🏔️', '🏖️', '🗺️', '🎒', '🏕️'],
  },

  gaming: {
    words: [
      'game',
      'gaming',
      'gamer',
      'pubg',
      'bgmi',
      'fortnite',
      'valorant',
      'gta',
      'minecraft',
      'ranked',
      'esports',
      'controller',
      'gameplay',
      'freefire',
      'clutch',
      'noob',
      'streamer',
    ],
    phrases: ['game play', 'best moments', 'ranked match', 'gta 6', 'gta vi'],
    hashtags: [
      'gaming',
      'gamer',
      'pubg',
      'bgmi',
      'valorant',
      'freefire',
      'esports',
      'gameplay',
      'gamingreels',
      'streamer',
      'gta',
      'gta6',
      'minecraft',
      'fortnite',
    ],
    emoji: ['🎮', '🕹️'],
  },

  pets: {
    words: [
      'dog',
      'dogs',
      'puppy',
      'cat',
      'cats',
      'kitten',
      'pet',
      'pets',
      'doggo',
      'paws',
      'meow',
      'woof',
      'rescue',
      'adopt',
      'kitty',
      'pupper',
    ],
    phrases: ['adopt dont shop', 'pet parent', 'cutest dog'],
    hashtags: [
      'dog',
      'cat',
      'puppy',
      'pets',
      'petsofinstagram',
      'dogsofinstagram',
      'catsofinstagram',
      'petreels',
      // Explicit animal tags only. Plain prose includes idioms like "dark horse".
      'horse', 'horses', 'horsesofinstagram', 'ponies', 'ponylife', 'equestrianlife',
      'doggo',
      'kitten',
    ],
    emoji: ['🐶', '🐱', '🐾', '🐕', '🐈', '🐰'],
  },

  art: {
    words: [
      'art',
      'artist',
      'drawing',
      'painting',
      'sketch',
      'sketching',
      'doodle',
      'craft',
      'diy',
      'illustration',
      'calligraphy',
      'sculpture',
      'artwork',
      'handmade',
      'resin',
      'pottery',
    ],
    phrases: ['art process', 'time lapse', 'satisfying art', 'diy craft'],
    hashtags: [
      'art',
      'artist',
      'drawing',
      'painting',
      'sketch',
      'diy',
      'craft',
      'artwork',
      'artreels',
      'handmade',
      'illustration',
    ],
    emoji: ['🎨', '🖌️', '✏️', '🖍️'],
  },

  // TV, film, anime, K-pop, celebrity/fandom. Added from the real feed's
  // neutral misses — House of the Dragon, One Piece, BTS, and friends were
  // the single biggest coherent bucket falling into `neutral`.
  entertainment: {
    words: [
      'season',
      'episode',
      'movie',
      'film',
      'trailer',
      'cast',
      'character',
      'drama',
      'anime',
      'manga',
      'netflix',
      'webseries',
      'bollywood',
      'hollywood',
      'kdrama',
      'kpop',
      'celebrity',
      'actor',
      'actress',
      'cinema',
      'cinephile',
      'ott',
      'アニメ',
      'tv',
      'sitcom',
      'theatres',
      'theaters',
      'superhero', 'avengers', 'comicverse', 'thorodinson', 'cinematic',
      'फिल्म', 'फ़िल्म', 'सिनेमा', 'फिल्में', 'filmein', 'सुपरहीरो', 'मूवी',
      'screenplay',
      'deadpool',
      'showrunner',
    ],
    phrases: [
      'house of the dragon',
      'game of thrones',
      'one piece',
      'new episode',
      'official trailer',
      'behind the scenes',
      'box office',
      'the show',
      'this show',
      'tv show',
      'in theatres',
      'in theaters',
      'dc universe',
      'marvel universe', 'doctor doom', 'dr doom', 'emperor doom', 'avengers doomsday',
      'movie review', 'film review', 'film ka scene', 'फिल्म का सीन',
      'this scene',
      'season finale',
      'web series',
      'tv series',
      'netflix series',
      'new series',
    ],
    hashtags: [
      'comicverse', 'thorodinson', 'superheroedit', 'moviereview', 'movieedit',
      'filmedit',
      'marveledit',
      'avengersdoomsday',
      'marvelstudios',
      'dccomics',
      'houseofthedragon',
      'hotd',
      'gameofthrones',
      'targaryen',
      'onepiece',
      'anime',
      'manga',
      'kdrama',
      'kpop',
      'bts',
      'netflix',
      'marvel',
      'dc',
      'webseries',
      'bollywood',
      'hollywood',
      'movie',
      'series',
      'cinephile',
      'cinephilecommunity',
      'daemontargaryen',
      'rhaenyratargaryen',
      'gameofthronesedit',
      'animeedit',
      'dcu',
      'dcuniverse',
      'dccomics',
      'superman',
      'batman',
      'spiderman',
      'peacemaker',
      'jamesgunn',
      'mcu',
      'avengers',
      'strangerthings',
      'breakingbad',
      'houseofcards',
      'pakistanidrama',
      'pakdrama',
      'tvshow',
      'tvseries',
      'netflixseries',
    ],
    emoji: ['🎬', '🍿', '🎞️', '📺'],
  },
  // Study, career, and how-to advice. A large share of real feeds is this
  // kind of explainer, and without a name for it every one read as neutral.
  learning: {
    words: [
      'career',
      'resume',
      'cv',
      'interview',
      'internship',
      'linkedin',
      'networking',
      'professor',
      'professors',
      'university',
      'college',
      'student',
      'students',
      'exam',
      'exams',
      'study',
      'studying',
      'lecture',
      'syllabus',
      'curriculum',
      'semester',
      'academia',
      'phd',
      'scholarship',
      'visa',
      'tutorial',
      'lesson',
      'learn',
      'learning',
      'skills',
      'playbook',
      'padhai',
    ],
    phrases: [
      'job interview',
      'cold email',
      'study tips',
      'study with me',
      'how to get',
      'international student',
      'my advice',
      'tips for',
      'mistakes that',
    ],
    hashtags: [
      'careeradvice',
      'careertips',
      'career',
      'jobsearch',
      'resumetips',
      'interviewtips',
      'linkedin',
      'studygram',
      'studytips',
      'studywithme',
      'studentlife',
      'education',
      'learning',
      'internationalstudent',
      'upsc',
      'jee',
      'neet',
    ],
    emoji: ['📚', '🎓', '📝'],
  },

  // ── topics added in taxonomy v2 ──────────────────────────────────────────
  // Each names a large, recognisable slice of real feeds that previously had
  // no category and so read as `neutral`. classify() only lets these replace a
  // non-emotional label, never an emotional one (see LEGACY_ORDER in
  // classifier.ts), so adding them cannot change what pattern detection sees.
  finance: {
    words: [
      'stocks', 'investing', 'investment', 'investments', 'invest', 'investor',
      'crypto', 'bitcoin', 'ethereum', 'sip', 'mutualfund', 'mutual', 'dividend', 'dividends',
      'portfolio', 'budget', 'budgeting', 'savings', 'loan', 'loans', 'emi', 'mortgage',
      'tax', 'taxes', 'salary', 'inflation', 'sensex', 'nifty', 'trading', 'trader',
      'forex', 'paisa', 'nivesh', 'ipo', 'fintech', 'banking', 'creditcard',
    ],
    phrases: [
      'mutual fund', 'mutual funds', 'stock market', 'share market', 'personal finance',
      'credit card', 'credit score', 'passive income', 'financial freedom', 'save money',
      'saving money', 'interest rate', 'interest rates', 'index fund', 'index funds', 'income tax',
      'side hustle', 'make money', 'making money', 'earn money', 'earning money',
      'extra income', 'side income', 'paise kaise kamaye',
    ],
    hashtags: [
      'finance', 'personalfinance', 'investing', 'stockmarket', 'sharemarket', 'stocks',
      'crypto', 'bitcoin', 'money', 'moneytips', 'financetips', 'mutualfunds', 'trading',
      'financialfreedom', 'sensex', 'nifty', 'tax', 'budgeting', 'wealth',
    ],
    // No 📈 or 📉: creators use them for views, progress and trends.
    emoji: ['💰', '💹', '🏦'],
  },
  news: {
    words: [
      'breaking', 'news', 'headline', 'headlines', 'election', 'elections', 'parliament',
      'minister', 'government', 'policy', 'verdict', 'protest', 'protests',
      'journalist', 'journalism', 'reporter', 'samachar', 'khabar', 'ceasefire',
          ],
    phrases: [
      'breaking news', 'latest news', 'news update', 'supreme court', 'high court',
      'prime minister', 'current affairs', 'press conference', 'according to reports',
    ],
    hashtags: [
      'news', 'breakingnews', 'latestnews', 'currentaffairs', 'worldnews', 'indianews',
      'politics', 'election', 'newsupdate', 'headlines',
    ],
    emoji: ['📰', '🗞️'],
  },
  science: {
    words: [
      'science', 'scientist', 'scientists', 'physics', 'chemistry', 'biology', 'astronomy',
      'nasa', 'isro', 'planet', 'planets', 'galaxy', 'universe', 'telescope',
      'experiment', 'experiments', 'research', 'researchers', 'quantum', 'molecule',
      'evolution', 'fossil', 'dinosaur', 'dinosaurs', 'neuroscience', 'geology', 'vigyan',
    ],
    phrases: [
      'did you know', 'fun fact', 'science fact', 'black hole', 'solar system',
      'scientists discovered', 'new study', 'according to science',
    ],
    hashtags: [
      'science', 'physics', 'chemistry', 'biology', 'space', 'astronomy', 'nasa', 'isro',
      'sciencefacts', 'facts', 'didyouknow', 'stem', 'universe',
    ],
    emoji: ['🔬', '🧪', '🧬', '🔭', '🪐', '🚀'],
  },
  relationships: {
    // Advice and commentary about dating and relationships. Emotional
    // romance and heartbreak stay in the charged tier; this only names the
    // reel when nothing emotional was written.
    words: [
      'dating', 'situationship', 'situationships', 'texting', 'flirting', 'flirt',
      'attachment', 'boundaries', 'compatibility', 'matchmaking', 'tinder', 'bumble',
      'hinge', 'rishta', 'shaadi', 'flirted', 'rishte', 'रिश्ता', 'रिश्ते', 'शादी',
    ],
    phrases: [
      'red flag', 'red flags', 'green flag', 'green flags', 'dating advice', 'first date',
      'airport flirting', 'flirted with me', 'flirted w me', 'flirting with me', 'relationship advice', 'relationship tips', 'love language', 'love languages',
      'attachment style', 'dating app', 'dating apps', 'in a relationship',
    ],
    hashtags: [
      'dating', 'datingadvice', 'relationshipadvice', 'relationshiptips', 'redflags',
      'greenflags', 'situationship', 'datingtips', 'lovelanguage',
    ],
    emoji: [],
  },
  beauty: {
    words: [
      'makeup', 'skincare', 'serum', 'sunscreen', 'moisturizer', 'moisturiser',
      'foundation', 'concealer', 'lipstick', 'mascara', 'eyeliner', 'haircare',
      'hairstyle', 'hairstyles', 'nails', 'manicure', 'grwm', 'acne', 'beauty',
      'cosmetics', 'perfume', 'fragrance', 'pimple', 'pimples', 'blemishes',
    ],
    phrases: [
      'skin care', 'skincare routine', 'makeup tutorial', 'get ready with me', 'hair care',
      'glowing skin', 'nail art', 'makeup look',
    ],
    hashtags: [
      'makeup', 'skincare', 'beauty', 'grwm', 'makeuptutorial', 'skincareroutine',
      'haircare', 'hairstyle', 'nailart', 'nails', 'beautytips', 'perfume', 'mua',
    ],
    emoji: ['💄', '💅', '🧴', '💋'],
  },
  family: {
    words: [
      'parenting', 'parent', 'parents', 'mom', 'moms', 'mum', 'dad', 'dads',       'babies', 'toddler', 'toddlers', 'newborn', 'pregnancy', 'pregnant', 'kids',
      'siblings', 'sibling', 'grandma', 'grandpa', 'nani', 'dadi', 'mummy', 'papa',
      'beti', 'momlife', 'dadlife',
    ],
    phrases: [
      'mom life', 'dad life', 'parenting tips', 'my kids', 'my son', 'my daughter',
      'family time', 'desi parents', 'indian parents', 'joint family',
      // Household-life stories. Bare "household" also appears in budgets and cleaning tips.
      'household can relate', 'households can relate', 'growing up in a desi household',
      'growing up in an indian household', 'in my family', 'in our family',
    ],
    hashtags: [
      'parenting', 'momlife', 'dadlife', 'family', 'baby', 'toddler', 'motherhood',
      'fatherhood', 'parentingtips', 'kids', 'pregnancy', 'desiparents', 'familytime',
    ],
    emoji: ['👶', '🍼', '👨‍👩‍👧', '👪'],
  },
  home: {
    words: [
      'diy', 'decor', 'interior', 'interiors', 'renovation', 'makeover', 'organizing',
      'organising', 'cleaning', 'declutter', 'decluttering', 'furniture', 'apartment',
      'gardening', 'garden', 'plants', 'houseplants', 'homedecor', 'kitchen',
    ],
    phrases: [
      'home decor', 'room makeover', 'home tour', 'room tour', 'cleaning hacks',
      'home hacks', 'life hack', 'life hacks', 'interior design', 'clean with me',
    ],
    hashtags: [
      'homedecor', 'interiordesign', 'diy', 'cleaningtok', 'cleaning', 'organization',
      'hometour', 'roomtour', 'gardening', 'plants', 'houseplants', 'lifehacks', 'decor',
    ],
    emoji: ['🏡', '🪴', '🛋️', '🧹'],
  },
  vehicles: {
    words: [
      'car', 'cars', 'bike', 'bikes', 'motorcycle', 'supercar', 'supercars',       'turbo', 'drift', 'drifting', 'ev', 'tesla', 'bmw', 'porsche', 'ferrari',
      'lamborghini', 'mahindra', 'thar', 'royalenfield', 'ktm', 'automobile', 'automotive',
      'motorsport', 'f1', 'rider', 'biker', 'bikers',
    ],
    phrases: [
      'royal enfield', 'test drive', 'road trip', 'car review', 'bike review', 'formula 1',
      'top speed',
    ],
    hashtags: [
      'cars', 'carsofinstagram', 'bikes', 'bikelife', 'bikersofinstagram', 'supercars',
      'carlifestyle', 'motorcycle', 'royalenfield', 'ktm', 'f1', 'formula1', 'automotive',
      'jdm', 'tesla', 'ev',
    ],
    emoji: ['🏎️', '🚗', '🏍️', '🛵'],
  },
};

/**
 * Everyday Hindi words for each topic, in both scripts. Until version 24 most
 * topics had none, so a Hindi caption could rarely be named. Words that are
 * mostly used figuratively are left out on purpose: safar (journey of life),
 * khel (game of the heart), rang (colours of people), chand (a face like the
 * moon) and a bare gaadi. So are शेयर (mostly "share this") and sari (also
 * "all", which is why saree is matched exactly). Topics only: no tone words are added here.
 */
const HINDI_TOPICS: Record<keyof typeof TOPICS, { words: string[]; phrases: string[] }> = {
  comedy: {
    words: ['मजेदार', 'मजाकिया', 'चुटकुले', 'हास्य', 'हंसी', 'mazedar', 'mazaak', 'mazakiya', 'hasya', 'hansi', 'hasi'],
    phrases: [],
  },
  music: {
    words: ['संगीतकार', 'धुन', 'गायिका', 'गीत', 'sangeet', 'dhun', 'gayak'],
    phrases: [],
  },
  dance: {
    words: ['डांस', 'नृत्य', 'नाच', 'भांगड़ा', 'गरबा', 'naach', 'nritya', 'thumka'],
    phrases: [],
  },
  food: {
    words: ['रोटी', 'दाल', 'सब्जी', 'पराठा', 'समोसा', 'बिरयानी', 'पनीर', 'मिठाई', 'जलेबी', 'खीर', 'व्यंजन', 'चटनी', 'अचार', 'पकवान', 'sabzi', 'paratha', 'parantha', 'samosa', 'jalebi', 'mithai', 'chatpata', 'chatpati', 'achar', 'pakwan', 'rasoi', 'tadka'],
    phrases: [],
  },
  fitness: {
    words: ['कसरत', 'योग', 'योगासन', 'वजन', 'kasrat', 'vyayam', 'yogasan'],
    phrases: ['वजन कम', 'पेट की चर्बी', 'wajan kam', 'vajan kam', 'pet ki charbi'],
  },
  sports: {
    words: ['मैच', 'खिलाड़ी', 'विश्वकप', 'कबड्डी', 'हॉकी', 'पदक', 'टूर्नामेंट', 'छक्का', 'चौका', 'khiladi', 'chhakka', 'chauka'],
    phrases: [],
  },
  tech: {
    words: ['मोबाइल', 'स्मार्टफोन', 'कंप्यूटर', 'लैपटॉप', 'तकनीक', 'ऐप', 'सॉफ्टवेयर', 'इंटरनेट', 'takneek'],
    phrases: ['naya phone', 'नया फोन', 'phone ki battery'],
  },
  fashion: {
    words: ['साड़ी', 'लहंगा', 'कुर्ता', 'कपड़े', 'झुमके', 'पोशाक', 'फैशन', 'saree', 'lehenga', 'lehnga', 'kurta', 'kurti', 'jhumke', 'dupatta', 'kapde'],
    phrases: [],
  },
  travel: {
    words: ['यात्रा', 'घूमने', 'पर्यटन', 'पहाड़ों', 'यात्री', 'yatra', 'ghoomne', 'ghumne', 'ghumna', 'ghoomna', 'paryatan'],
    phrases: [],
  },
  gaming: {
    words: ['गेमिंग', 'गेमर'],
    phrases: ['इस गेम', 'वीडियो गेम', 'ये गेम', 'free fire', 'ye game', 'is game'],
  },
  pets: {
    words: ['बिल्ली', 'कुत्ता', 'कुत्ते', 'पिल्ला', 'पालतू', 'kutta', 'kutte', 'billi', 'billiyan', 'paltu'],
    phrases: [],
  },
  art: {
    words: ['चित्र', 'चित्रकारी', 'चित्रकला', 'पेंटिंग', 'रंगोली', 'मेहंदी', 'कलाकारी', 'chitrakari', 'chitrakala', 'rangoli', 'mehndi', 'mehendi', 'kalakari'],
    phrases: [],
  },
  entertainment: {
    words: ['सिनेमा', 'धारावाहिक', 'अभिनेता', 'अभिनेत्री', 'dharavahik', 'abhineta', 'abhinetri'],
    phrases: ['नई फिल्म', 'ये फिल्म', 'nayi film', 'ye film', 'picture theatre'],
  },
  learning: {
    words: ['पढ़ाई', 'परीक्षा', 'विद्यार्थी', 'छात्र', 'बोर्ड', 'pariksha', 'vidyarthi'],
    phrases: ['सीखने का', 'परीक्षा की तैयारी', 'exam ki taiyari', 'seekhne ka'],
  },
  finance: {
    words: ['निवेश', 'कर्ज', 'बचत', 'बैंक', 'बजट', 'karz', 'karza', 'bachat'],
    phrases: ['पैसे बचाएं', 'पैसे कैसे', 'शेयर बाजार', 'paise bachane', 'paise kaise', 'share bazaar', 'share bazar'],
  },
  news: {
    words: ['समाचार', 'चुनाव', 'सरकार', 'chunav', 'sarkar'],
    phrases: ['ताजा खबर', 'बड़ी खबर', 'badi khabar', 'taza khabar'],
  },
  science: {
    words: ['विज्ञान', 'वैज्ञानिक', 'अंतरिक्ष', 'प्रयोगशाला', 'ब्रह्मांड', 'vaigyanik', 'antariksh', 'brahmand'],
    phrases: [],
  },
  relationships: {
    words: ['विवाह', 'vivah'],
    phrases: ['पति पत्नी', 'सास बहू', 'pati patni', 'saas bahu'],
  },
  beauty: {
    words: ['त्वचा', 'मेकअप', 'सौंदर्य', 'tvacha'],
    phrases: ['घरेलू नुस्खा', 'चेहरे की चमक', 'चेहरे के दाग', 'बालों के लिए', 'बालों का', 'gharelu nuskha', 'chehre ke daag', 'chehre ki chamak', 'baalon ke liye', 'baalon ka'],
  },
  family: {
    words: ['परिवार', 'बच्चे', 'बच्चों', 'माता', 'पिता', 'दादी', 'नानी', 'बचपन', 'मम्मी', 'पापा', 'parivar', 'parivaar', 'bachche', 'bacchon', 'bachchon', 'bachpan'],
    phrases: ['माँ के हाथ', 'maa ke haath'],
  },
  home: {
    words: ['सजावट', 'sajawat', 'sajavat'],
    phrases: ['घर की सफाई', 'कमरे की', 'ghar ki safai', 'kamre ki'],
  },
  vehicles: {
    words: ['कार', 'बाइक', 'मोटरसाइकिल', 'स्कूटर', 'माइलेज'],
    phrases: ['नई गाड़ी', 'पुरानी गाड़ी', 'गाड़ी की सर्विस', 'nayi gaadi', 'purani gaadi', 'nayi gadi', 'purani gadi', 'gaadi ka engine'],
  },
};

/**
 * The lexicon's romanised Hindi terms. Only these are matched through
 * spelling-variant folding (text-normalize.ts: foldRomanised), so "udas",
 * "udaaas" and "ghussa" reach "udaas" and "gussa", while English entries keep
 * exact matching. Terms whose folded form collides with a common English word
 * are left out; scripts/fold-collisions.mjs checks this against a dictionary.
 */
export const ROMANISED_HINDI: ReadonlySet<string> = new Set([
  // charged
  'khushi', 'khush', 'udaas', 'tanha', 'tanhai', 'akela', 'akeli', 'dard', 'dukh', 'dukhi',
  'aansu', 'rona', 'dhoka', 'dhokha', 'bewafa', 'bewafai', 'judai', 'gussa', 'gusse',
  'naraz', 'chinta', 'ghabrahat', 'pareshan', 'mehnat', 'safalta', 'sangharsh', 'himmat',
  'pyaar', 'pyar', 'mohabbat', 'ishq', 'sanam', 'dilbar',
  'dil dukhta', 'suna suna', 'toota dil', 'bahut hua', 'meri jaan', 'dil toot gaya',
  'dil tod diya',
  // topics
  'gaana', 'nachna', 'bhangra', 'garba', 'khana', 'nashta', 'paneer', 'biryani', 'masala',
  'padhai', 'nivesh', 'samachar', 'khabar', 'vigyan', 'rishta', 'shaadi',
  ...Object.values(HINDI_TOPICS).flatMap(({ words }) => words.filter((word) => /^[a-z]+$/.test(word) && word !== 'saree')),
]);

function withHindi(topics: typeof TOPICS): typeof TOPICS {
  const merged = { ...topics };
  for (const key of Object.keys(HINDI_TOPICS) as (keyof typeof TOPICS)[]) {
    const { words, phrases } = topics[key];
    const more = HINDI_TOPICS[key];
    merged[key] = {
      ...topics[key],
      words: [...new Set([...words, ...more.words])],
      phrases: [...new Set([...phrases, ...more.phrases])],
    };
  }
  return merged;
}

export const LEXICON: Record<ClassifiableCategory, CategoryLexicon> = {
  ...CHARGED,
  ...withHindi(TOPICS),
};

/**
 * Tie-break order, most specific first, and — crucially — charged before
 * topics. Position decides the winner when two categories score identically;
 * this is behaviour, not presentation. Charged outranks topic on a tie so a
 * reel that is emotionally charged AND on a topic (a heartbreak song, a
 * motivational gym clip) is counted for what detection cares about. Within
 * charged, the negative-loop categories lead because a missed negative loop
 * is the failure that matters.
 */
export const TIE_BREAK_ORDER: ClassifiableCategory[] = [
  'breakup',
  'angry',
  'anxious',
  'sad',
  'romantic',
  'motivational',
  'joyful',
  // topics
  'comedy',
  'music',
  'dance',
  'food',
  'fitness',
  'sports',
  'tech',
  'fashion',
  'travel',
  'gaming',
  'pets',
  'art',
  'entertainment',
  'learning',
  // taxonomy v2 topics: after the original set, so on a tie the label a reel
  // would already have received wins.
  'finance',
  'news',
  'science',
  'relationships',
  'beauty',
  'family',
  'home',
  'vehicles',
];
