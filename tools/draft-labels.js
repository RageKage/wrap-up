#!/usr/bin/env node
/*
 * Drafts line labels for real summaries so you only have to correct them.
 *
 *   node tools/draft-labels.js data/raw                 every .txt in the folder (or pass one file)
 *   node tools/draft-labels.js data/raw --model qwen3-vl:4b-instruct
 *
 * Put summaries in data/raw first, with client names and initials changed. Each one becomes
 * data/labeled/<name>.json: the 8B model's guess for every line, plus what the rules think.
 * Lines where they disagree are the ones to look at in `npm run review`.
 *
 * Never overwrites a summary that already exists (your corrections are safe). Everything stays on this computer.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const Reader = require('../js/reader.js');

const ROOT = path.join(__dirname, '..');

// Pure part, so it can be tested without a model: one draft document from lines + the model's labels.
function buildDoc(name, lines, modelLabels, model) {
  const rulesAll = Reader.rulesLabels(lines);
  return {
    name: name,
    createdAt: new Date().toISOString(),
    model: model,
    reviewed: false,
    lines: lines.map((text, i) => {
      const rules = rulesAll[i];
      const behavior = Reader.isBehavior(text) || rules === 'behavior'; // wording, or sitting under a behavior heading
      const m = modelLabels[i];
      return {
        text: text,
        label: behavior ? 'behavior' : m,  // a behavior is never left for the model to decide
        model: m,
        rules: rules,
        agree: m === rules || behavior,
        confirmed: false
      };
    })
  };
}

function arg(name) {
  const i = process.argv.indexOf('--' + name);
  return i === -1 ? null : process.argv[i + 1];
}

async function main() {
  const { labelDoc, DEFAULT_MODEL } = require('./ollama-labeler.js');
  const model = arg('model') || DEFAULT_MODEL;
  const input = path.resolve(process.argv[2] && process.argv[2][0] !== '-' ? process.argv[2] : path.join(ROOT, 'data', 'raw'));
  const outDir = path.resolve(arg('out') || path.join(ROOT, 'data', 'labeled'));

  if (!fs.existsSync(input)) { console.log('Nothing at ' + input + '. Put summaries (.txt) in data/raw first.'); process.exit(1); }
  const files = fs.statSync(input).isDirectory()
    ? fs.readdirSync(input).filter(f => f.endsWith('.txt')).sort().map(f => path.join(input, f))
    : [input];
  if (!files.length) { console.log('No .txt files in ' + input + '.'); process.exit(1); }
  fs.mkdirSync(outDir, { recursive: true });

  let made = 0;
  for (const file of files) {
    const name = path.basename(file).replace(/\.txt$/, '').replace(/[^\w.-]+/g, '_');
    const dest = path.join(outDir, name + '.json');
    if (fs.existsSync(dest)) { console.log('skip  ' + name + ' (already exists; delete it to redraft)'); continue; }
    const lines = Reader.normalize(fs.readFileSync(file, 'utf8'));
    const t0 = Date.now();
    const labels = await labelDoc(lines, { model: model });
    const doc = buildDoc(name, lines, labels, model);
    fs.writeFileSync(dest, JSON.stringify(doc, null, 1));
    const need = doc.lines.filter(l => !l.agree).length;
    console.log('draft ' + name + ': ' + lines.length + ' lines, ' + need + ' to look at, ' + Math.round((Date.now() - t0) / 1000) + 's');
    made++;
  }
  console.log('\n' + made + ' drafted. Next: npm run review');
}

if (require.main === module) main().catch(e => { console.error('Failed: ' + e.message + '\nIs Ollama running (ollama serve) and the model installed?'); process.exit(1); });

module.exports = { buildDoc };
