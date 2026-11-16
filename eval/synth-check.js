/*
 * Checks one generated summary: reads it, writes the parent note, and compares with what the generator knows.
 * Shared by eval/synth-eval.js (the report) and test/synth.test.js (the permanent regression test).
 */
'use strict';
const Reader = require('../js/reader.js');
const Writer = require('../js/writer.js');
const Synth = require('./synth.js');

const norm = (s) => Reader.cleanName(s).toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
const same = (a, b) => { const x = norm(a), y = norm(b); return !!x && !!y && (x === y || x.includes(y) || y.includes(x)); };

function checkDoc(doc, readFn, seed) {
  const read = readFn ? readFn(doc.text) : Reader.read(doc.text);
  const note = Writer.build({ items: read.items, entries: [], name: '', pronoun: 'they', length: 'standard', seed: seed || 0 }); // seed = which Reword click

  const leaks = [];
  // Digits that belong to program names ("Following 2-Step Instructions", "Counting 1-10") are fine.
  let withoutNames = note.toLowerCase();
  doc.programs.forEach(p => { const f = Writer.friendly(p.surface).toLowerCase(); if (f) withoutNames = withoutNames.split(f).join(' '); });
  doc.forbidden.forEach(f => {
    const m = f.re.exec(f.name === 'a number or score' ? withoutNames : note);
    if (m) leaks.push(f.name + ': "' + m[0] + '"');
  });
  const runFriendly = doc.programs.map(p => Writer.friendly(p.surface).toLowerCase());
  doc.notRun.forEach(n => {
    const f = Writer.friendly(n).toLowerCase();
    // a not-run name that is only a piece of a run program's name ("labeling" in "emotion labeling") is not a leak
    if (f && !runFriendly.some(r => r.indexOf(f) !== -1) && note.toLowerCase().indexOf(f) !== -1) leaks.push('a program that was not run: "' + f + '"');
  });

  const used = new Set();
  let found = 0, statusOK = 0;
  const missed = [], wrong = [];
  doc.programs.forEach(p => {
    const idx = read.items.findIndex((it, i) => !used.has(i) && same(it.name, p.surface));
    if (idx === -1) { missed.push(p.surface + ' (' + p.pct + '%)'); return; }
    used.add(idx);
    found++;
    if (read.items[idx].status === p.status) statusOK++; else wrong.push(p.surface + ': ' + read.items[idx].status + ' vs ' + p.status + ' (' + p.pct + '%)');
  });
  const extras = read.items.filter((it, i) => !used.has(i)).map(it => it.name);

  const pr = Synth.pairs(doc);
  let lineOK = 0;
  if (pr.length) {
    const got = Reader.rulesLabels(pr.map(x => x.text));
    got.forEach((g, i) => { if (g === pr[i].label) lineOK++; });
  }
  return { leaks, found, statusOK, expected: doc.programs.length, missed, wrong, extras, lineOK, lines: pr.length, note, read };
}

module.exports = { checkDoc, norm, same };
