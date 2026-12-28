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
    state.kwmarks = u.kwmarks && typeof u.kwmarks === 'object' ? u.kwmarks : {}; // key words you mark through a book (1.7.22)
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
// 1.7.34: a library, in three groups by length. Starter plans are one book, one chapter a day.
const PLAN_GROUPS = [['short', 'Start here'], ['months', 'A few months'], ['year', 'A year or longer']];
const book1 = (id, name, b, n) => ({ id, name, days: n, books: [b, b], group: 'short', blurb: `${n} days, one chapter a day.` });
const PLANS = [
  book1('john21', 'John', 43, 21),
  book1('mark16', 'Mark', 41, 16),
  book1('rom16', 'Romans', 45, 16),
  book1('gen50', 'Genesis', 1, 50),
  book1('acts28', 'Acts', 44, 28),
  book1('matt28', 'Matthew', 40, 28),
  book1('luke24', 'Luke', 42, 24),
  book1('heb13', 'Hebrews', 58, 13),
  book1('jas5', 'James', 59, 5),
  book1('1jn5', '1 John', 62, 5),
  book1('rev22', 'Revelation', 66, 22),
  { id: 'gospels40', name: 'Gospels and Acts in 40 days', days: 40, books: [40, 44], group: 'short', blurb: 'The life of Christ and the early church, about 3 chapters a day.' },
  { id: 'ps30', name: 'Psalms in a month', days: 30, books: [19, 19], group: 'short', blurb: '5 Psalms a day.' },
  { id: 'pr31', name: 'Proverbs in a month', days: 31, books: [20, 20], monthly: true, group: 'short', blurb: 'One chapter a day, matching the date: Proverbs 1 on the 1st, Proverbs 31 on the 31st.' },
  { id: 'paul30', name: "Paul's letters in 30 days", days: 30, books: [45, 57], group: 'months', blurb: 'Romans to Philemon, about 3 chapters a day.' },
  { id: 'letters60', name: 'All the letters in 60 days', days: 60, books: [45, 65], group: 'months', blurb: 'Romans to Jude, about 2 chapters a day.' },
  { id: 'law60', name: 'The Law in 60 days', days: 60, books: [1, 5], group: 'months', blurb: 'Genesis to Deuteronomy, about 3 chapters a day.' },
  { id: 'b90', name: 'Bible in 90 days', days: 90, books: [1, 66], group: 'months', blurb: 'Genesis to Revelation, about 13 chapters a day.' },
  { id: 'nt90', name: 'New Testament in 90 days', days: 90, books: [40, 66], group: 'months', blurb: 'Matthew to Revelation, about 3 chapters a day.' },
  { id: 'ps150', name: 'A Psalm a day', days: 150, books: [19, 19], group: 'months', blurb: 'All 150 Psalms, one a day.' },
  { id: 'b182', name: 'Bible in 6 months', days: 182, books: [1, 66], group: 'months', blurb: 'Genesis to Revelation, about 6–7 chapters a day.' },
  { id: 'pspr60', name: 'Psalms and Proverbs in 60 days', days: 60, books: [19, 20], group: 'months', blurb: 'Worship and wisdom, about 3 chapters a day.' },
  { id: 'year', name: 'Whole Bible in a year', days: 365, books: [1, 66], group: 'year', blurb: 'Genesis to Revelation, about 3–4 chapters a day.' },
  { id: 'otnt', name: 'Old and New Testament together', days: 365, tracks: [[1, 39], [40, 66]], byVerse: [40, 66], group: 'year', blurb: 'Each day one Old Testament and one New Testament reading; both finished in a year.' },
  { id: 'chron', name: 'Chronological, in a year', days: 365, order: 'chron', group: 'year', blurb: 'The Bible in the order the events happened, about 3 chapters a day.' },
  { id: 'blbchron', name: 'Blue Letter Bible Chronological', days: 365, order: 'blbchron', group: 'year', blurb: 'Blue Letter Bible\'s one-year plan: "These readings are compiled according to the order in which the recorded events actually occurred."' },
  { id: 'mch', name: "M'Cheyne's calendar", days: 365, order: 'mch', group: 'year', blurb: "Robert Murray M'Cheyne's 1842 plan: four readings a day; the Old Testament once, the New Testament and Psalms twice in the year." },
  { id: 'nt365', name: 'New Testament in a year', days: 365, books: [40, 66], byVerse: [40, 66], group: 'year', blurb: 'Matthew to Revelation, about 22 verses (a chapter or less) a day.' },
  { id: 'nav5', name: 'The Navigators 5x5x5 New Testament', days: 260, order: 'nav5', week5: true, group: 'year', blurb: 'One chapter a day, 5 days a week, with 2 days a week free to catch up. The New Testament in a year, with the Gospels spread through it.' },
  { id: 'ot365', name: 'Old Testament in a year', days: 365, books: [1, 39], group: 'year', blurb: 'Genesis to Malachi, about 2–3 chapters a day.' },
  { id: 'chron2', name: 'Chronological, in 2 years', days: 730, order: 'chron', group: 'year', blurb: 'The Bible in the order the events happened, at a gentler pace: 1–2 chapters a day.' },
  { id: 'b2y', name: 'Whole Bible in 2 years', days: 730, books: [1, 66], group: 'year', blurb: 'Genesis to Revelation at a gentler pace, 1–2 chapters a day.' },
];
// The Navigators 5x5x5 New Testament Bible Reading Plan, one chapter a day in this order (navlink.org/newtestament).
// Its notice, which must be kept with it, is shown in the app wherever the plan is (NAV5_NOTE).
const NAV5 = '41:1-16 44:1-28 58:1-13 48:1-6 59:1-5 40:1-28 45:1-16 49:1-6 50:1-4 51:1-4 57:1 42:1-24 46:1-16 47:1-13 54:1-6 55:1-4 56:1-3 62:1-5 63:1 64:1 60:1-5 43:1-21 52:1-5 53:1-3 61:1-3 65:1 66:1-22';
const NAV5_NOTE = '©2005 by The Navigators. All Rights Reserved. Adapted from the Discipleship Journal 5x5x5 Bible Reading Plan. Reprints: Permission is granted to reprint unlimited copies of the Navigators 5x5x5 New Testament Bible Reading Plan for non-commercial use. All copyright information must be retained.';
// Blue Letter Bible's Daily Bible Reading Program, 1-year chronological plan, exactly as published (one day per entry,
// passages in their order; "Co1" is BLB's own spelling of Colossians). Shared under BLB's permissions for free Bible
// study, with the credit and links they ask for (BLB_NOTE). https://www.blueletterbible.org/about/permissions.cfm
const BLBC = 'Gen 1-3|Gen 4-7|Gen 8-11|Job 1-5|Job 6-9|Job 10-13|Job 14-16|Job 17-20|Job 21-23|Job 24-28|Job 29-31|Job 32-34|Job 35-37|Job 38-39|Job 40-42|Gen 12-15|Gen 16-18|Gen 19-21|Gen 22-24|Gen 25-26|Gen 27-29|Gen 30-31|Gen 32-34|Gen 35-37|Gen 38-40|Gen 41-42|Gen 43-45|Gen 46-47|Gen 48-50|Exo 1-3|Exo 4-6|Exo 7-9|Exo 10-12|Exo 13-15|Exo 16-18|Exo 19-21|Exo 22-24|Exo 25-27|Exo 28-29|Exo 30-32|Exo 33-35|Exo 36-38|Exo 39-40|Lev 1-4|Lev 5-7|Lev 8-10|Lev 11-13|Lev 14-15|Lev 16-18|Lev 19-21|Lev 22-23|Lev 24-25|Lev 26-27|Num 1-2|Num 3-4|Num 5-6|Num 7|Num 8-10|Num 11-13|Num 14-15|Num 16-17|Num 18-20|Num 21-22|Num 23-25|Num 26-27|Num 28-30|Num 31-32|Num 33-34|Num 35-36|Deu 1-2|Deu 3-4|Deu 5-7|Deu 8-10|Deu 11-13|Deu 14-16|Deu 17-20|Deu 21-23|Deu 24-27|Deu 28-29|Deu 30-31|Deu 32-34 / Psa 90|Jos 1-4|Jos 5-8|Jos 9-11|Jos 12-15|Jos 16-18|Jos 19-21|Jos 22-24|Jdg 1-2|Jdg 3-5|Jdg 6-7|Jdg 8-9|Jdg 10-12|Jdg 13-15|Jdg 16-18|Jdg 19-21|Rth 1-4|1Sa 1-3|1Sa 4-8|1Sa 9-12|1Sa 13-14|1Sa 15-17|1Sa 18-20 / Psa 11, 59|1Sa 21-24 / Psa 91|Psa 7, 27, 31, 34, 52|Psa 56, 120, 140-142|1Sa 25-27|Psa 17, 35, 54, 63|1Sa 28-31 / Psa 18|Psa 121, 123-125, 128-130|2Sa 1-4|Psa 6, 8-10, 14, 16, 19, 21|1Ch 1-2|Psa 43-45, 49, 84-85, 87|1Ch 3-5|Psa 73, 77-78|1Ch 6|Psa 81, 88, 92-93|1Ch 7-10|Psa 102-104|2Sa 5 / 1Ch 11-12|Psa 133|Psa 106-107|1Ch 13-16|Psa 1-2, 15, 22-24, 47, 68|Psa 89, 96, 100-101, 105, 132|2Sa 6-7 / 1Ch 17|Psa 25, 29, 33, 36, 39|2Sa 8-9 / 1Ch 18|Psa 50, 53, 60, 75|2Sa 10 / 1Ch 19 / Psa 20|Psa 65-67, 69-70|2Sa 11-12 / 1Ch 20|Psa 32, 51, 86, 122|2Sa 13-15|Psa 3-4, 12-13, 28, 55|2Sa 16-18|Psa 26, 40, 58, 61-62, 64|2Sa 19-21|Psa 5, 38, 41-42|2Sa 22-23 / Psa 57|Psa 95, 97-99|2Sa 24 / 1Ch 21-22 / Psa 30|Psa 108-110|1Ch 23-25|Psa 131, 138-139, 143-145|1Ch 26-29 / Psa 127|Psa 111-118|1Ki 1-2 / Psa 37, 71, 94|Psa 119|1Ki 3-4|2Ch 1 / Psa 72|Sng 1-8|Pro 1-3|Pro 4-6|Pro 7-9|Pro 10-12|Pro 13-15|Pro 16-18|Pro 19-21|Pro 22-24|1Ki 5-6 / 2Ch 2-3|1Ki 7 / 2Ch 4|1Ki 8 / 2Ch 5|2Ch 6-7 / Psa 136|Psa 134, 146-150|1Ki 9 / 2Ch 8|Pro 25-26|Pro 27-29|Ecc 1-6|Ecc 7-12|1Ki 10-11 / 2Ch 9|Pro 30-31|1Ki 12-14|2Ch 10-12|1Ki 15 / 2Ch 13-16|1Ki 16 / 2Ch 17|1Ki 17-19|1Ki 20-21|1Ki 22 / 2Ch 18|2Ch 19-23|Oba 1 / Psa 82-83|2Ki 1-4|2Ki 5-8|2Ki 9-11|2Ki 12-13 / 2Ch 24|2Ki 14 / 2Ch 25|Jon 1-4|2Ki 15 / 2Ch 26|Isa 1-4|Isa 5-8|Amo 1-5|Amo 6-9|2Ch 27 / Isa 9-12|Mic 1-7|2Ch 28 / 2Ki 16-17|Isa 13-17|Isa 18-22|Isa 23-27|2Ki 18 / 2Ch 29-31 / Psa 48|Hos 1-7|Hos 8-14|Isa 28-30|Isa 31-34|Isa 35-36|Isa 37-39 / Psa 76|Isa 40-43|Isa 44-48|2Ki 19 / Psa 46, 80, 135|Isa 49-53|Isa 54-58|Isa 59-63|Isa 64-66|2Ki 20-21|2Ch 32-33|Nah 1-3|2Ki 22-23 / 2Ch 34-35|Zep 1-3|Jer 1-3|Jer 4-6|Jer 7-9|Jer 10-13|Jer 14-17|Jer 18-22|Jer 23-25|Jer 26-29|Jer 30-31|Jer 32-34|Jer 35-37|Jer 38-40 / Psa 74, 79|2Ki 24-25 / 2Ch 36|Hab 1-3|Jer 41-45|Jer 46-48|Jer 49-50|Jer 51-52|Lam 1-2|Lam 3-5|Eze 1-4|Eze 5-8|Eze 9-12|Eze 13-15|Eze 16-17|Eze 18-20|Eze 21-22|Eze 23-24|Eze 25-27|Eze 28-30|Eze 31-33|Eze 34-36|Eze 37-39|Eze 40-42|Eze 43-45|Eze 46-48|Joe 1-3|Dan 1-3|Dan 4-6|Dan 7-9|Dan 10-12|Ezr 1-3|Ezr 4-6 / Psa 137|Hag 1-2|Zec 1-4|Zec 5-9|Zec 10-14|Est 1-5|Est 6-10|Ezr 7-10|Neh 1-5|Neh 6-7|Neh 8-10|Neh 11-13 / Psa 126|Mal 1-4|Luk 1 / Jhn 1|Mat 1 / Luk 2|Mat 2|Mat 3 / Mar 1 / Luk 3|Mat 4 / Luk 4-5|Jhn 2-4|Mat 8 / Mar 2|Jhn 5|Mat 12 / Mar 3 / Luk 6|Mat 5-7|Mat 9 / Luk 7|Mat 11|Luk 11|Mat 13 / Luk 8|Mar 4-5|Mat 10|Mat 14 / Mar 6 / Luk 9|Jhn 6|Mat 15 / Mar 7|Mat 16 / Mar 8|Mat 17 / Mar 9|Mat 18|Jhn 7-8|Jhn 9-10|Luk 10|Luk 12-13|Luk 14-15|Luk 16-17|Jhn 11|Luk 18|Mat 19 / Mar 10|Mat 20-21|Luk 19|Mar 11 / Jhn 12|Mat 22 / Mar 12|Mat 23 / Luk 20-21|Mar 13|Mat 24|Mat 25|Mat 26 / Mar 14|Luk 22 / Jhn 13|Jhn 14-17|Mat 27 / Mar 15|Luk 23 / Jhn 18-19|Mat 28 / Mar 16|Luk 24 / Jhn 20-21|Act 1-3|Act 4-6|Act 7-8|Act 9-10|Act 11-12|Act 13-14|Jas 1-5|Act 15-16|Gal 1-3|Gal 4-6|Act 17|1Th 1-5 / 2Th 1-3|Act 18-19|1Co 1-4|1Co 5-8|1Co 9-11|1Co 12-14|1Co 15-16|2Co 1-4|2Co 5-9|2Co 10-13|Rom 1-3|Rom 4-7|Rom 8-10|Rom 11-13|Rom 14-16|Act 20-23|Act 24-26|Act 27-28|Co1 1-4 / Phm 1|Eph 1-6|Phl 1-4|1Ti 1-6|Tit 1-3|1Pe 1-5|Heb 1-6|Heb 7-10|Heb 11-13|2Ti 1-4|2Pe 1-3 / Jde 1|1Jo 1-5|2Jo 1 / 3Jo 1|Rev 1-5|Rev 6-11|Rev 12-18|Rev 19-22';
const BLB_PDF = 'https://www.blueletterbible.org/assets/pdf/dbrp/BLB_DBRP_1Yr_ChronologicalPlan.pdf';
const BLB_NOTE = `Reading plan from <a href="https://www.blueletterbible.org/" target="_blank" rel="noopener">Blue Letter Bible</a>: <a href="${BLB_PDF}" target="_blank" rel="noopener">Daily Bible Reading Program, 1-year chronological plan</a>.`;
const BLB_AB = 'Gen Exo Lev Num Deu Jos Jdg Rth 1Sa 2Sa 1Ki 2Ki 1Ch 2Ch Ezr Neh Est Job Psa Pro Ecc Sng Isa Jer Lam Eze Dan Hos Joe Amo Oba Jon Mic Nah Hab Zep Hag Zec Mal Mat Mar Luk Jhn Act Rom 1Co 2Co Gal Eph Phl Col 1Th 2Th 1Ti 2Ti Tit Phm Heb Jas 1Pe 2Pe 1Jo 2Jo 3Jo Jde Rev'.split(' ');
const blbDays = () => BLBC.split('|').map((d) => d.split(' / ').flatMap((part) => {
  const sp = part.indexOf(' ');
  const ab = part.slice(0, sp) === 'Co1' ? 'Col' : part.slice(0, sp);
  const b = BLB_AB.indexOf(ab) + 1;
  return part.slice(sp + 1).split(', ').flatMap((r) => {
    const [a, z] = r.split('-').map(Number);
    return Array.from({ length: (z || a) - a + 1 }, (_, i) => [b, a + i]);
  });
}));
// a 5-days-a-week plan: reading d falls on calendar day week*7 + day; days 6 and 7 of each week are free
const week5Day = (c) => Math.floor(c / 7) * 5 + Math.min(c % 7, 4);
const week5Cal = (d) => Math.floor(d / 5) * 7 + (d % 5);

// The chronological order: every chapter placed by the year the Theographic Bible Metadata (Robert Rouse, CC BY-SA 4.0;
// the chronology of Floyd Nolen Jones) gives its verses — the middle of its verses' years; a book's chapters kept in order;
// each Psalm by its own date; an undated chapter with the one before it; Haggai, undated there, with Zechariah.
const CHRON = '1:1-24 13:1 1:25-50 2:1-2 18:1-42 2:3-40 3:1-27 4:1-20 13:2 4:21-36 5:1-34 6:1-24 7:1-3 8:1-4 7:4-11 9:1-3 7:12-15 9:4-6 7:16-21 9:7-22 19:11-12 19:17-19 19:35-39 19:109 19:140 9:23-24 19:31-34 19:64-65 9:25-27 19:141-145 9:28-31 10:1-2 13:3-8 10:3-7 19:2 19:24 19:68-93 19:96 19:105-106 19:110 19:118 10:8-9 19:108 10:10 19:20-23 10:11-12 19:40-41 19:103-104 10:13-20 19:3-9 19:42-63 10:21-24 11:1 14:1-2 11:2-5 22:1-8 11:6-7 14:3-4 11:8-10 14:5-8 19:97-102 19:135-136 20:1-24 11:11-12 21:1-12 14:9-11 11:13-14 14:12-13 11:15 14:14-16 11:16 14:17 11:17-22 14:18 12:1-2 14:19-20 19:115 12:3-7 14:21 12:8 14:22 12:9-11 14:23 32:1-4 12:12 14:24 12:13 14:25 12:14 14:26 29:1-3 30:1-9 28:1-8 12:15 28:9 23:1-6 14:27 33:1 14:28 23:7-8 12:16 23:9 28:10-11 33:2 14:29-31 28:12-14 12:17 23:10-11 34:1-3 23:12-35 12:18-20 14:32 23:36-56 33:3-7 20:25-31 12:21 23:57-66 14:33 12:22 36:1-3 24:1-2 35:1-3 14:34 24:3-6 12:23 14:35 24:7-10 27:1-2 12:24 14:36 24:11-20 26:1-25 24:21-32 12:25 19:94-95 24:33-43 25:1-5 26:26-31 24:44-47 26:32-39 31:1 24:48-52 27:3 26:40-48 27:4 19:10 19:25-30 19:137-139 19:13-16 27:5-9 13:9-29 19:107 19:111-114 19:116-117 19:66-67 27:10-12 15:1-5 37:1-2 38:1-8 15:6 19:146-150 38:9-14 17:1-2 15:7-9 16:1 15:10 17:3-10 16:2-13 19:1 19:119-134 39:1-4 42:1-2 43:1-2 40:1-4 42:3 41:1 42:4 43:3-4 40:5-9 41:2-6 42:5-8 43:5 41:7-10 42:9-10 43:6 40:10-28 41:11-16 42:11-24 43:7-21 44:1-18 52:1-5 53:1-3 44:19 48:1-6 46:1-16 44:20-24 45:1-16 47:1-13 59:1-5 60:1-5 44:25-28 49:1-6 50:1-4 51:1-4 57:1 58:1-13 54:1-6 56:1-3 55:1-4 61:1-3 65:1 62:1-5 63:1 64:1 66:1-22';
const chronChapters = () => CHRON.split(' ').flatMap((r) => {
  const [b, cs] = r.split(':');
  const [c1, c2] = cs.split('-').map(Number);
  return Array.from({ length: (c2 || c1) - c1 + 1 }, (_, i) => [Number(b), c1 + i]);
});

// Robert Murray M'Cheyne, "Daily Bread, being a Calendar for Reading through the Word of God in a Year" (Dundee, 1842; public domain),
// as printed in Andrew Bonar's "Memoir and Remains of the Rev. Robert Murray M'Cheyne". One day per space, 1 January first:
// two family readings, then two secret readings; "book.chapter" or "book.chapter.from.to". Taken from the transcription in
// openbiblesoftware (checked there against the 1857 scan) and compared with David Haslam's: they agree on all but three days
// (Haslam moves Jeremiah 45 beside 44 and reads Isaiah 9:7 twice); every Old Testament verse comes once, the New and Psalms twice.
const MCH = '1.1,40.1,15.1,44.1 1.2,40.2,15.2,44.2 1.3,40.3,15.3,44.3 1.4,40.4,15.4,44.4 1.5,40.5,15.5,44.5 1.6,40.6,15.6,44.6 1.7,40.7,15.7,44.7 1.8,40.8,15.8,44.8 1.9,1.10,40.9,15.9,44.9 1.11,40.10,15.10,44.10 1.12,40.11,16.1,44.11 1.13,40.12,16.2,44.12 1.14,40.13,16.3,44.13 1.15,40.14,16.4,44.14 1.16,40.15,16.5,44.15 1.17,40.16,16.6,44.16 1.18,40.17,16.7,44.17 1.19,40.18,16.8,44.18 1.20,40.19,16.9,44.19 1.21,40.20,16.10,44.20 1.22,40.21,16.11,44.21 1.23,40.22,16.12,44.22 1.24,40.23,16.13,44.23 1.25,40.24,17.1,44.24 1.26,40.25,17.2,44.25 1.27,40.26,17.3,44.26 1.28,40.27,17.4,44.27 1.29,40.28,17.5,44.28 1.30,41.1,17.6,45.1 1.31,41.2,17.7,45.2 1.32,41.3,17.8,45.3 1.33,41.4,17.9,17.10,45.4 1.34,41.5,18.1,45.5 1.35,1.36,41.6,18.2,45.6 1.37,41.7,18.3,45.7 1.38,41.8,18.4,45.8 1.39,41.9,18.5,45.9 1.40,41.10,18.6,45.10 1.41,41.11,18.7,45.11 1.42,41.12,18.8,45.12 1.43,41.13,18.9,45.13 1.44,41.14,18.10,45.14 1.45,41.15,18.11,45.15 1.46,41.16,18.12,45.16 1.47,42.1.1.38,18.13,46.1 1.48,42.1.39.80,18.14,46.2 1.49,42.2,18.15,46.3 1.50,42.3,18.16,18.17,46.4 2.1,42.4,18.18,46.5 2.2,42.5,18.19,46.6 2.3,42.6,18.20,46.7 2.4,42.7,18.21,46.8 2.5,42.8,18.22,46.9 2.6,42.9,18.23,46.10 2.7,42.10,18.24,46.11 2.8,42.11,18.25,18.26,46.12 2.9,42.12,18.27,46.13 2.10,42.13,18.28,46.14 2.11,2.12.1.21,42.14,18.29,46.15 2.12.22.51,42.15,18.30,46.16 2.13,42.16,18.31,47.1 2.14,42.17,18.32,47.2 2.15,42.18,18.33,47.3 2.16,42.19,18.34,47.4 2.17,42.20,18.35,47.5 2.18,42.21,18.36,47.6 2.19,42.22,18.37,47.7 2.20,42.23,18.38,47.8 2.21,42.24,18.39,47.9 2.22,43.1,18.40,47.10 2.23,43.2,18.41,47.11 2.24,43.3,18.42,47.12 2.25,43.4,20.1,47.13 2.26,43.5,20.2,48.1 2.27,43.6,20.3,48.2 2.28,43.7,20.4,48.3 2.29,43.8,20.5,48.4 2.30,43.9,20.6,48.5 2.31,43.10,20.7,48.6 2.32,43.11,20.8,49.1 2.33,43.12,20.9,49.2 2.34,43.13,20.10,49.3 2.35,43.14,20.11,49.4 2.36,43.15,20.12,49.5 2.37,43.16,20.13,49.6 2.38,43.17,20.14,50.1 2.39,43.18,20.15,50.2 2.40,43.19,20.16,50.3 3.1,43.20,20.17,50.4 3.2,3.3,43.21,20.18,51.1 3.4,19.1,19.2,20.19,51.2 3.5,19.3,19.4,20.20,51.3 3.6,19.5,19.6,20.21,51.4 3.7,19.7,19.8,20.22,52.1 3.8,19.9,20.23,52.2 3.9,19.10,20.24,52.3 3.10,19.11,19.12,20.25,52.4 3.11,3.12,19.13,19.14,20.26,52.5 3.13,19.15,19.16,20.27,53.1 3.14,19.17,20.28,53.2 3.15,19.18,20.29,53.3 3.16,19.19,20.30,54.1 3.17,19.20,19.21,20.31,54.2 3.18,19.22,21.1,54.3 3.19,19.23,19.24,21.2,54.4 3.20,19.25,21.3,54.5 3.21,19.26,19.27,21.4,54.6 3.22,19.28,19.29,21.5,55.1 3.23,19.30,21.6,55.2 3.24,19.31,21.7,55.3 3.25,19.32,21.8,55.4 3.26,19.33,21.9,56.1 3.27,19.34,21.10,56.2 4.1,19.35,21.11,56.3 4.2,19.36,21.12,57.1 4.3,19.37,22.1,58.1 4.4,19.38,22.2,58.2 4.5,19.39,22.3,58.3 4.6,19.40,19.41,22.4,58.4 4.7,19.42,19.43,22.5,58.5 4.8,19.44,22.6,58.6 4.9,19.45,22.7,58.7 4.10,19.46,19.47,22.8,58.8 4.11,19.48,23.1,58.9 4.12,4.13,19.49,23.2,58.10 4.14,19.50,23.3,23.4,58.11 4.15,19.51,23.5,58.12 4.16,19.52,19.53,19.54,23.6,58.13 4.17,4.18,19.55,23.7,59.1 4.19,19.56,19.57,23.8,23.9.1.7,59.2 4.20,19.58,19.59,23.9.8.21,23.10.1.4,59.3 4.21,19.60,19.61,23.10.5.34,59.4 4.22,19.62,19.63,23.11,23.12,59.5 4.23,19.64,19.65,23.13,60.1 4.24,19.66,19.67,23.14,60.2 4.25,19.68,23.15,60.3 4.26,19.69,23.16,60.4 4.27,19.70,19.71,23.17,23.18,60.5 4.28,19.72,23.19,23.20,61.1 4.29,19.73,23.21,61.2 4.30,19.74,23.22,61.3 4.31,19.75,19.76,23.23,62.1 4.32,19.77,23.24,62.2 4.33,19.78.1.37,23.25,62.3 4.34,19.78.38.72,23.26,62.4 4.35,19.79,23.27,62.5 4.36,19.80,23.28,63.1 5.1,19.81,19.82,23.29,64.1 5.2,19.83,19.84,23.30,65.1 5.3,19.85,23.31,66.1 5.4,19.86,19.87,23.32,66.2 5.5,19.88,23.33,66.3 5.6,19.89,23.34,66.4 5.7,19.90,23.35,66.5 5.8,19.91,23.36,66.6 5.9,19.92,19.93,23.37,66.7 5.10,19.94,23.38,66.8 5.11,19.95,19.96,23.39,66.9 5.12,19.97,19.98,23.40,66.10 5.13,5.14,19.99,19.100,19.101,23.41,66.11 5.15,19.102,23.42,66.12 5.16,19.103,23.43,66.13 5.17,19.104,23.44,66.14 5.18,19.105,23.45,66.15 5.19,19.106,23.46,66.16 5.20,19.107,23.47,66.17 5.21,19.108,19.109,23.48,66.18 5.22,19.110,19.111,23.49,66.19 5.23,19.112,19.113,23.50,66.20 5.24,19.114,19.115,23.51,66.21 5.25,19.116,23.52,66.22 5.26,19.117,19.118,23.53,40.1 5.27,5.28.1.19,19.119.1.24,23.54,40.2 5.28.20.68,19.119.25.48,23.55,40.3 5.29,19.119.49.72,23.56,40.4 5.30,19.119.73.96,23.57,40.5 5.31,19.119.97.120,23.58,40.6 5.32,19.119.121.144,23.59,40.7 5.33,5.34,19.119.145.176,23.60,40.8 6.1,19.120,19.121,19.122,23.61,40.9 6.2,19.123,19.124,19.125,23.62,40.10 6.3,19.126,19.127,19.128,23.63,40.11 6.4,19.129,19.130,19.131,23.64,40.12 6.5,6.6.1.5,19.132,19.133,19.134,23.65,40.13 6.6.6.27,19.135,19.136,23.66,40.14 6.7,19.137,19.138,24.1,40.15 6.8,19.139,24.2,40.16 6.9,19.140,19.141,24.3,40.17 6.10,19.142,19.143,24.4,40.18 6.11,19.144,24.5,40.19 6.12,6.13,19.145,24.6,40.20 6.14,6.15,19.146,19.147,24.7,40.21 6.16,6.17,19.148,24.8,40.22 6.18,6.19,19.149,19.150,24.9,40.23 6.20,6.21,44.1,24.10,40.24 6.22,44.2,24.11,40.25 6.23,44.3,24.12,40.26 6.24,44.4,24.13,40.27 7.1,44.5,24.14,40.28 7.2,44.6,24.15,41.1 7.3,44.7,24.16,41.2 7.4,44.8,24.17,41.3 7.5,44.9,24.18,41.4 7.6,44.10,24.19,41.5 7.7,44.11,24.20,41.6 7.8,44.12,24.21,41.7 7.9,44.13,24.22,41.8 7.10,7.11.1.11,44.14,24.23,41.9 7.11.12.40,44.15,24.24,41.10 7.12,44.16,24.25,41.11 7.13,44.17,24.26,41.12 7.14,44.18,24.27,41.13 7.15,44.19,24.28,41.14 7.16,44.20,24.29,41.15 7.17,44.21,24.30,24.31,41.16 7.18,44.22,24.32,19.1,19.2 7.19,44.23,24.33,19.3,19.4 7.20,44.24,24.34,19.5,19.6 7.21,44.25,24.35,19.7,19.8 8.1,44.26,24.36,24.45,19.9 8.2,44.27,24.37,19.10 8.3,8.4,44.28,24.38,19.11,19.12 9.1,45.1,24.39,19.13,19.14 9.2,45.2,24.40,19.15,19.16 9.3,45.3,24.41,19.17 9.4,45.4,24.42,19.18 9.5,9.6,45.5,24.43,19.19 9.7,9.8,45.6,24.44,19.20,19.21 9.9,45.7,24.46,19.22 9.10,45.8,24.47,19.23,19.24 9.11,45.9,24.48,19.25 9.12,45.10,24.49,19.26,19.27 9.13,45.11,24.50,19.28,19.29 9.14,45.12,24.51,19.30 9.15,45.13,24.52,19.31 9.16,45.14,25.1,19.32 9.17,45.15,25.2,19.33 9.18,45.16,25.3,19.34 9.19,46.1,25.4,19.35 9.20,46.2,25.5,19.36 9.21,9.22,46.3,26.1,19.37 9.23,46.4,26.2,19.38 9.24,46.5,26.3,19.39 9.25,46.6,26.4,19.40,19.41 9.26,46.7,26.5,19.42,19.43 9.27,46.8,26.6,19.44 9.28,46.9,26.7,19.45 9.29,9.30,46.10,26.8,19.46,19.47 9.31,46.11,26.9,19.48 10.1,46.12,26.10,19.49 10.2,46.13,26.11,19.50 10.3,46.14,26.12,19.51 10.4,10.5,46.15,26.13,19.52,19.53,19.54 10.6,46.16,26.14,19.55 10.7,47.1,26.15,19.56,19.57 10.8,10.9,47.2,26.16,19.58,19.59 10.10,47.3,26.17,19.60,19.61 10.11,47.4,26.18,19.62,19.63 10.12,47.5,26.19,19.64,19.65 10.13,47.6,26.20,19.66,19.67 10.14,47.7,26.21,19.68 10.15,47.8,26.22,19.69 10.16,47.9,26.23,19.70,19.71 10.17,47.10,26.24,19.72 10.18,47.11,26.25,19.73 10.19,47.12,26.26,19.74 10.20,47.13,26.27,19.75,19.76 10.21,48.1,26.28,19.77 10.22,48.2,26.29,19.78.1.37 10.23,48.3,26.30,19.78.38.72 10.24,48.4,26.31,19.79 11.1,48.5,26.32,19.80 11.2,48.6,26.33,19.81,19.82 11.3,49.1,26.34,19.83,19.84 11.4,11.5,49.2,26.35,19.85 11.6,49.3,26.36,19.86 11.7,49.4,26.37,19.87,19.88 11.8,49.5,26.38,19.89 11.9,49.6,26.39,19.90 11.10,50.1,26.40,19.91 11.11,50.2,26.41,19.92,19.93 11.12,50.3,26.42,19.94 11.13,50.4,26.43,19.95,19.96 11.14,51.1,26.44,19.97,19.98 11.15,51.2,26.45,19.99,19.100,19.101 11.16,51.3,26.46,19.102 11.17,51.4,26.47,19.103 11.18,52.1,26.48,19.104 11.19,52.2,27.1,19.105 11.20,52.3,27.2,19.106 11.21,52.4,27.3,19.107 11.22,52.5,27.4,19.108,19.109 12.1,53.1,27.5,19.110,19.111 12.2,53.2,27.6,19.112,19.113 12.3,53.3,27.7,19.114,19.115 12.4,54.1,27.8,19.116 12.5,54.2,27.9,19.117,19.118 12.6,54.3,27.10,19.119.1.24 12.7,54.4,27.11,19.119.25.48 12.8,54.5,27.12,19.119.49.72 12.9,54.6,28.1,19.119.73.96 12.10,55.1,28.2,19.119.97.120 12.11,12.12,55.2,28.3,28.4,19.119.121.144 12.13,55.3,28.5,28.6,19.119.145.176 12.14,55.4,28.7,19.120,19.121,19.122 12.15,56.1,28.8,19.123,19.124,19.125 12.16,56.2,28.9,19.126,19.127,19.128 12.17,56.3,28.10,19.129,19.130,19.131 12.18,57.1,28.11,19.132,19.133,19.134 12.19,58.1,28.12,19.135,19.136 12.20,58.2,28.13,19.137,19.138 12.21,58.3,28.14,19.139 12.22,58.4,29.1,19.140,19.141 12.23,58.5,29.2,19.142 12.24,58.6,29.3,19.143 12.25,58.7,30.1,19.144 13.1,13.2,58.8,30.2,19.145 13.3,13.4,58.9,30.3,19.146,19.147 13.5,13.6,58.10,30.4,19.148,19.149,19.150 13.7,13.8,58.11,30.5,42.1.1.38 13.9,13.10,58.12,30.6,42.1.39.80 13.11,13.12,58.13,30.7,42.2 13.13,13.14,59.1,30.8,42.3 13.15,59.2,30.9,42.4 13.16,59.3,31.1,42.5 13.17,59.4,32.1,42.6 13.18,59.5,32.2,42.7 13.19,13.20,60.1,32.3,42.8 13.21,60.2,32.4,42.9 13.22,60.3,33.1,42.10 13.23,60.4,33.2,42.11 13.24,13.25,60.5,33.3,42.12 13.26,13.27,61.1,33.4,42.13 13.28,61.2,33.5,42.14 13.29,61.3,33.6,42.15 14.1,62.1,33.7,42.16 14.2,62.2,34.1,42.17 14.3,14.4,62.3,34.2,42.18 14.5,14.6.1.11,62.4,34.3,42.19 14.6.12.42,62.5,35.1,42.20 14.7,63.1,35.2,42.21 14.8,64.1,35.3,42.22 14.9,65.1,36.1,42.23 14.10,66.1,36.2,42.24 14.11,14.12,66.2,36.3,43.1 14.13,66.3,37.1,43.2 14.14,14.15,66.4,37.2,43.3 14.16,66.5,38.1,43.4 14.17,66.6,38.2,43.5 14.18,66.7,38.3,43.6 14.19,14.20,66.8,38.4,43.7 14.21,66.9,38.5,43.8 14.22,14.23,66.10,38.6,43.9 14.24,66.11,38.7,43.10 14.25,66.12,38.8,43.11 14.26,66.13,38.9,43.12 14.27,14.28,66.14,38.10,43.13 14.29,66.15,38.11,43.14 14.30,66.16,38.12,38.13.1.1,43.15 14.31,66.17,38.13.2.9,43.16 14.32,66.18,38.14,43.17 14.33,66.19,39.1,43.18 14.34,66.20,39.2,43.19 14.35,66.21,39.3,43.20 14.36,66.22,39.4,43.21';
const mchDays = () => MCH.split(' ').map((d) => d.split(',').map((x) => x.split('.').map(Number)));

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
  } else if (plan.order === 'mch') days = mchDays();
  else if (plan.order === 'blbchron') days = blbDays();
  else if (plan.order === 'nav5') days = NAV5.split(' ').flatMap((r) => { const [b, cs] = r.split(':'); const [c1, c2] = cs.split('-').map(Number); return Array.from({ length: (c2 || c1) - c1 + 1 }, (_, i) => [[Number(b), c1 + i]]); });
  else days = split(plan.order === 'chron' ? chronChapters() : range(plan.books), plan.books);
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
    const nx = list[j + 1];
    if (nx && nx[0] === b && nx[1] === list[j][1] + 1 && nx[2] === 1) { // "Exod 11–12:21"
      parts.push(`${name(b)} ${c}–${nx[1]}:${nx[3]}`);
      i = j + 2;
      continue;
    }
    parts.push(j > i ? `${name(b)} ${c}–${list[j][1]}` : `${name(b)} ${c}`);
    i = j + 1;
  }
  // 1.7.36: whole chapters of one book in a row read as one ("Ps 7, 27, 31", not "Ps 7; Ps 27; Ps 31")
  const out = [];
  for (const p of parts) {
    const prev = out[out.length - 1];
    const m = /^(.*) (\d+(?:–\d+)?)$/.exec(p);
    const pm = prev && /^(.*?) (\d+(?:–\d+)?(?:, \d+(?:–\d+)?)*)$/.exec(prev);
    if (m && pm && m[1] === pm[1]) out[out.length - 1] = `${prev}, ${m[2]}`;
    else out.push(p);
  }
  return out.join('; ');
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
  const cal = Math.max(dayIndex(p.start), 0);
  const today = def.monthly ? Math.min(new Date().getDate(), def.days) - 1 : Math.min(def.week5 ? week5Day(cal) : cal, def.days - 1);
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
// 1.7.34: while reading a plan's day — a strip at the top ("Reading plan · Day 8 of 260"), and at the end of each
// chapter the next chapter of the day, or Mark read on its last one; once marked, the next day's reading
let planJustRead = null; // { pid, d, book, ch }: the day just marked read from the end of this chapter
function refreshPlanBar() {
  for (const id of ['#planBar', '#planStrip']) { const old = $(id); if (old) old.remove(); }
  const foot = $('#readerInner .chapter-foot');
  if (!foot || !state.cur) return;
  const { book, ch } = state.cur;
  const mine = [state.plan, ...(state.plans || [])].filter(Boolean);
  const many = mine.length > 1;
  const hits = [];
  for (const p of mine) {
    const s = planStatus(p);
    if (!s || s.finished) continue;
    for (const d of new Set([...s.missed, s.today, s.next].filter((x) => x >= 0))) {
      if (s.done.has(d)) continue;
      const list = s.days[d] || [];
      const i = list.findIndex(([b, c]) => b === book && c === ch);
      if (i >= 0) { hits.push({ s, d, i, list }); break; }
    }
  }
  const head = $('#readerInner .chapter-head');
  const just = planJustRead && planJustRead.book === book && planJustRead.ch === ch ? planJustRead : null;
  if (head && hits.length) {
    head.insertAdjacentHTML('afterend', `<div id="planStrip" class="planstrip">${hits.map(({ s, d }) =>
      `<button data-pstrip="${s.def.id}"><b>Reading plan</b> · Day ${d + 1} of ${s.def.days}${many ? ` · ${esc(s.def.name)}` : ''} · ${esc(readingLabel(s.days[d]))}</button>`).join('')}</div>`);
  }
  const rows = hits.map(({ s, d, i, list }) => {
    const nx = list[i + 1];
    if (nx && !(nx[0] === book && nx[1] === ch)) {
      return `<div><span>Day ${d + 1}${many ? ` · ${esc(s.def.name)}` : ''}: next, <b>${esc(readingLabel([nx]))}</b></span>
        <button data-pbgo="${nx[0]}.${nx[1]}.${nx[2] || 1}">Next ›</button></div>`;
    }
    return `<div><span>End of <b>Day ${d + 1}</b>${many ? ` · ${esc(s.def.name)}` : ''} · ${esc(readingLabel(s.days[d]))}</span>
      <button data-pbmark="${d}" data-pid="${s.def.id}">Mark read</button></div>`;
  });
  if (just) {
    const p = mine.find((x) => x.id === just.pid);
    const s = p && planStatus(p);
    if (s) {
      const n = s.next;
      rows.push(`<div class="pb-done"><span>&#10003; <b>Day ${just.d + 1}</b> read${n >= 0 ? ` · next, Day ${n + 1}: ${esc(readingLabel(s.days[n]))}` : ' · plan complete — well done!'}</span>
        ${n >= 0 ? `<button data-pbgo="${s.days[n][0][0]}.${s.days[n][0][1]}.${s.days[n][0][2] || 1}">Read it ›</button>` : ''}</div>`);
    }
  }
  if (!rows.length) return;
  foot.insertAdjacentHTML('beforebegin', `<div id="planBar" class="planbar">${rows.join('')}</div>`);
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
  const x = new Date(`${s.def.monthly ? `${todayStr().slice(0, 7)}-01` : (s.plan || state.plan).start}T00:00:00`);
  x.setDate(x.getDate() + (s.def.week5 ? week5Cal(d) : d));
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
      ${PLAN_GROUPS.map(([g, title]) => `<div class="section-title plan-group">${title}</div><div class="plan-list">${PLANS.filter((p) => p.group === g).map((p) => `<button class="plan-opt${have.has(p.id) ? ' have' : ''}" data-plan="${p.id}"><b>${esc(p.name)}${have.has(p.id) ? ' <em>Reading</em>' : ''}</b><span>${esc(p.blurb)}</span></button>`).join('')}</div>`).join('')}
      <p class="hint">M'Cheyne's calendar is his own, from 1842, as printed in Andrew Bonar's <i>Memoir and Remains of Robert Murray M'Cheyne</i>.</p>
      <p class="hint">The Navigators 5x5x5 plan: ${esc(NAV5_NOTE)}</p>
      <p class="hint">${BLB_NOTE}</p>
      <p class="hint">The chronological plan follows the dates of the Theographic Bible Metadata (Robert Rouse, CC BY-SA 4.0), after the chronology of Floyd Nolen Jones.</p>`, 'm-plan');
    return;
  }
  const pct = Math.round((s.done.size / s.def.days) * 100);
  const n = s.next;
  const card = s.finished
    ? '<div class="pdone">Plan complete — well done!</div>'
    : n >= 0
      ? `<div class="pnext"><div class="pn-k">${state.plan.start > todayStr() ? `Starts ${planDate(s, 0)}` : n === s.today ? 'Today' : 'Next reading'} · Day ${n + 1}</div>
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
  openModal(`<div class="kicker">Reading plan${mine.length > 1 ? 's' : ''}</div>${tabs}<div class="plan-head"><h2 class="m-title">${esc(s.def.name)}</h2><button data-act="planReset" class="plan-stop">Stop this plan</button></div>
    <div class="pbar"><div style="width:${pct}%"></div></div>
    <div class="hint">${s.done.size} of ${s.def.days} days read (${pct}%) · ${state.plan.start > todayStr() ? 'starts' : 'started'} <label class="plan-date"><input type="date" data-plandate value="${state.plan.start}" aria-label="Start date" /></label>${s.missed.length ? ` · <b class="behind">${s.missed.length} day${s.missed.length === 1 ? '' : 's'} to catch up</b>` : ''}</div>
    ${card}${last}${catchUp}
    <div class="pfilters">${pill('all', 'All days')}${pill('unread', `Not read (${s.def.days - s.done.size})`)}${pill('read', `Read (${s.done.size})`)}</div>
    <div class="plist">${groups.join('') || '<p class="hint">None here.</p>'}</div>${s.def.id === 'nav5' ? `<p class="hint plan-note">${esc(NAV5_NOTE)}</p>` : ''}${s.def.id === 'blbchron' ? `<p class="hint plan-note">${BLB_NOTE}</p>` : ''}`, 'm-plan');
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
      ...(F.today === false ? [] : [['Home', `Continue reading, your reading plan, search, study, compare${F.prayer === false ? '' : ', your prayer list'}, memory verses and the devotional`]]),
      ...(phone ? [] : [[`Study sheet (${k('Ctrl', 'P')})`, 'Save a verse with all its study material as a PDF']]),
      [`${phone ? 'More' : 'Menu'} › Settings`, tsk.desktop ? 'Your backup folder; your notes are copied there automatically' : 'Back up your notes, or restore a backup'],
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
    if (pb) {
      e.stopPropagation();
      planJustRead = { pid: pb.dataset.pid, d: Number(pb.dataset.pbmark), book: state.cur.book, ch: state.cur.ch };
      setPlanDay(Number(pb.dataset.pbmark), true, pb.dataset.pid);
      return;
    }
    const g = e.target.closest('[data-pbgo]');
    if (g) {
      e.stopPropagation();
      const [b, c, v] = g.dataset.pbgo.split('.').map(Number);
      planJustRead = null;
      return go(v > 1 ? { book: b, ch: c, vs: v } : { book: b, ch: c });
    }
    const st = e.target.closest('[data-pstrip]');
    if (st) {
      e.stopPropagation();
      const to = (state.plans || []).find((x) => x.id === st.dataset.pstrip);
      if (to) { state.plans = [state.plan, ...state.plans.filter((x) => x !== to)]; state.plan = to; saveUser(['plan', 'plans']); }
      return openPlan();
    }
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
      if (first != null && confirm(`Move this plan's dates so Day ${first + 1} is today? Everything you have read stays ticked; the plan finishes ${s.today - first} ${s.def.week5 ? 'reading' : 'day'}${s.today - first === 1 ? '' : 's'} later.`)) {
        const d = new Date(`${todayStr()}T00:00:00`);
        d.setDate(d.getDate() - (s.def.week5 ? week5Cal(first) : first));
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
    const pd = e.target.closest('[data-plandate]');
    if (pd && state.plan && /^\d{4}-\d{2}-\d{2}$/.test(pd.value)) { // 1.7.36: start on the day your church or group starts
      state.plan.start = pd.value;
      saveUser(['plan']);
      updatePlanBadge();
      return openPlan();
    }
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
      <div class="ro-checks"><label><input type="checkbox" data-ro4="startToday" ${s.startToday !== false ? 'checked' : ''}/> <span>Start with Home the first time you open the app each day</span></label></div>`}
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
      const top = $('#searchResults .srch-top');
      (top ? (h) => top.insertAdjacentHTML('afterend', h) : (h) => $('#searchResults').insertAdjacentHTML('afterbegin', h))(`<div class="wstats"><div class="bc-head"><span>How often${where}</span></div>${body}</div>`);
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
