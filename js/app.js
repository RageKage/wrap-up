/* Recap: the app. Everything runs and stays on this device. */
(function () {
  'use strict';

  const Reader = window.Reader;
  const Writer = window.Writer;
  const root = document.getElementById('app');

  // ---------- storage (this device only) ----------

  const KS = 'wrapup.session.v2';
  const KS_OLD = 'wrapup.session.v1';
  const KP = 'wrapup.prefs.v1';
  const MAX_AGE = 16 * 60 * 60 * 1000; // a session older than this is dropped on open
  const STARTER_FOODS = ['Pizza', 'Sandwich', 'Chicken nuggets', 'Mac and cheese', 'Yogurt', 'Fruit', 'Apple slices', 'Banana', 'Grapes',
    'Crackers', 'Goldfish', 'Cheese', 'Pasta', 'Rice', 'Chips', 'Veggies', 'Cookie', 'Juice', 'Milk', 'Water'];

  const store = {
    get(k) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : null; } catch (e) { return null; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* private mode: still works, just not saved */ } },
    del(k) { try { localStorage.removeItem(k); } catch (e) { /* ignore */ } }
  };

  const newSession = () => ({ startedAt: Date.now(), entries: [], nextId: 1, items: [], left: [], parsed: false, readBy: 'rules', name: '', seed: 0, edited: null, nextItem: 1000 });
  const defaultPrefs = () => ({ sBath: true, sHand: true, sToilet: true, sMeals: true, pronoun: 'they', length: 'standard', foods: [], acts: [] });

  // Sessions saved before the rebuild used other codes. They are read as they are, translated once.
  function migrate(e) {
    if (e.kind === 'note') return { id: e.id, kind: 'fun', mins: e.mins || 0, acts: e.fav ? [e.fav] : [], win: e.win || '', text: e.text || '', force: !!e.force };
    if (e.kind === 'bathroom') {
      const q = e.q === 'smooth' ? 'self' : (e.q === 'some' || e.q === 'lots' ? 'reminders' : e.q);
      const h = e.h === 'prompt' ? 'help' : (e.h === 'skip' ? 'no' : e.h);
      return Object.assign({}, e, { q: q, h: h });
    }
    return e;
  }

  let session = (function () {
    const s = store.get(KS) || store.get(KS_OLD);
    if (s && s.startedAt && Date.now() - s.startedAt < MAX_AGE) {
      const out = Object.assign(newSession(), s);
      out.entries = (out.entries || []).map(migrate);
      return out;
    }
    return newSession();
  })();
  let prefs = Object.assign(defaultPrefs(), store.get(KP) || {});
  if (!Array.isArray(prefs.acts)) prefs.acts = [];
  // Every client works on potty and hand washing: turn both on once, also on devices that saved them off before.
  // (The version lives only in saved settings, so settings saved before this change are the ones that get updated.)
  if ((prefs.v || 1) < 2) { prefs.sHand = true; prefs.sToilet = true; prefs.v = 2; }

  const ui = {
    tab: 'log', sheet: null, draft: null, enter: false, leaving: false, confirmDel: false,
    paste: '', showLeft: false, newProg: '', newStatus: 'growing',
    copied: false, copyFailed: false, confirmDone: false, confirmWipe: false, focus: null, toast: null
  };

  // The first name and any hand-edited note text are never written to storage.
  // Kept-out lines are stored without their text (only the program names for "not run").
  function persist() {
    const slim = Object.assign({}, session, {
      name: '',
      edited: null,
      left: session.left.map(l => ({ id: l.id, reason: l.reason, text: l.reason === 'notrun' ? l.text : '' }))
    });
    store.set(KS, slim);
    store.del(KS_OLD);
    store.set(KP, prefs);
  }

  // Reads a pasted summary with the trained model when one is installed (js/model.js), otherwise with the rules.
  // Either way the behavior rules have the last word, and everything happens on this device.
  function readSummary(text) {
    const model = window.WRAPUP_MODEL;
    if (model && window.Classifier) {
      const lines = Reader.normalize(text);
      const p = window.Classifier.predictLines(lines, model);
      return { result: Reader.assemble(lines, (l, i) => Reader.fromLabel(l, p.labels[i])), by: 'model' };
    }
    return { result: Reader.read(text), by: 'rules' };
  }

  // ---------- small helpers ----------

  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmt = Writer.fmtTime;
  const nowMins = () => { const d = new Date(); return d.getHours() * 60 + d.getMinutes(); };
  const minsOf = (ts) => { const d = new Date(ts); return d.getHours() * 60 + d.getMinutes(); };
  const wrap = (m) => ((m % 1440) + 1440) % 1440;
  const hhmm = (m) => { m = wrap(m); const h = Math.floor(m / 60); const mm = m % 60; return (h < 10 ? '0' : '') + h + ':' + (mm < 10 ? '0' : '') + mm; };
  const fromHHMM = (v) => { const p = /^(\d{1,2}):(\d{2})/.exec(v || ''); return p ? (parseInt(p[1], 10) * 60 + parseInt(p[2], 10)) : null; };
  const guessMeal = (m) => (m < 630 ? 'breakfast' : (m < 870 ? 'lunch' : 'snack'));
  const plural = (n, one, many) => n + ' ' + (n === 1 ? one : many);
  const cap1 = (v) => v.charAt(0).toUpperCase() + v.slice(1);
  const reduceMotion = () => window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const OPT = {
    t: [['went', 'Went'], ['tried', 'Tried'], ['nosit', 'Didn’t sit']],
    q: [['self', 'Independent'], ['reminders', 'With reminders']],
    h: [['self', 'Independent'], ['help', 'With help'], ['no', 'Not today']],
    mt: [['breakfast', 'Breakfast'], ['lunch', 'Lunch'], ['snack', 'Snack']],
    amt: [['all', 'All'], ['most', 'Most'], ['some', 'Some'], ['bit', 'A bit']],
    status: [['great', 'Great'], ['growing', 'Progress'], ['practicing', 'Practicing'], ['skip', 'Leave out']]
  };
  const lab = (list, k) => { const f = list.find(o => o[0] === k); return f ? f[1] : ''; };
  const WHEN = [['0', 'Now'], ['5', '5m ago'], ['15', '15m ago'], ['30', '30m ago']];

  const svg = (d, size) => `<svg width="${size || 24}" height="${size || 24}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
  const I = {
    log: (s) => svg('<path d="M8 6h13"/><path d="M8 12h13"/><path d="M8 18h13"/><path d="M3 6h.01"/><path d="M3 12h.01"/><path d="M3 18h.01"/>', s),
    programs: (s) => svg('<rect width="8" height="4" x="8" y="2" rx="1"/><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/><path d="m9 14 2 2 4-4"/>', s),
    note: (s) => svg('<path d="M14.5 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7.5Z"/><path d="M14 2v6h6"/><path d="M8 13h8"/><path d="M8 17h5"/>', s),
    gear: (s) => svg('<path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z"/><circle cx="12" cy="12" r="3"/>', s),
    bathroom: (s) => svg('<path d="M12 22a7 7 0 0 0 7-7c0-2-1-3.9-3-5.5s-3.5-4-4-6.5c-.5 2.5-2 4.9-4 6.5C6 11.1 5 13 5 15a7 7 0 0 0 7 7z"/>', s),
    meal: (s) => svg('<path d="M3 2v7c0 1.1.9 2 2 2h4a2 2 0 0 0 2-2V2"/><path d="M7 2v20"/><path d="M21 15V2a5 5 0 0 0-5 5v6c0 1.1.9 2 2 2h3Zm0 0v7"/>', s),
    fun: (s) => svg('<path d="M11.525 2.295a.53.53 0 0 1 .95 0l2.31 4.679a2.123 2.123 0 0 0 1.595 1.16l5.166.756a.53.53 0 0 1 .294.904l-3.736 3.638a2.123 2.123 0 0 0-.611 1.878l.882 5.14a.53.53 0 0 1-.771.56l-4.618-2.428a2.122 2.122 0 0 0-1.973 0L6.396 21.01a.53.53 0 0 1-.77-.56l.881-5.139a2.122 2.122 0 0 0-.611-1.879L2.16 9.795a.53.53 0 0 1 .294-.906l5.165-.755a2.122 2.122 0 0 0 1.597-1.16z"/>', s),
    chev: (s) => svg('<path d="m9 18 6-6-6-6"/>', s),
    down: (s) => svg('<path d="m6 9 6 6 6-6"/>', s),
    x: (s) => svg('<path d="M18 6 6 18"/><path d="m6 6 12 12"/>', s),
    check: (s) => svg('<path d="M20 6 9 17l-5-5"/>', s),
    refresh: (s) => svg('<path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/><path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16"/><path d="M8 16H3v5"/>', s),
    copy: (s) => svg('<rect width="14" height="14" x="8" y="8" rx="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/>', s),
    lock: (s) => svg('<rect width="18" height="11" x="3" y="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>', s)
  };

  // ---------- layout ----------
  // Layout follows the space the app gets (Split View, Slide Over, rotation), not the device.
  const mqWide = window.matchMedia('(min-width: 800px)');
  const mqRegular = window.matchMedia('(min-width: 700px)');
  const layout = () => (mqWide.matches ? 'wide' : (mqRegular.matches ? 'regular' : 'compact'));
  [mqWide, mqRegular].forEach(mq => {
    if (mq.addEventListener) mq.addEventListener('change', render); else if (mq.addListener) mq.addListener(render);
  });

  // ---------- derived ----------

  const sorted = () => session.entries.slice().sort((a, b) => a.mins - b.mins);
  const currentNote = () => (session.edited !== null ? session.edited : Writer.build({
    items: session.items, entries: session.entries, name: session.name,
    pronoun: prefs.pronoun, length: prefs.length, seed: session.seed
  }));
  const heldIds = () => new Set(Writer.withheld(session.entries).map(e => e.id));

  // ---------- small views ----------

  const seg = (act, opts, cur, label, cls) =>
    `<div class="seg${cls ? ' ' + cls : ''}" role="radiogroup" aria-label="${esc(label)}">${opts.map(o =>
      `<button type="button" role="radio" aria-checked="${cur === o[0]}" data-act="${act}" data-arg="${esc(o[0])}">${esc(o[1])}</button>`).join('')}</div>`;

  const opts = (field, list, cur) =>
    `<div class="opts fill" role="radiogroup">${list.map(o =>
      `<button type="button" class="opt" role="radio" aria-checked="${cur === o[0]}" data-act="set" data-arg="${field}=${o[0]}">${esc(o[1])}</button>`).join('')}</div>`;

  function topBar(L, tabs, tab) {
    const counts = { log: session.entries.length, programs: session.parsed ? session.items.length : 0 };
    const empty = !session.entries.length && !session.parsed && !(session.name || '').trim();
    return `<header class="top">
      <div class="brand"><h1>Recap</h1><p class="sub">Started ${fmt(minsOf(session.startedAt))}</p></div>
      ${L === 'compact' ? '' : `<div class="seg tabs-top" role="tablist" aria-label="Sections">${tabs.map(t =>
        `<button type="button" role="tab" aria-selected="${tab === t[0]}" data-act="tab" data-arg="${t[0]}">${t[1]}${counts[t[0]] ? ` <span class="badge">${counts[t[0]]}</span>` : ''}</button>`).join('')}</div>`}
      <button type="button" class="pill clear${ui.confirmDone ? ' armed' : ''}" data-act="done" ${empty && !ui.confirmDone ? 'disabled' : ''}><span>${ui.confirmDone ? 'Tap again to clear' : 'Clear<span class="long"> session</span>'}</span></button>
      <button type="button" class="icon-btn" data-act="open" data-arg="settings" aria-label="Settings">${I.gear(22)}</button>
    </header>`;
  }

  function tabBar(tabs, tab) {
    const counts = { log: session.entries.length, programs: session.parsed ? session.items.length : 0 };
    return `<nav class="tabbar" role="tablist" aria-label="Sections">${tabs.map(t =>
      `<button type="button" role="tab" aria-selected="${tab === t[0]}" data-act="tab" data-arg="${t[0]}">${I[t[0]](24)}<span>${t[1]}</span>${counts[t[0]] ? `<span class="badge">${counts[t[0]]}</span>` : ''}</button>`).join('')}</nav>`;
  }

  // ----- Log -----

  function lastLine(kind) {
    const list = session.entries.filter(e => e.kind === kind);
    if (!list.length) return 'None yet';
    if (kind === 'fun') return list.length + ' today';
    return fmt(Math.max.apply(null, list.map(e => e.mins)));   // the latest time; a tile has room for that alone
  }

  function rowDetail(e) {
    if (e.kind === 'bathroom') {
      return [e.t ? lab(OPT.t, e.t) : '', e.q ? 'Steps ' + lab(OPT.q, e.q).toLowerCase() : '', e.h ? 'Hands ' + lab(OPT.h, e.h).toLowerCase() : ''].filter(Boolean).join(' · ');
    }
    if (e.kind === 'meal') {
      const f = (e.foods || []).map(x => x.name + (x.amt ? ' (' + lab(OPT.amt, x.amt).toLowerCase() + ')' : '')).join(', ');
      return f || 'No foods listed';
    }
    return [Writer.funActs(e).join(', '), e.win ? 'New: ' + e.win : '', e.text || ''].filter(Boolean).join(' · ');
  }

  function logView() {
    const tiles = [
      prefs.sBath ? ['bathroom', 'Bathroom'] : null,
      prefs.sMeals ? ['meal', 'Meal'] : null,
      ['fun', 'Highlight']
    ].filter(Boolean);
    const held = heldIds();
    const rows = sorted().map(e => {
      const title = e.kind === 'bathroom' ? 'Bathroom' : (e.kind === 'meal' ? lab(OPT.mt, e.mt) || 'Meal' : 'Highlight');
      return `<li><button type="button" class="row ${e.kind}" data-act="edit" data-arg="${e.id}" aria-label="Edit ${esc(title)} at ${fmt(e.mins)}">
        <span class="row-time">${fmt(e.mins)}</span><span class="row-dot"></span>
        <span class="row-main"><span class="row-t">${esc(title)}${held.has(e.id) ? '<span class="tag-out">Not in note</span>' : ''}</span><span class="row-d">${esc(rowDetail(e))}</span></span>
        <span class="chev">${I.chev(18)}</span></button></li>`;
    }).join('');
    return `<section class="tiles" style="--n:${tiles.length}" aria-label="Log">${tiles.map(t =>
      `<button type="button" class="tile ${t[0]}" data-act="open" data-arg="${t[0]}">${I[t[0]](30)}<span class="tile-t">${t[1]}</span><span class="tile-s">${lastLine(t[0])}</span></button>`).join('')}</section>
      <section class="group" aria-label="Today">
        <div class="group-head"><h2>Today</h2>${session.entries.length ? `<span class="meta">${plural(session.entries.length, 'entry', 'entries')}</span>` : ''}</div>
        ${rows ? `<ul class="list">${rows}</ul>` : '<p class="empty">Nothing logged yet.</p>'}
      </section>`;
  }

  // ----- Programs -----

  function addProgramCard() {
    return `<section class="card stack" aria-label="Add a program">
      <h2 class="card-title">Missing one?</h2>
      <div class="addrow"><input class="in" id="newprog" data-key="newprog" type="text" value="${esc(ui.newProg)}" placeholder="Program name" autocomplete="off" autocapitalize="sentences" enterkeyhint="done">
      <button type="button" class="btn primary" id="addprogbtn" data-act="addprog" ${ui.newProg.trim() ? '' : 'disabled'}>Add</button></div>
      ${seg('newstatus', OPT.status.slice(0, 3), ui.newStatus, 'How it went')}
    </section>`;
  }

  function keptOut() {
    const withheld = Writer.withheld(session.entries).map(e => ({ id: 'n' + e.id, reason: 'behavior', text: 'Highlight: ' + Writer.noteText(e) }));
    const left = session.left.concat(withheld);
    if (!left.length) return '';
    const groups = [['behavior', 'Behaviors'], ['held', 'Held back: calming skills'], ['mastered', 'Mastered or maintained'], ['notrun', 'Not run or no data'], ['details', 'Other details']];
    return `<section class="card" aria-label="Kept out of the note">
      <button type="button" class="kept-toggle" aria-expanded="${ui.showLeft}" data-act="toggleleft"><span style="display:flex;align-items:center;gap:10px">${I.lock(18)}Kept out (${left.length})</span>${ui.showLeft ? I.down(20) : I.chev(20)}</button>
      ${ui.showLeft ? groups.map(g => {
        const rows = left.filter(l => l.reason === g[0]);
        if (!rows.length) return '';
        return `<div class="kept-group">${g[1]} (${rows.length})</div>` + rows.map(l =>
          `<div class="kept-row"><span class="t${l.text ? '' : ' dim'}">${l.text ? esc(l.text) : 'Cleared on reload'}</span>
          ${l.text ? `<button type="button" class="pill" data-act="putback" data-arg="${esc(l.id)}">Put back</button>` : ''}</div>`).join('');
      }).join('') : ''}
    </section>`;
  }

  function programsView(L) {
    if (!session.parsed) {
      return `<section class="card stack" aria-label="Paste summary">
        <h2 class="card-title">Paste summary</h2>
        <textarea class="ta" id="paste" data-key="paste" aria-label="Session summary" placeholder="Paste here" style="min-height:${L === 'compact' ? 220 : 280}px">${esc(ui.paste)}</textarea>
        <button type="button" class="btn primary full" id="readbtn" data-act="readit" ${ui.paste.trim() ? '' : 'disabled'}>Read summary</button>
        <div class="row-btns"><button type="button" class="btn" data-act="sample">Try a sample</button><button type="button" class="btn" data-act="manual">Add by hand</button></div>
      </section>`;
    }
    const progs = session.items.map(p =>
      `<li class="prog"><div class="prog-head"><span class="prog-name">${esc(p.name)}</span><span class="prog-res">${esc(p.result)}</span></div>
        ${seg('status', OPT.status.map(o => [p.id + '|' + o[0], o[1]]), p.id + '|' + p.status, 'How ' + p.name + ' went', 'status')}
        ${p.sure === false ? '<p class="warn">Not sure this is a program.</p>' : ''}</li>`).join('');
    return `<div class="group-head" style="margin-top:6px"><h2 style="font:700 21px/1.2 var(--round)">Programs</h2>
        <button type="button" class="link" data-act="pastenew">Paste new</button></div>
      ${session.items.length ? `<ul class="list">${progs}</ul>` : '<p class="empty">No programs yet. Add them below.</p>'}
      <div style="margin-top:14px">${addProgramCard()}</div>
      <div style="margin-top:14px">${keptOut()}</div>
      ${L === 'wide' ? '' : '<button type="button" class="btn primary full" style="margin-top:16px" data-act="tab" data-arg="note">Go to note</button>'}`;
  }

  // ----- Note -----

  function noteView() {
    const note = currentNote();
    const items = session.items.filter(p => p.status !== 'skip').length;
    const nb = session.entries.filter(e => e.kind === 'bathroom').length;
    const nm = session.entries.filter(e => e.kind === 'meal').length;
    const nf = session.entries.filter(e => e.kind === 'fun').length - Writer.withheld(session.entries).length;
    const tags = [[items, 'program', 'programs'], [nb, 'bathroom trip', 'bathroom trips'], [nm, 'meal', 'meals'], [Math.max(0, nf), 'highlight', 'highlights']]
      .filter(t => t[0] > 0).map(t => `<span class="tag">${plural(t[0], t[1], t[2])}</span>`).join('');
    return `<section class="note" aria-label="Note for parents">
      <div class="note-head"><h2>Note</h2><button type="button" class="pill" data-act="reword" ${note ? '' : 'disabled'}>${I.refresh(17)}Reword</button></div>
      <div class="note-opts">
        <input class="in" id="firstname" data-key="name" type="text" value="${esc(session.name)}" placeholder="First name (optional)" autocomplete="off" autocapitalize="words" spellcheck="false" aria-label="First name">
        <div class="split">${seg('pronoun', [['he', 'He'], ['she', 'She'], ['they', 'They']], prefs.pronoun, 'Pronoun')}${seg('length', [['short', 'Short'], ['standard', 'Full']], prefs.length, 'Length')}</div>
      </div>
      <div class="paper"><textarea id="notebox" data-key="notebox" aria-label="Note for parents" placeholder="Your note shows up here as you log.">${esc(note)}</textarea></div>
      <button type="button" class="btn primary copy${ui.copied ? ' done' : ''}" id="copybtn" data-act="copy" ${note ? '' : 'disabled'}>${ui.copied ? I.check(20) + '<span>Copied</span>' : I.copy(20) + '<span>Copy note</span>'}</button>
      ${ui.copyFailed ? '<p class="err">Copy was blocked. Select the text and copy it yourself.</p>' : ''}
      ${tags ? `<div class="note-foot">${tags}</div>` : ''}
    </section>`;
  }

  // ----- Sheets -----

  function timeField(d) {
    return `<div class="field">
      <div class="field-row"><span class="label" id="lbl-time">Time</span>
        <input class="time-in" id="timein" type="time" data-key="time" value="${hhmm(d.mins)}" aria-labelledby="lbl-time"></div>
      <div class="opts fill" role="radiogroup" aria-label="Quick times">${WHEN.map(w =>
        `<button type="button" class="opt sm" role="radio" aria-checked="${d.when === w[0]}" data-act="when" data-arg="${w[0]}">${w[1]}</button>`).join('')}</div>
    </div>`;
  }

  function suggestions() {
    const d = ui.draft;
    const q = (d.q || '').trim().toLowerCase();
    const have = new Set(d.foods.map(f => f.name.toLowerCase()));
    const known = [];
    prefs.foods.concat(STARTER_FOODS).forEach(n => { if (!known.some(k => k.toLowerCase() === n.toLowerCase())) known.push(n); });
    const list = known.filter(n => !have.has(n.toLowerCase()) && (!q || n.toLowerCase().indexOf(q) !== -1)).slice(0, q ? 8 : 12);
    let html = '';
    if (q && !known.some(k => k.toLowerCase() === q) && !have.has(q)) {
      html += `<button type="button" class="opt sm" data-act="addfood">Add “${esc(d.q.trim())}”</button>`;
    }
    html += list.map(n => `<button type="button" class="opt sm" data-act="pickfood" data-arg="${esc(n)}">${esc(n)}</button>`).join('');
    const capText = q ? '' : (prefs.foods.length ? 'Recent' : 'Ideas');
    return (capText ? `<span class="sugg-cap">${capText}</span>` : '') + html;
  }

  function activityChips() {
    const d = ui.draft;
    const all = [];
    prefs.acts.concat(Writer.ACTIVITIES.map(a => a[0])).concat(d.acts).forEach(n => { if (!all.some(k => k.toLowerCase() === n.toLowerCase())) all.push(n); });
    return all.map(n => {
      const on = d.acts.some(a => a.toLowerCase() === n.toLowerCase());
      return `<button type="button" class="opt sm" aria-pressed="${on}" data-act="toggleact" data-arg="${esc(n)}">${on ? I.check(16) : ''}${esc(cap1(n))}</button>`;
    }).join('');
  }

  const funEmpty = (d) => !(d.acts.length || d.win.trim() || d.text.trim());
  const funBehavior = (d) => Reader.isBehavior([d.acts.join(' '), d.win, d.text].join(' '));
  const pronounWords = () => ({ he: 'he', she: 'she', they: 'they' }[prefs.pronoun] || 'they');

  function sheetBody(kind, d) {
    if (kind === 'settings') {
      const rows = [
        ['sBath', 'Bathroom', 'Show the Bathroom button'],
        ['sHand', 'Hand washing', 'Ask about it after each trip'],
        ['sToilet', 'Toilet training', 'Ask if they went or tried'],
        ['sMeals', 'Meals and snacks', 'Show the Meal button']
      ];
      const saved = prefs.foods.length + prefs.acts.length;
      return `<div>${rows.map(r => `<button type="button" class="switch-row" role="switch" aria-checked="${!!prefs[r[0]]}" data-act="pref" data-arg="${r[0]}">
          <span><span class="t">${r[1]}</span><span class="s">${r[2]}</span></span><span class="track"><span class="knob"></span></span></button>`).join('')}</div>
        <p class="hint" style="margin-top:14px">Everything is saved on this device only.</p>
        <div class="settings-foot">
          ${saved ? `<button type="button" class="btn full" data-act="clearsaved">Clear saved foods and activities (${saved})</button>` : ''}
          <button type="button" class="btn danger full${ui.confirmWipe ? ' armed' : ''}" data-act="wipe">${ui.confirmWipe ? 'Tap again to erase' : 'Erase all data'}</button>
        </div>`;
    }
    const del = d.editId ? `<div class="field"><button type="button" class="btn danger full${ui.confirmDel ? ' armed' : ''}" data-act="delete">${ui.confirmDel ? 'Tap again to delete' : 'Delete'}</button></div>` : '';
    if (kind === 'bathroom') {
      return timeField(d) +
        (prefs.sToilet ? `<div class="field"><span class="label">Toilet</span>${opts('t', OPT.t, d.t)}</div>` : '') +
        `<div class="field"><span class="label">Steps</span>${opts('q', OPT.q, d.q)}</div>` +
        (prefs.sHand ? `<div class="field"><span class="label">Hand washing</span>${opts('h', OPT.h, d.h)}</div>` : '') + del;
    }
    if (kind === 'meal') {
      const foods = d.foods.map((f, i) =>
        `<div class="food"><div class="food-head"><span>${esc(f.name)}</span>
          <button type="button" class="rm" aria-label="Remove ${esc(f.name)}" data-act="rmfood" data-arg="${i}">${I.x(18)}</button></div>
          <div class="opts fill" role="group" aria-label="How much ${esc(f.name)}">${OPT.amt.map(a =>
            `<button type="button" class="opt sm" aria-pressed="${f.amt === a[0]}" data-act="amt" data-arg="${i}|${a[0]}">${a[1]}</button>`).join('')}</div></div>`).join('');
      return timeField(d) +
        `<div class="field"><span class="label">Meal</span>${opts('mt', OPT.mt, d.mt)}</div>
        <div class="field"><label class="label" for="foodq">What did ${pronounWords()} have?</label>
          <div class="addrow"><input class="in" id="foodq" data-key="foodq" type="text" value="${esc(d.q)}" placeholder="Add a food" autocomplete="off" autocapitalize="sentences" enterkeyhint="done">
          <button type="button" class="btn" data-act="addfood">Add</button></div>
          <div class="opts" id="sugg" style="margin-top:10px">${suggestions()}</div></div>
        ${d.foods.length ? `<div class="field"><span class="label">How much? (optional)</span>${foods}</div>` : ''}` + del;
    }
    // highlight
    return `<div class="field"><span class="label">What did ${pronounWords()} enjoy?</span>
        <div class="opts" id="acts">${activityChips()}</div>
        <div class="addrow" style="margin-top:10px"><input class="in" id="actq" data-key="actq" type="text" value="${esc(d.actq)}" placeholder="Add your own" autocomplete="off" autocapitalize="off" enterkeyhint="done">
        <button type="button" class="btn" data-act="addact">Add</button></div></div>
      <div class="field"><label class="label" for="win">Something new</label>
        <input class="in" id="win" data-key="win" type="text" value="${esc(d.win)}" placeholder="gave a high five" autocomplete="off" enterkeyhint="next"></div>
      <div class="field"><label class="label" for="ftext">Anything else</label>
        <textarea class="ta" id="ftext" data-key="text" style="min-height:96px" placeholder="Optional">${esc(d.text)}</textarea></div>
      <p class="warn" id="behwarn" ${funBehavior(d) ? '' : 'hidden'}>Behavior words stay out of the note.</p>` + del;
  }

  function sheetView() {
    if (!ui.sheet) return '';
    const kind = ui.sheet.kind;
    const d = ui.draft;
    const titles = { bathroom: 'Bathroom', meal: 'Meal', fun: 'Highlight', settings: 'Settings' };
    const title = (d && d.editId ? 'Edit ' + titles[kind].toLowerCase() : titles[kind]);
    const head = kind === 'settings'
      ? `<span></span><h2>Settings</h2><button type="button" class="link end" data-act="closesheet">Done</button>`
      : `<button type="button" class="link" data-act="closesheet">Cancel</button><h2>${esc(cap1(title))}</h2>
         <span class="end"><button type="button" class="save" id="savebtn" data-act="save" ${kind === 'fun' && funEmpty(d) ? 'disabled' : ''}>Save</button></span>`;
    const cls = ['sheet', kind, ui.enter ? 'enter' : '', ui.leaving ? 'leave' : ''].filter(Boolean).join(' ');
    return `<div class="scrim${ui.leaving ? ' leave' : ''}" data-act="closesheet" aria-hidden="true"></div>
      <section class="${cls}" role="dialog" aria-modal="true" aria-label="${esc(cap1(title))}">
        <div class="grab" aria-hidden="true"></div>
        <header class="sheet-head">${head}</header>
        <div class="sheet-body" id="sheetbody">${sheetBody(kind, d)}</div>
      </section>`;
  }

  function toastView() {
    if (!ui.toast) return '';
    return `<div class="toast" role="status">${esc(ui.toast.text)}${ui.toast.undo ? '<button type="button" class="undo" data-act="undo">Undo</button>' : ''}</div>`;
  }

  function view() {
    const L = layout();
    const tabs = L === 'wide' ? [['log', 'Log'], ['programs', 'Programs']] : [['log', 'Log'], ['programs', 'Programs'], ['note', 'Note']];
    let tab = ui.tab;
    if (L === 'wide' && tab === 'note') tab = 'log';
    const main = tab === 'programs' ? programsView(L) : (tab === 'note' ? noteView() : logView());
    return `<div class="app ${L}">
      ${topBar(L, tabs, tab)}
      <div class="panes">
        <main class="pane main">${main}</main>
        ${L === 'wide' ? `<aside class="pane side">${noteView()}</aside>` : ''}
      </div>
      ${L === 'compact' ? tabBar(tabs, tab) : ''}
      ${sheetView()}
      ${toastView()}
    </div>`;
  }

  // ---------- render ----------

  function autoGrow() {
    const ta = document.getElementById('notebox');
    if (!ta) return;
    ta.style.height = 'auto';
    // on iPad the note box has a ceiling so Copy stays on screen; past it, the note scrolls inside its box
    const max = parseFloat(getComputedStyle(ta).maxHeight);
    const h = Math.max(220, ta.scrollHeight + 2);
    ta.style.height = (isNaN(max) ? h : Math.min(h, max)) + 'px';
  }

  function render() {
    const sb = document.getElementById('sheetbody');
    const sheetScroll = sb ? sb.scrollTop : 0;
    const side = document.querySelector('.side');
    const sideScroll = side ? side.scrollTop : 0;
    root.innerHTML = view();
    const sb2 = document.getElementById('sheetbody');
    if (sb2 && !ui.enter) sb2.scrollTop = sheetScroll;
    const side2 = document.querySelector('.side');
    if (side2) side2.scrollTop = sideScroll;
    document.documentElement.classList.toggle('lock', !!ui.sheet);
    ui.enter = false;
    autoGrow();
    if (ui.focus) {
      const el = document.getElementById(ui.focus);
      ui.focus = null;
      if (el) { try { el.focus({ preventScroll: true }); } catch (e) { el.focus(); } }
    }
  }

  function commit() { persist(); render(); }

  let toastTimer = null;
  function toast(text, undo) {
    ui.toast = { text: text, undo: undo || null };
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { ui.toast = null; render(); }, undo ? 5000 : 2200);
  }

  // ---------- sheets: open, save, close ----------

  function openSheet(kind, draft) {
    ui.sheet = { kind: kind };
    ui.draft = draft || null;
    ui.enter = !reduceMotion();
    ui.leaving = false;
    ui.confirmDel = false;
    ui.confirmWipe = false;
    render();
  }

  function closeSheet() {
    if (!ui.sheet || ui.leaving) return;
    if (reduceMotion()) { ui.sheet = null; ui.draft = null; render(); return; }
    ui.leaving = true;
    render();
    setTimeout(() => { ui.sheet = null; ui.draft = null; ui.leaving = false; ui.confirmDel = false; render(); }, 190);
  }

  function newDraft(kind) {
    const m = nowMins();
    if (kind === 'bathroom') return { mins: m, when: '0', t: 'went', q: 'self', h: 'self' };
    if (kind === 'meal') return { mins: m, when: '0', mt: guessMeal(m), foods: [], q: '' };
    return { mins: m, when: '0', acts: [], actq: '', win: '', text: '' };
  }

  function draftFromEntry(e) {
    const base = { editId: e.id, mins: e.mins, when: 'custom' };
    if (e.kind === 'bathroom') return Object.assign(base, { t: e.t || 'went', q: e.q || 'self', h: e.h || 'self' });
    if (e.kind === 'meal') return Object.assign(base, { mt: e.mt, foods: (e.foods || []).map(f => Object.assign({}, f)), q: '' });
    return Object.assign(base, { acts: Writer.funActs(e).slice(), actq: '', win: e.win || '', text: e.text || '', force: !!e.force });
  }

  function entryFromDraft(kind, d) {
    if (kind === 'bathroom') return { kind: 'bathroom', mins: d.mins, q: d.q, h: prefs.sHand ? d.h : '', t: prefs.sToilet ? d.t : '' };
    if (kind === 'meal') return { kind: 'meal', mins: d.mins, mt: d.mt, foods: d.foods };
    return { kind: 'fun', mins: d.mins, acts: d.acts.slice(), win: d.win.trim(), text: d.text.trim(), force: !!d.force };
  }

  const remember = (list, names, max) => {
    const seen = new Set();
    return names.concat(list).filter(n => { const k = n.toLowerCase(); if (seen.has(k)) return false; seen.add(k); return true; }).slice(0, max);
  };

  function save() {
    const kind = ui.sheet.kind;
    const d = ui.draft;
    if (kind === 'fun' && funEmpty(d)) return;
    if (kind === 'meal') {
      if ((d.q || '').trim()) addFood(d.q);   // a typed food that was never added still counts
      prefs.foods = remember(prefs.foods, d.foods.map(f => f.name), 30);
    }
    if (kind === 'fun') {
      const builtIn = new Set(Writer.ACTIVITIES.map(a => a[0].toLowerCase()));
      prefs.acts = remember(prefs.acts, d.acts.filter(a => !builtIn.has(a.toLowerCase())), 20);
    }
    const entry = entryFromDraft(kind, d);
    if (d.editId) {
      session.entries = session.entries.map(e => (e.id === d.editId ? Object.assign({ id: e.id }, entry) : e));
      toast('Updated');
    } else {
      session.entries.push(Object.assign({ id: session.nextId++ }, entry));
      toast({ bathroom: 'Bathroom', meal: 'Meal', fun: 'Highlight' }[kind] + ' saved · ' + fmt(entry.mins));
    }
    session.edited = null;
    ui.copied = false;
    persist();
    closeSheet();
  }

  function addFood(raw) {
    const v = String(raw || '').trim();
    if (!v) return;
    const name = cap1(v);
    if (!ui.draft.foods.some(f => f.name.toLowerCase() === name.toLowerCase())) ui.draft.foods.push({ name: name, amt: '' });
    ui.draft.q = '';
  }

  function addAct(raw) {
    const v = String(raw || '').trim();
    if (!v) return;
    // kept as typed, so "Elsa doll" keeps its capital and "magnet tiles" stays lowercase in the note
    if (!ui.draft.acts.some(a => a.toLowerCase() === v.toLowerCase())) ui.draft.acts.push(v);
    ui.draft.actq = '';
  }

  // ---------- actions ----------

  const ACT = {
    tab(arg) { ui.tab = arg; ui.confirmDone = false; persist(); render(); window.scrollTo(0, 0); },
    open(arg) { openSheet(arg, arg === 'settings' ? null : newDraft(arg)); },
    edit(arg) {
      const e = session.entries.find(x => String(x.id) === arg);
      if (e) openSheet(e.kind, draftFromEntry(e));
    },
    closesheet() { closeSheet(); },
    save() { save(); },
    set(arg) { const i = arg.indexOf('='); ui.draft[arg.slice(0, i)] = arg.slice(i + 1); render(); },
    when(arg) { ui.draft.mins = wrap(nowMins() - parseInt(arg, 10)); ui.draft.when = arg; render(); },
    delete() {
      if (!ui.confirmDel) { ui.confirmDel = true; render(); return; }
      const id = ui.draft.editId;
      const gone = session.entries.find(e => e.id === id);
      session.entries = session.entries.filter(e => e.id !== id);
      session.edited = null;
      toast('Deleted', () => { session.entries.push(gone); session.edited = null; commit(); });
      persist();
      closeSheet();
    },
    undo() {
      const t = ui.toast;
      ui.toast = null;
      clearTimeout(toastTimer);
      if (t && t.undo) t.undo(); else render();
    },

    pickfood(arg) { addFood(arg); ui.focus = null; render(); },
    addfood() { addFood(ui.draft.q); ui.focus = 'foodq'; render(); },
    rmfood(arg) { ui.draft.foods.splice(parseInt(arg, 10), 1); render(); },
    amt(arg) {
      const p = arg.split('|');
      const f = ui.draft.foods[parseInt(p[0], 10)];
      if (f) f.amt = f.amt === p[1] ? '' : p[1];
      render();
    },
    toggleact(arg) {
      const d = ui.draft;
      const i = d.acts.findIndex(a => a.toLowerCase() === arg.toLowerCase());
      if (i === -1) d.acts.push(arg); else d.acts.splice(i, 1);
      render();
    },
    addact() { addAct(ui.draft.actq); ui.focus = 'actq'; render(); },

    pref(arg) { prefs[arg] = !prefs[arg]; commit(); },
    clearsaved() { prefs.foods = []; prefs.acts = []; commit(); },
    pronoun(arg) { prefs.pronoun = arg; session.edited = null; ui.copied = false; commit(); },
    length(arg) { prefs.length = arg; session.edited = null; ui.copied = false; commit(); },

    sample() { ui.paste = window.SAMPLE_SUMMARY || ''; render(); },
    readit() {
      if (!ui.paste.trim()) return;
      const out = readSummary(ui.paste);
      session.items = out.result.items; session.left = out.result.left; session.readBy = out.by; session.parsed = true;
      session.edited = null; ui.showLeft = false; ui.copied = false;
      toast(plural(session.items.length, 'program', 'programs') + ' found');
      commit();
    },
    status(arg) {
      const p = arg.split('|');
      session.items = session.items.map(it => (it.id === p[0] ? Object.assign({}, it, { status: p[1] }) : it));
      session.edited = null; ui.copied = false;
      commit();
    },
    toggleleft() { ui.showLeft = !ui.showLeft; render(); },
    putback(arg) {
      if (arg.charAt(0) === 'n') {
        const id = arg.slice(1);
        session.entries = session.entries.map(e => (String(e.id) === id ? Object.assign({}, e, { force: true }) : e));
      } else {
        const l = session.left.find(x => x.id === arg);
        if (l) {
          const id = 'p' + (session.nextItem++);
          // A held-back program keeps its score; any other line is turned into a program by name.
          session.items.push(l.item ? Object.assign({}, l.item, { id: id }) : Reader.itemFromLine(l.text, id));
          session.left = session.left.filter(x => x.id !== arg);
        }
      }
      session.edited = null;
      commit();
    },
    manual() { session.parsed = true; session.items = []; session.left = []; session.readBy = 'rules'; session.edited = null; ui.focus = 'newprog'; commit(); },
    newstatus(arg) { ui.newStatus = arg; render(); },
    addprog() {
      const v = ui.newProg.trim();
      if (!v) return;
      session.items.push({ id: 'p' + (session.nextItem++), name: cap1(v), result: 'added by you', pct: null, status: ui.newStatus, sure: true });
      ui.newProg = ''; ui.focus = 'newprog'; session.edited = null; ui.copied = false;
      commit();
    },
    pastenew() { session.parsed = false; session.items = []; session.left = []; session.edited = null; ui.paste = ''; commit(); },

    reword() { session.seed += 1; session.edited = null; ui.copied = false; commit(); },
    copy() { copyNote(); },
    done() {
      if (!ui.confirmDone) { ui.confirmDone = true; render(); return; }
      session = newSession(); ui.tab = 'log'; ui.paste = ''; ui.showLeft = false;
      ui.copied = false; ui.copyFailed = false; ui.confirmDone = false;
      toast('Session cleared');
      commit();
    },
    wipe() {
      if (!ui.confirmWipe) { ui.confirmWipe = true; render(); return; }
      store.del(KS); store.del(KS_OLD); store.del(KP);
      session = newSession(); prefs = Object.assign(defaultPrefs(), { v: 2 });
      ui.tab = 'log'; ui.paste = ''; ui.showLeft = false; ui.copied = false; ui.copyFailed = false; ui.confirmWipe = false; ui.confirmDone = false;
      ui.sheet = null; ui.draft = null;
      toast('All data erased');
      render();
    }
  };

  function copyNote() {
    const ta = document.getElementById('notebox');
    const text = ta ? ta.value : currentNote();
    if (!text) return;
    const done = (ok) => { ui.copied = ok; ui.copyFailed = !ok; if (ok) toast('Copied'); render(); };
    const fallback = () => {
      try {
        const box = document.getElementById('notebox');
        box.focus(); box.select(); box.setSelectionRange(0, box.value.length);
        done(document.execCommand('copy'));
      } catch (e) { done(false); }
    };
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(() => done(true), fallback);
    else fallback();
  }

  // ---------- events ----------

  root.addEventListener('click', (e) => {
    const el = e.target.closest('[data-act]');
    if (!el || el.disabled) return;
    const act = el.getAttribute('data-act');
    if (act !== 'done' && ui.confirmDone) ui.confirmDone = false;
    if (act !== 'wipe' && ui.confirmWipe) ui.confirmWipe = false;
    if (act !== 'delete' && ui.confirmDel) ui.confirmDel = false;
    const fn = ACT[act];
    if (fn) fn(el.getAttribute('data-arg'));
  });

  // Typing never re-renders the screen, so the keyboard stays open and the caret stays put.
  root.addEventListener('input', (e) => {
    const t = e.target;
    const k = t.getAttribute && t.getAttribute('data-key');
    if (!k) return;
    const v = t.value;
    const d = ui.draft;
    if (k === 'paste') {
      ui.paste = v;
      const b = document.getElementById('readbtn');
      if (b) b.disabled = !v.trim();
    } else if (k === 'newprog') {
      ui.newProg = v;
      const b = document.getElementById('addprogbtn');
      if (b) b.disabled = !v.trim();
    } else if (k === 'time' && d) {
      const m = fromHHMM(v);
      if (m !== null) {
        d.mins = m; d.when = 'custom';
        document.querySelectorAll('[data-act="when"]').forEach(b => b.setAttribute('aria-checked', 'false'));
      }
    } else if (k === 'foodq' && d) {
      d.q = v;
      const s = document.getElementById('sugg');
      if (s) s.innerHTML = suggestions();
    } else if (k === 'actq' && d) {
      d.actq = v;
    } else if ((k === 'win' || k === 'text') && d) {
      d[k] = v;
      const b = document.getElementById('savebtn');
      if (b) b.disabled = funEmpty(d);
      const w = document.getElementById('behwarn');
      if (w) w.hidden = !funBehavior(d);
    } else if (k === 'name') {
      session.name = v; session.edited = null; ui.copied = false;
      const box = document.getElementById('notebox');
      if (box) { box.value = currentNote(); autoGrow(); }
      refreshCopy();
    } else if (k === 'notebox') {
      session.edited = v; ui.copied = false;
      autoGrow();
      refreshCopy();
    }
  });

  root.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || !e.target) return;
    const id = e.target.id;
    if (id === 'foodq') { e.preventDefault(); ACT.addfood(); }
    else if (id === 'actq') { e.preventDefault(); ACT.addact(); }
    else if (id === 'newprog') { e.preventDefault(); ACT.addprog(); }
    else if (id === 'win') { e.preventDefault(); e.target.blur(); }
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && ui.sheet) closeSheet();
  });

  function refreshCopy() {
    const b = document.getElementById('copybtn');
    if (!b) return;
    b.classList.remove('done');
    b.disabled = !(document.getElementById('notebox') || {}).value;
    b.innerHTML = I.copy(20) + '<span>Copy note</span>';
  }

  // Swipe a sheet down by its handle or title bar to close it.
  let drag = null;
  root.addEventListener('pointerdown', (e) => {
    const h = e.target.closest('.grab, .sheet-head');
    if (!h || e.target.closest('button, input') || ui.leaving) return;
    const sheet = h.closest('.sheet');
    if (!sheet) return;
    drag = { y0: e.clientY, dy: 0, sheet: sheet };
    sheet.style.transition = 'none';
  });
  window.addEventListener('pointermove', (e) => {
    if (!drag) return;
    drag.dy = Math.max(0, e.clientY - drag.y0);
    drag.sheet.style.setProperty('--drag', drag.dy + 'px');
  });
  const endDrag = () => {
    if (!drag) return;
    const d = drag;
    drag = null;
    d.sheet.style.transition = 'transform 0.2s ease';
    if (d.dy > 110) closeSheet();
    else d.sheet.style.setProperty('--drag', '0px');
  };
  window.addEventListener('pointerup', endDrag);
  window.addEventListener('pointercancel', endDrag);

  // Keep sheets above the on-screen keyboard on iPad and iPhone.
  const vv = window.visualViewport;
  if (vv) {
    const kb = () => {
      const inset = Math.max(0, window.innerHeight - vv.height - vv.offsetTop);
      document.documentElement.style.setProperty('--kb', Math.round(inset) + 'px');
    };
    vv.addEventListener('resize', kb);
    vv.addEventListener('scroll', kb);
  }

  // A long session crosses minutes: keep "Last 10:15" and quick times honest when the app comes back.
  document.addEventListener('visibilitychange', () => { if (!document.hidden && !ui.sheet) render(); });

  render();
  persist();
})();
