/*
 * Synthetic ABA session summaries, in many layouts, with known answers.
 *
 * Built from how real notes are described in public templates and examples: key-value session details,
 * "X of Y trials correct (Z%)" per program, SOAP / DAP / BIRP headings, timestamped ABC behavior entries,
 * tables, RBT shorthand (DTT, NET, FR3, SIB, PP, MTL), baseline-to-current numbers, platform-export blocks,
 * and copy-paste noise (page headers, signatures, odd whitespace).
 *
 * Because the generator knows what every line IS, each document carries:
 *   records   every line with its true label (program, result, notrun, technique, narrative, behavior, meta)
 *   programs  the programs that were run, with their true score and status
 *   notRun    programs that were not run (must never reach parents)
 *   forbidden patterns that must never appear in a parent note (behaviors, initials, technique, numbers, ...)
 *
 * It is imagination guided by research, not real data. It finds bugs and format blind spots; it cannot
 * tell us how well the reader does on summaries it has never been shaped by.
 *
 * Usage:  node eval/synth.js --show <format> [count]      print examples
 *         node eval/synth.js --formats                    list formats
 */
'use strict';
const Reader = require('../js/reader.js');

// ---------- randomness ----------

function rng(seed) {
  let a = seed >>> 0;
  const f = () => {
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    f: f,
    int: (n) => Math.floor(f() * n),
    range: (lo, hi) => lo + Math.floor(f() * (hi - lo + 1)),
    pick: (arr) => arr[Math.floor(f() * arr.length)],
    chance: (p) => f() < p,
    shuffle: (arr) => { const a2 = arr.slice(); for (let i = a2.length - 1; i > 0; i--) { const j = Math.floor(f() * (i + 1)); const t = a2[i]; a2[i] = a2[j]; a2[j] = t; } return a2; }
  };
}

// ---------- content pools ----------

const PROGRAMS = [
  { plain: 'requesting', s: ['Manding', 'Mands', 'Requesting (Mand)', 'Manding for Preferred Items', 'Functional Requests', 'Mand Training', 'Requesting Preferred Items'], ab: ['Mand', 'Mands'] },
  { plain: 'labeling', s: ['Tacting', 'Tact: Common Objects', 'Labeling Items', 'Expressive Labels', 'Labeling Common Objects', 'Tact Training'], ab: ['Tact', 'Tacts'] },
  { plain: 'answering questions', s: ['Intraverbal Fill-Ins', 'Intraverbals: Wh- Questions', 'Answering Wh- Questions', 'Intraverbal: Categories', 'Social Questions'], ab: ['IV', 'Intraverbals'] },
  { plain: 'imitation', s: ['Motor Imitation', 'Gross Motor Imitation', 'Imitating Actions', 'Verbal Imitation (Echoic)', 'Imitation with Objects'], ab: ['Imit', 'Motor Imit'] },
  { plain: 'matching', s: ['Matching Identical Objects', 'Matching to Sample', 'Color Matching', 'Matching Pictures'], ab: ['Match', 'MTS'] },
  { plain: 'identifying objects', s: ['Receptive ID: Common Objects', 'Receptive Identification', 'Receptive Labels (Items)', 'Receptive: Body Parts'], ab: ['Rec ID', 'RID'] },
  { plain: 'following directions', s: ['Following 2-Step Instructions', 'Listener Responding', 'Following Directions', 'One-Step Commands', 'Receptive Instructions'], ab: ['LR', 'Follow Dir'] },
  { plain: 'play', s: ['Functional Play', 'Turn-Taking', 'Parallel Play', 'Cooperative Play', 'Functional Play & Turn-Taking'], ab: ['Play', 'Turn-taking'] },
  { plain: 'social skills', s: ['Peer Interaction', 'Social Greetings', 'Initiating Play with Peers', 'Conversation Skills', 'Greetings'], ab: ['Social', 'Greet'] },
  { plain: 'waiting', s: ['Waiting', 'Delay Tolerance', 'Tolerating Waiting', 'Waiting for Preferred Items'], ab: ['Wait'] },
  { plain: 'transitions', s: ['Transitions', 'Transitioning Between Activities', 'Tolerating Transitions'], ab: ['Trans'] },
  { plain: 'hand washing', s: ['Hand Washing (Task Analysis)', 'Self-Care: Washing Hands', 'Handwashing Chain'], ab: ['Hand wash'] },
  { plain: 'toileting', s: ['Toileting', 'Toilet Training', 'Potty Routine'], ab: ['Toileting'] },
  { plain: 'dressing', s: ['Dressing: Putting on Shoes', 'Self-Help: Zipping Jacket', 'Putting on Coat'], ab: ['Dressing'] },
  { plain: 'fine motor skills', s: ['Fine Motor: Stacking Blocks', 'Cutting with Scissors', 'Pencil Grasp', 'Drawing Shapes'], ab: ['Fine motor'] },
  { plain: 'early academics', s: ['Counting 1-10', 'Letter Identification', 'Number Identification', 'Pre-Academic: Colors'], ab: ['Counting', 'Letters'] },
  { plain: 'emotions', s: ['Identifying Emotions', 'Emotion Labeling', 'Expressing Feelings'], ab: ['Emotions'] },
  { plain: 'attending', s: ['Sitting and Attending', 'Eye Contact', 'Attending to Instruction', 'Name Response'], ab: ['Attending', 'Name resp'] },
  { plain: 'asking for help', s: ['Requesting Help', 'Asking for a Break', 'FCT: Break Card'], ab: ['FCT'] },
  { plain: 'joint attention', s: ['Joint Attention: Shows & Points', 'Pointing to Share', 'Following a Point'], ab: ['JA'] },
  { plain: 'sounds', s: ['Sound Imitation (b, m, p)', 'Vocal Imitation', 'Speech Sounds'], ab: ['Vocal imit'] },
  { plain: 'cleaning up', s: ['Clean-Up Routine', 'Putting Away Materials'], ab: ['Clean up'] },
  { plain: 'choice-making', s: ['Making Choices', 'Choice Making'], ab: ['Choices'] },
  // names from the third real summary
  { plain: 'requesting', s: ['Requesting Items in Discrimination', 'Requesting Activities/Actions in Discrimination'], ab: ['Mand'] },
  { plain: 'puzzles and foods', s: ['Completes Puzzles', 'Accepting non-preferred foods', 'Match Non-Identical Pictures', 'Dressing'], ab: ['Puzzles'] },
  // names from six summaries another model wrote in the second real layout
  { plain: 'letters and counting', s: ['Receptive Identification of Letters', 'Counting with 1:1 Correspondence', 'Identifying Colors', 'Tracing Name'], ab: ['Letters'] },
  { plain: 'daily living', s: ['Brushing Teeth', 'Putting on Jacket', 'Utensil Use - Fork', 'Throwing Trash Away', 'Folding Laundry'], ab: ['ADL'] }
];

const BEHAVIORS = [
  { k: 'elopement', s: ['Elopement', 'Elopement (Leaving the Designated Work Area)', 'Leaving Work Area'], ab: 'ELP', def: 'Moving more than 3 feet away from the work area without permission', re: /elop|leaving (the )?(designated )?work/i },
  { k: 'tantrum', s: ['Tantrum', 'Tantrums (crying, screaming, dropping to floor)', 'Crying/Screaming'], ab: 'TNT', def: 'Crying or screaming for more than 5 seconds', re: /tantrum|\bcry|crying|scream/i },
  { k: 'aggression', s: ['Aggression', 'Aggression (hitting, kicking)', 'Aggression Toward Others'], ab: 'AGG', def: 'Hitting or kicking another person', re: /aggress|\bhit|\bkick/i },
  { k: 'sib', s: ['Self-Injurious Behavior (SIB)', 'Self-Injury', 'Head Hitting'], ab: 'SIB', def: 'Hitting own head with a hand', re: /self[- ]?injur|\bsib\b|head hitting/i },
  { k: 'property', s: ['Property Destruction', 'Throwing Materials'], ab: 'PD', def: 'Throwing or breaking materials', re: /property destruction|throwing materials/i },
  { k: 'protest', s: ['Vocal Protest / Whining', 'Whining', 'Verbal Protest'], ab: 'VP', def: 'Loud vocalizations accompanied by frowning', re: /protest|whin/i },
  { k: 'noncompliance', s: ['Non-Compliance', 'Task Refusal', 'Refusal'], ab: 'NC', def: 'Not starting a task within 10 seconds of the instruction', re: /complian|refus/i },
  { k: 'flopping', s: ['Flopping', 'Dropping to Floor'], ab: 'FLP', def: 'Dropping the body to the floor', re: /flop|dropp/i },
  { k: 'biting', s: ['Biting'], ab: 'BIT', def: 'Closing teeth on skin', re: /\bbit(e|ing)/i },
  { k: 'stereotypy', s: ['Stereotypy', 'Vocal Stereotypy', 'Stimming'], ab: 'STE', def: 'Repetitive vocal sounds not related to the activity', re: /stereotyp|stimming/i },
  { k: 'yelling', s: ['Yelling', 'Screaming', 'Verbal Outbursts'], ab: 'YEL', def: 'Vocalizations above conversational volume', re: /yell|scream|outburst/i },
  { k: 'out of seat', s: ['Out of Seat', 'Leaving Seat'], ab: 'OOS', def: 'Buttocks off the chair without permission', re: /out of seat|leaving seat/i },
  { k: 'disruptive', s: ['Disruptive Behavior', 'Inappropriate Behavior'], ab: 'DIS', def: 'Actions that interrupt the activity', re: /disrupt|inappropriate/i }
];

// "Wild" pools: names deliberately outside anything the reader's vocabulary was built around.
const WILD_PROGRAMS = [
  { plain: 'bubble play', s: ['Blowing Bubbles', 'Bubble Blowing with Straw', 'Bubbles'], ab: ['Bubbles'] },
  { plain: 'stacking', s: ['Stacking Cups', 'Tower Building', 'Stacking Rings'], ab: ['Stacking'] },
  { plain: 'songs', s: ['Songs and Finger Plays', 'Action Songs', 'Singing Along'], ab: ['Songs'] },
  { plain: 'riding', s: ['Scooter Riding', 'Riding a Tricycle', 'Ball Kicking'], ab: ['Scooter'] },
  { plain: 'snack routine', s: ['Snack Routine', 'Using a Spoon', 'Drinking from an Open Cup'], ab: ['Snack'] },
  { plain: 'zipping', s: ['Zipping Jacket', 'Buttoning Shirt', 'Tying Shoes'], ab: ['Zip'] },
  { plain: 'pretend play', s: ['Pretend Tea Party', 'Doll Care', 'Dress-Up Play'], ab: ['Pretend'] },
  { plain: 'sensory play', s: ['Sensory Bin Exploration', 'Playdough Rolling', 'Finger Painting'], ab: ['Sensory'] },
  { plain: 'safety', s: ['Stranger Safety', 'Street Crossing', 'Fire Drill Practice'], ab: ['Safety'] },
  { plain: 'money', s: ['Coin Identification', 'Money Skills', 'Telling Time'], ab: ['Money'] },
  { plain: 'rhythm', s: ['Rhythm Imitation', 'Drumming Patterns'], ab: ['Rhythm'] },
  { plain: 'speech sounds', s: ['Articulation: /s/ Sounds', 'Two-Word Combinations', 'Plural -s'], ab: ['Artic'] },
  { plain: 'vocabulary', s: ['Vocabulary: Animals', 'Same and Different'], ab: ['Vocab'] },
  { plain: 'grooming', s: ['Tolerating Haircut Clippers', 'Tolerating Hand Lotion Application', 'Tolerating Nail Trimming'], ab: ['Grooming'] },
  { plain: 'community', s: ['Street Crossing Safety', 'Stating Personal Information', 'Wearing Headphones in Loud Environments'], ab: ['Community'] },
  { plain: 'peer skills', s: ['Turn-Taking with Peers', 'Sharing Materials', 'Losing a Game Gracefully', 'Waiting with Visual Timer'], ab: ['Peers'] },
  { plain: 'snack making', s: ['Preparing a Simple Snack', 'Identifying Emotions in Others', 'Accepting Changes in Schedule'], ab: ['Snack'] }
];
const WILD_BEHAVIORS = [
  { k: 'spinning', s: ['Spinning Objects', 'Object Spinning'], ab: 'SPN', def: 'Spinning toys for more than 10 seconds', re: /\bspin/i },
  { k: 'climbing', s: ['Climbing Furniture', 'Climbing on Table'], ab: 'CLM', def: 'Climbing on furniture without permission', re: /\bclimb/i },
  { k: 'tearing', s: ['Tearing Materials', 'Tearing Paper'], ab: 'TRM', def: 'Ripping materials into pieces', re: /\btear/i },
  { k: 'licking', s: ['Licking Objects', 'Mouthing/Licking Objects'], ab: 'LKO', def: 'Placing tongue on objects', re: /\blick/i },
  { k: 'dumping', s: ['Dumping Materials', 'Dumping Bins'], ab: 'DMP', def: 'Emptying containers onto the floor', re: /\bdump/i },
  { k: 'runaway', s: ['Running Away', 'Bolting from Table', 'Running Out of Room'], ab: 'RUN', def: 'Running away from the area', re: /running (away|out)|bolt/i },
  { k: 'grabbing', s: ['Grabbing Items', 'Grabbing Others'], ab: 'GRB', def: 'Taking items from others', re: /\bgrab/i },
  { k: 'screech', s: ['Screeching', 'High-Pitched Vocalizations'], ab: 'SCR', def: 'High-pitched vocal sounds', re: /screech|high-pitched/i }
];

const FIRST = ['Liam', 'Mia', 'Noah', 'Ava', 'Ethan', 'Zoe', 'Lucas', 'Nora', 'Owen', 'Ivy'];
const INITS = ['K.R.', 'J.M.', 'A.S.', 'T.L.', 'D.W.', 'M.P.'];
const PARENT = ['Mother', 'Mom', 'Father', 'Dad', 'Grandmother', 'Caregiver'];

// What must never appear in a parent note, besides behaviors and the client's name.
const TECHNIQUE_RE = /echoic|fading|\bfaded|time[- ]delay|prompt|gestural|\bmodel|errorless|\btoken|reinforc|\bDTT\b|\bNET\b|\btrial|criteri|baseline|\bMTL\b|physical|verbal cue|\bFR\d|\bcue/i; // "schedule" alone is not jargon ("Accepting Changes in Schedule"); reinforcement schedules are caught by "reinforc"

// ---------- small builders ----------

const TIMES = ['9:00 AM - 12:00 PM', '3:30 PM - 5:30 PM', '1:00 PM - 4:00 PM', '8:30 AM - 11:30 AM', '4:00 PM - 6:00 PM'];
const DATES = ['March 4, 2026', '03/04/2026', 'Wed 3/4', '2026-03-04', 'Mar 4, 2026'];

function scoreOf(r, pct) {
  const den = r.pick([5, 8, 10, 10, 10, 12, 15, 20]);
  const num = Math.max(0, Math.min(den, Math.round(den * pct / 100)));
  return { num: num, den: den, pct: Math.round(100 * num / den) };
}

function rollPct(r) {
  const x = r.f();
  if (x < 0.08) return 0;
  if (x < 0.28) return r.range(10, 45);
  if (x < 0.58) return r.range(50, 79);
  return r.range(80, 100);
}

function scoreText(r, s, style) {
  switch (style) {
    case 'ratio': return s.num + '/' + s.den;
    case 'pct': return s.pct + '%';
    case 'both1': return s.num + '/' + s.den + ' (' + s.pct + '%)';
    case 'both2': return s.pct + '% (' + s.num + '/' + s.den + ')';
    case 'words': return s.num + ' of ' + s.den + ' trials correct (' + s.pct + '%)';
    case 'indep': return s.pct + '% independent (' + s.num + '/' + s.den + ' opportunities)';
    case 'correct': return s.num + '/' + s.den + ' correct';
    default: return s.pct + '%';
  }
}
const SCORE_STYLES = ['ratio', 'pct', 'both1', 'both2', 'words', 'indep', 'correct'];

const NOTRUN_TEXT = ['not run', 'Not run this session', 'No data collected', 'Not targeted today', 'N/A', 'deferred', 'not addressed this session', 'No data'];

function who(c, r) { return r.chance(0.5) ? c.init : (r.chance(0.5) ? c.name : c.initPlain); }

function narr(r, c, p) {
  const I = who(c, r);
  const prompt = r.pick(['partial verbal prompt', 'gestural prompt', 'model prompt', 'visual cue']);
  return r.pick([
    I + ' required a ' + prompt + ' during the first ' + r.range(2, 5) + ' trials, after which ' + I + ' responded independently.',
    I + ' showed improvement compared to the previous session.',
    I + ' was engaged and cooperative throughout the activity.',
    I + ' needed ' + r.range(1, 4) + ' ' + prompt + 's on the more difficult items.',
    I + ' responded well to behavior-specific praise and a short break.',
    'Generalization across two settings was observed with ' + I + '.'
  ]);
}

function ctxFor(r, wild) {
  const nProg = r.range(2, 7);
  const picks = r.shuffle(wild ? WILD_PROGRAMS : PROGRAMS).slice(0, nProg);
  const progs = picks.map((p, i) => {
    const roll = r.f();
    const state = i === 0 || roll < 0.72 ? 'run' : (roll < 0.88 ? 'notrun' : 'nodata');
    const surface = r.pick(p.s);
    const sc = scoreOf(r, state === 'run' ? rollPct(r) : 0);
    return { p: p, plain: p.plain, surface: surface, abbr: r.pick(p.ab), state: state, num: sc.num, den: sc.den, pct: sc.pct, status: Reader.statusFor(sc.pct), style: r.pick(SCORE_STYLES) };
  });
  const nBeh = r.pick([0, 1, 1, 2, 2, 3]);
  const behs = r.shuffle(wild ? WILD_BEHAVIORS : BEHAVIORS).slice(0, nBeh).map(b => ({ b: b, surface: r.pick(b.s), n: r.range(1, 5), secs: r.range(10, 90) }));
  const i = r.int(INITS.length);
  const c = { init: INITS[i], initPlain: INITS[i].replace(/\./g, ''), name: r.pick(FIRST), parent: r.pick(PARENT) };
  return { progs: progs, behs: behs, c: c, extraNotRun: [] };
}

function metaLines(r, ctx) {
  const date = r.pick(DATES), time = r.pick(TIMES);
  const kv = [
    'Date of Service: ' + date, 'Session Time: ' + time, 'Location: ' + r.pick(['Home', 'Clinic', 'Home / Telehealth', 'School']),
    'Provider: [Provider Name, RBT]', 'Supervising BCBA: [Supervisor Name, BCBA, LBA]',
    'CPT Code: ' + r.pick(['97153', '97155', '97156']) + ' (Adaptive Behavior Treatment by Protocol)',
    'Authorization #: ' + r.range(10000, 99999), 'Client: ' + r.pick([ctx.c.init, ctx.c.initPlain, ctx.c.name + ' ' + ctx.c.initPlain[1]]),
    'Session Type: ' + r.pick(['Direct 1:1', 'Direct treatment', 'In-person']), 'Diagnosis: ASD'
  ];
  if (r.chance(0.25)) {
    return [{ t: 'Session: ' + date + ' | ' + time + ' | RBT: [name] | Client: ' + ctx.c.initPlain, l: 'meta' }];
  }
  return r.shuffle(kv).slice(0, r.range(3, 7)).map(t => ({ t: t, l: 'meta' }));
}

const rec = (t, l) => ({ t: t, l: l });
const BR = (rr) => rr.pick(['* ', '- ', '• ', '', '▪ ']);

// ---------- behavior lines in several shapes ----------

function behaviorLines(r, ctx, style, bullet) {
  const out = [];
  ctx.behs.forEach((x, i) => {
    const b = x.b;
    const name = x.surface;
    if (style === 'kv') {
      out.push(rec(bullet + 'Behavior: ' + name, 'behavior'));
      out.push(rec(bullet + 'Operational Definition: ' + b.def + '.', 'behavior'));
      out.push(rec(bullet + 'Frequency: ' + x.n, 'behavior'));
      out.push(rec(bullet + 'Duration: ' + x.secs + ' seconds', 'behavior'));
      out.push(rec(bullet + 'Intensity: ' + r.pick(['Low', 'Moderate', 'High']), 'behavior'));
    } else if (style === 'abc') {
      out.push(rec(r.pick(['10:15 AM', '11:02 AM', '3:48 PM', '4:20 PM']) + ' - A: Presented a clean-up demand. B: ' + name + ' for ' + x.secs + ' sec. C: Planned ignoring; offered a choice of two activities.', 'behavior'));
    } else if (style === 'interval') {
      out.push(rec(name + ': ' + r.range(5, 40) + '% of intervals (' + r.range(1, 8) + '/' + r.range(10, 20) + ')', 'behavior'));
    } else if (style === 'rate') {
      out.push(rec(name + ': ' + (x.n / 2).toFixed(1) + ' per hour, avg duration ' + x.secs + ' sec', 'behavior'));
    } else if (style === 'short') {
      out.push(rec(b.ab + ' x' + x.n + ' (' + x.secs + 's)', 'behavior'));
    } else if (style === 'prose') {
      out.push(rec(x.n + ' instances of ' + name.toLowerCase() + ' occurred after demands; ' + ctx.c.init + ' recovered within ' + x.secs + ' seconds.', 'behavior'));
    } else {
      out.push(rec(bullet + name + ' - ' + x.n + (x.n === 1 ? ' instance' : ' instances') + ' (Duration: ' + x.secs + ' seconds)', 'behavior'));
    }
  });
  return out;
}

// ---------- the formats ----------

function runPrograms(ctx) { return ctx.progs.filter(p => p.state === 'run'); }

// Report with headings and per-program blocks (plain, markdown, caps, ruled; numbered or not; bullets or not).
function blocks(r, ctx, o) {
  const out = [];
  const H = (t) => {
    if (o.head === 'md') return [rec('## ' + t, 'meta')];
    if (o.head === 'caps') return [rec(t.toUpperCase(), 'meta')];
    if (o.head === 'rule') return [rec(t, 'meta'), rec('-'.repeat(t.length), null)];
    return [rec(t, 'meta')];
  };
  const bold = (t) => (o.bold ? '**' + t + '**' : t);
  const F = (label, value) => o.bullet + (o.bold ? '**' + label + ':**' : label + ':') + ' ' + value;
  const num = (i, name) => (o.num === 'dot' ? (i + 1) + '. ' + name : o.num === 'paren' ? (i + 1) + ') ' + name : o.num === 'program' ? 'Program ' + (i + 1) + ': ' + name : name);

  metaLines(r, ctx).forEach(x => out.push(x));
  if (r.chance(0.7)) {
    H(r.pick(['Session Overview & Antecedents', 'Session Overview', 'Setting & Presentation'])).forEach(x => out.push(x));
    out.push(rec(F('Environment & Setting', 'Session took place at the kitchen table with few distractions.'), 'narrative'));
    out.push(rec(F('Client Presentation', ctx.c.init + ' arrived calm, alert, and ready to work.'), 'narrative'));
    out.push(rec(F('Participants Present', 'Client, RBT, and ' + ctx.c.parent + '.'), 'narrative'));
  }
  H(r.pick(['Skill Acquisition Programs', 'Skill Acquisition', 'Programs Run', 'Teaching Programs', 'Targets Worked On'])).forEach(x => out.push(x));
  ctx.progs.forEach((p, i) => {
    out.push(rec(bold(num(i, p.surface)), 'program'));
    if (p.state !== 'run') {
      out.push(rec(F(r.pick(['Data/Progress', 'Status', 'Result']), r.pick(NOTRUN_TEXT)), 'notrun'));
      return;
    }
    if (r.chance(0.8)) out.push(rec(F(r.pick(['Target', 'Goal', 'Objective', 'Skill Target']), 'Independently ' + r.pick(['request', 'respond to', 'identify', 'complete']) + ' ' + r.pick(['preferred items', 'common objects', 'two-step tasks', 'questions about community helpers']) + ' across 3 different activities.'), 'technique'));
    if (r.chance(0.8)) out.push(rec(F(r.pick(['Prompting Strategy', 'Prompt Level', 'Prompting']), r.pick(['Echoic model fading to time delay (3 seconds).', 'Visual picture cues faded to independent verbal response.', 'Gestural pointing and verbal rule review prior to starting.', 'Most-to-least prompting.'])), 'technique'));
    if (r.chance(0.3)) out.push(rec(F('Teaching Procedure', r.pick(['DTT', 'NET', 'Discrete trial with errorless teaching'])), 'technique'));
    const v = r.int(5);
    let data;
    if (v === 0) data = scoreText(r, p, 'indep') + '. ' + narr(r, ctx.c);
    else if (v === 1) data = scoreText(r, p, 'words');
    else if (v === 2) data = 'Baseline: ' + Math.max(0, p.pct - r.range(10, 40)) + '% | Current: ' + p.pct + '%';
    else if (v === 3) data = scoreText(r, p, 'both2') + ' ' + narr(r, ctx.c);
    else data = scoreText(r, p, p.style);
    out.push(rec(F(r.pick(['Data/Progress', 'Data', 'Result', 'Progress', 'Performance']), data), 'result'));
    if (r.chance(0.25)) out.push(rec(F('Notes', narr(r, ctx.c)), 'narrative'));
  });
  if (ctx.behs.length || r.chance(0.5)) {
    H(r.pick(['Behavior Reduction & Maladaptive Behaviors', 'Behavior Reduction', 'Behavior Intervention', 'Maladaptive Behaviors', 'Challenging Behaviors', 'Behavior Data'])).forEach(x => out.push(x));
    ctx.behs.forEach((x, i) => {
      out.push(rec(bold(num(i, x.surface)), 'behavior'));
      out.push(rec(F('Operational Definition', x.b.def + '.'), 'behavior'));
      out.push(rec(F(r.pick(['Frequency/Duration', 'Frequency']), x.n + ' instances (Duration: ' + x.secs + ' seconds).'), 'behavior'));
      out.push(rec(F('Antecedent/Consequence', 'Occurred after a non-preferred demand. Staff guided ' + ctx.c.init + ' back to the table and offered a choice.'), 'behavior'));
    });
    if (!ctx.behs.length) out.push(rec(o.bullet + 'No problem behaviors observed this session.', 'behavior'));
  }
  if (r.chance(0.7)) {
    H(r.pick(['Reinforcement & Prompting Summary', 'Reinforcement', 'Prompting & Reinforcement'])).forEach(x => out.push(x));
    out.push(rec(F('Reinforcers Used', r.pick(['Behavior-specific praise, high-fives, token board (5 tokens for a 3-minute break), bubbles.', 'Tickles, bubbles, and a token board on FR3.'])), 'technique'));
    if (r.chance(0.6)) out.push(rec(F('Generalization & Maintenance', 'Previously mastered receptive identification targets were maintained at 100% accuracy.'), 'narrative'));
  }
  H(r.pick(['Caregiver Involvement & Plan for Next Session', 'Caregiver Update', 'Parent Communication', 'Plan for Next Session', 'Next Steps'])).forEach(x => out.push(x));
  const mention = ctx.behs.length && r.chance(0.5) ? ' Reviewed strategies for ' + ctx.behs[0].surface.toLowerCase() + ' with the family.' : '';
  out.push(rec(F('Caregiver Update', 'Reviewed session data with ' + ctx.c.parent + ' during the final 10 minutes.' + mention), mention ? 'behavior' : 'narrative'));
  out.push(rec(F('Next Steps', 'Continue current prompting levels. Introduce new targets if ' + ctx.c.init + ' reaches 80% across two sessions.'), 'narrative'));
  return out;
}

// One line per program, with technique notes mixed in and behaviors at the end.
function flat(r, ctx, o) {
  const out = [];
  metaLines(r, ctx).forEach(x => out.push(x));
  if (r.chance(0.6)) out.push(rec(r.pick(['Session Summary', 'SESSION SUMMARY', 'Session Summary - Tuesday', 'Daily Summary']), 'meta'));
  const seps = [' - ', ': ', ' — ', ' | ', ' – '];
  const sep = r.pick(seps);
  ctx.progs.forEach(p => {
    const name = o.short ? p.abbr : p.surface;
    p.shown = name;
    if (p.state !== 'run') {
      out.push(rec(name + (o.short ? ' ' : sep) + r.pick(NOTRUN_TEXT), 'notrun'));
      return;
    }
    let line;
    if (o.short) line = name + ' ' + p.num + '/' + p.den + r.pick([' ind', '', ' independent']) + r.pick(['', ' (' + r.range(1, 3) + ' PP)', ' w/ VP', ' (MTL)']);
    else if (r.chance(0.15)) line = name + ' (' + scoreText(r, p, p.style) + ')';
    else line = name + sep + scoreText(r, p, p.style) + r.pick(['', '', ', ' + r.pick(['gestural prompt', 'echoic prompts', 'partial physical'])]);
    out.push(rec(line, 'program'));
    if (r.chance(0.3)) out.push(rec('  ' + r.pick(['Echo fading, modeling', 'Time delay 3 sec', 'Prompt: gestural', 'MTL prompting', 'Visual cues faded']), 'technique'));
    if (r.chance(0.15)) out.push(rec('  ' + narr(r, ctx.c), 'narrative'));
  });
  if (o.short) {
    out.push(rec(r.pick(['DTT 9:15-10:00', 'NET 10:00-10:30', 'Reinf: bubbles, tickles, high-5s', 'Tokens: FR3 for 2 min break']), 'technique'));
    out.push(rec(r.pick(['9:15-10:00 DTT', '10:00-10:30 NET - play w/ trains']), 'meta'));
  }
  const bs = behaviorLines(r, ctx, o.short ? 'short' : r.pick(['plain', 'rate', 'interval']), '');
  if (bs.length && r.chance(0.5) && !o.short) out.push(rec(r.pick(['Behaviors:', 'Behavior:', 'Problem behaviors:']), 'meta'));
  bs.forEach(x => out.push(x));
  if (r.chance(0.6)) out.push(rec(narr(r, ctx.c) + ' ' + narr(r, ctx.c), 'narrative'));
  return out;
}

// Platform-export key-value blocks, one per program.
function kv(r, ctx) {
  const out = [];
  metaLines(r, ctx).forEach(x => out.push(x));
  out.push(rec('', null));
  ctx.progs.forEach(p => {
    out.push(rec('Program: ' + p.surface, 'program'));
    if (p.state !== 'run') {
      out.push(rec(r.pick(['Status: ', 'Result: ', 'Data: ']) + r.pick(NOTRUN_TEXT), 'notrun'));
      out.push(rec('', null));
      return;
    }
    out.push(rec('Phase: ' + r.pick(['Acquisition', 'Intervention', 'Maintenance', 'Baseline']), 'technique'));
    out.push(rec('Trials: ' + p.den + '   Correct: ' + p.num + '   Prompted: ' + (p.den - p.num), 'result'));
    if (r.chance(0.7)) out.push(rec(r.pick(['Accuracy: ', 'Percent Correct: ', 'Result: ']) + p.pct + '%', 'result'));
    out.push(rec('Prompt Level: ' + r.pick(['Independent', 'Gestural', 'Model', 'Partial Physical', 'Verbal']), 'technique'));
    if (r.chance(0.4)) out.push(rec('Reinforcer: ' + r.pick(['bubbles', 'tickles', 'tokens', 'stickers']), 'technique'));
    out.push(rec('', null));
  });
  ctx.behs.forEach(x => {
    behaviorLines(r, { behs: [x], c: ctx.c }, 'kv', '').forEach(y => out.push(y));
    out.push(rec('', null));
  });
  return out;
}

// Tables: markdown pipes, tabs, or CSV.
function table(r, ctx, o) {
  const out = [];
  metaLines(r, ctx).forEach(x => out.push(x));
  const j = (cells) => (o.kind === 'pipe' ? '| ' + cells.join(' | ') + ' |' : o.kind === 'tsv' ? cells.join('\t') : cells.map(c => (/,/.test(c) ? '"' + c + '"' : c)).join(','));
  out.push(rec(j(['Program', 'Result', 'Prompt Level', 'Notes']), 'meta'));
  if (o.kind === 'pipe') out.push(rec('|---|---|---|---|', null));
  ctx.progs.forEach(p => {
    if (p.state !== 'run') out.push(rec(j([p.surface, r.pick(['N/A', 'not run', 'No data']), '-', r.pick(['', 'not targeted'])]), 'notrun'));
    else out.push(rec(j([p.surface, scoreText(r, p, p.style), r.pick(['Independent', 'Gestural', 'Model', 'Echoic']), r.pick(['', 'good session', ctx.c.initPlain + ' engaged'])]), 'program'));
  });
  if (ctx.behs.length) {
    out.push(rec('', null));
    out.push(rec(j(['Behavior', 'Count', 'Duration']), 'meta'));
    if (o.kind === 'pipe') out.push(rec('|---|---|---|', null));
    ctx.behs.forEach(x => out.push(rec(j([x.surface, String(x.n), x.secs + ' sec']), 'behavior')));
  }
  return out;
}

// SOAP / DAP notes: headings with colons, bullets for programs, prose elsewhere.
function soap(r, ctx, o) {
  const out = [];
  metaLines(r, ctx).forEach(x => out.push(x));
  if (!o.dap) out.push(rec('Subjective:', 'meta')), out.push(rec(ctx.c.init + ' arrived calm and ready to work. ' + ctx.c.parent + ' reported a good day at school.', 'narrative'));
  out.push(rec(o.dap ? 'Data:' : 'Objective:', 'meta'));
  out.push(rec(r.pick(['Skill acquisition:', 'Programs:', 'Skill Acquisition Data:']), 'meta'));
  ctx.progs.forEach(p => {
    if (p.state !== 'run') out.push(rec('- ' + p.surface + ': ' + r.pick(NOTRUN_TEXT), 'notrun'));
    else out.push(rec('- ' + p.surface + ': ' + scoreText(r, p, r.pick(['words', 'both1', 'indep'])) + ' with ' + r.pick(['gestural prompts', 'verbal prompts', 'a model prompt']) + '.', 'program'));
  });
  if (ctx.behs.length) {
    out.push(rec(r.pick(['Behavior:', 'Behavior reduction:', 'Maladaptive behavior:']), 'meta'));
    behaviorLines(r, ctx, r.pick(['plain', 'abc', 'rate']), '- ').forEach(x => out.push(x));
  }
  out.push(rec('Assessment:', 'meta'));
  out.push(rec(ctx.c.init + ' is making steady progress toward targets and responded well to reinforcement.', 'narrative'));
  out.push(rec('Plan:', 'meta'));
  out.push(rec('Continue current programming and introduce new targets once mastery criteria are met.', 'narrative'));
  return out;
}

// Prose-only notes (narrative or BIRP headings). Programs are mentioned inside sentences.
function prose(r, ctx, o) {
  const out = [];
  metaLines(r, ctx).forEach(x => out.push(x));
  const H = (t) => out.push(rec(t, 'meta'));
  if (o.birp) H('Brief Summary');
  out.push(rec(ctx.c.name + ' arrived ready to work and stayed engaged for most of the session. ' + narr(r, ctx.c), 'narrative'));
  if (o.birp) H('Intervention');
  const run = runPrograms(ctx);
  const names = run.map(p => p.surface.toLowerCase().replace(/\s*\([^)]*\)/g, ''));
  out.push(rec('Today we worked on ' + names.join(', ') + '. ' + run.map(p => p.abbr + ' reached ' + p.pct + '%').join('; ') + '.', 'narrative'));
  if (o.birp) H('Response');
  run.forEach(p => out.push(rec(ctx.c.init + ' responded to ' + p.surface.toLowerCase().replace(/\s*\([^)]*\)/g, '') + ' with ' + p.num + ' of ' + p.den + ' correct, requiring ' + r.pick(['a few prompts', 'gestural cues', 'verbal models']) + '.', 'narrative')));
  if (o.birp) H('Behavior');
  behaviorLines(r, ctx, 'prose', '').forEach(x => out.push(x));
  if (o.birp) H('Plan');
  out.push(rec('Next session we will continue current targets and review progress with ' + ctx.c.parent + '.', 'narrative'));
  return out;
}

// The layout of one real data platform: skill areas as "<AREA> LESSONS", each program as "IN PROGRESS: name" with
// SD / Response / Targets nested under it and one "Progress: N% of opportunities" per target (the program's score is
// the average of its targets), then PROBLEM BEHAVIORS with replacement behaviors. Indentation and bullets may be lost in a paste.
const AREAS = ['ADAPTIVE SKILLS LESSONS', 'COMMUNICATION LESSONS', 'SOCIAL SKILLS LESSONS', 'PLAY LESSONS', 'ACADEMIC LESSONS', 'MOTOR SKILLS LESSONS'];
const L_TARGETS = ['Car (gesture) FS: 4', 'Walks to sink (Gesture)', 'Directly behind', '3 minutes 30 seconds', 'Picks up 2 items (gesture to item)', 'Tracks reinforcing item',
  'Transition to the classroom', 'Scrubs back of one hand (Gesture)', 'Two-word phrase (echoic)', 'Peer within 3 feet', 'Cup (model)', 'Blue (partial physical)'];
const REPLACEMENTS = ['Functional Communication Training', 'Requesting a Break', 'Asking for Attention', 'Self-regulation'];
const FUNCTIONS = ['Tangible', 'Escape', 'Attention', 'Automatic'];

function lessons(r, ctx, o) {
  const out = [];
  const ind = (n) => (o.indent ? '   '.repeat(n) : '');
  const line = (n, t, l) => rec(ind(n) + o.bullet + t, l);
  const sd = () => r.pick([
    'Behavior technician states, "time to wash hands".',
    'Behavior technician presents a field of 4 items in front of the client and states, "find _____".',
    'Behavior technician states "Client name, look" moves object from left to right clients field of vision',
    'Client is engaged with an item or activity. Behavior Technician says, "(Client\'s name)."',
    ctx.c.name + ' is done with an activity or indicating that he wants to leave a room, and behavior technician will state "It\'s time to clean up".',
    'Behavior technician places instruction to transition to different location.'
  ]);
  const resp = () => r.pick([
    'Client washes hands.', 'Client will identify the correct item from the field of 4 by touching or picking up the item.',
    'Client looks at, orients to, or vocally responds to his name being called within 3-5 seconds.',
    'Client will tolerate helping clean up without engaging in maladaptive behaviors.',
    'Client will transition to next location without engaging in maladaptive behaviors.',
    'Client will sit at the table while engaging in a preferred activity for a specified duration of time.',
    ctx.c.name + ' completes puzzle'
  ]);
  const prog = (v) => r.pick(['pct', 'pct', 'pct', 'pct', 'bare', 'ratio']) === 'bare' ? v + '%' : (r.chance(0.2) ? Math.round(v / 10) + ' of 10 opportunities (' + v + '%)' : v + '% of opportunities');
  const rate = (x) => r.pick([x.n + ' times per hour.', x.n + ' times per minute.', 'an average duration per episode of ' + (x.secs / 60).toFixed(2) + ' minute.', r.range(1, 30) + '% of intervals.']);

  if (r.chance(0.3)) metaLines(r, ctx).forEach(x => out.push(x));
  const split = ctx.progs.length >= 4 && r.chance(0.4) ? r.range(1, ctx.progs.length - 1) : ctx.progs.length;
  const area = r.shuffle(AREAS);
  out.push(rec(area[0], 'meta'));
  const maint = [];
  ctx.progs.forEach((p, i) => {
    if (i === split) { out.push(rec('', null)); out.push(rec(area[1], 'meta')); }
    const st = r.pick(['IN PROGRESS', 'IN PROGRESS', 'IN PROGRESS', 'In Progress', 'ACTIVE']);
    if (p.state === 'notrun') {
      const kind = r.pick(['MASTERED', 'ON HOLD', 'NOT STARTED', 'MAINTENANCE']);
      if (kind === 'MAINTENANCE') { maint.push(p); return; }
      out.push(line(1, kind + ': ' + p.surface, kind === 'MASTERED' ? 'program' : 'notrun'));
      if (kind === 'MASTERED' && r.chance(0.5)) {
        out.push(line(2, 'SD: ' + sd(), 'technique'));
        out.push(line(3, 'Targets: ', 'technique'));
        out.push(line(4, 'Target: ' + r.pick(L_TARGETS), 'technique'));
        out.push(line(5, 'Progress: 100% of opportunities', 'result'));
      }
      return;
    }
    out.push(line(1, st + ': ' + p.surface, 'program'));
    out.push(line(2, 'SD: ' + sd(), 'technique'));
    out.push(line(2, 'Response: ' + resp(), 'technique'));
    out.push(line(3, 'Targets: ', 'technique'));
    const k = r.range(1, 5);
    const got = [];
    for (let j = 0; j < k; j++) {
      out.push(line(4, 'Target: ' + r.pick(L_TARGETS), 'technique'));
      if (p.state === 'run') { const v = rollPct(r); got.push(v); out.push(line(5, 'Progress: ' + prog(v), 'result')); }
      else out.push(line(5, 'Progress: ' + r.pick(['No data', 'N/A', 'Not run']), 'notrun'));
    }
    if (p.state === 'run') { p.pct = Math.round(got.reduce((a, b) => a + b, 0) / k); p.status = Reader.statusFor(p.pct); }
  });
  if (r.chance(0.3)) {
    // A calming-skill program that only comes up after a hard moment: the reader holds it back.
    out.push(line(1, 'IN PROGRESS: Self-Regulation', 'program'));
    out.push(line(2, 'SD: Client is escalated and engaging in interfering behaviors, technician offers a self-regulation tool', 'technique'));
    out.push(line(2, 'Response: Client uses the tool', 'technique'));
    out.push(line(3, 'Targets: ', 'technique'));
    out.push(line(4, 'Target: Squeeze Ball', 'technique'));
    out.push(line(5, 'Progress: ' + r.pick([100, 100, 80, 50]) + '% of opportunities', 'result'));
    ctx.extraNotRun.push('Self-Regulation');
  }
  if (maint.length) {
    // Mastered skills sit under their own heading, and their programs have no "IN PROGRESS:" prefix.
    out.push(rec('', null));
    out.push(rec(r.pick(['MAINTENANCE ADAPTIVE SKILLS LESSONS', 'MAINTENANCE COMMUNICATION LESSONS', 'MASTERED SKILLS LESSONS']), 'meta'));
    maint.forEach(p => {
      out.push(line(1, p.surface, 'program'));
      out.push(line(2, 'SD: ' + sd(), 'technique'));
      out.push(line(2, 'Response: ' + resp(), 'technique'));
      out.push(line(3, 'Targets: ', 'technique'));
      for (let j = r.range(1, 4); j > 0; j--) {
        out.push(line(4, 'Target: ' + r.pick(L_TARGETS), 'technique'));
        out.push(line(5, 'Progress: ' + r.pick([100, 100, 100, 0]) + '% of opportunities', 'result'));
      }
    });
  }
  if (ctx.behs.length || r.chance(0.3)) {
    out.push(rec('', null));
    out.push(rec(r.pick(['PROBLEM BEHAVIORS', 'PROBLEM BEHAVIORS', 'Problem Behaviors', 'BEHAVIOR REDUCTION']), 'meta'));
    ctx.behs.forEach(x => {
      out.push(line(1, x.surface + (r.chance(0.25) ? ' - Baseline' : ''), 'behavior'));
      out.push(line(2, rate(x), 'behavior'));
      if (r.chance(0.6)) {
        const rp = r.pick(REPLACEMENTS);
        out.push(line(2, 'Replacement Behaviors', 'behavior'));
        out.push(line(3, rp + ' (Function: ' + r.pick(FUNCTIONS) + ')', 'behavior'));
        out.push(line(4, rate(x), 'behavior'));
        ctx.extraNotRun.push(rp);
      }
    });
  }
  return out;
}

// ---------- copy-paste noise ----------

function addNoise(r, lines, ctx) {
  const out = [];
  out.push(rec(r.pick(['ACME ABA SERVICES - CONFIDENTIAL', 'Confidential - Protected Health Information', 'Session Report - Page 1 of 2']), 'meta'));
  lines.forEach((x, i) => {
    let t = x.t;
    if (t && r.chance(0.2)) t = t.replace(/ /g, r.pick([' ', '  ', ' \t']));
    if (t && r.chance(0.15)) t = t + r.pick(['   ', ' ', '\t']);
    if (t && r.chance(0.1)) t = t.replace(/'/g, '’').replace(/"/g, '”');
    out.push(rec(t, x.l));
    if (i > 0 && i % r.range(9, 16) === 0) out.push(rec(r.pick(['Page 2 of 2', '--- page break ---', 'Page 2']), 'meta'));
  });
  out.push(rec(r.pick(['Electronically signed by [Provider], RBT  03/04/2026 5:42 PM', 'Signature: ____________  Date: ________', 'Generated by DataPlatform v3.2']), 'meta'));
  return out;
}

// ---------- registry ----------

const FORMATS = {
  'sectioned': (r, c) => blocks(r, c, { head: 'plain', bullet: r.pick(['* ', '- ', '• ', '']), num: r.pick(['dot', 'paren', 'program', 'none']), bold: false }),
  'markdown': (r, c) => blocks(r, c, { head: 'md', bullet: '- ', num: r.pick(['dot', 'none']), bold: true }),
  'caps': (r, c) => blocks(r, c, { head: r.pick(['caps', 'rule']), bullet: r.pick(['', '- ']), num: 'none', bold: false }),
  'flat': (r, c) => flat(r, c, { short: false }),
  'shorthand': (r, c) => flat(r, c, { short: true }),
  'kv': (r, c) => kv(r, c),
  'table-pipe': (r, c) => table(r, c, { kind: 'pipe' }),
  'table-tsv': (r, c) => table(r, c, { kind: 'tsv' }),
  'table-csv': (r, c) => table(r, c, { kind: 'csv' }),
  'soap': (r, c) => soap(r, c, { dap: false }),
  'dap': (r, c) => soap(r, c, { dap: true }),
  'prose': (r, c) => prose(r, c, { birp: false }),
  'birp': (r, c) => prose(r, c, { birp: true }),
  'noisy-sectioned': (r, c) => addNoise(r, blocks(r, c, { head: 'plain', bullet: r.pick(['* ', '- ', '']), num: r.pick(['dot', 'none']), bold: false }), c),
  'noisy-flat': (r, c) => addNoise(r, flat(r, c, { short: r.chance(0.5) }), c),
  'noisy-kv': (r, c) => addNoise(r, kv(r, c), c),
  'lessons': (r, c) => lessons(r, c, { indent: r.chance(0.75), bullet: r.pick(['* ', '* ', '- ', '• ', '']) }),
  'noisy-lessons': (r, c) => addNoise(r, lessons(r, c, { indent: r.chance(0.5), bullet: r.pick(['* ', '- ', '']) }), c)
};
const PROSE_ONLY = { prose: true, birp: true };

function generate(seed, format, opts) {
  const r = rng(seed * 7919 + 13);
  const ctx = ctxFor(r, !!(opts && opts.wild));
  const f = FORMATS[format];
  if (!f) throw new Error('unknown format ' + format);
  const records = f(r, ctx);
  const eol = r.pick(['\n', '\n', '\r\n']);
  const text = records.map(x => x.t).join(eol);

  const programs = ctx.progs.filter(p => p.state === 'run').map(p => ({ surface: p.shown || p.surface, plain: p.plain, pct: p.pct, status: p.status }));
  const notRun = ctx.progs.filter(p => p.state !== 'run').map(p => p.shown || p.surface).concat(ctx.extraNotRun || []);
  const behRes = ctx.behs.map(x => x.b.re);
  const forbidden = [
    { name: 'a behavior', re: new RegExp(behRes.map(x => x.source).concat(['aggress', 'tantrum', 'elop', 'self[- ]?injur', 'protest', 'whin', 'property destruction']).join('|'), 'i') },
    { name: 'the client', re: new RegExp('\\b(' + [ctx.c.name, ctx.c.initPlain, ctx.c.init.replace(/\./g, '\\.?')].join('|') + ')\\b') },
    { name: 'a family member', re: new RegExp('\\b(' + PARENT.join('|') + ')\\b', 'i') },
    { name: 'teaching technique', re: TECHNIQUE_RE },
    { name: 'a number or score', re: /\d/ }
  ];
  return {
    format: format, seed: seed, text: text, records: records, programs: programs, notRun: notRun,
    behaviors: ctx.behs.map(x => x.surface), forbidden: forbidden, proseOnly: !!PROSE_ONLY[format]
  };
}

// Aligned (line, true label) pairs, using whatever normalization the reader currently applies.
function pairs(doc) {
  const out = [];
  doc.records.forEach(x => {
    if (x.l == null) return;
    Reader.normalize(x.t).forEach(t => out.push({ text: t, label: x.l }));
  });
  return out;
}

module.exports = { generate, pairs, FORMATS: Object.keys(FORMATS), rng, PROGRAMS, BEHAVIORS };

if (require.main === module) {
  const a = process.argv;
  if (a.includes('--formats')) { console.log(Object.keys(FORMATS).join('\n')); process.exit(0); }
  const i = a.indexOf('--show');
  if (i !== -1) {
    const fmt = a[i + 1];
    const n = parseInt(a[i + 2] || '1', 10);
    for (let s = 1; s <= n; s++) {
      const d = generate(s, fmt);
      console.log('=== ' + fmt + ' #' + s + ' (' + d.programs.length + ' programs run, ' + d.notRun.length + ' not run, ' + d.behaviors.length + ' behaviors) ===');
      console.log(d.text.replace(/\r/g, ''));
      console.log();
    }
  }
}
