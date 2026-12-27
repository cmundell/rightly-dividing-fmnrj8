'use strict';
/* Today, the gospel, the prayer list and journal, ways to practise memory verses; study methods.
   Merged in 3.15 from the per-release layers (v38.js, v381.js, v39.js), kept in their original order: later
   sections still extend earlier ones by wrapping window.X. */

// =====================================================================================================
// from v38.js
// =====================================================================================================
/* v3.8: Daily walk — Today, the gospel,
   prayer list, journal and more ways to practise memory verses.
   Loaded after v37.js; overrides use window.X so earlier code picks them up. */
/* global tsk, state, $, $$, esc, go, toast, switchTab, saveUser, openModal, closeModal, todayStr, renderMarks, setTags,
   openPlan, planStatus, openDaily, openProgress, readingStats, markRead, v32, v33, startPractice, showPracticeCard,
   gradePractice, toggleMemory, MEMO_DAYS, WORD_RE, marksSwitch, newId, TOUR, openQuickStart, COMMANDS, bookName */

const v38 = {
  gospel: null,
  journalQ: '',
};
const dkey = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const longDate = (k) => new Date(`${k}T00:00:00`).toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
const shortDate = (k) => new Date(`${k}T00:00:00`).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });

// gentle invitations from Scripture (checked word for word against the KJV by the 3.8 tests)
const INVITES = [
  ['Psalm 46:10', 'Be still, and know that I am God.'],
  ['James 4:8', 'Draw nigh to God, and he will draw nigh to you.'],
  ['Psalm 119:105', 'Thy word is a lamp unto my feet, and a light unto my path.'],
  ['Matthew 11:28', 'Come unto me, all ye that labour and are heavy laden, and I will give you rest.'],
  ['Psalm 34:8', 'O taste and see that the LORD is good.'],
  ['Psalm 5:3', 'My voice shalt thou hear in the morning, O LORD.'],
  ['Lamentations 3:22-23', 'His compassions fail not. They are new every morning: great is thy faithfulness.'],
];
const PRAYER_CATS = ['Family', 'Church', 'Friends', 'Those who need Christ', 'Missions', 'Our nation and leaders', 'Myself', 'Thanksgiving'];
// ===================================================================== data + hooks
{
  const prevInit = window.v3Init;
  window.v3Init = (u) => {
    if (prevInit) prevInit(u);
    state.journal = Array.isArray(u.journal) ? u.journal : [];
    state.prayers = Array.isArray(u.prayers) ? u.prayers : [];
    const w = u.walk && typeof u.walk === 'object' ? u.walk : {};
    state.walk = {
      days: w.days || {},
    };
  };
}
state.journal = state.journal || [];
state.prayers = state.prayers || [];
state.walk = state.walk || { days: {} };

async function loadGospel() {
  if (!v38.gospel) v38.gospel = await tsk.gospel();
  return v38.gospel;
}

// ===================================================================== gentle progress (no pressure)
function walkedOn(k) {
  return !!(state.walk.days[k] || (state.readlog && state.readlog.days[k]));
}
/** Days with God's Word: this week, in a row (today or yesterday counts as the start), and in all. */
function weekSummary() {
  const d = new Date();
  let days = 0;
  for (let i = 0; i < 7; i++) {
    if (walkedOn(dkey(d))) days += 1;
    d.setDate(d.getDate() - 1);
  }
  const s = new Date();
  if (!walkedOn(dkey(s))) s.setDate(s.getDate() - 1); // today is not over yet
  let streak = 0;
  while (walkedOn(dkey(s))) {
    streak += 1;
    s.setDate(s.getDate() - 1);
  }
  const all = new Set([...Object.keys(state.walk.days), ...Object.keys((state.readlog && state.readlog.days) || {})]).size;
  return { days, streak, all };
}
const inviteFor = (k) => INVITES[[...k].reduce((a, c) => a + c.charCodeAt(0), 0) % INVITES.length];
/** The verse of the day: the same passage on the same date every year (data/votd.json, 366 passages); the
 *  invitations above are the fallback. Returns {ref, text, s, e}. */
async function verseOfTheDay(k) {
  const list = await tsk.votd().catch(() => []);
  if (!list.length) {
    const [ref, text] = inviteFor(k);
    return { ref, text };
  }
  const [y, m, d] = k.split('-').map(Number);
  const leap = new Date(2000, m - 1, d); // a leap year, so 29 February has its own day
  const n = Math.round((leap - new Date(2000, 0, 1)) / 86400000);
  const { s, e } = list[n % list.length];
  const p = await tsk.passage(s, e, dataTr());
  return { ref: p.label, text: p.verses.map((v) => v.text).join(' '), s, e };
}
// a quiet word when the walk reaches a milestone
const MILESTONES = { 7: 'a week in the Word', 14: 'two weeks in the Word', 30: 'a month in the Word', 60: 'two months in the Word',
  100: 'a hundred days in the Word', 180: 'half a year in the Word', 365: 'a whole year in the Word' };

// ===================================================================== Today
async function openToday() {
  const today = todayStr();
  const w = weekSummary();
  const { ref, text, s: vs, e: ve } = await verseOfTheDay(today);
  const dueList = Object.entries(state.memory || {}).filter(([, m]) => m.due <= today).map(([id]) => Number(id)).sort((a, b) => a - b);
  const due = dueList.length;
  const first = due ? await memPassage(dueList[0]).catch(() => null) : null;
  const open = state.prayers.filter((p) => !p.answered).length;
  const hr = new Date().getHours();
  const hello = hr < 12 ? 'Good morning' : hr < 18 ? 'Good afternoon' : 'Good evening';
  const allPlans = typeof planStatus === 'function' ? [state.plan, ...(state.plans || [])].filter(Boolean).map((p) => planStatus(p)).filter(Boolean) : [];
  const planLine = (s) => (s.finished ? `${esc(s.def.name)}: finished — well done`
    : s.next < 0 ? `${esc(s.def.name)}: all caught up`
    : `${s.next === s.today ? 'Today' : 'Next'}, Day ${s.next + 1}: ${esc(planLabel(s.days[s.next]))}${s.missed.length ? ` · ${s.missed.length} to catch up` : ''}`);
  const name = state.settings.name;
  const bk = state.books[(state.cur.book || 1) - 1];
  openModal(`<div class="kicker">${esc(longDate(today))}</div>
    <h2 class="m-title">${hello}${name ? `, ${esc(name)}` : ''}</h2>
    <div class="hm-grid">
      ${bk ? `<button class="hm-wide" data-td4="open"><svg class="hm-i" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 5.5C6 4 9 4 12 6c3-2 6-2 9-.5V19c-3-1.5-6-1.5-9 .5-3-2-6-2-9-.5z"/><path d="M12 6v13.5"/></svg><b>Continue reading</b><span>${esc(bk.name)} ${state.cur.ch}</span></button>` : ''}
      <button data-td="plan"><svg class="hm-i" viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="5" width="16" height="15" rx="2"/><path d="M8 3v4M16 3v4M4 10h16M8.5 14.5l2 2 4-4"/></svg><b>Reading plan${allPlans.length > 1 ? 's' : ''}</b><span>${allPlans.length ? allPlans.map((s) => (s.finished ? 'Finished' : s.next < 0 ? 'All caught up' : `Day ${s.next + 1}${s.missed.length ? ` · ${s.missed.length} behind` : ''}`)).join(' · ') : 'Choose a plan'}</span></button>
      <button data-td="search"><svg class="hm-i" viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5"/><path d="M15.5 15.5L21 21"/></svg><b>Search</b><span>Words, or go to a verse</span></button>
      <button data-td="study"><svg class="hm-i" viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5"/><path d="M15.5 15.5L21 21M8.5 9a2 2 0 1 1 2.5 1.9V12M10.5 14.2v.1"/></svg><b>Study a verse</b><span>Related verses and words</span></button>
      <button data-td="compare"><svg class="hm-i" viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="4" width="8" height="16" rx="1.5"/><rect x="13" y="4" width="8" height="16" rx="1.5"/><path d="M5.5 8h3M5.5 11h3M15.5 8h3M15.5 11h3"/></svg><b>Compare</b><span>Passages side by side</span></button>
      ${FEATURES.prayer === false ? '' : `<button data-td="prayers"><svg class="hm-i" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 21s-7-4.5-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 11c0 5.5-7 10-7 10z"/></svg><b>Prayer list</b><span>${open ? `${open} request${open === 1 ? '' : 's'}` : 'What you pray for'}</span></button>`}
      <button data-td="memory"><svg class="hm-i" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z"/></svg><b>Memory verses</b><span>${due ? `${due} to practise` : `${Object.keys(state.memory || {}).length} saved`}</span></button>
      <button data-td="daily"><svg class="hm-i" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2.5M12 19.5V22M2 12h2.5M19.5 12H22M4.9 4.9l1.8 1.8M17.3 17.3l1.8 1.8M4.9 19.1l1.8-1.8M17.3 6.7l1.8-1.8"/></svg><b>Devotional</b><span>Morning and Evening</span></button>
      <button data-td="gospel"><svg class="hm-i" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v18M6 8.5h12"/></svg><b>The Gospel</b><span>To read or share</span></button>
      <button data-td="tour" class="hm-wide hm-tour"><svg class="hm-i" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M10 8.5v7l6-3.5z"/></svg><b>Take the full tour</b><span>New here, or not sure what the app can do? Tap through it at your own pace · needs the internet the first time</span></button>
    </div>
    <blockquote class="td-invite">“${esc(text)}” ${vs ? `<button class="td-vgo" data-td5="${vs}" data-e="${ve}">${esc(ref)} ›</button>` : `<span>${esc(ref)}</span>`}</blockquote>
    ${first ? `<div class="td-mem"><div class="td-mem-k">Memory verse for today${due > 1 ? ` · ${due} due` : ''}</div>
      <div class="td-mem-v"><b>${esc(first.label)}</b> ${esc(first.text.length > 160 ? `${first.text.slice(0, 160).replace(/\s+\S*$/, '')}…` : first.text)}</div>
      <button data-td3="practise">Practise now ›</button></div>` : ''}
    ${backupLine()}
    <div class="td-quiet" title="Days with God's Word: a chapter read">
      <span>This week: ${w.days} day${w.days === 1 ? '' : 's'} in the Word</span>
      <span>${w.streak} day${w.streak === 1 ? '' : 's'} in a row${MILESTONES[w.streak] ? ` — ${MILESTONES[w.streak]}` : ''}</span>
      <span>${w.all} day${w.all === 1 ? '' : 's'} in all</span>
    </div>`, 'm-today');
  if (typeof paintTourTile === 'function') paintTourTile();
}

// 1.7.34: on Home, when the notes live only in this browser — when they were last backed up, and a button to do it
function backupLine() {
  if (!tsk.web || tsk.desktop || typeof marksCount !== 'function' || marksCount() < 1) return '';
  const last = state.settings.lastBackup;
  const days = last ? Math.floor((Date.now() - Date.parse(last)) / 864e5) : null;
  const when = days == null ? 'never' : days < 1 ? 'today' : days === 1 ? 'yesterday' : days < 14 ? `${days} days ago` : days < 60 ? `${Math.round(days / 7)} weeks ago` : `${Math.round(days / 30)} months ago`;
  const due = days == null || days >= 30;
  const safari = typeof isIOS === 'function' && isIOS() && typeof isInstalled === 'function' && !isInstalled();
  return `<div class="td-backup${due ? ' due' : ''}"><div><b>Your notes are kept only on this device.</b> Last backup: ${when}.${safari ? ' Add the app to your Home Screen too, so Safari does not clear them.' : ''}</div>
    <div class="td-bk-btns"><button data-tdb="backup">Back up now</button>${safari ? '<button data-tdb="home">Add to Home Screen</button>' : ''}</div></div>`;
}

function planLabel(list) {
  return planText(list, bookName); // study.js: whole chapters, or verses for part of one
}

function sheetPage(title, inner) {
  return `<!doctype html><html><head><meta charset="utf-8"><title>${esc(title)}</title><style>
    body{font:12.5pt/1.55 Georgia,'Times New Roman',serif;color:#1d2433;max-width:7in;margin:0.4in auto;padding:0 0.3in}
    h1{font-size:22pt;color:#1f3a6b;margin:0 0 4pt}h2{font-size:14pt;color:#1f3a6b;margin:16pt 0 4pt;font-family:'Segoe UI',Arial,sans-serif}
    .k{font:9pt 'Segoe UI',Arial,sans-serif;letter-spacing:.08em;text-transform:uppercase;color:#8a6414}
    blockquote{margin:6pt 0 10pt;padding:6pt 12pt;border-left:3pt solid #b8892b;background:#f7f3ea}
    blockquote cite{display:block;font:9.5pt 'Segoe UI',Arial,sans-serif;color:#5b6476;margin-top:3pt;font-style:normal}
    sup{font-size:7pt;color:#8a6414;margin-right:1pt}ol,ul{margin:4pt 0 8pt 18pt;padding:0}li{margin:2pt 0}
    .f{margin-top:22pt;font:8.5pt 'Segoe UI',Arial,sans-serif;color:#8a8f99}
    @media print{body{margin:0 auto}}</style></head><body>${inner}<div class="f">Scripture from the King James Version. Made with Rightly Dividing.</div></body></html>`;
}

// ===================================================================== the gospel
async function openGospel() {
  const g = await loadGospel();
  // Word for word from the tract "A Heavenly Home" (see tools/build_gospel.py): nothing here is reworded.
  openModal(`<div class="gs-top"><h2 class="m-title gs-title">${esc(g.title)}</h2><button class="gs-share" data-gs="share" title="Send a link to this page; anyone can open it, no app needed">Share</button></div>
    ${g.meaning ? `<p class="gs-meaning">${esc(g.meaning)}</p>` : ''}
    <h3 class="gs-name">${esc(g.name)}</h3>
    <p class="gs-intro">${esc(g.intro)}</p>
    ${g.sections.map((s) => `<section class="gs-sec"><h3>${esc(s.head)}</h3>
      <blockquote class="gs-verse"><span class="gs-q">${esc(s.quote)}</span> <button class="gs-ref" data-dvgo="${s.s}" title="Open in the Bible">${esc(s.ref)}</button></blockquote>
      ${s.p.map((t) => `<p class="gs-p">${esc(t)}</p>`).join('')}</section>`).join('')}
    ${g.closing ? `<p class="gs-close">${esc(g.closing)}</p>` : ''}
    <a class="gs-film" href="${esc(g.film.url)}" target="_blank" rel="noopener">
      <span class="gs-play" aria-hidden="true"><svg viewBox="0 0 24 24" width="22" height="22"><path d="M8 5.5v13l10.5-6.5z" fill="currentColor"/></svg></span>
      <span class="gs-film-t"><b>Watch ${esc(g.film.title)}</b><small>${esc(g.film.by)} · YouTube · needs internet</small></span>
      <span class="gs-film-go" aria-hidden="true">&#8250;</span></a>`, 'm-gospel');
}

// 1.7.20: share The Gospel as a link to its page on the website (gospel.html, made by tools/make_gospel_page.py)
const GOSPEL_URL = 'https://cmundell.github.io/rightly-dividing-fmnrj8/gospel.html';
async function shareGospel() {
  if (navigator.share) {
    try { await navigator.share({ title: 'The Gospel', url: GOSPEL_URL }); return; } catch (err) { if (err && err.name === 'AbortError') return; } // else copy the link
  }
  try { await navigator.clipboard.writeText(GOSPEL_URL); toast('Link copied — paste it into a message or email'); } catch { prompt('Copy this link:', GOSPEL_URL); }
}

// ===================================================================== prayer list (Notes › Prayer)
let prTab = 'praying'; // 1.7.34: two tabs, Praying and Answered
function renderPrayers() {
  const open = state.prayers.filter((p) => !p.answered);
  const answered = state.prayers.filter((p) => p.answered).sort((a, b) => b.answered.localeCompare(a.answered));
  const byCat = PRAYER_CATS.map((c) => [c, open.filter((p) => p.cat === c)]).filter(([, l]) => l.length);
  const tagged = Object.entries(state.tags || {}).filter(([, t]) => (t || []).includes('prayer')).map(([id]) => Number(id));
  const item = (p) => `<div class="pr-item" data-pr="${p.id}"><div class="pr-t">${esc(p.text)}</div>
      <div class="pr-meta">since ${esc(shortDate(p.added))}${p.lastPrayed ? ` · prayed ${esc(shortDate(p.lastPrayed))}` : ''}</div>
      <div class="pr-btns"><button data-pra="answer">Answered</button><button class="del" data-pra="rm" title="Remove">&times;</button></div></div>`;
  const prayingHtml = `${byCat.length ? byCat.map(([c, l]) => `<div class="section-title">${esc(c)}</div>${l.map(item).join('')}`).join('') : '<div class="empty">“Be careful for nothing; but in every thing by prayer and supplication with thanksgiving let your requests be made known unto God.” <br><span class="hint">Philippians 4:6</span><br><br>Add the people and needs you are praying for. When God answers, mark it answered and write how — it becomes a record of His faithfulness.</div>'}
    ${tagged.length ? `<div class="section-title">Prayer journal notes on verses</div><div class="pr-tagged">${tagged.map((id) => `<span class="ref nref" data-s="${id}" data-e="${id}" data-tagged="${id}">…</span>`).join('')}</div>` : ''}`;
  const answeredHtml = `${answered.length ? `<div class="pr-ans">${answered.map((p) => `<div class="pr-item ans" data-pr="${p.id}"><div class="pr-t">${esc(p.text)}</div>
        <div class="pr-meta"><span class="answered-badge">Answered</span> ${esc(shortDate(p.answered))}${p.answer ? ` — ${esc(p.answer)}` : ''}</div>
        <div class="pr-btns"><button data-pra="reopen" title="Move back to the list">Keep praying</button><button class="del" data-pra="rm" title="Remove">&times;</button></div></div>`).join('')}</div>` : '<div class="empty">No answered prayers yet. When God answers, tap Answered on the request and write how — it becomes a record of His faithfulness.</div>'}`;
  $('#pane-marks').innerHTML = `${marksSwitch()}
    <form class="pr-add" data-pr-form><input id="prText" placeholder="What are you praying for?" aria-label="Prayer request" />
      <select id="prCat" aria-label="Category">${PRAYER_CATS.map((c) => `<option>${esc(c)}</option>`).join('')}</select><button class="primary-btn">Add</button></form>
    <div class="pr-tabs"><button class="pr-tab${prTab === 'praying' ? ' on' : ''}" data-prtab="praying">Praying (${open.length})</button><button class="pr-tab${prTab === 'answered' ? ' on' : ''}" data-prtab="answered">Answered (${answered.length})</button></div>
    ${prTab === 'answered' ? answeredHtml : prayingHtml}`;
  if (tagged.length) {
    tsk.versesByIds(tagged).then((vs) => vs.forEach((v) => {
      const el = $(`#pane-marks [data-tagged="${v.id}"]`);
      if (el) el.textContent = v.label;
    }));
  }
}

function answerPrayer(id) {
  const el = $(`#pane-marks [data-pr="${id}"]`);
  if (!el || $('.pr-answer', el)) return;
  el.insertAdjacentHTML('beforeend', `<form class="pr-answer" data-pr-ans="${id}"><input placeholder="How did God answer? (optional)" aria-label="How God answered" /><button class="primary-btn">Save</button></form>`);
  $('.pr-answer input', el).focus();
}

// ===================================================================== journal (Notes › Journal)
function renderJournal() {
  const q = v38.journalQ.toLowerCase();
  const text = (e) => [e.read, e.prayer, e.text, ...Object.values(e.answers || {})].join(' ').toLowerCase();
  const list = state.journal.slice().sort((a, b) => (b.date + (b.time || '')).localeCompare(a.date + (a.time || ''))).filter((e) => !q || text(e).includes(q));
  const months = [];
  for (const e of list) {
    const m = e.date.slice(0, 7);
    if (!months.length || months[months.length - 1][0] !== m) months.push([m, []]);
    months[months.length - 1][1].push(e);
  }
  const label = { god: 'About God', respond: 'To obey, trust, turn from or follow', apply: 'Living it today' };
  $('#pane-marks').innerHTML = `${marksSwitch()}
    <div class="jr-bar"><input id="jrSearch" type="search" placeholder="Search your journal" value="${esc(v38.journalQ)}" aria-label="Search your journal" />
      <button class="primary-btn" data-jr="new">New entry</button></div>
    ${state.journal.length ? '' : '<div class="empty">Write down what God is teaching you: what you read, what it showed you, and what you prayed. Saved study worksheets appear here too.</div>'}
    ${months.map(([m, es]) => `<div class="section-title">${new Date(`${m}-01T00:00:00`).toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}</div>
      ${es.map((e) => `<div class="jr-entry" data-jr-id="${e.id}"><div class="jr-top"><b>${esc(longDate(e.date))}</b>${e.read ? ` · <span class="ref" data-jr-read="${e.id}">${esc(e.read)}</span>` : ''}<button class="del" data-jr="rm" title="Delete this entry">&times;</button></div>
        ${Object.entries(e.answers || {}).map(([k, v]) => `<div class="jr-a"><i>${esc(label[k] || k)}</i>${esc(v)}</div>`).join('')}
        ${e.text ? `<div class="jr-a">${esc(e.text)}</div>` : ''}${e.prayer ? `<div class="jr-a"><i>Prayer</i>${esc(e.prayer)}</div>` : ''}
        ${e.carry ? `<div class="jr-a"><i>Verse to carry</i><span class="ref nref" data-s="${e.carry}" data-e="${e.carry}" data-jr-carry="${e.carry}">…</span></div>` : ''}</div>`).join('')}`).join('')}
    ${!list.length && state.journal.length ? '<div class="empty">No entries match.</div>' : ''}`;
  const carries = [...new Set(list.map((e) => e.carry).filter(Boolean))];
  if (carries.length) tsk.versesByIds(carries).then((vs) => vs.forEach((v) => $$(`#pane-marks [data-jr-carry="${v.id}"]`).forEach((el) => (el.textContent = `${v.label} — “${v.text.length > 80 ? `${v.text.slice(0, 80)}…` : v.text}”`))));
}

function newJournalEntry() {
  if ($('#pane-marks .jr-new')) return;
  $('#pane-marks .jr-bar').insertAdjacentHTML('afterend', `<form class="jr-new" data-jr-form><textarea rows="5" placeholder="What is God teaching you?" aria-label="Journal entry"></textarea><div class="plan-foot"><button type="button" data-jr="cancel">Cancel</button><button class="primary-btn">Save</button></div></form>`);
  $('#pane-marks .jr-new textarea').focus();
}

// Notes tab: Prayer and Journal views beside Notes, Lessons and Memory
{
  // (the Prayer and Journal buttons are in marksSwitch, study.js)
  const prevRender = window.renderMarks;
  const draw = async function () {
    if (v32.marksView === 'prayer') return renderPrayers();
    if (v32.marksView === 'journal') return renderJournal();
    return prevRender();
  };
  // Several changes in one go (six verses highlighted at once) ask for six redraws; one is drawn, after the last ask.
  let pending = null;
  window.renderMarks = function () {
    if (!pending) pending = new Promise((resolve) => setTimeout(() => { pending = null; resolve(draw()); }, 0));
    return pending;
  };
}
function showMarksView(view) {
  closeModal();
  v32.marksView = view;
  switchTab('marks');
  renderMarks();
}

// ===================================================================== memory practice: more ways
{
  const origPractice = window.showPracticeCard;
  const prevPractice = async function () {
    await origPractice();
    const p = v33.practice;
    const b = $('#modal .mem-btns');
    if (p && b && (p.stage === 'ref' || p.stage === 'hint')) {
      b.insertAdjacentHTML('afterbegin', '<button data-memx="blanks">Fill in the blanks</button><button data-memx="type">Type it out</button>');
    }
  };
  window.showPracticeCard = async function () {
    const p = v33.practice;
    if (!p || p.i >= p.queue.length || !['blanks', 'type', 'typed'].includes(p.stage)) return prevPractice();
    const id = p.queue[p.i];
    const v = await memPassage(id);
    let inner = '';
    if (p.stage === 'blanks') {
      let k = 0;
      inner = `<div class="mem-text mem-blanks">${v.text.replace(WORD_RE, (w) => ((k++ % 3 === 1) ? `<button class="mb" data-w="${esc(w)}" title="Click to see the word">${'_'.repeat(Math.max(2, w.length))}</button>` : esc(w)))}</div>
        <div class="hint">Say the verse, filling in each blank. Click a blank to check it.</div>`;
    } else if (p.stage === 'type') {
      inner = `<textarea class="mem-type" rows="4" placeholder="Type the verse from memory" aria-label="Type the verse"></textarea>`;
    } else {
      const want = v.text.match(WORD_RE) || [];
      const got = (p.typed || '').match(WORD_RE) || [];
      const res = diffWords(want, got);
      const pct = want.length ? Math.round((res.filter((r) => r.ok).length / want.length) * 100) : 0;
      inner = `<div class="mem-text mem-check">${res.map((r) => (r.ok ? esc(r.w) : `<mark title="${r.typed ? `You typed “${esc(r.typed)}”` : 'Missed'}">${esc(r.w)}</mark>`)).join(' ')}</div>
        <div class="hint">${pct === 100 ? 'Every word right.' : `${pct}% of the words right. Highlighted words were missed or different.`} (Punctuation and capitals don't count.)</div>`;
    }
    const btns = p.stage === 'typed'
      ? '<button data-act="memMiss">Not yet</button><button class="primary-btn" data-act="memGot">I knew it</button>'
      : p.stage === 'type' ? '<button data-act="memReveal">Show the verse</button><button class="primary-btn" data-memx="check">Check</button>'
        : '<button class="primary-btn" data-act="memReveal">Show the verse</button>';
    openModal(`<div class="kicker">Memory verse ${p.i + 1} of ${p.queue.length}</div><h2 class="m-title">${esc(v.label)}</h2>
      <div class="mem-body">${inner}</div><div class="mem-btns">${btns}</div>`, 'm-mem');
    const ta = $('#modal .mem-type');
    if (ta) ta.focus();
  };
}
/** word-by-word comparison (ignores case and punctuation) */
function diffWords(want, got) {
  const n = want.length, m = got.length;
  const L = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0));
  const eq = (a, b) => a.toLowerCase() === b.toLowerCase();
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) L[i][j] = eq(want[i], got[j]) ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
  const out = [];
  let i = 0, j = 0;
  while (i < n) {
    if (j < m && eq(want[i], got[j])) {
      out.push({ w: want[i], ok: true });
      i++;
      j++;
    } else if (j < m && L[i][j + 1] > L[i + 1][j]) j++;
    else {
      out.push({ w: want[i], ok: false, typed: j < m && L[i + 1][j + 1] === L[i][j] ? got[j] : '' });
      if (j < m && L[i + 1][j + 1] === L[i][j]) j++;
      i++;
    }
  }
  return out;
}

// ===================================================================== tour, quick start, commands
{
  const i = TOUR.findIndex((t) => t.el === '#btnTimeline');
  TOUR.splice(i >= 0 ? i : TOUR.length - 1, 0, { el: '#btnToday', title: 'Today', text: 'Start here each day: open your Bible where you left off, today\'s devotional, your prayer list, memory verses, reading plan, journal and The Gospel.' });
  COMMANDS.unshift(
    ['Today', 'devotional prayer memory plan', () => openToday()],
    ['Prayer list', 'requests answered', () => showMarksView('prayer')],
    ['Journal', 'diary entries', () => showMarksView('journal')],
    ['The Gospel — how to be saved', 'salvation saved romans road share', () => openGospel()],
  );
}

// ===================================================================== events
function wireV38() {
  $('#btnDaily').insertAdjacentHTML('beforebegin', '<button id="btnToday" class="icon text" title="Home: reading plan, search, study, prayer list, memory verses and more (Ctrl+Shift+W)">Home</button>');
  $('#btnToday').addEventListener('click', () => openToday());
  const modal = $('#modal');
  modal.addEventListener('click', async (e) => {
    const t = e.target;
    const tdb = t.closest('[data-tdb]');
    if (tdb) {
      if (tdb.dataset.tdb === 'home') return openHomeScreenHelp();
      return tsk.backup().then(() => {
        state.settings.lastBackup = new Date().toISOString();
        saveUser(['settings']);
        toast('Saved. Keep the file somewhere safe.');
        openToday();
      }).catch(() => {});
    }
    const td = t.closest('[data-td]');
    if (td) {
      const k = td.dataset.td;
      if (k === 'prayers') return showMarksView('prayer');
      if (k === 'journal') return showMarksView('journal');
      if (k === 'memory') return showMarksView('memory');
      if (k === 'plan') return openPlan();
      if (k === 'daily') return openDaily(0, null);
      if (k === 'gospel') return openGospel();
      if (k === 'tour') return openFullTour();
      if (k === 'compare') return openCompare();
      if (k === 'search') { // 1.7.33: the Home tiles
        closeModal();
        if (isPhone()) { setView('read'); document.body.classList.add('m-search'); }
        return $('#searchInput').focus();
      }
      if (k === 'study') {
        closeModal();
        if (isPhone()) setView('study');
        return switchTab('refs');
      }
    }
    if (t.closest('[data-td3="practise"]')) return startPractice(false);
    const vg = t.closest('[data-td5]');
    if (vg) {
      closeModal();
      if (typeof setView === 'function' && typeof isPhone === 'function' && isPhone()) setView('read');
      return go({ id: Number(vg.dataset.td5), endId: Number(vg.dataset.e) });
    }
    const wk = t.closest('[data-wk]');
    if (wk) {
      const k = wk.dataset.wk;
      if (k === 'close') return closeModal();
      if (k === 'practice') return startPractice(false);
    }
    // gospel
    const gs = t.closest('[data-gs]');
    if (gs && gs.dataset.gs === 'share') { shareGospel(); return; }
    // memory practice extras
    const mx = t.closest('[data-memx]');
    if (mx && v33.practice) {
      const p = v33.practice;
      if (mx.dataset.memx === 'check') {
        p.typed = ($('#modal .mem-type') || {}).value || '';
        p.stage = 'typed';
      } else p.stage = mx.dataset.memx;
      return showPracticeCard();
    }
    const mb = t.closest('.mb');
    if (mb) {
      mb.textContent = mb.dataset.w;
      mb.classList.add('shown');
    }
  });
  modal.addEventListener('keydown', (e) => {
    const ta = e.target.closest && e.target.closest('.mem-type');
    if (ta && e.key === 'Enter' && (e.ctrlKey || !e.shiftKey)) {
      e.preventDefault();
      v33.practice.typed = ta.value;
      v33.practice.stage = 'typed';
      showPracticeCard();
    }
  });
  // Notes tab: prayer list and journal
  const pm = $('#pane-marks');
  pm.addEventListener('submit', (e) => {
    if (e.target.closest('[data-pr-form]')) {
      e.preventDefault();
      const text = $('#prText').value.trim();
      if (!text) return;
      state.prayers.push({ id: newId(), text, cat: $('#prCat').value, added: todayStr(), answered: null });
      saveUser(['prayers']);
      return renderPrayers();
    }
    const ans = e.target.closest('[data-pr-ans]');
    if (ans) {
      e.preventDefault();
      const p = state.prayers.find((x) => x.id === ans.dataset.prAns);
      if (p) {
        p.answered = todayStr();
        p.answer = $('input', ans).value.trim();
        saveUser(['prayers']);
        toast('Praise the Lord!');
      }
      return renderPrayers();
    }
    const jf = e.target.closest('[data-jr-form]');
    if (jf) {
      e.preventDefault();
      const text = $('textarea', jf).value.trim();
      if (text) {
        state.journal.push({ id: newId(), date: todayStr(), time: new Date().toTimeString().slice(0, 5), text, answers: {} });
        saveUser(['journal']);
      }
      return renderJournal();
    }
  });
  pm.addEventListener('click', (e) => {
    const prt = e.target.closest('[data-prtab]');
    if (prt) { prTab = prt.dataset.prtab; return renderPrayers(); }
    const pra = e.target.closest('[data-pra]');
    if (pra) {
      e.stopPropagation();
      const id = pra.closest('[data-pr]').dataset.pr;
      const p = state.prayers.find((x) => x.id === id);
      if (!p) return;
      if (pra.dataset.pra === 'answer') return answerPrayer(id);
      if (pra.dataset.pra === 'reopen') {
        p.answered = null;
        p.answer = '';
      }
      if (pra.dataset.pra === 'rm') {
        state.prayers = state.prayers.filter((x) => x.id !== id);
      }
      saveUser(['prayers']);
      return renderPrayers();
    }
    const jr = e.target.closest('[data-jr]');
    if (jr) {
      e.stopPropagation();
      const k = jr.dataset.jr;
      if (k === 'new') return newJournalEntry();
      if (k === 'cancel') return renderJournal();
      if (k === 'rm') {
        const id = jr.closest('[data-jr-id]').dataset.jrId;
        const el = jr.closest('.jr-entry');
        if (!el.classList.contains('confirm')) {
          el.classList.add('confirm');
          jr.textContent = 'Delete?';
          return;
        }
        state.journal = state.journal.filter((x) => x.id !== id);
        saveUser(['journal']);
        return renderJournal();
      }
    }
    const rd = e.target.closest('[data-jr-read]');
    if (rd) {
      const en = state.journal.find((x) => x.id === rd.dataset.jrRead);
      if (en && en.chapters && en.chapters[0]) go({ book: en.chapters[0][0], ch: en.chapters[0][1], vs: 1 });
      return;
    }
  });
  pm.addEventListener('input', (e) => {
    if (e.target.id !== 'jrSearch') return;
    v38.journalQ = e.target.value;
    clearTimeout(v38.jrTimer);
    v38.jrTimer = setTimeout(() => {
      renderJournal();
      const s = $('#jrSearch');
      s.focus();
      s.setSelectionRange(s.value.length, s.value.length);
    }, 250);
  });
  tsk.onMenu((cmd) => {
    if (cmd === 'walk') openToday();
    else if (cmd === 'prayers') showMarksView('prayer');
    else if (cmd === 'journal') showMarksView('journal');
    else if (cmd === 'gospel') openGospel();
  });
}

wireV38();

// =====================================================================================================
// from v39.js
// =====================================================================================================
/* v3.9: Study methods (guided worksheets that teach how to study a passage, using the app's own study data). */
/* global tsk, state, $, $$, esc, go, toast, saveUser, openModal, closeModal, todayStr, newId, v32, v38, switchTab,
   renderMarks, toggleMemory, COMMANDS, TOUR, openQuickStart, showMarksView, sheetPage, bookName */

const v39 = { study: null };

// ===================================================================== study methods
const METHODS = {
  oia: {
    name: 'Observe, Interpret, Apply',
    blurb: 'The foundation of all Bible study: see what the passage says, understand what it means, then live it.',
    how: ['Read the passage slowly, more than once.', 'Observe before you explain: write down only what the text says.', 'Interpret by letting Scripture explain Scripture — the cross-references are a good start.', 'Apply it personally and specifically.'],
    fields: [
      ['Observe', 'What does it say? Who, what, when, where, why, how? Note repeated words, commands, promises, contrasts and connecting words (therefore, but, for).'],
      ['Interpret', 'What does it mean? What did it mean to those who first heard it? What do other passages say about this?'],
      ['Apply', 'How should I live? Is there a sin to confess, a command to obey, a promise to trust, an example to follow?'],
    ],
    aids: ['repeated', 'xrefs'],
  },
  soap: {
    name: 'SOAP',
    blurb: 'A simple daily method: Scripture, Observation, Application, Prayer.',
    how: ['Write out the verse that stands out to you.', 'Observe what it says.', 'Apply it to your life today.', 'Pray it back to God.'],
    fields: [
      ['Scripture', 'Write out the verse that stood out to you.'],
      ['Observation', 'What do you notice? What does it teach about God, about people, about life?'],
      ['Application', 'What will you do about it today?'],
      ['Prayer', 'Pray the verse back to God in your own words.'],
    ],
    aids: ['xrefs'],
  },
  word: {
    name: 'Word study',
    blurb: 'Dig into one key word: what it meant in Hebrew or Greek, and how the Bible uses it elsewhere.',
    how: ['Choose a key word in the verse.', 'Look at its meaning in the original language.', 'Read other verses that use the same word.', 'Ask what the word adds to this passage.'],
    fields: [
      ['The word and its meaning', 'The English word, the Hebrew or Greek word, and what it means.'],
      ['How the Bible uses it', 'What do the other verses that use this word show?'],
      ['What it adds here', 'How does this meaning help you understand the passage?'],
      ['Apply', 'How does this change what you believe or do?'],
    ],
    aids: ['words'],
  },
  character: {
    name: 'Character study',
    blurb: 'Learn from a person in the Bible: their life, their faith, their failures and their God.',
    how: ['Choose a person.', 'Read the main passages about them.', 'Notice how they responded to God.', 'Learn from both their faith and their failures.'],
    fields: [
      ['Background', 'Family, times, where they lived, what they did.'],
      ['Faith and strengths', 'Where did they trust and obey God?'],
      ['Failures and warnings', 'Where did they fall, and what were the results?'],
      ['God in their story', 'What does their life show about God?'],
      ['Lessons for me', 'What do you want to imitate, and what to avoid?'],
    ],
    aids: ['people'],
  },
  topic: {
    name: 'Topical study',
    blurb: 'Gather what the whole Bible says about one subject, using Nave\'s Topical Bible.',
    how: ['Choose a topic.', 'Read the verses listed for it.', 'Group what they teach.', 'Sum it up in one sentence, then apply it.'],
    fields: [
      ['What the Bible says', 'Write down what the verses teach, grouping similar ones together.'],
      ['Summary', 'Sum up the Bible\'s teaching on this topic in a sentence or two.'],
      ['Apply', 'How should this shape your life?'],
    ],
    aids: ['topics'],
  },
  versemap: {
    name: 'Verse mapping',
    blurb: 'Take one verse apart phrase by phrase, look at its key words and cross-references, then put it back together.',
    how: ['Write out the verse.', 'Break it into phrases.', 'Look up key words and cross-references.', 'Write the verse\'s meaning in your own words.'],
    fields: [
      ['Phrase by phrase', 'What does each phrase say?'],
      ['Key words', 'Which words matter most, and what do they mean?'],
      ['Cross-references', 'What do related verses add?'],
      ['In my own words', 'Write what the verse means.'],
      ['Apply', 'How will you live this verse?'],
    ],
    aids: ['phrases', 'words', 'xrefs'],
  },
  overview: {
    name: 'Book overview',
    blurb: 'See a whole book at once: its setting, theme, people, places and how it points to Christ.',
    how: ['Read the book through (or skim the chapter headings).', 'Note who wrote it, to whom and when.', 'Find its theme and key verse.', 'Sketch a simple outline.'],
    fields: [
      ['Setting', 'Who wrote it, to whom, when and why?'],
      ['Theme and key verse', 'What is the book about? Which verse sums it up?'],
      ['Outline', 'Divide the book into its main sections (by chapters).'],
      ['Key people and places', 'Who and where does the book centre on?'],
      ['Christ in this book', 'How does it point to Jesus?'],
      ['Apply', 'What does this book call you to?'],
    ],
    aids: ['book'],
  },
};
const METHOD_ORDER = ['oia', 'soap', 'word', 'character', 'topic', 'versemap', 'overview'];

async function resolvePassage(q) {
  const r = state.parse(String(q || '').trim());
  if (!r) return null;
  const s = await tsk.verseId(r.book, r.ch, r.vs || 1);
  let e = s;
  if (r.vsEnd) e = await tsk.verseId(r.book, r.ch, r.vsEnd);
  else if (!r.vs) {
    const c = await tsk.chapter(r.book, r.ch);
    e = c.verses[c.verses.length - 1].id;
  }
  return { s, e, book: r.book, ch: r.ch };
}

function openStudyChooser(ctx = {}) {
  openModal(`<div class="kicker">Study methods</div><h2 class="m-title">How would you like to study?</h2>
    <p class="hint">Each method is a guided worksheet. The app fills in study aids — cross-references, Hebrew and Greek words, people, topics — so you can concentrate on the text. Your worksheet is saved in Notes › Journal.</p>
    <div class="sm-list">${METHOD_ORDER.map((k) => `<button class="sm-opt" data-sm="${k}"><b>${esc(METHODS[k].name)}</b><span>${esc(METHODS[k].blurb)}</span></button>`).join('')}</div>`, 'm-study-pick');
  v39.pickCtx = ctx;
}

/** Open a worksheet. ctx: { ref, s, e, from: { path, step } } */
async function openStudy(method, ctx = {}) {
  const m = METHODS[method];
  let { s, e } = ctx;
  if (!s) {
    const id = state.cur.sel || (await tsk.verseId(state.cur.book, state.cur.ch, 1));
    s = id;
    e = method === 'oia' || method === 'overview' ? null : id;
    if (!e) {
      const c = await tsk.chapter(state.cur.book, state.cur.ch);
      e = method === 'overview' ? id : c.verses[c.verses.length - 1].id;
      if (method === 'oia' && state.cur.sel) e = state.cur.sel;
    }
  }
  const pas = await tsk.passage(s, e);
  v39.study = { method, s, e, label: pas.label, answers: {}, from: ctx.from || null, pick: null };
  renderStudy(pas);
}

async function renderStudy(pas) {
  const st = v39.study;
  const m = METHODS[st.method];
  pas = pas || (await tsk.passage(st.s, st.e));
  const loc = pas.start || (await tsk.locate(st.s));
  const bookId = loc && loc.book;
  const text = pas.verses.map((v) => `<span data-id="${v.id}"><sup>${v.vs}</sup>${esc(v.text)} </span>`).join('');
  openModal(`<div class="kicker">Study method · ${esc(m.name)}${st.from ? ` · ${esc(st.from.title)}` : ''}</div>
    <div class="sm-head"><h2 class="m-title">${st.method === 'overview' ? esc(bookName(bookId)) : esc(pas.label)}</h2>
      <form class="sm-ref" data-sm-form="ref"><input value="${esc(st.method === 'overview' ? bookName(bookId) : pas.label)}" aria-label="Passage to study" placeholder="${st.method === 'overview' ? 'A book, e.g. Ruth' : 'e.g. John 15:1-11'}" /><button>Change</button></form></div>
    <details class="sm-how"><summary>How this method works</summary><ol>${m.how.map((x) => `<li>${esc(x)}</li>`).join('')}</ol></details>
    <div class="sm-grid">
      <div class="sm-main">
        ${st.method === 'overview' ? '' : `<div class="sm-text">${text}${pas.truncated ? '<span class="hint"> …(shortened)</span>' : ''}</div>`}
        ${m.fields.map(([k, hint]) => `<label class="sm-field"><b>${esc(k)}</b><span class="hint">${esc(hint)}</span><textarea data-smf="${esc(k)}" rows="3">${esc(st.answers[k] || (k === 'Scripture' && st.method === 'soap' ? `${pas.label} — ${pas.verses.map((v) => v.text).join(' ')}` : ''))}</textarea></label>`).join('')}
      </div>
      <aside class="sm-aids" aria-label="Study aids"><div class="sm-aids-h">Study aids</div><div class="sm-aids-body"><div class="hint">Gathering…</div></div></aside>
    </div>
    <div class="fm-foot"><button data-smx="methods">Other methods</button><button data-smx="print">Print</button><button class="primary-btn" data-smx="save">Save to journal</button></div>`, 'm-study');
  if (st.method === 'soap' && !st.answers.Scripture) st.answers.Scripture = $('#modal [data-smf="Scripture"]').value;
  fillAids(pas, bookId);
}

// ---------------------------------------------------------------- study aids
async function fillAids(pas, bookId) {
  const st = v39.study;
  const body = $('#modal .sm-aids-body');
  if (!body) return;
  const parts = [];
  const ids = pas.verses.map((v) => v.id);
  const focus = st.pick && st.pick.verse ? st.pick.verse : state.cur.sel && ids.includes(state.cur.sel) ? state.cur.sel : ids[0];
  for (const a of METHODS[st.method].aids) {
    if (a === 'repeated') {
      const STOP = new Set('and the of to that in he for unto i his a they shall is be not with them him it all ye as which but my me was thou thy thee their were from have hath by are this there upon when so then what or an at said you we her she will no also out up if your our us into one even who on'.split(' '));
      const count = new Map();
      for (const v of pas.verses) for (const w of v.text.toLowerCase().match(/[a-z']+/g) || []) if (!STOP.has(w) && w.length > 2) count.set(w, (count.get(w) || 0) + 1);
      const rep = [...count].filter(([, n]) => n > 1).sort((x, y) => y[1] - x[1]).slice(0, 14);
      parts.push(`<section><h4>Repeated words</h4>${rep.length ? `<div class="sm-chips">${rep.map(([w, n]) => `<span>${esc(w)} <i>${n}</i></span>`).join('')}</div>` : '<div class="hint">No word repeats in this passage.</div>'}</section>`);
    }
    if (a === 'xrefs') {
      const x = await tsk.xrefs(focus);
      const refs = x ? x.groups.flatMap((g) => g.refs.map((r) => ({ ...r, anchor: g.anchor }))).slice(0, 16) : [];
      parts.push(`<section><h4>Cross-references for ${esc(x ? x.verse.label : '')}</h4>${refs.length ? `<div class="sm-refs">${refs.map((r) => `<button class="ref" data-smref="${r.start}-${r.end}" title="${esc(r.anchor || '')}">${esc(r.label)}</button>`).join('')}</div><div class="sm-refshow hint">Click a reference to read it here.</div>` : '<div class="hint">None for this verse.</div>'}
        <div class="hint">Treasury of Scripture Knowledge. Choose another verse by clicking it in the passage.</div></section>`);
    }
    if (a === 'words') {
      const ws = (await tsk.words(focus)).filter((w) => w.strongs && w.gloss && !/^\s*</.test(w.gloss)).map((w) => ({ ...w, gloss: w.gloss.replace(/[<>]/g, '').replace(/[\s,.;:!?]+$/, '') }));
      const seen = new Set();
      const uniq = ws.filter((w) => !seen.has(w.strongs) && seen.add(w.strongs));
      const pick = st.pick && st.pick.strongs ? st.pick.strongs : null;
      let detail = '';
      if (pick) {
        const [sg, conc] = await Promise.all([tsk.strong(pick), tsk.concordance(pick, undefined, 10)]);
        if (sg) {
          detail = `<div class="sm-word"><b>${esc(sg.lemma || '')}</b> <i>${esc(sg.xlit || '')}</i> · ${esc(pick)}
            <div>${esc(sg.def || '')}</div>
            ${sg.kjv_def ? `<div class="hint">KJV: ${esc(sg.kjv_def)}</div>` : ''}
            <div class="hint">In ${conc.total} verse${conc.total === 1 ? '' : 's'}. For example:</div>
            <ul>${conc.results.slice(0, 8).map((r) => `<li><button class="ref" data-smref="${r.id}-${r.id}">${esc(r.label)}</button> ${esc(r.text.length > 110 ? `${r.text.slice(0, 110)}…` : r.text)}</li>`).join('')}</ul></div>`;
        }
      }
      parts.push(`<section><h4>Words in ${esc((await tsk.label(focus)) || '')}</h4><div class="sm-chips">${uniq.map((w) => `<button data-smword="${esc(w.strongs)}" class="${w.strongs === pick ? 'on' : ''}" title="${esc(w.strongs)}">${esc(w.gloss)}</button>`).join('')}</div>${detail || '<div class="hint">Choose a word to see its meaning and other verses that use it.</div>'}</section>`);
    }
    if (a === 'phrases') {
      const v = pas.verses.find((x) => x.id === focus) || pas.verses[0];
      const ph = v.text.split(/(?<=[,;:.?!])\s+/).filter(Boolean);
      parts.push(`<section><h4>Phrases in verse ${v.vs}</h4><ol class="sm-phrases">${ph.map((p) => `<li>${esc(p)}</li>`).join('')}</ol></section>`);
    }
    if (a === 'people') {
      const seen = new Map();
      for (const id of ids.slice(0, 40)) for (const p of await tsk.peopleInVerse(id)) if (!seen.has(p.pid) && p.name !== 'YHVH') seen.set(p.pid, p);
      const pick = st.pick && st.pick.pid ? st.pick.pid : null;
      let detail = '';
      if (pick) {
        const p = await tsk.person(pick);
        if (p) {
          const rel = (label, list) => (list.length ? `<div><i>${label}:</i> ${list.map((x) => esc(x.name)).join(', ')}</div>` : '');
          const vs = await tsk.personVerses(pick);
          detail = `<div class="sm-word"><b>${esc(p.name)}</b>${p.aka && p.aka.length ? ` <span class="hint">(also ${esc(p.aka.join(', '))})</span>` : ''}
            ${p.note ? `<div>${esc(p.note)}</div>` : ''}
            ${rel('Parents', p.parents)}${rel('Husband or wife', p.spouses)}${rel('Children', p.children)}${rel('Brothers and sisters', p.siblings)}
            <div class="hint">Named in ${p.verses} verse${p.verses === 1 ? '' : 's'}${p.firstRef ? `, first in ${esc(p.firstRef)}` : ''}.</div>
            <ul>${(vs || []).slice(0, 10).map((r) => `<li><button class="ref" data-smref="${r.id}-${r.id}">${esc(r.label)}</button></li>`).join('')}</ul></div>`;
        }
      }
      const list = [...seen.values()];
      parts.push(`<section><h4>People in this passage</h4>${list.length ? `<div class="sm-chips">${list.map((p) => `<button data-smpid="${esc(p.pid)}" class="${p.pid === pick ? 'on' : ''}">${esc(p.name)}</button>`).join('')}</div>` : '<div class="hint">No one is named here.</div>'}
        <form class="sm-find" data-sm-form="person"><input placeholder="Or find anyone, e.g. Ruth" aria-label="Find a person" /><button>Find</button></form>${detail}</section>`);
    }
    if (a === 'topics') {
      const seen = new Map();
      for (const id of ids.slice(0, 20)) for (const t of await tsk.naveForVerse(id)) if (!seen.has(t.id)) seen.set(t.id, t);
      const pick = st.pick && st.pick.topic ? st.pick.topic : null;
      let detail = '';
      if (pick) {
        const t = await tsk.naveTopic(pick);
        if (t) detail = `<div class="sm-word"><b>${esc(t.subject)}</b><ul class="sm-topic">${t.lines.slice(0, 40).map((l) => `<li style="margin-left:${l.depth * 12}px">${esc(l.text)} ${l.refs.slice(0, 8).map((r) => `<button class="ref" data-smref="${r.start}-${r.end}">${esc(r.label)}</button>`).join(' ')}</li>`).join('')}</ul></div>`;
      }
      const list = [...seen.values()].slice(0, 24);
      parts.push(`<section><h4>Topics in this passage</h4><div class="sm-chips">${list.map((t) => `<button data-smtopic="${t.id}" class="${t.id === pick ? 'on' : ''}">${esc(t.subject)}</button>`).join('')}</div>
        <form class="sm-find" data-sm-form="topic"><input placeholder="Or find a topic, e.g. prayer" aria-label="Find a topic" /><button>Find</button></form><div class="sm-found"></div>${detail}</section>`);
    }
    if (a === 'book') {
      const bk = state.books[bookId - 1];
      const events = [];
      const places = new Map();
      for (let c = 1; c <= bk.chapters; c++) {
        const [ev, pl] = await Promise.all([tsk.eventsForChapter(bookId, c), tsk.placesForChapter(bookId, c)]);
        for (const e of ev || []) if (!events.some((x) => x.eid === e.eid)) events.push(e);
        for (const p of (pl && (pl.places || pl)) || []) {
          const k = p.name || p.label;
          if (k) places.set(k, (places.get(k) || 0) + 1);
        }
      }
      const topPlaces = [...places].sort((x, y) => y[1] - x[1]).slice(0, 14);
      const first = await tsk.passage(await tsk.verseId(bookId, 1, 1), await tsk.verseId(bookId, 1, 3));
      parts.push(`<section><h4>${esc(bk.name)}</h4><div>${bk.chapters} chapter${bk.chapters === 1 ? '' : 's'} · ${bookId <= 39 ? 'Old' : 'New'} Testament</div>
        <div class="hint">It begins: “${esc(first.verses.map((v) => v.text).join(' ').slice(0, 220))}…”</div></section>`);
      if (events.length) parts.push(`<section><h4>Events (from the timeline)</h4><ul class="sm-ev">${events.slice(0, 18).map((e) => `<li><span class="hint">${esc(e.date || '')}</span> ${esc(e.title)}</li>`).join('')}</ul></section>`);
      if (topPlaces.length) parts.push(`<section><h4>Places named most</h4><div class="sm-chips">${topPlaces.map(([n, k]) => `<span>${esc(n)} <i>${k}</i></span>`).join('')}</div><div class="hint">Number of chapters each is named in.</div></section>`);
    }
  }
  if (v39.study !== st || !$('#modal .sm-aids-body')) return;
  $('#modal .sm-aids-body').innerHTML = parts.join('');
}

function studyAnswers() {
  const out = {};
  for (const ta of $$('#modal [data-smf]')) if (ta.value.trim()) out[ta.dataset.smf] = ta.value.trim();
  return out;
}

async function saveStudy() {
  const st = v39.study;
  st.answers = { ...st.answers, ...studyAnswers() };
  const filled = Object.entries(st.answers).filter(([k, v]) => v && v.trim() && !(k === 'Scripture' && st.method === 'soap' && Object.keys(st.answers).length === 1));
  if (!filled.length) return toast('Write something first.');
  const loc = await tsk.locate(st.s);
  const entry = {
    id: st.entryId || newId(),
    date: todayStr(),
    time: new Date().toTimeString().slice(0, 5),
    kind: 'study',
    method: st.method,
    read: `${METHODS[st.method].name}: ${st.method === 'overview' ? bookName(loc.book) : st.label}`,
    chapters: loc ? [[loc.book, loc.ch]] : [],
    answers: Object.fromEntries(filled),
  };
  if (st.entryId) state.journal = state.journal.filter((x) => x.id !== st.entryId);
  st.entryId = entry.id;
  state.journal.push(entry);
  saveUser(['journal']);
  toast('Saved in Notes › Journal');
}

async function printStudy() {
  const st = v39.study;
  st.answers = { ...st.answers, ...studyAnswers() };
  const m = METHODS[st.method];
  const pas = await tsk.passage(st.s, st.e);
  const html = sheetPage(`${m.name}: ${pas.label}`, `<div class="k">Study method · ${esc(m.name)}</div><h1>${esc(pas.label)}</h1>
    ${st.method === 'overview' ? '' : `<p>${pas.verses.map((v) => `<sup>${v.vs}</sup>${esc(v.text)}`).join(' ')}</p>`}
    ${m.fields.map(([k, hint]) => `<h2>${esc(k)}</h2><p style="color:#5b6476;font-size:10pt;margin:0 0 4pt">${esc(hint)}</p>${st.answers[k] ? `<p style="white-space:pre-wrap">${esc(st.answers[k])}</p>` : '<div style="height:1.1in;border-bottom:1px solid #ccc"></div>'}`).join('')}`);
  await tsk.printSheet(html);
}

// ===================================================================== Today, commands, tour, quick start
{
  COMMANDS.unshift(
    ['Study methods', 'inductive observe interpret apply soap word character topical verse mapping book overview worksheet', () => openStudyChooser()],
  );
  const i = TOUR.findIndex((t) => t.el === '#btnToday');
  if (i >= 0) TOUR[i] = { ...TOUR[i], text: `${TOUR[i].text}${' Study methods start here too.'}` };
}

// ===================================================================== events
function wireV39() {
  const modal = $('#modal');
  modal.addEventListener('click', async (e) => {
    const t = e.target;
    const td2 = t.closest('[data-td2]');
    if (td2) return openStudyChooser();
    // study methods
    const sm = t.closest('[data-sm]');
    if (sm) return openStudy(sm.dataset.sm, v39.pickCtx || {});
    const smx = t.closest('[data-smx]');
    if (smx && v39.study) {
      v39.study.answers = { ...v39.study.answers, ...studyAnswers() };
      if (smx.dataset.smx === 'save') return saveStudy();
      if (smx.dataset.smx === 'print') return printStudy();
      if (smx.dataset.smx === 'methods') return openStudyChooser({ s: v39.study.s, e: v39.study.e });
    }
    const pick = t.closest('[data-smword],[data-smpid],[data-smtopic]');
    if (pick && v39.study) {
      v39.study.answers = { ...v39.study.answers, ...studyAnswers() };
      v39.study.pick = { ...(v39.study.pick || {}), strongs: pick.dataset.smword || (v39.study.pick || {}).strongs, pid: pick.dataset.smpid || (v39.study.pick || {}).pid, topic: pick.dataset.smtopic ? Number(pick.dataset.smtopic) : (v39.study.pick || {}).topic };
      return fillAids(await tsk.passage(v39.study.s, v39.study.e), (await tsk.locate(v39.study.s)).book);
    }
    const vsp = t.closest('.sm-text [data-id]');
    if (vsp && v39.study) {
      v39.study.pick = { ...(v39.study.pick || {}), verse: Number(vsp.dataset.id), strongs: null };
      $$('#modal .sm-text .on').forEach((x) => x.classList.remove('on'));
      vsp.classList.add('on');
      return fillAids(await tsk.passage(v39.study.s, v39.study.e), (await tsk.locate(v39.study.s)).book);
    }
    const ref = t.closest('[data-smref]');
    if (ref) {
      const [a, b] = ref.dataset.smref.split('-').map(Number);
      const pas = await tsk.passage(a, b);
      const sec = ref.closest('section');
      let box = $('.sm-show', sec);
      if (!box) {
        sec.insertAdjacentHTML('beforeend', '<div class="sm-show"></div>');
        box = $('.sm-show', sec);
      }
      box.innerHTML = `<b>${esc(pas.label)}</b> ${esc(pas.verses.map((v) => v.text).join(' '))}`;
      return;
    }
  });
  modal.addEventListener('input', (e) => {
    const f = e.target.closest('[data-smf]');
    if (f && v39.study) v39.study.answers[f.dataset.smf] = f.value;
  });
  modal.addEventListener('submit', async (e) => {
    const f = e.target.closest('[data-sm-form]');
    if (!f || !v39.study) return;
    e.preventDefault();
    const val = $('input', f).value.trim();
    if (!val) return;
    v39.study.answers = { ...v39.study.answers, ...studyAnswers() };
    const kind = f.dataset.smForm;
    if (kind === 'ref') {
      let r = await resolvePassage(v39.study.method === 'overview' && !/\d/.test(val) ? `${val} 1` : val);
      if (!r) return toast('Type a passage such as John 15:1-11, or a book such as Ruth');
      if (v39.study.method === 'overview') r = { ...r, e: r.s };
      Object.assign(v39.study, { s: r.s, e: r.e, pick: null });
      const pas = await tsk.passage(r.s, r.e);
      v39.study.label = pas.label;
      return renderStudy(pas);
    }
    if (kind === 'person') {
      const rs = await tsk.personSearch(val);
      if (!rs.length) return toast('No one by that name.');
      v39.study.pick = { ...(v39.study.pick || {}), pid: rs[0].pid };
      return fillAids(await tsk.passage(v39.study.s, v39.study.e), (await tsk.locate(v39.study.s)).book);
    }
    if (kind === 'topic') {
      const rs = await tsk.naveSearch(val);
      const box = $('.sm-found', f.closest('section'));
      if (box) box.innerHTML = rs.length ? `<div class="sm-chips">${rs.slice(0, 16).map((t) => `<button data-smtopic="${t.id}">${esc(t.subject)}</button>`).join('')}</div>` : '<div class="hint">No topic by that name.</div>';
    }
  });
  tsk.onMenu((cmd) => {
    if (cmd === 'study') openStudyChooser();
  });
}

wireV39();

// 1.7.32: the full tour as slides, tapped through at your own pace (media/tour/01.jpg … 51.jpg, on the website).
// The first time it is opened it saves the slides on the device, in their own store (sts-media), which app updates
// leave alone; after that it works offline. TOUR_SET changes only when the slides themselves are made again.
const TOUR_SET = 'tour-slides-2';
const TOUR_N = 51;
const tourUrl = (i) => `media/tour/${String(i).padStart(2, '0')}.jpg`;
const tourKey = (i) => `${TOUR_SET}/${String(i).padStart(2, '0')}.jpg`;
let tourI = 1;
let tourSrc = null; // the slides' addresses: saved copies once saved, else the website
const tourSaved = async () => {
  try { return 'caches' in window && !!(await (await caches.open('sts-media')).match(tourKey(TOUR_N))); } catch { return false; }
};
async function saveTour() {
  try {
    if (!('caches' in window) || (await tourSaved())) return;
    const c = await caches.open('sts-media');
    for (let i = 1; i <= TOUR_N; i++) {
      if (await c.match(tourKey(i))) continue;
      const res = await fetch(tourUrl(i), { cache: 'no-store' });
      if (!res.ok) return;
      await c.put(tourKey(i), new Response(await res.blob(), { headers: { 'Content-Type': 'image/jpeg' } }));
    }
    for (const k of await c.keys()) if (!k.url.includes(`/${TOUR_SET}/`)) await c.delete(k); // the old video, or older slides
    paintTourTile();
  } catch { /* offline: it saves next time */ }
}
async function paintTourTile() {
  const t = document.querySelector('[data-td="tour"] span');
  if (t) t.textContent = (await tourSaved())
    ? 'New here, or not sure what the app can do? Tap through it at your own pace · saved on this device'
    : 'New here, or not sure what the app can do? Tap through it at your own pace · needs the internet the first time';
}
function showTourSlide(i) {
  tourI = Math.max(1, Math.min(TOUR_N, i));
  const img = $('#modal .tour-slide');
  if (!img) return;
  img.src = tourSrc[tourI - 1];
  $('#modal .tour-count').textContent = `${tourI} / ${TOUR_N}`;
  $('#modal [data-tour="prev"]').disabled = tourI === 1;
  const next = $('#modal [data-tour="next"]');
  next.textContent = tourI === TOUR_N ? 'Done' : 'Next ›';
  if (tourI < TOUR_N) new Image().src = tourSrc[tourI]; // the next one, ready
}
async function openFullTour() {
  const saved = await tourSaved();
  if (saved) {
    const c = await caches.open('sts-media');
    tourSrc = [];
    for (let i = 1; i <= TOUR_N; i++) tourSrc.push(URL.createObjectURL(await (await c.match(tourKey(i))).blob()));
  } else tourSrc = Array.from({ length: TOUR_N }, (_, k) => tourUrl(k + 1));
  openModal(`<div class="kicker">Rightly Dividing</div><h2 class="m-title">The full tour</h2>
    <img class="tour-slide" alt="The full tour" />
    <div class="tour-nav"><button data-tour="prev">‹ Back</button><span class="tour-count"></span><button class="primary" data-tour="next">Next ›</button></div>
    <p class="hint">${saved ? 'Saved on this device.' : 'Saving it on this device as you go, so next time it works offline.'} Swipe, or use the arrow keys.</p>`, 'm-tour');
  const img = $('#modal .tour-slide');
  img.addEventListener('error', () => {
    if (!saved && !navigator.onLine) img.replaceWith(Object.assign(document.createElement('div'), { className: 'empty', textContent: 'The tour needs the internet the first time. Try again when you are online.' }));
  });
  let x0 = null;
  img.addEventListener('touchstart', (e) => { x0 = e.touches[0].clientX; }, { passive: true });
  img.addEventListener('touchend', (e) => {
    if (x0 == null) return;
    const dx = e.changedTouches[0].clientX - x0;
    x0 = null;
    if (Math.abs(dx) > 40) showTourSlide(tourI + (dx < 0 ? 1 : -1));
  });
  showTourSlide(1);
  if (!saved) saveTour();
}
$('#modal').addEventListener('click', (e) => {
  if (!$('#modal').classList.contains('m-tour')) return;
  const b = e.target.closest('[data-tour]');
  if (!b) return;
  if (b.dataset.tour === 'prev') return showTourSlide(tourI - 1);
  if (tourI === TOUR_N) return closeModal();
  showTourSlide(tourI + 1);
});
document.addEventListener('keydown', (e) => {
  if ($('#modal').hidden || !$('#modal').classList.contains('m-tour')) return;
  if (e.key === 'ArrowRight') { e.preventDefault(); showTourSlide(tourI + 1); }
  if (e.key === 'ArrowLeft') { e.preventDefault(); showTourSlide(tourI - 1); }
});

// 1.7.31: the full tour takes the place of the step-by-step tutorial. On the very first open (after Welcome, which
// home.js still shows first) the full tour opens; when it is closed, the How to… page opens once, for reference.
window.startTour = function () {
  closeModal();
  state.settings.tourDone = true;
  const first = !state.settings.howToSeen;
  state.settings.howToSeen = true;
  saveUser(['settings']);
  openFullTour().then(() => {
    if (!first) return;
    const ob = new MutationObserver(() => {
      if (!$('#modal').hidden && $('#modal').classList.contains('m-tour')) return;
      ob.disconnect();
      if ($('#modal').hidden) setTimeout(() => typeof openHowTo === 'function' && openHowTo(), 500);
    });
    ob.observe($('#modal'), { attributes: true, attributeFilter: ['hidden', 'class'] });
  });
};
