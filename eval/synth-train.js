#!/usr/bin/env node
/*
 * Does a tiny learned line classifier transfer to layouts it has never seen?
 *
 *   1. Leave-one-format-out: train on 15 generated formats, test on the 16th.
 *   2. Train on all generated formats, test on the hand-labeled real-layout summary and fixtures (eval/gold.json).
 *
 * Compared with the rules. Trained on generated data only; no real summaries were used for training.
 *   node eval/synth-train.js [--docs 10] [--epochs 25]
 */
'use strict';
const fs = require('fs');
const path = require('path');
const Reader = require('../js/reader.js');
const Classifier = require('../js/classifier.js');
const Synth = require('./synth.js');
const { trainModel } = require('../tools/train.js');
const { checkDoc } = require('./synth-check.js');

function arg(n, d) { const i = process.argv.indexOf('--' + n); return i === -1 ? d : process.argv[i + 1]; }
const DOCS = parseInt(arg('docs', '10'), 10);
const EPOCHS = parseInt(arg('epochs', '25'), 10);

const toDoc = (g) => { const p = Synth.pairs(g); return { lines: p.map(x => x.text), labels: p.map(x => x.label), format: g.format }; };
const corpus = {};
Synth.FORMATS.forEach((f, fi) => { corpus[f] = []; for (let i = 0; i < DOCS; i++) corpus[f].push(toDoc(Synth.generate(7000 + fi * 100 + i, f))); });

function score(docs, predict) {
  let ok = 0, n = 0, behTotal = 0, behHit = 0;
  docs.forEach(d => {
    const p = predict(d.lines);
    p.forEach((l, i) => { n++; if (l === d.labels[i]) ok++; if (d.labels[i] === 'behavior') { behTotal++; if (l === 'behavior') behHit++; } });
  });
  return { acc: ok / n, n: n, beh: behHit + '/' + behTotal };
}
const pc = (x) => String(Math.round(100 * x)).padStart(3) + '%';

console.log('Training data: ' + DOCS + ' generated docs per format x ' + Synth.FORMATS.length + ' formats, ' + EPOCHS + ' epochs\n');
// Reading a summary with the learned model driving the reader (the safety rules still apply on top).
const readWith = (model) => (text) => {
  const lines = Reader.normalize(text);
  const p = Classifier.predictLines(lines, model, { fallbackBelow: 0.5 });
  return Reader.assemble(lines, (l, i) => Reader.fromLabel(l, p.labels[i]));
};
const E2E = { rules: { found: 0, exp: 0, status: 0, leaks: 0, docs: 0 }, model: { found: 0, exp: 0, status: 0, leaks: 0, docs: 0 } };
console.log('1) Leave-one-format-out (the held-out layout was never seen in training)');
console.log('held-out format'.padEnd(18) + 'rules   model   +rules when unsure (<0.5)   behaviors caught (hybrid)');
let sr = 0, sm = 0, sh = 0;
Synth.FORMATS.forEach(f => {
  const train = [].concat(...Synth.FORMATS.filter(x => x !== f).map(x => corpus[x]));
  const model = trainModel(train, { epochs: EPOCHS });
  const test = corpus[f];
  const r = score(test, (lines) => Reader.rulesLabels(lines));
  const m = score(test, (lines) => Classifier.predictLines(lines, model, { fallbackBelow: 0 }).labels);
  const h = score(test, (lines) => Classifier.predictLines(lines, model, { fallbackBelow: 0.5 }).labels);
  sr += r.acc; sm += m.acc; sh += h.acc;
  // end to end on fresh documents of the held-out format
  if (!Synth.generate(1, f).proseOnly) {
    for (let i = 0; i < 25; i++) {
      const g = Synth.generate(9000 + i, f);
      [['rules', null], ['model', readWith(model)]].forEach(pair => {
        const e = checkDoc(g, pair[1]); const T = E2E[pair[0]];
        T.docs++; T.found += e.found; T.exp += e.expected; T.status += e.statusOK; if (e.leaks.length) T.leaks++;
      });
    }
  }
  console.log(f.padEnd(18) + pc(r.acc) + '    ' + pc(m.acc) + '    ' + pc(h.acc) + '                      ' + h.beh);
});
const k = Synth.FORMATS.length;
console.log('-'.repeat(78));
console.log('AVERAGE'.padEnd(18) + pc(sr / k) + '    ' + pc(sm / k) + '    ' + pc(sh / k));

console.log('\n   End to end on fresh documents of each held-out layout (prose formats excluded):');
['rules', 'model'].forEach(k2 => { const T = E2E[k2]; console.log('   ' + k2.padEnd(6) + ' programs found ' + pc(T.found / T.exp) + '   status right ' + pc(T.status / Math.max(1, T.found)) + '   documents with a leak: ' + T.leaks + ' of ' + T.docs); });
console.log('\n2) Trained on all generated formats, tested on the hand-labeled summaries');
const all = [].concat(...Synth.FORMATS.map(x => corpus[x]));
const model = trainModel(all, { epochs: EPOCHS });
const gold = JSON.parse(fs.readFileSync(path.join(__dirname, 'gold.json'), 'utf8'));
console.log('summary'.padEnd(18) + 'rules   model   +rules when unsure (<0.5)');
Object.keys(gold).filter(x => x[0] !== '_').forEach(file => {
  const lines = Reader.normalize(fs.readFileSync(path.join(__dirname, '..', 'test', 'fixtures', file), 'utf8'));
  const d = [{ lines: lines, labels: gold[file] }];
  const r = score(d, (l) => Reader.rulesLabels(l));
  const m = score(d, (l) => Classifier.predictLines(l, model, { fallbackBelow: 0 }).labels);
  const h = score(d, (l) => Classifier.predictLines(l, model, { fallbackBelow: 0.5 }).labels);
  console.log(file.padEnd(18) + pc(r.acc) + '    ' + pc(m.acc) + '    ' + pc(h.acc));
});
console.log('\n(The rules were developed while looking at these summaries, so their column flatters them. The model never saw them.)');
