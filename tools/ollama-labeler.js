/*
 * Asks a local model (through Ollama, on this computer) to label one line of a summary.
 * Shared by eval/compare.js (measuring models) and tools/draft-labels.js (drafting labels to correct).
 * Nothing leaves this computer: Ollama listens on localhost.
 */
'use strict';
const Reader = require('../js/reader.js');

const DEFAULT_MODEL = 'qwen3-vl:8b-instruct';
const DEFAULT_HOST = process.env.OLLAMA_URL || 'http://127.0.0.1:11434';

// Few-shot examples here are deliberately NOT lines from the test fixtures.
const SYSTEM = [
  'You label one line from a behavior-therapy (ABA) session summary. Answer with exactly one label.',
  '',
  'program: the name of a skill being taught. Use this whenever a skill name is on the line, even if its score is on the same line too.',
  'result: ONLY a score with no skill name on the line, like 8/10, 70%, or "Score: 6/10".',
  'notrun: says a program was not run, not targeted, or has no data.',
  'technique: how a skill was taught or what the goal is: goal or target wording, prompting strategy, fading, reinforcers, procedures, criteria.',
  'narrative: a sentence or comment describing what happened or how the child did.',
  'behavior: challenging behavior such as tantrum, aggression, self-injury, elopement, crying, refusal, and every line that describes one (its definition, how often, what happened before and after).',
  'meta: header details such as title, date, time, provider, client, billing code, or a section heading.',
  '',
  'You are also told the section heading the line sits under. Every line under a heading about behaviors (behavior reduction, maladaptive behaviors) is behavior. Lines under skill headings are judged by their own content.',
  '',
  'Examples:',
  'Color matching - 8/10 -> program',
  'Program: Greeting peers -> program',
  'Zipping jackets - 40% -> program',
  'Pointing to body parts - 7/10 independent -> program',
  'Block stacking: 3 of 5 -> program',
  'Score: 6/10 -> result',
  '92% -> result',
  'Letter sounds - no data collected -> notrun',
  'Reinforcer: stickers -> technique',
  'Most-to-least prompting with a verbal model -> technique',
  'Delay 2 seconds, then partial prompt -> technique',
  'She stayed seated for the whole circle time and joined in. -> narrative',
  'Needed a reminder on two of the trials. -> narrative',
  'Elopement - 2 episodes -> behavior',
  'Hit a peer once during snack -> behavior',
  'Session note | Monday | 1:00 PM -> meta',
  'Staff: initials only -> meta',
  'Objective: Use two-word phrases to ask for snacks -> technique',
  'Prompting Strategy: Verbal model faded to a gesture -> technique',
  'Data/Progress: 60% independent (6/10 trials). She needed a model on the first two trials. -> result',
  'Environment: Session took place at the kitchen table. -> narrative',
  'Caregiver Update: Reviewed goals with a parent. -> narrative',
  '(heading: Behavior Reduction) Operational Definition: Leaving the work area without permission. -> behavior',
  '(heading: Behavior Reduction) Antecedent/Consequence: Happened after a hard task; staff guided him back. -> behavior',
  '(heading: Skill Programs) Self-Care: Washing Hands -> program'
].join('\n');

async function labelLine(line, opts) {
  const o = opts || {};
  const body = {
    model: o.model || DEFAULT_MODEL, stream: false, think: false,
    messages: [{ role: 'system', content: SYSTEM }, { role: 'user', content: 'Section heading: ' + (o.section || 'none') + '\nLine: ' + line }],
    format: { type: 'object', properties: { label: { type: 'string', enum: Reader.LABELS } }, required: ['label'] },
    options: { temperature: 0, num_predict: 24, seed: 1 }
  };
  const res = await fetch((o.host || DEFAULT_HOST) + '/api/chat', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body)
  });
  if (!res.ok) throw new Error('Ollama said ' + res.status + ': ' + (await res.text()).slice(0, 200));
  const j = await res.json();
  return JSON.parse(j.message.content).label;
}

// Labels a whole summary, passing each line the heading it sits under. Headings themselves are structure.
async function labelDoc(lines, opts) {
  const labels = [];
  let heading = '';
  for (const l of lines) {
    if (Reader.headerSection(l)) { heading = l; labels.push('meta'); continue; }
    labels.push(await labelLine(l, Object.assign({}, opts, { section: heading })));
  }
  return labels;
}

module.exports = { SYSTEM, DEFAULT_MODEL, DEFAULT_HOST, labelLine, labelDoc };
