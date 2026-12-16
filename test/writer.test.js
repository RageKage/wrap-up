'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const Reader = require('../js/reader.js');
const Writer = require('../js/writer.js');

const fx = (n) => fs.readFileSync(path.join(__dirname, 'fixtures', n), 'utf8');
const base = (over) => Object.assign({ items: [], entries: [], name: '', pronoun: 'they', length: 'standard', seed: 0 }, over);

test('empty session writes nothing', () => {
  assert.equal(Writer.build(base()), '');
});

test('note from a noisy summary: programs only, no jargon, no initials, no scores, no behaviors', () => {
  const r = Reader.read(fx('blocks.txt'));
  const note = Writer.build(base({ items: r.items }));
  assert.match(note, /requesting/i);
  assert.match(note, /following 2-step instructions/i);
  assert.match(note, /turn-taking during play/i);
  assert.doesNotMatch(note, /echo|fading|modeling|time delay|prompt|trial|\bKR\b/i);
  assert.doesNotMatch(note, /tantrum|self-injury|cried|upset|episode/i);
  assert.doesNotMatch(note, /\d+\s*%|\d+\/\d+/);
  assert.doesNotMatch(note, /emotions|intraverbal/i);
});

test('0% program is framed as still practicing, never as a failure', () => {
  const r = Reader.read(fx('blocks.txt'));
  const note = Writer.build(base({ items: r.items }));
  assert.match(note, /still practicing turn-taking during play/i);
  assert.doesNotMatch(note, /fail|struggl|couldn’t|could not|didn’t|did not|wasn’t able/i);
});

test('Leave out removes a program from the note', () => {
  const r = Reader.read(fx('blocks.txt'));
  const items = r.items.map(i => i.name === 'Requesting' ? Object.assign({}, i, { status: 'skip' }) : i);
  assert.doesNotMatch(Writer.build(base({ items: items })), /requesting/i);
});

test('mand and tact become parent words', () => {
  assert.equal(Writer.friendly('Mand training'), 'requesting');
  assert.equal(Writer.friendly('Tact'), 'labeling');
  assert.equal(Writer.friendly('Receptive ID: common objects'), 'identifying common objects');
  assert.equal(Writer.friendly('Manding (Requesting) for Preferred Items/Activities'), 'requesting');
  assert.equal(Writer.friendly('Intraverbal Fill-Ins (Wh- Questions)'), 'answering questions');
  assert.equal(Writer.friendly('Functional Play & Turn-Taking'), 'play and turn-taking');
});

test('meals read like a person wrote them: time, his or her food, and no repeated "ate"', () => {
  const entries = [{ id: 1, kind: 'meal', mins: 730, mt: 'lunch', foods: [
    { name: 'Pizza', amt: 'some' }, { name: 'Yogurt', amt: '' }, { name: 'Apple', amt: 'all' }, { name: 'Crackers', amt: 'bit' }, { name: 'Sandwich', amt: 'most' }] }];
  const note = Writer.build(base({ entries: entries, pronoun: 'he' }));
  assert.match(note, /For lunch around 12:10, he ate some of his pizza, had yogurt, ate all of his apple, tried a few bites of his crackers and ate most of his sandwich\./);
  const two = Writer.build(base({ pronoun: 'she', entries: [{ id: 1, kind: 'meal', mins: 720, mt: 'lunch', foods: [{ name: 'Pizza', amt: 'most' }, { name: 'Apple slices', amt: 'some' }] }] }));
  assert.match(two, /she ate most of her pizza and some of her apple slices/);
  assert.match(two, /around 12\b/);   // on the hour reads "around 12", not "12:00 PM"
  assert.match(Writer.build(base({ entries: [{ id: 1, kind: 'meal', mins: 600, mt: 'snack', foods: [] }] })), /They had snack around 10\./);
});

test('bathroom: times in plain words, and only the good news about steps and hand washing', () => {
  const mk = (q, h, pron) => Writer.build(base({ pronoun: pron || 'they', entries: [{ id: 1, kind: 'bathroom', mins: 612, q: q, h: h, t: '' }] }));
  assert.match(mk('self', 'self'), /They used the bathroom at 10:12 and did every step on their own, including washing their hands\./);
  assert.match(mk('reminders', 'help', 'he'), /He used the bathroom at 10:12 and washed his hands with a little help\./);
  assert.match(mk('self', 'no'), /used the bathroom at 10:12 and did every step on their own\./);
  assert.doesNotMatch(mk('self', 'no'), /hand/i);
  assert.doesNotMatch(mk('reminders', ''), /reminder|hand/i);  // reminders are not news for a parent
  // sessions saved before the rebuild used other codes
  assert.match(mk('smooth', 'prompt'), /with a little help/);
  assert.match(mk('smooth', 'self'), /did every step on their own/);
});

test('toilet training: went, tried again, and several trips in one sentence', () => {
  const entries = [
    { id: 1, kind: 'bathroom', mins: 615, t: 'went', q: 'self', h: 'self' },
    { id: 2, kind: 'bathroom', mins: 810, t: 'tried', q: 'self', h: 'self' }
  ];
  const note = Writer.build(base({ entries: entries, pronoun: 'he' }));
  assert.match(note, /He went potty at 10:15 and tried again at 1:30\./);
  assert.match(note, /He (followed all the steps and washed his hands on his own|did every step on his own, including washing his hands) each time\./);
});

test('highlights: what they enjoyed in natural words, something new, and behaviors held back', () => {
  const entries = [
    { id: 1, kind: 'fun', mins: 600, acts: ['Play-Doh', 'Swings'], win: 'gave a high five', text: '' },
    { id: 2, kind: 'note', mins: 640, fav: 'the ball pit', win: 'waving hello', text: '' },   // saved before the rebuild
    { id: 3, kind: 'fun', mins: 700, acts: [], win: '', text: 'He cried at cleanup.' }
  ];
  const note = Writer.build(base({ entries: entries, pronoun: 'he' }));
  assert.match(note, /He really enjoyed playing with Play-Doh, the swings and the ball pit today\./);
  assert.match(note, /He gave a high five!/);
  assert.match(note, /Something new today: waving hello!/);
  assert.doesNotMatch(note, /cried/);
  assert.equal(Writer.withheld(entries).length, 1);
  const forced = entries.map(e => e.id === 3 ? Object.assign({}, e, { force: true }) : e);
  assert.match(Writer.build(base({ entries: forced })), /He cried at cleanup\./);
  assert.equal(Writer.actPhrase('Tickles'), 'tickles');
  assert.equal(Writer.actPhrase('New toy car'), 'the new toy car');   // a typed activity gets "the" when it needs one
  assert.equal(Writer.actPhrase('magnet tiles'), 'magnet tiles');
  assert.equal(Writer.actPhrase('Elsa doll'), 'Elsa doll');
});

test('no stock closing lines, ever', () => {
  const items = [{ id: 'a', name: 'Requesting', status: 'great' }, { id: 'b', name: 'Waiting', status: 'growing' }];
  const entries = [{ id: 1, kind: 'bathroom', mins: 615, q: 'self', h: 'self', t: '' }, { id: 2, kind: 'fun', mins: 700, acts: ['Bubbles'], win: '', text: '' }];
  for (let seed = 0; seed < 200; seed++) {
    ['short', 'standard'].forEach(length => {
      const note = Writer.build(base({ items: items, entries: entries, seed: seed, length: length }));
      assert.doesNotMatch(note, /thank|see you|looking forward|support|partnering|pleasure|rest of your day|next session|next time/i, note);
    });
  }
});

test('short is shorter than standard, reword changes the wording', () => {
  const r = Reader.read(fx('flat.txt'));
  const std = Writer.build(base({ items: r.items }));
  const sh = Writer.build(base({ items: r.items, length: 'short' }));
  assert.ok(sh.length < std.length);
  assert.notEqual(Writer.build(base({ items: r.items, seed: 1 })), std);
});

test('name and pronoun are used when given', () => {
  const r = Reader.read(fx('flat.txt'));
  const note = Writer.build(base({ items: r.items, name: 'Sam', pronoun: 'he' }));
  assert.match(note, /^Sam /);
  assert.match(note, /\bHe did awesome with/);
  assert.doesNotMatch(note, /your child|\bthey\b/i);
});

test('report format: the parent note has the programs in plain words and nothing else', () => {
  const r = Reader.read(fx('report-style.txt'));
  const note = Writer.build(base({ items: r.items }));
  assert.match(note, /did awesome with labeling common objects and cooperative play and sharing/);   // what went well first
  assert.match(note, /getting better at following two-step instructions/);
  assert.equal((note.match(/labeling common objects/g) || []).length, 1);   // each program named once
  assert.doesNotMatch(note, /property|throw|protest|crying|break|stickers|bubbles|token|model|fading|prompt|J\.T\.|\d+\s*%|\d+\/\d+/i);
});

test('report format: mastered or maintained skills are left out of the parent note (decided by the user)', () => {
  const r = Reader.read(fx('report-style.txt'));
  const note = Writer.build(base({ items: r.items }));
  assert.doesNotMatch(note, /master|maintain|generaliz|matching|colors|shapes/i);
  assert.ok(!r.items.some(i => /matching|maintenance/i.test(i.name)));
});

test('therapist shorthand never reaches the note: abbreviations become plain words', () => {
  const f = (n) => Writer.friendly(n);
  assert.equal(f('Rec ID'), 'identifying objects');
  assert.equal(f('Follow Dir'), 'following directions');
  assert.equal(f('LR'), 'following directions');
  assert.equal(f('IV'), 'answering questions');
  assert.equal(f('MTS'), 'matching');
  assert.equal(f('FCT'), 'asking for help');
  assert.equal(f('Hand wash'), 'hand washing');
  assert.equal(f('Handwashing Chain'), 'hand washing');
  assert.equal(f('Receptive: Body Parts'), 'identifying body parts');
  assert.equal(f('Listener Responding'), 'following directions');
  assert.equal(f('Name resp'), 'responding to name');
});

test('when every program is still being practiced, the note says so once', () => {
  const items = [{ id: 'a', name: 'Asking for a Break', status: 'practicing' }, { id: 'b', name: 'Tolerating Transitions', status: 'practicing' }];
  const note = Writer.build(base({ items: items }));
  assert.match(note, /We worked on asking for a break and tolerating transitions and will keep practicing\./);
  assert.equal((note.match(/asking for a break/g) || []).length, 1);
});
