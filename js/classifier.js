/*
 * Classifier: a tiny learned line labeler (logistic regression over hashed text features).
 *
 * It labels each line of a pasted summary as one of Reader.LABELS. The same file runs in the browser
 * (to read summaries) and in node (tools/train.js, to learn the weights), so the two can never disagree.
 * No dependencies, no network. A trained model is a few hundred KB of JSON at most.
 *
 * Inputs per line: its words and word pairs, character chunks, the word before a colon, a few facts
 * from the rules (has a score, looks like prompting, ...), what the rules think the line and its
 * neighbours are, and where the line sits. Feeding the rules in lets the model learn when to trust them.
 *
 * Safety: a line the behavior rules catch is always a behavior, whatever the model says.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./reader.js'));
  else root.Classifier = factory(root.Reader);
})(typeof self !== 'undefined' ? self : this, function (Reader) {
  'use strict';

  const LABELS = Reader.LABELS;
  const DEFAULT_DIM = 8192;

  function fnv(s) {
    let h = 0x811c9dc5;
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 0x01000193);
    }
    return h >>> 0;
  }

  const norm = (line) => line.toLowerCase().replace(/\d+/g, '0');
  const tokens = (s) => s.match(/[a-z0-9'%\/]+/g) || [];
  const bucket = (n) => (n <= 3 ? String(n) : n <= 5 ? '4-5' : n <= 8 ? '6-8' : n <= 11 ? '9-11' : '12+');

  // What the rules think each line is. Computed once per summary and reused for neighbours.
  function kindsOf(lines) {
    const kinds = lines.map(l => Reader.classify(l).kind);
    kinds.sections = Reader.sectionsOf(lines); // which heading each line sits under; read by featureStrings
    return kinds;
  }

  function featureStrings(lines, i, kinds) {
    const line = lines[i];
    const f = Reader.features(line);
    const n = norm(line);
    const t = tokens(n);
    const out = [];

    t.forEach(w => out.push('w:' + w));
    for (let j = 0; j + 1 < t.length; j++) out.push('b:' + t[j] + '_' + t[j + 1]);
    const padded = '^' + n.slice(0, 80) + '$';
    for (let k = 3; k <= 5; k++) {
      for (let j = 0; j + k <= padded.length; j++) out.push('c' + k + ':' + padded.substr(j, k));
    }

    if (f.label) {
      out.push('lab:' + f.label);
      tokens(f.label).forEach(w => out.push('labw:' + w));
    }
    out.push('wc:' + bucket(f.words));
    ['behavior', 'notRun', 'tech', 'skill', 'narrMark', 'hasResult', 'resultOnly', 'initials', 'endsPunct', 'hasDigit']
      .forEach(k => { if (f[k]) out.push('f:' + k); });
    if (f.hasResult) out.push('pct:' + (f.pct === 0 ? '0' : f.pct < 50 ? 'lo' : f.pct < 80 ? 'mid' : 'hi'));

    out.push('sec:' + ((kinds.sections || [])[i] || 'none'));
    out.push('k:' + kinds[i]);
    out.push('kp:' + (i > 0 ? kinds[i - 1] : 'start'));
    out.push('kn:' + (i < lines.length - 1 ? kinds[i + 1] : 'end'));
    out.push('kp2:' + (i > 1 ? kinds[i - 2] : 'start'));
    if (i < 3) out.push('pos:' + i);
    return out;
  }

  // Sorted unique bucket numbers for line i.
  function featurize(lines, i, kinds, dim) {
    const d = dim || DEFAULT_DIM;
    const seen = new Set();
    featureStrings(lines, i, kinds).forEach(s => seen.add(fnv(s) % d));
    return Array.from(seen).sort((a, b) => a - b);
  }

  // Probabilities for each label, given a model and the feature numbers of one line.
  function probs(model, idxs) {
    const L = model.labels.length;
    const z = model.bias.slice();
    idxs.forEach(ix => {
      const w = model.w[ix];
      if (w) for (let k = 0; k < L; k++) z[k] += w[k];
    });
    const m = Math.max.apply(null, z);
    let s = 0;
    const p = z.map(v => { const e = Math.exp(v - m); s += e; return e; });
    return p.map(v => v / s);
  }

  // Labels every line. opts.fallbackBelow overrides the model's own threshold (0 = never fall back).
  function predictLines(lines, model, opts) {
    const kinds = kindsOf(lines);
    const rulesAll = Reader.rulesLabels(lines);
    const below = opts && opts.fallbackBelow != null ? opts.fallbackBelow : (model.fallbackBelow || 0);
    const labels = [];
    const confidence = [];
    const source = [];
    lines.forEach((line, i) => {
      const p = probs(model, featurize(lines, i, kinds, model.dim));
      let best = 0;
      for (let k = 1; k < p.length; k++) if (p[k] > p[best]) best = k;
      let label = model.labels[best];
      let src = 'model';
      if (p[best] < below) { label = rulesAll[i]; src = 'rules'; }
      if (Reader.isBehavior(line)) { label = 'behavior'; src = 'behavior rule'; }
      // Section safety, same as the rules: headings are structure, a behavior heading makes everything under it a behavior.
      if (kinds.sections[i] === 'header') { label = 'meta'; src = 'heading rule'; }
      else if (kinds.sections[i] === 'behavior' && label !== 'meta') { label = 'behavior'; src = 'behavior section'; }
      labels.push(label);
      confidence.push(p[best]);
      source.push(src);
    });
    return { labels: labels, confidence: confidence, source: source };
  }

  return {
    LABELS: LABELS,
    DEFAULT_DIM: DEFAULT_DIM,
    featurize: featurize,
    kindsOf: kindsOf,
    probs: probs,
    predictLines: predictLines
  };
});
