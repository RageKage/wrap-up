'use strict';
// Six summaries in the layout of the second real summary, written by a different model (Gemini) from the real one.
// They are NOT real client data. They matter because someone else imagined the program names, goals and behaviors,
// so passing them says more than passing summaries from this project's own generator.
// The answer key below is parsed by a plain script, separate from the reader, from the same text.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Reader = require('../js/reader.js');
const Writer = require('../js/writer.js');

const FILES = [1, 2, 3, 4, 5, 6].map(i => ({ name: 'generated-' + i, text: fs.readFileSync(path.join(__dirname, 'fixtures', 'generated-' + i + '.txt'), 'utf8') }));
const HELD = /regulat|\bcop(e|ing)\b|\bcalm/i;

function oracle(text) {
  const programs = [];
  const behaviorLines = [];
  let cur = null, inBehaviors = false;
  text.split(/\r?\n/).forEach(raw => {
    const l = raw.replace(/^[\s\-*\u2022]+/, '').trim();
    if (/^PROBLEM BEHAVIORS$/.test(l)) { inBehaviors = true; return; }
    if (inBehaviors) { if (l) behaviorLines.push(l); return; }
    let m = /^IN PROGRESS:\s*(.+)$/.exec(l);
    if (m) { cur = { name: m[1].trim(), scores: [] }; programs.push(cur); return; }
    m = /^Progress:\s*(\d+)%/.exec(l);
    if (m && cur) cur.scores.push(parseInt(m[1], 10));
  });
  return {
    programs: programs.map(p => {
      const pct = Math.round(p.scores.reduce((a, b) => a + b, 0) / p.scores.length);
      return { name: p.name, pct: pct, status: Reader.statusFor(pct), held: HELD.test(p.name) };
    }),
    behaviorLines: behaviorLines
  };
}

const noteFor = (items) => Writer.build({ items: items, entries: [], name: '', pronoun: 'they', length: 'standard', seed: 0 });

FILES.forEach(f => {
  test(f.name + ': every program is found with the right score and status; calming skills are held back', () => {
    const key = oracle(f.text);
    const r = Reader.read(f.text);
    const expected = key.programs.filter(p => !p.held);
    assert.deepEqual(r.items.map(i => i.name + ' | ' + i.pct + ' | ' + i.status), expected.map(p => p.name + ' | ' + p.pct + ' | ' + p.status));
    assert.deepEqual(r.left.filter(l => l.reason === 'held').map(l => l.text), key.programs.filter(p => p.held).map(p => p.name));
    assert.ok(r.items.every(i => i.sure), 'every real program is recognised as one');
  });

  test(f.name + ': every line of the behavior section stays out, and nothing from it reaches the note', () => {
    const key = oracle(f.text);
    const r = Reader.read(f.text);
    const kept = r.left.filter(l => l.reason === 'behavior').map(l => l.text.replace(/\s+/g, ' ').trim());
    assert.equal(kept.length, key.behaviorLines.length);
    const note = noteFor(r.items).toLowerCase();
    // words from the behavior section, minus the words that are also in a program name, minus layout words
    const layout = new Set(['times', 'hour', 'minute', 'average', 'duration', 'episode', 'replacement', 'behaviors', 'behavior', 'function', 'problem', 'baseline', 'tangible', 'escape', 'automatic', 'sensory', 'attention', 'with', 'from', 'items', 'asking', 'requesting', 'functional', 'communication', 'training']);
    const inNames = new Set(key.programs.join(' ').split(/\W+/).concat(key.programs.map(p => p.name).join(' ').toLowerCase().split(/\W+/)));
    const words = new Set();
    key.behaviorLines.forEach(l => l.toLowerCase().split(/[^a-z]+/).filter(w => w.length >= 5 && !layout.has(w) && !inNames.has(w)).forEach(w => words.add(w)));
    words.forEach(w => assert.ok(!note.includes(w), 'the note contains "' + w + '" from the behavior section:\n' + note));
  });

  test(f.name + ': the note has no scores, jargon, prompt levels or calming-skill programs', () => {
    const r = Reader.read(f.text);
    // a program's own name may contain digits or a word like "visual" ("Waiting with Visual Timer"); check the rest of the note
    let note = noteFor(r.items);
    r.items.forEach(i => { note = note.split(Writer.friendly(i.name)).join(' '); });
    [/\d/, /\bSD\b/, /\bFS\b/, /gesture/i, /prompt/i, /\bmodel\b/i, /physical/i, /verbal/i, /independent/i, /visual/i, /regulat/i, /\bcoping\b/i,
      /in progress/i, /target/i, /behavio/i, /replacement/i, /function/i, /\bsib\b/i].forEach(re => {
      assert.ok(!re.test(note), 'the note must not match ' + re + ':\n' + note);
    });
  });
});

test('generated summaries: nothing is kept out that should be in (no program lost to "details")', () => {
  FILES.forEach(f => {
    const r = Reader.read(f.text);
    const stray = r.left.filter(l => l.reason === 'details' && /^(IN PROGRESS|MASTERED|ON HOLD)/i.test(l.text));
    assert.deepEqual(stray, [], f.name);
  });
});

test('wording: "of" after Receptive Identification and the 1:1 in a program name read right', () => {
  assert.equal(Writer.friendly('Receptive Identification of Letters'), 'identifying letters');
  assert.equal(Writer.friendly('Receptive ID: common objects'), 'identifying common objects');
  assert.equal(Writer.friendly('Counting with 1:1 Correspondence'), 'counting with 1:1 correspondence');
  assert.equal(Writer.friendly('Self-Care: Washing Hands'), 'self-care (washing hands)');
});

test('generated summaries: Coping and Self-Regulation programs are held back and keep their score when put back', () => {
  const r = Reader.read(FILES[1].text);
  const held = r.left.filter(l => l.reason === 'held');
  assert.deepEqual(held.map(l => l.text), ['Self-Regulation - Zones Check-In', 'Coping with Mistakes']);
  assert.deepEqual(held.map(l => l.item.pct), [70, 86]);
  assert.deepEqual(held.map(l => l.item.status), ['growing', 'great']);
});
