/* Wrap-Up: the screen. Everything runs and stays in this browser. */
(function () {
  'use strict';

  const Reader = window.Reader;
  const Writer = window.Writer;
  const app = document.getElementById('app');

  // ---------- storage (this device only) ----------

  const KS = 'wrapup.session.v1';
  const KP = 'wrapup.prefs.v1';
  const MAX_AGE = 16 * 60 * 60 * 1000; // a session older than this is dropped on open
  const STARTER_FOODS = ['Yogurt', 'Pizza', 'Sandwich', 'Chicken nuggets', 'Fruit', 'Crackers', 'Goldfish', 'Juice box', 'Apple', 'Banana', 'Cheese', 'Pasta'];

  const store = {
    get(k) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : null; } catch (e) { return null; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* private mode: still works, just not saved */ } },
    del(k) { try { localStorage.removeItem(k); } catch (e) { /* ignore */ } }
  };

  const newSession = () => ({ startedAt: Date.now(), entries: [], nextId: 1, items: [], left: [], parsed: false, readBy: 'rules', name: '', seed: 0, edited: null, nextItem: 1000 });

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
  const defaultPrefs = () => ({ sBath: true, sHand: true, sToilet: false, sMeals: true, pronoun: 'they', length: 'standard', foods: [] });

  let session = (function () {
    const s = store.get(KS);
    if (s && s.startedAt && Date.now() - s.startedAt < MAX_AGE) return Object.assign(newSession(), s);
    return newSession();
  })();
  let prefs = Object.assign(defaultPrefs(), store.get(KP) || {});
  const ui = { newProg: '', newStatus: 'growing', tab: 'log', setupOpen: false, composer: null, draft: null, paste: '', showLeft: false, copied: false, copyFailed: false, confirmDone: false, confirmWipe: false, focus: null };

  // The first name and any hand-edited note text are never written to storage.
  // Kept-out lines are stored without their text (only the program names for "not run").
  function persist() {
    const slim = Object.assign({}, session, {
      name: '',
      edited: null,
      left: session.left.map(l => ({ id: l.id, reason: l.reason, text: l.reason === 'notrun' ? l.text : '' }))
    });
    store.set(KS, slim);
    store.set(KP, prefs);
  }

  // ---------- small helpers ----------

  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmt = Writer.fmtTime;
  const nowMins = () => { const d = new Date(); return d.getHours() * 60 + d.getMinutes(); };
  const minsOf = (ts) => { const d = new Date(ts); return d.getHours() * 60 + d.getMinutes(); };
  const guessMeal = (m) => (m < 630 ? 'breakfast' : (m < 870 ? 'lunch' : 'snack'));
  const plural = (n, one, many) => n + ' ' + (n === 1 ? one : many);

  const LAB = {
    q: [['smooth', 'Followed every step'], ['some', 'A few reminders']],
    h: [['self', 'On their own'], ['prompt', 'With reminders'], ['no', 'Not today']],
    t: [['went', 'Sat and went'], ['tried', 'Sat, nothing yet'], ['nosit', 'Didn’t sit']],
    m: [['breakfast', 'Breakfast'], ['lunch', 'Lunch'], ['snack', 'Snack']],
    a: [['all', 'All'], ['most', 'Most'], ['some', 'Some'], ['bit', 'A bit']],
    s: [['great', 'Great', '#0F766E'], ['growing', 'Progress', '#1D5FA8'], ['practicing', 'Practicing', '#B45309'], ['skip', 'Leave out', '#4B5563']]
  };
  const lab = (list, k) => { const f = list.find(o => o[0] === k); return f ? f[1] : ''; };

  const ICON = (d, size) => `<svg width="${size || 22}" height="${size || 22}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
  const PATH = {
    sliders: '<path d="M4 21v-7"/><path d="M4 10V3"/><path d="M12 21v-9"/><path d="M12 8V3"/><path d="M20 21v-5"/><path d="M20 12V3"/><path d="M2 14h4"/><path d="M10 8h4"/><path d="M18 16h4"/>',
    lock: '<rect width="18" height="11" x="3" y="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>',
    drop: '<path d="M12 22a7 7 0 0 0 7-7c0-2-1-3.9-3-5.5s-3.5-4-4-6.5c-.5 2.5-2 4.9-4 6.5C6 11.1 5 13 5 15a7 7 0 0 0 7 7z"/>',
    meal: '<path d="M3 2v7c0 1.1.9 2 2 2h4a2 2 0 0 0 2-2V2"/><path d="M7 2v20"/><path d="M21 15V2a5 5 0 0 0-5 5v6c0 1.1.9 2 2 2h3Zm0 0v7"/>',
    pencil: '<path d="M12 20h9"/><path d="M16.376 3.622a1 1 0 0 1 3.002 3.002L7.368 18.635a2 2 0 0 1-.855.506l-2.872.838a.5.5 0 0 1-.62-.62l.838-2.872a2 2 0 0 1 .506-.854z"/>',
    x: '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',
    shield: '<path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z"/><path d="m9 12 2 2 4-4"/>',
    chevron: '<path d="m6 9 6 6 6-6"/>',
    refresh: '<path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/><path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16"/><path d="M8 16H3v5"/>',
    copy: '<rect width="14" height="14" x="8" y="8" rx="2" ry="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/>'
  };

  // ---------- derived ----------

  const sortedEntries = () => session.entries.slice().sort((a, b) => a.mins - b.mins);
  const currentNote = () => (session.edited !== null ? session.edited : Writer.build({
    items: session.items, entries: session.entries, name: session.name,
    pronoun: prefs.pronoun, length: prefs.length, seed: session.seed
  }));

  // ---------- building blocks ----------

  const chip = (o) => {
    const a = o.role === 'toggle' ? `aria-pressed="${!!o.on}"` : `role="radio" aria-checked="${!!o.on}"`;
    return `<button type="button" class="chip${o.sm ? ' sm' : ''}" ${a} style="--c:${o.color || '#0F766E'}" data-act="${o.act}" data-arg="${esc(o.arg)}">${esc(o.label)}</button>`;
  };

  const group = (id, label, key, opts, cur, color) =>
    `<div class="field"><div class="label" id="g-${id}">${label}</div><div class="chips" role="radiogroup" aria-labelledby="g-${id}">${
      opts.map(o => chip({ act: 'draft', arg: key + '=' + o[0], label: o[1], on: cur === o[0], color: color })).join('')
    }</div></div>`;

  const timeBlock = () =>
    `<div class="field"><div class="label">What time?</div><div class="timestep">
      <button type="button" class="stepbtn" aria-label="5 minutes earlier" data-act="tminus">−5</button>
      <div class="timebig">${fmt(ui.draft.mins)}</div>
      <button type="button" class="stepbtn" aria-label="5 minutes later" data-act="tplus">+5</button>
      <button type="button" class="stepbtn wide" data-act="tnow">Now</button></div></div>`;

  // ---------- views ----------

  function header() {
    const n = session.entries.length;
    return `<header class="topbar"><div><h1 class="brand">Wrap-Up</h1>
      <div class="sub">Session started ${fmt(minsOf(session.startedAt))} · ${plural(n, 'entry', 'entries')}</div></div>
      <button type="button" class="iconbtn" aria-label="Session setup" aria-expanded="${ui.setupOpen}" data-act="setup">${ICON(PATH.sliders)}</button></header>`;
  }

  function privacy() {
    return `<div class="privacy">${ICON(PATH.lock, 18)}<span>Stays on this device. No names, no accounts, nothing uploaded.</span></div>`;
  }

  function setupCard() {
    const rows = [
      ['sBath', 'Bathroom trips', 'Show the Bathroom button'],
      ['sHand', 'Hand washing', 'This client works on it. Turn off if it isn’t in their program.'],
      ['sToilet', 'Toilet training', 'This client is working on sitting and going'],
      ['sMeals', 'Meals and snacks', 'Show the Meal button']
    ];
    return `<section class="card" aria-label="Setup"><div><h2 class="card-title">This client’s routine</h2>
      <div class="small">Turn off anything that doesn’t apply, so the log never asks about it.</div></div>
      ${rows.map(r => `<button type="button" class="switchrow" role="switch" aria-checked="${!!prefs[r[0]]}" data-act="pref" data-arg="${r[0]}">
        <span><span class="sw-t">${r[1]}</span><span class="sw-s">${r[2]}</span></span><span class="track"><span class="knob"></span></span></button>`).join('')}
      <div class="note-box">${ICON(PATH.shield, 18)}<span>The note is written by built-in templates on this device. Nothing is sent anywhere, and the page is blocked from contacting any server.</span></div>
      ${prefs.foods.length ? `<button type="button" class="btn" data-act="clearfoods">Forget remembered foods (${prefs.foods.length})</button>` : ''}
      <button type="button" class="btn danger${ui.confirmWipe ? ' armed' : ''}" data-act="wipe">${ui.confirmWipe ? 'Tap again to erase everything' : 'Erase everything on this device'}</button>
    </section>`;
  }

  function tabs() {
    const defs = [['log', 'Log', session.entries.length ? String(session.entries.length) : ''], ['programs', 'Programs', session.parsed ? String(session.items.length) : ''], ['note', 'Note', '']];
    return `<div class="tabs" role="tablist" aria-label="Sections">${defs.map(d =>
      `<button type="button" class="tab" role="tab" aria-selected="${ui.tab === d[0]}" data-act="tab" data-arg="${d[0]}"><span>${d[1]}</span>${d[2] ? `<span class="badge">${d[2]}</span>` : ''}</button>`).join('')}</div>`;
  }

  // ----- Log -----

  function logPane() {
    return `<div class="stack" style="display:flex;flex-direction:column;gap:14px">${ui.composer ? composer() : actions()}${timeline()}</div>`;
  }

  function lastOf(kind) {
    const a = session.entries.filter(e => e.kind === kind).sort((x, y) => y.mins - x.mins);
    return a.length ? 'Last: ' + fmt(a[0].mins) : 'Not yet today';
  }

  function actions() {
    return `<div class="actions">
      ${prefs.sBath ? `<button type="button" class="action bath" data-act="openbath">${ICON(PATH.drop, 30)}<span><span class="a-t">Bathroom</span><span class="a-s">${lastOf('bathroom')}</span></span></button>` : ''}
      ${prefs.sMeals ? `<button type="button" class="action meal" data-act="openmeal">${ICON(PATH.meal, 30)}<span><span class="a-t">Meal or snack</span><span class="a-s">${lastOf('meal')}</span></span></button>` : ''}
      <button type="button" class="action note" data-act="opennote">${ICON(PATH.pencil, 30)}<span><span class="a-t">Quick note</span><span class="a-s">Something for parents</span></span></button>
    </div>`;
  }

  function composer() {
    const d = ui.draft;
    if (ui.composer === 'bathroom') {
      return `<section class="card composer bath" aria-label="Log a bathroom trip"><h2 class="card-title">Log a bathroom trip</h2>
        ${timeBlock()}
        ${group('bq', 'How did it go?', 'bq', LAB.q, d.bq, '#1D5FA8')}
        ${prefs.sHand ? group('bh', 'Hand washing', 'bh', LAB.h, d.bh, '#1D5FA8') +
          '<div class="hint" style="margin-top:-10px">“Not today” means it didn’t happen today. If hand washing isn’t part of their program, switch it off in setup.</div>' : ''}
        ${prefs.sToilet ? group('bt', 'Toilet', 'bt', LAB.t, d.bt, '#1D5FA8') : ''}
        <div class="btnrow"><button type="button" class="btn" data-act="cancel">Cancel</button>
        <button type="button" class="btn blue grow" data-act="savebath">Log bathroom trip</button></div></section>`;
    }
    if (ui.composer === 'meal') {
      const foods = d.foods.map((f, i) =>
        `<div class="foodrow"><div class="foodhead"><span>${esc(f.name)}</span>
          <button type="button" class="rm" aria-label="Remove ${esc(f.name)}" data-act="rmfood" data-arg="${i}">${ICON(PATH.x, 20)}</button></div>
          <div class="chips">${LAB.a.map(a => chip({ act: 'amt', arg: i + '|' + a[0], label: a[1], on: f.amt === a[0], color: '#0F766E', role: 'toggle', sm: true })).join('')}</div></div>`).join('');
      return `<section class="card composer meal" aria-label="Log a meal or snack"><h2 class="card-title">Log a meal or snack</h2>
        ${timeBlock()}
        ${group('mt', 'Which meal?', 'mt', LAB.m, d.mt, '#B45309')}
        <div class="field"><label class="label" for="foodq">What did they have?</label>
          <div class="addrow"><input class="in" id="foodq" data-key="foodq" type="text" value="${esc(d.q)}" placeholder="Type a food" autocomplete="off" autocapitalize="sentences" enterkeyhint="done">
          <button type="button" class="btn dark" data-act="addfood">Add</button></div>
          <div class="chips" id="sugg">${suggestions()}</div></div>
        ${d.foods.length ? `<div class="field"><div class="label">How much? Skip it if you’re not sure.</div>${foods}</div>` : ''}
        <div class="btnrow"><button type="button" class="btn" data-act="cancel">Cancel</button>
        <button type="button" class="btn amber grow" data-act="savemeal">Log meal</button></div></section>`;
    }
    return `<section class="card composer note" aria-label="Add a quick note"><div><h2 class="card-title">Add a quick note</h2>
        <div class="card-sub">The fun stuff your data software doesn’t capture. Behaviors are never added to the parent note, even if you type them.</div></div>
      <div class="field"><label class="label" for="fav">Favorite today (just the top one)</label>
        <input class="in" id="fav" data-key="fav" type="text" value="${esc(d.fav)}" placeholder="e.g. trampoline" autocomplete="off" enterkeyhint="next"></div>
      <div class="field"><label class="label" for="win">Something new they did</label>
        <input class="in" id="win" data-key="win" type="text" value="${esc(d.win)}" placeholder="e.g. high five" autocomplete="off" enterkeyhint="next"></div>
      <div class="field"><label class="label" for="ntext">Anything else for parents</label>
        <textarea class="ta" id="ntext" data-key="text" placeholder="Optional">${esc(d.text)}</textarea></div>
      <div class="btnrow"><button type="button" class="btn" data-act="cancel">Cancel</button>
      <button type="button" class="btn violet grow" id="savenote" data-act="savenote" ${noteDraftEmpty() ? 'disabled' : ''}>Add note</button></div></section>`;
  }

  const noteDraftEmpty = () => !(ui.draft && (ui.draft.fav.trim() || ui.draft.win.trim() || ui.draft.text.trim()));

  function suggestions() {
    const d = ui.draft;
    const q = d.q.trim().toLowerCase();
    const have = new Set(d.foods.map(f => f.name.toLowerCase()));
    const known = [];
    prefs.foods.concat(STARTER_FOODS).forEach(n => { if (!known.some(k => k.toLowerCase() === n.toLowerCase())) known.push(n); });
    let list = known.filter(n => !have.has(n.toLowerCase()) && (!q || n.toLowerCase().indexOf(q) !== -1)).slice(0, q ? 6 : 8);
    let html = '';
    if (q && !known.some(k => k.toLowerCase() === q) && !have.has(q)) {
      html += `<button type="button" class="chip" style="--c:#B45309" data-act="addfood">Add “${esc(d.q.trim())}”</button>`;
    }
    html += list.map(n => `<button type="button" class="chip" style="--c:#B45309" data-act="pickfood" data-arg="${esc(n)}">${esc(n)}</button>`).join('');
    const cap = q ? '' : (prefs.foods.length ? 'Your recent foods' : 'Ideas, or type your own');
    return (cap ? `<div class="hint" style="flex:1 0 100%">${cap}</div>` : '') + html;
  }

  function timeline() {
    const rows = sortedEntries().map(e => {
      let title, detail, cls;
      if (e.kind === 'bathroom') {
        title = 'Bathroom'; cls = 'bath';
        detail = [e.t ? lab(LAB.t, e.t) : '', lab(LAB.q, e.q === 'lots' ? 'some' : e.q), e.h ? 'Hand washing: ' + lab(LAB.h, e.h === 'skip' ? 'no' : e.h).toLowerCase() : ''].filter(Boolean).join(' · ');
      } else if (e.kind === 'meal') {
        title = lab(LAB.m, e.mt); cls = 'meal';
        detail = e.foods.length ? e.foods.map(f => f.name + (f.amt ? ' (' + lab(LAB.a, f.amt).toLowerCase() + ')' : '')).join(', ') : 'No foods listed';
      } else {
        title = 'Note'; cls = 'note';
        detail = [e.fav ? 'Favorite: ' + e.fav : '', e.win ? 'New: ' + e.win : '', e.text || ''].filter(Boolean).join(' · ');
      }
      return `<div class="tl-row"><div class="tl-time">${fmt(e.mins)}</div><div class="tl-main"><span class="tl-chip ${cls}">${esc(title)}</span>
        <div class="tl-detail">${esc(detail)}</div></div>
        <button type="button" class="rm" aria-label="Remove this entry" data-act="rm" data-arg="${e.id}">${ICON(PATH.x, 20)}</button></div>`;
    }).join('');
    return `<section class="card" aria-label="Today so far" style="gap:4px"><h2 class="card-title" style="font-size:20px">Today so far</h2>${
      rows ? `<div class="tl">${rows}</div>` : '<div class="empty">Nothing yet. When something happens, tap Bathroom or Meal. It takes two taps, and the time fills itself in.</div>'}</section>`;
  }

  // ----- Programs -----

  // The reader can miss programs (prose-only notes, unusual layouts). Adding one by hand is never a dead end.
  function addProgramCard() {
    const st = [['great', 'Great', '#0F766E'], ['growing', 'Progress', '#1D5FA8'], ['practicing', 'Practicing', '#B45309']];
    return `<section class="card" aria-label="Add a program"><div><h2 class="card-title" style="font-size:18px">Missing one?</h2>
      <div class="card-sub">Add a program the reader didn\u2019t find.</div></div>
      <div class="addrow"><input class="in" id="newprog" data-key="newprog" type="text" value="${esc(ui.newProg)}" placeholder="Program name, like Requesting" autocomplete="off" enterkeyhint="done">
      <button type="button" class="btn dark" id="addprogbtn" data-act="addprog" ${ui.newProg.trim() ? '' : 'disabled'}>Add</button></div>
      <div class="chips" role="radiogroup" aria-label="How did it go">${st.map(o => chip({ act: 'newstatus', arg: o[0], label: o[1], on: ui.newStatus === o[0], color: o[2], sm: true })).join('')}</div></section>`;
  }

  function programsPane() {
    if (!session.parsed) {
      return `<section class="card" aria-label="Paste your session summary"><div><h2 class="card-title">Paste your session summary</h2>
        <div class="card-sub">Copy it from your data software and paste it here. Only the programs are kept. Prompting notes, trial details, behaviors and anything not run stay out of the parent note.</div></div>
        <textarea class="ta tall" id="paste" data-key="paste" aria-label="Session summary" placeholder="Paste here">${esc(ui.paste)}</textarea>
        <div class="hint">Read on this device only. The sample text is made up.</div>
        <div class="btnrow"><button type="button" class="btn" data-act="sample">Use sample text</button>
        <button type="button" class="btn teal grow" id="readbtn" data-act="readit" ${ui.paste.trim() ? '' : 'disabled'}>Read it</button></div>
        <button type="button" class="btn" style="flex:none;width:100%" data-act="manual">No summary? Add programs by hand</button></section>`;
    }
    const progs = session.items.map(p =>
      `<div class="prog"><div class="prog-head"><div class="prog-name">${esc(p.name)}</div><div class="prog-res">${esc(p.result)}</div></div>
        <div class="chips status" role="radiogroup" aria-label="How did ${esc(p.name)} go">${LAB.s.map(o => chip({ act: 'status', arg: p.id + '|' + o[0], label: o[1], on: p.status === o[0], color: o[2], sm: true })).join('')}</div>
        ${p.sure === false ? '<div class="hint warn">Not sure this is a program. Check it, or tap Leave out.</div>' : ''}</div>`).join('');

    const withheld = Writer.withheld(session.entries).map(e => ({ id: 'n' + e.id, reason: 'behavior', text: 'Quick note: ' + [e.fav, e.win, e.text].filter(Boolean).join(' · ') }));
    const left = session.left.concat(withheld);
    const groups = [['behavior', 'Behaviors'],
      ['held', 'Held back: calming skills', 'A score on these shows a hard moment happened, so they stay out unless you tap Put back.'],
      ['mastered', 'Mastered or maintained'], ['notrun', 'Not run or no data'], ['details', 'Other details']];
    const leftHtml = left.length ? `<div class="left"><button type="button" class="left-toggle" aria-expanded="${ui.showLeft}" data-act="toggleleft">
        <span class="l">${ICON(PATH.lock, 18)}<span>Kept out of the parent note (${left.length})</span></span>${ICON(PATH.chevron, 18)}</button>
        ${ui.showLeft ? groups.map(g => {
          const rows = left.filter(l => l.reason === g[0]);
          if (!rows.length) return '';
          return `<div class="left-group">${g[1]} (${rows.length})</div>${g[2] ? '<div class="hint">' + g[2] + '</div>' : ''}` + rows.map(l =>
            `<div class="left-row"><div class="left-text${l.text ? '' : ' dim'}">${l.text ? esc(l.text) : 'Hidden after reload'}</div>
            ${l.text ? `<button type="button" class="pill" data-act="putback" data-arg="${l.id}">Put back</button>` : ''}</div>`).join('');
        }).join('') + '<div class="hint" style="margin-top:8px">Only on your screen. These never appear in the parent note.</div>' : ''}</div>` : '';

    return `<div class="stack" style="display:flex;flex-direction:column;gap:12px">
      <div class="note-head"><h2 class="card-title">Check these</h2><div class="small">${plural(session.items.length, 'program found', 'programs found')} · read with ${session.readBy === 'model' ? 'learned model + rules' : 'rules'}</div></div>
      ${session.items.length ? progs : '<div class="card"><div class="small">No programs found in that text. Check what was pasted, or add them below.</div></div>'}
      ${addProgramCard()}
      ${leftHtml}
      <div class="btnrow"><button type="button" class="btn" data-act="pastenew">Paste again</button>
      <button type="button" class="btn teal grow" data-act="gonote">Write my note</button></div></div>`;
  }

  // ----- Note -----

  function notePane() {
    const note = currentNote();
    const incl = session.items.filter(p => p.status !== 'skip').length;
    const nb = session.entries.filter(e => e.kind === 'bathroom').length;
    const nm = session.entries.filter(e => e.kind === 'meal').length;
    const nn = session.entries.filter(e => e.kind === 'note').length - Writer.withheld(session.entries).length;
    const leftN = session.left.length + Writer.withheld(session.entries).length;
    const radio = (act, opts, cur) => opts.map(o => chip({ act: act, arg: o[0], label: o[1], on: cur === o[0], color: '#0F766E' })).join('');
    return `<div class="stack" style="display:flex;flex-direction:column;gap:14px">
      <section class="card" aria-label="Note settings">
        <div class="field"><div class="label" id="g-pro">Pronoun</div><div class="chips" role="radiogroup" aria-labelledby="g-pro">${radio('pronoun', [['he', 'He'], ['she', 'She'], ['they', 'They']], prefs.pronoun)}</div></div>
        <div class="field"><label class="label" for="firstname">First name (optional, never saved)</label>
          <input class="in" id="firstname" data-key="name" type="text" value="${esc(session.name)}" placeholder="Leave blank to say “your child”" autocomplete="off"></div>
        <div class="field"><div class="label" id="g-len">Length</div><div class="chips" role="radiogroup" aria-labelledby="g-len">${radio('length', [['short', 'Short'], ['standard', 'Standard']], prefs.length)}</div></div>
      </section>
      <section class="card note-card" aria-label="Note for parents">
        <div class="note-head"><h2 class="card-title">Note for parents</h2>
          <button type="button" class="pill" data-act="reword">${ICON(PATH.refresh, 16)}Reword</button></div>
        <textarea class="ta note-ta" id="notebox" data-key="notebox" aria-label="Note for parents" placeholder="Log something or read your summary, and your note will appear here.">${esc(note)}</textarea>
        <div class="hint">You can edit the text. Changing the pronoun, name, length or wording starts the note over.</div>
        <button type="button" class="btn copy${ui.copied ? ' done' : ''}" id="copybtn" data-act="copy" ${note ? '' : 'disabled'}>${ICON(PATH.copy)}<span>${ui.copied ? 'Copied' : 'Copy note'}</span></button>
        ${ui.copyFailed ? '<div class="err">This browser blocked copying. Select the text above and copy it by hand.</div>' : ''}
      </section>
      <section class="card" aria-label="What is in this note"><div class="label">What’s in this note</div>
        <div class="tagrow"><span class="tag">${plural(incl, 'program', 'programs')}</span><span class="tag">${plural(nb, 'bathroom trip', 'bathroom trips')}</span>
        <span class="tag">${plural(nm, 'meal', 'meals')}</span><span class="tag">${plural(Math.max(0, nn), 'note', 'notes')}</span></div>
        <div class="small">${leftN ? plural(leftN, 'line was', 'lines were') + ' kept out of the note.' : 'Nothing was kept out.'}</div></section>
      <button type="button" class="btn danger${ui.confirmDone ? ' armed' : ''}" style="flex:none;width:100%;min-height:56px" data-act="done">${ui.confirmDone ? 'Tap again to clear everything' : 'Done with this client: clear session'}</button>
    </div>`;
  }

  function view() {
    const pane = ui.tab === 'log' ? logPane() : (ui.tab === 'programs' ? programsPane() : notePane());
    return `<div class="col">${header()}${privacy()}${ui.setupOpen ? setupCard() : ''}${tabs()}<main role="tabpanel">${pane}</main></div>`;
  }

  function render() {
    app.innerHTML = view();
    if (ui.focus) {
      const el = document.getElementById(ui.focus);
      ui.focus = null;
      if (el) el.focus();
    }
  }

  function commit() { persist(); render(); }

  // ---------- actions ----------

  const addEntry = (e) => {
    session.entries.push(Object.assign({ id: session.nextId++ }, e));
    ui.composer = null; ui.draft = null;
    session.edited = null;
    commit();
  };

  const rememberFoods = (names) => {
    const seen = new Set();
    prefs.foods = names.concat(prefs.foods).filter(n => { const k = n.toLowerCase(); if (seen.has(k)) return false; seen.add(k); return true; }).slice(0, 30);
  };

  const addFoodByName = (raw) => {
    const v = String(raw || '').trim();
    if (!v) return;
    const name = v.charAt(0).toUpperCase() + v.slice(1);
    if (!ui.draft.foods.some(f => f.name.toLowerCase() === name.toLowerCase())) ui.draft.foods.push({ name: name, amt: '' });
    ui.draft.q = '';
    ui.focus = 'foodq';
    render();
  };

  const ACT = {
    tab(arg) { ui.tab = arg; ui.composer = null; ui.draft = null; commit(); },
    setup() { ui.setupOpen = !ui.setupOpen; render(); },
    pref(arg) { prefs[arg] = !prefs[arg]; commit(); },
    clearfoods() { prefs.foods = []; commit(); },
    pronoun(arg) { prefs.pronoun = arg; session.edited = null; ui.copied = false; commit(); },
    length(arg) { prefs.length = arg; session.edited = null; ui.copied = false; commit(); },

    openbath() { ui.composer = 'bathroom'; ui.draft = { mins: nowMins(), bq: 'smooth', bh: 'self', bt: 'went' }; render(); },
    openmeal() { const m = nowMins(); ui.composer = 'meal'; ui.draft = { mins: m, mt: guessMeal(m), foods: [], q: '' }; render(); },
    opennote() { ui.composer = 'note'; ui.draft = { fav: '', win: '', text: '' }; render(); },
    cancel() { ui.composer = null; ui.draft = null; render(); },
    draft(arg) { const i = arg.indexOf('='); ui.draft[arg.slice(0, i)] = arg.slice(i + 1); render(); },
    tminus() { ui.draft.mins = (ui.draft.mins + 1435) % 1440; render(); },
    tplus() { ui.draft.mins = (ui.draft.mins + 5) % 1440; render(); },
    tnow() { ui.draft.mins = nowMins(); render(); },

    savebath() {
      const d = ui.draft;
      addEntry({ kind: 'bathroom', mins: d.mins, q: d.bq, h: prefs.sHand ? d.bh : '', t: prefs.sToilet ? d.bt : '' });
    },
    savemeal() {
      const d = ui.draft;
      rememberFoods(d.foods.map(f => f.name));
      addEntry({ kind: 'meal', mins: d.mins, mt: d.mt, foods: d.foods });
    },
    savenote() {
      const d = ui.draft;
      if (noteDraftEmpty()) return;
      addEntry({ kind: 'note', mins: nowMins(), fav: d.fav.trim(), win: d.win.trim(), text: d.text.trim(), force: false });
    },
    rm(arg) { session.entries = session.entries.filter(e => String(e.id) !== arg); session.edited = null; commit(); },

    pickfood(arg) { addFoodByName(arg); },
    addfood() { addFoodByName(ui.draft.q); },
    rmfood(arg) { ui.draft.foods.splice(parseInt(arg, 10), 1); render(); },
    amt(arg) {
      const p = arg.split('|');
      const f = ui.draft.foods[parseInt(p[0], 10)];
      if (f) f.amt = f.amt === p[1] ? '' : p[1];
      render();
    },

    sample() { ui.paste = window.SAMPLE_SUMMARY || ''; render(); },
    readit() {
      if (!ui.paste.trim()) return;
      const out = readSummary(ui.paste);
      session.items = out.result.items; session.left = out.result.left; session.readBy = out.by; session.parsed = true;
      session.edited = null; ui.showLeft = false; ui.copied = false;
      commit();
    },
    status(arg) {
      const p = arg.split('|');
      session.items = session.items.map(it => it.id === p[0] ? Object.assign({}, it, { status: p[1] }) : it);
      session.edited = null; ui.copied = false;
      commit();
    },
    toggleleft() { ui.showLeft = !ui.showLeft; render(); },
    putback(arg) {
      if (arg.charAt(0) === 'n') {
        const id = arg.slice(1);
        session.entries = session.entries.map(e => String(e.id) === id ? Object.assign({}, e, { force: true }) : e);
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
      const name = v.charAt(0).toUpperCase() + v.slice(1);
      session.items.push({ id: 'p' + (session.nextItem++), name: name, result: 'added by you', pct: null, status: ui.newStatus, sure: true });
      ui.newProg = ''; ui.focus = 'newprog'; session.edited = null; ui.copied = false;
      commit();
    },
    pastenew() { session.parsed = false; session.items = []; session.left = []; session.edited = null; commit(); },
    gonote() { ui.tab = 'note'; commit(); },

    reword() { session.seed += 1; session.edited = null; ui.copied = false; commit(); },
    copy() { copyNote(); },
    done() {
      if (!ui.confirmDone) { ui.confirmDone = true; render(); return; }
      session = newSession(); ui.tab = 'log'; ui.composer = null; ui.draft = null; ui.paste = ''; ui.showLeft = false;
      ui.copied = false; ui.copyFailed = false; ui.confirmDone = false;
      commit();
    },
    wipe() {
      if (!ui.confirmWipe) { ui.confirmWipe = true; render(); return; }
      store.del(KS); store.del(KP);
      session = newSession(); prefs = defaultPrefs();
      ui.tab = 'log'; ui.composer = null; ui.draft = null; ui.paste = ''; ui.setupOpen = false; ui.showLeft = false;
      ui.copied = false; ui.copyFailed = false; ui.confirmWipe = false; ui.confirmDone = false;
      render();
    }
  };

  function copyNote() {
    const ta = document.getElementById('notebox');
    const text = ta ? ta.value : currentNote();
    if (!text) return;
    const done = (ok) => { ui.copied = ok; ui.copyFailed = !ok; render(); };
    const fallback = () => {
      try {
        const box = document.getElementById('notebox');
        box.focus(); box.select(); box.setSelectionRange(0, box.value.length);
        done(document.execCommand('copy'));
      } catch (e) { done(false); }
    };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(() => done(true), fallback);
    } else {
      fallback();
    }
  }

  // ---------- events ----------

  app.addEventListener('click', (e) => {
    const el = e.target.closest('[data-act]');
    if (!el || el.disabled) return;
    const act = el.getAttribute('data-act');
    if (act !== 'done' && ui.confirmDone) ui.confirmDone = false;
    if (act !== 'wipe' && ui.confirmWipe) ui.confirmWipe = false;
    const fn = ACT[act];
    if (fn) fn(el.getAttribute('data-arg'));
  });

  // Typing never re-renders the screen, so the keyboard stays open and the caret stays put.
  app.addEventListener('input', (e) => {
    const t = e.target;
    const k = t.getAttribute && t.getAttribute('data-key');
    if (!k) return;
    const v = t.value;
    if (k === 'paste') {
      ui.paste = v;
      const b = document.getElementById('readbtn');
      if (b) b.disabled = !v.trim();
    } else if (k === 'newprog') {
      ui.newProg = v;
      const b = document.getElementById('addprogbtn');
      if (b) b.disabled = !v.trim();
    } else if (k === 'foodq') {
      ui.draft.q = v;
      const s = document.getElementById('sugg');
      if (s) s.innerHTML = suggestions();
    } else if (k === 'fav' || k === 'win' || k === 'text') {
      ui.draft[k] = v;
      const b = document.getElementById('savenote');
      if (b) b.disabled = noteDraftEmpty();
    } else if (k === 'name') {
      session.name = v; session.edited = null; ui.copied = false;
      const box = document.getElementById('notebox');
      if (box) box.value = currentNote();
      refreshCopy();
    } else if (k === 'notebox') {
      session.edited = v; ui.copied = false;
      refreshCopy();
    }
  });

  app.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && e.target && e.target.id === 'foodq') {
      e.preventDefault();
      ACT.addfood();
    } else if (e.key === 'Enter' && e.target && e.target.id === 'newprog') {
      e.preventDefault();
      ACT.addprog();
    }
  });

  function refreshCopy() {
    const b = document.getElementById('copybtn');
    if (!b) return;
    b.classList.remove('done');
    b.disabled = !(document.getElementById('notebox') || {}).value;
    const s = b.querySelector('span');
    if (s) s.textContent = 'Copy note';
  }

  render();
  persist();
})();
