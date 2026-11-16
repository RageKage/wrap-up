#!/usr/bin/env node
/*
 * Trains the tiny line classifier (js/classifier.js) from corrected labels, checks it honestly, and
 * only installs it if it beats the rules on your own data.
 *
 *   node tools/train.js                    train on reviewed summaries in data/labeled
 *   node tools/train.js --include-drafts   also use summaries that have not been marked reviewed
 *   node tools/train.js --install          write js/model.js so the app uses the model (gated)
 *   node tools/train.js --demo             try the pipeline on the invented test fixtures
 *
 * The check is leave-one-summary-out: each summary is read by a model trained on all the OTHER summaries.
 * Plain node, no dependencies. Everything stays on this computer.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const Reader = require('../js/reader.js');
const Classifier = require('../js/classifier.js');

const ROOT = path.join(__dirname, '..');
const LABELS = Reader.LABELS;
const THRESHOLDS = [0, 0.4, 0.5, 0.6, 0.7];

// ---------- data ----------

function loadLabeled(dir, includeDrafts) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter(f => f.endsWith('.json')).sort().map(f => {
    const d = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
    return { name: d.name || f, reviewed: !!d.reviewed, lines: d.lines.map(x => x.text), labels: d.lines.map(x => x.label) };
  }).filter(d => includeDrafts || d.reviewed).map(checked);
}

function loadDemo() {
  const gold = JSON.parse(fs.readFileSync(path.join(ROOT, 'eval', 'gold.json'), 'utf8'));
  return Object.keys(gold).filter(k => k[0] !== '_').map(file => {
    const lines = Reader.normalize(fs.readFileSync(path.join(ROOT, 'test', 'fixtures', file), 'utf8'));
    return checked({ name: file, lines: lines, labels: gold[file] });
  });
}

function checked(d) {
  if (d.lines.length !== d.labels.length) throw new Error(d.name + ': lines and labels differ in length');
  d.labels.forEach((l, i) => { if (LABELS.indexOf(l) === -1) throw new Error(d.name + ' line ' + (i + 1) + ': unknown label "' + l + '"'); });
  return d;
}

// ---------- training ----------

function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function makeSamples(docs, dim) {
  const out = [];
  docs.forEach(d => {
    const kinds = Classifier.kindsOf(d.lines);
    d.lines.forEach((l, i) => out.push({ idx: Classifier.featurize(d.lines, i, kinds, dim), y: LABELS.indexOf(d.labels[i]) }));
  });
  return out;
}

// Multinomial logistic regression by SGD. Returns the model in the exact (rounded, sparse) form that ships.
function trainModel(docs, opts) {
  const o = Object.assign({ dim: Classifier.DEFAULT_DIM, epochs: 80, lr: 0.25, l2: 1e-4, seed: 7 }, opts || {});
  const L = LABELS.length;
  const dim = o.dim;
  const S = makeSamples(docs, dim);
  const counts = new Array(L).fill(0);
  S.forEach(s => counts[s.y]++);
  const cw = counts.map(c => (c ? Math.pow(S.length / (L * c), 0.5) : 1)); // rare labels count a bit more
  const W = new Float64Array(dim * L);
  const b = new Float64Array(L);
  const z = new Float64Array(L);
  const rng = mulberry32(o.seed);
  const order = S.map((_, i) => i);

  for (let e = 0; e < o.epochs; e++) {
    for (let i = order.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      const t = order[i]; order[i] = order[j]; order[j] = t;
    }
    const lr = o.lr / (1 + e * 0.05);
    for (let n = 0; n < order.length; n++) {
      const s = S[order[n]];
      for (let k = 0; k < L; k++) z[k] = b[k];
      for (let q = 0; q < s.idx.length; q++) for (let k = 0; k < L; k++) z[k] += W[s.idx[q] * L + k];
      let m = -Infinity;
      for (let k = 0; k < L; k++) if (z[k] > m) m = z[k];
      let sum = 0;
      for (let k = 0; k < L; k++) { z[k] = Math.exp(z[k] - m); sum += z[k]; }
      const step = lr / Math.sqrt(s.idx.length);
      for (let k = 0; k < L; k++) {
        const g = (z[k] / sum - (k === s.y ? 1 : 0)) * cw[s.y];
        b[k] -= lr * g;
        for (let q = 0; q < s.idx.length; q++) {
          const wi = s.idx[q] * L + k;
          W[wi] -= step * g + lr * o.l2 * W[wi];
        }
      }
    }
  }

  const w = {};
  for (let ix = 0; ix < dim; ix++) {
    const row = [];
    let any = false;
    for (let k = 0; k < L; k++) {
      const v = Math.round(W[ix * L + k] * 1000) / 1000;
      row.push(v);
      if (v !== 0) any = true;
    }
    if (any) w[ix] = row;
  }
  return { v: 1, dim: dim, labels: LABELS.slice(), bias: Array.from(b, v => Math.round(v * 1000) / 1000), w: w, fallbackBelow: 0 };
}

// ---------- checking ----------

const key = (it) => it.name.toLowerCase() + ' [' + it.status + ']';
const itemsFrom = (lines, labels) => Reader.assemble(lines, (l, i) => Reader.fromLabel(l, labels[i])).items.map(key);
const itemsFromRules = (lines) => Reader.assemble(lines, Reader.classify).items.map(key);

function prf(got, want) {
  const g = new Set(got);
  const w = new Set(want);
  const tp = [...g].filter(x => w.has(x)).length;
  return { tp: tp, fp: g.size - tp, fn: w.size - tp };
}

function leaveOneOut(docs, opts) {
  const rows = docs.map((d, di) => {
    const model = trainModel(docs.filter((_, j) => j !== di), opts);
    const byT = {};
    THRESHOLDS.forEach(t => { byT[t] = Classifier.predictLines(d.lines, model, { fallbackBelow: t }).labels; });
    return { doc: d, rules: Reader.rulesLabels(d.lines), byT: byT };
  });

  const total = rows.reduce((a, r) => a + r.doc.lines.length, 0);
  const acc = (pick) => rows.reduce((a, r) => a + pick(r).reduce((s, p, i) => s + (p === r.doc.labels[i] ? 1 : 0), 0), 0) / total;
  const result = { total: total, rules: acc(r => r.rules), byT: {}, best: null };
  THRESHOLDS.forEach(t => { result.byT[t] = acc(r => r.byT[t]); });
  result.best = THRESHOLDS.reduce((b, t) => (result.byT[t] > result.byT[b] ? t : b), THRESHOLDS[0]);

  const behTotal = rows.reduce((a, r) => a + r.doc.labels.filter(l => l === 'behavior').length, 0);
  const behHit = (pick) => rows.reduce((a, r) => a + pick(r).filter((p, i) => r.doc.labels[i] === 'behavior' && p === 'behavior').length, 0);
  result.behaviors = { total: behTotal, rules: behHit(r => r.rules), model: behHit(r => r.byT[result.best]) };

  const sum = { rules: { tp: 0, fp: 0, fn: 0 }, model: { tp: 0, fp: 0, fn: 0 } };
  rows.forEach(r => {
    const want = itemsFrom(r.doc.lines, r.doc.labels);
    [['rules', itemsFromRules(r.doc.lines)], ['model', itemsFrom(r.doc.lines, r.byT[result.best])]].forEach(p => {
      const c = prf(p[1], want);
      sum[p[0]].tp += c.tp; sum[p[0]].fp += c.fp; sum[p[0]].fn += c.fn;
    });
  });
  const f1 = (c) => (2 * c.tp + c.fp + c.fn ? (2 * c.tp) / (2 * c.tp + c.fp + c.fn) : 1);
  result.programs = { rules: f1(sum.rules), model: f1(sum.model), counts: sum };

  // per-label precision and recall for the chosen threshold
  result.perLabel = LABELS.map(label => {
    let tp = 0, fp = 0, fn = 0;
    rows.forEach(r => r.byT[result.best].forEach((p, i) => {
      const g = r.doc.labels[i];
      if (p === label && g === label) tp++; else if (p === label) fp++; else if (g === label) fn++;
    }));
    return { label: label, n: tp + fn, precision: tp + fp ? tp / (tp + fp) : null, recall: tp + fn ? tp / (tp + fn) : null };
  });

  result.mistakes = [];
  rows.forEach(r => r.byT[result.best].forEach((p, i) => {
    if (p !== r.doc.labels[i]) result.mistakes.push({ doc: r.doc.name, line: r.doc.lines[i], gold: r.doc.labels[i], model: p, rules: r.rules[i] });
  }));
  return result;
}

// ---------- output ----------

const P = (x) => (x == null ? '  - ' : String(Math.round(100 * x)).padStart(3) + '%');

function report(docs, cv) {
  const lineCount = docs.reduce((a, d) => a + d.lines.length, 0);
  const per = {};
  docs.forEach(d => d.labels.forEach(l => { per[l] = (per[l] || 0) + 1; }));
  console.log('Training data: ' + docs.length + ' summaries, ' + lineCount + ' lines (' + LABELS.map(l => l + ' ' + (per[l] || 0)).join(', ') + ')');
  console.log('\nCheck: each summary is read by a model trained on all the others (it never saw that one).');
  console.log('  rules alone                  ' + P(cv.rules) + ' of lines');
  THRESHOLDS.forEach(t => {
    console.log(('  learned model' + (t ? ', rules when unsure < ' + t : ', never use rules')).padEnd(46) + P(cv.byT[t]) + (t === cv.best ? '   <- best' : ''));
  });
  console.log('  behaviors caught             rules ' + cv.behaviors.rules + '/' + cv.behaviors.total + '   model ' + cv.behaviors.model + '/' + cv.behaviors.total + '  (the behavior rule is always applied on top)');
  console.log('  programs in the note (F1)    rules ' + P(cv.programs.rules) + '   model ' + P(cv.programs.model));
  console.log('\n  label       lines  precision  recall');
  cv.perLabel.forEach(r => console.log('  ' + r.label.padEnd(10) + String(r.n).padStart(6) + '   ' + P(r.precision) + '     ' + P(r.recall)));
  if (cv.mistakes.length) {
    console.log('\n  Lines the model got wrong (up to 12):');
    cv.mistakes.slice(0, 12).forEach(m => console.log('   gold:' + m.gold.padEnd(10) + ' model:' + m.model.padEnd(10) + ' rules:' + m.rules.padEnd(10) + ' ' + m.line.slice(0, 60)));
  }
}

// ---------- main ----------

function arg(name) { const i = process.argv.indexOf('--' + name); return i === -1 ? null : (process.argv[i + 1] && process.argv[i + 1][0] !== '-' ? process.argv[i + 1] : true); }

function main() {
  const demo = !!arg('demo');
  const dir = path.resolve(typeof arg('dir') === 'string' ? arg('dir') : path.join(ROOT, 'data', 'labeled'));
  const docs = demo ? loadDemo() : loadLabeled(dir, !!arg('include-drafts'));

  if (docs.length < 2) {
    console.log(demo ? 'No demo data found.' : 'Need at least 2 reviewed summaries in ' + dir + ' (found ' + docs.length + ').');
    if (!demo) console.log('Draft labels with `npm run draft`, correct them with `npm run review`, then run this again.');
    process.exit(1);
  }
  if (demo) console.log('DEMO: the invented test fixtures, not real data. Numbers only show that the pipeline works.\n');

  const o = arg('epochs') ? { epochs: parseInt(arg('epochs'), 10) } : {};
  const cv = leaveOneOut(docs, o);
  report(docs, cv);

  const model = trainModel(docs, o);
  model.fallbackBelow = cv.best;
  model.trainedOn = {
    summaries: docs.length,
    lines: cv.total,
    date: new Date().toISOString().slice(0, 10),
    check: { rules: Math.round(1000 * cv.rules) / 1000, model: Math.round(1000 * cv.byT[cv.best]) / 1000 }
  };

  const out = path.resolve(typeof arg('out') === 'string' ? arg('out') : path.join(ROOT, 'data', demo ? 'model-demo.json' : 'model.json'));
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, JSON.stringify(model));
  console.log('\nModel (' + Object.keys(model.w).length + ' learned features, ' + Math.round(fs.statSync(out).size / 1024) + ' KB) saved to ' + out);

  if (!arg('install')) { console.log('Not installed. Add --install to make the app use it.'); return; }

  const problems = [];
  if (demo) problems.push('trained on invented demo data');
  if (cv.byT[cv.best] < cv.rules) problems.push('the model is less accurate than the rules on your data (' + P(cv.byT[cv.best]).trim() + ' vs ' + P(cv.rules).trim() + ')');
  if (cv.behaviors.model < cv.behaviors.total) problems.push('it missed behavior lines');
  if (docs.length < 5) problems.push('only ' + docs.length + ' summaries (5 or more is safer)');
  const hard = problems.filter(p => !/only \d+ summaries/.test(p));
  if (hard.length && !arg('force')) {
    console.log('\nNOT installed: ' + hard.join('; ') + '. Use --force to override.');
    process.exit(2);
  }
  if (problems.length) console.log('\nWarning: ' + problems.join('; ') + '.');
  const target = path.join(ROOT, 'js', 'model.js');
  fs.writeFileSync(target, '/* Trained by tools/train.js on ' + model.trainedOn.lines + ' reviewed lines from ' + model.trainedOn.summaries +
    ' summaries (' + model.trainedOn.date + '). Weights only; no text from the summaries is stored here. */\n' +
    '(typeof self !== \'undefined\' ? self : this).WRAPUP_MODEL = ' + JSON.stringify(model) + ';\n');
  console.log('Installed: ' + target);
}

if (require.main === module) main();

module.exports = { trainModel, leaveOneOut, loadLabeled, loadDemo };
