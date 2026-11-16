'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const Reader = require('../js/reader.js');
const Classifier = require('../js/classifier.js');
const { trainModel, loadDemo } = require('../tools/train.js');

const blankModel = (bias) => ({ v: 1, dim: Classifier.DEFAULT_DIM, labels: Reader.LABELS.slice(), bias: bias, w: {}, fallbackBelow: 0 });

test('features are deterministic and stay inside the hash range', () => {
  const lines = ['Requesting (mand) - 90% independent', 'Echo fading, modeling', 'Time delay 3 sec'];
  const kinds = Classifier.kindsOf(lines);
  const a = Classifier.featurize(lines, 0, kinds, 8192);
  const b = Classifier.featurize(lines, 0, kinds, 8192);
  assert.deepEqual(a, b);
  assert.ok(a.length > 10);
  assert.ok(a.every(i => i >= 0 && i < 8192));
  assert.deepEqual(a, a.slice().sort((x, y) => x - y));
});

test('a trained model reproduces the labels it was trained on', () => {
  const docs = loadDemo();
  const model = trainModel(docs);
  let right = 0;
  let total = 0;
  docs.forEach(d => {
    const p = Classifier.predictLines(d.lines, model, { fallbackBelow: 0 }).labels;
    p.forEach((l, i) => { total++; if (l === d.labels[i]) right++; });
  });
  assert.ok(right / total > 0.95, 'training accuracy ' + right + '/' + total);
});

test('a model survives a JSON round trip with identical predictions', () => {
  const docs = loadDemo();
  const model = trainModel(docs, { epochs: 20 });
  const copy = JSON.parse(JSON.stringify(model));
  const lines = docs[0].lines;
  assert.deepEqual(Classifier.predictLines(lines, model).labels, Classifier.predictLines(lines, copy).labels);
});

test('a behavior line is always a behavior, even if the model insists on program', () => {
  const pushesProgram = blankModel([10, 0, 0, 0, 0, 0, 0]);
  const p = Classifier.predictLines(['Matching - 80%', 'Tantrum - 2 episodes', 'Her note says she cried at cleanup'], pushesProgram);
  assert.equal(p.labels[0], 'program');
  assert.equal(p.labels[1], 'behavior');
  assert.equal(p.labels[2], 'behavior');
  assert.equal(p.source[1], 'behavior rule');
});

test('when the model is unsure it falls back to the rules', () => {
  const unsure = blankModel([0, 0, 0, 0, 0, 0, 0]);
  const lines = ['Matching - 100% mastered', 'Echo fading, modeling'];
  const p = Classifier.predictLines(lines, unsure, { fallbackBelow: 0.5 });
  assert.deepEqual(p.labels, ['program', 'technique']);
  assert.deepEqual(p.source, ['rules', 'rules']);
  const noFallback = Classifier.predictLines(lines, unsure, { fallbackBelow: 0 });
  assert.deepEqual(noFallback.source, ['model', 'model']);
});

test('model labels drive the same assembly as the rules', () => {
  const lines = ['Matching - 9/10', 'Echo fading', 'Name response - 0%', 'Tantrum - 1 episode'];
  const labels = ['program', 'technique', 'program', 'behavior'];
  const r = Reader.assemble(lines, (l, i) => Reader.fromLabel(l, labels[i]));
  assert.deepEqual(r.items.map(i => i.name + ':' + i.status), ['Matching:great', 'Name response:practicing']);
  assert.equal(r.left.length, 2);
});
