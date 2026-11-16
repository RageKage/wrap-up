'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const Reader = require('../js/reader.js');

const fx = (n) => fs.readFileSync(path.join(__dirname, 'fixtures', n), 'utf8');
const names = (r) => r.items.map(i => i.name);
const get = (r, name) => r.items.find(i => i.name.toLowerCase() === name.toLowerCase());
const leftBy = (r, reason) => r.left.filter(l => l.reason === reason);

test('blocks: keeps only real programs, in order', () => {
  const r = Reader.read(fx('blocks.txt'));
  assert.deepEqual(names(r), ['Requesting', 'Following 2-step instructions', 'Labeling common objects', 'Turn-taking during play']);
});

test('blocks: scores map to Great / Progress / Practicing', () => {
  const r = Reader.read(fx('blocks.txt'));
  assert.equal(get(r, 'Requesting').status, 'great');
  assert.equal(get(r, 'Following 2-step instructions').status, 'growing');
  assert.equal(get(r, 'Labeling common objects').status, 'great');
});

test('blocks: data but 0% is Practicing, not dropped', () => {
  const r = Reader.read(fx('blocks.txt'));
  const t = get(r, 'Turn-taking during play');
  assert.ok(t, 'program with 0% must be kept');
  assert.equal(t.pct, 0);
  assert.equal(t.status, 'practicing');
});

test('blocks: not run / no data is left out', () => {
  const r = Reader.read(fx('blocks.txt'));
  const nr = leftBy(r, 'notrun').map(l => l.text.toLowerCase());
  assert.equal(nr.length, 2);
  assert.ok(nr.some(t => t.includes('identifying emotions')));
  assert.ok(nr.some(t => t.includes('intraverbal')));
  assert.ok(!names(r).some(n => /emotions|intraverbal/i.test(n)));
});

test('blocks: behaviors are kept out, including ones hiding in notes', () => {
  const r = Reader.read(fx('blocks.txt'));
  const b = leftBy(r, 'behavior').map(l => l.text.toLowerCase());
  assert.ok(b.some(t => t.includes('tantrum')));
  assert.ok(b.some(t => t.includes('self-injury')));
  assert.ok(b.some(t => t.includes('cried')));
});

test('blocks: technique, trial narrative and initials never become programs', () => {
  const r = Reader.read(fx('blocks.txt'));
  const joined = names(r).join(' | ');
  assert.ok(!/echo|fading|modeling|time delay|prompt|trial|KR/i.test(joined), joined);
});

test('flat: programs and scores', () => {
  const r = Reader.read(fx('flat.txt'));
  assert.deepEqual(names(r), ['Requesting', 'Following 2-step instructions', 'Receptive ID: common objects', 'Imitation: motor actions', 'Waiting / delay tolerance', 'Matching', 'Name response']);
  assert.equal(get(r, 'Requesting').status, 'great');
  assert.equal(get(r, 'Following 2-step instructions').status, 'growing');
  assert.equal(get(r, 'Receptive ID: common objects').status, 'great');
  assert.equal(get(r, 'Imitation: motor actions').status, 'growing');
  assert.equal(get(r, 'Waiting / delay tolerance').status, 'growing');
  assert.equal(get(r, 'Matching').status, 'great');
  assert.equal(get(r, 'Name response').status, 'practicing');
});

test('flat: left-out sorted into the right reasons', () => {
  const r = Reader.read(fx('flat.txt'));
  assert.equal(leftBy(r, 'notrun').length, 2);
  assert.equal(leftBy(r, 'behavior').length, 1);
  const d = leftBy(r, 'details').map(l => l.text.toLowerCase()).join(' | ');
  assert.ok(d.includes('echo fading'));
  assert.ok(d.includes('time delay'));
  assert.ok(d.includes('first 4 trials'));
});

test('loose: titles, bare scores, and chatty lines', () => {
  const r = Reader.read(fx('loose.txt'));
  assert.deepEqual(names(r), ['Mand training', 'Sit and attend', 'Pretend play']);
  assert.equal(get(r, 'Mand training').pct, 70);
  assert.equal(get(r, 'Sit and attend').pct, 80);
  assert.equal(get(r, 'Sit and attend').status, 'great');
  assert.equal(get(r, 'Pretend play').pct, 30);
  assert.equal(get(r, 'Pretend play').status, 'practicing');
});

test('empty and junk input never throws', () => {
  assert.deepEqual(Reader.read('').items, []);
  assert.deepEqual(Reader.read(null).items, []);
  assert.doesNotThrow(() => Reader.read('\n\n   \n%%%\n--\n1/0\n'));
});

test('put back turns a kept-out line into a program', () => {
  const it = Reader.itemFromLine('Social greetings — not run', 'p99');
  assert.equal(it.name, 'Social greetings');
  assert.equal(it.status, 'growing');
});

// ---------- a report-style summary: prose-heavy, split into sections (an invented summary in the layout of a real one) ----------

const real = () => fx('report-style.txt');

test('report format: finds the three programs with the right scores and statuses', () => {
  const r = Reader.read(real());
  assert.deepEqual(names(r), ['Labeling Common Objects', 'Following Two-Step Instructions', 'Cooperative Play & Sharing']);
  assert.deepEqual(r.items.map(i => [i.pct, i.status]), [[85, 'great'], [60, 'growing'], [95, 'great']]);
});

test('report format: the score comes from a "Data/Progress" line that also tells a story', () => {
  const r = Reader.read(real());
  assert.equal(get(r, 'Following Two-Step Instructions').result, '6/10 · 60%');
  const d = leftBy(r, 'details').map(l => l.text).join(' | ');
  assert.match(d, /Data\/Progress: 85% independent/);  // the story part stays visible in the kept-out panel
});

test('report format: a behavior is never a program, wherever it hides', () => {
  const r = Reader.read(real());
  assert.ok(!names(r).some(n => /property|throw|protest|crying|verbal/i.test(n)), names(r).join(' | '));
  const b = leftBy(r, 'behavior').map(l => l.text.toLowerCase()).join(' | ');
  assert.match(b, /property destruction/);
  assert.match(b, /verbal protest/);
  assert.match(b, /prior to the escalation of throwing materials/); // in the caregiver notes, outside the behavior section
});

test('report format: headings are structure, not content', () => {
  const r = Reader.read(real());
  const all = r.left.map(l => l.text).join(' | ');
  assert.doesNotMatch(all, /^Skill Acquisition Programs|\| Skill Acquisition Programs|Session Overview/);
  assert.equal(Reader.headerSection('Skill Acquisition Programs'), 'skills');
  assert.equal(Reader.headerSection('Behavior Reduction & Maladaptive Behaviors'), 'behavior');
  assert.equal(Reader.headerSection('Reinforcement & Prompting Summary'), 'other');
  assert.equal(Reader.headerSection('Caregiver Involvement & Plan for Next Session'), 'other');
  assert.equal(Reader.headerSection('Session Overview & Antecedents'), 'other');
});

test('headings are not mistaken for programs, or programs for headings', () => {
  assert.equal(Reader.headerSection('Delayed reinforcement tolerance'), null);
  assert.equal(Reader.headerSection('Next Steps: Continue current prompting levels.'), null); // a field, not a heading
  assert.equal(Reader.headerSection('Matching - 80%'), null);
  const r = Reader.read('Tolerating delays - 70%\nPlay skills - 90%');
  assert.deepEqual(r.items.map(i => i.name), ['Tolerating delays', 'Play skills']);
});

test('billing codes and praise are not behaviors, real behavior words still are', () => {
  assert.equal(Reader.isBehavior('CPT Code: 97153 (Adaptive Behavior Treatment by Protocol)'), false);
  assert.equal(Reader.isBehavior('Reinforcers Used: Behavior-specific praise, high-fives'), false);
  assert.equal(Reader.isBehavior('Supervising BCBA (Behavior Analyst)'), false);
  assert.equal(Reader.isBehavior('Behavior: 2 incidents'), true);
  assert.equal(Reader.isBehavior('Vocal Protest / Whining'), true);
  assert.equal(Reader.isBehavior('Tantrum - 1 episode'), true);
});

test('report format: the rules agree with the hand-made labels (regression check, not a generalization test)', () => {
  const gold = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'eval', 'gold.json'), 'utf8'))['report-style.txt'];
  const lines = Reader.normalize(real());
  const got = Reader.rulesLabels(lines);
  const wrong = got.map((g, i) => (g === gold[i] ? null : i + 1 + ': ' + gold[i] + ' vs ' + g + ' ' + lines[i].slice(0, 40))).filter(Boolean);
  assert.deepEqual(wrong, []);
});
