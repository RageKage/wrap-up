'use strict';
// One test per bug found by the stress test (eval/synth-eval.js). 15 of these 18 fail on the reader as it was before the
// stress test; the other 3 guard mistakes made and caught while fixing.
const test = require('node:test');
const assert = require('node:assert/strict');
const Reader = require('../js/reader.js');

const items = (text) => Reader.read(text).items;
const names = (text) => items(text).map(i => i.name);
const one = (text, name) => items(text).find(i => i.name.toLowerCase() === name.toLowerCase());

test('"20 trials correct" is a score, not "0 trials" (not run)', () => {
  const it = one('Intraverbals\nPerformance: 17 of 20 trials correct (85%)', 'Intraverbals');
  assert.ok(it); assert.equal(it.pct, 85);
});

test('"Money Skills" is a program, not a Monday date line', () => {
  assert.deepEqual(names('Money Skills - 80%\nMonitoring - 50%'), ['Money Skills', 'Monitoring']);
  assert.equal(Reader.classify('Tuesday, March 3').kind, 'meta');
  assert.equal(Reader.classify('Sun 3/1').kind, 'meta');
});

test('"Name Response" is a program, a bare "Name:" is a header field', () => {
  assert.equal(one('- Name Response: 70% independent (7/10 opportunities) with gestural prompts.', 'Name Response').pct, 70);
  assert.deepEqual(names('Name: Jane\nMatching - 90%'), ['Matching']);
});

test('a long goal sentence is teaching detail, not a program name', () => {
  const t = 'Putting on Coat\nGoal: Independently put on a coat across 3 different activities.\nData: 60%';
  assert.deepEqual(names(t), ['Putting on Coat']);
  assert.equal(items(t)[0].pct, 60);
  assert.deepEqual(names('Goal: Hand Washing\nData: 80%'), ['Hand Washing']);
});

test('a "no data" line with its own program name does not mark the previous program as not run', () => {
  assert.deepEqual(names('Matching - 80%\nPencil Grasp | No data | -\nPlay - 60%'), ['Matching', 'Play']);
  assert.deepEqual(names('Matching - 80%\nTrans Not targeted today\nPlay 8/10 ind'), ['Matching', 'Play']);
  assert.deepEqual(names('Intraverbals\nStatus: Not run this session'), []);
});

test('a behavior line ends the program block before it', () => {
  assert.deepEqual(names('Program: Color Matching\nAccuracy: 90%\nBehavior: Spinning Objects\nOperational Definition: Spinning toys.\nFrequency: 2'), ['Color Matching']);
});

test('a block with behavior-only fields is a behavior, whatever it is called', () => {
  assert.deepEqual(names('Zorbing\nOperational Definition: Doing the thing.\nAntecedent/Consequence: After a demand.'), []);
});

test('a stray score in a sentence never becomes a program\'s score', () => {
  assert.deepEqual(names('Bubbles\nTarget: blow bubbles.\nNotes: Previously mastered targets were maintained at 100% accuracy.'), []);
});

test('baseline and current: the current score wins', () => {
  assert.equal(one('Matching\nData/Progress: Baseline: 30% | Current: 80%', 'Matching').pct, 80);
  assert.equal(one('Matching\nData: Baseline 40% -> 70% today', 'Matching').pct, 70);
});

test('"Trials: 10 Correct: 8" is a score', () => {
  assert.equal(one('Program: Matching\nTrials: 10   Correct: 8   Prompted: 2', 'Matching').pct, 80);
});

test('decoration, page markers and page numbers are ignored and never become scores', () => {
  const t = '=== SKILL ACQUISITION ===\nMatching - 80%\n--- page break ---\nPage 2 of 2\nPlay - 60%\nElectronically signed by [Provider], RBT';
  assert.deepEqual(names(t), ['Matching', 'Play']);
  assert.deepEqual(items(t).map(i => i.pct), [80, 60]);
});

test('markdown bold, headings and tables are cleaned up', () => {
  const t = '## Skill Acquisition\n- **Manding:** 80% (8/10)\n| Program | Result |\n|---|---|\n| Play | 60% |';
  assert.deepEqual(names(t), ['Manding', 'Play']);
});

test('headings survive doubled spaces and tabs from copy-paste', () => {
  assert.equal(Reader.headerSection('Targets  Worked  On'), 'skills');
  assert.equal(Reader.headerSection('Behavior \t Intervention'), 'behavior');
  assert.deepEqual(names('Challenging  Behaviors\nHumming\nFrequency/Duration: 3 instances (Duration: 20 seconds)\nSkill  Acquisition\nMatching - 80%'), ['Matching']);
});

test('a plain Title Case line followed by teaching or data fields is a program name', () => {
  const r = Reader.read('Putting Away Materials\nTarget: Put away toys when asked.\nData: 80%');
  assert.deepEqual(r.items.map(i => i.name), ['Putting Away Materials']);
  assert.equal(r.items[0].sure, false); // unfamiliar vocabulary: flagged for a second look
});

test('behavior data counted in intervals, episodes or per hour is never a program', () => {
  assert.deepEqual(names('Yelling: 20% of intervals (3/15)\nSpinning Objects: 0.5 per hour\nScreeching - 3 episodes'), []);
});

test('prompt abbreviations after the score do not turn a program into a teaching note', () => {
  assert.equal(one('FCT 8/10 ind (MTL)', 'FCT').pct, 80);
  assert.equal(one('Transitioning Between Activities - 90%', 'Transitioning Between Activities').pct, 90);
  assert.equal(one('Drinking from an Open Cup: 6/10 trials correct (60%) with a model prompt.', 'Drinking from an Open Cup').pct, 60);
});

test('a tab-separated or comma-separated row is a program', () => {
  assert.equal(one('Putting Away Materials\t67% (8/12)\tEchoic\tgood session', 'Putting Away Materials').pct, 67);
  assert.equal(one('"Sound Imitation (b, m, p)",60% (3/5),Echoic,ok', 'Sound Imitation').pct, 60);
});

test('SOAP-style headings with a trailing colon work', () => {
  assert.equal(Reader.headerSection('Objective:'), 'skills');
  assert.equal(Reader.headerSection('Assessment:'), 'other');
  assert.equal(Reader.headerSection('Behavior:'), 'behavior');
  assert.deepEqual(names('Subjective:\nShe arrived calm.\nObjective:\n- Matching: 8 of 10 trials correct (80%).\nBehavior:\n- Elopement x2\nPlan:\nContinue.'), ['Matching']);
});

// ---- found with summaries another model wrote in the second real layout, and the stress test run on them ----

test('"schedule" in a program name is a program, not teaching jargon ("Following a Visual Schedule")', () => {
  assert.deepEqual(names('Following a Visual Schedule - 80%'), ['Following a Visual Schedule']);
  assert.deepEqual(names('Accepting Changes in Schedule\nTarget: Preferred activity swapped\nData/Progress: 75% independent'), ['Accepting Changes in Schedule']);
  // reinforcement schedules are still jargon
  ['Reinforcement Schedule: FR3', 'Schedule: FR3', 'Fixed schedule of reinforcement', 'Token board on a variable schedule']
    .forEach(t => assert.deepEqual(names(t), [], t));
});

test('tabs between the words of a phrase do not hide it: "Not\\ttargeted\\ttoday" is still not run', () => {
  const r = Reader.read('Articulation: /s/ Sounds\nResult:\tNot\ttargeted\ttoday\nMoney Skills\nProgress: 16/20\n');
  // the score belongs to Money Skills, not to the program that was not run
  assert.deepEqual(r.items.map(i => i.name), ['Money Skills']);
  assert.ok(r.left.some(l => l.reason === 'notrun' && /Articulation/.test(l.text)));
});

test('tabs and odd spaces do not hide a behavior either', () => {
  assert.equal(Reader.isBehavior('Property\tDestruction'), true);
  assert.equal(Reader.isBehavior('Out\tof\tseat'), true);
  assert.equal(Reader.isBehavior('Self\t injurious'), true);
  assert.equal(Reader.isBehavior('Adaptive\tBehavior Treatment'), false);
});

test('a page marker between a title and its data does not stop the title being found', () => {
  const r = Reader.read('Money Skills\nPage 2\nTeaching Procedure: DTT\nProgress: 16/20\n');
  assert.deepEqual(r.items.map(i => i.name + '|' + i.pct), ['Money Skills|80']);
});

test('"a few bites of lunch" is food, not biting; real biting is still a behavior', () => {
  ['tried a few bites of the peas', 'ate one bite of pizza', 'Took another bite of toast', 'a bite of banana'].forEach(t => assert.equal(Reader.isBehavior(t), false, t));
  ['bit a peer', 'Biting - 2 instances', 'He tried to bite staff', 'bites hand', 'bit his hand during snack', 'bit another child'].forEach(t => assert.equal(Reader.isBehavior(t), true, t));
  // "a bit" as in "a little" is not biting
  ['a bit tired today', 'a bit more practice', 'ate a bit of pizza', 'bit by bit'].forEach(t => assert.equal(Reader.isBehavior(t), false, t));
});
