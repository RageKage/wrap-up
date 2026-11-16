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

  // "Reword" adds 1 to the seed. Each part of the note has its own list of phrasings, and each part steps through its list at its own
  // pace (a stride that shares no factor with the list's length), so every click changes every part, every phrasing comes round, and the
  // same combination takes a long time to come back. Seed 0 is the first phrasing everywhere. No AI and no network: just written options.
  const STRIDES = [1, 2, 3, 5, 7, 11, 13, 17];
  function gcd(a, b) { return b ? gcd(b, a % b) : a; }
  function strideFor(key, len) {
    if (len < 2) return 1;
    let h = 0;
    for (let i = 0; i < key.length; i++) h = (h * 31 + key.charCodeAt(i)) >>> 0;
    for (let i = 0; i < STRIDES.length; i++) {
      const st = STRIDES[(h + i) % STRIDES.length];
      if (gcd(st, len) === 1) return st;
    }
    return 1;
  }
  const up = (t) => t.charAt(0).toUpperCase() + t.slice(1);

  function build(s) {
    const seed = Math.max(0, Math.floor(s.seed || 0));
    const pick = (key, arr) => arr[(seed * strideFor(key, arr.length)) % arr.length];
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

    // ----- opening line -----
    let opener;
    if (!all.length) {
      opener = pick('open-none', [
        'Here’s a quick update from today’s session with ' + n + '.',
        'Just a quick update from today’s session with ' + n + '.',
        'A quick look at how today went with ' + n + '.',
        'Here’s how today’s session with ' + n + ' went.',
        'A short update from today’s session with ' + n + '.',
        'Sharing a quick update from today with ' + n + '.'
      ]);
    } else if (G.length) {
      opener = pick('open-great', [
        N + ' had a great session today!',
        'We had a fun, productive session with ' + n + ' today!',
        'Today’s session with ' + n + ' went really well!',
        N + ' had a wonderful session today!',
        'What a great session we had with ' + n + ' today!',
        'We had such a good session with ' + n + ' today!',
        'Today’s session with ' + n + ' was a great one!',
        N + ' did a wonderful job today!',
        'We had a really positive session with ' + n + ' today!',
        'It was a really strong session with ' + n + ' today!',
        N + ' had a terrific session today!',
        'Today was a good day with ' + n + '!',
        'We had a great time working with ' + n + ' today!'
      ]);
    } else {
      opener = pick('open-ok', [
        N + ' worked hard today!',
        'We had a productive session with ' + n + ' today.',
        N + ' put in great effort today!',
        'We had a solid session with ' + n + ' today.',
        N + ' kept working hard today!',
        'We spent today’s session building skills with ' + n + '.',
        'It was a busy, productive session with ' + n + ' today.',
        'Today’s session with ' + n + ' was full of good practice.',
        'We had a steady session with ' + n + ' today.'
      ]);
    }
    // do not start two sentences in a row with "Today"
    const noTodayTwice = (arr) => (/^Today/.test(opener) ? arr.filter(x => !/^Today/.test(x)) : arr);

    // ----- what we worked on, what went well, progress, still building -----
    const workedOn = (L) => pick('worked', noTodayTwice([
      'We worked on ' + L + '.',
      'Today we focused on ' + L + '.',
      'We spent time on ' + L + ' today.',
      'Our focus today was ' + L + '.',
      'We practiced ' + L + ' today.',
      'Today’s work centered on ' + L + '.',
      'Today we worked on ' + L + '.',
      'We spent today’s session on ' + L + '.'
    ]));
    const buildingOnly = (L) => pick('only', noTodayTwice([
      'We worked on ' + L + ' and will keep building these skills together.',
      'Today we focused on ' + L + ', and we’ll keep building these skills together.',
      'We spent time on ' + L + ' today and will keep building on these skills together.',
      'We practiced ' + L + ' today and will keep building these skills together.',
      'Our focus today was ' + L + ', and we’ll keep working on these together.',
      'We worked on ' + L + ' today. These skills are still growing, and we’ll keep practicing together.',
      'Today we spent time on ' + L + ', and we’ll keep at it together.'
    ]));
    const wellWith = (L) => pick('well', [
      Subj + ' did especially well with ' + L + '.',
      Subj + ' did a great job with ' + L + '.',
      up(L) + ' went especially well for ' + n + '.',
      'Our strongest work today was on ' + L + '.',
      Subj + ' did really well with ' + L + '.',
      'We saw some really strong work with ' + L + '.',
      Subj + ' handled ' + L + ' really well.',
      Subj + ' showed great skill with ' + L + '.',
      Subj + ' stood out with ' + L + '.',
      up(L) + ' really clicked today.',
      Subj + ' really shone with ' + L + '.',
      'We were really happy with how ' + L + ' went.'
    ]);
    const progressWith = (L) => {
      const who = G.length ? pick('and', ['And ' + subj, 'Also, ' + subj, 'On top of that, ' + subj, 'Along the way, ' + subj]) : Subj;
      return who + ' ' + pick('progress', [
        'made nice progress with ' + L + '.',
        'made steady progress with ' + L + '.',
        'took good steps forward with ' + L + '.',
        'showed real growth with ' + L + '.',
        'made good progress on ' + L + '.',
        'put in good work on ' + L + '.',
        'kept building on ' + L + '.',
        'got stronger at ' + L + '.',
        'moved forward with ' + L + '.'
      ]);
    };
    const buildingToward = (L) => pick('toward', [
      'We’re still building toward ' + L + ' and will keep working on it.',
      'We’re building toward ' + L + ' and will keep practicing.',
      'We’re still working toward ' + L + ' and will keep at it.',
      'We’ll keep practicing ' + L + ', since those skills are still growing.',
      'We’re continuing to build toward ' + L + ' and will keep practicing together.',
      'There’s more practice ahead with ' + L + ', and we’ll keep at it.',
      up(L) + ' will stay a focus as we keep building these skills.',
      'We’ll keep building toward ' + L + ' over the coming sessions.',
      'Next up, we’ll keep practicing ' + L + ' together.'
    ]);

    const parts = [opener];
    if (all.length) {
      if (short) {
        if (G.length) parts.push(wellWith(join(G.slice(0, cap))));
        else parts.push(workedOn(join(all.slice(0, cap))));
      } else {
        if (!G.length && !R.length) {
          // everything is still being practiced: say it once instead of listing the same programs twice
          parts.push(buildingOnly(join(P.slice(0, 6))));
        } else {
          parts.push(workedOn(join(all.slice(0, 6))));
        }
        if (G.length) parts.push(wellWith(join(G.slice(0, cap))));
        if (R.length) parts.push(progressWith(join(R.slice(0, cap))));
        if (P.length && (G.length || R.length)) parts.push(buildingToward(join(P.slice(0, cap))));
      }
    }

    const lines = [];

    // ----- bathroom -----
    bath.forEach((e, bi) => {
      const k = (x) => 'bath-' + x + bi;
      const c = [];
      if (e.t === 'went') c.push(pick(k('went'), ['sat on the toilet and went', 'used the toilet', 'went on the toilet']));
      else if (e.t === 'tried') c.push(pick(k('tried'), ['sat on the toilet', 'tried sitting on the toilet', 'sat on the toilet to try']));
      else if (e.t === 'nosit') c.push(pick(k('nosit'), ['practiced the toilet routine', 'worked on the toilet routine']));
      c.push(e.q === 'some' || e.q === 'lots'
        ? pick(k('rem'), ['followed the steps with a few reminders', 'needed a few reminders for the steps', 'followed the steps with some reminders'])
        : pick(k('steps'), ['followed all the steps', 'followed every step', 'completed all the steps']));
      let tail = '';
      if (e.h === 'self') c.push(pick(k('self'), ['washed hands independently', 'washed up independently', 'handled the handwashing independently']));
      else if (e.h === 'prompt') c.push(pick(k('prompt'), ['washed hands with a reminder', 'washed hands with a little reminder', 'washed hands after a reminder']));
      else if (e.h === 'no' || e.h === 'skip') tail = ' ' + pick(k('tail'), ['We’ll keep practicing handwashing.', 'We’ll keep working on handwashing.', 'Handwashing is something we’ll keep practicing.']);
      const T = fmtTime(e.mins);
      const lead = pick(k('lead'), ['Bathroom (' + T + '): ', 'Bathroom break (' + T + '): ', 'Bathroom trip (' + T + '): ']);
      lines.push(lead + join(c) + '.' + tail);
    });

    // ----- meals -----
    const mealName = { breakfast: 'Breakfast', lunch: 'Lunch', snack: 'Snack' };
    const amt = (f, k) => {
      const x = f.name.toLowerCase();
      if (f.amt === 'all') return pick(k, ['finished the ' + x, 'ate all of the ' + x, 'finished all of the ' + x]);
      if (f.amt === 'most') return pick(k, ['ate most of the ' + x, 'had most of the ' + x, 'finished most of the ' + x]);
      if (f.amt === 'some') return pick(k, ['had some of the ' + x, 'ate some of the ' + x]);
      if (f.amt === 'bit') return pick(k, ['tried a few bites of the ' + x, 'had a few bites of the ' + x, 'tasted a few bites of the ' + x]);
      return pick(k, ['had ' + x, 'ate ' + x]);
    };
    meals.forEach((e, mi) => {
      const label = mealName[e.mt] || 'Meal';
      const T = fmtTime(e.mins);
      const what = e.foods.length ? join(e.foods.map((f, fi) => amt(f, 'food-' + mi + '-' + fi))) : 'had ' + label.toLowerCase();
      const lead = pick('meal-lead' + mi, [label + ' (' + T + '): ', label + ' at ' + T + ': ', label + ' time (' + T + '): ']);
      lines.push(lead + what + '.');
    });

    // ----- quick notes: only the latest favorite (the top one), every "something new", then free text -----
    const favs = notes.map(e => (e.fav || '').trim()).filter(Boolean);
    if (favs.length) {
      const f = favs[favs.length - 1];
      lines.push(pick('fav', [
        Subj + ' had so much fun with ' + f + '.',
        Subj + ' especially loved ' + f + ' today.',
        Subj + ' had a blast with ' + f + '.',
        Subj + ' really enjoyed ' + f + '.',
        Subj + ' lit up with ' + f + '.',
        Subj + ' couldn’t get enough of ' + f + '.',
        Subj + ' had a great time with ' + f + '.',
        'A favorite today was ' + f + '.',
        Subj + ' loved ' + f + ' today.',
        up(f) + ' made today extra fun.'
      ]));
    }
    const wins = [];
    notes.forEach(e => { const w = (e.win || '').trim(); if (w) wins.push(w); });
    if (wins.length) {
      lines.push(pick('win', ['Something new today: ', 'A new thing today: ', 'New today: ', 'Also new today: ', 'One new thing today: ']) + join(wins) + '.');
    }
    notes.forEach(e => {
      const t = (e.text || '').trim();
      if (t) lines.push(/[.!?]$/.test(t) ? t : t + '.');
    });

    const blocks = [parts.join(' ')];
    if (lines.length) blocks.push(lines.join('\n'));
    if (!short) {
      blocks.push(pick('close', [
        'Thank you for all your support. See you next time!',
        'Looking forward to our next session!',
        'It was a joy working with ' + n + ' today!',
        'Thanks so much for your support. See you next time!',
        'We’re looking forward to seeing ' + n + ' at the next session!',
        'Thank you for partnering with us. See you soon!',
        'It’s a pleasure working with ' + n + '. See you next time!',
        'Thanks again for everything you do. Can’t wait for next time!',
        'Have a great rest of your day!',
        'Thank you for being such a big part of ' + n + '’s progress. See you next time!',
        'Thank you, as always, for your support!',
        'See you next time, and thank you for all you do!'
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
