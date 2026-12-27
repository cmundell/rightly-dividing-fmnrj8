'use strict';
/* Reading and the core of the app: the text, cross-references, search, word study, the word card, highlights and tags, commentary, topics, the notes list, the trail and study sheets.
   Merged in 3.15 from the per-release layers (app.js, v3.js), kept in their original order: later
   sections still extend earlier ones by wrapping window.X. */

// =====================================================================================================
// from app.js
// =====================================================================================================
/* global tsk, makeRefParser */

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const state = {
  books: [],
  parse: null,
  settings: { tr: 'kjv', theme: 'light', fs: 19, split: 56, expandAll: false },
  bookmarks: [], // [{id, added}]
  notes: {}, // {verseId: text}
  cur: { book: 1, ch: 1, sel: null, range: null },
  chapter: null,
  xref: null,
  history: [],
  hIndex: -1,
  search: { q: '', results: [], total: 0 },
};

// ---------- persistence ----------
let saveTimer;
const pendingKeys = new Set();
function saveUser(keys) {
  for (const k of keys || ['settings', 'bookmarks', 'notes', 'last']) pendingKeys.add(k);
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    const patch = {};
    const ks = [...pendingKeys];
    pendingKeys.clear();
    for (const k of ks) {
      if (k === 'last') patch.last = { book: state.cur.book, ch: state.cur.ch, sel: state.cur.sel };
      else patch[k] = state[k];
    }
    tsk.userSet(patch);
  }, 300);
}

function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toast.t);
  toast.t = setTimeout(() => (t.hidden = true), 1800);
}
// a toast with an Undo button, for things that were easy to tap by mistake
function toastUndo(msg, undo) {
  const t = $('#toast');
  t.innerHTML = `${esc(msg)} <button class="toast-undo">Undo</button>`;
  t.hidden = false;
  $('.toast-undo', t).onclick = () => { t.hidden = true; undo(); };
  clearTimeout(toast.t);
  toast.t = setTimeout(() => (t.hidden = true), 5000);
}

// Translation used for data queries ("both" reads KJV for anchors/search/previews)
const dataTr = () => 'kjv'; // v3 is KJV-only
const trLabel = () => dataTr().toUpperCase();

// ---------- settings ----------
function applySettings() {
  const s = state.settings;
  document.documentElement.dataset.theme = s.theme;
  document.documentElement.style.setProperty('--fs', `${s.fs}px`);
  $('#reader').style.flexBasis = `${s.split}%`;
  $('#study').style.flexBasis = `${100 - s.split}%`;
  $$('.seg button').forEach((b) => b.classList.toggle('on', b.dataset.tr === s.tr));
}

function setFont(delta) {
  state.settings.fs = delta === 0 ? 19 : Math.min(30, Math.max(14, state.settings.fs + delta));
  applySettings();
  saveUser(['settings']);
}

async function setTranslation(tr) {
  if (state.settings.tr === tr) return;
  state.settings.tr = tr;
  applySettings();
  saveUser(['settings']);
  await renderChapter();
  if (state.cur.sel) await showRefs(state.cur.sel);
  if (state.search.q) runSearch(state.search.q);
  renderMarks();
}

// ---------- navigation ----------
function fillChapters() {
  const b = state.books[state.cur.book - 1];
  const sel = $('#chapSel');
  sel.innerHTML = '';
  for (let i = 1; i <= b.chapters; i++) sel.add(new Option(String(i), String(i)));
  sel.value = String(state.cur.ch);
  $('#bookSel').value = String(state.cur.book);
}

function pushHistory() {
  const entry = { book: state.cur.book, ch: state.cur.ch, sel: state.cur.sel, range: state.cur.range };
  const top = state.history[state.hIndex];
  if (top && top.book === entry.book && top.ch === entry.ch && top.sel === entry.sel) return;
  state.history = state.history.slice(0, state.hIndex + 1);
  state.history.push(entry);
  if (state.history.length > 200) state.history.shift();
  state.hIndex = state.history.length - 1;
  updateHistoryButtons();
}

function updateHistoryButtons() {
  $('#btnBack').disabled = state.hIndex <= 0;
  $('#btnFwd').disabled = state.hIndex >= state.history.length - 1;
}

async function stepHistory(d) {
  const i = state.hIndex + d;
  if (i < 0 || i >= state.history.length) return;
  state.hIndex = i;
  const h = state.history[i];
  await go({ book: h.book, ch: h.ch, selId: h.sel, range: h.range }, { push: false });
  updateHistoryButtons();
}

/**
 * Navigate to a location.
 * loc: {book, ch, vs?, vsEnd?} or {id, endId?} or {book, ch, selId}
 */
async function go(loc, { push = true } = {}) {
  let book, ch, selId = null, range = null;
  if (loc.id) {
    const l = await tsk.locate(loc.id);
    book = l.book; ch = l.ch; selId = loc.id;
    if (loc.endId && loc.endId !== loc.id) range = [loc.id, loc.endId];
  } else {
    book = loc.book; ch = loc.ch;
    if (loc.selId) selId = loc.selId;
    else if (loc.vs) {
      selId = await tsk.verseId(book, ch, loc.vs);
      if (loc.vsEnd && loc.vsEnd > loc.vs) range = [selId, await tsk.verseId(book, ch, loc.vsEnd)];
    }
    if (loc.range) range = loc.range;
  }
  const changed = book !== state.cur.book || ch !== state.cur.ch || !state.chapter;
  state.cur = { book, ch, sel: selId, range };
  if (multi.ids.size && (changed || !multi.ids.has(selId))) clearMulti();
  if (changed) {
    fillChapters();
    await renderChapter();
  } else {
    markSelection();
  }
  if (selId) {
    scrollToVerse(selId);
    await showRefs(selId);
  } else {
    $('#reader').scrollTop = 0;
    renderRefsPlaceholder();
  }
  if (push) pushHistory();
  saveUser(['last']);
}

async function stepChapter(d) {
  let { book, ch } = state.cur;
  ch += d;
  if (ch < 1) {
    if (book === 1) return;
    book -= 1;
    ch = state.books[book - 1].chapters;
  } else if (ch > state.books[book - 1].chapters) {
    if (book === 66) return;
    book += 1;
    ch = 1;
  }
  await go({ book, ch });
}

// ---------- reader ----------
async function renderChapter() {
  const { book, ch } = state.cur;
  const both = false; // v3 is KJV-only
  const data = both ? await tsk.parallel(book, ch) : await tsk.chapter(book, ch, dataTr());
  state.chapter = data;
  const multi = state.books[book - 1].chapters > 1;
  const html = [
    `<div class="chapter-head"><h1>${esc(book === 19 ? 'Psalm' : data.name)}${multi ? ' ' + data.ch : ''}</h1><span class="tr">${both ? 'KJV · BSB' : trLabel()}</span></div>`,
  ];
  if (both) html.push('<div class="pcols"><span>KING JAMES VERSION</span><span>BEREAN STANDARD BIBLE</span></div>');
  for (const v of data.verses) {
    const body = both
      ? `<div class="kjvcol">${esc(v.kjv)}${markIcons(v.id)}</div><div class="bsbcol">${esc(v.bsb)}</div>`
      : `${window.v33Text ? window.v33Text(v) : esc(v.text)}${markIcons(v.id)}`;
    html.push(`<div class="verse${both ? ' par' : ''}${v.para ? ' para' : ''}${v.hasRefs ? '' : ' norefs'}" id="v${v.id}" data-id="${v.id}"><span class="vn">${v.vs}</span>${body}</div>`);
  }
  $('#readerInner').classList.toggle('wide', both);
  const prev = !(book === 1 && ch === 1);
  const next = !(book === 66 && ch === 22);
  html.push(
    `<div class="chapter-foot"><button data-step="-1" ${prev ? '' : 'disabled'}>&#8249; Previous chapter</button><button data-step="1" ${next ? '' : 'disabled'}>Next chapter &#8250;</button></div>`
  );
  $('#readerInner').innerHTML = html.join('');
  markSelection();
  if (window.v3AfterChapter) window.v3AfterChapter(); // paint highlights onto the new verses
}


function refreshMarkIcons(id) {
  const el = document.getElementById(`v${id}`);
  if (!el) return;
  const old = $('.marks', el);
  if (old) old.remove();
  ($('.kjvcol', el) || el).insertAdjacentHTML('beforeend', markIcons(id));
}

// Several verses at once: click (or tap) more verses while the verse bar is open, or Ctrl+click. A highlight then colours them all.
const multi = { ids: new Set(), mode: false };
const hlTargets = (id) => (multi.ids.size > 1 && multi.ids.has(id) ? [...multi.ids].sort((a, b) => a - b) : [id]);
function highlightSelected(id, color) {
  const ids = hlTargets(id);
  ids.forEach((i) => setHighlight(i, color));
  // verses highlighted together stay together in the Notes list, whether or not they are neighbours
  const g = ids.length > 1 && color ? Date.now().toString(36) : null;
  ids.forEach((i) => { if (g) state.hlGroups[i] = g; else delete state.hlGroups[i]; });
  saveUser(['hlGroups']);
  return ids.length;
}
// a tap on a verse is answered at once: a short pulse on the verse, and a light buzz where the phone allows it
// (iPhone web apps cannot vibrate; Android ones can)
function tapFeedback(el) {
  if (!window.matchMedia('(pointer: coarse)').matches) return;
  el.classList.remove('tap-pulse');
  void el.offsetWidth; // restart the animation
  el.classList.add('tap-pulse');
  setTimeout(() => el.classList.remove('tap-pulse'), 400);
  try { if (navigator.vibrate) navigator.vibrate(12); } catch { /* not allowed here */ }
}
function deselectVerse() {
  clearMulti();
  state.cur.sel = null;
  state.cur.range = null;
  markSelection();
  renderRefsPlaceholder();
  document.dispatchEvent(new CustomEvent('deselect'));
}
function clearMulti() {
  multi.ids.clear();
  multi.mode = false;
  markSelection();
  document.dispatchEvent(new CustomEvent('multisel'));
}
function toggleMulti(id) {
  if (!multi.ids.size && state.cur.sel) multi.ids.add(state.cur.sel);
  if (multi.ids.has(id) && multi.ids.size > 1) {
    multi.ids.delete(id);
    if (id === state.cur.sel) {
      state.cur.sel = Math.max(...multi.ids);
      showRefs(state.cur.sel);
    }
  } else if (!multi.ids.has(id)) {
    multi.ids.add(id);
    state.cur.sel = id;
    showRefs(id);
  }
  state.cur.range = null;
  markSelection();
  document.dispatchEvent(new CustomEvent('multisel'));
}

function markSelection() {
  const { sel, range } = state.cur;
  $$('.verse').forEach((el) => {
    const id = Number(el.dataset.id);
    el.classList.toggle('sel', id === sel);
    el.classList.toggle('msel', multi.ids.size > 1 && multi.ids.has(id) && id !== sel);
    el.classList.toggle('range', !!range && id >= range[0] && id <= range[1] && id !== sel);
  });
}

function scrollToVerse(id) {
  const el = document.getElementById(`v${id}`);
  if (!el) return;
  const r = $('#reader');
  const top = el.offsetTop - r.clientHeight * 0.25;
  r.scrollTop = Math.max(0, top);
}

// ---------- cross-references ----------
function renderRefsPlaceholder() {
  $('#pane-refs').innerHTML =
    '<div class="empty">Click any verse to see its Treasury of Scripture Knowledge cross-references.<br><br>Verse numbers in <b style="color:var(--accent)">red</b> have entries.</div>';
}

function highlightAnchors(text, groups) {
  const lower = text.toLowerCase();
  const spans = [];
  let from = 0;
  groups.forEach((g, gi) => {
    const a = (g.anchor || '').trim().toLowerCase();
    if (!a || a.length >= lower.length * 0.9) return;
    let at = lower.indexOf(a, from);
    if (at < 0) at = lower.indexOf(a);
    if (at < 0) return;
    const end = at + a.length;
    if (spans.some((s) => at < s.end && end > s.start)) return;
    spans.push({ start: at, end, gi });
    from = end;
  });
  spans.sort((x, y) => x.start - y.start);
  let out = '';
  let pos = 0;
  for (const s of spans) {
    out += esc(text.slice(pos, s.start));
    out += `<mark data-g="${s.gi}">${esc(text.slice(s.start, s.end))}<sup>${s.gi + 1}</sup></mark>`;
    pos = s.end;
  }
  return out + esc(text.slice(pos));
}

async function showRefs(id) {
  const x = await tsk.xrefs(id, dataTr());
  state.xref = x;
  const pane = $('#pane-refs');
  const v = x.verse;
  const html = [];
  // 1.7.20: the study tools, where you study
  html.push(`<div class="stools"><button data-act="toolCompare">Compare</button><button data-act="toolOtnt">OT in the New</button><button data-act="toolMethods">Study methods</button></div>`);
  html.push(`<div class="xhead"><h2>${esc(v.label)}</h2>`);
  html.push(`<div class="sub">${x.groups.length} keyword${x.groups.length === 1 ? '' : 's'} · ${x.total} reference${x.total === 1 ? '' : 's'}</div>`);
  html.push(`<div class="vtext">${highlightAnchors(v.text, x.groups)}</div>`);
  // where the New Testament quotes this verse (UBS Parallel Passages, as in Old Testament in the New)
  if (typeof fulfilledData === 'function') {
    try {
      const pairs = await fulfilledData();
      const hits = [];
      pairs.forEach((p, i) => { if (p.ot.some((o) => id >= o.s && id <= o.e) && !hits.some((h) => h.label === p.nt.label)) hits.push({ i, label: p.nt.label }); });
      if (hits.length) html.push(`<div class="vquoted">Quoted in the New Testament: ${hits.map((h) => `<button data-flpair="${h.i}">${esc(h.label)} &#8250;</button>`).join(' ')}</div>`);
    } catch { /* the list is extra */ }
  }
  // what you can do with the verse: the everyday ones first, the rest under More
  html.push(`<div class="actions">
      <button data-act="copy">Copy verse</button>
      <button data-act="vaMore" class="va-more-btn" aria-haspopup="true" aria-expanded="false">More &#8943;</button>
      <div class="va-menu" hidden>
        <button data-act="copyRefs">Copy references</button>
        <button data-act="expandAll" class="${state.settings.expandAll ? 'on' : ''}">Show verse text for all references</button>
        <button data-act="compare">Compare with other passages…</button>
        <a class="va-link" href="${blbUrl(v.label)}" target="_blank" rel="noopener" title="Opens in your web browser (needs the internet)">Commentary at Blue Letter Bible ↗</a>
      </div>
      <div class="va-plain"><button data-act="expandAll" class="${state.settings.expandAll ? 'on' : ''}">${state.settings.expandAll ? 'Hide verse text' : 'Show verse text'}</button><button data-act="compare">Compare…</button><a class="va-link" href="${blbUrl(v.label)}" target="_blank" rel="noopener">Blue Letter Bible ↗</a></div>
    </div>`);
  html.push(`<textarea class="note" placeholder="Your notes on ${esc(v.label)}…" data-id="${id}">${esc(state.notes[id] || '')}</textarea></div>`);
  if (!x.groups.length) html.push('<div class="empty">No TSK entries for this verse.</div>');
  x.groups.forEach((g, gi) => {
    html.push(`<div class="grp" id="g${gi}" data-gi="${gi}">
      <div class="kw"><span>${gi + 1}. ${esc(g.anchor || '(whole verse)')}</span><span class="n">${g.refs.length}</span>
      <button class="exp" data-gi="${gi}">${state.settings.expandAll ? 'hide text' : 'show text'}</button></div>
      <div class="body"></div></div>`);
  });
  if (x.referencedBy.length) {
    html.push(`<details class="back"><summary>Referenced from ${x.referencedBy.length} other verse${x.referencedBy.length === 1 ? '' : 's'}</summary>
      <div class="refs">${x.referencedBy.map(chip).join('')}</div></details>`);
  }
  pane.innerHTML = html.join('');
  pane.scrollTop = 0;
  for (let gi = 0; gi < x.groups.length; gi++) renderGroupBody(gi, state.settings.expandAll);
  loadWords(id);
  if (window.v3OnVerse) window.v3OnVerse(id, x);
  if (!['words', 'topics'].includes(state.tab)) switchTab('refs');
}

function chip(r) {
  return `<span class="ref" data-s="${r.start}" data-e="${r.end}">${esc(r.label)}</span>`;
}

async function renderGroupBody(gi, expanded) {
  const g = state.xref.groups[gi];
  const box = $(`#g${gi} .body`);
  const btn = $(`#g${gi} .exp`);
  if (!box) return;
  btn.textContent = expanded ? 'hide text' : 'show text';
  box.dataset.expanded = expanded ? '1' : '';
  if (!expanded) {
    box.innerHTML = `<div class="refs">${g.refs.map(chip).join('')}</div>`;
    return;
  }
  const xr = state.xref;
  const rows = await Promise.all(g.refs.map((r) => tsk.passage(r.start, Math.min(r.end, r.start + 7), dataTr())));
  if (state.xref !== xr) return; // user moved on
  box.innerHTML = `<div class="reflist">${g.refs
    .map((r, i) => {
      const p = rows[i];
      const multi = p.verses.length > 1;
      const txt = p.verses.map((v) => (multi ? `<sup>${v.vs}</sup>` : '') + esc(v.text)).join(' ');
      const more = r.end > r.start + 7 ? ' …' : '';
      return `<div class="refrow">${chip(r)}${txt}${more}</div>`;
    })
    .join('')}</div>`;
}

// ---------- hover preview ----------
let previewFor = null;
async function showPreview(el, ev) {
  const s = Number(el.dataset.s), e = Number(el.dataset.e);
  const key = `${s}-${e}`;
  previewFor = key;
  const p = await tsk.passage(s, e, dataTr());
  if (previewFor !== key) return;
  const multi = p.verses.length > 1;
  const box = $('#preview');
  box.innerHTML = `<div class="lab">${esc(p.label)}</div>${p.verses.map((v) => (multi ? `<sup>${v.vs}</sup>` : '') + esc(v.text)).join(' ')}${p.truncated ? ' …' : ''}`;
  box.hidden = false;
  const r = el.getBoundingClientRect();
  const w = Math.min(460, window.innerWidth - 20);
  let left = Math.min(r.left, window.innerWidth - w - 10);
  box.style.left = `${Math.max(10, left)}px`;
  box.style.top = '0px';
  const h = box.offsetHeight;
  const below = r.bottom + 6;
  box.style.top = `${below + h > window.innerHeight - 10 ? Math.max(10, r.top - h - 6) : below}px`;
}
function hidePreview() {
  previewFor = null;
  $('#preview').hidden = true;
}

// ---------- search ----------
function hiliteTerms(text, q) {
  const terms = [];
  const re = /"([^"]+)"|(\S+)/g;
  let m;
  while ((m = re.exec(q))) {
    if (m[1]) terms.push(m[1].trim());
    else if (m[2] !== 'OR' && !m[2].startsWith('-')) terms.push(m[2]);
  }
  const pats = terms
    .map((t) => t.replace(/[^A-Za-z0-9' *]/g, '').trim())
    .filter(Boolean)
    .map((t) => {
      const prefix = t.endsWith('*');
      const base = t.replace(/\*$/, '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\W+');
      // porter stemming matches word variants, so allow a few trailing letters
      return `\\b${base}${prefix ? '\\w*' : "(?:e|es|s|ed|d|eth|th|ing|est|st)?\\b"}`;
    });
  let html = esc(text);
  if (!pats.length) return html;
  try {
    const rx = new RegExp(`(${pats.join('|')})`, 'gi');
    html = html.replace(rx, '<b>$1</b>');
  } catch {
    /* ignore */
  }
  return html;
}




// ---------- tabs ----------
function switchTab(name) {
  state.tab = name;
  $$('.tabs button').forEach((b) => b.classList.toggle('on', b.dataset.tab === name));
  $$('.pane').forEach((p) => p.classList.toggle('on', p.id === `pane-${name}`));
}

// ---------- events ----------
function wire() {
  $('#bookSel').addEventListener('change', (e) => go({ book: Number(e.target.value), ch: 1 }));
  $('#chapSel').addEventListener('change', (e) => go({ book: state.cur.book, ch: Number(e.target.value) }));
  $('#btnPrev').addEventListener('click', () => stepChapter(-1));
  $('#btnNext').addEventListener('click', () => stepChapter(1));
  $('#btnBack').addEventListener('click', () => stepHistory(-1));
  $('#btnFwd').addEventListener('click', () => stepHistory(1));
  $('#btnFontUp').addEventListener('click', () => setFont(1));
  $('#btnFontDown').addEventListener('click', () => setFont(-1));
  $('#btnTheme').addEventListener('click', toggleTheme);
  $$('.seg button').forEach((b) => b.addEventListener('click', () => setTranslation(b.dataset.tr)));

  $('#gotoForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const r = state.parse($('#gotoInput').value);
    if (!r) return toast('Reference not recognized — try “John 3:16” or “Ps 23”.');
    $('#gotoInput').value = '';
    $('#gotoInput').blur();
    go(r);
  });
  $('#searchForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const q = $('#searchInput').value;
    // A reference typed into search just navigates there
    const r = /\d/.test(q) ? state.parse(q) : null;
    if (r) return go(r);
    runSearch(q);
  });
  $('#scopeSel').addEventListener('change', () => state.search.q && runSearch(state.search.q));

  $('#readerInner').addEventListener('click', (e) => {
    const step = e.target.closest('[data-step]');
    if (step) return stepChapter(Number(step.dataset.step));
    const v = e.target.closest('.verse');
    if (v) {
      const id = Number(v.dataset.id);
      tapFeedback(v);
      if (multi.mode && state.cur.sel === id && multi.ids.size <= 1) return deselectVerse(); // tapping the one chosen verse again lets it go
      if ((e.ctrlKey || e.metaKey || multi.mode) && state.cur.sel) {
        const first = multi.ids.size < 2;
        toggleMulti(id);
        if (first && multi.ids.size === 2 && !multi.mode) toast('2 verses chosen — pick a highlight colour to mark them all');
        return;
      }
      if (multi.ids.size) clearMulti();
      state.cur.sel = id;
      state.cur.range = null;
      markSelection();
      showRefs(id);
      pushHistory();
      saveUser(['last']);
    }
  });

  document.addEventListener('mouseover', (e) => {
    const r = e.target.closest('.ref');
    if (r && !r.closest('.refrow')) showPreview(r, e);
  });
  document.addEventListener('mouseout', (e) => {
    if (e.target.closest('.ref')) hidePreview();
  });

  $('#pane-refs').addEventListener('click', (e) => {
    const ref = e.target.closest('.ref');
    if (ref) {
      hidePreview();
      return go({ id: Number(ref.dataset.s), endId: Number(ref.dataset.e) });
    }
    const m = e.target.closest('mark[data-g]');
    if (m) {
      const g = document.getElementById(`g${m.dataset.g}`);
      if (g) g.scrollIntoView({ behavior: 'smooth', block: 'start' });
      return;
    }
    const exp = e.target.closest('.exp');
    if (exp) {
      const gi = Number(exp.dataset.gi);
      const box = $(`#g${gi} .body`);
      return renderGroupBody(gi, !box.dataset.expanded);
    }
    const act = e.target.closest('[data-act]');
    if (!act || !state.xref) return;
    const id = state.xref.verse.id;
    const menu = $('#pane-refs .va-menu');
    if (act.dataset.act === 'vaMore' && menu) {
      menu.hidden = !menu.hidden;
      act.setAttribute('aria-expanded', String(!menu.hidden));
      return;
    }
    if (menu && act.closest('.va-menu')) setTimeout(() => (menu.hidden = true), 0); // after the item has done its work
    if (act.dataset.act === 'addTags') {
      const t = $('#pane-refs .tagin');
      if (t) {
        t.hidden = false;
        t.focus();
      }
      return;
    }
    if (act.dataset.act === 'expandAll') {
      state.settings.expandAll = !state.settings.expandAll;
      $$('#pane-refs [data-act="expandAll"]').forEach((b) => { b.classList.toggle('on', state.settings.expandAll); if (b.closest('.va-plain')) b.textContent = state.settings.expandAll ? 'Hide verse text' : 'Show verse text'; });
      saveUser(['settings']);
      state.xref.groups.forEach((_, gi) => renderGroupBody(gi, state.settings.expandAll));
    }
    if (act.dataset.act === 'copy') {
      navigator.clipboard.writeText(`${state.xref.verse.label} (${trLabel()}) ${state.xref.verse.text}`);
      toast('Verse copied');
    }
    if (act.dataset.act === 'compare') return openCompare(id);
    if (act.dataset.act === 'toolCompare') return openCompare(id);
    if (act.dataset.act === 'toolOtnt') return openFulfilled();
    if (act.dataset.act === 'toolMethods') return openStudyChooser();
    if (act.dataset.act === 'copyRefs') {
      const lines = [state.xref.verse.label];
      state.xref.groups.forEach((g, i) => lines.push(`${i + 1}. ${g.anchor}: ${g.refs.map((r) => r.label).join('; ')}`));
      navigator.clipboard.writeText(lines.join('\n'));
      toast('References copied');
    }
  });

  $('#pane-refs').addEventListener('input', (e) => {
    if (!e.target.classList.contains('note')) return;
    const id = Number(e.target.dataset.id);
    const t = e.target.value;
    if (t.trim()) state.notes[id] = t;
    else delete state.notes[id];
    saveUser(['notes']);
    clearTimeout(wire.nt);
    wire.nt = setTimeout(() => {
      refreshMarkIcons(id);
      renderMarks();
    }, 500);
  });

  $('#searchResults').addEventListener('click', (e) => {
    if (e.target.closest('.more')) return runSearch(state.search.q, true);
    const sim = e.target.closest('[data-sim-q]');
    if (sim) {
      $('#searchInput').value = sim.dataset.simQ;
      return runSearch(sim.dataset.simQ);
    }
    const wg = e.target.closest('[data-ws-go]'); // How often: first or last verse
    if (wg) return go({ id: Number(wg.dataset.wsGo) }).then(() => switchTab('search'));
    const h = e.target.closest('.hit');
    if (h) go({ id: Number(h.dataset.id) }).then(() => switchTab('search'));
  });

  document.addEventListener('click', (e) => {
    const menu = $('#pane-refs .va-menu');
    if (menu && !menu.hidden && !e.target.closest('#pane-refs .actions')) menu.hidden = true;
  });
  $('#pane-marks').addEventListener('click', (e) => {
    const un = e.target.closest('[data-unhl]');
    if (un) {
      e.stopPropagation();
      const ids = un.dataset.unhl.split(',').map(Number);
      const was = ids.map((i) => state.highlights[i]);
      ids.forEach((i) => setHighlight(i, ''));
      return toastUndo(ids.length > 1 ? `Highlight removed from ${ids.length} verses` : 'Highlight removed', () => ids.forEach((i, k) => setHighlight(i, was[k])));
    }
    const unn = e.target.closest('[data-unnote]');
    if (unn) {
      e.stopPropagation();
      const id = Number(unn.dataset.unnote);
      const was = state.notes[id];
      delete state.notes[id];
      saveUser(['notes']);
      refreshMarkIcons(id);
      renderMarks();
      return toastUndo('Note deleted', () => { state.notes[id] = was; saveUser(['notes']); refreshMarkIcons(id); renderMarks(); });
    }
    const unm = e.target.closest('[data-unmark]');
    if (unm) {
      e.stopPropagation();
      const ids = unm.dataset.unmark.split(',').map(Number);
      const was = ids.map((id) => ({ id, note: state.notes[id], hl: state.highlights[id], mem: state.memory[id] }));
      const paint = () => ids.forEach((id) => { const el = document.getElementById(`v${id}`); if (el) applyHighlight(el); refreshMarkIcons(id); });
      ids.forEach((id) => { delete state.notes[id]; delete state.highlights[id]; delete state.hlGroups[id]; delete state.memory[id]; });
      saveUser(['notes', 'highlights', 'hlGroups', 'memory']);
      paint();
      renderMarks();
      return toastUndo('Removed from your marks', () => {
        for (const w of was) {
          if (w.note) state.notes[w.id] = w.note;
          if (w.hl) state.highlights[w.id] = w.hl;
          if (w.mem) state.memory[w.id] = w.mem;
        }
        saveUser(['notes', 'highlights', 'memory']);
        paint();
        renderMarks();
      });
    }
    if (e.target.closest('[data-act="nameColours"]')) return openColourNames();
    const c = e.target.closest('[data-hlf]');
    if (c) {
      v3.markColor = v3.markColor === c.dataset.hlf ? null : c.dataset.hlf;
      return renderMarks();
    }
    const m = e.target.closest('.mark');
    if (m) go({ id: Number(m.dataset.id), endId: Number(m.dataset.e || m.dataset.id) });
  });

  $$('.tabs button').forEach((b) => b.addEventListener('click', () => switchTab(b.dataset.tab)));

  // resizable split
  const div = $('#divider');
  div.addEventListener('mousedown', (e) => {
    e.preventDefault();
    div.classList.add('drag');
    const total = $('#layout').getBoundingClientRect();
    const move = (ev) => {
      const pct = ((ev.clientX - total.left) / total.width) * 100;
      state.settings.split = Math.round(Math.min(75, Math.max(30, pct)));
      applySettings();
    };
    const up = () => {
      div.classList.remove('drag');
      window.removeEventListener('mousemove', move);
      window.removeEventListener('mouseup', up);
      saveUser(['settings']);
    };
    window.addEventListener('mousemove', move);
    window.addEventListener('mouseup', up);
  });

  document.addEventListener('keydown', (e) => {
    const typing = /INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName);
    if (e.key === 'Escape') {
      hidePreview();
      if (multi.ids.size) clearMulti();
      if (typing) document.activeElement.blur();
      return;
    }
    if (typing) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      if (!state.chapter) return;
      e.preventDefault();
      const ids = state.chapter.verses.map((v) => v.id);
      let i = ids.indexOf(state.cur.sel);
      i = i < 0 ? 0 : Math.min(ids.length - 1, Math.max(0, i + (e.key === 'ArrowDown' ? 1 : -1)));
      state.cur.sel = ids[i];
      state.cur.range = null;
      markSelection();
      const el = document.getElementById(`v${ids[i]}`);
      el && el.scrollIntoView({ block: 'nearest' });
      clearTimeout(wire.kt);
      wire.kt = setTimeout(() => {
        showRefs(state.cur.sel);
        pushHistory();
        saveUser(['last']);
      }, 120);
    }
  });

  tsk.onMenu((cmd) => {
    const map = {
      back: () => stepHistory(-1),
      forward: () => stepHistory(1),
      prevChapter: () => stepChapter(-1),
      nextChapter: () => stepChapter(1),
      goto: () => {
        $('#searchInput').focus();
        $('#searchInput').select();
      },
      search: () => {
        $('#searchInput').focus();
        $('#searchInput').select();
      },
      fontUp: () => setFont(1),
      fontDown: () => setFont(-1),
      fontReset: () => setFont(0),
      toggleTr: () => setTranslation({ kjv: 'bsb', bsb: 'both', both: 'kjv' }[state.settings.tr] || 'kjv'),
      wordTab: () => switchTab('words'),
      toggleTheme,
      help: () => {
        state.search = { q: '', results: [], total: 0 };
        renderSearch();
        switchTab('search');
      },
    };
    map[cmd] && map[cmd]();
  });
}


// =====================================================================
// v2: Word study (Strong's), Webster 1828, word card
// =====================================================================
const ws = { verseId: null, words: [], view: 'verse', strong: null, conc: null, selPos: null, dict: null };

const IRREG = {
  hath: 'have', hast: 'have', had: 'have', doth: 'do', dost: 'do', did: 'do', saith: 'say', said: 'say', spake: 'speak',
  spoken: 'speak', art: 'be', is: 'be', was: 'be', were: 'be', wast: 'be', been: 'be', begat: 'beget', begotten: 'beget',
  gave: 'give', given: 'give', went: 'go', gone: 'go', came: 'come', made: 'make', took: 'take', taken: 'take',
  knew: 'know', known: 'know', saw: 'see', seen: 'see', slew: 'slay', slain: 'slay', smote: 'smite', wrought: 'work',
  men: 'man', brethren: 'brother', children: 'child', thee: 'you', thou: 'you', ye: 'you', thy: 'your', thine: 'your',
  shalt: 'shall', wilt: 'will', unto: 'to', spirit: 'spirit', sware: 'swear', bare: 'bear', brake: 'break',
};
const STOP = new Set(('the a an and of to in that for is be it he she they them his her their which with as by but not ' +
  'this was were shall will i me my you your our we us all from upon on at so or are have hath had unto thee thou thy ye ' +
  'there then when what who whom also even o do does did may might having being let can could would should must ' +
  'been am being shalt wilt hast doth dost').split(' '));

function stems(word) {
  const w = String(word).toLowerCase().replace(/[^a-z]/g, '');
  if (!w) return [];
  const out = new Set([w]);
  if (IRREG[w]) out.add(IRREG[w]);
  const rules = [[/ieth$/, 'y'], [/ied$/, 'y'], [/ies$/, 'y'], [/eth$/, 'e'], [/eth$/, ''], [/est$/, 'e'], [/est$/, ''],
    [/edst$/, ''], [/ed$/, 'e'], [/ed$/, ''], [/ing$/, 'e'], [/ing$/, ''], [/es$/, ''], [/s$/, ''], [/ly$/, ''], [/(.)\1(ed|ing|eth|est)$/, '$1']];
  for (const [re, r] of rules) if (re.test(w)) out.add(w.replace(re, r));
  return [...out].filter((x) => x.length > 1);
}
function stemsMatch(a, b) {
  for (const x of a) for (const y of b) {
    if (x === y) return true;
    if (x.length >= 4 && y.length >= 4 && (x.startsWith(y) || y.startsWith(x))) return true;
  }
  return false;
}
const tokensOf = (s) => String(s || '').toLowerCase().replace(/<[^>]*>|\[[^\]]*\]|\([^)]*\)/g, ' ').split(/[^a-z]+/).filter(Boolean);

/** Best original-language word for an English token. Returns the word row or null. */
function alignToken(token, words, tokenIndex = 0, tokenCount = 1) {
  if (!words.length) return null;
  const T = stems(token);
  if (!T.length) return null;
  let best = null, bestScore = 0, bestDist = 9;
  words.forEach((w, i) => {
    let score = 0;
    if (tokensOf(w.gloss).some((g) => stemsMatch(T, stems(g)))) score = 3;
    else if (tokensOf(w.kjv_def).some((g) => stemsMatch(T, stems(g)))) score = 2;
    if (!score) return;
    if (STOP.has(token.toLowerCase())) score -= 1.5;
    const dist = Math.abs(i / words.length - tokenIndex / Math.max(1, tokenCount));
    if (score > bestScore || (score === bestScore && dist < bestDist)) {
      best = w; bestScore = score; bestDist = dist;
    }
  });
  return bestScore > 0 ? best : null;
}

// Allow only harmless formatting tags from dictionary HTML
function sanitize(html) {
  const doc = new DOMParser().parseFromString(`<div>${html || ''}</div>`, 'text/html');
  const OK = new Set(['P', 'B', 'I', 'EM', 'STRONG', 'BR', 'HR', 'SUP', 'SUB']);
  const walk = (node) => {
    let out = '';
    for (const n of node.childNodes) {
      if (n.nodeType === 3) out += esc(n.textContent);
      else if (n.nodeType === 1) {
        const inner = walk(n);
        const t = n.tagName;
        if (OK.has(t)) out += t === 'BR' || t === 'HR' ? `<${t.toLowerCase()}>` : `<${t.toLowerCase()}>${inner}</${t.toLowerCase()}>`;
        else out += inner;
      }
    }
    return out;
  };
  return walk(doc.body.firstChild);
}

function wrapWords(text) {
  let i = 0;
  return esc(text).replace(/[A-Za-z][A-Za-z']*/g, (m) => `<span class="w" data-t="${m}" data-i="${i++}">${m}</span>`);
}

async function loadWords(id) {
  if (ws.verseId === id && ws.words.length) {
    if (ws.view === 'verse') renderWordsPane();
    return;
  }
  ws.verseId = id;
  ws.words = await tsk.words(id);
  ws.view = 'verse';
  ws.selPos = null;
  renderWordsPane();
}

function strongChip(id) {
  return id ? `<span class="sn" data-sn="${esc(id)}">${esc(id)}</span>` : '';
}


function dictHtml(d) {
  if (!d.headword) return `<div class="empty">No 1828 entry found for “${esc(d.query)}”.</div>`;
  const note = d.headword !== String(d.query).toLowerCase() ? `<div class="hint">Showing <b>${esc(d.headword.toUpperCase())}</b> for “${esc(d.query)}”</div>` : '';
  return `${note}<div class="dictbox dict">${sanitize(d.html)}</div>`;
}

async function openStrong(id, { push = true } = {}) {
  if (!id) return;
  const [entry, conc] = await Promise.all([tsk.strong(id), tsk.concordance(id, dataTr(), 150, 0)]);
  if (!entry) return toast(`No dictionary entry for ${id}`);
  if (push) ws.back = { view: ws.view, strong: ws.strong };
  ws.view = 'strong';
  ws.strong = entry;
  ws.conc = conc;
  renderStrongEntry();
  switchTab('words');
  $('#pane-words').scrollTop = 0;
}

// 1.7.22: Aramaic by the source's own tags. STEP Bible's grammar codes for Aramaic words begin with A (Daniel 2:4–7:28,
// Ezra 4:8–6:18 and 7:12–26, Jeremiah 10:11); Strong's marks its Aramaic entries "(Aramaic)". Strong's files them with
// the Hebrew numbers, so the H of the number alone does not tell.
const wordLang = (w) => (w.lang === 'G' ? 'Greek' : /^A/.test(w.morph || '') ? 'Aramaic' : 'Hebrew');
const entryLang = (e) => (e.id[0] === 'G' ? 'Greek' : /^\(Aramaic\)/.test(e.derivation || '') ? 'Aramaic' : 'Hebrew');
function langCount(words) {
  const n = {};
  for (const w of words) n[wordLang(w)] = (n[wordLang(w)] || 0) + 1;
  return Object.entries(n).map(([l, k]) => `${k} ${l}`).join(' and ');
}
function linkStrongs(text) {
  return esc(text).replace(/\b([HG]\d{1,4})\b/g, '<span class="sn" data-sn="$1">$1</span>');
}

function renderStrongEntry() {
  const e = ws.strong;
  const c = ws.conc;
  const lang = entryLang(e);
  const html = [`<button class="backlink" data-act="wsBack">&#8592; Back to ${ws.verseId && state.xref ? esc(state.xref.verse.label) : 'verse'}</button>`];
  html.push(`<div class="entry">
    <div class="top"><span class="lemma ${e.id[0]}">${esc(e.lemma)}</span><span class="xl">${esc(e.xlit)}</span>
      ${e.pron ? `<span class="pr">(${esc(e.pron)})</span>` : ''}<span class="num">${esc(e.id)} · ${lang}</span></div>
    <dl>
      <dt>Definition</dt><dd>${esc(e.def) || '—'}</dd>
      ${e.derivation ? `<dt>Derivation</dt><dd>${linkStrongs(e.derivation)}</dd>` : ''}
      <dt>KJV renders</dt><dd>${esc(e.kjv_def) || '—'}</dd>
      <dt>Occurs</dt><dd>${e.uses.toLocaleString()} time${e.uses === 1 ? '' : 's'} in ${e.verses.toLocaleString()} verse${e.verses === 1 ? '' : 's'}</dd>
      ${e.glosses.length ? `<dt>Glossed as</dt><dd><div class="gloss-chips">${e.glosses.map((g) => `<span>${esc(g.g)}<b>${g.n}</b></span>`).join('')}</div></dd>` : ''}
    </dl><div id="wsLex" data-sn="${esc(e.id)}"></div></div>`);
  html.push(`<div class="conc-head"><h3>Every verse with ${esc(e.id)}</h3><span class="hint">${c.total.toLocaleString()} verses${c.total > c.results.length ? ` · showing ${c.results.length}` : ''}</span></div>`);
  html.push(`<div class="results">${c.results
    .map((r) => `<div class="hit" data-id="${r.id}"><div class="lab">${esc(r.label)}<span class="gls">${esc(r.glosses || '')}</span></div><div class="t">${hiliteGloss(r.text, r.glosses, e.kjv_def)}</div></div>`)
    .join('')}</div>`);
  if (c.total > c.results.length) html.push('<button class="more" data-act="concMore">Load more verses</button>');
  $('#pane-words').innerHTML = html.join('');
  fillLexicon(e.id);
}

// 1.7.26: the fuller definition, word for word from STEP Bible's brief lexicons (CC BY 4.0): Abbott-Smith for Greek,
// abridged Brown-Driver-Briggs for Hebrew. Only its New Testament references are links (see tools/make_step_lexicons.py).
async function fillLexicon(id) {
  const ent = await tsk.lexicon(id).catch(() => null);
  const box = $('#wsLex');
  if (!ent || !box || box.dataset.sn !== id) return;
  const greek = id[0] === 'G';
  const long = ent.reduce((a, s) => a + s.t.length, 0) > 700;
  box.innerHTML = `<div class="lx${long ? ' clip' : ''}"><div class="lx-h">Fuller definition</div>
    <div class="lx-src">${greek ? 'Abbott-Smith' : 'Brown-Driver-Briggs, abridged'} · from STEP Bible</div>
    <div class="lx-body">${ent.map((s) => `${ent.length > 1 ? `<div class="lx-g">${esc(s.g)}</div>` : ''}<div class="lx-t">${s.t}</div>`).join('')}</div>
    ${long ? '<button class="lx-more" data-act="lxMore">Show all &#9662;</button>' : ''}</div>`;
}
// 1.7.26: an English word of the KJV and the Hebrew/Greek words behind it (Strong's, and the word data already here)
async function openBehind(word) {
  const r = await tsk.behind(word);
  const sec = (lang, items) => (items.length ? `<div class="section-title">${lang}</div>${items.map((x) => `<button class="bh-row" data-bhs="${esc(x.id)}">
      <span class="bh-w"><span class="og ${x.id[0]}">${esc(x.lemma)}</span> <i>${esc(x.xlit)}</i> <span class="bh-sn">${esc(x.id)}</span><span class="bh-d">${esc(x.def || '')}</span></span>
      <span class="bh-n">${x.n} verse${x.n === 1 ? '' : 's'} &#8250;</span></button>`).join('')}` : '');
  openModal(`<div class="kicker">The words behind the English</div><h2 class="m-title">“${esc(r.word)}” in the KJV</h2>
    <p class="hint">${r.verses.toLocaleString()} verse${r.verses === 1 ? '' : 's'}. The Hebrew and Greek words in those verses that Strong's lists the KJV as rendering “${esc(r.word)}”. Nearly always the very word; a few verses hold two of them.</p>
    ${r.items.length ? sec('Greek · New Testament', r.items.filter((x) => x.id[0] === 'G')) + sec('Hebrew and Aramaic · Old Testament', r.items.filter((x) => x.id[0] === 'H'))
      : '<div class="empty">Strong\'s does not list this English word for any Hebrew or Greek word.</div>'}`, 'm-behind');
  $('#modal').dataset.bhWord = r.word;
}
async function openBehindVerses(word, sid) {
  const [list, e] = await Promise.all([tsk.behindVerses(word, sid), tsk.strong(sid)]);
  const re = new RegExp(`\\b(${word})\\b`, 'gi');
  openModal(`<div class="kicker">${esc(sid)} · ${esc(e && e.xlit ? e.xlit : '')}</div><h2 class="m-title">“${esc(word)}” for <span class="og ${sid[0]}">${esc(e ? e.lemma : sid)}</span></h2>
    <p class="hint">${list.length} verse${list.length === 1 ? '' : 's'}.</p>
    <div class="results">${list.map((v) => `<div class="hit" data-bhgo="${v.id}"><div class="lab">${esc(v.label)}</div><div class="t">${esc(v.text).replace(re, '<b>$1</b>')}</div></div>`).join('')}</div>
    <div class="fm-foot"><button data-bhback="1">All words behind “${esc(word)}”</button><button data-sn-open="${esc(sid)}">Open ${esc(sid)} word study</button></div>`, 'm-behind');
  $('#modal').dataset.bhWord = word;
}
document.addEventListener('click', async (ev) => {
  const t = ev.target;
  const bw = t.closest('[data-behind]');
  if (bw) { ev.preventDefault(); const card = $('#wordcard'); if (card) card.hidden = true; return openBehind(bw.dataset.behind); }
  if (!$('#modal').classList.contains('m-behind')) return;
  const row = t.closest('[data-bhs]');
  if (row) return openBehindVerses($('#modal').dataset.bhWord, row.dataset.bhs);
  if (t.closest('[data-bhback]')) return openBehind($('#modal').dataset.bhWord);
  const g = t.closest('[data-bhgo]');
  if (g) { closeModal(); return go({ id: Number(g.dataset.bhgo) }); }
  const so = t.closest('[data-sn-open]');
  if (so) { closeModal(); if (typeof isPhone === 'function' && isPhone()) setView('study'); return openStrong(so.dataset.snOpen); }
});
document.addEventListener('click', async (ev) => {
  const more = ev.target.closest('#wsLex [data-act="lxMore"]');
  if (more) { more.closest('.lx').classList.remove('clip'); more.remove(); return; }
  const a = ev.target.closest('#wsLex a[data-r]');
  if (!a) return;
  ev.preventDefault();
  const [b, c, v] = a.dataset.r.split('.').map(Number);
  const id = await tsk.verseId(b, c, v).catch(() => null);
  if (id) go({ id });
});

// Highlight the English words in a verse that render the studied Strong's word
function hiliteGloss(text, glosses, kjvDef) {
  const keys = [...tokensOf(glosses), ...tokensOf(kjvDef)].filter((t) => !STOP.has(t)).map(stems);
  if (!keys.length) return esc(text);
  return esc(text).replace(/[A-Za-z][A-Za-z']*/g, (m) => (keys.some((k) => stemsMatch(stems(m), k)) && !STOP.has(m.toLowerCase()) ? `<b>${m}</b>` : m));
}


const hideWordCard = () => ($('#wordcard').hidden = true);

function tokenIndexIn(text, offsetWord) {
  const toks = String(text).match(/[A-Za-z][A-Za-z']*/g) || [];
  return { count: toks.length, index: Math.max(0, toks.findIndex((t) => t.toLowerCase() === offsetWord.toLowerCase())) };
}

function wireV2() {
  // Double-click a word in the reading pane -> word card
  $('#readerInner').addEventListener('dblclick', async (e) => {
    const v = e.target.closest('.verse');
    if (!v) return;
    const sel = window.getSelection();
    const word = (sel && sel.toString().trim().match(/[A-Za-z][A-Za-z']*/) || [])[0];
    if (!word) return;
    const rect = sel.rangeCount ? sel.getRangeAt(0).getBoundingClientRect() : e.target.getBoundingClientRect();
    const id = Number(v.dataset.id);
    const col = e.target.closest('.kjvcol, .bsbcol');
    const text = col ? col.textContent : v.textContent;
    const { index, count } = tokenIndexIn(text, word);
    showWordCard(word, rect, id, index, count);
  });

  $('#wordcard').addEventListener('click', (e) => {
    if (e.target.closest('.x')) return hideWordCard();
    const sn = e.target.closest('[data-sn]');
    if (sn) {
      hideWordCard();
      openStrong(sn.dataset.sn);
    }
  });
  document.addEventListener('mousedown', (e) => {
    if (!$('#wordcard').hidden && !e.target.closest('#wordcard')) hideWordCard();
  });
  document.addEventListener('keydown', (e) => e.key === 'Escape' && hideWordCard());

  $('#pane-words').addEventListener('click', async (e) => {
    const act = e.target.closest('[data-act]');
    if (act && act.dataset.act === 'wsBack') {
      ws.view = 'verse';
      return renderWordsPane();
    }
    if (act && act.dataset.act === 'concMore') {
      const more = await tsk.concordance(ws.strong.id, dataTr(), 150, ws.conc.results.length);
      ws.conc.results = ws.conc.results.concat(more.results);
      const y = $('#pane-words').scrollTop;
      renderStrongEntry();
      $('#pane-words').scrollTop = y;
      return;
    }
    const sn = e.target.closest('.sn');
    if (sn) return openStrong(sn.dataset.sn);
    const hit = e.target.closest('.hit');
    if (hit) {
      await go({ id: Number(hit.dataset.id) });
      ws.view = 'strong';
      renderStrongEntry();
      return switchTab('words');
    }
    const w = e.target.closest('#wsVerse .w');
    if (w) {
      $$('#wsVerse .w').forEach((x) => x.classList.toggle('on', x === w));
      const all = $$('#wsVerse .w');
      const m = alignToken(w.dataset.t, ws.words, Number(w.dataset.i), all.length);
      ws.selPos = m ? m.pos : null;
      $$('.wsrow').forEach((r) => r.classList.toggle('on', m && Number(r.dataset.pos) === m.pos));
      const row = m && $(`.wsrow[data-pos="${m.pos}"]`);
      if (row) row.scrollIntoView({ block: 'nearest' });
      showWordCard(w.dataset.t, w.getBoundingClientRect(), ws.verseId, Number(w.dataset.i), all.length);
      return;
    }
    const row = e.target.closest('.wsrow');
    if (row && row.dataset.sn) openStrong(row.dataset.sn);
  });

  $('#pane-words').addEventListener('submit', async (e) => {
    if (e.target.id !== 'dictForm') return;
    e.preventDefault();
    const q = $('#dictInput').value.trim();
    if (!q) return;
    ws.dict = await tsk.dict(q);
    $('#dictOut').innerHTML = dictHtml(ws.dict);
  });
}

// ---------- boot ----------
(async function init() {
  // Wait until every script (v3.js, v32.js) has run, so their startup hooks receive the saved
  // data. Without this, a fast database reply could let startup continue mid-load.
  if (document.readyState === 'loading') await new Promise((r) => document.addEventListener('DOMContentLoaded', r, { once: true }));
  state.books = await tsk.books();
  state.parse = makeRefParser(state.books);
  const u = await tsk.userGet();
  if (!u.settings || !u.settings.theme) {
    state.settings.theme = window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  }
  Object.assign(state.settings, u.settings || {});
  state.settings.tr = 'kjv';
  if (window.v3Init) window.v3Init(u);
  state.bookmarks = []; // bookmarks were folded into highlights in 3.15 and are not kept
  state.notes = u.notes || {};
  const bs = $('#bookSel');
  const og = document.createElement('optgroup');
  og.label = 'Old Testament';
  const ng = document.createElement('optgroup');
  ng.label = 'New Testament';
  for (const b of state.books) (b.id <= 39 ? og : ng).appendChild(new Option(b.name, String(b.id)));
  bs.append(og, ng);
  applySettings();
  wire();
  wireV2();
  renderSearch();
  renderMarks();
  const last = u.last;
  if (last && last.book) await go({ book: last.book, ch: last.ch, selId: last.sel || undefined });
  else await go({ book: 1, ch: 1, vs: 1 });
})();

// =====================================================================================================
// from v3.js
// =====================================================================================================
/* v3 features: reference trail, highlights & tags, Matthew Henry commentary, Nave's topics,
   grammar parsing, Strong's-aware search results, notes manager, study sheets.
   Loaded after app.js and shares its globals (state, tsk, go, esc, $, $$, ...). */
/* global tsk, state, $, $$, esc, go, toast, switchTab, showPreview, hidePreview, sanitize, saveUser,
   ws, openStrong, alignToken, tokensOf, stems, stemsMatch, STOP, hiliteTerms, hiliteGloss, refreshMarkIcons,
   markSelection, strongChip, wrapWords, dictHtml, renderStrongEntry, hideWordCard */

const v3 = {
  topicsVerse: [],
  topicsFor: null,
  topic: null,
  topicView: 'list',
  topicQuery: '',
  topicResults: [],
  cursor: -1,
  skipTrail: false,
  markTag: null,
  markColor: null,
  markQuery: '',
};
const HL_COLORS = ['yellow', 'green', 'blue', 'pink', 'purple'];
// Defaults until v3Init receives the saved data (init in app.js is async)
state.highlights = state.highlights || {};
state.hlGroups = state.hlGroups || {};
state.tags = state.tags || {};
state.trail = state.trail || [];

// ===================================================================== init + hooks
window.v3Init = (u) => {
  state.highlights = u.highlights || {};
  state.hlGroups = u.hlGroups && typeof u.hlGroups === 'object' ? u.hlGroups : {}; // verse id -> the group it was highlighted with
  state.tags = u.tags || {};
  state.trail = Array.isArray(u.trail) ? u.trail : [];
  v3.cursor = state.trail.length - 1;
  if (u.importedFrom) setTimeout(() => toast(`Notes and highlights copied from “${u.importedFrom}”`), 1500);
};

window.v3AfterChapter = () => {
  for (const el of $$('.verse')) applyHighlight(el);
};

window.v3OnVerse = (id, x) => {
  pushTrail(id);
  renderTrail();
  injectVerseTools(id);
  loadVerseTopics(id, x);
};

// ===================================================================== reference trail
function pushTrail(id) {
  if (v3.skipTrail) {
    v3.skipTrail = false;
    return;
  }
  const t = state.trail;
  if (t[t.length - 1] === id) {
    v3.cursor = t.length - 1;
    return;
  }
  t.push(id);
  if (t.length > 60) t.splice(0, t.length - 60);
  v3.cursor = t.length - 1;
  saveUser(['trail']);
}

async function renderTrail() {
  const box = $('#trailItems');
  const ids = state.trail;
  if (!ids.length) {
    box.innerHTML = '<span class="hint">Verses you study appear here in order, so you can retrace a chain of cross-references.</span>';
    return;
  }
  const rows = await tsk.versesByIds([...new Set(ids)]);
  const label = new Map(rows.map((r) => [r.id, r.label]));
  box.innerHTML = ids
    .map((id, i) => `${i ? '<span class="sep">›</span>' : ''}<button class="crumb${i === v3.cursor ? ' on' : ''}" data-i="${i}" data-id="${id}" title="${esc(label.get(id) || '')}">${esc(shortLabel(label.get(id) || ''))}</button>`)
    .join('');
  const cur = $('.crumb.on', box);
  if (cur) cur.scrollIntoView({ block: 'nearest', inline: 'center' });
}

function shortLabel(full) {
  const b = state.books.find((x) => full.startsWith(x.name + ' '));
  return b ? full.replace(b.name, b.abbr) : full;
}

// ===================================================================== highlights + tags
// highlight colours can be given names (Settings): "Promises", "Prayer", ...
const hlName = (c) => ((state.settings.hlNames || {})[c] || '').trim() || c;

function applyHighlight(el) {
  const c = state.highlights[el.dataset.id];
  HL_COLORS.forEach((k) => el.classList.remove(`hl-${k}`));
  if (c) el.classList.add(`hl-${c}`);
}

function injectVerseTools(id) {
  const note = $('#pane-refs .note');
  if (!note || $('#pane-refs .v3tools')) return;
  const cur = state.highlights[id] || '';
  const tags = (state.tags[id] || []).join(', ');
  note.insertAdjacentHTML(
    'afterend',
    `<div class="v3tools">
      <span class="lbl">Highlight</span>
      ${HL_COLORS.map((c) => `<button class="dot hl-${c}${cur === c ? ' on' : ''}" data-hl="${c}" title="${esc(hlName(c))}" aria-label="${esc(hlName(c))}"></button>`).join('')}
      <button class="dot none${cur ? '' : ' on'}" data-hl="" title="No highlight">&times;</button>
      <button class="v3kw" data-v3kw="${id}" title="Mark a word through the book">Mark a word…</button>
    </div>`
  );
}

function setHighlight(id, color) {
  if (color) state.highlights[id] = color;
  else {
    delete state.highlights[id];
    delete state.hlGroups[id];
  }
  saveUser(['highlights', 'hlGroups']);
  const el = document.getElementById(`v${id}`);
  if (el) applyHighlight(el);
  $$('#pane-refs .v3tools .dot').forEach((d) => d.classList.toggle('on', d.dataset.hl === (color || '')));
  renderMarks();
}

function openColourNames() {
  const names = state.settings.hlNames || {};
  openModal(`<div class="kicker">Highlights</div><h2 class="m-title">Name the colours</h2>
    <p class="hint">Give each colour a meaning, so your highlights become a key: Promises, Prayer, Commands, Prophecy… Leave one blank to keep just the colour.</p>
    <div class="hln-grid">${HL_COLORS.map((c) => `<label><i class="dot hl-${c}"></i><input type="text" maxlength="24" data-hln="${c}" placeholder="${c}" value="${esc(names[c] || '')}" /></label>`).join('')}</div>
    <div class="plan-foot"><button class="primary-btn" data-act="hlnDone">Done</button></div>`, 'm-hln');
}
{
  const save = () => {
    const names = {};
    $$('#modal [data-hln]').forEach((i) => { const v = i.value.trim().slice(0, 24); if (v) names[i.dataset.hln] = v; });
    state.settings.hlNames = names;
    saveUser(['settings']);
  };
  $('#modal').addEventListener('input', (e) => e.target.matches('[data-hln]') && save());
  $('#modal').addEventListener('click', (e) => {
    if (!e.target.closest('[data-act="hlnDone"]')) return;
    save();
    closeModal();
    renderMarks();
    $$('.v3tools .dot[data-hl]').forEach((d) => { if (d.dataset.hl) d.title = d.ariaLabel = hlName(d.dataset.hl); });
    toast('Colour names saved');
  });
}

function setTags(id, text) {
  const tags = [...new Set(String(text).split(',').map((t) => t.trim().toLowerCase()).filter(Boolean))];
  if (tags.length) state.tags[id] = tags;
  else delete state.tags[id];
  saveUser(['tags']);
  renderMarks();
}

// ===================================================================== commentary
// commentary is not part of the app: the verse's More menu (and right-click) opens it at Blue Letter Bible, online
const BLB_BOOKS = ['gen', 'exo', 'lev', 'num', 'deu', 'jos', 'jdg', 'rth', '1sa', '2sa', '1ki', '2ki', '1ch', '2ch', 'ezr', 'neh', 'est', 'job', 'psa',
  'pro', 'ecc', 'sng', 'isa', 'jer', 'lam', 'eze', 'dan', 'hos', 'joe', 'amo', 'oba', 'jon', 'mic', 'nah', 'hab', 'zep', 'hag', 'zec', 'mal', 'mat',
  'mar', 'luk', 'jhn', 'act', 'rom', '1co', '2co', 'gal', 'eph', 'phl', 'col', '1th', '2th', '1ti', '2ti', 'tit', 'phm', 'heb', 'jas', '1pe', '2pe',
  '1jo', '2jo', '3jo', 'jde', 'rev'];
/** The verse at Blue Letter Bible (online), where many commentaries can be read. */
function blbUrl(label) {
  const m = label ? label.match(/^(.+) (\d+):(\d+)/) : null;
  const b = m ? state.books.findIndex((x) => x.name === m[1]) + 1 : 0;
  return b ? `https://www.blueletterbible.org/kjv/${BLB_BOOKS[b - 1]}/${m[2]}/${m[3]}/` : 'https://www.blueletterbible.org/';
}

// ===================================================================== Nave's topics
async function loadVerseTopics(id, x) {
  v3.topicsVerse = await tsk.naveForVerse(id);
  v3.topicsFor = x ? x.verse.label : '';
  $('#topicCount').textContent = v3.topicsVerse.length ? `(${v3.topicsVerse.length})` : '';
  if (v3.topicView === 'list') renderTopicList();
}

function renderTopicList() {
  v3.topicView = 'list';
  const pane = $('#pane-topics');
  const found = v3.topicQuery
    ? v3.topicResults.length
      ? `<div class="topic-grid">${v3.topicResults.map(topicChip).join('')}</div>`
      : `<div class="empty">No topic matches “${esc(v3.topicQuery)}”.</div>`
    : '';
  pane.innerHTML = `
    <div class="kicker">Nave’s Topical Bible</div>
    <form class="lookup" id="topicForm"><input id="topicInput" placeholder="Find a topic, e.g. covenant, prayer, faith" value="${esc(v3.topicQuery)}" /><button>Find</button></form>
    ${found}
    <div class="section-title">${v3.topicsFor ? `Topics that cite ${esc(v3.topicsFor)}` : 'Topics for the selected verse'}</div>
    ${v3.topicsVerse.length ? `<div class="topic-grid">${v3.topicsVerse.map(topicChip).join('')}</div>` : '<div class="empty">No Nave’s topics cite this verse directly.</div>'}`;
}

function topicChip(t) {
  return `<button class="topic" data-topic="${t.id}">${esc(t.subject)}<span>${t.refs}</span></button>`;
}

async function openTopic(id) {
  v3.topic = await tsk.naveTopic(id);
  v3.topicView = 'topic';
  await renderTopic();
  $('#pane-topics').scrollTop = 0;
  switchTab('topics');
}

// 1.7.5 Trace a theme: the same topic's references in Bible order, Genesis to Revelation, each with its verse
// and Nave's own label; a strip shows where the topic appears and jumps there. No explanations: the reader traces it.
const NT_FIRST = 23146; // Matthew 1:1
const LAST_VERSE = 31102; // Revelation 22:21
async function renderTopicTrace() {
  const t = v3.topic;
  const seen = new Map();
  let parent = '';
  for (const l of t.lines) {
    if (l.depth === 0) parent = l.text;
    const tag = l.depth > 0 && parent && !/^see /i.test(l.text) ? `${parent}: ${l.text}` : l.text;
    for (const r of l.refs) if (!seen.has(r.start)) seen.set(r.start, { ...r, tag });
  }
  const refs = [...seen.values()].sort((a, b) => a.start - b.start);
  const texts = new Map((await tsk.versesByIds(refs.map((r) => r.start))).map((v) => [v.id, v.text]));
  if (v3.topic !== t) return; // moved on
  const item = (r, i) => `<div class="tr-it" id="tr-${i}">${chip(r)}${r.tag ? `<span class="tr-tag">${esc(r.tag)}</span>` : ''}
      <div class="tr-text">${esc(texts.get(r.start) || '')}${r.end > r.start ? ' …' : ''}</div></div>`;
  const ot = refs.map((r, i) => [r, i]).filter(([r]) => r.start < NT_FIRST);
  const nt = refs.map((r, i) => [r, i]).filter(([r]) => r.start >= NT_FIRST);
  const marks = refs.map((r, i) => `<button class="tr-mark" data-trjump="${i}" style="left:${((r.start - 1) / LAST_VERSE) * 100}%" title="${esc(r.label)}" aria-label="${esc(r.label)}"></button>`).join('');
  return `<div class="tr-strip">${marks}<span class="tr-nt" style="left:${(NT_FIRST / LAST_VERSE) * 100}%"></span></div>
    <div class="tr-axis"><span>Genesis</span><span style="left:${(NT_FIRST / LAST_VERSE) * 100}%">Matthew</span><span>Revelation</span></div>
    <p class="hint tr-hint">${refs.length.toLocaleString()} reference${refs.length === 1 ? '' : 's'} in Bible order. ${window.matchMedia('(max-width: 760px)').matches ? 'Tap' : 'Click'} the strip to jump there.</p>
    ${ot.length ? `<div class="section-title">Old Testament</div>${ot.map(([r, i]) => item(r, i)).join('')}` : ''}
    ${nt.length ? `<div class="section-title">New Testament</div>${nt.map(([r, i]) => item(r, i)).join('')}` : ''}`;
}

// A topic's references as chips, or (Show verse text) each with the words of its first verse.
async function renderTopic() {
  const t = v3.topic;
  const trace = !!state.settings.topicTrace;
  const seg = `<div class="tr-seg" role="tablist"><button class="${trace ? '' : 'on'}" data-act="topicBySubject">By subject</button><button class="${trace ? 'on' : ''}" data-act="topicTrace">Through the Bible</button></div>`;
  if (trace) {
    const body = await renderTopicTrace();
    if (v3.topic !== t || body == null) return;
    $('#pane-topics').innerHTML = `
    <button class="backlink" data-act="topicBack">&#8592; Back to topics</button>
    <div class="kicker">Nave’s Topical Bible</div>
    <h2 class="topic-title">${esc(t.subject)}</h2>
    ${seg}
    <div class="tr-body">${body}</div>`;
    return;
  }
  const showText = !!state.settings.topicText;
  let texts = new Map();
  if (showText) {
    const ids = [...new Set(t.lines.flatMap((l) => l.refs.map((r) => r.start)))];
    texts = new Map((await tsk.versesByIds(ids)).map((v) => [v.id, v.text]));
    if (v3.topic !== t) return; // moved on
  }
  const lines = t.lines
    .map((l) => {
      const refs = showText
        ? l.refs.map((r) => `<div class="refrow">${chip(r)}${esc(texts.get(r.start) || '')}${r.end > r.start ? ' …' : ''}</div>`).join('')
        : l.refs.map(chip).join('');
      const head = !l.refs.length;
      return `<div class="tline${head ? ' head' : ''}" style="margin-left:${Math.min(l.depth, 4) * 18}px">
        ${l.text ? `<span class="tt">${esc(l.text)}</span>` : ''}${refs ? `<span class="${showText ? 'reflist' : 'refs'}">${refs}</span>` : ''}</div>`;
    })
    .join('');
  $('#pane-topics').innerHTML = `
    <button class="backlink" data-act="topicBack">&#8592; Back to topics</button>
    <div class="kicker">Nave’s Topical Bible</div>
    <h2 class="topic-title">${esc(t.subject)}</h2>
    ${seg}
    <div class="sub">${t.refs.toLocaleString()} references · <span class="t-hint">${window.matchMedia('(max-width: 760px)').matches ? 'tap one to read it' : 'hover to preview, click to read'}</span>
      <button class="exp t-exp" data-act="topicText">${showText ? 'hide text' : 'show text'}</button></div>
    <div class="tlines">${lines}</div>`;
}

// ===================================================================== grammar in word study
function shortGrammar(exp) {
  if (!exp) return '';
  const vals = exp
    .split(';')
    .map((p) => p.split('=')[1])
    .filter(Boolean)
    .map((v) => v.replace(/\(hence[^)]*\)/g, '').trim())
    .map((v) => ({ Third: '3rd', Second: '2nd', First: '1st' }[v] || v))
    .filter((v) => v && !/^Common$/i.test(v));
  return vals.join(' · ');
}

// 3.16: the same grammar in plain words, for anyone who has not studied Greek or Hebrew
// (Settings › Grammar shows the grammar terms instead: Aorist, Qal, Nominative …)
function plainGrammar(exp) {
  if (!exp) return '';
  const g = {};
  for (const m of exp.matchAll(/([A-Za-z][A-Za-z .]*?)\s*=\s*([^;()]+)/g)) g[m[1].trim()] = m[2].trim();
  const fn = g.Function || '';
  const who = (() => {
    const p = { First: 1, '1st': 1, '1st Person': 1, Second: 2, '2nd': 2, '2nd Person': 2, '2nd Singular': 2, Third: 3, '3rd': 3 }[g.Person];
    if (!p) return '';
    const pl = g.Number === 'Plural';
    return p === 1 ? (pl ? 'we' : 'I') : p === 2 ? (pl ? 'you (more than one)' : 'you (one person)') : pl ? 'they' : 'he, she or it';
  })();
  const parts = [];
  if (fn === 'Verb') {
    const form = g.Form || '';
    const tense = { Present: 'happening now, or going on', Imperfect: 'going on in the past', Aorist: 'an action seen as a whole (often past)', '2nd Aorist': 'an action seen as a whole (often past)', Perfect: 'done, with results that last', '2nd Perfect': 'done, with results that last', Pluperfect: 'already done in the past', '2nd Pluperfect': 'already done in the past', Future: 'will happen', '2nd Future': 'will happen' }[g.Tense];
    const hform = { Perfect: 'a completed action', Imperfect: 'an unfinished or future action', 'Consecutive Imperfect': '“and then …” — telling what happened next', 'Consecutive Perfect': '“and …” — what will follow', 'Conjunction+Imperfect': '“and …”, unfinished or future' }[form];
    const stem = { Niphal: 'done to the subject (or to itself)', Piel: 'done with intensity', Pual: 'done with intensity, to the subject', Hiphil: 'causing it to happen', Hophal: 'caused to happen', Hithpael: 'done to oneself', Hitpael: 'done to oneself', Hitpaal: 'done to oneself', Hitpeel: 'done to oneself', Hishtaphel: 'done to oneself (bowing down)', Haphel: 'causing it to happen', Aphel: 'causing it to happen', Shaphel: 'causing it to happen', Tiphil: 'causing it to happen', Peil: 'done to the subject', Hothpaal: 'done to oneself', Nithpael: 'done to oneself', Ishtaphel: 'done to oneself' }[g.Stem];
    if (form === 'Infinitive') parts.push('“to …”');
    else if (form === 'Participle') parts.push(/Passive/.test(g.Voice || '') ? 'an “-ed” word' : 'an “-ing” word');
    else if (form === 'Participle passive') parts.push('an “-ed” word');
    else if (form === 'Imperative' || /^Imperative/.test(g.Mood || '')) parts.push('a command');
    if (hform) parts.push(hform);
    if (tense) parts.push(tense);
    if (stem) parts.push(stem);
    else if (!g.Stem) {
      const v = (g.Voice || '').replace(')', '');
      if (/^Passive$/.test(v)) parts.push('done to the subject');
      else if (/^Middle$/.test(v)) parts.push('done by the subject, for itself');
      else if (/^Middle or Passive$/.test(v)) parts.push('done by or to the subject');
    }
    const mood = { Subjunctive: 'what may or should happen', Optative: 'a wish or prayer', 'Jussive)': 'a wish: “let it …”', 'Cohortative)': '“let us …” or “let me …”' }[g.Mood];
    if (mood) parts.push(mood);
    if (who) parts.push(`subject: ${who}`);
    return `Verb (an action word)${parts.length ? `: ${parts.join(' · ')}` : ''}`;
  }
  const kind = /pronoun/i.test(fn) ? 'Pronoun (stands for someone)' : fn === 'Noun' ? (g['Name type'] || g.Form === 'Proper' ? 'A name' : 'Noun (a naming word)')
    : fn === 'Adjective' ? 'Adjective (a describing word)' : fn === 'Definite article' ? '“the”' : fn === 'Adverb' ? 'Adverb (how, when or where)'
      : fn === 'Conjunction' ? 'Joining word' : fn === 'Preposition' ? 'Preposition (in, on, to, from …)' : /Particle/.test(fn) ? 'A small word (particle)' : fn === 'Interjection' ? 'An exclamation' : fn;
  const cs = { Nominative: 'the subject', Accusative: 'the object', Genitive: '“of …”', Dative: '“to”, “for” or “with …”', Vocative: 'someone spoken to' }[g.Case];
  if (cs) parts.push(cs);
  if (g.State === 'Construct') parts.push('“… of”');
  if (g.Number === 'Plural') parts.push('more than one');
  else if (g.Number === 'Dual') parts.push('two');
  if (g.Extra === 'Comparative') parts.push('“more …”');
  if (g.Extra === 'Superlative') parts.push('“most …”');
  return `${kind}${parts.length ? `: ${parts.join(' · ')}` : ''}`;
}
const grammarLine = (exp) => (state.settings.grammarTerms ? shortGrammar(exp) : plainGrammar(exp));

// Override: word list with a grammar line per word
function renderWordsPane() {
  const pane = $('#pane-words');
  if (ws.view === 'strong') return renderStrongEntry();
  const x = state.xref;
  if (!x || x.verse.id !== ws.verseId) {
    pane.innerHTML = '<div class="empty">Select a verse to study its Hebrew or Greek words.</div>';
    return;
  }
  const langs = [...new Set(ws.words.map(wordLang))];
  const lang = langs.join(' / ');
  const html = [`<div class="xhead"><h2>${esc(x.verse.label)}</h2><div class="sub">${langCount(ws.words)} word${ws.words.length === 1 ? '' : 's'} · click an English word or a row</div></div>`];
  html.push(`<div class="ws-verse" id="wsVerse">${wrapWords(x.verse.text)}</div>`);
  if (!ws.words.length) {
    html.push('<div class="empty">No original-language tagging for this verse (it is absent from the Hebrew manuscript used).</div>');
  } else {
    html.push(`<div class="wslist-head"><span>English gloss</span><span>${lang}</span><span><span class="h-long">Transliteration</span><span class="h-short">Translit.</span></span><span>Strong's</span></div>`);
    for (const w of ws.words) {
      html.push(`<div class="wsrow${ws.selPos === w.pos ? ' on' : ''}" data-pos="${w.pos}" data-sn="${esc(w.strongs || '')}" title="${esc(w.def || '')}">
        <span class="gl">${esc(w.gloss)}</span><span class="og ${w.lang}">${esc(w.word)}</span>
        <span class="tl">${esc(w.translit)}</span>${strongChip(w.strongs)}
        ${w.grammar ? `<span class="gr" title="${esc(w.morph || '')}: ${esc(shortGrammar(w.grammar))}">${esc(grammarLine(w.grammar))}</span>` : ''}</div>`);
    }
  }
  html.push(`<div class="section-title">Webster's 1828 Dictionary</div>
    <form class="lookup" id="dictForm"><input id="dictInput" placeholder="Look up any word, e.g. conversation, prevent, charity" value="${esc(ws.dict ? ws.dict.query : '')}" /><button>Look up</button></form>
    <div id="dictOut">${ws.dict ? dictHtml(ws.dict) : '<div class="hint">KJV forms like “loveth” or “spake” are matched to their headwords.</div>'}</div>`);
  pane.innerHTML = html.join('');
}

// Override: word card with grammar line
async function showWordCard(word, rect, verseId, tokenIndex, tokenCount) {
  const card = $('#wordcard');
  const [d, words] = await Promise.all([tsk.dict(word), verseId === ws.verseId ? ws.words : tsk.words(verseId)]);
  const match = alignToken(word, words, tokenIndex, tokenCount);
  const label = verseId && state.xref && state.xref.verse.id === verseId ? state.xref.verse.label : '';
  card.innerHTML = `
    <div class="wc-head"><h4>${esc(word)}</h4><span class="hint">${esc(label)}</span><button class="x" title="Close (Esc)">&times;</button></div>
    ${match ? `<div class="wc-label">Original word (best match)</div>
      <div class="wc-strong"><span class="og">${esc(match.word)}</span><i>${esc(match.translit)}</i>${strongChip(match.strongs)}
      <span class="d"><b>${esc(match.gloss)}</b> — ${esc(match.def || '')}</span>
      ${match.grammar ? `<span class="d gr2" title="${esc(shortGrammar(match.grammar))}">${esc(grammarLine(match.grammar))}</span>` : ''}</div>` : ''}
    <div class="wc-label">Webster's 1828</div>
    ${d.headword ? `${d.headword !== word.toLowerCase() ? `<div class="hint">Entry: ${esc(d.headword.toUpperCase())}</div>` : ''}<div class="dict">${sanitize(d.html)}</div>` : `<div class="hint">No 1828 entry for “${esc(word)}”.</div>`}
    ${match && match.strongs ? `<button class="more" data-sn="${esc(match.strongs)}">Open ${esc(match.strongs)} word study</button>` : ''}
    <button class="more wc-behind" data-behind="${esc(word.toLowerCase())}">Every Hebrew and Greek word behind “${esc(word.toLowerCase())}” &#8250;</button>`;
  card.hidden = false;
  const w = card.offsetWidth, h = card.offsetHeight;
  const left = Math.min(Math.max(12, rect.left), window.innerWidth - w - 12);
  let top = rect.bottom + 8;
  if (top + h > window.innerHeight - 12) top = Math.max(12, rect.top - h - 8);
  card.style.left = `${left}px`;
  card.style.top = `${top}px`;
  card.scrollTop = 0;
}

// ===================================================================== search (override)
function renderSearch() {
  const s = state.search;
  $('#searchCount').textContent = s.q ? `(${s.total.toLocaleString()})` : '';
  const sn = (s.strongs || []).length ? ` · Strong's ${s.strongs.join(', ')}` : '';
  $('#searchStatus').textContent = s.error
    ? s.error
    : s.q
    ? `${s.total.toLocaleString()} verse${s.total === 1 ? '' : 's'} for ${s.q.includes('"') ? s.q : `“${s.q}”`}${sn}${s.total > s.results.length ? ` — showing ${s.results.length}` : ''}`
    : '';
  const box = $('#searchResults');
  if (!s.q) {
    box.innerHTML = helpHtml();
    return;
  }
  if (!s.results.length && !s.error) {
    box.innerHTML = '<div class="empty">No verses found.</div><div class="closest-box"></div><div class="similar-box"></div>';
    renderClosest(s.q, $('.closest-box', box)).then((found) => renderSimilar(s.q, $('.similar-box', box), found)).then(() => {
      if (state.search.q !== s.q) return;
      if (s.q.trim().split(/\s+/).length > 1) { // a question: ask the web with all of it, not one word of it
        $$('.sim-online', box).forEach((a) => { const n = a.nextElementSibling; if (n && n.classList.contains('sim-note')) n.remove(); a.remove(); });
        box.insertAdjacentHTML('afterbegin', `<div class="srch-top solo">${askWebBtn(s.q)}</div>`);
      } else if (!$('.sim-online', box)) box.insertAdjacentHTML('afterbegin', `<div class="srch-top solo">${askWebBtn(s.q)}</div>`);
    });
    return;
  }
  const one = /^[A-Za-z']{2,}$/.test(s.q.trim()) ? s.q.trim().toLowerCase() : '';
  box.innerHTML =
    `<div class="srch-top${one ? '' : ' solo'}">${one ? `<button class="srch-b1" data-behind="${esc(one)}">Hebrew and Greek behind “${esc(one)}” &#8250;</button>` : ''}${askWebBtn(s.q)}</div>` +
    s.results
      .map((r) => {
        let t = hiliteTerms(r.text, s.q.replace(/\b[HGhg]\d{1,4}[a-z]?\b/g, ' '));
        if (r.glosses) t = hiliteGloss(r.text, r.glosses, '').replace(/<b>/g, '<b class="sg">');
        return `<div class="hit" data-id="${r.id}"><div class="lab">${esc(r.label)}${r.glosses ? `<span class="gls">${esc(r.glosses)}</span>` : ''}</div><div class="t">${t}</div></div>`;
      })
      .join('') + (s.total > s.results.length ? '<button class="more">Load more results</button>' : '');
}
// 1.7.26: ask the web anything typed in the search box (opens the browser; needs the internet)
const askWebUrl = (q) => `https://www.google.com/search?q=${encodeURIComponent(`${q} — KJV scripture with the verses quoted`)}`;
const askWebBtn = (q) => `<a class="srch-b2 ask-web" href="${askWebUrl(q)}" target="_blank" rel="noopener" title="Opens your web browser (needs the internet)">Ask the web &#8599;</a>`;


/* 1.7: nothing found. 1.7.11: when the word is not in the KJV at all, say so, and give only what the sources
   say: the KJV words Webster's 1828 defines with it ("careful: Full of care; anxious; solicitous"), words spelled
   like it (for a typing slip), and a search online for when the internet is there. */
const onlineSearchUrl = (w) => `https://www.google.com/search?q=${encodeURIComponent(`KJV Bible verses about ${w}, with the full verse text`)}`;
async function renderSimilar(q, box, closestShown = false) {
  // the first word the KJV does not have ("be anxious for nothing" -> anxious), or else the first word
  const words = q.replace(/\b[HGhg]\d{1,4}[a-z]?\b/g, ' ').replace(/[-"*]/g, ' ').trim().split(/\s+/).filter((w) => /[a-z]{3}/i.test(w));
  if (!words.length) return;
  let r = null;
  for (const w of words.slice(0, 8)) {
    const s = await tsk.similar(w).catch(() => null);
    if (s && !s.exact) { r = s; break; }
    if (!r) r = s;
  }
  if (!r || state.search.q !== q || state.search.results.length) return;
  const parts = [];
  if (r.exact) {
    if (!r.like.length || closestShown) return; // the closest verses already answer a search of several words
    parts.push(`<p>Nothing has all of those words together. Words like “${esc(r.word)}” in the KJV:</p>`);
  } else {
    parts.push(`<p class="sim-lead">“${esc(r.word)}” is not a word in the King James Bible.</p>`);
    if (r.webster.length) {
      parts.push(`<div class="sim-sec">Webster's 1828 Dictionary uses it to define these KJV words</div>
        ${r.webster.map((d) => `<button class="sim-web" data-sim-q="${esc(d.word)}"><b>${esc(d.word)}</b> <span class="sim-n">${d.n.toLocaleString()} verse${d.n === 1 ? '' : 's'}</span><br><span class="sim-def">“${esc(d.sense)}”</span></button>`).join('')}`);
    }
  }
  if (r.like.length) parts.push(`<div class="sim-sec">${r.exact ? 'Words like it' : 'Words spelled like it'}</div><div class="sim-words">${r.like.map((w) => `<button class="sim-word" data-sim-q="${esc(w.word)}">${esc(w.word)} <span>${w.n}</span></button>`).join('')}</div>`);
  if (!r.exact) parts.push(`<a class="sim-online" href="${onlineSearchUrl(r.word)}" target="_blank" rel="noopener">Search the web for KJV verses about “${esc(r.word)}” &#8599;</a><div class="sim-note">Opens your web browser (needs the internet). Bring what you find back here to study it in the KJV.</div>`);
  box.innerHTML = `<div class="similar">${parts.join('')}</div>`;
  if (!r.exact) $('#searchStatus').textContent = `“${r.word}” is not in the King James Bible`;
}

/* 1.7.15: nothing has all of the words: show the verses closest to what was typed ("thy word is a lamp to my
   feet" -> Psalm 119:105 "...a lamp unto my feet"). A one-word search keeps the help above. */
async function renderClosest(q, box) {
  if (!box || /\bOR\b|(^|\s)-\w/.test(q)) return false; // OR and -word searches mean exactly what they say
  const r = await tsk.closest(q, $('#scopeSel').value).catch(() => null);
  if (!r || !r.results.length || state.search.q !== q || state.search.results.length) return false;
  const words = r.words.join(' ');
  const fixed = r.fixed.length ? `<div class="cl-fixed">Read ${r.fixed.map((f) => `“${esc(f.from)}” as <b>${esc(f.to)}</b>${f.webster ? ` (Webster's 1828: “${esc(f.webster)}”)` : ''}`).join(', ')}</div>` : '';
  box.innerHTML = `<div class="closest"><div class="sim-sec">Closest verses</div>
    <div class="cl-note">Not your exact words, but these verses have most of them.</div>${fixed}
    ${r.results.map((v) => `<div class="hit" data-id="${v.id}"><div class="lab">${esc(v.label)}</div><div class="t">${hiliteTerms(v.text, words)}</div>${viaHtml(v.via)}</div>`).join('')}</div>`;
  const empty = box.parentElement && $('.empty', box.parentElement);
  if (empty) empty.textContent = 'No verse has all of those words.';
  return true;
}

// "love": here the Greek agápē (G26), which the KJV gives as (feast of) charity(-ably), dear, love — Strong's own list
function viaHtml(via) {
  if (!via || !via.length) return '';
  return via.map((x) => {
    const kjv = x.kjv.length > 90 ? `${x.kjv.slice(0, 88).replace(/[\s,(]+[^\s,]*$/, '')}…` : x.kjv;
    return `<div class="cl-via">“${esc(x.word)}”: here the ${x.strongs[0] === 'G' ? 'Greek' : /^\(Aramaic\)/.test(x.derivation || '') ? 'Aramaic' : 'Hebrew'} <i>${esc(x.xlit || x.lemma)}</i> (${esc(x.strongs)}), which the KJV gives as ${esc(kjv)}</div>`;
  }).join('');
}

function helpHtml() {
  return `<div class="help hint">
    <p><b>Search tips</b></p>
    <p><code>faith hope charity</code> — verses containing all of the words</p>
    <p><code>"living water"</code> — an exact phrase</p>
    <p><code>shepherd OR sheep</code> — either word</p>
    <p><code>grace -law</code> — leave out verses with a word</p>
    <p><code>redeem*</code> — word beginnings (redeem, redeemed, redeemer…)</p>
    <p><code>G25</code> — every verse using Greek <i>agapaō</i>; <code>H2617 mercy</code> — Hebrew <i>hesed</i> where the KJV says “mercy”</p>
    <p><code>G26 -love</code> — where <i>agapē</i> is translated some other way (e.g. “charity”)</p>
    <p>Word endings are matched loosely, so <code>love</code> also finds <i>loved</i> and <i>loveth</i>.</p>
    <p><b>Go to</b> box: <code>John 3:16</code>, <code>jn 3 16</code>, <code>1 cor 13:4-7</code>, <code>Ps 23</code>.</p>
    <p>Everything else you can do: ${typeof isPhone === 'function' && isPhone() ? 'More' : 'Menu'} › How to…</p>
  </div>`;
}

// ===================================================================== notes manager (override)
// Verses highlighted together are listed together: a run of verses in the same colour, with no notes among
// them, is one row ("Genesis 1:1–4") rather than four. (A verse with a note keeps its own row.)
function groupMarks(verses, memo) {
  const out = [];
  const byGroup = new Map(); // highlighted together (even apart, like 1:1 and 1:5): one row
  for (const v of verses) {
    const hl = state.highlights[v.id];
    const plain = hl && !state.notes[v.id];
    const gid = plain && state.hlGroups[v.id];
    if (gid) {
      const g = byGroup.get(gid);
      if (g && g.hl === hl) { g.verses.push(v); continue; }
      const row = { verses: [v], hl, plain, gid };
      byGroup.set(gid, row);
      out.push(row);
      continue;
    }
    const last = out[out.length - 1];
    if (last && plain && last.plain && !last.gid && last.hl === hl && v.id === last.verses[last.verses.length - 1].id + 1) last.verses.push(v);
    else out.push({ verses: [v], hl, plain });
  }
  for (const g of out) g.label = rangeLabel(g.verses.map((v) => v.label));
  return out;
}
// "Genesis 1:1", "Genesis 1:1–4", "Genesis 1:1–3, 5", "Genesis 1:31; 2:1"
function rangeLabel(labels) {
  if (labels.length === 1) return labels[0];
  const parts = [];
  let book = null;
  for (const l of labels) {
    const m = l.match(/^(.*) (\d+):(\d+)$/);
    if (!m) { parts.push({ book: l, ch: '', vs: [] }); continue; }
    const last = parts[parts.length - 1];
    if (last && last.book === m[1] && last.ch === m[2]) last.vs.push(Number(m[3]));
    else parts.push({ book: m[1], ch: m[2], vs: [Number(m[3])] });
  }
  const runs = (vs) => {
    const r = [];
    for (const n of vs) { const t = r[r.length - 1]; if (t && n === t[1] + 1) t[1] = n; else r.push([n, n]); }
    return r.map(([a, b]) => (a === b ? `${a}` : `${a}–${b}`)).join(', ');
  };
  return parts.map((p, i) => `${i && p.book === parts[i - 1].book ? '' : `${p.book} `}${p.ch}:${runs(p.vs)}`).join('; ');
}

async function renderMarks() {
  // Notes › Notes (verses with a note or tags) and Notes › Highlights; the other views live in study.js and walk.js
  const view = typeof v32 !== 'undefined' && ['hl', 'notes'].includes(v32.marksView) ? v32.marksView : 'all';
  const noted = new Set();
  for (const k of Object.keys(state.notes)) if (state.notes[k]) noted.add(Number(k));
  for (const k of Object.keys(state.tags || {})) noted.add(Number(k));
  const lit = new Set(Object.keys(state.highlights || {}).map(Number));
  const memo = new Set(Object.keys(state.memory || {}).map(Number));
  const all = new Set([...noted, ...lit, ...memo]);
  $('#markCount').textContent = all.size ? `(${all.size})` : '';

  const tagCounts = {};
  for (const list of Object.values(state.tags || {})) for (const t of list) tagCounts[t] = (tagCounts[t] || 0) + 1;
  const colorCounts = {};
  for (const c of Object.values(state.highlights || {})) colorCounts[c] = (colorCounts[c] || 0) + 1;

  let list = [...(view === 'hl' ? lit : view === 'notes' ? noted : all)].sort((a, b) => a - b);
  if (view === 'notes' && v3.markTag) list = list.filter((id) => (state.tags[id] || []).includes(v3.markTag));
  if (view === 'hl' && v3.markColor) list = list.filter((id) => state.highlights[id] === v3.markColor);
  const verses = await tsk.versesByIds(list);
  const q = v3.markQuery.trim().toLowerCase();
  const shown = q
    ? verses.filter((v) => [v.label, v.text, state.notes[v.id] || '', (state.tags[v.id] || []).join(' ')].join(' ').toLowerCase().includes(q))
    : verses;

  const pane = $('#pane-marks');
  const hadFocus = document.activeElement && document.activeElement.id === 'markSearch';
  const head = view === 'hl'
    ? (Object.keys(colorCounts).length ? `<div class="tagbar hlbar-f">${HL_COLORS.filter((c) => colorCounts[c]).map((c) => `<button class="tag hlf${v3.markColor === c ? ' on' : ''}" data-hlf="${c}" title="${esc(hlName(c))}"><i class="dot hl-${c}"></i> ${hlName(c) !== c ? `<b>${esc(hlName(c))}</b> ` : ''}<span>${colorCounts[c]}</span></button>`).join('')}<button class="tag hlf-name" data-act="nameColours" title="Give each colour a meaning, e.g. Promises, Prayer">Name the colours…</button></div>` : '')
    : '';
  const empty = view === 'hl'
    ? (lit.size ? 'Nothing matches.' : 'No highlights yet. Tap a verse and pick a highlight colour — highlighted verses are kept here.')
    : view === 'notes'
      ? (noted.size ? 'Nothing matches.' : 'No notes yet. Tap a verse and choose Note — or write in the box under Related verses.')
      : (all.size ? 'Nothing matches.' : 'Nothing marked yet. Tap a verse to highlight it, write a note or memorize it — everything you mark is kept here.');
  pane.innerHTML = `${head}
    <input id="markSearch" class="marksearch" placeholder="${view === 'hl' ? 'Search your highlighted verses' : view === 'notes' ? 'Search your notes' : 'Search everything you have marked'}" value="${esc(v3.markQuery)}" />` +
    (shown.length
      ? groupMarks(shown, memo)
          .map((g) => {
            const v = g.verses[0];
            const ids = g.verses.map((x) => x.id);
            const hl = state.highlights[v.id];
            const tags = state.tags[v.id] || [];
            const multi = g.verses.length > 1;
            return `<div class="mark${hl ? ` hlbar hl-${hl}` : ''}" data-id="${v.id}" data-e="${ids[ids.length - 1]}"><div class="top"><span class="lab">${esc(g.label)}</span>
            ${ids.some((i) => memo.has(i)) ? '<i class="m-mem" title="memory verse">&#9670;</i>' : ''}${view === 'hl' ? `<button class="del" data-unhl="${ids.join(',')}" title="Remove highlight">&times;</button>` : view === 'notes' ? `<button class="del" data-unnote="${v.id}" title="Delete this note">&times;</button>` : `<button class="del" data-unmark="${ids.join(',')}" title="Remove the note, highlight and memory verse from ${esc(g.label)}">&times;</button>`}</div>
            <div class="t">${g.verses.map((x) => (multi ? `<sup>${x.label.split(':').pop()}</sup> ` : '') + esc(x.text)).join(' ')}</div>
            ${tags.length ? `<div class="mtags">${tags.map((t) => `<span>#${esc(t)}</span>`).join('')}</div>` : ''}
            ${state.notes[v.id] ? `<div class="nt">${esc(state.notes[v.id])}</div>` : ''}</div>`;
          })
          .join('')
      : `<div class="empty">${empty}</div>`);
  if (hadFocus) {
    const inp = $('#markSearch');
    inp.focus();
    inp.setSelectionRange(inp.value.length, inp.value.length);
  }
}

// ===================================================================== study sheet
async function buildSheet(id) {
  const [x, words, topics] = await Promise.all([tsk.xrefs(id), tsk.words(id), tsk.naveForVerse(id)]);
  const groups = await Promise.all(
    x.groups.map(async (g) => ({
      ...g,
      texts: await Promise.all(g.refs.map((r) => tsk.passage(r.start, Math.min(r.end, r.start + 4)))),
    }))
  );
  const note = state.notes[id];
  const tags = state.tags[id] || [];
  const date = new Date().toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' });
  const html = `<!doctype html><html><head><meta charset="utf-8"><title>${esc(x.verse.label)} — Study sheet</title>
<style>
  body { font-family: Georgia, 'Times New Roman', serif; color: #1f1b16; font-size: 11pt; line-height: 1.45; }
  h1 { font-size: 20pt; font-weight: normal; margin: 0 0 4pt; }
  h2 { font-size: 12pt; text-transform: uppercase; letter-spacing: .08em; color: #1f3a6b; border-bottom: 1px solid #d6dbe6; padding-bottom: 3pt; margin: 18pt 0 8pt; font-family: 'Segoe UI', Arial, sans-serif; }
  .meta { color: #6b6155; font-size: 9pt; font-family: 'Segoe UI', Arial, sans-serif; }
  .verse { font-size: 14pt; background: #f1f4fa; padding: 10pt 12pt; border-left: 3pt solid #1f3a6b; margin: 10pt 0; }
  .note { white-space: pre-wrap; background: #fffdf9; border: 1px solid #e1dccf; padding: 8pt 10pt; }
  .tags span { font-family: 'Segoe UI', Arial, sans-serif; font-size: 9pt; background: #e4eaf5; padding: 1pt 6pt; border-radius: 8pt; margin-right: 4pt; }
  .kw { font-weight: bold; color: #1f3a6b; margin-top: 8pt; }
  .ref { margin: 2pt 0 2pt 12pt; }
  .ref b { font-family: 'Segoe UI', Arial, sans-serif; font-size: 9pt; color: #8a6414; }
  table { border-collapse: collapse; width: 100%; font-size: 10pt; }
  td, th { border-bottom: 1px solid #e1dccf; padding: 3pt 5pt; text-align: left; vertical-align: top; }
  th { font-family: 'Segoe UI', Arial, sans-serif; font-size: 8pt; text-transform: uppercase; color: #6b6155; }
  .og { font-size: 13pt; }
  .H { direction: rtl; }
  .topics { font-family: 'Segoe UI', Arial, sans-serif; font-size: 9.5pt; }
  .credits { margin-top: 24pt; font-size: 7.5pt; color: #8a8072; font-family: 'Segoe UI', Arial, sans-serif; }
  h2, .kw { page-break-after: avoid; }
</style></head><body>
<h1>${esc(x.verse.label)}</h1>
<div class="meta">King James Version · Study sheet · ${esc(date)}</div>
<div class="verse">${esc(x.verse.text)}</div>
${tags.length ? `<div class="tags">${tags.map((t) => `<span>#${esc(t)}</span>`).join('')}</div>` : ''}
${note ? `<h2>My notes</h2><div class="note">${esc(note)}</div>` : ''}
<h2>Treasury of Scripture Knowledge</h2>
${groups.length ? groups
  .map((g, i) => `<div class="kw">${i + 1}. ${esc(g.anchor || '(whole verse)')}</div>${g.texts
    .map((p, j) => `<div class="ref"><b>${esc(g.refs[j].label)}</b> ${p.verses.map((v) => esc(v.text)).join(' ')}${g.refs[j].end > g.refs[j].start + 4 ? ' …' : ''}</div>`)
    .join('')}`)
  .join('') : '<p>No TSK entries for this verse.</p>'}
${words.length ? `<h2>Word study</h2><table><tr><th>English</th><th>Original</th><th>Translit.</th><th>Strong's</th><th>Grammar</th><th>Definition</th></tr>
${words.map((w) => `<tr><td>${esc(w.gloss)}</td><td class="og ${w.lang}">${esc(w.word)}</td><td><i>${esc(w.translit)}</i></td><td>${esc(w.strongs || '')}</td><td>${esc(shortGrammar(w.grammar))}</td><td>${esc(w.def || '')}</td></tr>`).join('')}</table>` : ''}
${topics.length ? `<h2>Nave's Topical Bible</h2><div class="topics">Topics that cite this verse: ${topics.map((t) => esc(t.subject)).join(' · ')}</div>` : ''}
<div class="credits">KJV (public domain). Treasury of Scripture Knowledge via CrossReferences.org (CC BY 4.0). Hebrew/Greek data: STEPBible.org, Tyndale House (CC BY 4.0).
Strong's (public domain; Open Scriptures CC BY-SA). Nave's Topical Bible (public domain; BibleData CC BY 4.0).</div>
</body></html>`;
  return { html, name: `${x.verse.label} - study sheet` };
}

async function exportSheet(print) {
  const id = state.cur.sel;
  if (!id) return toast('Select a verse first');
  toast(print ? 'Preparing to print…' : 'Building study sheet…');
  const { html, name } = await buildSheet(id);
  if (print) await tsk.printSheet(html);
  else {
    const saved = await tsk.exportSheet(html, name);
    if (saved) toast('Study sheet saved');
  }
}

// ===================================================================== following references
// Related: tapping a reference studies that verse; a button at the top goes back to the verse you came from
// (and back again, one step at a time). Alt+← does the same through the history.
{
  const back = []; // verse ids, most recent last
  let following = false;
  document.addEventListener('click', (e) => {
    if (!state.xref) return;
    const sb = e.target.closest('.study-back');
    if (sb) {
      e.stopPropagation();
      following = true;
      go({ id: back.pop() });
      return;
    }
    if (!e.shiftKey && e.target.closest('#pane-refs .ref')) { // Shift-click pins instead
      back.push(state.xref.verse.id);
      following = true;
    }
  }, true);
  const prev = window.v3OnVerse;
  window.v3OnVerse = (id, x) => {
    if (prev) prev(id, x);
    if (!following) back.length = 0; // a verse chosen some other way starts afresh
    following = false;
    while (back.length && back[back.length - 1] === id) back.pop();
    if (!back.length) return;
    const to = back[back.length - 1];
    tsk.versesByIds([to]).then(([v]) => {
      if (!v || !state.xref || state.xref.verse.id !== id || $('#pane-refs .study-back')) return;
      $('#pane-refs').insertAdjacentHTML('afterbegin', `<button class="study-back">&#8249; Back to ${esc(v.label)}</button>`);
    });
  };
}

// ===================================================================== events
function wireV3() {
  // trail
  $('#trailItems').addEventListener('click', (e) => {
    const c = e.target.closest('.crumb');
    if (!c) return;
    v3.skipTrail = true;
    v3.cursor = Number(c.dataset.i);
    go({ id: Number(c.dataset.id) });
  });
  $('#trailClear').addEventListener('click', () => {
    state.trail = state.cur.sel ? [state.cur.sel] : [];
    v3.cursor = state.trail.length - 1;
    saveUser(['trail']);
    renderTrail();
  });

  // highlight + tags (refs pane)
  $('#pane-refs').addEventListener('click', (e) => {
    const d = e.target.closest('.v3tools .dot');
    if (d && state.xref) highlightSelected(state.xref.verse.id, d.dataset.hl);
  });
  $('#pane-refs').addEventListener('change', (e) => {
    if (e.target.classList.contains('tagin')) setTags(Number(e.target.dataset.id), e.target.value);
  });
  $('#pane-refs').addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && e.target.classList.contains('tagin')) {
      e.preventDefault();
      setTags(Number(e.target.dataset.id), e.target.value);
      e.target.blur();
      toast('Tags saved');
    }
  });

  // topics
  let tq;
  $('#pane-topics').addEventListener('input', (e) => {
    if (e.target.id !== 'topicInput') return;
    clearTimeout(tq);
    tq = setTimeout(async () => {
      v3.topicQuery = e.target.value.trim();
      v3.topicResults = v3.topicQuery ? await tsk.naveSearch(v3.topicQuery) : [];
      const pos = e.target.selectionStart;
      renderTopicList();
      const inp = $('#topicInput');
      inp.focus();
      inp.setSelectionRange(pos, pos);
    }, 200);
  });
  $('#pane-topics').addEventListener('submit', async (e) => {
    if (e.target.id !== 'topicForm') return;
    e.preventDefault();
    v3.topicQuery = $('#topicInput').value.trim();
    v3.topicResults = v3.topicQuery ? await tsk.naveSearch(v3.topicQuery) : [];
    if (v3.topicResults.length === 1) return openTopic(v3.topicResults[0].id);
    renderTopicList();
  });
  $('#pane-topics').addEventListener('click', (e) => {
    const t = e.target.closest('[data-topic]');
    if (t) return openTopic(Number(t.dataset.topic));
    if (e.target.closest('[data-act="topicBack"]')) return renderTopicList();
    const tv = e.target.closest('[data-act="topicTrace"], [data-act="topicBySubject"]');
    if (tv) {
      state.settings.topicTrace = tv.dataset.act === 'topicTrace';
      saveUser(['settings']);
      return renderTopic().then(() => ($('#pane-topics').scrollTop = 0));
    }
    const jump = e.target.closest('[data-trjump]');
    if (jump) {
      const it = $(`#tr-${jump.dataset.trjump}`);
      if (it) {
        it.scrollIntoView({ block: 'start', behavior: 'smooth' });
        it.classList.add('flash');
        setTimeout(() => it.classList.remove('flash'), 1200);
      }
      return;
    }
    if (e.target.closest('[data-act="topicText"]')) {
      state.settings.topicText = !state.settings.topicText;
      saveUser(['settings']);
      const y = $('#pane-topics').scrollTop;
      return renderTopic().then(() => ($('#pane-topics').scrollTop = y));
    }
    const r = e.target.closest('.ref');
    if (r) {
      hidePreview();
      go({ id: Number(r.dataset.s), endId: Number(r.dataset.e) }).then(() => switchTab('topics'));
    }
  });

  // notes manager extras
  $('#pane-marks').addEventListener('click', (e) => {
    const t = e.target.closest('[data-tag]');
    if (t) {
      v3.markTag = v3.markTag === t.dataset.tag ? null : t.dataset.tag;
      renderMarks();
    }
  });
  let mq;
  $('#pane-marks').addEventListener('input', (e) => {
    if (e.target.id !== 'markSearch') return;
    clearTimeout(mq);
    mq = setTimeout(() => {
      v3.markQuery = e.target.value;
      renderMarks();
    }, 200);
  });

  // study sheet + menu
  $('#btnSheet').addEventListener('click', () => exportSheet(false));
  tsk.onMenu((cmd) => {
    if (cmd === 'exportSheet') exportSheet(false);
    else if (cmd === 'printSheet') exportSheet(true);
    else if (cmd === 'clearTrail') $('#trailClear').click();
    else if (cmd.startsWith('tab:')) switchTab(cmd.slice(4));
  });

  // re-apply highlights when the reader re-renders selection
  renderTrail();
}

wireV3();
