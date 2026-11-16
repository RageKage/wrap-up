/*
 * Reader: turns a pasted ABA session summary into
 *   items: the programs worth telling parents about (name + score + status)
 *   left:  everything kept out of the parent note, each with a reason
 *
 * It is deliberately rule-based for now. The real summary format isn't known yet,
 * so every decision lives in small, named pieces that a trained model can replace
 * later (see README: "Swapping in a model"). Pure functions, no DOM, runs in node too.
 *
 * Kept-out reasons:
 *   behavior   tantrums, aggression, self-injury and friends (never shown to parents)
 *   notrun     program not run / no data
 *   details    prompting, fading, timing, trial-by-trial narrative, initials, etc.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Reader = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // ---------- vocabulary ----------

  // Vocabulary patterns match across tabs and odd spaces: "Not\ttargeted\ttoday" is still "not targeted".
  // Literal spaces in a pattern become \s+, "[- ]?" becomes "[-\s]*" and "[- ]" becomes "[-\s]+".
  function ws(re) {
    return new RegExp(re.source.replace(/\[- \]\?/g, '[-\\s]*').replace(/\[- \]/g, '[-\\s]+').replace(/ /g, '\\s+'), re.flags);
  }

  const BEHAVIOR = ws(/(tantrum|aggress|\bhit(s|ting)?\b|self[- ]?injur|\bsib\b|elop|scream|\bcry\b|cries|crying|cried|meltdown|property destruction|\bpd\b|\bbit(e|es|ing)\b|\bbit (a|an|the|his|her|their|my|another|staff|me|him|them|someone|peer|friend|himself|herself|themselves)\b|\bspit(s|ting)?\b|non[- ]?complian|refus|maladaptive|problem behavio|behavio(u)?r|disrupt|\bbolt(ed|ing)?\b|flopp|upset|protest|\bwhin(e|es|ed|ing|y)\b|stereotyp|\bstimming\b|\bmouthing\b|out[- ]of[- ]seat|\byell|outburst|inappropriate|leaving (the )?(seat|work area|designated)|throwing materials|throws? (materials|objects|items|toys)|dropping to (the )?floor|\bpinch|hair[- ]?pull|\bintervals?\b|\bepisodes?\b|\bincidents?\b|\bper hour\b|\boccurrences?\b|\binstances?\b|self[- ]?stimulat|\btimes per (hour|minute|day|week|session)\b|\bper (hour|minute)\b|function:\s*(tangible|escape|attention|sensory|automatic|access))/i);

  // Phrases that contain a behavior word but aren't about a child's behavior (billing codes, praise, job titles, "a few bites of lunch").
  const SAFE_PHRASES = ws(/(\badaptive behavio(u)?r|\b(a few|few|small|big|first|last|one|two|three|another) bites?\b|\bbites? of\b|behavio(u)?r[- ]specific|behavio(u)?r (analyst|analysis|treatment|technician|reduction|plan|support|intervention)s?)/gi);
  function behaviorHit(s) {
    return BEHAVIOR.test(String(s || '').replace(SAFE_PHRASES, ' '));
  }

  const NOT_RUN = ws(/(not run|not targeted|not addressed|no data|not done|not taught|not collected|not introduced|n\/a|skipped|did not run|didn'?t run|on hold|deferred|\b0 trials|\bno trials)/i);

  // Teaching technique and prompting jargon: never for parents.
  const TECH = ws(/(\bechoic?\b|\bfad(e|es|ed|ing)\b|\bmodel(s|ed|ing)?\b|time[- ]?delay|\bdelay(ed)?\b|\bprompt(s|ed|ing)?\b|\bphysical\b|\bgestural\b|\bpositional\b|verbal cue|errorless|most[- ]to[- ]least|least[- ]to[- ]most|\bmtl\b|\bltm\b|reinforc|\btokens?\b|\bdtt\b|\bnet\b|discrete trial|\bsd\b|stimulus|\bmastery\b|criteri|baseline|\bphase\b|(fixed|variable|continuous|intermittent)\s+schedule|\bfr\d|\bvr\d|\bcues?\b|\bcuing\b|redirect|\btrials?\b|error correction|\bseconds?\b|\bsecs?\b)/i);

  // What a skill/program looks like, in plain words.
  const SKILL = ws(/(request|\bmand|\btact|label|receptive|expressive|imitat|match|sort|follow|instruction|direction|command|intraverbal|conversation|question|answer|greet|social|\bplay|turn[- ]?tak|shar(e|ing)|\bwait|transition|toilet|potty|wash|dress|brush|self[- ]?help|feeding|fine motor|gross motor|\bdraw|writ(e|ing)|cutting|color|pattern|puzzle|\bblocks?\b|attend|\bsit(ting)?\b|eye contact|name response|respond|joint attention|\bpoint|emotion|feeling|identif|tolerat|cooperat|\bask|\bhelp|\bbreaks?\b|\bchoice|\bchoos|clean[- ]?up|routine|vocal|speech|toleran|\bsounds?\b|\bwords?\b|phrase|sentence|number|letter|alphabet|\bcount|\bread|spell|object|picture|action|categor|function|feature|class|pretend|\bpeers?\b|listener|motor|\bid\b|\bname\b|look|walk|line up|lining)/i);

  const NARR_MARK = ws(/\b(during|after which|when|while|initiated|demonstrated|showed|was able|were able|began|continued|required|needed|responded|across|increased|decreased|improved|maintained|observed|noted|resulted|achieved|reached|then|remaining|first \d+)\b/i);

  const KNOWN_CAPS = new Set(['ID', 'DTT', 'NET', 'SD', 'ABA', 'BT', 'RBT', 'BCBA', 'PT', 'OT', 'ST', 'AM', 'PM', 'MTL', 'LTM', 'FR', 'VR', 'IEP', 'SIB', 'PD', 'FCT', 'DRO', 'DRA', 'OK', 'TV', 'PECS', 'AAC', 'USA']);

  const META_START = /^(session|summary|date|time|provider|rbt|bt|bcba|supervisor|client|staff|location|signature|duration|start|end|total|participant|setting|authorization|billing|service|report|cpt|supervising|diagnosis|insurance|payer|place of service)\b/i;
  // Labels that start like a header field but hold real content ("Client Presentation: ...").
  // A bare "Name:" is a header field; "Name Response" is a program.
  const META_EXACT = /^(name|client name|child name|patient name|full name)$/i;
  const NOT_META_LABEL = /^(client (presentation|response|behavio(u)?r)|participants? present|session (overview|summary))/i;
  // Header-looking lines with no colon. Narrower than META_START so "Name response" stays a program.
  const META_PLAIN = /^(session|summary|date|provider|client|staff|location|signature|duration|authorization|billing|report|supervisor)\b/i;
  const META_FREE = /^(mon(day)?|tue(s(day)?)?|wed(nesday)?|thu(r(s(day)?)?)?|fri(day)?|sat(urday)?|sun(day)?)\b[,.\s]|^\d{1,2}:\d{2}\b|^\d{1,2}\/\d{1,2}\/\d{2,4}$/i;

  const TITLE_LABELS = /^(program|skill|domain|skill program|program name|target program)$/i;
  // A goal is usually a sentence about the teaching target, not a program name.
  const GOAL_LABELS = /^(goal|objective|skill target|program goal|(short|long)[- ]term (goal|objective))$/i;
  // Page numbers, confidentiality banners, signatures: paste noise.
  const META_NOISE = /^(page\s+(break|\d+)(\s+of\s+\d+)?\b|\d+\s+of\s+\d+$)|confidential|protected health information|hipaa|electronically signed|^signature\b|^signed\b|generated by|^printed (on|by)/i;
  const RESULT_LABELS = /^(result|results|score|accuracy|percent|percentage|correct|independent|independence|overall|performance|% ?correct|trials correct|total correct)$/i;
  const NARR_LABELS = /^(progress|data progress|progress note|progress notes|summary|comment|comments|notes?|narrative|analysis|observation|observations|description|trend|status note)$/i;
  const DATA_LABELS = /^(data\s*\/\s*progress|data progress|data|progress|progress data|session data)$/i;
  const TECH_LABELS = /^(prompting strateg(y|ies)|reinforcers? used|operational definition|frequency\s*\/\s*duration|frequency|antecedent\s*\/\s*consequence|antecedent|consequence|intervention|prompt|prompts|prompting|prompt level|prompt type|procedure|technique|strategy|strategies|reinforcement|reinforcer|reinforcers|mode|stimulus|sd|targets?|materials|criteria|mastery criteria|mastery|phase|step|steps|response|discriminative stimulus|teaching procedure|error correction|fading|prompt fading|delay|schedule)$/i;

  // Software prints each program as "IN PROGRESS: Handwashing". The prefix is a status, not part of the name.
  const STATUS_PREFIX = /^\s*(in\s+progress|active|baseline|generali[sz]ation|mastered|maintenance|maintained|completed|on\s+hold|paused|discontinued|inactive|not\s+started|archived)\s*[:\-–—]\s*(\S.*)$/i;
  const STATUS_MASTERED = /^(mastered|maintenance|maintained|completed)$/i;
  // Skills that only come up after a hard moment ("offers a self-regulation tool when the client is escalated").
  // The name is fine, but a score on it tells a parent something happened, so they are held back until put back by hand.
  const HELD_SKILL = /(regulat|\bcalm|\bcop(e|ing)\b|de-?escalat|frustrat|\banger\b|\bangry\b)/i;
  const HELD_DETAIL = /\bescalat|\bmeltdown/i;

  // Words that label a status line ("Status: Not run") rather than name a program.
  const STATUS_WORDS = /^(status|result|results|data|progress|performance|note|notes|comments?|state|outcome|data\s*\/\s*progress|session)$/i;

  // Fields that only a behavior has. A block that contains one is a behavior, whatever it is called.
  const BEHAVIOR_FIELD = /^\s*(operational definition|antecedent\s*\/\s*consequence|antecedent|consequence|intensity|hypothesi[sz]ed function|replacement behavio(u)?r|frequency\s*\/\s*duration)\s*[:\-]/i;

  const RESULT_ONLY_WORDS = new Set(['correct', 'independent', 'independently', 'trials', 'trial', 'accuracy', 'prompted', 'overall', 'mastered', 'of', 'out', 'total', 'avg', 'average', 'score', 'result', 'results', 'percent']);

  // ---------- small helpers ----------

  function words(s) {
    const m = s.match(/[A-Za-z0-9'’\/%-]+/g);
    return m ? m.length : 0;
  }

  function hasInitials(s) {
    if (/\b[A-Z]\.[A-Z]\./.test(s)) return true;
    const caps = s.match(/\b[A-Z]{2,4}\b/g) || [];
    return caps.some(c => !KNOWN_CAPS.has(c));
  }

  // Finds the score in a line. Percent wins over ratio. Returns null if none.
  function parseResult(s) {
    // "Baseline: 40% | Current: 80%" -> the current score, never the baseline.
    const cur = /(?:current|today(?:'s)?|this session|now|present)\s*(?:level|score|performance)?\s*[:=\-]?\s*(\d{1,3}(?:\.\d+)?)\s*%/i.exec(s);
    if (cur) return { pct: Math.max(0, Math.min(100, Math.round(parseFloat(cur[1])))), text: cur[1] + '%', index: cur.index };
    if (/baseline/i.test(s)) {
      const all = s.match(/(\d{1,3}(?:\.\d+)?)\s*%/g) || [];
      if (all.length >= 2) {
        const last = parseFloat(all[all.length - 1]);
        return { pct: Math.max(0, Math.min(100, Math.round(last))), text: all[all.length - 1].replace(/\s+/g, ''), index: s.search(/\d/) };
      }
    }
    const pm = /(\d{1,3}(?:\.\d+)?)\s*%/.exec(s);
    const rm = /(\d+)\s*(?:\/|out of|of)\s*(\d+)\b/i.exec(s);
    const mm = /\bmastered\b/i.exec(s);
    let pct = null, index = s.length;
    const bits = [];
    if (rm && parseInt(rm[2], 10) > 0) {
      bits.push(rm[1] + '/' + rm[2]);
      index = Math.min(index, rm.index);
      pct = Math.round(100 * parseInt(rm[1], 10) / parseInt(rm[2], 10));
    }
    if (pm) {
      bits.push(pm[1] + '%');
      index = Math.min(index, pm.index);
      pct = Math.round(parseFloat(pm[1]));
    }
    const tc = /\b(?:trials?|opportunities|attempts)\s*[:=]?\s*(\d+)\b[^\d%]{1,30}?\bcorrect\s*[:=]?\s*(\d+)\b/i.exec(s);
    if (pct === null && tc && parseInt(tc[1], 10) > 0) {
      bits.push(tc[2] + '/' + tc[1]);
      index = Math.min(index, tc.index);
      pct = Math.round(100 * parseInt(tc[2], 10) / parseInt(tc[1], 10));
    }
    if (pct === null && mm) {
      bits.push('mastered');
      index = Math.min(index, mm.index);
      pct = 100;
    }
    if (pct === null) return null;
    return { pct: Math.max(0, Math.min(100, pct)), text: bits.join(' · '), index: index };
  }

  function statusFor(pct) {
    if (pct >= 80) return 'great';
    if (pct >= 50) return 'growing';
    return 'practicing'; // includes 0%: there is data, so we're building toward it
  }

  // Cuts a line down to just the program name.
  function extractTitle(line) {
    let cut = line.length;
    const r = parseResult(line);
    if (r) cut = r.index;
    const nr = NOT_RUN.exec(line);
    if (nr) cut = Math.min(cut, nr.index);
    return cleanName(line.slice(0, cut));
  }

  function cleanName(t) {
    let n = String(t || '');
    n = n.replace(/^\s*\d+[.)]\s+/, '');
    n = n.replace(STATUS_PREFIX, function (m, a, b) { return b; });
    n = n.replace(/^\s*(program|skill|goal|objective|target|domain)\s*#?\d*\s*[:.)\-]\s*/i, '');
    n = n.replace(/\([^)]*\)/g, ' ');
    n = n.replace(/\s+(w\/|with|using)\s+[^,;]*$/i, function (m) { return TECH.test(m) ? '' : m; });
    n = n.replace(/[\s\-–—:|,(]+$/, '').replace(/^[\s\-–—:|,]+/, '');
    n = n.replace(/^["'\u201c\u201d\u2018\u2019]+|["'\u201c\u201d\u2018\u2019]+$/g, '');
    n = n.replace(/\s+/g, ' ').trim();
    return n;
  }

  function isNarrative(line) {
    const wc = words(line);
    if (wc >= 12) return true;
    if (wc >= 6 && /[.!?]$/.test(line.trim())) return true;
    if (wc >= 6 && NARR_MARK.test(line)) return true;
    if (wc >= 5 && hasInitials(line) && NARR_MARK.test(line)) return true;
    return false;
  }

  function isTitleCase(h) {
    return h.split(/\s+/).every(w => /^[A-Z0-9(]/.test(w) || /^(a|an|the|of|and|to|for|with|in|on|or|from|at|by|up|off|into|over|between|through|your|his|her|their|&|-)$/i.test(w));
  }

  function resultOnly(line) {
    const r = parseResult(line);
    if (!r) return null;
    const rest = line.replace(/\d+(?:\.\d+)?\s*(%|\/|out of|of)?\s*\d*/gi, ' ').replace(/[^A-Za-z ]/g, ' ').trim();
    const ws = rest ? rest.toLowerCase().split(/\s+/) : [];
    if (ws.length <= 3 && ws.every(w => RESULT_ONLY_WORDS.has(w))) return r;
    return null;
  }

  // ---------- sections ----------
  // Summaries are split by headings ("Skill Acquisition Programs", "Behavior Reduction & Maladaptive Behaviors").
  // The heading a line sits under limits what it can be: only skill sections (or no heading at all) produce
  // programs, everything under a behavior heading is a behavior, and the rest (overview, reinforcement,
  // caregiver notes) never produces a program.
  const SECTION_BEHAVIOR = /(behavio(u)?rs? (reduction|intervention|support|plan|targets?|data)|maladaptive|challenging behavio(u)?rs?|behavio(u)?rs? of concern|problem behavio(u)?rs?)/i;
  const SECTION_OTHER = /^(session (overview|notes?)|overview|antecedents?|reinforcement|prompting summary|generalization|maintenance|caregiver|parent|next steps?|plan( for next)?|participants?|environment|recommendations?|assessment)\b/i;
  const SECTION_SKILLS = /^(skill acquisition|acquisition|programs?|teaching programs?|skills?( targets?| programs?)?|targets worked on|session summary|summary)\b/i;
  // "MAINTENANCE ADAPTIVE SKILLS LESSONS": skills already mastered. Programs there are kept out of the parent note (decided by the user).
  const SECTION_MASTERED = /^(maintenance|maintained|mastered)\b.*\b(lessons?|programs?|skills?|targets?|goals?)$/i;
  const SECTION_SKILLS_EXACT = /^(objective|data)$/i;
  // "ADAPTIVE SKILLS LESSONS", "COMMUNICATION LESSONS": one heading per skill area.
  const SECTION_SKILLS_END = /\blessons?$/i;
  const SECTION_OTHER_EXACT = /^(subjective|assessment|intervention|interventions|response|brief summary|plan)$/i;

  // Returns 'behavior' | 'mastered' | 'other' | 'skills' when the line is a section heading, otherwise null.
  function headerSection(line) {
    const t = String(line).trim().replace(/\s+/g, ' ').replace(/:\s*$/, ''); // "Objective:" on its own is a heading
    if (/[.;!?]$/.test(t)) return null;       // headings don't end in punctuation
    if (/:\s*\S/.test(t) || /\d/.test(t)) return null; // "Label: value" is a field; numbers mean data
    const wc = words(t);
    if (wc < 1 || wc > 9) return null;
    if (SECTION_BEHAVIOR.test(t) || /^behaviou?rs?$/i.test(t)) return 'behavior';
    if (SECTION_MASTERED.test(t)) return 'mastered';
    if (SECTION_OTHER.test(t) || SECTION_OTHER_EXACT.test(t)) return 'other';
    if (SECTION_SKILLS.test(t) || SECTION_SKILLS_EXACT.test(t) || SECTION_SKILLS_END.test(t)) return 'skills';
    return null;
  }

  // For each line: the section it sits in ('none' before any heading), or 'header' for a heading itself.
  function sectionsOf(lines) {
    let sec = 'none';
    return lines.map(l => {
      const h = headerSection(l);
      if (h) { sec = h; return 'header'; }
      return sec;
    });
  }

  // ---------- classify one line ----------

  function classify(line) {
    const sec = headerSection(line);
    if (sec) return { kind: 'header', section: sec };

    if (META_NOISE.test(line)) return { kind: 'meta' };

    // "IN PROGRESS: Handwashing" is a program with a status. Anything after the prefix that is only a score is not.
    const sp = STATUS_PREFIX.exec(line);
    if (sp && !/^\d/.test(sp[2]) && !resultOnly(sp[2])) {
      const st = sp[1].toLowerCase();
      const rest = sp[2].trim();
      if (behaviorHit(rest)) return { kind: 'behavior' };
      if (words(rest) <= 9 && !/[.!?]$/.test(rest)) {
        const r = parseResult(rest);
        const state = STATUS_MASTERED.test(st) ? 'mastered' : /^(on hold|paused|discontinued|inactive|not started|archived)$/.test(st.replace(/\s+/g, ' ')) ? 'hold' : '';
        return { kind: 'title', title: extractTitle(rest), pct: r ? r.pct : null, resultText: r ? r.text : '',
          notRun: state === 'hold' || NOT_RUN.test(rest), behavior: false, labeled: true, state: state };
      }
    }

    const lm = /^\s*([A-Za-z][A-Za-z %\/\-\t]{0,28}?)\s*[:：]\s*(.*)$/.exec(line);
    if (lm) {
      const label = lm[1].replace(/\s+/g, ' ').trim();
      const value = lm[2].trim();
      if (GOAL_LABELS.test(label)) {
        // Only a short bare name counts as a program title. A sentence is teaching detail.
        if (words(value) <= 5 && !/[.!?]$/.test(value) && !/\d/.test(value) && !behaviorHit(value) && !TECH.test(value)) {
          return { kind: 'title', title: extractTitle(value), pct: null, resultText: '', notRun: false, behavior: false, labeled: true };
        }
        return { kind: 'technique' };
      }
      if ((META_START.test(label) && !TITLE_LABELS.test(label) && !NOT_META_LABEL.test(label)) || META_EXACT.test(label)) return { kind: 'meta' };
      if (TITLE_LABELS.test(label)) {
        const title = extractTitle(value);
        const r = parseResult(value);
        return { kind: 'title', title: title, pct: r ? r.pct : null, resultText: r ? r.text : '',
          notRun: NOT_RUN.test(value), behavior: behaviorHit(title), labeled: true };
      }
      if (DATA_LABELS.test(label)) {
        // "Data/Progress: 80% independent (16/20). The child needed a prompt on..." is a score AND a story.
        const dr = /^\s*(\d|baseline|current|today)/i.test(value) ? parseResult(value) : null;
        if (dr) {
          return { kind: 'result', pct: dr.pct, resultText: dr.text,
            alsoLeft: words(value) > 8 ? (behaviorHit(value) ? 'behavior' : 'details') : null };
        }
        if (NOT_RUN.test(value)) return { kind: 'notrunflag' };
        return { kind: behaviorHit(line) ? 'behavior' : 'narrative' };
      }
      if (RESULT_LABELS.test(label)) {
        if (NOT_RUN.test(value)) return { kind: 'notrunflag' };
        const r = parseResult(value);
        return r ? { kind: 'result', pct: r.pct, resultText: r.text } : { kind: 'other' };
      }
      if (NARR_LABELS.test(label)) {
        return { kind: behaviorHit(line) ? 'behavior' : 'narrative' };
      }
      if (TECH_LABELS.test(label)) return { kind: 'technique' };
    }

    if ((META_PLAIN.test(line) && !NOT_META_LABEL.test(line)) || META_FREE.test(line)) return { kind: 'meta' };
    if (behaviorHit(line)) return { kind: 'behavior' };

    const ro = resultOnly(line);
    if (ro) return { kind: 'result', pct: ro.pct, resultText: ro.text };

    // "Putting Away Materials: 60% independent (3/5 opportunities) with gestural prompts." is a program line even though it is long.
    const r0 = parseResult(line);
    if (r0 && r0.index <= 80) {
      const before = line.slice(0, r0.index);
      const head = extractTitle(line);
      if (head && /[A-Za-z]{3}/.test(head) && /[:\-\u2013\u2014|(,\t]\s*$/.test(before) && words(before) <= 8 && words(head) <= 7 && !/[.!?]$/.test(head) &&
          !NARR_MARK.test(head) && !hasInitials(head) && !behaviorHit(head) && !(TECH.test(head) && !SKILL.test(head)) &&
          (SKILL.test(head) || isTitleCase(head))) {
        return { kind: 'title', title: head, pct: r0.pct, resultText: r0.text, notRun: false, labeled: false, unsure: !SKILL.test(head) };
      }
    }

    if (isNarrative(line)) return { kind: 'narrative' };

    const skill = SKILL.test(line);
    const scoreAt = parseResult(line);
    const lead = scoreAt ? line.slice(0, scoreAt.index) : line; // words before the score
    if (TECH.test(lead) && !skill) return { kind: 'technique' };

    if (NOT_RUN.test(line)) {
      const head = extractTitle(line);
      if (!head || STATUS_WORDS.test(head)) return { kind: 'notrunflag' };
      return { kind: 'title', title: head, pct: null, resultText: '', notRun: true, labeled: false };
    }

    const r = parseResult(line);
    const wc = words(line);
    if (skill && wc <= 10 && !/[.!?]$/.test(line)) {
      return { kind: 'title', title: extractTitle(line), pct: r ? r.pct : null, resultText: r ? r.text : '', notRun: false, labeled: false };
    }
    if (r && wc <= 8) {
      return { kind: 'title', title: extractTitle(line), pct: r.pct, resultText: r.text, notRun: false, labeled: false, unsure: true };
    }
    return { kind: 'other' };
  }

  // ---------- read a whole summary ----------

  // One pasted line, cleaned: odd spaces, markdown emphasis and headings, bullets, table borders.
  // Rules and table separators ("-----", "|---|---|") become empty and are dropped.
  function cleanLine(s) {
    let t = String(s).replace(/[\u00a0\u2007\u202f\u200b\ufeff\f]/g, ' ').replace(/\*\*|__|`/g, '').trim();
    if (/^[\s|:+=_*#~.\-\u2013\u2014\u2022]+$/.test(t)) return '';
    t = t.replace(/^[-=*_~\u2022\s]{3,}(.*?)[-=*_~\s]{3,}$/, '$1').trim(); // "=== SKILL PROGRAMS ===", "--- page break ---"
    t = t.replace(/^#{1,6}\s*/, '').replace(/^>\s*/, '').replace(/^[-*•·▪●○◦‣■□▫➢➤]+\s*/, '');
    t = t.replace(/^[o§Ø]\s*(?:\t| {2,})\s*(?=\S)/, ''); // Word and Docs copy nested bullets as "o" and "§"
    if (/^\|.*\|$/.test(t)) t = t.slice(1, -1).trim();
    return t.replace(/ {2,}/g, ' ').replace(/ ?\t ?/g, '\t').trim();
  }

  function normalize(text) {
    return String(text || '')
      .split(/\r?\n/)
      .map(cleanLine)
      .filter(Boolean);
  }

  // Pairs classified lines into programs. classifyFn(line, i) says what each line is, so the
  // rules, a model, or hand-made labels can all drive the same assembly.
  function assemble(lines, classifyFn) {
    const items = [];
    const left = [];
    let cur = null;
    let n = 1;
    const addLeft = (reason, text, item) => {
      const row = { id: 'l' + (n++), reason: reason, text: text };
      if (item) row.item = item; // a held-back program keeps its score, so putting it back needs no re-reading
      left.push(row);
    };

    const finish = () => {
      if (!cur) return;
      const c = cur;
      cur = null;
      if (c.behavior) { addLeft('behavior', c.raw); return; }
      // A program with several targets ("Target: ..." each followed by "Progress: 80%") gets the average of its targets.
      if (c.scores && c.scores.length) {
        const avg = Math.round(c.scores.reduce((a, b) => a + b.pct, 0) / c.scores.length);
        c.pct = avg;
        c.resultText = c.scores.length > 1 ? avg + '% across ' + c.scores.length + ' targets' : c.scores[0].text;
      }
      if (c.state === 'mastered') { addLeft('mastered', c.title || c.raw); return; }
      const pct = c.pct;
      const unsure = !!c.unsure;
      if (c.notRun || pct === null) {
        addLeft('notrun', c.title + (c.notRun ? ' — not run' : ' — no data'));
        return;
      }
      if (!c.title) { addLeft('details', c.raw); return; }
      const item = {
        id: 'p' + (n++),
        name: c.title,
        result: c.resultText || (pct + '%'),
        pct: pct,
        status: statusFor(pct),
        sure: !unsure && (c.labeled || SKILL.test(c.title))
      };
      if (HELD_SKILL.test(c.title) || c.held) { addLeft('held', c.title || c.raw, item); return; }
      items.push(item);
    };

    // A short Title Case line with no punctuation, followed by teaching or data fields, is a program name
    // even when its words are new to the reader ("Putting Away Materials" then "Target: ...", "Data: 67%").
    const bareTitle = (raw, i) => {
      const line = raw.replace(/^\s*(?:program\s*)?#?\d+\s*[:.)\-]\s*/i, '');
      const colon = line.indexOf(':');
      const shape = colon === -1 || (words(line.slice(colon + 1)) <= 3 && isTitleCase(line.slice(colon + 1).trim()));
      if (!/^[A-Z]/.test(line) || /[.;!?\d%|]/.test(line) || !shape || words(line) > 7 || behaviorHit(line) || META_NOISE.test(line)) return false;
      if (!isTitleCase(line) || hasInitials(line)) return false;
      let j = i + 1;
      while (j < lines.length && META_NOISE.test(lines[j])) j++; // "Page 2" between a title and its data
      const next = j < lines.length ? classifyFn(lines[j], j) : null;
      return !!next && (next.kind === 'technique' || next.kind === 'result' || next.kind === 'notrunflag');
    };

    let section = 'none';
    lines.forEach((line, i) => {
      const hs = headerSection(line);
      if (hs) { finish(); section = hs; return; }
      let k = classifyFn(line, i);
      if (k.kind === 'other' && section !== 'other' && section !== 'behavior' && bareTitle(line, i)) {
        k = { kind: 'title', title: cleanName(line), pct: null, resultText: '', notRun: false, labeled: false, unsure: true };
      }
      if (k.kind === 'meta') return;
      // Under a behavior heading, everything is a behavior. Under overview/caregiver headings, nothing is a program.
      if (section === 'behavior') { finish(); addLeft('behavior', line); return; }
      if (BEHAVIOR_FIELD.test(line)) { if (cur) cur.behavior = true; addLeft('behavior', line); return; }
      if (section === 'other' && k.kind === 'title') { finish(); addLeft('details', line); return; }
      // Under a maintenance or mastered heading a program is still read (so its own lines stay with it), then listed as mastered.
      if (section === 'mastered' && k.kind === 'title') k = Object.assign({}, k, { state: 'mastered', notRun: false });
      switch (k.kind) {
        case 'meta':
          break;
        case 'title':
          finish();
          cur = { title: k.title, pct: k.pct, resultText: k.resultText, notRun: k.notRun, behavior: k.behavior,
            labeled: k.labeled, unsure: k.unsure, state: k.state, raw: line, targets: 0, scores: [], held: false };
          break;
        case 'result':
          if (cur && cur.targets > 0) { if (!cur.notRun) cur.scores.push({ pct: k.pct, text: k.resultText }); }
          else if (cur && cur.pct === null && !cur.notRun) { cur.pct = k.pct; cur.resultText = k.resultText; }
          else if (!cur) addLeft('details', line);
          if (k.alsoLeft) addLeft(k.alsoLeft, line);
          break;
        case 'notrunflag':
          if (!cur) addLeft('notrun', line);
          else if (!(cur.targets > 0)) cur.notRun = true; // one target with no data does not make the whole program "not run"
          break;
        case 'technique':
          if (cur) {
            if (/^targets?\s*[:\-]\s*\S/i.test(line)) cur.targets += 1;
            if (HELD_DETAIL.test(line)) cur.held = true;
          }
          addLeft('details', line);
          break;
        case 'behavior':
          finish(); // a behavior line ends the program block before it
          addLeft('behavior', line);
          break;
        case 'narrative': {
          if (cur && cur.pct === null && /(no data|not run|not targeted|not collected)/i.test(line)) cur.notRun = true;
          addLeft('details', line);
          break;
        }
        default:
          addLeft('details', line);
      }
    });
    finish();

    // Same program twice: keep the stronger result.
    const byName = new Map();
    items.forEach(it => {
      const key = it.name.toLowerCase();
      const prev = byName.get(key);
      if (!prev || it.pct > prev.pct) byName.set(key, it);
    });
    const unique = Array.from(byName.values());

    return { items: unique, left: left };
  }

  function read(text) {
    return assemble(normalize(text), classify);
  }

  // ---------- labels: the seam where a model plugs in ----------
  // A model only has to say which kind each line is. These helpers turn that label into the
  // same detail the rules produce (program name, score), so assemble() works unchanged.

  const LABELS = ['program', 'result', 'notrun', 'technique', 'narrative', 'behavior', 'meta'];

  function fromLabel(line, label) {
    switch (label) {
      case 'meta': case 'technique': case 'narrative': case 'behavior':
        return { kind: label };
      case 'result': {
        const k = classify(line);
        if (k.kind === 'result') return k;
        const r = parseResult(line);
        return r ? { kind: 'result', pct: r.pct, resultText: r.text } : { kind: 'other' };
      }
      case 'notrun': {
        const k = classify(line);
        if (k.kind === 'notrunflag' || (k.kind === 'title' && k.notRun)) return k;
        const head = extractTitle(line);
        if (!head || STATUS_WORDS.test(head)) return { kind: 'notrunflag' };
        return { kind: 'title', title: head, pct: null, resultText: '', notRun: true, labeled: false };
      }
      case 'program': {
        const k = classify(line);
        if (k.kind === 'title' && !k.notRun && !k.behavior) return k;
        const r = parseResult(line);
        const title = extractTitle(line);
        return { kind: 'title', title: title, pct: r ? r.pct : null, resultText: r ? r.text : '', notRun: false,
          labeled: false, unsure: !SKILL.test(title) };
      }
      default:
        return { kind: 'other' };
    }
  }

  // What the rules say about every line of a summary, including what its section implies
  // (headings are structure, everything under a behavior heading is a behavior).
  function rulesLabels(lines) {
    const secs = sectionsOf(lines);
    return lines.map((l, i) => {
      if (secs[i] === 'header') return 'meta';
      const lab = labelOf(classify(l));
      return secs[i] === 'behavior' && lab !== 'meta' ? 'behavior' : lab;
    });
  }

  function labelOf(k) {
    switch (k.kind) {
      case 'title': return k.behavior ? 'behavior' : (k.notRun ? 'notrun' : 'program');
      case 'notrunflag': return 'notrun';
      case 'header': return 'meta';
      case 'other': return 'narrative';
      default: return k.kind;
    }
  }

  // Surface facts about one line. The trained classifier uses these as inputs, so it can learn
  // when to trust the rules and when not to.
  function features(line) {
    const lm = /^\s*([A-Za-z][A-Za-z %\/\-\t]{0,28}?)\s*[:：]\s*(.*)$/.exec(line);
    const r = parseResult(line);
    return {
      words: words(line),
      label: lm ? lm[1].replace(/\s+/g, ' ').trim().toLowerCase() : '',
      behavior: behaviorHit(line),
      notRun: NOT_RUN.test(line),
      tech: TECH.test(line),
      skill: SKILL.test(line),
      narrMark: NARR_MARK.test(line),
      hasResult: !!r,
      resultOnly: !!resultOnly(line),
      pct: r ? r.pct : -1,
      initials: hasInitials(line),
      endsPunct: /[.!?]$/.test(line.trim()),
      hasDigit: /\d/.test(line)
    };
  }

  // Turns a kept-out line back into a program the user chose to put back.
  function itemFromLine(line, id) {
    const name = extractTitle(line) || cleanName(line);
    return { id: id, name: name, result: '', pct: null, status: 'growing', sure: false };
  }

  return {
    read: read,
    normalize: normalize,
    classify: classify,
    assemble: assemble,
    fromLabel: fromLabel,
    labelOf: labelOf,
    rulesLabels: rulesLabels,
    features: features,
    LABELS: LABELS,
    itemFromLine: itemFromLine,
    isBehavior: behaviorHit,
    headerSection: headerSection,
    sectionsOf: sectionsOf,
    cleanName: cleanName,
    statusFor: statusFor
  };
});
