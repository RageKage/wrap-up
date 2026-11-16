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

test('0% program is framed as building toward, not as a failure', () => {
  const r = Reader.read(fx('blocks.txt'));
  const note = Writer.build(base({ items: r.items }));
  assert.match(note, /building toward turn-taking during play/i);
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

test('meal amounts in parent words, and unknown amounts just say what they had', () => {
  const entries = [{ id: 1, kind: 'meal', mins: 730, mt: 'lunch', foods: [
    { name: 'Pizza', amt: 'some' }, { name: 'Yogurt', amt: '' }, { name: 'Apple', amt: 'all' }, { name: 'Crackers', amt: 'bit' }, { name: 'Sandwich', amt: 'most' }] }];
  const note = Writer.build(base({ entries: entries }));
  assert.match(note, /Lunch \(12:10 PM\): had some of the pizza, had yogurt, finished the apple, tried a few bites of the crackers and ate most of the sandwich\./);
});

test('bathroom: reminders vs all steps, hand washing outcomes', () => {
  const mk = (q, h) => Writer.build(base({ entries: [{ id: 1, kind: 'bathroom', mins: 612, q: q, h: h, t: '' }] }));
  assert.match(mk('smooth', 'self'), /Bathroom \(10:12 AM\): followed all the steps and washed hands independently\./);
  assert.match(mk('some', 'prompt'), /followed the steps with a few reminders and washed hands with a reminder\./);
  assert.match(mk('smooth', 'no'), /followed all the steps\. We’ll keep practicing handwashing\./);
  assert.doesNotMatch(mk('smooth', ''), /hand/i);
});

test('quick notes: only the latest favorite, all new things, behaviors held back', () => {
  const entries = [
    { id: 1, kind: 'note', fav: 'trampoline', win: 'high five', text: '' },
    { id: 2, kind: 'note', fav: 'the ball pit', win: 'waving hello', text: '' },
    { id: 3, kind: 'note', fav: '', win: '', text: 'He cried at cleanup.' }
  ];
  const note = Writer.build(base({ entries: entries }));
  assert.match(note, /ball pit/);
  assert.doesNotMatch(note, /trampoline/);
  assert.match(note, /Something new today: high five and waving hello\./);
  assert.doesNotMatch(note, /cried/);
  assert.equal(Writer.withheld(entries).length, 1);
  const forced = entries.map(e => e.id === 3 ? Object.assign({}, e, { force: true }) : e);
  assert.match(Writer.build(base({ entries: forced })), /cried at cleanup\./);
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
  assert.match(note, /Sam/);
  assert.match(note, /He did especially well/);
});

test('report format: the parent note has the programs in plain words and nothing else', () => {
  const r = Reader.read(fx('report-style.txt'));
  const note = Writer.build(base({ items: r.items }));
  assert.match(note, /We worked on labeling common objects, cooperative play and sharing, and following two-step instructions\./); // best-going first
  assert.match(note, /did especially well with labeling common objects and cooperative play and sharing/);
  assert.match(note, /made nice progress with following two-step instructions/);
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
  assert.match(note, /We worked on asking for a break and tolerating transitions and will keep building these skills together\./);
  assert.equal((note.match(/asking for a break/g) || []).length, 1);
});
