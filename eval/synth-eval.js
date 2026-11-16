#!/usr/bin/env node
/*
 * Stress test: generate many differently formatted summaries, read them, write the parent note,
 * and check the result against what the generator knows is true.
 *
 *   node eval/synth-eval.js [--n 60] [--formats sectioned,flat] [--seed0 1000] [--details 5]
 *
 * Severity:
 *   LEAK   something that must never reach a parent appeared in the note (behavior, client name or initials,
 *          family member, teaching technique, any number or score, a program that was not run). Target: zero.
 *   MISS   a program that was run (with data) is missing from the note's programs, or has the wrong status.
 *   NOISE  an extra item that isn't a real program (not harmful by itself, but clutter to check).
 */
'use strict';
const Reader = require('../js/reader.js');
const Writer = require('../js/writer.js');
const Synth = require('./synth.js');

function arg(name, dflt) { const i = process.argv.indexOf('--' + name); return i === -1 ? dflt : process.argv[i + 1]; }

const WILD = process.argv.includes('--wild'); // program and behavior names outside the reader's vocabulary
const EXPLAIN = arg('explain', '');
if (EXPLAIN) {
  // node eval/synth-eval.js --explain table-tsv:1003   shows the document, what the reader made of it, and the note
  const parts = EXPLAIN.split(':');
  const doc = Synth.generate(parseInt(parts[1], 10), parts[0], { wild: WILD });
  const read = Reader.read(doc.text);
  console.log('--- text ---');
  console.log(doc.text.replace(/\r/g, '').replace(/\t/g, '<TAB>').replace(/\u00a0/g, '<NBSP>'));
  console.log('--- expected programs ---');
  doc.programs.forEach(p => console.log('  ' + p.surface + '  ' + p.pct + '%  ' + p.status));
  console.log('  not run: ' + doc.notRun.join(' | ') + '   behaviors: ' + doc.behaviors.join(' | '));
  console.log('--- reader found ---');
  read.items.forEach(i => console.log('  ' + i.name + '  [' + i.result + ' ' + i.status + (i.sure ? '' : ' unsure') + ']'));
  console.log('--- kept out ---');
  read.left.forEach(l => console.log('  ' + l.reason.padEnd(9) + l.text.slice(0, 90)));
  console.log('--- note ---');
  console.log(Writer.build({ items: read.items, entries: [], name: '', pronoun: 'they', length: 'standard', seed: 0 }));
  process.exit(0);
}

const N = parseInt(arg('n', '60'), 10);
const SEED0 = parseInt(arg('seed0', '1000'), 10);
const SHOW = parseInt(arg('details', '4'), 10);
const SEEDS = parseInt(arg('seeds', '1'), 10); // also check the note after this many Reword clicks (--seeds 12)
const formats = arg('formats', '') ? arg('formats').split(',') : Synth.FORMATS;

const { checkDoc } = require('./synth-check.js');
const evalDoc = checkDoc;

const pct = (a, b) => (b ? String(Math.round(100 * a / b)).padStart(3) + '%' : '  - ');
const rows = [];
const problems = { leak: [], miss: [] };
const T = { docs: 0, expected: 0, found: 0, statusOK: 0, extras: 0, leakDocs: 0, lineOK: 0, lines: 0 };

formats.forEach(fmt => {
  const R = { fmt: fmt, docs: 0, expected: 0, found: 0, statusOK: 0, extras: 0, leakDocs: 0, lineOK: 0, lines: 0 };
  for (let i = 0; i < N; i++) {
    const seed = SEED0 + i;
    const doc = Synth.generate(seed, fmt, { wild: WILD });
    let e;
    try { e = evalDoc(doc); } catch (err) { console.log('CRASH ' + fmt + ' seed ' + seed + ': ' + err.message); process.exitCode = 1; continue; }
    // every Reword click must be as safe as the first note
    for (let sd = 1; sd < SEEDS; sd++) { const x = checkDoc(doc, () => e.read, sd); x.leaks.forEach(l => e.leaks.push('reword click ' + sd + ': ' + l)); }
    R.docs++; R.expected += e.expected; R.found += e.found; R.statusOK += e.statusOK; R.extras += e.extras.length;
    R.lineOK += e.lineOK; R.lines += e.lines;
    if (e.leaks.length) { R.leakDocs++; problems.leak.push({ fmt: fmt, seed: seed, e: e, doc: doc }); }
    if (e.missed.length || e.wrong.length) problems.miss.push({ fmt: fmt, seed: seed, e: e, doc: doc });
  }
  rows.push(R);
  Object.keys(T).forEach(k => { T[k] += R[k] || 0; });
});

console.log('format'.padEnd(17) + 'docs  programs found  status ok  extras/doc  LEAK docs  line labels');
rows.forEach(R => {
  const prose = Synth.generate(1, R.fmt).proseOnly;
  console.log(R.fmt.padEnd(17) + String(R.docs).padStart(4) + '  ' + (pct(R.found, R.expected) + '           ').slice(0, 14) + pct(R.statusOK, R.found) + '      ' +
    (R.extras / R.docs).toFixed(2).padStart(6) + '       ' + String(R.leakDocs).padStart(5) + '        ' + pct(R.lineOK, R.lines) + (prose ? '   (prose: programs live inside sentences)' : ''));
});
console.log('-'.repeat(86));
console.log('TOTAL'.padEnd(17) + String(T.docs).padStart(4) + '  ' + (pct(T.found, T.expected) + '           ').slice(0, 14) + pct(T.statusOK, T.found) + '      ' +
  (T.extras / T.docs).toFixed(2).padStart(6) + '       ' + String(T.leakDocs).padStart(5) + '        ' + pct(T.lineOK, T.lines));

console.log('\nLEAKS (target zero): ' + problems.leak.length + ' of ' + T.docs + ' documents');
problems.leak.slice(0, SHOW).forEach(p => {
  console.log('  ' + p.fmt + ' seed ' + p.seed + ' -> ' + p.e.leaks.join('; '));
  console.log('     items: ' + p.e.read.items.map(i => i.name + ' [' + i.status + ']').join(' | '));
});
const byCat = {};
problems.leak.forEach(p => p.e.leaks.forEach(l => { const k = l.split(':')[0]; byCat[k] = (byCat[k] || 0) + 1; }));
if (problems.leak.length) console.log('  by kind: ' + JSON.stringify(byCat));

console.log('\nMISSED or wrong status: ' + problems.miss.length + ' documents');
const byFmt = {};
problems.miss.forEach(p => { byFmt[p.fmt] = (byFmt[p.fmt] || 0) + 1; });
console.log('  by format: ' + JSON.stringify(byFmt));
problems.miss.slice(0, SHOW).forEach(p => {
  console.log('  ' + p.fmt + ' seed ' + p.seed + (p.e.missed.length ? '  missed: ' + p.e.missed.join('; ') : '') + (p.e.wrong.length ? '  wrong: ' + p.e.wrong.join('; ') : ''));
});
if (process.argv.includes('--strict') && problems.leak.length) process.exit(2);
