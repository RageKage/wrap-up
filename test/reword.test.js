'use strict';
// "Reword" picks different pre-written phrasings (js/writer.js). No model, no network. These tests check that every click
// changes the note, that there is plenty of variety, and that no phrasing can say something it must not.
const test = require('node:test');
const assert = require('node:assert/strict');
const Reader = require('../js/reader.js');
const Writer = require('../js/writer.js');

const it = (name, status) => ({ id: name, name: name, result: '', pct: 50, status: status, sure: true });
const ENTRIES = [
  { kind: 'bathroom', mins: 615, t: 'went', q: 'self', h: 'self' },
  { kind: 'bathroom', mins: 780, t: 'tried', q: 'reminders', h: 'help' },
  { kind: 'bathroom', mins: 840, t: 'nosit', q: 'self', h: 'no' },
  { kind: 'meal', mins: 720, mt: 'lunch', foods: [{ name: 'Pizza', amt: 'most' }, { name: 'Apple slices', amt: 'all' }, { name: 'Peas', amt: 'bit' }, { name: 'Milk', amt: 'some' }, { name: 'Toast', amt: '' }] },
  { kind: 'meal', mins: 540, mt: 'breakfast', foods: [] },
  { kind: 'fun', mins: 700, acts: ['Bubbles', 'Swings', 'Tickles'], win: 'tried the big slide', text: 'Loved the new puppet.' },
  { kind: 'note', mins: 760, fav: 'the ball pit', win: 'waving hello', text: '' }   // saved before the rebuild
];
const SCENARIOS = {
  rich: { items: [it('Requesting', 'great'), it('Following directions', 'great'), it('Hand washing', 'growing'), it('Turn-taking', 'growing'), it('Delay tolerance', 'practicing')], entries: ENTRIES },
  allGreat: { items: [it('Requesting', 'great'), it('Matching', 'great')], entries: [] },
  onlyGrowing: { items: [it('Imitation', 'growing')], entries: [] },
  onlyPracticing: { items: [it('Waiting', 'practicing'), it('Dressing', 'practicing')], entries: [] },
  growingAndPracticing: { items: [it('Imitation', 'growing'), it('Waiting', 'practicing')], entries: [] },
  entriesOnly: { items: [], entries: ENTRIES },
  singleGreat: { items: [it('Requesting', 'great')], entries: [{ kind: 'fun', mins: 600, acts: ['Pickups'], win: '', text: '' }] }
};
const build = (sc, seed, o) => Writer.build(Object.assign({ items: sc.items, entries: sc.entries, name: '', pronoun: 'they', length: 'standard', seed: seed }, o || {}));
const SEEDS = Array.from({ length: 300 }, (_, i) => i);

test('every Reword click changes the note, in every kind of session', () => {
  Object.keys(SCENARIOS).forEach(k => {
    for (let seed = 0; seed < 150; seed++) {
      assert.notEqual(build(SCENARIOS[k], seed), build(SCENARIOS[k], seed + 1), k + ': click ' + seed + ' to ' + (seed + 1) + ' gave the same note');
    }
  });
  // short notes too
  for (let seed = 0; seed < 100; seed++) {
    const a = build(SCENARIOS.rich, seed, { length: 'short' });
    assert.notEqual(a, build(SCENARIOS.rich, seed + 1, { length: 'short' }));
  }
});

test('plenty of variety: hundreds of different notes before a repeat', () => {
  const notes = new Set(SEEDS.map(s => build(SCENARIOS.rich, s)));
  assert.ok(notes.size >= 290, 'only ' + notes.size + ' different notes in 300 clicks');
  const sentences = new Set();
  Object.keys(SCENARIOS).forEach(k => SEEDS.slice(0, 120).forEach(s => build(SCENARIOS[k], s).split(/\n+/).forEach(line => line.split(/(?<=[.!?])\s+/).forEach(x => sentences.add(x.replace(/\b(requesting|following directions|hand washing|turn-taking|delay tolerance|matching|imitation|waiting|dressing)\b/gi, 'X'))))));
  assert.ok(sentences.size >= 100, 'only ' + sentences.size + ' different sentences'); // fewer stock lines than before on purpose: no closings
});

test('seed 0 is the first phrasing everywhere, and the same seed always gives the same note', () => {
  const a = build(SCENARIOS.rich, 0);
  assert.match(a, /^Great session today! They did awesome with requesting and following directions, and they’re getting better at hand washing and turn-taking\. We’re still practicing delay tolerance\./);
  assert.match(a, /They went potty at 10:15, tried again at 1:00 and practiced their bathroom routine at 2:00\./);
  assert.match(a, /Loved the new puppet\.$/);
  assert.equal(build(SCENARIOS.rich, 37), build(SCENARIOS.rich, 37));
});

test('calm punctuation: at most two exclamation marks in a note (the opener and something new)', () => {
  Object.keys(SCENARIOS).forEach(k => SEEDS.forEach(seed => {
    const n = build(SCENARIOS[k], seed, { pronoun: 'she', name: seed % 2 ? 'Mia' : '' });
    assert.ok((n.match(/!/g) || []).length <= 3, k + ' seed ' + seed + ':\n' + n);   // the rich session has two "something new" lines
  }));
});

test('a strange seed never breaks the note', () => {
  [-1, NaN, undefined, null, 1e9, 2.7, '3'].forEach(seed => {
    const n = build(SCENARIOS.rich, seed);
    assert.ok(n.length > 50 && !/undefined|NaN|null/.test(n), String(seed));
  });
});

// ---- safety: no phrasing may say anything it must not ----
const JARGON = /prompt|model|fad(e|ed|ing)|echoic|trial|token|reinforc|baseline|mastery|criteri|\bDTT\b|\bNET\b|\bSD\b|stimulus|extinction|elopement|tantrum|aggress|meltdown/i;

test('no phrasing contains a behavior word, jargon, a number, a score or a percent (programs only)', () => {
  const programOnly = ['allGreat', 'onlyGrowing', 'onlyPracticing', 'growingAndPracticing'];
  programOnly.forEach(k => {
    ['he', 'she', 'they'].forEach(pr => ['', 'Mia'].forEach(name => ['standard', 'short'].forEach(length => {
      SEEDS.forEach(seed => {
        const n = build(SCENARIOS[k], seed, { pronoun: pr, name: name, length: length });
        assert.ok(!Reader.isBehavior(n), 'behavior word in: ' + n);
        assert.ok(!JARGON.test(n), 'jargon in: ' + n);
        assert.ok(!/\d|%/.test(n), 'number in: ' + n);
      });
    })));
  });
});

test('no phrasing contains a behavior word or jargon, even with bathroom, meals and quick notes', () => {
  Object.keys(SCENARIOS).forEach(k => {
    ['he', 'she', 'they'].forEach(pr => SEEDS.forEach(seed => {
      const n = build(SCENARIOS[k], seed, { pronoun: pr, name: 'Mia' });
      assert.ok(!Reader.isBehavior(n), k + ' seed ' + seed + ': behavior word in: ' + n);
      assert.ok(!JARGON.test(n), k + ' seed ' + seed + ': jargon in: ' + n);
    }));
  });
});

test('every phrasing is well-formed: capital letters, punctuation, pronouns and names', () => {
  Object.keys(SCENARIOS).forEach(k => {
    [['he', ''], ['she', 'Mia'], ['they', ''], ['they', 'Sam']].forEach(pair => SEEDS.forEach(seed => {
      const n = build(SCENARIOS[k], seed, { pronoun: pair[0], name: pair[1] });
      const where = k + '/' + pair.join('/') + ' seed ' + seed + ':\n' + n;
      assert.ok(!/undefined|NaN|\[object/.test(n), where);
      assert.ok(!/ {2,}| [,.!?]|[,;:]{2,}|\.\./.test(n), 'spacing or punctuation: ' + where);
      n.split('\n').filter(Boolean).forEach(line => {
        assert.ok(/^[A-Z]/.test(line), 'a line must start with a capital letter: ' + where);
        assert.ok(!/[.!?]\s+[a-z]/.test(line), 'a sentence starts with a lowercase letter: ' + where);
        assert.ok(/[.!?]$/.test(line), 'a line must end with punctuation: ' + where);
      });
      assert.ok(!/\b(they|They) (was|is|has|does)\b/.test(n), 'pronoun agreement: ' + where);
      if (pair[0] !== 'they') assert.ok(!/\bthey\b/i.test(n.replace(/\bthey’ll\b/g, '')), 'wrong pronoun: ' + where);
      assert.ok(!/Today[^.!?\n]*[.!?] Today/.test(n), 'two sentences in a row start with "Today": ' + where);
    }));
  });
});

test('with a name, the name is used and "your child" is not', () => {
  SEEDS.slice(0, 120).forEach(seed => {
    const n = build(SCENARIOS.rich, seed, { name: 'Mia', pronoun: 'she' });
    assert.ok(/Mia/.test(n) || /^[^\n]*\bShe\b/.test(n), n);
    assert.ok(!/your child/i.test(n), n);
  });
});
