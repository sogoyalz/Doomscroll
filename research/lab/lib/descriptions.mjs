// What each topic means, in words, for candidates that use descriptions.
// `several` gives different sides of a topic. `near` names subjects that share
// words with it but belong elsewhere.
import { TOPIC_DESCRIPTIONS } from '../../../scripts/lib/encoder.mjs';

export const ONE = TOPIC_DESCRIPTIONS;
export const NO_SUBJECT = 'nothing in particular';
/** Lines a caption without a subject should sit close to. */
export const NOTHING = [`This text is about ${NO_SUBJECT}.`, 'This text has no subject.', 'This text only asks people to like, follow, share or comment.', 'This text is a short reaction or a mood.'];
export const sentence = (words) => `This text is about ${words}.`;
export const notSentence = (words) => `This text is not about ${words}.`;

export const SEVERAL = {
  education: ['exams, marks and revising for a test', 'a teacher explaining a lesson in class', 'school, college and hostel life as a student', 'learning a language or subject'],
  careers: ['job interviews and CV advice', 'working in an office with a boss', 'being hired, laid off or promoted', 'starting a small business or freelancing'],
  technology: ['phones, laptops and gadgets', 'programming and software bugs', 'apps, internet and settings', 'robots and electronics'],
  science: ['space, planets and rockets', 'a physics or chemistry experiment', 'how nature works, explained by researchers', 'the human body and biology facts'],
  finance: ['saving money and budgeting', 'shares, funds and investing', 'loans, tax and insurance', 'the cost of living and salary'],
  news: ['breaking events reported today', 'elections, government and courts', 'an accident, flood or strike', 'price rises and new rules announced'],
  'film-tv': ['a movie scene, actor role or director', 'a series, episode or season finale', 'a film review or trailer', 'cinema and theatre screenings'],
  celebrity: ['a famous person seen in public', 'gossip about stars and their relationships', 'red carpets, paparazzi and fans', 'influencers and their scandals'],
  music: ['singing a song', 'playing an instrument', 'a new track, album or playlist', 'recording and producing music'],
  dance: ['dance steps and choreography', 'a dance performance on stage', 'learning a dance routine', 'people dancing at a party'],
  gaming: ['playing a video game', 'a boss fight, level or rank', 'board games, cards and chess', 'streaming games with a squad'],
  art: ['painting and drawing', 'pottery, crochet and handmade crafts', 'an artist showing a finished piece', 'carving, calligraphy and murals'],
  'everyday-humour': ['a joke about daily life', 'relatable awkward moments', 'funny habits of friends and neighbours', 'a comic sketch about ordinary people'],
  sports: ['a match, goal or final score', 'cricket, football or wrestling', 'an athlete winning or losing a race', 'a referee decision and team news'],
  fitness: ['a workout or exercise routine', 'lifting weights at the gym', 'losing weight and building muscle', 'running and stretching for training'],
  health: ['symptoms and illness', 'a doctor giving medical advice', 'hospital, medicine and recovery', 'mental health and sleep problems'],
  food: ['cooking a recipe', 'eating at a restaurant or street stall', 'baking, snacks and sweets', 'the taste of a dish'],
  travel: ['a trip, flight or train journey', 'hotels, beaches and mountains', 'packing and visas', 'exploring a city or country'],
  fashion: ['an outfit and clothes', 'sarees, suits and tailoring', 'shoes, bags and jewellery', 'shopping for a wardrobe'],
  beauty: ['makeup and lipstick', 'skincare and creams', 'hair styling and colouring', 'nails, henna and salon visits'],
  home: ['decorating a room', 'cleaning and organising the house', 'repairs, furniture and plumbing', 'kitchen, bathroom and balcony ideas'],
  'pets-nature': ['a pet dog or cat', 'wild animals and birds', 'plants, trees and gardening', 'rivers, forests and rain'],
  vehicles: ['a car or motorbike', 'driving and parking', 'engine repair and mileage', 'trucks, scooters and electric cars'],
  lifestyle: ['a daily routine', 'a slow day at home alone', 'habits, planning and rest', 'living alone in a new city'],
  relationships: ['falling in love and dating', 'a breakup and missing someone', 'friendship and trust', 'arguments between partners'],
  family: ['parents and children', 'grandparents and siblings', 'a new baby', 'life in a family house'],
  'culture-religion': ['a festival celebration', 'prayer, temple, mosque or church', 'wedding rituals and customs', 'traditions of a community'],
};

export const NEAR = {
  education: ['a scientific discovery', 'job interviews'], careers: ['school exams', 'personal savings'],
  technology: ['playing video games', 'a scientific experiment'], science: ['a school exam', 'medical advice'],
  finance: ['a job promotion', 'government news'], news: ['gossip about famous people', 'a history lesson'],
  'film-tv': ['a singer releasing a song', 'gossip about actors'], celebrity: ['the plot of a film', 'ordinary couples'],
  music: ['dance steps', 'a film scene'], dance: ['singing a song', 'a gym workout'],
  gaming: ['a real sports match', 'computer repair'], art: ['makeup and nail designs', 'home decoration'],
  'everyday-humour': ['family life', 'a serious story'], sports: ['a gym workout', 'a video game'],
  fitness: ['a sports match', 'medical treatment'], health: ['a gym workout', 'skincare'],
  food: ['a diet for losing weight', 'cleaning the kitchen'], travel: ['cars and engines', 'wild nature'],
  fashion: ['makeup and hair', 'home textiles'], beauty: ['clothes and outfits', 'medical skin problems'],
  home: ['cooking a meal', 'a hotel stay'], 'pets-nature': ['a holiday trip', 'a science lesson'],
  vehicles: ['a train journey', 'gadgets and phones'], lifestyle: ['home decoration', 'a gym programme'],
  relationships: ['parents and children', 'a love song'], family: ['dating and breakups', 'a religious wedding'],
  'culture-religion': ['a holiday trip', 'cooking a meal'],
};
