/*
 * Writer: builds the parent-facing note from what was logged.
 * Template based, no AI, no network. "Reword" just rotates between phrasings (seed).
 * Pure functions, no DOM, runs in node too.
 *
 * Parent-note rules (also in README):
 *   in:  what we worked on, what went well, bathroom, meals, quick notes
 *   out: behaviors, raw scores, programs not run, names or initials
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./reader.js'));
  else root.Writer = factory(root.Reader);
})(typeof self !== 'undefined' ? self : this, function (Reader) {
  'use strict';

  function join(a) {
    if (a.length === 0) return '';
    if (a.length === 1) return a[0];
    // "requesting, answering questions, and play and turn-taking": comma before the last item when a name has its own "and"
    const oxford = a.length > 2 && a.some(x => / and /.test(x));
    return a.slice(0, -1).join(', ') + (oxford ? ', and ' : ' and ') + a[a.length - 1];
  }

  // Therapist jargon and shorthand, in the words a parent would use.
  const PLAIN = [
    [/^(mand|manding|mands)\b/i, 'requesting'],
    [/^(tact|tacting|tacts)\b/i, 'labeling'],
    [/^(intraverbals?|iv)\b/i, 'answering questions'],
    [/^(echoic|vocal imit\w*|verbal imit\w*)\b/i, 'repeating words and sounds'],
    [/^(listener responding|lr|follow dir\w*)\b/i, 'following directions'],
    [/^receptive\s+(instructions?|directions?|commands?)\b/i, 'following directions'],
    [/^(mts|matching to sample)\b/i, 'matching'],
    [/^(imit|gross motor imit\w*|motor imit\w*)\b/i, 'imitation'],
    [/^(rid|rec id)\b/i, 'identifying objects'],
    [/^fct\b/i, 'asking for help'],
    [/^ja\b/i, 'joint attention'],
    [/^wait\b/i, 'waiting'],
    [/^greet\b/i, 'greetings'],
    [/^name resp\w*/i, 'responding to name'],
    [/^responds? to (?:his |her |their |the |a )?name\b/i, 'responding to name'],
    [/^hand ?wash\w*/i, 'hand washing'],
    [/^artic\w*/i, 'speech sounds'],
    [/^trans\b/i, 'transitions']
  ];

  // Some software writes programs as sentences ("Tolerates sitting at the table", "Follows 2-step directions").
  // In "We worked on ..." they read right as -ing words.
  const GERUND = { responds: 'responding', tolerates: 'tolerating', follows: 'following', requests: 'requesting', identifies: 'identifying',
    imitates: 'imitating', labels: 'labeling', uses: 'using', waits: 'waiting', transitions: 'transitioning', asks: 'asking', plays: 'playing',
    completes: 'completing', sits: 'sitting', washes: 'washing', greets: 'greeting', matches: 'matching', sorts: 'sorting', shares: 'sharing',
    walks: 'walking', stays: 'staying', takes: 'taking', accepts: 'accepting', initiates: 'initiating', maintains: 'maintaining',
    attends: 'attending', answers: 'answering', names: 'naming', points: 'pointing', looks: 'looking', copies: 'copying', draws: 'drawing',
    writes: 'writing', reads: 'reading', counts: 'counting', gives: 'giving', joins: 'joining', engages: 'engaging', cleans: 'cleaning',
    helps: 'helping', listens: 'listening', participates: 'participating', cooperates: 'cooperating', demonstrates: 'demonstrating',
    brushes: 'brushing', dresses: 'dressing', eats: 'eating', drinks: 'drinking', chooses: 'choosing', says: 'saying', touches: 'touching' };

  // Programs written as an instruction ("Match Non-Identical Pictures") read right as -ing words too. Only used when more words follow.
  const BASE_VERB = { match: 'matching', sort: 'sorting', imitate: 'imitating', identify: 'identifying', request: 'requesting', follow: 'following',
    complete: 'completing', greet: 'greeting', tolerate: 'tolerating', accept: 'accepting', trace: 'tracing', cut: 'cutting', draw: 'drawing',
    count: 'counting', point: 'pointing', share: 'sharing', answer: 'answering', put: 'putting', wash: 'washing', brush: 'brushing',
    stack: 'stacking', copy: 'copying', ask: 'asking', use: 'using', take: 'taking', join: 'joining', walk: 'walking', sit: 'sitting',
    stay: 'staying', clean: 'cleaning', help: 'helping', listen: 'listening', wait: 'waiting', pour: 'pouring', fold: 'folding', zip: 'zipping' };

  // Program names in the words a parent would use:
  //   "Manding (Requesting) for Preferred Items" -> "requesting", "Intraverbal Fill-Ins" -> "answering questions",
  //   "Receptive ID: common objects" -> "identifying common objects", "Functional Play & Turn-Taking" -> "play and turn-taking"
  function friendly(name) {
    let n = Reader.cleanName(name);
    for (let i = 0; i < PLAIN.length; i++) if (PLAIN[i][0].test(n)) return PLAIN[i][1];
    const rec = /^receptive\s+(?:id|identification|labels?)\b\s*[:\-]?\s*(.*)$/i.exec(n) || /^receptive\s*[:\-]\s*(.+)$/i.exec(n);
    if (rec) { const what = rec[1].replace(/^(of|for|the)\s+/i, '').toLowerCase(); return what ? 'identifying ' + what : 'identifying objects'; }
    n = n.replace(/\s+(chain|protocol|drill|task analysis)$/i, '');
    n = n.replace(/^([A-Za-z]+)\b/, function (w) { return GERUND[w.toLowerCase()] || w; });
    if (/^[A-Za-z]+\s+\S/.test(n)) n = n.replace(/^([A-Za-z]+)\b/, function (w) { return BASE_VERB[w.toLowerCase()] || w; });
    n = n.replace(/\s+in\s+discrimination$/i, '');
    n = n.replace(/^functional\s+/i, '').replace(/\s*&\s*/g, ' and ');
    n = n.replace(/\b([A-Za-z]{3,}s)\s*\/\s*([A-Za-z]{3,}s)\b/g, '$1 and $2'); // "Activities/Actions" -> "activities and actions"
    n = n.replace(/\s*\/\s*/g, '/');
    // "Self-Care: Washing Hands" becomes "self-care (washing hands)", but the colon in "1:1" is not a label.
    let c = -1;
    for (let i = 0; i < n.length; i++) if (n[i] === ':' && !(/\d/.test(n[i - 1] || '') && /\d/.test(n[i + 1] || ''))) { c = i; break; }
    if (c > 0) n = n.slice(0, c).trim() + ' (' + n.slice(c + 1).trim() + ')';
    return n.split(' ').map(w => (w.length > 1 && w === w.toUpperCase() && /[A-Z]/.test(w)) ? w : w.toLowerCase()).join(' ');
  }

  function noteText(e) {
    return [e.fav, e.win, e.text].filter(Boolean).join(' ');
  }

  // Quick notes that mention behaviors are held back unless the user put them back.
  function withheld(entries) {
    return entries.filter(e => e.kind === 'note' && !e.force && Reader.isBehavior(noteText(e)));
  }

  function build(s) {
    const seed = s.seed || 0;
    const pick = (arr) => arr[seed % arr.length];
    const nm = (s.name || '').trim();
    const N = nm || 'Your child';
    const n = nm || 'your child';
    const subj = { he: 'he', she: 'she', they: 'they' }[s.pronoun] || 'they';
    const Subj = subj.charAt(0).toUpperCase() + subj.slice(1);
    const short = s.length === 'short';
    const cap = short ? 3 : 5;

    const inc = (s.items || []).filter(p => p.status !== 'skip');
    const names = (status) => {
      const seen = {};
      const out = [];
      inc.filter(p => p.status === status).forEach(p => {
        const f = friendly(p.name);
        if (f && !seen[f]) { seen[f] = 1; out.push(f); }
      });
      return out;
    };
    const G = names('great');
    const R = names('growing');
    const P = names('practicing');
    const all = G.concat(R, P);

    const entries = s.entries || [];
    const bath = entries.filter(e => e.kind === 'bathroom').sort((a, b) => a.mins - b.mins);
    const meals = entries.filter(e => e.kind === 'meal').sort((a, b) => a.mins - b.mins);
    const notes = entries.filter(e => e.kind === 'note' && (e.force || !Reader.isBehavior(noteText(e))));

    if (!all.length && !bath.length && !meals.length && !notes.length) return '';

    let opener;
    if (!all.length) {
      opener = 'Here’s a quick update from today’s session with ' + n + '.';
    } else if (G.length) {
      opener = pick([
        N + ' had a great session today!',
        'We had a fun, productive session with ' + n + ' today!',
        'Today’s session with ' + n + ' went really well!'
      ]);
    } else {
      opener = pick([
        N + ' worked hard today!',
        'We had a productive session with ' + n + ' today.'
      ]);
    }

    const parts = [opener];
    if (all.length) {
      if (short) {
        if (G.length) parts.push(Subj + ' did especially well with ' + join(G.slice(0, cap)) + '.');
        else parts.push('We worked on ' + join(all.slice(0, cap)) + '.');
      } else {
        if (!G.length && !R.length) {
          // everything is still being practiced: say it once instead of listing the same programs twice
          parts.push('We worked on ' + join(P.slice(0, 6)) + ' and will keep building these skills together.');
        } else {
          parts.push('We worked on ' + join(all.slice(0, 6)) + '.');
        }
        if (G.length) parts.push(Subj + ' did especially well with ' + join(G.slice(0, cap)) + '.');
        if (R.length) parts.push((G.length ? 'And ' + subj : Subj) + ' made nice progress with ' + join(R.slice(0, cap)) + '.');
        if (P.length && (G.length || R.length)) {
          parts.push(pick([
            'We’re still building toward ' + join(P.slice(0, cap)) + ' and will keep working on it.',
            'We’re building toward ' + join(P.slice(0, cap)) + ' and will keep practicing.'
          ]));
        }
      }
    }

    const lines = [];

    bath.forEach(e => {
      const c = [];
      if (e.t === 'went') c.push('sat on the toilet and went');
      else if (e.t === 'tried') c.push('sat on the toilet');
      else if (e.t === 'nosit') c.push('practiced the toilet routine');
      c.push(e.q === 'some' || e.q === 'lots' ? 'followed the steps with a few reminders' : 'followed all the steps');
      let tail = '';
      if (e.h === 'self') c.push('washed hands independently');
      else if (e.h === 'prompt') c.push('washed hands with a reminder');
      else if (e.h === 'no' || e.h === 'skip') tail = ' We’ll keep practicing handwashing.';
      lines.push('Bathroom (' + fmtTime(e.mins) + '): ' + join(c) + '.' + tail);
    });

    const mealName = { breakfast: 'Breakfast', lunch: 'Lunch', snack: 'Snack' };
    const amt = (f) => {
      const x = f.name.toLowerCase();
      if (f.amt === 'all') return 'finished the ' + x;
      if (f.amt === 'most') return 'ate most of the ' + x;
      if (f.amt === 'some') return 'had some of the ' + x;
      if (f.amt === 'bit') return 'tried a few bites of the ' + x;
      return 'had ' + x;
    };
    meals.forEach(e => {
      const label = mealName[e.mt] || 'Meal';
      const what = e.foods.length ? join(e.foods.map(amt)) : 'had ' + label.toLowerCase();
      lines.push(label + ' (' + fmtTime(e.mins) + '): ' + what + '.');
    });

    // Quick notes: only the latest favorite (the top one), every "something new", then free text.
    const favs = notes.map(e => (e.fav || '').trim()).filter(Boolean);
    if (favs.length) {
      const f = favs[favs.length - 1];
      lines.push(pick([
        Subj + ' had so much fun with ' + f + '.',
        Subj + ' especially loved ' + f + ' today.',
        Subj + ' had a blast with ' + f + '.'
      ]));
    }
    const wins = [];
    notes.forEach(e => { const w = (e.win || '').trim(); if (w) wins.push(w); });
    if (wins.length) lines.push('Something new today: ' + join(wins) + '.');
    notes.forEach(e => {
      const t = (e.text || '').trim();
      if (t) lines.push(/[.!?]$/.test(t) ? t : t + '.');
    });

    const blocks = [parts.join(' ')];
    if (lines.length) blocks.push(lines.join('\n'));
    if (!short) {
      blocks.push(pick([
        'Thank you for all your support. See you next time!',
        'Looking forward to our next session!',
        'It was a joy working with ' + n + ' today!'
      ]));
    }
    return blocks.join('\n\n');
  }

  function fmtTime(m) {
    m = ((m % 1440) + 1440) % 1440;
    const h24 = Math.floor(m / 60);
    const mm = m % 60;
    const ap = h24 >= 12 ? 'PM' : 'AM';
    const h = h24 % 12 === 0 ? 12 : h24 % 12;
    return h + ':' + (mm < 10 ? '0' : '') + mm + ' ' + ap;
  }

  return { build: build, withheld: withheld, friendly: friendly, fmtTime: fmtTime, join: join };
});
