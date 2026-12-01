'use strict';
/* Study tools: margin marks, focus mode, lessons, reading plans, the guided tour and Quick Start, reading options, pin and compare, search by book, memory verses, Bible names, exporting notes.
   Merged in 3.15 from the per-release layers (v32.js, v33.js), kept in their original order: later
   sections still extend earlier ones by wrapping window.X. */

// =====================================================================================================
// from v32.js
// =====================================================================================================
/* v3.2: margin markers, focus mode, lessons, reading plans, Quick Start guide, guided tour.
   Loaded after app.js and v3.js; shares their globals. Overrides use window.X = ... so the
   earlier scripts pick them up when they call X(). */
/* global tsk, state, $, $$, esc, go, toast, switchTab, showPreview, hidePreview, saveUser, refreshMarkIcons, v3 */

const v32 = { marksView: 'all', lessonId: null, tour: null, plansCache: null };

// ===================================================================== init hooks
{
  const prevInit = window.v3Init;
  window.v3Init = (u) => {
    prevInit(u);
    state.lessons = Array.isArray(u.lessons) ? u.lessons : [];
    state.plan = u.plan || null;
    state.plans = Array.isArray(u.plans) ? u.plans.filter((p) => p && p.id && (!state.plan || p.id !== state.plan.id)) : []; // the other plans you keep
  };
  const prevOnVerse = window.v3OnVerse;
  window.v3OnVerse = (id, x) => {
    prevOnVerse(id, x);
    injectLessonButton();
  };
  const prevSetTags = window.setTags;
  window.setTags = (id, text) => {
    prevSetTags(id, text);
    refreshMarkIcons(id);
  };
}
state.lessons = state.lessons || [];

// ===================================================================== margin markers
// Notes and tags show as small marks in the left margin, so a chapter shows at a glance where you've
// studied. (Highlights show as the verse's color.)
window.markIcons = (id) => {
  const parts = [];
  const tips = [];
  if (state.notes[id]) {
    parts.push('<i class="m-note">&#9998;</i>');
    tips.push('has a note');
  }
  if (state.tags && (state.tags[id] || []).length) {
    parts.push('<i class="m-tag">#</i>');
    tips.push(`tags: ${state.tags[id].join(', ')}`);
  }
  return parts.length ? `<span class="marks gut" title="${esc(tips.join(' · '))}">${parts.join('')}</span>` : '';
};

// ===================================================================== focus mode
function setFocus(on) {
  document.body.classList.toggle('focus', on);
  $('#btnFocus').classList.toggle('on', on);
  if (on) toast('Focus mode — press Ctrl+\\ or Esc to bring the study panes back');
  if (state.cur.sel) {
    const el = document.getElementById(`v${state.cur.sel}`);
    if (el) el.scrollIntoView({ block: 'center' });
  }
}
const toggleFocus = () => setFocus(!document.body.classList.contains('focus'));

// ===================================================================== modal
function openModal(html, cls = '') {
  $('#modalBody').innerHTML = html;
  const m = $('#modal');
  m.className = `modal ${cls}`;
  m.hidden = false;
  $('.modal-card', m).scrollTop = 0;
}
const closeModal = () => ($('#modal').hidden = true);

// ===================================================================== lessons
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const lessonById = (id) => state.lessons.find((l) => l.id === id);

function saveLessons() {
  saveUser(['lessons']);
}

function createLesson(name) {
  const l = { id: newId(), name: name.trim() || 'Untitled lesson', created: Date.now(), items: [] };
  state.lessons.unshift(l);
  saveLessons();
  return l;
}

function addToLesson(lesson) {
  const sel = state.cur.sel;
  if (!sel) return toast('Select a verse first');
  const r = state.cur.range && state.cur.range[0] <= sel && state.cur.range[1] >= sel ? state.cur.range : [sel, sel];
  if (lesson.items.some((it) => it.start === r[0] && it.end === r[1])) return toast(`Already in “${lesson.name}”`);
  lesson.items.push({ start: r[0], end: r[1], note: '' });
  saveLessons();
  toast(`Added to “${lesson.name}”`);
  if (v32.marksView === 'lessons') renderMarks();
}

function injectLessonButton() {
  // 1.3: lessons are no longer offered (nothing sits more than one tap deep); the code stays for old notes files
}

function showLessonMenu(btn) {
  closeLessonMenu();
  const r = btn.getBoundingClientRect();
  const pop = document.createElement('div');
  pop.className = 'lpop';
  pop.innerHTML = `
    <div class="lpop-title">Add to lesson</div>
    ${state.lessons.length ? state.lessons.map((l) => `<button class="lpop-item" data-add="${l.id}">${esc(l.name)}<span>${l.items.length}</span></button>`).join('') : '<div class="hint">No lessons yet — name your first one below.</div>'}
    <form class="lpop-new"><input placeholder="New lesson name…" maxlength="80" /><button>Create</button></form>`;
  document.body.appendChild(pop);
  pop.style.left = `${Math.min(r.left, window.innerWidth - pop.offsetWidth - 12)}px`;
  pop.style.top = `${r.bottom + 6}px`;
  pop.addEventListener('click', (e) => {
    const b = e.target.closest('[data-add]');
    if (b) {
      addToLesson(lessonById(b.dataset.add));
      closeLessonMenu();
    }
  });
  pop.addEventListener('submit', (e) => {
    e.preventDefault();
    const name = $('input', pop).value;
    if (!name.trim()) return;
    addToLesson(createLesson(name));
    closeLessonMenu();
  });
  setTimeout(() => $('input', pop).focus(), 0);
}
const closeLessonMenu = () => $$('.lpop').forEach((p) => p.remove());


const renderNotesList = window.renderMarks;
window.renderMarks = async function () {
  if (v32.marksView === 'lessons') return renderLessons();
  await renderNotesList();
  // several renders may be in flight at once (six verses highlighted together): one switch row, never six
  $$('#pane-marks .mswitch-row').forEach((e) => e.remove());
  $('#pane-marks').insertAdjacentHTML('afterbegin', marksSwitch());
};

async function renderLessons() {
  const pane = $('#pane-marks');
  if (v32.lessonId && lessonById(v32.lessonId)) return renderLesson(lessonById(v32.lessonId));
  v32.lessonId = null;
  pane.innerHTML = `${marksSwitch()}
    <form class="lookup" id="lessonNew"><input id="lessonName" placeholder="New lesson, e.g. Sunday lesson on grace" maxlength="80" /><button>Create</button></form>
    ${state.lessons.length
      ? state.lessons
          .map((l) => `<div class="lesson-card" data-lesson="${l.id}"><div class="lc-name">${esc(l.name)}</div>
            <div class="lc-meta">${l.items.length} passage${l.items.length === 1 ? '' : 's'} · ${new Date(l.created).toLocaleDateString()}</div></div>`)
          .join('')
      : '<div class="empty">A lesson collects verses in the order you want to teach or study them, each with its own note, and exports as one PDF.<br><br>Create one above, then select a verse and choose <b>More › Add to a lesson</b> below it.</div>'}`;
}

async function renderLesson(l) {
  const passages = await Promise.all(l.items.map((it) => tsk.passage(it.start, Math.min(it.end, it.start + 11))));
  const pane = $('#pane-marks');
  pane.innerHTML = `${marksSwitch()}
    <button class="backlink" data-act="lessonBack">&#8592; All lessons</button>
    <input class="lesson-title" data-act="lessonRename" value="${esc(l.name)}" maxlength="80" title="Click to rename" />
    <div class="lesson-tools">
      <button data-act="lessonPdf">Export PDF</button><button data-act="lessonPrint">Print</button>
      <button data-act="lessonDelete" class="danger">Delete lesson</button>
    </div>
    ${l.items.length ? '' : '<div class="empty">No verses yet. Select a verse, then choose <b>More › Add to a lesson</b> below it.</div>'}
    <ol class="lesson-items">${l.items
      .map((it, i) => {
        const p = passages[i];
        const multi = p.verses.length > 1;
        const text = p.verses.map((v) => (multi ? `<sup>${v.vs}</sup>` : '') + esc(v.text)).join(' ') + (p.truncated || it.end > it.start + 11 ? ' …' : '');
        return `<li class="lesson-item" data-i="${i}">
          <div class="li-top"><span class="ref" data-s="${it.start}" data-e="${it.end}">${esc(p.label)}</span>
            <span class="li-btns"><button data-mv-item="-1" title="Move up" ${i ? '' : 'disabled'}>&#8593;</button><button data-mv-item="1" title="Move down" ${i < l.items.length - 1 ? '' : 'disabled'}>&#8595;</button><button data-rm-item title="Remove from lesson">&times;</button></span></div>
          <div class="li-text">${text}</div>
          <textarea class="li-note" data-i="${i}" placeholder="Note for this point in the lesson…">${esc(it.note || '')}</textarea>
        </li>`;
      })
      .join('')}</ol>`;
}

async function lessonHtml(l) {
  const passages = await Promise.all(l.items.map((it) => tsk.passage(it.start, Math.min(it.end, it.start + 29))));
  const date = new Date().toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' });
  return `<!doctype html><html><head><meta charset="utf-8"><title>${esc(l.name)}</title><style>
  body { font-family: Georgia, 'Times New Roman', serif; color: #1c2333; font-size: 11.5pt; line-height: 1.5; }
  h1 { font-size: 20pt; font-weight: normal; margin: 0 0 2pt; color: #1f3a6b; }
  .meta { color: #5b6476; font-size: 9pt; font-family: 'Segoe UI', Arial, sans-serif; margin-bottom: 14pt; }
  ol { padding-left: 18pt; } li { margin-bottom: 14pt; page-break-inside: avoid; }
  .ref { font-family: 'Segoe UI', Arial, sans-serif; font-weight: bold; color: #1f3a6b; font-size: 10.5pt; }
  .text { margin: 3pt 0; } sup { font-size: 7pt; color: #8a6414; margin-right: 1pt; }
  .note { white-space: pre-wrap; border-left: 3pt solid #b8892b; padding: 3pt 0 3pt 8pt; color: #333; font-size: 10.5pt; }
  .credits { margin-top: 20pt; font-size: 7.5pt; color: #8a8f99; font-family: 'Segoe UI', Arial, sans-serif; }
</style></head><body>
<h1>${esc(l.name)}</h1><div class="meta">King James Version · ${l.items.length} passages · ${esc(date)}</div>
<ol>${l.items
    .map((it, i) => {
      const p = passages[i];
      const multi = p.verses.length > 1;
      return `<li><div class="ref">${esc(p.label)}</div><div class="text">${p.verses.map((v) => (multi ? `<sup>${v.vs}</sup>` : '') + esc(v.text)).join(' ')}${p.truncated ? ' …' : ''}</div>${it.note ? `<div class="note">${esc(it.note)}</div>` : ''}</li>`;
    })
    .join('')}</ol>
<div class="credits">Scripture: King James Version (public domain). Made with Rightly Dividing.</div></body></html>`;
}

// ===================================================================== reading plans
// 1.7.19: more plans, every day kept in the list (read again, untick), the next reading and where you left off.
// Plans are plain divisions of the KJV, except the chronological one (below).
const PLANS = [
  { id: 'year', name: 'Whole Bible in a year', days: 365, books: [1, 66], blurb: 'Genesis to Revelation, about 3–4 chapters a day.' },
  { id: 'otnt', name: 'Old and New Testament together', days: 365, tracks: [[1, 39], [40, 66]], byVerse: [40, 66], blurb: 'Each day one Old Testament and one New Testament reading; both finished in a year.' },
  { id: 'chron', name: 'Chronological, in a year', days: 365, order: 'chron', blurb: 'The Bible in the order the events happened, about 3 chapters a day.' },
  { id: 'b90', name: 'Bible in 90 days', days: 90, books: [1, 66], blurb: 'Genesis to Revelation, about 13 chapters a day.' },
  { id: 'nt365', name: 'New Testament in a year', days: 365, books: [40, 66], byVerse: [40, 66], blurb: 'Matthew to Revelation, about 22 verses (a chapter or less) a day.' },
  { id: 'nt90', name: 'New Testament in 90 days', days: 90, books: [40, 66], blurb: 'Matthew to Revelation, about 3 chapters a day.' },
  { id: 'gospels40', name: 'Gospels and Acts in 40 days', days: 40, books: [40, 44], blurb: 'The life of Christ and the early church, about 3 chapters a day.' },
  { id: 'ps30', name: 'Psalms in a month', days: 30, books: [19, 19], blurb: '5 Psalms a day.' },
  { id: 'pr31', name: 'Proverbs in a month', days: 31, books: [20, 20], monthly: true, blurb: 'One chapter a day, matching the date: Proverbs 1 on the 1st, Proverbs 31 on the 31st.' },
  { id: 'pspr60', name: 'Psalms and Proverbs in 60 days', days: 60, books: [19, 20], blurb: 'Worship and wisdom, about 3 chapters a day.' },
];

// The chronological order: every chapter placed by the year the Theographic Bible Metadata (Robert Rouse, CC BY-SA 4.0;
// the chronology of Floyd Nolen Jones) gives its verses — the middle of its verses' years; a book's chapters kept in order;
// each Psalm by its own date; an undated chapter with the one before it; Haggai, undated there, with Zechariah.
const CHRON = '1:1-24 13:1 1:25-50 2:1-2 18:1-42 2:3-40 3:1-27 4:1-20 13:2 4:21-36 5:1-34 6:1-24 7:1-3 8:1-4 7:4-11 9:1-3 7:12-15 9:4-6 7:16-21 9:7-22 19:11-12 19:17-19 19:35-39 19:109 19:140 9:23-24 19:31-34 19:64-65 9:25-27 19:141-145 9:28-31 10:1-2 13:3-8 10:3-7 19:2 19:24 19:68-93 19:96 19:105-106 19:110 19:118 10:8-9 19:108 10:10 19:20-23 10:11-12 19:40-41 19:103-104 10:13-20 19:3-9 19:42-63 10:21-24 11:1 14:1-2 11:2-5 22:1-8 11:6-7 14:3-4 11:8-10 14:5-8 19:97-102 19:135-136 20:1-24 11:11-12 21:1-12 14:9-11 11:13-14 14:12-13 11:15 14:14-16 11:16 14:17 11:17-22 14:18 12:1-2 14:19-20 19:115 12:3-7 14:21 12:8 14:22 12:9-11 14:23 32:1-4 12:12 14:24 12:13 14:25 12:14 14:26 29:1-3 30:1-9 28:1-8 12:15 28:9 23:1-6 14:27 33:1 14:28 23:7-8 12:16 23:9 28:10-11 33:2 14:29-31 28:12-14 12:17 23:10-11 34:1-3 23:12-35 12:18-20 14:32 23:36-56 33:3-7 20:25-31 12:21 23:57-66 14:33 12:22 36:1-3 24:1-2 35:1-3 14:34 24:3-6 12:23 14:35 24:7-10 27:1-2 12:24 14:36 24:11-20 26:1-25 24:21-32 12:25 19:94-95 24:33-43 25:1-5 26:26-31 24:44-47 26:32-39 31:1 24:48-52 27:3 26:40-48 27:4 19:10 19:25-30 19:137-139 19:13-16 27:5-9 13:9-29 19:107 19:111-114 19:116-117 19:66-67 27:10-12 15:1-5 37:1-2 38:1-8 15:6 19:146-150 38:9-14 17:1-2 15:7-9 16:1 15:10 17:3-10 16:2-13 19:1 19:119-134 39:1-4 42:1-2 43:1-2 40:1-4 42:3 41:1 42:4 43:3-4 40:5-9 41:2-6 42:5-8 43:5 41:7-10 42:9-10 43:6 40:10-28 41:11-16 42:11-24 43:7-21 44:1-18 52:1-5 53:1-3 44:19 48:1-6 46:1-16 44:20-24 45:1-16 47:1-13 59:1-5 60:1-5 44:25-28 49:1-6 50:1-4 51:1-4 57:1 58:1-13 54:1-6 56:1-3 55:1-4 61:1-3 65:1 62:1-5 63:1 64:1 66:1-22';
const chronChapters = () => CHRON.split(' ').flatMap((r) => {
  const [b, cs] = r.split(':');
  const [c1, c2] = cs.split('-').map(Number);
  return Array.from({ length: (c2 || c1) - c1 + 1 }, (_, i) => [Number(b), c1 + i]);
});

// the New Testament has 260 chapters, fewer than a year's days: plans that spread it over a year divide it by verses
// (verses in each New Testament chapter, Matthew 1 to Revelation 22)
const NT_VERSES = '25,23,17,25,48,34,29,34,38,42,30,50,58,36,39,28,27,35,30,34,46,46,39,51,46,75,66,20,45,28,35,41,43,56,37,38,50,52,33,44,37,72,47,20,80,52,38,44,39,49,50,56,62,42,54,59,35,35,32,31,37,43,48,47,38,71,56,53,51,25,36,54,47,71,53,59,41,42,57,50,38,31,27,33,26,40,42,31,25,26,47,26,37,42,15,60,40,43,48,30,25,52,28,41,40,34,28,41,38,40,30,35,27,27,32,44,31,32,29,31,25,21,23,25,39,33,21,36,21,14,23,33,27,31,16,23,21,13,20,40,13,27,33,34,31,13,40,58,24,24,17,18,18,21,18,16,24,15,18,33,21,14,24,21,29,31,26,18,23,22,21,32,33,24,30,30,21,23,29,23,25,18,10,20,13,18,28,12,17,18,20,15,16,16,25,21,18,26,17,22,16,15,15,25,14,18,19,16,14,20,28,13,28,39,40,29,25,27,26,18,17,20,25,25,22,19,14,21,22,18,10,29,24,21,21,13,14,25,20,29,22,11,14,17,17,13,21,11,19,17,18,20,8,21,18,24,21,15,27,21'.split(',').map(Number);
function ntLen(b, c) { // verses in a New Testament chapter
  let k = 0;
  for (const bk of state.books) if (bk.id >= 40 && bk.id < b) k += bk.chapters;
  return NT_VERSES[k + c - 1];
}
function byVerses(chs, days) {
  const flat = []; // [book, chapter, verse]
  let k = 0;
  for (const [b, c] of chs) { const n = NT_VERSES[k++]; for (let v = 1; v <= n; v++) flat.push([b, c, v]); }
  return Array.from({ length: days }, (_, d) => {
    const part = flat.slice(Math.round((d * flat.length) / days), Math.round(((d + 1) * flat.length) / days));
    const segs = [];
    for (const [b, c, v] of part) {
      const last = segs[segs.length - 1];
      if (last && last[0] === b && last[1] === c) last[3] = v;
      else segs.push([b, c, v, v]);
    }
    return segs.map(([b, c, v1, v2]) => (v1 === 1 && v2 === NT_VERSES[chs.findIndex(([x, y]) => x === b && y === c)] ? [b, c] : [b, c, v1, v2]));
  });
}

const planCache = new Map();
function planSchedule(plan) {
  if (planCache.has(plan.id)) return planCache.get(plan.id);
  const range = ([a, z]) => {
    const out = [];
    for (const b of state.books) if (b.id >= a && b.id <= z) for (let c = 1; c <= b.chapters; c++) out.push([b.id, c]);
    return out;
  };
  const split = (chs, t) => (plan.byVerse && t && t[0] === plan.byVerse[0] ? byVerses(chs, plan.days) : null) || Array.from({ length: plan.days }, (_, d) => chs.slice(Math.round((d * chs.length) / plan.days), Math.round(((d + 1) * chs.length) / plan.days)));
  let days;
  if (plan.tracks) { // e.g. one Old Testament and one New Testament reading each day
    const parts = plan.tracks.map((t) => split(range(t), t));
    days = Array.from({ length: plan.days }, (_, d) => parts.flatMap((p) => p[d]));
  } else days = split(plan.order === 'chron' ? chronChapters() : range(plan.books), plan.books);
  planCache.set(plan.id, days);
  return days;
}
function planText(list, name) {
  const parts = [];
  let i = 0;
  while (i < list.length) {
    const [b, c, v1, v2] = list[i];
    if (v1) { // part of a chapter, perhaps running on into the next ("Matt 1:23–2:15")
      const nx = list[i + 1];
      if (nx && nx[0] === b && nx[1] === c + 1 && (nx[2] || 1) === 1) {
        parts.push(`${name(b)} ${c}:${v1}–${c + 1}:${nx[3] || ntLen(b, c + 1)}`);
        i += 2;
        continue;
      }
      parts.push(`${name(b)} ${c}:${v1}–${v2}`);
      i += 1;
      continue;
    }
    let j = i;
    while (j + 1 < list.length && list[j + 1][0] === b && list[j + 1][1] === list[j][1] + 1 && !list[j + 1][2]) j++;
    parts.push(j > i ? `${name(b)} ${c}–${list[j][1]}` : `${name(b)} ${c}`);
    i = j + 1;
  }
  return parts.join('; ');
}
const readingLabel = (list) => planText(list, (b) => state.books[b - 1].abbr);

const todayStr = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const dayIndex = (start) => Math.floor((new Date(`${todayStr()}T00:00:00`) - new Date(`${start}T00:00:00`)) / 86400000);

function planStatus(p = state.plan) {
  if (!p) return null;
  const def = PLANS.find((x) => x.id === p.id);
  if (!def) return null;
  const days = planSchedule(def);
  if (def.monthly && p.month !== todayStr().slice(0, 7)) { // a new month: Proverbs 1 again
    if (p.month) { p.done = []; p.doneAt = {}; p.start = `${todayStr().slice(0, 7)}-01`; }
    p.month = todayStr().slice(0, 7);
    saveUser(['plan', 'plans']);
  }
  // a monthly plan follows the date (Proverbs 1 on the 1st); days before you began are not "missed"
  const today = def.monthly ? Math.min(new Date().getDate(), def.days) - 1 : Math.min(Math.max(dayIndex(p.start), 0), def.days - 1);
  const from = def.monthly && p.start.slice(0, 7) === todayStr().slice(0, 7) ? Number(p.start.slice(8)) - 1 : 0;
  const done = new Set(p.done || []);
  const missed = [];
  for (let d = from; d < today; d++) if (!done.has(d)) missed.push(d);
  const at = p.doneAt || {};
  const last = [...done].sort((x, y) => String(at[y] || '').localeCompare(String(at[x] || '')) || y - x)[0];
  let next = done.has(today) ? -1 : today; // the next reading: today's, or the first unread day after it
  if (next < 0) for (let d = today + 1; d < def.days; d++) if (!done.has(d)) { next = d; break; }
  return { def, days, today, done, missed, finished: done.size >= def.days, last: last == null ? null : { d: last, at: at[last] }, next, plan: p };
}

function updatePlanBadge() {
  const due = [state.plan, ...(state.plans || [])].filter(Boolean).some((p) => { const s = planStatus(p); return s && !s.finished && !s.done.has(s.today); });
  $('#btnPlan').classList.toggle('due', due);
  if (typeof refreshPlanBar === 'function') refreshPlanBar();
}

// ---- 1.7.19: at the end of a plan's reading, mark the day read without leaving the chapter
function refreshPlanBar() {
  const old = $('#planBar');
  if (old) old.remove();
  const foot = $('#readerInner .chapter-foot');
  if (!foot || !state.cur) return;
  const { book, ch } = state.cur;
  const hits = [];
  for (const p of [state.plan, ...(state.plans || [])].filter(Boolean)) {
    const s = planStatus(p);
    if (!s || s.finished) continue;
    for (const d of new Set([...s.missed, s.today, s.next].filter((x) => x >= 0))) {
      const last = s.days[d][s.days[d].length - 1];
      if (!s.done.has(d) && last && last[0] === book && last[1] === ch) hits.push({ s, d });
    }
  }
  if (!hits.length) return;
  foot.insertAdjacentHTML('beforebegin', `<div id="planBar" class="planbar">${hits.map(({ s, d }) =>
    `<div><span>End of <b>Day ${d + 1}</b>${[state.plan, ...(state.plans || [])].filter(Boolean).length > 1 ? ` · ${esc(s.def.name)}` : ''} · ${esc(readingLabel(s.days[d]))}</span>
      <button data-pbmark="${d}" data-pid="${s.def.id}">Mark read</button></div>`).join('')}</div>`);
}

let planFilter = 'all';
let planChoosing = false; // the list of plans to add
let planEarlier = false; // the list starts a few days before where you are, unless asked for all
function dayRow(s, d) {
  const chs = s.days[d];
  const read = s.done.has(d);
  const cls = `pday${read ? ' done' : ''}${d === s.next ? ' next' : ''}${s.missed.includes(d) ? ' late' : ''}`;
  return `<div class="${cls}" data-pd="${d}">
    <label class="pcheck" title="${read ? 'Mark as not read' : 'Mark as read'}"><input type="checkbox" data-day="${d}" ${read ? 'checked' : ''}/></label>
    <div class="pmain"><div class="plabel">Day ${d + 1} <span>· ${planDate(s, d)}</span>${d === s.next ? ' <em>Next</em>' : ''}${s.missed.includes(d) ? ' <em class="late">Catch up</em>' : ''}</div>
      <button class="pread-l" data-pread="${d}">${esc(readingLabel(chs))}</button></div>
    ${read ? `<button class="pagain" data-pread="${d}">Read again</button>` : ''}
  </div>`;
}
function planDate(s, d) {
  const x = new Date(`${s.def.monthly ? `${todayStr().slice(0, 7)}-01` : state.plan.start}T00:00:00`);
  x.setDate(x.getDate() + d);
  return x.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
}
function whenAgo(iso) {
  if (!iso) return '';
  const n = Math.round((new Date(`${todayStr()}T00:00:00`) - new Date(`${iso.slice(0, 10)}T00:00:00`)) / 86400000);
  return n <= 0 ? 'today' : n === 1 ? 'yesterday' : `${n} days ago`;
}

function openPlan() {
  if (!$('#modal').classList.contains('m-plan') || $('#modal').hidden) { planEarlier = false; planChoosing = false; } // fresh each time it opens
  const s = planChoosing ? null : planStatus();
  if (!s) {
    const have = new Set([state.plan, ...(state.plans || [])].filter(Boolean).map((p) => p.id));
    openModal(`<div class="kicker">Reading plan</div><h2 class="m-title">${have.size ? 'Add a plan' : 'Choose a plan'}</h2>
      <p class="hint">Each day's reading opens right in the app, dated from the day you start. Tick it off when you're done; every day stays in the list to read again or catch up.${have.size ? ' Your other plans carry on alongside.' : ''}</p>
      ${have.size ? '<button class="pearlier" data-act="planChooseBack">‹ Back to your plans</button>' : ''}
      <div class="plan-list">${PLANS.map((p) => `<button class="plan-opt${have.has(p.id) ? ' have' : ''}" data-plan="${p.id}"><b>${esc(p.name)}${have.has(p.id) ? ' <em>Reading</em>' : ''}</b><span>${esc(p.blurb)}</span></button>`).join('')}</div>
      <p class="hint">The chronological plan follows the dates of the Theographic Bible Metadata (Robert Rouse, CC BY-SA 4.0), after the chronology of Floyd Nolen Jones.</p>`, 'm-plan');
    return;
  }
  const pct = Math.round((s.done.size / s.def.days) * 100);
  const n = s.next;
  const card = s.finished
    ? '<div class="pdone">Plan complete — well done!</div>'
    : n >= 0
      ? `<div class="pnext"><div class="pn-k">${n === s.today ? 'Today' : 'Next reading'} · Day ${n + 1}</div>
         <div class="pn-v">${esc(readingLabel(s.days[n]))}</div>
         <div class="pn-b"><button class="primary" data-pread="${n}">Read now</button><button data-pmark="${n}">Mark read</button></div></div>`
      : '';
  const last = s.last ? `<div class="hint plast">Last read: <b>Day ${s.last.d + 1}</b>, ${esc(readingLabel(s.days[s.last.d]))}${s.last.at ? ` · ${whenAgo(s.last.at)}` : ''}</div>` : '';
  const pill = (k, t) => `<button class="pf${planFilter === k ? ' on' : ''}" data-pfilter="${k}">${t}</button>`;
  const show = (d) => planFilter === 'all' || (planFilter === 'read' ? s.done.has(d) : !s.done.has(d));
  const anchor = n >= 0 ? n : s.last ? s.last.d : 0;
  const from = planFilter === 'all' && !planEarlier ? Math.max(0, Math.min(anchor - 3, ...(s.missed.length ? [s.missed[0]] : []))) : 0;
  const groups = [];
  if (from > 0) groups.push(`<button class="pearlier" data-act="planEarlier">Show earlier days (Days 1–${from})</button>`);
  for (let g = Math.floor(from / 10) * 10; g < s.def.days; g += 10) {
    const rows = [];
    for (let d = Math.max(g, from); d < Math.min(g + 10, s.def.days); d++) if (show(d)) rows.push(dayRow(s, d));
    if (rows.length) groups.push(`<div class="pgroup">Days ${g + 1}–${Math.min(g + 10, s.def.days)}</div>${rows.join('')}`);
  }
  const mine = [state.plan, ...(state.plans || [])].filter(Boolean);
  const tabs = `<div class="ptabs">${mine.map((p) => { const d = PLANS.find((x) => x.id === p.id); return d ? `<button class="ptab${p === state.plan ? ' on' : ''}" data-pswitch="${p.id}">${esc(d.name)}</button>` : ''; }).join('')}<button class="ptab add" data-act="planAdd">+ Add a plan</button></div>`;
  const catchUp = !s.def.monthly && s.missed.length >= 2
    ? `<button class="pcatch" data-act="planCatchUp">Catch me up: move the dates so Day ${s.missed[0] + 1} is today (nothing you have read is lost)</button>` : '';
  openModal(`<div class="kicker">Reading plan${mine.length > 1 ? 's' : ''}</div>${tabs}<h2 class="m-title">${esc(s.def.name)}</h2>
    <div class="pbar"><div style="width:${pct}%"></div></div>
    <div class="hint">${s.done.size} of ${s.def.days} days read (${pct}%) · started ${new Date(`${state.plan.start}T00:00:00`).toLocaleDateString()}${s.missed.length ? ` · <b class="behind">${s.missed.length} day${s.missed.length === 1 ? '' : 's'} to catch up</b>` : ''}</div>
    ${card}${last}${catchUp}
    <div class="pfilters">${pill('all', 'All days')}${pill('unread', `Not read (${s.def.days - s.done.size})`)}${pill('read', `Read (${s.done.size})`)}</div>
    <div class="plist">${groups.join('') || '<p class="hint">None here.</p>'}</div>
    <div class="plan-foot"><button data-act="planReset" class="danger">Stop this plan</button></div>`, 'm-plan');
}

// ===================================================================== How to… (the help page; it was Quick Start)
// One table: what to do, in bold, and what it does. The words follow the device (tap on a phone, click on a computer).
const dblClick = () => (typeof isPhone === 'function' && isPhone() ? 'Double-tap' : 'Double-click'); // a phone has no double-click
function openHowTo() {
  const phone = typeof isPhone === 'function' && isPhone();
  const tap = phone ? 'Tap' : 'Click';
  const k = (...keys) => keys.map((x) => `<kbd>${x}</kbd>`).join('+');
  const F = typeof FEATURES === 'object' && FEATURES ? FEATURES : {};
  const groups = [
    ['Reading', [
      [`${tap} a verse`, 'Select it; the bar below the text opens'],
      [`${tap} more verses`, 'Choose several together while the bar is open'],
      [phone ? 'The × on the bar' : k('Esc'), 'Finish choosing verses'],
      [`${dblClick()} a word`, "Webster's 1828 definition and the original Hebrew or Greek word"],
      [`${dblClick()} a name`, "Its meaning (Hitchcock's Bible Names)"],
      [phone ? 'Tap a reference' : 'Point at a reference', phone ? 'Preview the verse without leaving' : 'Preview the verse; click it to go there'],
      [phone ? 'Swipe left or right' : `${k('Ctrl', '←')} / ${k('Ctrl', '→')}`, 'Previous or next chapter'],
      ...(phone ? [] : [[`${k('↑')} / ${k('↓')}`, 'Move verse by verse']]),
      [phone ? '‹ Back, bottom left' : `${k('Alt', '←')} / ${k('Alt', '→')}`, 'Go back to where you were'],
      ['Type a reference in the top box', 'Go there: <code>John 3:16</code>, <code>jn 3 16</code>, <code>Ps 23</code>'],
    ]],
    ['Marking a verse', [
      ['Highlight', 'Pick a color; one color marks all the verses you chose'],
      ['Note', 'Write a note on the verse'],
      ['Share', 'Share the words or a picture, or copy them'],
      ['Memorize', 'Add it to your memory verses'],
      [phone ? 'More, on Related verses' : 'Right-click a verse', 'Tags, Add to lesson, Pin, and commentaries at Blue Letter Bible (online)'],
      ...(phone ? [] : [[`${k('Shift')}-click a reference`, 'Pin it above the text while you read elsewhere']]),
    ]],
    ['Studying', [
      [phone ? 'Study, on the bar' : 'The Study pane', 'Related verses, Words, Topics, Places and People for the verse'],
      ['Related verses', 'The Treasury of Scripture Knowledge cross-references, grouped by key word'],
      [`${tap} a Strong's number`, 'Its full entry and every verse that uses it'],
      ['Topics', "Nave's topics that cite the verse"],
      ['Places', 'A map of every place in the chapter; Journeys traces 25 journeys'],
      ...(typeof ABOUT_ON !== 'undefined' && ABOUT_ON ? [['About this book', "Under each chapter heading: the book's author, audience, occasion, outline and questions, from J. B. Tidwell (1916)"]] : []),
    ]],
    ['Searching', [
      ['<code>faith hope</code>', 'Verses with all the words'],
      ['<code>"living water"</code>', 'The exact phrase'],
      ['<code>shepherd OR sheep</code>', 'Either word'],
      ['<code>grace -law</code>', 'Leave a word out'],
      ['<code>redeem*</code>', 'Every word beginning that way'],
      ['<code>G25</code> or <code>H2617</code>', "Every verse with that Greek or Hebrew word (Strong's number)"],
    ]],
    ['Your notes', [
      ['Notes', 'Everything you have marked, with a filter for each kind; Lessons for ordered collections'],
      ...(F.today === false ? [] : [['Today', `Where you left off, the devotional, memory verses${F.prayer === false ? '' : ', your prayer list'} and the reading plan`]]),
      ...(phone ? [] : [[`Study sheet (${k('Ctrl', 'P')})`, 'Save a verse with all its study material as a PDF']]),
      ['Menu › Settings', tsk.desktop ? 'Your backup folder; your notes are copied there automatically' : 'Back up your notes, or restore a backup'],
    ]],
    ...(phone ? [] : [['Shortcuts', [
      [k('Ctrl', 'K'), 'Command box: a reference, a feature, a person or words from your notes'],
      [`${k('Ctrl', 'F')} / ${k('Ctrl', 'G')}`, 'The top box'],
      [`${k('Ctrl', '1')}…${k('Ctrl', '7')}`, 'Study tabs: Related verses, Original words, Topics, Places, People, Search, Notes'],
      [k('Ctrl', '\\'), 'Focus mode'],
      [k('Ctrl', 'D'), 'Dark mode'],
      [`${k('Ctrl', '=')} / ${k('Ctrl', '-')}`, 'Text size'],
      [k('F1'), 'This page'],
    ]]]),
  ];
  openModal(`<div class="kicker">Rightly Dividing</div><h2 class="m-title">How to…</h2>
  <table class="ht"><colgroup><col class="ht-a"><col></colgroup>
    <thead><tr><th>Do this</th><th>To</th></tr></thead>
    ${groups.map(([h, rows]) => `<tbody><tr class="ht-g"><td colspan="2">${h}</td></tr>${rows.map(([a, r]) => `<tr><td class="ht-do">${a}</td><td>${r}</td></tr>`).join('')}</tbody>`).join('')}
  </table>
  <div class="plan-foot"><button data-act="startTour">Take the guided tour</button></div>`, 'm-qs');
}
function openQuickStart() { openHowTo(); } // the old name, still used by the command box and the Windows menu

// ===================================================================== guided tour
const TOUR = [
  { title: 'Welcome to Rightly Dividing', text: 'A quick tour of the main features — about a minute. Use Next, the arrow keys, or press Esc to skip. You can take it again any time from Menu › Tutorial.' },
  { el: '#reader', title: 'Read and select', text: '**Click any verse** to study it. Verse numbers in navy have cross-references. Use **↑/↓** to move verse by verse. After a click, a bar appears below the text: **click more verses** to add them, and one colour then highlights them all (**Esc** to finish), and Memorize keeps them together as one passage. Small marks in the left margin show your notes (✎) and tags (#).' },
  ABOUT_ON && { el: '#readerInner .bi-link', title: 'About this book', text: 'Under every chapter heading: who wrote the book and to whom, in the book\'s own words where it says; then the relationship, occasion and purpose, with an outline and questions for study, from J. B. Tidwell (1916).' },
  { el: '#searchForm', title: 'One box for everything', text: '**Type a reference** like John 3:16 to go there, or **words** to search: faith hope, "living water", grace -law. Strong\'s numbers work too — G25 finds every verse with Greek agapaō.' },
  { el: '#pane-refs', tab: 'refs', title: 'Related verses', text: 'Related verses: other verses that speak about the same thing — the Treasury of Scripture Knowledge, grouped by key word. **Point at a reference** to preview it, **click** to go. Below the verse: copy it, memorize it, write a note and pick a highlight color; More has tags, lessons and pins.' },
  { el: '#pane-words', tab: 'words', title: 'Original words', text: 'Every Hebrew or Greek word with its Strong\'s number and grammar. **Click an English word** to find the original behind it, or **a Strong\'s number** for every verse that uses it. Tip: **double-click any word** in the text for Webster\'s 1828 definition.' },
  { el: '[data-tab="topics"]', tab: 'topics', title: 'Topics', text: 'Nave\'s topics that cite the verse, and any topic to browse; “show text” lists the words of every reference. This app keeps to the Bible itself: to read commentaries, the verse\'s More menu (or right-click) opens it at Blue Letter Bible, online.' },
  { el: '#trail', title: 'Your trail', text: 'Every verse you study is added here in order, so you can retrace a chain of cross-references. **Click any one** to go back to it. After you follow a related verse, “‹ Back to …” at the top of the Study pane returns you one step at a time.' },
  { el: '[data-tab="marks"]', tab: 'marks', title: 'Notes', text: 'Everything you have marked, in one list: notes, highlights and memory verses, with a filter for each. Export it all to Word or PDF.' },
  { el: '#btnPlan', title: 'Reading plans', text: 'Choose a plan — the whole Bible in a year, the New Testament in 90 days, and more. A gold dot means today\'s reading is waiting.' },
  { el: '#btnSheet', title: 'Study sheets', text: 'Save the selected verse with its cross-references, word study, topics and your notes as a PDF (Ctrl+P).' },
  { el: '#btnFocus', title: 'Focus mode', text: 'Hide everything but the text for plain reading (Ctrl+\\). Press it again or Esc to come back. That\'s the tour. Menu › How to… (or F1) lists everything you can do, any time.' },
];
for (let i = TOUR.length - 1; i >= 0; i--) if (!TOUR[i]) TOUR.splice(i, 1); // steps for features that are switched off

function startTour() {
  closeModal();
  setFocus(false);
  v32.tour = 0;
  $('#tour').hidden = false;
  showTourStep();
}

function endTour() {
  $('#tour').hidden = true;
  v32.tour = null;
  state.settings.tourDone = true;
  const first = !state.settings.howToSeen; // once, after the first tour: the How to… page, to keep for reference
  state.settings.howToSeen = true;
  saveUser(['settings']);
  switchTab('refs');
  if (first) setTimeout(() => openHowTo(), 600);
}

function showTourStep() {
  const i = v32.tour;
  const step = TOUR[i];
  if (step.tab) switchTab(step.tab);
  const spot = $('#tour .tour-spot');
  const card = $('#tour .tour-card');
  card.innerHTML = `<div class="tc-step">${i + 1} / ${TOUR.length}</div><h3>${esc(step.title)}</h3><p>${esc(step.text).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>')}</p>
    <div class="tc-btns"><button data-t="skip" class="ghost">${i === TOUR.length - 1 ? 'Close' : 'Skip tour'}</button>
    <span>${i ? '<button data-t="back">Back</button>' : ''}<button data-t="next" class="primary">${i === TOUR.length - 1 ? 'Done' : 'Next'}</button></span></div>`;
  const target = step.el && $(step.el);
  if (!target) {
    spot.style.cssText = `left:${window.innerWidth / 2}px;top:${window.innerHeight / 2}px;width:0;height:0;`;
    card.style.left = `${(window.innerWidth - card.offsetWidth) / 2}px`;
    card.style.top = `${(window.innerHeight - card.offsetHeight) / 2}px`;
    return;
  }
  const r = target.getBoundingClientRect();
  const pad = 6;
  const x = Math.max(4, r.left - pad), y = Math.max(4, r.top - pad);
  const w = Math.min(window.innerWidth - x - 4, r.width + pad * 2), h = Math.min(window.innerHeight - y - 4, r.height + pad * 2);
  spot.style.cssText = `left:${x}px;top:${y}px;width:${w}px;height:${h}px;`;
  const cw = card.offsetWidth, ch = card.offsetHeight;
  // Prefer below, then above, then beside (left/right), else inside bottom
  let cx = Math.min(Math.max(12, x), window.innerWidth - cw - 12);
  let cy;
  if (y + h + 12 + ch < window.innerHeight) cy = y + h + 12;
  else if (y - 12 - ch > 0) cy = y - 12 - ch;
  else {
    cy = Math.min(Math.max(12, y + 40), window.innerHeight - ch - 12);
    if (x - 12 - cw > 0) cx = x - 12 - cw;
    else if (x + w + 12 + cw < window.innerWidth) cx = x + w + 12;
    else cy = window.innerHeight - ch - 24;
  }
  card.style.left = `${cx}px`;
  card.style.top = `${cy}px`;
}

function tourMove(d) {
  const n = v32.tour + d;
  if (n < 0) return;
  if (n >= TOUR.length) return endTour();
  v32.tour = n;
  showTourStep();
}

// ===================================================================== events
// tick or untick a plan day, keeping your place in the list
function setPlanDay(d, read, pid) {
  const p = pid ? [state.plan, ...(state.plans || [])].find((x) => x && x.id === pid) : state.plan;
  if (!p) return;
  const done = new Set(p.done || []);
  const at = { ...(p.doneAt || {}) };
  if (read) { done.add(d); at[d] = new Date().toISOString(); } else { done.delete(d); delete at[d]; }
  p.done = [...done].sort((a, b) => a - b);
  p.doneAt = at;
  saveUser(['plan', 'plans']);
  updatePlanBadge();
  if (read) { const s = planStatus(p); if (s) for (const [b, c] of s.days[d] || []) if (typeof markRead === 'function') markRead(b, c); }
  if ($('#modal').hidden || !$('#modal').classList.contains('m-plan')) { toast(read ? `Day ${d + 1} marked read` : `Day ${d + 1} marked not read`); return; }
  const card = $('.modal-card');
  const y = card ? card.scrollTop : 0;
  openPlan();
  if ($('.modal-card')) $('.modal-card').scrollTop = y;
  toast(read ? `Day ${d + 1} marked read` : `Day ${d + 1} marked not read`);
}

function wireV32() {
  { const prevAfter = window.v3AfterChapter; window.v3AfterChapter = () => { if (prevAfter) prevAfter(); refreshPlanBar(); }; }
  $('#readerInner').addEventListener('click', (e) => {
    const pb = e.target.closest('[data-pbmark]');
    if (pb) { e.stopPropagation(); setPlanDay(Number(pb.dataset.pbmark), true, pb.dataset.pid); }
  });
  $('#btnFocus').addEventListener('click', toggleFocus);
  $('#btnPlan').addEventListener('click', openPlan);

  // modal
  $('#modal').addEventListener('click', async (e) => {
    if (e.target.id === 'modal' || e.target.closest('.modal-x')) return closeModal();
    const p = e.target.closest('[data-plan]');
    if (p) { // add a plan (or go to it, if you have it already); the others carry on
      const id = p.dataset.plan;
      planChoosing = false;
      planFilter = 'all';
      const had = [state.plan, ...(state.plans || [])].filter(Boolean).find((x) => x.id === id);
      const fresh = had || { id, start: todayStr(), done: [], doneAt: {} };
      state.plans = [state.plan, ...(state.plans || [])].filter((x) => x && x.id !== id);
      state.plan = fresh;
      saveUser(['plan', 'plans']);
      updatePlanBadge();
      return openPlan();
    }
    const sw = e.target.closest('[data-pswitch]');
    if (sw) { // show another of your plans
      const id = sw.dataset.pswitch;
      const to = (state.plans || []).find((x) => x.id === id);
      if (to) { state.plans = [state.plan, ...state.plans.filter((x) => x !== to)]; state.plan = to; planFilter = 'all'; saveUser(['plan', 'plans']); }
      return openPlan();
    }
    const pb = e.target.closest('[data-pbmark]');
    if (pb) return setPlanDay(Number(pb.dataset.pbmark), true, pb.dataset.pid);
    const ch = e.target.closest('.pch');
    if (ch) {
      closeModal();
      return go({ book: Number(ch.dataset.b), ch: Number(ch.dataset.c), vs: Number(ch.dataset.v) || 1 });
    }
    const pr = e.target.closest('[data-pread]'); // Read now / Read again: the day's first chapter
    if (pr) {
      const s = planStatus();
      const [b, c, v] = (s && s.days[Number(pr.dataset.pread)][0]) || [];
      if (b) { closeModal(); return go({ book: b, ch: c, vs: v || 1 }); }
    }
    const pm = e.target.closest('[data-pmark]');
    if (pm) return setPlanDay(Number(pm.dataset.pmark), true);
    const pf = e.target.closest('[data-pfilter]');
    if (pf) { planFilter = pf.dataset.pfilter; const y = $('.modal-card').scrollTop; openPlan(); $('.modal-card').scrollTop = y; return; }
    const a = e.target.closest('[data-act]');
    if (a && a.dataset.act === 'planEarlier') { planEarlier = true; const y = $('.modal-card').scrollTop; openPlan(); $('.modal-card').scrollTop = y; return; }
    if (a && a.dataset.act === 'planAdd') { planChoosing = true; return openPlan(); }
    if (a && a.dataset.act === 'planChooseBack') { planChoosing = false; return openPlan(); }
    if (a && a.dataset.act === 'planCatchUp' && state.plan) {
      const s = planStatus();
      const first = s && s.missed[0];
      if (first != null && confirm(`Move this plan's dates so Day ${first + 1} is today? Everything you have read stays ticked; the plan finishes ${s.today - first} day${s.today - first === 1 ? '' : 's'} later.`)) {
        const d = new Date(`${todayStr()}T00:00:00`);
        d.setDate(d.getDate() - first);
        state.plan.start = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
        saveUser(['plan']);
        updatePlanBadge();
        toast(`Day ${first + 1} is today`);
        openPlan();
      }
      return;
    }
    if (a && a.dataset.act === 'planReset') {
      const name = (PLANS.find((x) => x.id === (state.plan || {}).id) || {}).name || 'this plan';
      if (confirm(`Stop ${name}? Your progress on it will be cleared.${(state.plans || []).length ? ' Your other plans carry on.' : ''}`)) {
        state.plan = (state.plans || []).shift() || null;
        saveUser(['plan', 'plans']);
        updatePlanBadge();
        openPlan();
      }
    }
    if (a && a.dataset.act === 'startTour') startTour();
  });
  $('#modal').addEventListener('change', (e) => {
    const cb = e.target.closest('[data-day]');
    if (!cb || !state.plan) return;
    setPlanDay(Number(cb.dataset.day), cb.checked);
  });

  // + Lesson button on the Refs tab
  $('#pane-refs').addEventListener('click', (e) => {
    const b = e.target.closest('[data-act="lessonAdd"]');
    if (b) {
      e.stopPropagation();
      showLessonMenu(b);
    }
  });
  document.addEventListener('mousedown', (e) => {
    if (!e.target.closest('.lpop') && !e.target.closest('[data-act="lessonAdd"]')) closeLessonMenu();
  });

  // Notes / Lessons pane
  const pane = $('#pane-marks');
  pane.addEventListener('click', async (e) => {
    const mv = e.target.closest('[data-mv]');
    if (mv) {
      v32.marksView = mv.dataset.mv;
      return renderMarks();
    }
    const card = e.target.closest('[data-lesson]');
    if (card) {
      v32.lessonId = card.dataset.lesson;
      return renderMarks();
    }
    const l = v32.lessonId && lessonById(v32.lessonId);
    const a = e.target.closest('[data-act]');
    if (a && a.dataset.act === 'lessonBack') {
      v32.lessonId = null;
      return renderMarks();
    }
    if (!l) return;
    if (a && a.dataset.act === 'lessonDelete') {
      if (!confirm(`Delete the lesson “${l.name}”? This can't be undone.`)) return;
      state.lessons = state.lessons.filter((x) => x.id !== l.id);
      v32.lessonId = null;
      saveLessons();
      return renderMarks();
    }
    if (a && (a.dataset.act === 'lessonPdf' || a.dataset.act === 'lessonPrint')) {
      if (!l.items.length) return toast('Add some verses first');
      const html = await lessonHtml(l);
      if (a.dataset.act === 'lessonPrint') await tsk.printSheet(html);
      else if (await tsk.exportSheet(html, l.name)) toast('Lesson saved as PDF');
      return;
    }
    const item = e.target.closest('.lesson-item');
    if (!item) return;
    const i = Number(item.dataset.i);
    const m = e.target.closest('[data-mv-item]');
    if (m) {
      const j = i + Number(m.dataset.mvItem);
      if (j < 0 || j >= l.items.length) return;
      [l.items[i], l.items[j]] = [l.items[j], l.items[i]];
      saveLessons();
      return renderMarks();
    }
    if (e.target.closest('[data-rm-item]')) {
      l.items.splice(i, 1);
      saveLessons();
      return renderMarks();
    }
    const ref = e.target.closest('.ref');
    if (ref) {
      hidePreview();
      await go({ id: Number(ref.dataset.s), endId: Number(ref.dataset.e) });
      switchTab('marks');
    }
  });
  pane.addEventListener('mouseover', (e) => {
    const r = e.target.closest('.lesson-item .ref');
    if (r) showPreview(r);
  });
  pane.addEventListener('submit', (e) => {
    if (e.target.id !== 'lessonNew') return;
    e.preventDefault();
    const name = $('#lessonName').value;
    if (!name.trim()) return;
    const l = createLesson(name);
    v32.lessonId = l.id;
    renderMarks();
  });
  let lt;
  pane.addEventListener('input', (e) => {
    const l = v32.lessonId && lessonById(v32.lessonId);
    if (!l) return;
    if (e.target.classList.contains('li-note')) {
      l.items[Number(e.target.dataset.i)].note = e.target.value;
    } else if (e.target.dataset.act === 'lessonRename') {
      l.name = e.target.value.trim() || 'Untitled lesson';
    } else return;
    clearTimeout(lt);
    lt = setTimeout(saveLessons, 400);
  });

  // tour
  $('#tour').addEventListener('click', (e) => {
    const b = e.target.closest('[data-t]');
    if (!b) return;
    if (b.dataset.t === 'next') tourMove(1);
    if (b.dataset.t === 'back') tourMove(-1);
    if (b.dataset.t === 'skip') endTour();
  });
  window.addEventListener('resize', () => v32.tour !== null && showTourStep());

  // keys: Esc closes tour/modal/focus; arrows drive the tour
  document.addEventListener(
    'keydown',
    (e) => {
      if (v32.tour !== null) {
        if (e.key === 'Escape') endTour();
        else if (e.key === 'ArrowRight' || e.key === 'Enter') tourMove(1);
        else if (e.key === 'ArrowLeft') tourMove(-1);
        else return;
        e.preventDefault();
        e.stopPropagation();
        return;
      }
      if (e.key === 'Escape') {
        if (!$('#modal').hidden) closeModal();
        else if ($$('.lpop').length) closeLessonMenu();
        else if (document.body.classList.contains('focus') && !/INPUT|TEXTAREA/.test(document.activeElement.tagName)) setFocus(false);
      }
    },
    true
  );

  tsk.onMenu((cmd) => {
    if (cmd === 'focus') toggleFocus();
    else if (cmd === 'plan') openPlan();
    else if (cmd === 'tour') startTour();
    else if (cmd === 'quickstart') openQuickStart();
  });

  // First launch: start the tour once the first verse has loaded
  let tries = 0;
  const waitReady = setInterval(() => {
    tries++;
    if (state.xref && state.books.length) {
      clearInterval(waitReady);
      updatePlanBadge();
      renderMarks();
      if (!state.settings.tourDone) setTimeout(startTour, 600);
    } else if (tries > 60) clearInterval(waitReady);
  }, 250);
}

wireV32();

// =====================================================================================================
// from v33.js
// =====================================================================================================
/* v3.3: KJV italics / words of Christ / paragraph marks, reading options (font, spacing, sepia),
   pin & compare, search-by-book chart, memory verses, Bible names, export all notes.
   Loaded after app.js, v3.js and v32.js; overrides use window.X so earlier code picks them up. */
/* global tsk, state, $, $$, esc, go, toast, switchTab, showPreview, hidePreview, saveUser, refreshMarkIcons,
   openModal, closeModal, todayStr, ws, STOP, markSelection */

const v33 = { searchBook: null, byBook: null, pinsCollapsed: false, practice: null };
const WORD_RE = /[A-Za-z]+(?:'[A-Za-z]+)*/g;
const FONTS = {
  cambria: { name: 'Cambria', stack: "'Cambria', 'Georgia', serif" },
  georgia: { name: 'Georgia', stack: "'Georgia', 'Cambria', serif" },
  palatino: { name: 'Palatino', stack: "'Palatino Linotype', 'Book Antiqua', Palatino, serif" },
  garamond: { name: 'Garamond', stack: "'Garamond', 'EB Garamond', 'Georgia', serif" },
  segoe: { name: 'Segoe UI (sans-serif)', stack: "'Segoe UI', system-ui, sans-serif" },
};
const SPACING = { compact: 1.55, normal: 1.7, relaxed: 1.95 };
const MEMO_DAYS = [1, 2, 4, 7, 14, 30, 60];
const MAX_PINS = 4;

// ===================================================================== init hooks
{
  const prevInit = window.v3Init;
  window.v3Init = (u) => {
    prevInit(u);
    state.memory = u.memory && typeof u.memory === 'object' ? u.memory : {};
    state.pins = []; // 1.4: pins gave way to Compare passages
    const s = state.settings;
    if (s.italics === undefined) s.italics = true;
    if (s.red === undefined) s.red = true;
    if (s.paras === undefined) s.paras = true;
    if (!FONTS[s.font]) s.font = 'cambria';
    if (!SPACING[s.spacing]) s.spacing = 'normal';
    setTimeout(renderPins, 0);
  };
  const prevOnVerse = window.v3OnVerse;
  window.v3OnVerse = (id, x) => {
    prevOnVerse(id, x);
    injectV33Buttons(id);
  };
}
state.memory = state.memory || {};
state.pins = state.pins || [];

// ===================================================================== KJV text markup
// Italic words (translators' additions), words of Christ in red, and paragraph starts. Display of
// each is controlled by body classes, so toggling an option never re-renders the text.
window.v33Text = (v) => {
  const t = v.text;
  const it = new Set(String(v.ital || '').split(',').filter(Boolean).map(Number));
  const rd = new Set(String(v.red || '').split(',').filter(Boolean).map(Number));
  if (!it.size && !rd.size) return esc(t);
  let out = '';
  let last = 0;
  let k = 0;
  let red = false;
  for (const m of t.matchAll(WORD_RE)) {
    const gap = t.slice(last, m.index);
    const isRed = rd.has(k);
    if (red && !isRed) {
      const p = gap.match(/^\S*/)[0]; // punctuation right after a red word stays red
      out += `${esc(p)}</span>${esc(gap.slice(p.length))}`;
      red = false;
    } else if (!red && isRed) {
      const lead = gap.match(/\S*$/)[0];
      out += `${esc(gap.slice(0, gap.length - lead.length))}<span class="wj">${esc(lead)}`;
      red = true;
    } else out += esc(gap);
    out += it.has(k) ? `<i class="kit">${esc(m[0])}</i>` : esc(m[0]);
    last = m.index + m[0].length;
    k++;
  }
  const tail = t.slice(last);
  if (red) {
    const p = tail.match(/^\S*/)[0];
    out += `${esc(p)}</span>${esc(tail.slice(p.length))}`;
  } else out += esc(tail);
  return out;
};

// Linking words (Settings › Linking words, off unless turned on): exactly the list on the Beyond the Surface
// Week 6 handout ("Understand Linking Words and Propositions"), shown as it is printed there. The paired words
// ("if…then", "as…so") are each marked where they appear.
const LINK_WORDS = [
  ['Reason', ['for', 'because', 'since']],
  ['Result or purpose', ['so that', 'in order that', 'that']],
  ['Conclusion', ['therefore', 'wherefore', 'consequently']],
  ['Contrast', ['but', 'yet', 'however', 'nevertheless']],
  ['Condition', ['if…then', 'except']],
  ['Addition', ['and', 'also', 'moreover']],
  ['Comparison', ['as…so', 'likewise', 'just as']],
  ['Time', ['when', 'after', 'before', 'until']],
];
// each word to mark, with its kind; a phrase ("so that", "just as") is matched before its single words
const LINK_KIND = new Map();
for (const [k, ws] of LINK_WORDS) for (const w of ws) for (const part of w.split('…')) if (!LINK_KIND.has(part)) LINK_KIND.set(part, k);
const LINK_RE = new RegExp(`\\b(${[...LINK_KIND.keys()].sort((a, b) => b.length - a.length).map((w) => w.replace(' ', '\\s+')).join('|')})\\b`, 'gi');
function markLinkWords(html) {
  // only the text between tags, never inside one
  return html.split(/(<[^>]+>)/).map((part, i) => (i % 2 ? part : part.replace(LINK_RE, (m) => {
    const kind = LINK_KIND.get(m.toLowerCase().replace(/\s+/g, ' ')) || '';
    return `<span class="lw" title="${kind}">${m}</span>`;
  }))).join('');
}
{
  const plain = window.v33Text;
  window.v33Text = (v) => {
    const html = plain(v);
    return state.settings.links === true ? markLinkWords(html) : html;
  };
}

// ===================================================================== reading options
{
  const prevApply = window.applySettings;
  window.applySettings = () => {
    prevApply();
    const s = state.settings;
    const root = document.documentElement.style;
    root.setProperty('--scripture', (FONTS[s.font] || FONTS.cambria).stack);
    root.setProperty('--lh', SPACING[s.spacing] || 1.7);
    document.body.classList.toggle('no-ital', s.italics === false);
    document.body.classList.toggle('no-red', s.red === false);
    document.body.classList.toggle('show-paras', s.paras !== false);
  };
}

window.toggleTheme = () => {
  const order = ['light', 'sepia', 'dark'];
  state.settings.theme = order[(order.indexOf(state.settings.theme) + 1) % order.length];
  applySettings();
  saveUser(['settings']);
  toast(`${state.settings.theme[0].toUpperCase()}${state.settings.theme.slice(1)} theme`);
};

function openReadingOptions() {
  const s = state.settings;
  const seg = (name, opts, cur) =>
    `<div class="ro-seg">${opts.map(([v, t]) => `<button data-ro="${name}" data-v="${v}" class="${String(cur) === String(v) ? 'on' : ''}">${t}</button>`).join('')}</div>`;
  const ui = Number(s.uiScale) || 1;
  // Settings: the text, you (your name and the start screen), and your notes (backups)
  openModal(`<div class="kicker">Rightly Dividing</div><h2 class="m-title">Settings</h2>
    <div class="section-title st-first">The text</div>
    <div class="ro-grid">
      <label>Theme</label>${seg('theme', [['light', 'Light'], ['sepia', 'Sepia'], ['dark', 'Dark']], s.theme)}
      <label>Text size</label>
      <div class="ro-size"><button data-ro="size" data-v="-1">A&#8722;</button><span>${s.fs}px</span><button data-ro="size" data-v="1">A+</button></div>
      <label>Font</label>
      <div class="ro-fonts">${Object.entries(FONTS).map(([k, f]) => `<button data-ro="font" data-v="${k}" class="${s.font === k ? 'on' : ''}" style="font-family:${f.stack.replace(/"/g, "'")}">${esc(f.name)}</button>`).join('')}</div>
      <label>Line spacing</label>${seg('spacing', [['compact', 'Compact'], ['normal', 'Normal'], ['relaxed', 'Relaxed']], s.spacing)}
      <label>KJV features</label>
      <div class="ro-checks">
        <label><input type="checkbox" data-ro="italics" ${s.italics !== false ? 'checked' : ''}/> <span><i>Italic</i> words — added by the translators for sense</span></label>
        <label><input type="checkbox" data-ro="red" ${s.red !== false ? 'checked' : ''}/> <span>Words of Christ in <span class="wj-sample">red</span></span></label>
        <label><input type="checkbox" data-ro="paras" ${s.paras !== false ? 'checked' : ''}/> <span>¶ Paragraph marks</span></label>
        <label><input type="checkbox" data-ro="links" ${s.links === true ? 'checked' : ''}/> <span>Linking words marked (<span class="lw">for</span>, <span class="lw">therefore</span>, <span class="lw">but</span>, <span class="lw">if</span>…) to follow the writer's reasoning</span></label>
        ${s.links === true ? `<div class="lw-key">${LINK_WORDS.map(([k, ws]) => `<div><b>${esc(k)}</b><span>${ws.map((w) => `<span class="lw">${esc(w)}</span>`).join(', ')}</span></div>`).join('')}
          <div class="hint">From the Beyond the Surface Week 6 handout.</div></div>` : ''}
      </div>
      <label>Grammar</label><div class="ro-seg"><button data-gt="0" class="${s.grammarTerms ? '' : 'on'}">Plain words</button><button data-gt="1" class="${s.grammarTerms ? 'on' : ''}">Grammar terms</button></div>
      <label class="st-desk">Interface size</label><div class="ro-seg st-desk">${UI_STEPS.map((v) => `<button data-ui="${v}" class="${Math.abs(v - ui) < 0.01 ? 'on' : ''}">${Math.round(v * 100)}%</button>`).join('')}</div>
      <label class="st-desk">Contrast</label><div class="ro-seg st-desk"><button data-hc="off" class="${s.contrast === 'on' ? '' : 'on'}">Standard</button><button data-hc="on" class="${s.contrast === 'on' ? 'on' : ''}">High contrast</button></div>
    </div>
    <div class="ro-sample"><span class="vn-s">16</span> For God so loved the world, that he gave his only begotten Son…<br><span class="vn-s">1</span> The LORD <i class="kit">is</i> my shepherd; I shall not want.</div>
    <div class="section-title">You</div>
    <div class="ro-grid st-grid">
      <label for="stName">Your name</label>
      <div class="st-name"><input id="stName" type="text" maxlength="40" autocomplete="given-name" placeholder="For the daily greeting" value="${esc(s.name || '')}" /></div>
      ${FEATURES.today === false ? '' : `<label>Start screen</label>
      <div class="ro-checks"><label><input type="checkbox" data-ro4="startToday" ${s.startToday !== false ? 'checked' : ''}/> <span>Start with Today the first time you open the app each day</span></label></div>`}
    </div>
    <div class="section-title">Your notes</div><div class="st-notes" id="stNotes"></div>`, 'm-ro');
  if (typeof paintNotesSection === 'function') paintNotesSection();
}

function applyReadingOption(el) {
  const s = state.settings;
  const k = el.dataset.ro;
  if (k === 'size') {
    s.fs = Math.min(30, Math.max(14, s.fs + Number(el.dataset.v)));
  } else if (k === 'italics' || k === 'red' || k === 'paras' || k === 'links') s[k] = el.checked;
  else s[k] = el.dataset.v;
  applySettings();
  saveUser(['settings']);
  if (k === 'links' && state.chapter) {
    // linking words are marked as the chapter is drawn, so draw it again (keeping your place)
    const y = $('#reader').scrollTop;
    renderChapter().then(() => {
      if (state.cur.sel) markSelection();
      $('#reader').scrollTop = y;
    });
  }
  const y = $('.modal-card').scrollTop;
  openReadingOptions();
  $('.modal-card').scrollTop = y;
}

// ===================================================================== pin & compare
function pinRange(start, end) {
  if (state.pins.some((p) => p.start === start && p.end === end)) return toast('Already pinned');
  state.pins.push({ start, end });
  if (state.pins.length > MAX_PINS) state.pins.shift();
  v33.pinsCollapsed = false;
  saveUser(['pins']);
  renderPins();
  toast('Pinned above the text — click × to unpin');
}

function pinCurrent() {
  const sel = state.cur.sel;
  if (!sel) return toast('Select a verse first');
  const r = state.cur.range && state.cur.range[0] <= sel && state.cur.range[1] >= sel ? state.cur.range : [sel, sel];
  pinRange(r[0], r[1]);
}

async function renderPins() {
  const box = $('#pins');
  if (!state.pins.length) {
    box.hidden = true;
    box.innerHTML = '';
    return;
  }
  const ps = await Promise.all(state.pins.map((p) => tsk.passage(p.start, Math.min(p.end, p.start + 29))));
  box.hidden = false;
  box.classList.toggle('collapsed', v33.pinsCollapsed);
  box.innerHTML = `<div class="pins-head"><span class="pins-title">Pinned <b>${state.pins.length}</b></span>
      <span class="hint">Shift-click any reference to pin it</span>
      <span class="pins-btns"><button data-pin-act="toggle">${v33.pinsCollapsed ? 'Show' : 'Hide'}</button><button data-pin-act="clear">Clear all</button></span></div>
    <div class="pins-grid" style="--n:${state.pins.length}">${state.pins
      .map((p, i) => {
        const x = ps[i];
        const multi = x.verses.length > 1;
        return `<div class="pin"><div class="pin-top"><span class="ref" data-s="${p.start}" data-e="${p.end}">${esc(x.label)}</span><button data-unpin="${i}" title="Unpin">&times;</button></div>
          <div class="pin-text">${x.verses.map((v) => (multi ? `<sup>${v.vs}</sup>` : '') + esc(v.text)).join(' ')}${x.truncated ? ' …' : ''}</div></div>`;
      })
      .join('')}</div>`;
}

// ===================================================================== memory verses
const addDays = (n) => {
  const d = new Date(`${todayStr()}T00:00:00`);
  d.setDate(d.getDate() + n);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const dueIds = () => Object.entries(state.memory).filter(([, m]) => m.due <= todayStr()).map(([id]) => Number(id)).sort((a, b) => a - b);

// A memory item is one verse, a run of verses kept as one passage ("end" is the last verse's id), or verses chosen
// together that are not neighbours ("ids" lists them all: Genesis 1:1 and 1:5 as one item).
const memIds = (k, m) => (m.ids ? m.ids : Array.from({ length: (m.end && m.end > k ? m.end : k) - k + 1 }, (_, i) => k + i));
const memItemFor = (id) => {
  if (state.memory[id]) return id;
  for (const [k, m] of Object.entries(state.memory)) if (memIds(Number(k), m).includes(id)) return Number(k);
  return null;
};
async function memPassage(id) {
  const m = state.memory[id] || {};
  const ids = memIds(id, m);
  const vs = await tsk.versesByIds(ids);
  const label = typeof rangeLabel === 'function' ? rangeLabel(vs.map((v) => v.label)) : vs[0].label;
  return { id, end: ids[ids.length - 1], ids, label, text: vs.map((v) => v.text).join(' ') };
}
function toggleMemory(id) {
  const ids = [...new Set(typeof hlTargets === 'function' ? hlTargets(id) : [id])].sort((a, b) => a - b);
  const on = memItemFor(id) !== null;
  for (const i of ids) { // whatever overlaps goes, so a verse is never in two items
    const k = memItemFor(i);
    if (k !== null) delete state.memory[k];
  }
  if (!on) {
    const s = ids[0], e = ids[ids.length - 1];
    const run = e - s === ids.length - 1;
    state.memory[s] = { box: 0, due: todayStr(), added: Date.now(), ...(ids.length > 1 ? (run ? { end: e } : { ids }) : {}) };
  }
  saveUser(['memory']);
  ids.forEach(refreshMarkIcons);
  const b = $('[data-act="memToggle"]');
  if (b) setMemButton(b, id);
  const n = ids.length;
  toast(on ? 'Removed from memory verses' : `${n > 1 ? `${n} verses added as one passage` : 'Added'} to memory verses — practice from Notes › Memory`);
  renderMarks();
}

function setMemButton(b, id) {
  const on = memItemFor(id) !== null;
  b.classList.toggle('on', on);
  b.innerHTML = on ? '&#9670; Memorizing' : '&#9671; Memorize';
}

function injectV33Buttons(id) {
  const actions = $('#pane-refs .xhead .actions');
  if (!actions) return;
  const menu = $('.va-menu', actions) || actions;
  if (!$('[data-act="memToggle"]', actions)) {
    const more = $('[data-act="vaMore"]', actions);
    if (more) more.insertAdjacentHTML('beforebegin', '<button data-act="memToggle" title="Add to your memory verses for spaced practice"></button>');
    else actions.insertAdjacentHTML('beforeend', '<button data-act="memToggle" title="Add to your memory verses for spaced practice"></button>');
  }
  setMemButton($('[data-act="memToggle"]', actions), id);
}

{
  const prevMarks = window.markIcons;
  window.markIcons = (id) => {
    let h = prevMarks(id);
    if (state.memory && memItemFor(id) !== null) {
      const i = '<i class="m-mem">&#9670;</i>';
      h = h ? h.replace(/<\/span>$/, `${i}</span>`).replace(/title="([^"]*)"/, 'title="$1 · memory verse"') : `<span class="marks gut" title="memory verse">${i}</span>`;
    }
    return h;
  };
}

window.marksSwitch = () => {
  const due = dueIds().length;
  const n = Object.keys(state.memory).length;
  const v = window.v32 ? window.v32.marksView : v32.marksView;
  const nNotes = Object.values(state.notes).filter(Boolean).length;
  const nHl = Object.keys(state.highlights || {}).length;
  const nAll = new Set([...Object.keys(state.notes).filter((k) => state.notes[k]), ...Object.keys(state.highlights || {}), ...Object.keys(state.memory)]).size;
  const b = (k, t, c) => `<button data-mv="${k}" class="${v === k ? 'on' : ''}">${t}${c ? ` <span>${c}</span>` : ''}</button>`;
  // one list of everything you have marked, with three filters; the prayer list and journal live on Today
  return `<div class="mswitch-row"><div class="mswitch">
    ${b('all', 'All', nAll)}${b('notes', 'Notes', nNotes)}${b('hl', 'Highlights', nHl)}${b('memory', 'Memory', due ? `${due} due` : n)}
  </div><div class="mswitch-side"><button class="linkbtn" data-act="exportNotes" title="Export all your notes and highlights to Word or PDF">Export…</button></div></div>`;
};

{
  const prevRender = window.renderMarks;
  window.renderMarks = async function () {
    if (v32.marksView === 'memory') return renderMemory();
    return prevRender();
  };
}

async function renderMemory() {
  const ids = Object.keys(state.memory).map(Number);
  const verses = await Promise.all(ids.sort((a, b) => state.memory[a].due.localeCompare(state.memory[b].due) || a - b).map(memPassage));
  const due = dueIds();
  const fmt = (d) => (d <= todayStr() ? '<b class="due">due today</b>' : `next ${new Date(`${d}T00:00:00`).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}`);
  $('#pane-marks').innerHTML = `${marksSwitch()}
    ${ids.length ? `<div class="mem-hero"><div><b>${due.length}</b> verse${due.length === 1 ? '' : 's'} to practice today · ${ids.length} in all</div>
      <button class="primary-btn" data-act="memPractice">${due.length ? 'Practice now' : 'Practice anyway'}</button></div>` : ''}
    ${verses.length
      ? verses
          .map((v) => {
            const m = state.memory[v.id];
            return `<div class="mem-card" data-id="${v.id}"><div class="top"><span class="lab mem-go">${esc(v.label)}</span>
            <span class="mem-meta"><span class="boxes" title="Learning stage">${MEMO_DAYS.map((_, i) => `<i class="${i < m.box ? 'f' : ''}"></i>`).join('')}</span>${fmt(m.due)}</span>
            <button class="del" data-mem-rm="${v.id}" title="Remove from memory verses">&times;</button></div>
            <div class="t">${esc(v.text)}</div></div>`;
          })
          .join('')
      : '<div class="empty">No memory verses yet. Select a verse and choose <b>Memorize</b>.<br><br>Each verse comes back for practice at growing intervals — 1, 2, 4, 7, 14, 30 and 60 days — as you get it right.</div>'}`;
}

function startPractice(all) {
  const queue = all ? Object.keys(state.memory).map(Number) : dueIds();
  if (!queue.length) return toast('Nothing to practice');
  v33.practice = { queue, i: 0, right: 0, stage: 'ref' };
  showPracticeCard();
}

async function showPracticeCard() {
  const p = v33.practice;
  if (p.i >= p.queue.length) {
    openModal(`<div class="kicker">Memory verses</div><h2 class="m-title">Practice complete</h2>
      <p>You knew <b>${p.right}</b> of ${p.queue.length}. Verses you missed will come back tomorrow; the rest come back later as you learn them.</p>
      <div class="plan-foot"><button data-act="memDone">Done</button></div>`, 'm-mem');
    v33.practice = null;
    renderMarks();
    return;
  }
  const id = p.queue[p.i];
  const v = await memPassage(id);
  const letters = v.text.replace(WORD_RE, (w) => w[0]);
  openModal(`<div class="kicker">Memory verse ${p.i + 1} of ${p.queue.length}</div>
    <h2 class="m-title">${esc(v.label)}</h2>
    <div class="mem-body">${p.stage === 'ref' ? '<div class="hint">Say the verse from memory, then check yourself.</div>' : ''}
      ${p.stage === 'hint' ? `<div class="mem-letters">${esc(letters)}</div>` : ''}
      ${p.stage === 'reveal' ? `<div class="mem-text">${esc(v.text)}</div>` : ''}</div>
    <div class="mem-btns">${p.stage !== 'reveal'
      ? `${p.stage === 'ref' ? '<button data-act="memHint">Show first letters</button>' : ''}<button class="primary-btn" data-act="memReveal">Show the verse</button>`
      : '<button data-act="memMiss">Not yet</button><button class="primary-btn" data-act="memGot">I knew it</button>'}</div>`, 'm-mem');
}

function gradePractice(got) {
  const p = v33.practice;
  const id = p.queue[p.i];
  const m = state.memory[id];
  if (m) {
    m.box = got ? Math.min(m.box + 1, MEMO_DAYS.length) : 0;
    m.due = addDays(got ? MEMO_DAYS[Math.min(m.box, MEMO_DAYS.length) - 1] : 1);
  }
  if (got) p.right++;
  saveUser(['memory']);
  p.i++;
  p.stage = 'ref';
  showPracticeCard();
}

// ===================================================================== Bible names
const NAME_SKIP = new Set(['god', 'lord', 'on', 'so', 'amen']);
{
  const prevWords = window.renderWordsPane;
  window.renderWordsPane = function () {
    prevWords();
    appendNames();
  };
}

async function appendNames() {
  if (ws.view !== 'verse' || !state.xref || state.xref.verse.id !== ws.verseId) return;
  const id = ws.verseId;
  const toks = state.xref.verse.text.match(WORD_RE) || [];
  const caps = toks.filter((w, i) => /^[A-Z][a-z]/.test(w) && !(i === 0 && STOP.has(w.toLowerCase())) && !NAME_SKIP.has(w.toLowerCase()));
  if (!caps.length) return;
  const found = await tsk.names(caps);
  if (!found.length || ws.verseId !== id || ws.view !== 'verse') return;
  const order = caps.map((w) => w.toLowerCase().replace(/[^a-z]/g, ''));
  found.sort((a, b) => order.indexOf(a.key) - order.indexOf(b.key));
  const at = $$('#pane-words .section-title').pop();
  if (!at || $('#pane-words .names-box')) return;
  at.insertAdjacentHTML('beforebegin', `<div class="section-title">Names in this verse</div><div class="names-box">${found
    .map((n) => `<div class="name-row"><b>${esc(n.display)}</b><span>${esc(n.meaning)}</span></div>`)
    .join('')}<div class="hint">Meanings from Hitchcock's Bible Names Dictionary.</div></div>`);
}

{
  const prevCard = window.showWordCard;
  window.showWordCard = async (word, rect, verseId, ti, tc) => {
    await prevCard(word, rect, verseId, ti, tc);
    if (!/^[A-Z][a-z]/.test(word) || NAME_SKIP.has(word.toLowerCase())) return;
    const [n] = await tsk.names([word]);
    const card = $('#wordcard');
    if (!n || card.hidden || $('.wc-name', card)) return;
    $('.wc-head', card).insertAdjacentHTML('afterend', `<div class="wc-label">Name meaning</div><div class="wc-name"><b>${esc(n.display)}</b> — ${esc(n.meaning)}</div>`);
    const r = card.getBoundingClientRect();
    if (r.bottom > window.innerHeight - 12) card.style.top = `${Math.max(12, window.innerHeight - r.height - 12)}px`;
  };
}

// ===================================================================== search by book
window.runSearch = async function (q, append = false) {
  q = (q || '').trim();
  if (!q) return;
  if (!append && q !== (state.search && state.search.q)) v33.searchBook = null;
  const scope = v33.searchBook || $('#scopeSel').value;
  const offset = append ? state.search.results.length : 0;
  const res = await tsk.search(q, 'kjv', scope, 200, offset);
  if (!append && !v33.searchBook) v33.byBook = res.byBook;
  if (!append) v33.stats = res.stats || null;
  state.search = {
    q,
    total: res.total,
    strongs: res.strongs,
    results: append ? state.search.results.concat(res.results) : res.results,
    error: res.error,
  };
  renderSearch();
  switchTab('search');
};

{
  const prevSearch = window.renderSearch;
  window.renderSearch = function () {
    prevSearch();
    const s = state.search;
    if (!s.q || s.error || !v33.byBook || !v33.byBook.length) return;
    if (v33.searchBook) $('#searchStatus').textContent += ` · in ${state.books[v33.searchBook - 1].name}`;
    const counts = new Map(v33.byBook.map((r) => [r.book, r.n]));
    const scope = $('#scopeSel').value;
    const books = state.books.filter((b) => (scope === 'OT' ? b.id <= 39 : scope === 'NT' ? b.id >= 40 : true));
    const max = Math.max(...v33.byBook.map((r) => r.n));
    const top = [...v33.byBook].sort((a, b) => b.n - a.n).slice(0, 4);
    const bars = books
      .map((b) => {
        const n = counts.get(b.id) || 0;
        const h = n ? Math.max(6, Math.round((n / max) * 100)) : 0;
        return `<button class="bc-bar${n ? '' : ' zero'}${v33.searchBook === b.id ? ' on' : ''}${b.id === 40 ? ' nt' : ''}" data-book="${b.id}" title="${esc(b.name)}: ${n} verse${n === 1 ? '' : 's'}" ${n ? '' : 'disabled'}><i style="height:${h}%"></i></button>`;
      })
      .join('');
    $('#searchResults').insertAdjacentHTML(
      'afterbegin',
      `<div class="bychart"><div class="bc-head"><span>Where it occurs · ${v33.byBook.length} book${v33.byBook.length === 1 ? '' : 's'}</span>
        ${v33.searchBook ? '<button class="linkbtn" data-bc-all>Show all books</button>' : '<span class="hint">click a bar to show one book</span>'}</div>
        <div class="bc-bars">${bars}</div>
        <div class="bc-axis"><span>${esc(books[0].abbr)}</span>${scope ? '' : '<span>Mal | Matt</span>'}<span>${esc(books[books.length - 1].abbr)}</span></div>
        <div class="bc-top">Most: ${top.map((r) => `<button class="linkbtn" data-book="${r.book}">${esc(state.books[r.book - 1].name)} ${r.n}</button>`).join(' · ')}</div></div>`
    );
    // 1.7.17: how often — the number first and large, then where it falls, its forms, and its first and last verse
    const st = v33.stats;
    if (st && st.items.length) {
      const n = (x) => x.toLocaleString();
      const pl = (k, one, many) => `${n(k)} ${k === 1 ? one : many}`;
      const split = (it) => {
        if (!(it.ot && it.nt)) return `<div class="ws-only">${it.ot ? 'All in the Old Testament' : 'All in the New Testament'}</div>`;
        const p = Math.round((it.ot / it.times) * 100);
        return `<div class="ws-split"><span class="ws-lab"><em class="ws-dot ot"></em>Old Testament <b>${n(it.ot)}</b></span><span class="ws-bar"><span class="ws-ot" style="width:${p}%"></span><span class="ws-nt"></span></span><span class="ws-lab"><em class="ws-dot nt"></em>New Testament <b>${n(it.nt)}</b></span></div>`;
      };
      const firstLast = (it) => (it.first ? `<div class="ws-fl"><button class="ws-go" data-ws-go="${it.first.id}"><span>First</span>${esc(it.first.label)}</button>${it.last ? `<button class="ws-go" data-ws-go="${it.last.id}"><span>Last</span>${esc(it.last.label)}</button>` : ''}</div>` : '');
      const forms = (it) => (it.forms.length > 1 ? `<div class="ws-forms">${it.forms.slice(0, 8).map(([f, c]) => `<span class="ws-form">${esc(f)} <b>${n(c)}</b></span>`).join('')}</div>` : '');
      const full = (it, head) => `<div class="ws-item">${head ? `<div class="ws-head">${head}</div>` : ''}
        <div class="ws-big"><div><b>${n(it.times)}</b><span>time${it.times === 1 ? '' : 's'}</span></div><div><b>${n(it.verses)}</b><span>verse${it.verses === 1 ? '' : 's'}</span></div></div>
        ${split(it)}${forms(it)}${firstLast(it)}</div>`;
      const where = v33.searchBook ? ` in ${esc(state.books[v33.searchBook - 1].name)}` : $('#scopeSel').value === 'OT' ? ' in the Old Testament' : $('#scopeSel').value === 'NT' ? ' in the New Testament' : '';
      let body;
      if (st.phrase) { // several words: the phrase in full, each word on one line
        body = `${full(st.phrase, `“${esc(st.phrase.term)}” as a phrase <button class="linkbtn" data-sim-q='"${esc(st.phrase.term)}"'>Search the phrase</button>`)}
          <div class="ws-words">In the ${pl(v33.stats.items[0].verses, 'verse', 'verses')} with all the words: ${st.items.map((it) => `<b>${esc(it.term)}</b> ${pl(it.times, 'time', 'times')}`).join(' · ')}</div>`;
      } else if (st.items.length === 1) body = full(st.items[0]);
      else body = st.items.map((it) => full(it, `“${esc(it.term)}”`)).join('');
      $('#searchResults').insertAdjacentHTML('afterbegin', `<div class="wstats"><div class="bc-head"><span>How often${where}</span></div>${body}</div>`);
    }
  };
}

// ===================================================================== export all notes
function noteIds() {
  const ids = new Set(state.bookmarks.map((b) => b.id));
  for (const k of Object.keys(state.notes)) if (state.notes[k]) ids.add(Number(k));
  for (const k of Object.keys(state.highlights || {})) ids.add(Number(k));
  for (const k of Object.keys(state.tags || {})) ids.add(Number(k));
  return [...ids].sort((a, b) => a - b);
}

async function notesDoc() {
  const verses = await tsk.versesByIds(noteIds());
  const groups = [];
  const memo = new Set(Object.keys(state.memory).map(Number));
  for (const row of groupMarks(verses, memo)) { // the same rows as the Notes screen: "Genesis 1:1–4" is one entry
    const v = row.verses[0];
    const book = v.label.replace(/ \d+:\d+$/, '');
    let g = groups[groups.length - 1];
    if (!g || g.heading !== book) groups.push((g = { heading: book, items: [] }));
    g.items.push({
      label: row.label,
      text: row.verses.length > 1 ? row.verses.map((x) => `${x.label.split(':').pop()} ${x.text}`).join(' ') : v.text,
      note: state.notes[v.id] || '',
      tags: state.tags[v.id] || [],
      highlight: state.highlights[v.id] || null,
      bookmark: false,
    });
  }
  const date = new Date().toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' });
  return {
    title: 'My Bible study notes',
    subtitle: `${verses.length} verses · exported ${date} · King James Version`,
    groups,
    footer: 'Scripture: King James Version (public domain). Made with Rightly Dividing.',
  };
}

function notesHtml(doc) {
  const HL = { yellow: '#fae79c', green: '#d2ebc2', blue: '#c4def8', pink: '#f6d0da', purple: '#e2d4f3' };
  return `<!doctype html><html><head><meta charset="utf-8"><title>${esc(doc.title)}</title><style>
  body { font-family: Georgia, serif; color: #1c2333; font-size: 11pt; line-height: 1.5; }
  h1 { font-size: 21pt; font-weight: normal; color: #1f3a6b; margin: 0 0 2pt; }
  .meta, .lab, .tags, .credits { font-family: 'Segoe UI', Arial, sans-serif; }
  .meta { color: #5b6476; font-size: 9pt; margin-bottom: 12pt; }
  h2 { font-size: 13pt; color: #1f3a6b; border-bottom: 1px solid #e1dccf; padding-bottom: 2pt; margin: 16pt 0 6pt; page-break-after: avoid; }
  .item { margin: 0 0 10pt; page-break-inside: avoid; }
  .lab { font-weight: bold; color: #1f3a6b; font-size: 10pt; }
  .text { margin: 2pt 0; padding: 1pt 3pt; }
  .tags { color: #8a6414; font-size: 9pt; }
  .note { white-space: pre-wrap; border-left: 3pt solid #b8892b; padding-left: 8pt; font-family: 'Segoe UI', Arial, sans-serif; font-size: 10pt; color: #333; margin-top: 3pt; }
  .credits { margin-top: 20pt; font-size: 7.5pt; color: #8a8f99; }
</style></head><body><h1>${esc(doc.title)}</h1><div class="meta">${esc(doc.subtitle)}</div>
${doc.groups
    .map((g) => `<h2>${esc(g.heading)}</h2>${g.items
      .map((it) => `<div class="item"><div class="lab">${it.bookmark ? '★ ' : ''}${esc(it.label)}</div>
        <div class="text" style="${it.highlight ? `background:${HL[it.highlight]}` : ''}">${esc(it.text)}</div>
        ${it.tags.length ? `<div class="tags">${it.tags.map((t) => `#${esc(t)}`).join('  ')}</div>` : ''}
        ${it.note ? `<div class="note">${esc(it.note)}</div>` : ''}</div>`)
      .join('')}`)
    .join('')}
<div class="credits">${esc(doc.footer)}</div></body></html>`;
}

function openExportNotes() {
  const n = noteIds().length;
  if (!n) return toast('No notes, highlights or tags to export yet');
  openModal(`<div class="kicker">Export</div><h2 class="m-title">Export all notes</h2>
    <p>${n} verse${n === 1 ? '' : 's'} with your notes, highlights and tags, grouped by book in Bible order.</p>
    <div class="plan-list"><button class="plan-opt" data-exp="docx"><b>Word document (.docx)</b><span>Editable — opens in Word, Google Docs or LibreOffice.</span></button>
    <button class="plan-opt" data-exp="pdf"><b>PDF</b><span>Ready to print or share as-is.</span></button></div>`, 'm-exp');
}

async function exportNotes(kind) {
  closeModal();
  const doc = await notesDoc();
  if (kind === 'docx') {
    if (await tsk.exportNotesDocx(doc)) toast('Notes exported to Word');
  } else if (await tsk.exportSheet(notesHtml(doc), doc.title)) toast('Notes exported as PDF');
}

// ===================================================================== tour + quick start additions
TOUR.splice(2, 0, {
  el: '#btnRead',
  title: 'Settings',
  text: 'The gear opens Settings: the font, text size, spacing and a light, sepia or dark theme; the KJV’s italic words, red letters and ¶ marks; your name; the start screen; backing up your notes; and Listening.',
});
{
  const refs = TOUR.find((t) => t.title === 'Related verses');
  if (refs) refs.text = 'Related verses: other verses that speak about the same thing — the Treasury of Scripture Knowledge, grouped by key word. **Point at a reference** to preview it, **click** to go. Below the verse: copy it, memorize it, write a note and pick a highlight color; More has “Compare with other passages” — any two to four passages side by side.';
  const notes = TOUR.find((t) => t.title === 'Notes');
  if (notes) {
    notes.title = 'Notes, lessons and memory';
    notes.text = 'Everything you have marked, in one list: notes, highlights and memory verses, with a filter for each. Memory brings your memory verses back for practice at growing intervals. Export it all to Word or PDF.';
  }
}
{
}

// ===================================================================== events
function wireV33() {
  $('#btnRead').addEventListener('click', () => openReadingOptions());

  // reading options + memory practice + export (modal)
  $('#modal').addEventListener('click', (e) => {
    const ro = e.target.closest('[data-ro]');
    if (ro && ro.tagName === 'BUTTON') return applyReadingOption(ro);
    const ex = e.target.closest('[data-exp]');
    if (ex) return exportNotes(ex.dataset.exp);
    const a = e.target.closest('[data-act]');
    if (!a || !v33.practice) {
      if (a && a.dataset.act === 'memDone') closeModal();
      return;
    }
    if (a.dataset.act === 'memHint') v33.practice.stage = 'hint';
    else if (a.dataset.act === 'memReveal') v33.practice.stage = 'reveal';
    else if (a.dataset.act === 'memGot') return gradePractice(true);
    else if (a.dataset.act === 'memMiss') return gradePractice(false);
    else return;
    showPracticeCard();
  });
  $('#modal').addEventListener('change', (e) => {
    const ro = e.target.closest('input[data-ro]');
    if (ro) applyReadingOption(ro);
  });

  // Refs tab buttons
  $('#pane-refs').addEventListener('click', (e) => {
    const a = e.target.closest('[data-act]');
    if (!a || !state.xref) return;
    if (a.dataset.act === 'pin') pinCurrent();
    if (a.dataset.act === 'memToggle') toggleMemory(state.xref.verse.id);
  });

  // Shift-click any reference chip to pin it
  document.addEventListener(
    'click',
    (e) => {
      return; // 1.4: Shift-click pinning gave way to Compare passages
    },
    true
  );

  // pins panel
  $('#pins').addEventListener('click', (e) => {
    const u = e.target.closest('[data-unpin]');
    if (u) {
      state.pins.splice(Number(u.dataset.unpin), 1);
      saveUser(['pins']);
      return renderPins();
    }
    const a = e.target.closest('[data-pin-act]');
    if (a && a.dataset.pinAct === 'toggle') {
      v33.pinsCollapsed = !v33.pinsCollapsed;
      return renderPins();
    }
    if (a && a.dataset.pinAct === 'clear') {
      state.pins = [];
      saveUser(['pins']);
      return renderPins();
    }
    const r = e.target.closest('.ref');
    if (r) {
      hidePreview();
      go({ id: Number(r.dataset.s), endId: Number(r.dataset.e) });
    }
  });

  // Notes pane: memory view + export
  $('#pane-marks').addEventListener('click', (e) => {
    const a = e.target.closest('[data-act]');
    if (a && a.dataset.act === 'exportNotes') return openExportNotes();
    if (a && a.dataset.act === 'memPractice') return startPractice(!dueIds().length);
    const rm = e.target.closest('[data-mem-rm]');
    if (rm) {
      const id = Number(rm.dataset.memRm);
      const ids = memIds(id, state.memory[id] || {});
      delete state.memory[id];
      saveUser(['memory']);
      ids.forEach(refreshMarkIcons);
      return renderMarks();
    }
    const g = e.target.closest('.mem-go');
    if (g) go({ id: Number(g.closest('.mem-card').dataset.id) }).then(() => switchTab('marks'));
  });

  // search chart: clear the book filter when the scope changes; bars filter to one book
  $('#scopeSel').addEventListener('change', () => (v33.searchBook = null));
  $('#searchResults').addEventListener('click', (e) => {
    const b = e.target.closest('[data-book]');
    if (b) {
      v33.searchBook = Number(b.dataset.book) === v33.searchBook ? null : Number(b.dataset.book);
      return runSearch(state.search.q);
    }
    if (e.target.closest('[data-bc-all]')) {
      v33.searchBook = null;
      runSearch(state.search.q);
    }
  });

  tsk.onMenu((cmd) => {
    if (cmd === 'readingOptions') openReadingOptions();
    else if (cmd === 'exportNotes') openExportNotes();
  });
}

wireV33();
