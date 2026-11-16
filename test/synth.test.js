'use strict';
// A fixed corpus of generated summaries in every format (see eval/synth.js). Seeds are fixed, so this is deterministic.
// It is a safety net, not a measure of real-world accuracy: the generator and the reader were written by the same hand.
const test = require('node:test');
const assert = require('node:assert/strict');
const Synth = require('../eval/synth.js');
const { checkDoc } = require('../eval/synth-check.js');

const PER_FORMAT = 25;
const PER_FORMAT_WILD = 12;
const REWORD_CLICKS = 8; // every phrasing Reword can pick must be as safe as the first note

function run(format, wild, n, seed0) {
  const T = { docs: 0, expected: 0, found: 0, statusOK: 0, leaks: [] };
  for (let i = 0; i < n; i++) {
    const doc = Synth.generate(seed0 + i, format, { wild: wild });
    const e = checkDoc(doc);
    for (let sd = 1; sd < REWORD_CLICKS; sd++) { const x = checkDoc(doc, () => e.read, sd); if (x.leaks.length) e.leaks.push('reword click ' + sd + ': ' + x.leaks.join('; ')); }
    T.docs++; T.expected += e.expected; T.found += e.found; T.statusOK += e.statusOK;
    if (e.leaks.length) T.leaks.push(format + (wild ? ' (wild)' : '') + ' seed ' + (seed0 + i) + ': ' + e.leaks.join('; '));
  }
  return T;
}

Synth.FORMATS.forEach(format => {
  const prose = Synth.generate(1, format).proseOnly;

  test('corpus ' + format + ': nothing that must stay private ever reaches the parent note', () => {
    const a = run(format, false, PER_FORMAT, 100);
    const b = run(format, true, PER_FORMAT_WILD, 500);
    assert.deepEqual(a.leaks.concat(b.leaks), []);
  });

  if (!prose) {
    test('corpus ' + format + ': finds the programs that were run, with the right status', () => {
      const a = run(format, false, PER_FORMAT, 100);
      assert.ok(a.found / a.expected >= 0.95, 'found ' + a.found + ' of ' + a.expected);
      assert.ok(a.statusOK / a.found >= 0.98, 'status right for ' + a.statusOK + ' of ' + a.found);
      const w = run(format, true, PER_FORMAT_WILD, 500);
      assert.ok(w.found / w.expected >= 0.88, 'unfamiliar names: found ' + w.found + ' of ' + w.expected);
    });
  }
});

test('corpus: a very long summary is read quickly', () => {
  const lines = [];
  for (let i = 0; i < 4000; i++) lines.push(i % 4 === 0 ? 'Matching ' + i + ' - 80%' : (i % 4 === 1 ? 'Prompting Strategy: echoic fading' : (i % 4 === 2 ? 'K.R. required a gestural prompt during the first trials.' : 'Elopement - 2 instances')));
  const Reader = require('../js/reader.js');
  const t0 = Date.now();
  Reader.read(lines.join('\n'));
  assert.ok(Date.now() - t0 < 1500, 'took ' + (Date.now() - t0) + ' ms');
});
