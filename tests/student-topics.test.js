// @vitest-environment node
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { classify, classifyDetailed } from '../src/shared/classifier.ts';
import { isCharged } from '../src/shared/taxonomy.ts';

const cases = JSON.parse(readFileSync('tests/fixtures/student-topics.json', 'utf8'));
const read = (captionText, hashtags = [], audioName = null) => classifyDetailed({ captionText, hashtags, audioName });
const topicOf = (text, tags) => read(text, tags).topic?.category ?? 'none';
const count = (rows, test) => rows.filter(([, allowed, text, tags]) => test(allowed, topicOf(text, tags))).length;

// Made-up captions by the author of the word lists: coverage, not accuracy.
describe('study, work, coding and film-edit topics', () => {
  it.each([['first', 46, 0], ['second', 36, 4]])('names most of the %s set', (set, least, mostWrong) => {
    expect(count(cases[set], (allowed, topic) => allowed.includes(topic))).toBeGreaterThanOrEqual(least);
    expect(count(cases[set], (allowed, topic) => topic !== 'none' && !allowed.includes(topic))).toBeLessThanOrEqual(mostWrong);
  });

  it('adds no tone', () => {
    for (const set of ['first', 'second']) for (const [, , text, tags] of cases[set]) {
      expect(read(text, tags).tone, text).toBeNull();
    }
  });

  it('keeps a feeling about study or work a feeling', () => {
    const lost = cases.emotional.filter(([, text, tags]) => !isCharged(read(text, tags).result?.category ?? 'neutral')).map(([, text]) => text);
    // Both were missed before these terms existed: "job interview" is an older
    // phrase that outscores "anxiety", and "दुखी" is not in the word list.
    expect(lost).toEqual(['Anxiety before every job interview round', 'दाखिला नहीं मिला, बहुत दुखी हूँ']);
  });

  it('lets a new hashtag name the topic without hiding the feeling', () => {
    const { result, topic } = read('so anxious right now', ['collegeadmissions']);
    expect(result.category).toBe('anxious');
    expect(topic.category).toBe('learning');
  });
});

it('does not let a tag about the audience outweigh the subject', () => {
  expect(topicOf('when the wifi dies five minutes before the deadline', ['relatable', 'college', 'exams'])).toBe('comedy');
  expect(topicOf('my cat has opinions about this cushion', ['filmmaker'])).toBe('pets');
});

describe('one everyday Hindi word', () => {
  const label = (text, tags = [], audio = null) => classify({ captionText: text, hashtags: tags, audioName: audio })?.category;

  it.each(['khana kha liya kya', 'खाना खा लिया क्या', 'sangeet mein late aaye', 'naukri aur main', 'कॉलेज का वो दिन'])('does not name a topic: %s', (text) => {
    expect(label(text)).toBe('neutral');
  });

  it('counts beside other evidence or as a hashtag', () => {
    expect(label('khana aur paneer')).toBe('food');
    expect(label('hostel ka khana')).toBe('food');
    expect(label('aaj ka video', ['khana'])).toBe('food');
    expect(label('सरकारी नौकरी की तैयारी')).toBe('learning');
  });

  it('does not let a song title take its place', () => {
    expect(label('khana kha liya kya', [], 'Sad heartbroken lonely')).toBe('neutral');
  });
});
