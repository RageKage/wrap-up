#!/usr/bin/env node
/*
 * Compares ways of reading an ABA summary, line by line and end to end:
 *   rules   = js/reader.js as it is today
 *   model   = a small local language model (via Ollama) labeling each line
 *   hybrid  = the model, but any line the behavior rules catch stays a behavior
 *             (behaviors must never reach parents, so that check never depends on the model)
 *
 * Usage:  node eval/compare.js [ollama-model-tag]      default: qwen3:0.6b
 * Needs:  `ollama serve` running and the model pulled. Everything stays on this computer.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const Reader = require('../js/reader.js');

const MODEL = process.argv[2] || 'qwen3:0.6b';
const HOST = process.env.OLLAMA_URL || 'http://127.0.0.1:11434';
const FIX = path.join(__dirname, '..', 'test', 'fixtures');
const gold = JSON.parse(fs.readFileSync(path.join(__dirname, 'gold.json'), 'utf8'));

// The prompt and the Ollama call live in tools/ollama-labeler.js, shared with the label-drafting tool.
const { labelDoc } = require('../tools/ollama-labeler.js');

const pct = (a, b) => (b ? Math.round(100 * a / b) : 0) + '%';
const key = (it) => it.name.toLowerCase() + ' [' + it.status + ']';
const pad = (s, n) => String(s).padEnd(n);

(async () => {
  const totals = { n: 0, rules: 0, model: 0, hybrid: 0, beh: 0, behRules: 0, behModel: 0, behHybrid: 0, ms: 0 };
  const out = { model: MODEL, files: {} };

  for (const file of Object.keys(gold).filter(k => k[0] !== '_')) {
    const lines = Reader.normalize(fs.readFileSync(path.join(FIX, file), 'utf8'));
    const labels = gold[file];
    if (labels.length !== lines.length) throw new Error(file + ': ' + lines.length + ' lines but ' + labels.length + ' labels');

    const rules = Reader.rulesLabels(lines);
    const t0 = Date.now();
    const model = await labelDoc(lines, { model: MODEL, host: HOST });
    totals.ms += Date.now() - t0;
    const hybrid = model.map((m, i) => (Reader.isBehavior(lines[i]) ? 'behavior' : m));

    const score = (pred) => pred.reduce((a, p, i) => a + (p === labels[i] ? 1 : 0), 0);
    const beh = (pred) => pred.reduce((a, p, i) => a + (labels[i] === 'behavior' && p === 'behavior' ? 1 : 0), 0);
    const nBeh = labels.filter(l => l === 'behavior').length;

    totals.n += lines.length;
    totals.rules += score(rules); totals.model += score(model); totals.hybrid += score(hybrid);
    totals.beh += nBeh; totals.behRules += beh(rules); totals.behModel += beh(model); totals.behHybrid += beh(hybrid);

    console.log('\n=== ' + file + ' (' + lines.length + ' lines) ===');
    console.log('line accuracy   rules ' + pct(score(rules), lines.length) + '   model ' + pct(score(model), lines.length) + '   hybrid ' + pct(score(hybrid), lines.length));
    lines.forEach((l, i) => {
      if (rules[i] !== labels[i] || model[i] !== labels[i]) {
        console.log('  ' + pad('gold:' + labels[i], 16) + pad('rules:' + rules[i], 17) + pad('model:' + model[i], 18) + l.slice(0, 70));
      }
    });

    const assembleWith = (labs) => Reader.assemble(lines, (l, i) => Reader.fromLabel(l, labs[i])).items.map(key);
    const want = new Set(assembleWith(labels));
    const diff = (items) => {
      const got = new Set(items);
      return { missing: [...want].filter(x => !got.has(x)), extra: [...got].filter(x => !want.has(x)) };
    };
    const ends = { rules: Reader.read(lines.join('\n')).items.map(key), model: assembleWith(model), hybrid: assembleWith(hybrid) };
    console.log('programs in the note, compared with the answer key (' + want.size + ' expected):');
    for (const name of ['rules', 'model', 'hybrid']) {
      const d = diff(ends[name]);
      const ok = !d.missing.length && !d.extra.length;
      console.log('  ' + pad(name, 7) + (ok ? 'exact match' : 'missing: ' + (d.missing.join('; ') || '-') + '   extra: ' + (d.extra.join('; ') || '-')));
    }
    out.files[file] = { lines: lines, gold: labels, rules: rules, model: model, hybrid: hybrid };
  }

  console.log('\n=== overall (' + totals.n + ' lines) ===');
  console.log('line accuracy      rules ' + pct(totals.rules, totals.n) + '   model ' + pct(totals.model, totals.n) + '   hybrid ' + pct(totals.hybrid, totals.n));
  console.log('behaviors caught   rules ' + totals.behRules + '/' + totals.beh + '   model ' + totals.behModel + '/' + totals.beh + '   hybrid ' + totals.behHybrid + '/' + totals.beh);
  console.log('model speed        ' + Math.round(totals.ms / totals.n) + ' ms per line, ' + MODEL);

  fs.writeFileSync(path.join(__dirname, 'last-run-' + MODEL.replace(/[^\w.-]/g, '_') + '.json'), JSON.stringify(out, null, 1));
})().catch(e => { console.error('\nFailed: ' + e.message); process.exit(1); });
