/*
 * Writer: builds the parent-facing note from what was logged.
 * Template based, no AI, no network. "Reword" just rotates between phrasings (seed).
 * Pure functions, no DOM, runs in node too.
 *
 * Parent-note rules (also in README):
 *   in:  what went well, what they enjoyed, bathroom times, meals, your own words. Written the way a person writes a text.
 *   out: behaviors, raw scores, programs not run, names or initials, and no stock closing lines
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

  // ---------- quick-log entries ----------
  // Highlights ("fun") hold the activities they enjoyed, something new, and free text. Older sessions stored a "note" with one favorite.
  const funActs = (e) => (e.acts && e.acts.length ? e.acts : (e.fav ? [e.fav] : []));
  const isFun = (e) => e.kind === 'fun' || e.kind === 'note';

  function noteText(e) {
    return funActs(e).concat([e.win, e.text]).filter(Boolean).join(' ');
  }

  // Highlights that mention a behavior are held back unless the user put them back.
  function withheld(entries) {
    return entries.filter(e => isFun(e) && !e.force && Reader.isBehavior(noteText(e)));
  }

  // ---------- phrasing ----------
  // "Reword" adds 1 to the seed. Each part of the note has its own short list of phrasings and steps through it at its own pace
  // (a stride that shares no factor with the list's length), so every click changes the note and combinations take a long time to repeat.
  // Seed 0 is the first phrasing everywhere. No AI and no network.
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
  const low = (t) => t.charAt(0).toLowerCase() + t.slice(1);

  const PRON = {
    he: { S: 'He', s: 'he', o: 'him', p: 'his', P: 'His', be: 'he’s' },
    she: { S: 'She', s: 'she', o: 'her', p: 'her', P: 'Her', be: 'she’s' },
    they: { S: 'They', s: 'they', o: 'them', p: 'their', P: 'Their', be: 'they’re' }
  };

  // Things kids enjoy, as the Highlight sheet shows them and as the note says them.
  const ACTIVITIES = [
    ['Play-Doh', 'playing with Play-Doh'], ['Swings', 'the swings'], ['Tickles', 'tickles'], ['Pickups', 'pickups'],
    ['Puzzles', 'doing puzzles'], ['Bubbles', 'bubbles'], ['Trampoline', 'the trampoline'], ['Blocks', 'building with blocks'],
    ['Books', 'reading books'], ['Music', 'music and singing'], ['Cars', 'playing with cars'], ['Coloring', 'coloring'],
    ['Chase', 'playing chase'], ['Slime', 'playing with slime'], ['Sensory bin', 'the sensory bin'], ['Outside', 'playing outside'],
    ['Ball', 'playing ball'], ['Slide', 'the slide'], ['Dancing', 'dancing'], ['Pretend play', 'pretend play'],
    ['Legos', 'building with Legos'], ['Painting', 'painting']
  ];
  // A typed activity keeps its capitals ("Elsa doll") unless it starts with an everyday word ("New toy car" -> "new toy car").
  const COMMON_START = /^(the|a|an|new|big|little|his|her|their|playing|building|doing|reading|coloring|drawing|painting|jumping|swinging|dancing|singing|water|sand|toy|toys|ball|balls|blocks|cars|trains|dolls|music|game|games|outside|bubbles|puzzles|books|stickers|tag|hide|stuffed|magnet|magnets|play)\b/i;
  function actPhrase(a) {
    const t = String(a || '').trim();
    const hit = ACTIVITIES.find(x => x[0].toLowerCase() === t.toLowerCase());
    if (hit) return hit[1];
    const s = COMMON_START.test(t) ? low(t) : t;
    // "new dinosaur toy" -> "the new dinosaur toy"
    return /^(new|big|little|favorite|other|toy)\b/i.test(s) ? 'the ' + s : s;
  }
  // "Something new" written as an action ("gave a high five") becomes "He gave a high five!".
  const VERB_START = /^(gave|did|said|told|tried|used|made|ate|drank|went|took|played|built|drew|wrote|sang|rode|climbed|jumped|found|got|put|asked|shared|waited|followed|answered|named|pointed|counted|read|walked|sat|stayed|helped|cleaned|washed|zipped|poured|cut|traced|matched|sorted|labeled|requested|imitated|completed|finished|learned|tolerated|accepted|initiated|joined|greeted|hugged|smiled|laughed|danced|showed|brought|picked|blew|kicked|caught)\b|^[a-z]+ed\b/i;

  // Note times read like a text message: "10:15", "around 12".
  function clock(m) {
    m = ((m % 1440) + 1440) % 1440;
    const h = Math.floor(m / 60) % 12 || 12;
    const mm = m % 60;
    return h + ':' + (mm < 10 ? '0' : '') + mm;
  }
  function around(m) {
    m = ((m % 1440) + 1440) % 1440;
    return 'around ' + (m % 60 === 0 ? String(Math.floor(m / 60) % 12 || 12) : clock(m));
  }

  function build(s) {
    const seed = Math.max(0, Math.floor(Number(s.seed) || 0));
    const pick = (key, arr) => arr[(seed * strideFor(key, arr.length)) % arr.length];
    const pr = PRON[s.pronoun] || PRON.they;
    const nm = (s.name || '').trim();
    const Who = nm || pr.S;
    const short = s.length === 'short';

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
    const progs = G.length + R.length + P.length;

    const entries = (s.entries || []).slice().sort((a, b) => a.mins - b.mins);
    const bath = entries.filter(e => e.kind === 'bathroom');
    const meals = entries.filter(e => e.kind === 'meal');
    const fun = entries.filter(e => isFun(e) && (e.force || !Reader.isBehavior(noteText(e))));

    if (!progs && !bath.length && !meals.length && !fun.length) return '';

    const acts = [];
    fun.forEach(e => funActs(e).forEach(a => {
      const t = String(a || '').trim();
      if (t && !acts.some(x => x.toLowerCase() === t.toLowerCase())) acts.push(t);
    }));
    const wins = fun.map(e => String(e.win || '').trim().replace(/[.!]+$/, '')).filter(Boolean);
    const texts = fun.map(e => String(e.text || '').trim()).filter(Boolean);

    // ----- 1. how it went: what went well first, never a list of everything twice -----
    // Openers: with a name, the name leads; without one, most openers need no subject at all ("Great session today!").
    const p1 = [];
    let opener;
    if (G.length) {
      opener = pick('open-great', nm ? [
        nm + ' had a great session today!', nm + ' had a really good day today!', nm + ' did awesome today!',
        'Great session with ' + nm + ' today!', nm + ' had such a good session today!', 'What a great day with ' + nm + '!',
        nm + ' had a fun, busy session today!'
      ] : [
        'Great session today!', 'Such a good day today!', pr.S + ' had a great session today!', 'Really good session today!',
        pr.S + ' did awesome today!', 'What a great day!', pr.S + ' had a fun, busy session today!'
      ]);
    } else if (progs) {
      opener = pick('open-ok', nm ? [
        nm + ' worked hard today!', nm + ' had a good session today.', nm + ' put in a lot of effort today!',
        'Good session with ' + nm + ' today.', nm + ' kept at it today!'
      ] : [
        'Good session today.', pr.S + ' worked hard today!', 'Solid session today.', pr.S + ' put in a lot of effort today!', 'Good work today!'
      ]);
    } else if (acts.length || wins.length) {
      opener = pick('open-fun', nm ? [
        nm + ' had a fun day today!', 'Fun session with ' + nm + ' today!', nm + ' had a good day today!', 'Good day with ' + nm + ' today!'
      ] : [
        'Fun session today!', 'Good day today!', pr.S + ' had a fun day today!', pr.S + ' had a good day today!'
      ]);
    } else {
      opener = pick('open-none', ['Here’s how today went.', 'Quick update from today.', 'A quick update from today.']);
    }
    p1.push(opener);
    // never say the same praise word twice in a row ("did awesome today! He did awesome with...")
    const fresh = (arr) => { const f = arr.filter(x => !['awesome', 'great', 'amazing'].some(w => opener.toLowerCase().includes(w) && x.toLowerCase().includes(w))); return f.length ? f : arr; };

    // every program the therapist kept is named in a standard note; a short note names the first few
    const Lg = join(G.slice(0, short ? 3 : 6));
    const Lr = join(R.slice(0, short ? 2 : 5));
    const Lp = join(P.slice(0, short ? 2 : 5));
    // List sizes are chosen to share no factor (opener 7, great 6, progress 5, practicing 4, enjoyed 9), so the whole note
    // takes over a thousand Reword clicks to come round again. Keep that in mind when adding a phrasing.
    const greatC = () => pick('great', fresh([
      pr.S + ' did awesome with ' + Lg,
      pr.S + ' did really well with ' + Lg,
      pr.S + ' did great with ' + Lg,
      pr.S + ' did an amazing job with ' + Lg,
      pr.S + ' did a great job with ' + Lg,
      pr.S + ' really shined with ' + Lg
    ]));
    const growC = () => pick('grow', [
      pr.be + ' getting better at ' + Lr,
      pr.be + ' making good progress with ' + Lr,
      pr.be + ' improving with ' + Lr,
      pr.s + ' made good progress with ' + Lr,
      pr.s + ' showed real progress with ' + Lr
    ]);
    if (G.length && R.length && !short) {
      p1.push(pick('gr', [greatC() + ', and ' + growC() + '.', greatC() + '. ' + up(growC()) + '.']));
    } else if (G.length) {
      p1.push(greatC() + '.');
    } else if (R.length) {
      p1.push(up(growC()) + '.');
    } else if (P.length) {
      p1.push(pick('allprac', [
        'We worked on ' + Lp + ' and will keep practicing.',
        'We practiced ' + Lp + ' today.',
        'We spent time on ' + Lp + ' today.',
        'Today we worked on ' + Lp + '.'
      ]));
    }
    if (!short && P.length && (G.length || R.length)) {
      p1.push(pick('prac', [
        'We’re still practicing ' + Lp + '.',
        'We’re still working on ' + Lp + '.',
        'We’ll keep working on ' + Lp + '.',
        'We’ll keep practicing ' + Lp + ' together.'
      ]));
    }
    // a heading with nothing after it is not a note
    const paras = [];
    if (progs) paras.push(p1.join(' '));

    // ----- 2. what they enjoyed, and anything new -----
    const p2 = [];
    if (acts.length) {
      const list = acts.slice(0, short ? 2 : 4);
      const A = join(list.map(actPhrase));
      p2.push(pick('fun', [
        (nm || pr.S) + ' really enjoyed ' + A + ' today.',
        pr.S + ' loved ' + A + ' today.',
        pr.S + ' really liked ' + A + ' today.',
        list.length === 1 ? pr.P + ' favorite thing today was ' + A + '.' : 'Some of ' + pr.p + ' favorite things today were ' + A + '.',
        pr.S + ' got really into ' + A + ' today.',
        up(A) + ' made ' + pr.o + ' smile today.',
        pr.S + ' couldn’t get enough of ' + A + ' today.',
        up(A) + ' kept ' + pr.o + ' happy today.',
        pr.S + ' really took to ' + A + ' today.'
      ]));
    }
    wins.slice(0, short ? 1 : 3).forEach((w, i) => {
      if (VERB_START.test(w)) p2.push((i === 0 && !acts.length && nm ? nm : pr.S) + ' ' + low(w) + '!');
      else p2.push(pick('new' + i, ['Something new today: ', 'New today: ']) + w + '!');
    });
    // with no programs, the opener leads into whatever comes next instead of standing alone
    let lead = '';
    if (!progs && p2.length) paras.push(p1.concat(p2).join(' '));
    else if (p2.length) paras.push(p2.join(' '));
    else if (!progs) lead = p1.join(' ');

    // ----- 3. the day: bathroom times and meals, in plain sentences -----
    const p3 = [];
    if (bath.length) {
      const times = (list) => join(list.map(e => clock(e.mins)));
      const toilet = bath.some(e => e.t);
      const trips = [];
      if (toilet) {
        const went = bath.filter(e => e.t === 'went');
        const tried = bath.filter(e => e.t === 'tried');
        const nosit = bath.filter(e => e.t === 'nosit');
        const other = bath.filter(e => !e.t);
        if (went.length) trips.push(pick('went', ['went potty at ', 'used the potty at ', 'went on the potty at ']) + times(went));
        if (tried.length) trips.push((went.length ? 'tried again at ' : pick('tried', ['tried the potty at ', 'sat on the potty at '])) + times(tried));
        if (nosit.length) trips.push('practiced ' + pr.p + ' bathroom routine at ' + times(nosit));
        if (other.length) trips.push('used the bathroom at ' + times(other));
      } else {
        trips.push(pick('bath', ['used the bathroom at ', 'went to the bathroom at ', bath.length > 1 ? 'took bathroom breaks at ' : 'took a bathroom break at ']) + times(bath));
      }
      // what they did on their own (positive only: reminders are not news for a parent)
      const steps = bath.filter(e => e.q);
      const stepsSelf = steps.length > 0 && steps.every(e => e.q === 'self' || e.q === 'smooth');
      const hands = bath.filter(e => e.h && e.h !== 'no' && e.h !== 'skip');
      const handsSelf = hands.length > 0 && hands.every(e => e.h === 'self');
      const handsHelp = hands.some(e => e.h === 'help' || e.h === 'prompt');
      let did = '';
      if (!short) {
        // one trip already has an "and" ("used the bathroom at 10:15 and ..."), so that sentence gets the version without one
        const both = ['did every step on ' + pr.p + ' own, including washing ' + pr.p + ' hands', 'followed all the steps and washed ' + pr.p + ' hands on ' + pr.p + ' own'];
        if (stepsSelf && handsSelf) did = bath.length === 1 ? both[0] : pick('did-both', both);
        else if (handsSelf) did = 'washed ' + pr.p + ' hands on ' + pr.p + ' own';
        else if (handsHelp) did = 'washed ' + pr.p + ' hands with a little help';
        else if (stepsSelf) did = 'did every step on ' + pr.p + ' own';
      }
      if (bath.length === 1) {
        p3.push(pr.S + ' ' + trips[0] + (did ? ' and ' + did : '') + '.');
      } else {
        p3.push(pr.S + ' ' + join(trips) + '.');
        if (did) p3.push(pr.S + ' ' + did + ' each time.');
      }
    }
    meals.forEach((e, mi) => {
      const meal = { breakfast: 'breakfast', lunch: 'lunch', snack: 'snack' }[e.mt] || 'a meal';
      const t = around(e.mins);
      const foods = e.foods || [];
      const food = (f, fi) => {
        const x = String(f.name || '').trim().toLowerCase();
        const k = 'food-' + mi + '-' + fi;
        if (f.amt === 'all') return pick(k, ['ate all of ' + pr.p + ' ' + x, 'finished ' + pr.p + ' ' + x]);
        if (f.amt === 'most') return 'ate most of ' + pr.p + ' ' + x;
        if (f.amt === 'some') return 'ate some of ' + pr.p + ' ' + x;
        if (f.amt === 'bit') return 'tried a few bites of ' + pr.p + ' ' + x;
        return 'had ' + x;
      };
      const said = foods.filter(f => String(f.name || '').trim()).map(food);
      // "ate most of his pizza and all of his apple slices": the second "ate" is dropped
      const fc = join(said.map((c, i) => (i > 0 && /^ate /.test(c) && /^ate /.test(said[i - 1]) ? c.slice(4) : c)));
      if (!fc) { p3.push(pr.S + ' had ' + meal + ' ' + t + '.'); return; }
      p3.push(pick('meal' + mi, [
        'For ' + meal + ' ' + t + ', ' + pr.s + ' ' + fc + '.',
        'At ' + meal + ' ' + t + ', ' + pr.s + ' ' + fc + '.',
        pr.S + ' ' + fc + ' at ' + meal + ' ' + t + '.'
      ]));
    });
    if (lead) paras.push([lead].concat(p3).join(' '));
    else if (p3.length) paras.push(p3.join(' '));

    // ----- 4. your own words, as you wrote them -----
    texts.forEach(t => paras.push(/[.!?)]$/.test(t) ? t : t + '.'));

    return paras.filter(Boolean).join('\n\n');
  }

  function fmtTime(m) {
    m = ((m % 1440) + 1440) % 1440;
    const h24 = Math.floor(m / 60);
    const mm = m % 60;
    const ap = h24 >= 12 ? 'PM' : 'AM';
    const h = h24 % 12 === 0 ? 12 : h24 % 12;
    return h + ':' + (mm < 10 ? '0' : '') + mm + ' ' + ap;
  }

  return { build: build, withheld: withheld, friendly: friendly, fmtTime: fmtTime, join: join, clock: clock, actPhrase: actPhrase, ACTIVITIES: ACTIVITIES, noteText: noteText, funActs: funActs };
});
