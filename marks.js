'use strict';
/* 1.7.22: key-word marking, "What I learn about" lists.
   The way of Torrey (How to Study the Bible, 1896) and the inductive method: mark a book's key words the same way all
   through it, and gather what you learn about each. Everything here is your own work laid
   over the KJV text; the words of the text are never changed.
   state.kwmarks = { [book]: [{ id, label, forms: ['rejoice', …], c: 0–5, s: '▲', notes: { [verseId]: text } }] }
*/

(() => {
const KW_COLORS = ['gold', 'green', 'blue', 'pink', 'violet', 'orange'];
const KW_SYMS = ['☀︎', '♥︎', '▲', '✚', '★', '◆', '●', '■'];
const kwBook = {}; // book -> [{ id, ch, vs, text }], read once from the KJV in the app
const kwRe = (forms) => new RegExp(`\\b(${forms.map((f) => f.replace(/[^a-z']/gi, '')).filter(Boolean).join('|')})\\b`, 'gi');
const kwList = (b) => (state.kwmarks && state.kwmarks[b]) || [];
const kwShow = () => !state.settings || state.settings.kwShow !== false;
const kwSave = () => saveUser(['kwmarks']);
const kwName = (b) => (b === 19 ? 'Psalms' : state.books[b - 1].name);

async function kwVerses(b) {
  if (kwBook[b]) return kwBook[b];
  const out = [];
  for (let c = 1; c <= state.books[b - 1].chapters; c++) {
    const d = await tsk.chapter(b, c, dataTr());
    for (const v of d.verses) out.push({ id: v.id, ch: c, vs: v.vs, text: v.text });
  }
  kwBook[b] = out;
  return out;
}
// how a word is most often written in the book's KJV text: "God", "LORD", but "rejoice"
async function kwCase(b, w) {
  const n = new Map();
  const re = new RegExp(`\\b${w.replace(/[^a-z']/gi, '')}\\b`, 'gi');
  for (const v of await kwVerses(b)) for (const x of v.text.match(re) || []) n.set(x, (n.get(x) || 0) + 1);
  let best = w, k = 0;
  for (const [x, c] of n) if (c > k || (c === k && x === x.toLowerCase())) { best = x; k = c; }
  return best;
}
// marks named before 1.7.25 were all in lower case ("god"): give them the book's own capitals
async function kwFixLabels(b) {
  let changed = false;
  for (const m of kwList(b)) {
    if (m.label !== m.label.toLowerCase() || !/^[a-z']+$/.test(m.label)) continue;
    const c = await kwCase(b, m.label);
    if (c !== m.label) { m.label = c; changed = true; }
  }
  if (changed) kwSave();
  return changed;
}
// every place a mark's words stand in its book
async function kwHits(b, m) {
  const re = kwRe(m.forms);
  const out = [];
  for (const v of await kwVerses(b)) {
    const n = (v.text.match(re) || []).length;
    if (n) out.push({ ...v, n });
  }
  return out;
}
const kwCount = (hits) => hits.reduce((a, h) => a + h.n, 0);

// ---------------------------------------------------------------- painting the marks on the chapter
function paintKeywords() {
  const old = $('#kwBar');
  if (old) old.remove();
  const b = state.cur && state.cur.book;
  const marks = b ? kwList(b) : [];
  const head = $('#readerInner .chapter-head');
  if (head && marks.length) {
    head.insertAdjacentHTML('afterend', `<div id="kwBar" class="kwbar${kwShow() ? '' : ' off'}">${marks.map((m) => `<button class="kwchip kw-${KW_COLORS[m.c]}" data-kwlearn="${m.id}" title="What I learn about ${esc(m.label)}"><span class="kws">${m.s}</span>${esc(m.label)}</button>`).join('')}<button class="kwmore" data-kwopen="1">Marks &#8250;</button></div>`);
  }
  if (!marks.length || !kwShow()) return;
  for (const m of marks) {
    const re = kwRe(m.forms);
    for (const el of $$('#readerInner .verse')) {
      const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT, {
        acceptNode: (n) => (n.parentElement.closest('.vn, .kwm, [class^="m-"], button, sup') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT),
      });
      const nodes = [];
      while (walker.nextNode()) nodes.push(walker.currentNode);
      for (const t of nodes) {
        re.lastIndex = 0;
        if (!re.test(t.nodeValue)) continue;
        re.lastIndex = 0;
        const frag = document.createDocumentFragment();
        let pos = 0;
        for (const hit of t.nodeValue.matchAll(re)) {
          frag.append(t.nodeValue.slice(pos, hit.index));
          const s = document.createElement('span');
          s.className = `kwm kw-${KW_COLORS[m.c]}`;
          s.dataset.sym = m.s;
          s.textContent = hit[0];
          frag.append(s);
          pos = hit.index + hit[0].length;
        }
        frag.append(t.nodeValue.slice(pos));
        t.replaceWith(frag);
      }
    }
  }
}

// ---------------------------------------------------------------- choosing a word and its forms
const kwDraft = { b: 0, id: null, label: '', forms: [], found: [], c: 0, s: KW_SYMS[0], extra: '' };
// the word's own beginning, so that rejoice finds rejoiced and rejoicing ("rejoic")
function kwStem(w) {
  let s = w.toLowerCase().replace(/[^a-z]/g, '');
  for (const end of ['eth', 'est', 'ing', 'ed', 'es', 's', 'e']) if (s.length - end.length >= 3 && s.endsWith(end)) { s = s.slice(0, -end.length); break; }
  return s;
}
// the words in this book's KJV text that begin that way, with how often each stands there
async function kwForms(b, word) {
  const st = kwStem(word);
  if (!st) return [];
  const re = new RegExp(`\\b${st}[a-z']*`, 'gi');
  const n = new Map();
  for (const v of await kwVerses(b)) for (const w of v.text.match(re) || []) n.set(w.toLowerCase(), (n.get(w.toLowerCase()) || 0) + 1);
  return [...n].sort((a, z) => z[1] - a[1]).map(([f, k]) => ({ f, k }));
}

async function openMarkWord(verseId) {
  const b = state.cur.book;
  const v = state.chapter && state.chapter.verses.find((x) => x.id === verseId);
  const words = v ? [...new Set(v.text.match(/[A-Za-z']+/g) || [])].filter((w) => w.length > 2) : [];
  openModal(`<div class="kicker">Mark a word · ${esc(kwName(b))}</div><h2 class="m-title">Which word?</h2>
    ${v ? `<p class="hint">${esc(`${state.chapter.name} ${state.chapter.ch}:${v.vs}`)} — tap the word to mark through ${esc(kwName(b))}.</p>
      <div class="kwwords">${words.map((w) => `<button data-kwword="${esc(w)}">${esc(w)}</button>`).join('')}</div>` : ''}
    <form class="kwtype" data-kwtype="1"><input id="kwTypeIn" placeholder="Or type a word" autocomplete="off" /><button>Next</button></form>`, 'm-kw');
}

async function openMarkForms(b, word, editId) {
  const ex = editId ? kwList(b).find((m) => m.id === editId) : null;
  Object.assign(kwDraft, ex
    ? { b, id: ex.id, label: ex.label, forms: [...ex.forms], c: ex.c, s: ex.s }
    : { b, id: null, label: await kwCase(b, word), forms: null, c: kwList(b).length % KW_COLORS.length, s: KW_SYMS[kwList(b).length % KW_SYMS.length] });
  const seeds = ex ? ex.forms : [word];
  const found = new Map();
  for (const w of seeds) for (const x of await kwForms(b, w)) found.set(x.f, x.k);
  for (const f of ex ? ex.forms : []) if (!found.has(f)) found.set(f, 0);
  kwDraft.found = [];
  for (const [f, k] of found) kwDraft.found.push({ f, k, show: await kwCase(b, f) });
  if (!kwDraft.forms) kwDraft.forms = kwDraft.found.map((x) => x.f);
  paintMarkForms();
}
function paintMarkForms() {
  const d = kwDraft;
  const total = d.found.filter((x) => d.forms.includes(x.f)).reduce((a, x) => a + x.k, 0);
  openModal(`<div class="kicker">Mark a word · ${esc(kwName(d.b))}</div><h2 class="m-title">${d.id ? 'Edit mark' : `Mark “${esc(d.label)}”`}</h2>
    <label class="kwlab">Name <input id="kwLabel" value="${esc(d.label)}" maxlength="40" /></label>
    <p class="hint">${d.found.length ? `Forms found in the KJV text of ${esc(kwName(d.b))}. Untick any you don't want.` : `Not found in ${esc(kwName(d.b))}.`}</p>
    <div class="kwforms">${d.found.map((x) => `<label class="kwform"><input type="checkbox" data-kwform="${esc(x.f)}" ${d.forms.includes(x.f) ? 'checked' : ''} /><span>${esc(x.show || x.f)}</span><em>${x.k}</em></label>`).join('')}</div>
    <form class="kwtype" data-kwadd="1"><input id="kwAddIn" placeholder="Add another word, such as joy" autocomplete="off" /><button>Add</button></form>
    <div class="section-title">Colour</div>
    <div class="kwcolors">${KW_COLORS.map((c, i) => `<button class="kwsw kw-${c}${d.c === i ? ' on' : ''}" data-kwc="${i}" aria-label="${c}"></button>`).join('')}</div>
    <div class="section-title">Symbol</div>
    <div class="kwsyms">${KW_SYMS.map((s) => `<button class="kwsy${d.s === s ? ' on' : ''}" data-kws="${s}">${s}</button>`).join('')}</div>
    <div class="kwpreview">Looks like: <span class="kwm kw-${KW_COLORS[d.c]}" data-sym="${d.s}">${esc(d.forms[0] || d.label)}</span></div>
    <div class="fm-foot">${d.id ? '<button class="danger" data-kwact="remove">Remove mark</button>' : ''}<button class="primary" data-kwact="save" ${total ? '' : 'disabled'}>${d.id ? 'Save' : `Mark ${total} place${total === 1 ? '' : 's'}`}</button></div>`, 'm-kw');
}

// ---------------------------------------------------------------- the marks of a book
async function openMarks(b = state.cur.book) {
  kwDraft.b = b;
  await kwFixLabels(b);
  const marks = kwList(b);
  const rows = [];
  for (const m of marks) rows.push({ m, n: kwCount(await kwHits(b, m)) });
  openModal(`<div class="kicker">Key words</div><h2 class="m-title">Marks in ${esc(kwName(b))}</h2>
    ${rows.length ? `<div class="kwrows">${rows.map(({ m, n }) => `<div class="kwrow"><span class="kwm kw-${KW_COLORS[m.c]}" data-sym="${m.s}">${esc(m.label)}</span><span class="kwn">${n} place${n === 1 ? '' : 's'}</span>
      <button data-kwlearn="${m.id}">What I learn</button><button data-kwedit="${m.id}">Edit</button></div>`).join('')}</div>`
      : `<p class="hint">Mark a key word and it shows in the same colour and symbol all through ${esc(kwName(b))}. Tap a verse, then Highlight › Mark a word, or start here.</p>`}
    <div class="kwbtns"><button data-kwnew="1">+ Mark a word</button></div>
    ${rows.length ? `<label class="kwtoggle"><input type="checkbox" data-kwshow="1" ${kwShow() ? 'checked' : ''} /> Show marks while reading</label>
      <div class="fm-foot"><button class="danger" data-kwact="removeAll">Remove all marks in ${esc(kwName(b))}</button></div>` : ''}`, 'm-kw');
}

// ---------------------------------------------------------------- What I learn about ___
async function openLearn(b, id) {
  kwDraft.b = b;
  await kwFixLabels(b);
  const m = kwList(b).find((x) => x.id === id);
  if (!m) return openMarks(b);
  const hits = await kwHits(b, m);
  const re = kwRe(m.forms);
  const mark = (t) => esc(t).replace(re, (w) => `<span class="kwm kw-${KW_COLORS[m.c]}" data-sym="${m.s}">${w}</span>`);
  openModal(`<div class="kicker">What I learn about</div><h2 class="m-title"><span class="kwm kw-${KW_COLORS[m.c]}" data-sym="${m.s}">${esc(m.label)}</span> in ${esc(kwName(b))}</h2>
    <p class="hint">${hits.length} verse${hits.length === 1 ? '' : 's'}, in order. What you write is saved as your note on that verse, and stays if you remove the mark.</p>
    <div class="kwlearn">${hits.map((h) => `<div class="kwl"><button class="kwref" data-kwgo="${h.id}">${b === 19 ? 'Ps' : esc(state.books[b - 1].abbr)} ${h.ch}:${h.vs}</button>
      <div class="kwt">${mark(h.text)}</div>
      <textarea data-kwnote="${h.id}" rows="1" placeholder="What I learn…">${esc(state.notes[h.id] || '')}</textarea></div>`).join('')}</div>
    <div class="fm-foot"><button data-kwopen="1">Marks in ${esc(kwName(b))}</button><button data-kwprint="learn" data-kwid="${m.id}">Print</button></div>`, 'm-kw m-kwlearn');
}

// ---------------------------------------------------------------- printing
async function kwPrint(kind, id) {
  if (kind === 'learn') {
    const bb = kwDraft.b || state.cur.book;
    const m = kwList(bb).find((x) => x.id === id);
    if (!m) return;
    const hits = await kwHits(bb, m);
    return tsk.printSheet(sheetPage(`What I learn about ${m.label}`, `<div class="k">What I learn about</div><h1>${esc(m.label)} in ${esc(kwName(bb))}</h1>
      ${hits.map((h) => `<h2>${esc(state.books[bb - 1].abbr)} ${h.ch}:${h.vs}</h2><blockquote>${esc(h.text)}</blockquote><p>${esc(state.notes[h.id] || '')}&nbsp;</p>`).join('')}`));
  }
}

// ---------------------------------------------------------------- wiring
{
  const prevAfter = window.v3AfterChapter;
  window.v3AfterChapter = () => {
    if (prevAfter) prevAfter();
    paintKeywords();
    const b = state.cur && state.cur.book;
    if (b && kwList(b).length) kwFixLabels(b).then((ch) => { if (ch && state.cur.book === b) paintKeywords(); });
  };
}
document.addEventListener('click', async (e) => {
  const t = e.target;
  const sk = t.closest('#pane-refs [data-v3kw]');
  if (sk) return openMarkWord(Number(sk.dataset.v3kw));
  const open = t.closest('#kwBar [data-kwopen], #modal [data-kwopen]');
  if (open) return openMarks(open.closest('#modal') ? kwDraft.b || state.cur.book : state.cur.book);
  const lr = t.closest('#kwBar [data-kwlearn]');
  if (lr) return openLearn(state.cur.book, lr.dataset.kwlearn);
});
$('#modal').addEventListener('click', async (e) => {
  if (!$('#modal').classList.contains('m-kw')) return;
  const t = e.target;
  const b = kwDraft.b || state.cur.book;
  const w = t.closest('[data-kwword]');
  if (w) return openMarkForms(state.cur.book, w.dataset.kwword);
  const f = t.closest('[data-kwform]');
  if (f) {
    kwDraft.label = $('#kwLabel').value.trim() || kwDraft.label;
    kwDraft.forms = f.checked ? [...new Set([...kwDraft.forms, f.dataset.kwform])] : kwDraft.forms.filter((x) => x !== f.dataset.kwform);
    return paintMarkForms();
  }
  const c = t.closest('[data-kwc]');
  if (c) { kwDraft.label = $('#kwLabel').value.trim() || kwDraft.label; kwDraft.c = Number(c.dataset.kwc); return paintMarkForms(); }
  const s = t.closest('[data-kws]');
  if (s) { kwDraft.label = $('#kwLabel').value.trim() || kwDraft.label; kwDraft.s = s.dataset.kws; return paintMarkForms(); }
  const act = t.closest('[data-kwact]');
  if (act && act.dataset.kwact === 'save') {
    const label = ($('#kwLabel').value.trim() || kwDraft.forms[0] || '').slice(0, 40);
    if (!kwDraft.forms.length) return;
    state.kwmarks = state.kwmarks || {};
    const list = (state.kwmarks[kwDraft.b] = state.kwmarks[kwDraft.b] || []);
    const old = list.find((m) => m.id === kwDraft.id);
    if (old) Object.assign(old, { label, forms: kwDraft.forms, c: kwDraft.c, s: kwDraft.s });
    else list.push({ id: `k${Date.now().toString(36)}`, label, forms: kwDraft.forms, c: kwDraft.c, s: kwDraft.s, notes: {} });
    kwSave();
    if (state.cur.book === kwDraft.b) paintChapterMarks();
    toast(old ? 'Mark saved' : `“${label}” marked through ${kwName(kwDraft.b)}`);
    return openMarks(kwDraft.b);
  }
  if (act && act.dataset.kwact === 'remove') {
    const m = kwList(kwDraft.b).find((x) => x.id === kwDraft.id);
    if (!m || !confirm(`Remove the mark “${m.label}” from ${kwName(kwDraft.b)}? Your notes on the verses stay.`)) return;
    state.kwmarks[kwDraft.b] = kwList(kwDraft.b).filter((x) => x !== m);
    kwSave();
    if (state.cur.book === kwDraft.b) paintChapterMarks();
    return openMarks(kwDraft.b);
  }
  if (act && act.dataset.kwact === 'removeAll') {
    const n = kwList(b).length;
    if (!n || !confirm(`Remove all ${n} mark${n === 1 ? '' : 's'} in ${kwName(b)}? Your notes on the verses stay.`)) return;
    state.kwmarks[b] = [];
    kwSave();
    if (state.cur.book === b) paintChapterMarks();
    toast(`Marks removed from ${kwName(b)}`);
    return openMarks(b);
  }
  if (t.closest('[data-kwnew]')) { kwDraft.b = state.cur.book; return openMarkWord(state.cur.sel); }
  const ed = t.closest('[data-kwedit]');
  if (ed) return openMarkForms(b, '', ed.dataset.kwedit);
  const lr = t.closest('[data-kwlearn]');
  if (lr) { kwDraft.b = b; return openLearn(b, lr.dataset.kwlearn); }
  const pr = t.closest('[data-kwprint]');
  if (pr) return kwPrint(pr.dataset.kwprint, pr.dataset.kwid);
  const go = t.closest('[data-kwgo]');
  if (go) { closeModal(); return window.go({ id: Number(go.dataset.kwgo) }); }
});
$('#modal').addEventListener('change', (e) => {
  if (!$('#modal').classList.contains('m-kw')) return;
  const sh = e.target.closest('[data-kwshow]');
  if (sh) { state.settings.kwShow = sh.checked; saveUser(['settings']); paintChapterMarks(); }
});
let kwTimer = null;
$('#modal').addEventListener('input', (e) => {
  if (!$('#modal').classList.contains('m-kw')) return;
  const t = e.target;
  if (t.matches('[data-kwnote]')) {
    // your note on the verse itself: it stays when the mark is removed, and shows in Notes like any other
    const id = Number(t.dataset.kwnote);
    if (t.value.trim()) state.notes[id] = t.value; else delete state.notes[id];
    t.style.height = 'auto'; t.style.height = `${t.scrollHeight}px`;
    clearTimeout(kwTimer);
    kwTimer = setTimeout(() => { saveUser(['notes']); if (typeof refreshMarkIcons === 'function') refreshMarkIcons(id); if (typeof renderMarks === 'function') renderMarks(); }, 500);
    return;
  } else return;
  clearTimeout(kwTimer);
  kwTimer = setTimeout(() => saveUser(['kwmarks']), 500);
});
$('#modal').addEventListener('submit', async (e) => {
  if (!$('#modal').classList.contains('m-kw')) return;
  const f = e.target;
  e.preventDefault();
  if (f.dataset.kwtype) { const w = $('#kwTypeIn').value.trim(); if (w) return openMarkForms(state.cur.book, w); return; }
  if (f.dataset.kwadd) {
    const w = $('#kwAddIn').value.trim();
    if (!w) return;
    kwDraft.label = $('#kwLabel').value.trim() || kwDraft.label;
    const more = await kwForms(kwDraft.b, w);
    if (!more.length) { toast(`“${w}” is not in ${kwName(kwDraft.b)}`); return; }
    for (const x of more) if (!kwDraft.found.some((y) => y.f === x.f)) { kwDraft.found.push({ ...x, show: await kwCase(kwDraft.b, x.f) }); kwDraft.forms.push(x.f); }
    paintMarkForms();
  }
});
// redraw the open chapter (marks are laid over its text)
function paintChapterMarks() {
  if (typeof renderChapter === 'function' && state.cur) {
    const top = $('#reader') ? $('#reader').scrollTop : 0;
    Promise.resolve(renderChapter()).then(() => { if ($('#reader')) $('#reader').scrollTop = top; });
  }
}
window.openMarkWord = openMarkWord;
window.openMarks = openMarks;
})();
