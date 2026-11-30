'use strict';
/* Later additions: swiping between chapters, What's New, the start screen and your name, Settings and the book introductions.
   Merged in 3.15 from the per-release layers (v40.js, v41.js, v42.js, v43.js, v44.js), kept in their original order: later
   sections still extend earlier ones by wrapping window.X. */

// =====================================================================================================
// from v40.js
// =====================================================================================================
/* v3.10: swipe left or right to change chapters, and What's New shown
   inside the app (with a close button) on desktop and phone alike. Loaded after v39.js. */
/* global tsk, $, openModal, stepChapter, COMMANDS */

// ===================================================================== swipe to change chapters
{
  let x0 = null, y0 = 0, t0 = 0;
  const reader = $('#reader');
  reader.addEventListener('touchstart', (e) => {
    if (e.touches.length !== 1) return (x0 = null);
    x0 = e.touches[0].clientX;
    y0 = e.touches[0].clientY;
    t0 = Date.now();
  }, { passive: true });
  reader.addEventListener('touchend', (e) => {
    if (x0 === null) return;
    const dx = e.changedTouches[0].clientX - x0;
    const dy = e.changedTouches[0].clientY - y0;
    x0 = null;
    const sel = window.getSelection && String(window.getSelection());
    // a quick, mostly sideways swipe; not a scroll, and not while selecting text
    if (sel || Math.abs(dx) < 70 || Math.abs(dy) > Math.abs(dx) * 0.6 || Date.now() - t0 > 800) return;
    swipeChapter(dx < 0 ? 1 : -1);
  }, { passive: true });
}
async function swipeChapter(d) {
  const inner = $('#readerInner');
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (!reduce) inner.classList.add(d > 0 ? 'swipe-out-left' : 'swipe-out-right');
  await new Promise((r) => setTimeout(r, reduce ? 0 : 140));
  await stepChapter(d);
  inner.classList.remove('swipe-out-left', 'swipe-out-right');
  if (!reduce) {
    inner.classList.add(d > 0 ? 'swipe-in-right' : 'swipe-in-left');
    setTimeout(() => inner.classList.remove('swipe-in-right', 'swipe-in-left'), 260);
  }
  $('#reader').scrollTop = 0;
}

// ===================================================================== What's New, inside the app
function openWhatsNew() {
  const theme = document.documentElement.dataset.theme || 'light';
  const src = `${tsk.web ? '' : '../'}CHANGELOG.html?theme=${encodeURIComponent(theme)}`;
  openModal(`<div class="kicker">Rightly Dividing</div><h2 class="m-title">What's new</h2>
    <iframe class="wn-frame" src="${src}" title="What's new"></iframe>`, 'm-whatsnew');
}
window.openWhatsNew = openWhatsNew;
// after an update, show it once, when the app has finished starting
{
  const prevInit = window.v3Init;
  window.v3Init = (u) => {
    if (prevInit) prevInit(u);
    setTimeout(() => tsk.whatsNewPending().then((p) => p && $('#modal').hidden && openWhatsNew()).catch(() => {}), 1200);
  };
}
COMMANDS.push(["What's new", 'changes updates version changelog', () => openWhatsNew()]);
tsk.onMenu((cmd) => {
  if (cmd === 'whatsNew') openWhatsNew();
});

// =====================================================================================================
// from v42.js
// =====================================================================================================
/* v3.13: Morning and Evening moved off the toolbar (it stays on Today, in the Go menu
   and in the phone's Menu). Switches for the Today screen and the prayer list (FEATURES.today, FEATURES.prayer).
   Loaded after v41.js. */
/* global tsk, state, $, $$, FEATURES, COMMANDS, TOUR, switchTab, v32, renderMarks */

const dropCommand = (label) => {
  for (let i = COMMANDS.length - 1; i >= 0; i--) if (COMMANDS[i][0] === label) COMMANDS.splice(i, 1);
};

// (Morning and Evening has no toolbar button: index.html; it is on Today and in the Go menu)


// ---------------------------------------------------------------- prayer list switch
if (FEATURES.prayer === false) {
  dropCommand('Prayer list');
  tsk.onMenu((cmd) => {
    if (cmd === 'prayers') switchTab('marks');
  });
}

// ---------------------------------------------------------------- the prayer list switch (FEATURES.prayer)

// =====================================================================================================
// from v43.js
// =====================================================================================================
/* v3.13: a start screen. Today greets you the first time you open the app each day (it can be switched off in
   Reading options), with an "Open your Bible" button that takes you straight to where you left off. The very
   first time the app is opened it asks your name, once, for the greeting. Loaded after v42.js. */
/* global tsk, state, $, esc, openModal, closeModal, saveUser, todayStr, FEATURES */

// ---------------------------------------------------------------- your name, asked once on the very first open
function askName(then) {
  openModal(`<h2 class="m-title nm-title">Welcome to Rightly Dividing, Friend!</h2>
    <blockquote class="nm-verse">“Study to shew thyself approved unto God, a workman that needeth not to be ashamed, rightly dividing the word of truth.” <span>2 Timothy 2:15</span></blockquote>
    <p class="nm-about">Rightly Dividing is for reading the Bible and studying it to understand the hidden treasures of God's Word.</p>
    <p class="nm-q">What is your name?</p>
    <p class="hint">So we can greet you each day. It stays on this device.</p>
    <form class="nm-form"><input id="nmInput" type="text" autocomplete="given-name" maxlength="40" placeholder="Your first name" />
      <p class="nm-q nm-q2">How big should the words be?</p>
      <div class="nm-sizes">${[[19, 'Normal'], [22, 'Larger'], [26, 'Largest']].map(([fs, t]) => `<button type="button" data-nm-fs="${fs}" class="${state.settings.fs === fs ? 'on' : ''}"><span style="font-size:${fs}px">Aa</span>${t}</button>`).join('')}</div>
      <p class="nm-sample" style="font-size:${state.settings.fs}px">The LORD is my shepherd; I shall not want.</p>
      <p class="hint">You can change this any time in Settings (the gear).</p>
      <div class="nm-btns"><button type="submit" class="primary-btn">Continue</button><button type="button" class="linkish" data-nm="skip">Skip</button></div></form>`, 'm-name');
  let pending = true;
  const done = (name) => {
    if (!pending) return;
    pending = false;
    state.settings.name = (name || '').trim().slice(0, 40);
    state.settings.nameAsked = true;
    saveUser(['settings']);
    closeModal();
    then();
  };
  $('#modal .nm-form').addEventListener('submit', (e) => {
    e.preventDefault();
    done($('#nmInput').value);
  });
  $('#modal [data-nm="skip"]').addEventListener('click', () => done(''));
  // the size of the words, seen at once
  $('#modal .nm-sizes').addEventListener('click', (e) => {
    const b = e.target.closest('[data-nm-fs]');
    if (!b) return;
    state.settings.fs = Number(b.dataset.nmFs);
    applySettings();
    saveUser(['settings']);
    $$('#modal .nm-sizes button').forEach((x) => x.classList.toggle('on', x === b));
    $('#modal .nm-sample').style.fontSize = `${state.settings.fs}px`;
  });
  setTimeout(() => $('#nmInput') && $('#nmInput').focus(), 100);
  // closing it with × or Esc counts as Skip
  const ob = new MutationObserver(() => {
    if ($('#modal').hidden || !$('#modal .nm-form')) {
      ob.disconnect();
      if (pending) done('');
    }
  });
  ob.observe($('#modal'), { attributes: true, childList: true, subtree: true });
}
{
  const prevTour = window.startTour;
  window.startTour = function () {
    // only on the very first open (the tour runs by itself then); replaying the tutorial never asks
    if (!state.settings.tourDone && !state.settings.nameAsked) return askName(() => window.startTour());
    prevTour();
  };
}

// ---------------------------------------------------------------- Today: "Open your Bible" (the button is built in walk.js)
{
  $('#modal').addEventListener('click', (e) => {
    if (!e.target.closest('[data-td4="open"]')) return;
    closeModal();
    if (typeof setView === 'function') setView('read'); // eslint-disable-line no-undef
  });
}

// ---------------------------------------------------------------- the start screen: first open each day
function maybeStartWithToday() {
  const s = state.settings;
  if (s.startToday === false || !s.tourDone || FEATURES.today === false) return;
  const today = todayStr();
  if (s.todayShown === today) return;
  if (!$('#modal').hidden || !$('#tour').hidden) return; // What's New (after an update) comes first; Today waits for the next open
  s.todayShown = today;
  saveUser(['settings']);
  window.openToday();
}
{
  const prevInit = window.v3Init;
  window.v3Init = (u) => {
    if (prevInit) prevInit(u);
    let tries = 0;
    const wait = setInterval(() => {
      tries++;
      if (state.books.length && state.chapter) {
        clearInterval(wait);
        setTimeout(maybeStartWithToday, 1600); // after What's New has had its turn
      } else if (tries > 80) clearInterval(wait);
    }, 250);
  };
}

// ---------------------------------------------------------------- Settings: the start screen switch (built in study.js)
{
  $('#modal').addEventListener('change', (e) => {
    const c = e.target.closest('[data-ro4="startToday"]');
    if (!c) return;
    state.settings.startToday = c.checked;
    saveUser(['settings']);
  });
}

// =====================================================================================================
// from v44.js
// =====================================================================================================
/* v3.14: an introduction to every book of the Bible; one Settings page
   (the text, your name, the start screen and your notes). Loaded after v43.js. */
/* global tsk, state, $, $$, esc, openModal, closeModal, saveUser, toast, go, hideWordCard, COMMANDS, TOUR, isPhone, setView */

const onPhone = () => typeof isPhone === 'function' && isPhone();
const toReading = () => typeof setView === 'function' && onPhone() && setView('read');


// ---------------------------------------------------------------- About this book
// J. B. Tidwell, The Bible Book by Book (1916), word for word, under the five questions of observation; where he is
// silent, C. I. Scofield's line (1917); where neither says, "Not stated." (data: tools/build_tidwell.py)
const BK_Q = [['author', 'Author'], ['audience', 'Audience'], ['relationship', 'Relationship'], ['occasion', 'Occasion'], ['purpose', 'Purpose']];
const bkJoin = (xs) => (xs.length < 2 ? xs[0] : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);
// Author and Audience at a glance: the Bible's own answer with its verse; where the book does not say, "Not named in
// the book." (1.7.6: Easton's traditional view removed, so this box is the Bible's own words only)
const bkRefs = (rs) => (rs.length ? ` <span class="bk-grefs">${rs.map((r) => `<span class="ref" data-s="${r.s}" data-e="${r.e}">${esc(r.label)}</span>`).join('')}</span>` : '');
// 1.7.18: who wrote it, where the book itself does not say — word for word from J. B. Tidwell, The Bible Book by Book
// (1916), or, where he is silent, Smith's Bible Dictionary (William Smith; both public domain). Judges: neither names a writer, so it reads Not known.
// who/sure: the short answer the quote gives — sure 1: stated plainly; 0: tradition or disputed ("Believed to be …, but
// not certain"); -1: the source says it is not known
const BOOK_AUTHORS = {"1": {"src": "<i>Smith's Bible Dictionary</i>", "text": "Its author was Moses.", "who": "Moses", "sure": 1}, "8": {"src": "<i>Smith's Bible Dictionary</i>", "text": "Its date and author are quite uncertain. Tradition is in favor of Samuel.", "who": "Samuel", "sure": 0}, "9": {"src": "<i>Smith's Bible Dictionary</i>", "text": "In common with all the historical books of the Old Testament, except the beginning of Nehemiah, the book of Samuel contains no mention in the text of the name of its author. It is indisputable that the title \"Samuel\" does not imply that the prophet was the author of the book of Samuel as a whole; for the death of Samuel is recorded in the beginning of the 25th chapter.", "who": null, "sure": -1}, "10": {"src": "<i>Smith's Bible Dictionary</i>", "text": "In common with all the historical books of the Old Testament, except the beginning of Nehemiah, the book of Samuel contains no mention in the text of the name of its author. It is indisputable that the title \"Samuel\" does not imply that the prophet was the author of the book of Samuel as a whole; for the death of Samuel is recorded in the beginning of the 25th chapter.", "who": null, "sure": -1}, "11": {"src": "<i>Smith's Bible Dictionary</i>", "text": "The Jewish tradition which ascribes them to Jeremiah is borne out by the strongest internal evidence, in addition to that of the language.", "who": "Jeremiah", "sure": 0}, "12": {"src": "<i>Smith's Bible Dictionary</i>", "text": "The Jewish tradition which ascribes them to Jeremiah is borne out by the strongest internal evidence, in addition to that of the language.", "who": "Jeremiah", "sure": 0}, "13": {"src": "<i>Smith's Bible Dictionary</i>", "text": "The constant tradition of the Jews is that these books were for the most part compiled by Ezra.", "who": "Ezra", "sure": 0}, "14": {"src": "<i>Smith's Bible Dictionary</i>", "text": "The constant tradition of the Jews is that these books were for the most part compiled by Ezra.", "who": "Ezra", "sure": 0}, "15": {"src": "Tidwell, <i>The Bible Book by Book</i> (1916)", "text": "Ezra is so called from the author and principal character, the name meaning \"help\".", "who": "Ezra", "sure": 1}, "17": {"src": "<i>Smith's Bible Dictionary</i>", "text": "The author is not known.", "who": null, "sure": -1}, "18": {"src": "Tidwell, <i>The Bible Book by Book</i> (1916)", "text": "Neither the date nor the author can be determined with certainty.", "who": null, "sure": -1}, "25": {"src": "<i>Smith's Bible Dictionary</i>", "text": "The poems included in this collection appear in the Hebrew canon with no name attached to them, but Jeremiah has been almost universally regarded as their author.", "who": "Jeremiah", "sure": 0}, "40": {"src": "<i>Smith's Bible Dictionary</i>", "text": "That this Gospel was written by the apostle Matthew there is no reason to doubt.", "who": "Matthew, the apostle", "sure": 1}, "41": {"src": "<i>Smith's Bible Dictionary</i>", "text": "The author of this Gospel has been universally believed to be Mark or Marcus, designated in Ac 12:12,25; 15:37 as John Mark …", "who": "Mark (John Mark)", "sure": 1}, "42": {"src": "Tidwell, <i>The Bible Book by Book</i> (1916)", "text": "The author is Luke, who also wrote Acts, and was a companion of Paul on his second missionary journey (Acts 16:11-40). … He is called the \"Beloved physician\" (Col. 4:14) and Paul's \"fellow laborer\" (Philemon 24).", "who": "Luke", "sure": 1}, "44": {"src": "Tidwell, <i>The Bible Book by Book</i> (1916)", "text": "The author is Luke who wrote the gospel of Luke.", "who": "Luke", "sure": 1}, "58": {"src": "Tidwell, <i>The Bible Book by Book</i> (1916)", "text": "The writer nowhere indicates his name, and there is difference of opinion as to who wrote it. I am personally inclined to the view of those who regard Paul as the author, which for a long time was the common view.", "who": "Paul", "sure": 0}, "62": {"src": "Tidwell, <i>The Bible Book by Book</i> (1916)", "text": "The author nowhere indicates his name, but through all the centuries it has been attributed to John, the beloved disciple.", "who": "John, the beloved disciple", "sure": 1}, "7": {"src": "", "text": "", "who": null, "sure": -1}};
function bkGlance(g, bookId) {
  if (!g) return '';
  const line = (label, said, refs, from) => {
    const ans = said
      ? `${esc(said)}${bkRefs(refs)}`
      : from
        ? `<b class="bk-who">${from.sure === 1 ? esc(from.who) : from.sure === 0 ? `Believed to be ${esc(from.who)}, but not certain` : 'Not known'}</b>
          <span class="bk-none bk-nb">Not named in the book itself.</span>${from.text ? `<div class="bk-said">“${esc(from.text)}”<span class="bk-src">${from.src}</span></div>` : ''}`
        : '<span class="bk-none">Not named in the book.</span>';
    return `<div class="bk-gl"><div class="bk-gk">${label}</div><div class="bk-gv">${ans}</div></div>`;
  };
  return `<div class="bk-glance">${line('Author', g.author, g.authorRefs, BOOK_AUTHORS[bookId])}${line('Audience', g.audience, g.audienceRefs)}</div>`;
}
// 1.7.6: the group each book belongs to, as J. B. Tidwell gives it in The Bible Book by Book, chapter V ("The
// Divisions of the Scriptures", the five groups of each Testament): [last book of the group, its name]
const TIDWELL_GROUPS = [[5, 'Pentateuch'], [17, 'Historical Books'], [22, 'Poetical Books'], [27, 'Major Prophets'],
  [39, 'Minor Prophets'], [43, 'Gospels'], [44, 'Acts'], [58, 'Pauline Epistles'], [65, 'General Epistles'], [66, 'Revelation']];
const tidwellGroup = (id) => (TIDWELL_GROUPS.find(([last]) => id <= last) || [])[1] || '';
const bkSec = (s) => `<p>${s.h ? `<b class="bk-h">${esc(s.h)}${esc(s.sep || '.')}</b> ` : ''}${s.html}</p>`;
async function openBookIntro(bookId) {
  const bk = state.books[bookId - 1];
  if (!bk) return;
  const d = await tsk.tidwell(bookId).catch(() => null);
  if (!d) return openModal(`<div class="kicker">About this book</div><h2 class="m-title">${esc(bk.name)}</h2><p class="hint">Not found.</p>`, 'm-bookintro');
  const secs = d.secs || [];
  const done = new Set();
  const qs = [];
  for (const [k, label] of BK_Q) {
    if (done.has(k)) continue;
    const mine = secs.filter((s) => s.kind === 'sec' && (s.fields || [])[0] === k);
    // a section that answers several questions at once is shown once, under all of them
    const also = secs.filter((s) => s.kind === 'sec' && (s.fields || []).indexOf(k) > 0 && !(s.fields || []).some((f) => done.has(f)));
    if (mine.length) {
      for (const s of mine) {
        const labels = s.fields.map((f) => BK_Q.find((q) => q[0] === f)[1]);
        s.fields.forEach((f) => done.add(f));
        qs.push(`<section class="bk-q"><h3>${esc(bkJoin(labels))}</h3>${bkSec(s)}</section>`);
      }
    } else if (also.length) {
      continue; // shown with the question it is listed under first
    } else if (d.sco && d.sco[k]) {
      done.add(k);
      qs.push(`<section class="bk-q"><h3>${label}</h3><p>${d.sco[k]}</p><div class="bk-src">C. I. Scofield</div></section>`);
    } else if (d.glance && (k === 'author' || k === 'audience')) {
      done.add(k); // answered at a glance, above
    } else {
      done.add(k);
      qs.push(`<section class="bk-q none"><h3>${label}</h3><p>Not stated.</p></section>`);
    }
  }
  const more = secs.filter((s) => s.kind === 'sec' && !(s.fields || []).length);
  const rest = secs.filter((s) => s.kind !== 'sec').map((s) => (s.kind === 'analysis'
    ? `<div class="section-title">${esc(s.h || 'Analysis')}</div><div class="bk-outline">${s.items.map((it) => `<div class="${it.lvl < 0 ? 'bk-onote' : `bk-o${it.lvl > 2 ? 2 : it.lvl > 0 ? 1 : 0}`}">${it.html}</div>`).join('')}</div>`
    : `<div class="bk-study">${s.html.replace(/^(For Study (and|mid) +[Dd]iscussion[.,]?)/, '<b class="bk-h">$1</b>').replace(/^/, '<p>')}</p></div>`)).join('');
  const grp = tidwellGroup(bookId);
  const f = await tsk.bookFacts(bookId).catch(() => null); // counted from the KJV text in the app
  const n = (x) => x.toLocaleString();
  const facts = f ? `<div class="bk-facts">
      <div class="bf-nums"><div><b>${n(f.chapters)}</b><span>chapter${f.chapters === 1 ? '' : 's'}</span></div><div><b>${n(f.verses)}</b><span>verses</span></div><div><b>${n(f.words)}</b><span>words</span></div></div>
      ${f.chapters > 1 ? `<div class="bf-ch"><button class="bk-ch" data-id="${f.longest.id}"><span>Longest</span>Chapter ${f.longest.ch} · ${f.longest.v} verses</button><button class="bk-ch" data-id="${f.shortest.id}"><span>Shortest</span>Chapter ${f.shortest.ch} · ${f.shortest.v} verse${f.shortest.v === 1 ? '' : 's'}</button></div>` : ''}
    </div>` : '';
  openModal(`<div class="kicker">About this book</div><h2 class="m-title">${esc(bk.name)}</h2>
    ${grp ? `<p class="bk-group"><b>${esc(grp)}</b> <span>(Tidwell's grouping of the books)</span></p>` : ''}
    ${facts}
    <div class="bk">
      ${bkGlance(d.glance, bookId)}
      <div class="bk-qs">${qs.join('')}</div>
      ${more.length ? `<div class="section-title">More from Tidwell</div><div class="bk-more">${more.map(bkSec).join('')}</div>` : ''}
      ${rest}
    </div>
    <p class="hint bi-note">From J. B. Tidwell, <i>The Bible Book by Book</i> (Baylor University Press, 1916), word for word. Where he does not say, the line marked Scofield is from C. I. Scofield's introduction (1917). Author and Audience at the top: the book's own words where it names them. Tap a reference to read it.</p>`, 'm-bookintro');
  $('#modal').dataset.book = bookId;
}
$('#modal').addEventListener('click', (e) => {
  if (!$('#modal').classList.contains('m-bookintro')) return;
  const bc = e.target.closest('.bk-ch'); // longest or shortest chapter
  if (bc) { closeModal(); toReading(); go({ id: Number(bc.dataset.id) }); return; }
  const r = e.target.closest('.bk .ref');
  if (!r) return;
  closeModal();
  toReading();
  go({ id: Number(r.dataset.s), endId: Number(r.dataset.e) });
});
// a quiet link under each chapter heading
new MutationObserver(() => {
  if (!ABOUT_ON) return;
  const head = $('#readerInner .chapter-head');
  if (!head || head.nextElementSibling && head.nextElementSibling.classList.contains('bi-link')) return;
  const bk = state.books[(state.cur.book || 1) - 1];
  if (!bk) return;
  head.insertAdjacentHTML('afterend', `<button class="bi-link" data-bi-open="${bk.id}">About ${esc(bk.name)} ›</button>`);
}).observe($('#readerInner'), { childList: true });
$('#readerInner').addEventListener('click', (e) => {
  const b = e.target.closest('[data-bi-open]');
  if (b) openBookIntro(Number(b.dataset.biOpen));
});
if (ABOUT_ON) COMMANDS.push(['About this book', 'introduction writer author audience occasion purpose date outline book tidwell', () => openBookIntro(state.cur.book)]);
window.openBookIntro = openBookIntro;

// ---------------------------------------------------------------- Settings (the page is built in study.js): your name and backups
async function paintNotesSection() {
  const box = $('#stNotes');
  if (!box) return;
  if (tsk.web && !tsk.desktop) {
    box.innerHTML = `<p class="hint">Your notes are kept on this device. Save a backup file now and then, somewhere safe. Restoring a backup adds what is in it to what is here; nothing here is lost.</p>
      <div class="st-btns"><button data-st="backup">Back up my notes</button><button data-st="restore">Restore from a backup…</button></div>`;
    return;
  }
  const b = await tsk.backupInfo().catch(() => ({}));
  box.innerHTML = `<p class="hint">${b.dir ? `Backed up automatically to <b>${esc(b.dir)}</b>${b.last ? ` · last ${esc(new Date(b.last).toLocaleString())}` : ''}.` : 'No backup folder is set. Choose one (for example inside OneDrive) and your notes are copied there automatically.'}</p>
    <div class="st-btns"><button data-st="choose">${b.dir ? 'Change backup folder…' : 'Choose a backup folder…'}</button>${b.dir ? '<button data-st="now">Back up now</button>' : ''}${tsk.desktop ? '<button data-st="restore">Restore from a backup…</button>' : ''}</div>`;
}
{
  const saveName = (v) => {
    state.settings.name = String(v || '').trim().slice(0, 40);
    state.settings.nameAsked = true;
    saveUser(['settings']);
  };
  $('#modal').addEventListener('change', (e) => {
    if (e.target.id === 'stName') {
      saveName(e.target.value);
      toast(state.settings.name ? `Thank you, ${state.settings.name}` : 'Name cleared');
    }
  });
  $('#modal').addEventListener('keydown', (e) => {
    if (e.target.id === 'stName' && e.key === 'Enter') e.target.blur();
  });
  $('#modal').addEventListener('click', async (e) => {
    const b = e.target.closest('[data-st]');
    if (!b) return;
    const k = b.dataset.st;
    if (k === 'backup') tsk.backup().then(() => toast('Saved. Keep the file somewhere safe.'));
    else if (k === 'restore') $('#restoreFile') && $('#restoreFile').click();
    else if (k === 'choose') {
      await tsk.backupChoose();
      paintNotesSection();
    } else if (k === 'now') {
      await tsk.backupNow();
      paintNotesSection();
    }
  });
  window.openSettings = () => window.openReadingOptions();
  for (const c of COMMANDS) if (c[0] === 'Reading options') c[0] = 'Settings';
  COMMANDS.push(['Your name', 'name greeting settings', () => window.openReadingOptions()]);
}

// =====================================================================================================
// 3.15: right-click a verse (Windows, and browsers on a computer) for the same actions as the phone's verse bar
// =====================================================================================================
{
  document.body.insertAdjacentHTML('beforeend', '<div id="verseMenu" class="verse-menu" role="menu" hidden></div>');
  const vm = $('#verseMenu');
  const hideVm = () => (vm.hidden = true);
  const ready = async (id) => {
    for (let i = 0; i < 40 && !(state.xref && state.xref.verse.id === id); i++) await new Promise((r) => setTimeout(r, 50));
    return state.xref && state.xref.verse.id === id;
  };
  $('#readerInner').addEventListener('contextmenu', async (e) => {
    if (onPhone()) return;
    const v = e.target.closest('.verse');
    if (!v) return;
    e.preventDefault();
    const id = Number(v.dataset.id);
    if (!(multi.ids.size > 1 && multi.ids.has(id)) && (state.cur.sel !== id || !state.xref || state.xref.verse.id !== id)) v.click(); // select it, as a click does
    if (multi.ids.has(id) && state.cur.sel !== id) { state.cur.sel = id; markSelection(); showRefs(id); }
    if (!(await ready(id))) return;
    const hl = state.highlights[id];
    const many = hlTargets(id).length;
    vm.innerHTML = `<div class="vm-head">${many > 1 ? `${many} verses chosen` : esc(state.xref.verse.label)}</div>
      <div class="vm-hl" role="group" aria-label="Highlight">${HL_COLORS.map((c) => `<button class="dot hl-${c}${hl === c ? ' on' : ''}" data-vm="hl" data-c="${c}" title="Highlight: ${esc(hlName(c))}" aria-label="Highlight: ${esc(hlName(c))}"></button>`).join('')}<button class="dot none${hl ? '' : ' on'}" data-vm="hl" data-c="" title="No highlight" aria-label="No highlight">&times;</button></div>
      <button role="menuitem" data-vm="note">Write a note</button>
      <button role="menuitem" data-vm="copy">Copy verse</button>
      <button role="menuitem" data-vm="memory">${memItemFor(id) !== null ? 'Remove from memory verses' : many > 1 ? `Memorize these ${many} verses` : 'Memorize'}</button>
      <div class="vm-sep"></div>
      <button role="menuitem" data-vm="compare">Compare with other passages…</button>
      <div class="vm-sep"></div>
      <button role="menuitem" data-vm="blb" title="Opens in your web browser (needs the internet)">Commentary at Blue Letter Bible ↗</button>`;
    vm.hidden = false;
    const w = vm.offsetWidth, h = vm.offsetHeight;
    vm.style.left = `${Math.min(e.clientX, window.innerWidth - w - 8)}px`;
    vm.style.top = `${Math.min(e.clientY, window.innerHeight - h - 8)}px`;
  });
  vm.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-vm]');
    if (!b || !state.xref) return;
    const v = state.xref.verse;
    const k = b.dataset.vm;
    if (k === 'lesson') {
      showLessonMenu(b);
      return setTimeout(hideVm, 0);
    }
    hideVm();
    if (k === 'hl') highlightSelected(v.id, b.dataset.c);
    else if (k === 'copy') {
      navigator.clipboard.writeText(`${v.label} (KJV) ${v.text}`);
      toast('Verse copied');
    } else if (k === 'memory') toggleMemory(v.id);
    else if (k === 'compare') openCompare(v.id);
    else if (k === 'blb') window.open(blbUrl(v.label), '_blank');
    else if (k === 'note') {
      switchTab('refs');
      setTimeout(() => {
        const n = $('#pane-refs textarea.note');
        if (n) {
          n.scrollIntoView({ block: 'center' });
          n.focus();
        }
      }, 150);
    }
  });
  document.addEventListener('mousedown', (e) => {
    if (!vm.hidden && !e.target.closest('#verseMenu')) hideVm();
  });
  document.addEventListener('keydown', (e) => e.key === 'Escape' && hideVm());
  $('#reader').addEventListener('scroll', hideVm, { passive: true });
  window.addEventListener('blur', hideVm);
}

// =====================================================================================================
// =====================================================================================================
// 3.16: what each Study tab is for — a plain line under the tabs, and a short tip the first time a tab is opened
// (the ⓘ shows it again)
// =====================================================================================================
const TAB_HELP = {
  refs: { line: 'Other verses that speak about the same thing.', tip: 'The Bible explains the Bible. Under the verse you selected are other verses on the same words and ideas, grouped by key word. Point to one (or tap it) to read it; click to go there.', eg: 'Try it: select John 3:16 and look under “loved”.' },
  words: { line: 'The Hebrew or Greek behind each English word.', tip: 'The Old Testament was written in Hebrew and the New Testament in Greek. Choose a word to see what it means, and every other verse that uses the same word — the KJV sometimes translates it differently.', eg: 'In John 3:16, “loved” is agapaō, the love of God.' },
  topics: { line: 'Bible subjects this verse is listed under.', tip: 'Nave’s Topical Bible gathers verses by subject — prayer, faith, forgiveness, marriage, money. Open a topic to read every verse on it, in order.', eg: '' },
  places: { line: 'Where it happened, on a map.', tip: 'Every place named in the chapter is on the map, and places in the selected verse are marked. Tap a place to see every verse that names it, or follow one of the journeys.', eg: '' },
  people: { line: 'Who is named in this verse, and their family.', tip: 'Everyone named in the verse, with parents, husband or wife, children, brothers and sisters — each with the verse that says so. Follow a line back to Adam.', eg: '' },
  search: { line: 'Find words anywhere in the Bible.', tip: 'Type words in the box at the top and press Enter. Put words in quotes, like “living water”, for that exact phrase. The chart shows which books use it most.', eg: '' },
  marks: { line: 'Everything you have marked: notes, highlights and memory verses.', tip: 'Everything you write or mark is kept here, on this device. Back it up now and then from Settings.', eg: '' },
};
{
  const tabs = $('#study .tabs') || $('.tabs');
  tabs.insertAdjacentHTML('afterend', '<div id="tabHelp" class="tab-help"><span class="th-line"></span><button class="th-i" title="What is this?" aria-label="What is this?" aria-expanded="false">i</button><div class="th-tip" hidden></div></div>');
  const box = $('#tabHelp');
  const showTip = (name, on) => {
    const h = TAB_HELP[name];
    const tip = $('.th-tip', box);
    if (!h) return;
    tip.innerHTML = `<p>${esc(h.tip)}</p>${h.eg ? `<p class="th-eg">${esc(h.eg)}</p>` : ''}<button class="th-ok">Got it</button>`;
    tip.hidden = !on;
    $('.th-i', box).setAttribute('aria-expanded', String(on));
  };
  const paint = (name) => {
    const h = TAB_HELP[name];
    box.hidden = !h;
    if (!h) return;
    $('.th-line', box).textContent = h.line;
    box.dataset.tab = name;
    const seen = (state.settings.tipsSeen = state.settings.tipsSeen || {});
    // the first time each tab is opened (after the guided tour), its tip opens by itself
    const changed = box.dataset.shown !== name;
    box.dataset.shown = name;
    if (!seen[name] && state.settings.tourDone && !(typeof v32 !== 'undefined' && v32.tour != null)) {
      seen[name] = true;
      saveUser(['settings']);
      showTip(name, true);
    } else if (changed) showTip(name, false); // a tip stays open while you stay on its tab
  };
  const prev = window.switchTab;
  window.switchTab = function (name) {
    prev(name);
    paint(name);
  };
  box.addEventListener('click', (e) => {
    if (e.target.closest('.th-ok')) return showTip(box.dataset.tab, false);
    if (e.target.closest('.th-i')) showTip(box.dataset.tab, $('.th-tip', box).hidden);
  });
  window.TAB_HELP = TAB_HELP;
}
// Settings › Grammar: plain words (the default) or the grammar terms (Aorist, Qal, Nominative …)
$('#modal').addEventListener('click', (e) => {
  const b = e.target.closest('[data-gt]');
  if (!b) return;
  state.settings.grammarTerms = b.dataset.gt === '1';
  saveUser(['settings']);
  $$('#modal [data-gt]').forEach((x) => x.classList.toggle('on', x === b));
  if (typeof renderWordsPane === 'function') renderWordsPane();
  toast(state.settings.grammarTerms ? 'Grammar terms shown' : 'Grammar in plain words');
});

// =====================================================================================================
// 3.16: suggestions as you type in the search box — a book (with its chapters, the ones you have read marked),
// phrases from the KJV itself (with how often they occur), topics and people
// =====================================================================================================
{
  const form = $('#searchForm');
  const input = $('#searchInput');
  form.insertAdjacentHTML('beforeend', '<div id="searchSuggest" class="sg" role="listbox" hidden></div>');
  const box = $('#searchSuggest');
  let phrases = null;
  let timer = null;
  let seq = 0;
  const norm = (s) => s.toLowerCase().replace(/^(first|i)\s+/, '1 ').replace(/^(second|ii)\s+/, '2 ').replace(/^(third|iii)\s+/, '3 ').replace(/[^a-z0-9]/g, '');
  const findBooks = (q) => {
    const n = norm(q);
    if (n.replace(/\d/g, '').length < 2) return [];
    const alias = { psalm: 19, song: 22, songs: 22, canticles: 22, revelations: 66 };
    const hits = state.books.filter((b) => norm(b.name).startsWith(n) || norm(b.abbr || '').startsWith(n) || (/^\d/.test(b.name) && !/^\d/.test(n) && norm(b.name).slice(1).startsWith(n)));
    for (const [k, id] of Object.entries(alias)) if (k.startsWith(n) && !hits.some((b) => b.id === id)) hits.push(state.books[id - 1]);
    const exact = hits.find((b) => norm(b.name) === n || norm(b.name) === `${n}s`);
    if (exact) return [exact];
    return hits.slice(0, 6);
  };
  const hide = () => {
    box.hidden = true;
    box.innerHTML = '';
  };
  const mark = (text, words) => {
    let h = esc(text);
    for (const w of words) h = h.replace(new RegExp(`\\b(${w.replace(/[^a-z']/gi, '')})`, 'gi'), '<b>$1</b>');
    return h;
  };
  async function bookCard(b, ch) {
    const read = state.readlog && state.readlog.chapters ? state.readlog.chapters : {};
    const nRead = Array.from({ length: b.chapters }, (_, i) => read[`${b.id}:${i + 1}`]).filter(Boolean).length;
    const label = b.id === 19 ? 'Psalm' : 'Chapter';
    return `<div class="sg-book">
      <div class="sg-book-h"><span class="sg-book-n">${esc(b.name)}</span><span class="sg-book-c">${b.chapters} chapter${b.chapters === 1 ? '' : 's'}${nRead ? ` · ${nRead} read` : ''}</span>
        ${ABOUT_ON ? `<button type="button" class="sg-about" data-sg-about="${b.id}" tabindex="-1">About ${esc(b.name)} ›</button>` : ''}</div>
      <div class="sg-chs" role="group" aria-label="${esc(b.name)} chapters">${Array.from({ length: b.chapters }, (_, i) => i + 1).map((c) => `<button type="button" class="sg-ch${read[`${b.id}:${c}`] ? ' read' : ''}${c === ch ? ' on' : ''}" data-sg-go="${b.id}:${c}" title="${label} ${c}${read[`${b.id}:${c}`] ? ' — read' : ''}">${c}</button>`).join('')}</div></div>`;
  }
  async function suggest() {
    const my = ++seq;
    const raw = input.value;
    const q = raw.trim();
    if (q.length < 2 || /^["'G H]\d/.test(q)) return hide();
    const m = q.match(/^(.*?[a-z].*?)\s*(\d+)?(?::\d+.*)?$/i);
    const bookPart = m ? m[1] : q;
    const chapter = m && m[2] ? Number(m[2]) : null;
    const books = findBooks(bookPart);
    const html = [];
    if (books.length === 1 || (books.length > 1 && chapter)) {
      const b = books[0];
      html.push(await bookCard(b, chapter && chapter <= b.chapters ? chapter : null));
    } else if (books.length > 1) {
      html.push(`<div class="sg-sec">Books</div><div class="sg-books">${books.map((b) => `<button type="button" class="sg-item sg-bk" data-sg-book="${b.id}">${esc(b.name)}<span>${b.chapters} ch.</span></button>`).join('')}</div>`);
    }
    // phrases, topics and people for words (not for "John 3")
    if (!chapter && /[a-z]{2}/i.test(q)) {
      phrases = phrases || (await tsk.phrases());
      const words = q.toLowerCase().split(/\s+/).filter(Boolean);
      const hits = [];
      for (const [p, n] of phrases) {
        const pw = p.toLowerCase().split(' ');
        let k = 0;
        for (const w of pw) if (k < words.length && w.startsWith(words[k])) k++;
        if (k === words.length && p.toLowerCase() !== q.toLowerCase()) hits.push([p, n]);
        if (hits.length >= (books.length ? 3 : 6)) break;
      }
      if (hits.length) html.push(`<div class="sg-sec">In the KJV</div>${hits.map(([p, n]) => `<button type="button" class="sg-item sg-ph" data-sg-phrase="${esc(p)}"><span class="sg-q">${mark(p, words)}</span><span class="sg-n">${n} time${n === 1 ? '' : 's'}</span></button>`).join('')}`);
      if (q.length >= 3 && !books.length) {
        const [topics, people] = await Promise.all([tsk.naveSearch(q).catch(() => []), tsk.personSearch(q).catch(() => [])]);
        if (my !== seq) return;
        const ts = (topics || []).filter((t) => t.subject.toLowerCase().startsWith(words[0])).slice(0, 2);
        const ps = (people || []).slice(0, 2);
        if (ts.length || ps.length) {
          html.push(`<div class="sg-sec">Topics and people</div>${ts.map((t) => `<button type="button" class="sg-item sg-tp" data-sg-topic="${t.id}"><span class="sg-kind">Topic</span><span class="sg-q">${esc(t.subject.toLowerCase().replace(/(^|\s)\S/g, (c) => c.toUpperCase()))}</span></button>`).join('')}
            ${ps.map((p) => `<button type="button" class="sg-item sg-pp" data-sg-person="${p.pid}"><span class="sg-kind">Person</span><span class="sg-q">${esc(p.name)}</span><span class="sg-n">${esc(String(p.note || '').split(/[.;]/)[0].slice(0, 50))}</span></button>`).join('')}`);
        }
      }
    }
    // 1.7: one word that is not in the KJV (anxious, worry, sheperd): say so here, before Enter, with what to search
    // instead. 1.7.11: the KJV words Webster's 1828 defines with it, and words spelled like it
    if (!chapter && !books.length && /^[a-z']{4,}$/i.test(q) && !html.some((h) => h.includes('sg-ph'))) {
      const r = await tsk.similar(q).catch(() => null);
      if (my !== seq) return;
      if (r && !r.exact && (r.like.length || r.webster.length)) {
        const chips = [
          ...r.webster.slice(0, 4).map((d) => `<button type="button" class="sg-item sg-word" data-sg-word="${esc(d.word)}"><span class="sg-kind">1828</span><span class="sg-q"><b>${esc(d.word)}</b> — “${esc(d.sense.length > 60 ? `${d.sense.slice(0, 58)}…` : d.sense)}”</span><span class="sg-n">${d.n}</span></button>`),
          ...r.like.slice(0, 6).map((w) => `<button type="button" class="sg-item sg-word" data-sg-word="${esc(w.word)}"><span class="sg-q">${esc(w.word)}</span><span class="sg-n">${w.n}</span></button>`),
        ];
        html.push(`<div class="sg-sec">“${esc(q)}” is not a KJV word — ${r.webster.length ? "Webster's 1828 gives it for" : 'words like it'}</div>${chips.join('')}`);
      }
    }
    if (my !== seq || input.value !== raw || document.activeElement !== input) return; // only while typing
    if (!html.length) return hide();
    html.push(`<div class="sg-foot">Enter searches the whole Bible for “${esc(q)}”</div>`);
    box.innerHTML = html.join('');
    box.hidden = false;
    if (onPhone()) {
      // under the search box, above the keyboard
      const top = form.getBoundingClientRect().bottom + 6;
      box.style.top = `${top}px`;
      box.style.maxHeight = `${Math.max(180, (window.visualViewport ? window.visualViewport.height : window.innerHeight) - top - 10)}px`;
    }
  }
  input.setAttribute('autocomplete', 'off');
  input.setAttribute('aria-controls', 'searchSuggest');
  input.addEventListener('input', () => {
    clearTimeout(timer);
    timer = setTimeout(suggest, 120);
  });
  input.addEventListener('focus', () => input.value.trim().length >= 2 && suggest());
  const act = async (el) => {
    hide();
    if (el.dataset.sgGo) {
      const [b, c] = el.dataset.sgGo.split(':').map(Number);
      input.value = '';
      input.blur();
      if (typeof setView === 'function' && onPhone()) setView('read');
      return go({ book: b, ch: c });
    }
    if (el.dataset.sgBook) {
      input.value = `${state.books[Number(el.dataset.sgBook) - 1].name} `;
      input.focus();
      return suggest();
    }
    if (el.dataset.sgAbout) return openBookIntro(Number(el.dataset.sgAbout));
    if (el.dataset.sgPhrase) {
      input.value = `"${el.dataset.sgPhrase}"`;
      input.blur();
      return form.requestSubmit();
    }
    if (el.dataset.sgWord) {
      input.value = el.dataset.sgWord;
      input.blur();
      return form.requestSubmit();
    }
    if (el.dataset.sgTopic) {
      input.blur();
      if (typeof setView === 'function' && onPhone()) setView('study');
      switchTab('topics');
      return openTopic(Number(el.dataset.sgTopic));
    }
    if (el.dataset.sgPerson) {
      input.blur();
      if (typeof setView === 'function' && onPhone()) setView('study');
      switchTab('people');
      return showPerson(Number(el.dataset.sgPerson) || el.dataset.sgPerson);
    }
  };
  box.addEventListener('mousedown', (e) => e.preventDefault()); // keep the box open while choosing
  box.addEventListener('click', (e) => {
    const el = e.target.closest('[data-sg-go],[data-sg-book],[data-sg-about],[data-sg-phrase],[data-sg-word],[data-sg-topic],[data-sg-person]');
    if (el) act(el);
  });
  // keyboard: ↓/↑ through the suggestions, Enter to choose, Esc to close
  input.addEventListener('keydown', (e) => {
    if (box.hidden) return;
    const items = $$('.sg-item, .sg-ch', box);
    const cur = items.findIndex((x) => x.classList.contains('kb'));
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const next = e.key === 'ArrowDown' ? Math.min(items.length - 1, cur + 1) : Math.max(-1, cur - 1);
      items.forEach((x, i) => x.classList.toggle('kb', i === next));
      if (items[next]) items[next].scrollIntoView({ block: 'nearest' });
    } else if (e.key === 'Enter' && cur >= 0) {
      e.preventDefault();
      e.stopPropagation();
      act(items[cur]);
    } else if (e.key === 'Escape') hide();
  }, true);
  form.addEventListener('submit', () => {
    clearTimeout(timer);
    seq += 1; // a search or a reference cancels any suggestion still on its way
    hide();
  }, true);
  input.addEventListener('blur', () => setTimeout(() => document.activeElement !== input && hide(), 150));
  document.addEventListener('mousedown', (e) => {
    if (!box.hidden && !e.target.closest('#searchForm')) hide();
  });
}

// =====================================================================================================
// 3.17.1: help for new users — put the app on the iPhone Home Screen, and a monthly reminder to back up notes
// =====================================================================================================
const isIOS = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const isInstalled = () => navigator.standalone === true || (window.matchMedia && matchMedia('(display-mode: standalone)').matches);
const SHARE_ICON = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" style="vertical-align:-3px"><path d="M12 3v12M7.5 7.5 12 3l4.5 4.5M6 11H5v10h14V11h-1" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>';
function homeScreenHelpHtml() {
  return isIOS() || !tsk.web
    ? `<ol class="nd-steps"><li>In Safari, tap the Share button ${SHARE_ICON} at the bottom of the screen.</li><li>Scroll down and choose <b>Add to Home Screen</b>.</li><li>Tap <b>Add</b>. The app opens from its own icon, full screen, and works without the internet.</li></ol>`
    : /Macintosh/.test(navigator.userAgent) && /Safari/.test(navigator.userAgent) && !/Chrome|Chromium|Edg\//.test(navigator.userAgent)
      // Safari on a Mac (macOS Sonoma or later)
      ? '<ol class="nd-steps"><li>In Safari’s menu bar, choose <b>File › Add to Dock</b>.</li><li>Click <b>Add</b>. The app opens from the Dock, in its own window.</li></ol>'
      : '<ol class="nd-steps"><li>Open your browser’s menu (⋮ or ☰).</li><li>Choose <b>Install app</b> or <b>Add to Home screen</b>.</li></ol>';
}
function openHomeScreenHelp() {
  const phone = isPhone();
  openModal(`<div class="kicker">${phone ? 'On your phone' : 'On this computer'}</div><h2 class="m-title">${phone ? 'Put it on your Home Screen' : 'Install it as an app'}</h2>
    <p class="wk-lead">Then Rightly Dividing opens like any other app, with its own icon.</p>${homeScreenHelpHtml()}`, 'm-a2hs');
}
window.openHomeScreenHelp = openHomeScreenHelp;

function showNudge(html, buttons) {
  let el = $('#nudge');
  if (!el) {
    el = document.createElement('div');
    el.id = 'nudge';
    el.setAttribute('role', 'dialog');
    document.body.appendChild(el);
  }
  el.innerHTML = `<div class="nd-body">${html}</div><div class="nd-btns">${buttons.map((b, i) => `<button type="button" data-nd="${i}" class="${i === 0 ? 'primary-btn' : ''}">${esc(b[0])}</button>`).join('')}</div>`;
  el.hidden = false;
  el.onclick = (e) => {
    const b = e.target.closest('[data-nd]');
    if (!b) return;
    el.hidden = true;
    buttons[Number(b.dataset.nd)][1]();
  };
}

const marksCount = () => Object.keys(state.notes || {}).length + Object.keys(state.highlights || {}).length + Object.keys(state.memory || {}).length
  + (state.prayers || []).length + (state.journal || []).length;
const DAY = 864e5;
const since = (iso) => (iso ? Date.now() - Date.parse(iso) : Infinity);

async function nextNudge() {
  const s = state.settings;
  if (!s.tourDone) return;
  // iPhone in Safari: once, then only from the Menu
  if (tsk.web && isIOS() && !isInstalled() && !s.homeScreenHelped) {
    s.homeScreenHelped = new Date().toISOString();
    saveUser(['settings']);
    return showNudge(`<b>Put Rightly Dividing on your Home Screen</b>${homeScreenHelpHtml()}`, [['Got it', () => {}]]);
  }
  // notes worth keeping, and no backup in the last month: remind, at most once a month
  if (marksCount() < 3 || since(s.backupNudged) < 30 * DAY) return;
  if (tsk.web && !tsk.desktop) {
    if (since(s.lastBackup) < 30 * DAY) return;
    s.backupNudged = new Date().toISOString();
    saveUser(['settings']);
    return showNudge('<b>Back up your notes?</b><p>Your notes, highlights and prayers are kept only on this phone. Save a copy now and then, somewhere safe (for example in Files or iCloud Drive).</p>', [
      ['Back up now', () => tsk.backup().then(() => { s.lastBackup = new Date().toISOString(); saveUser(['settings']); toast('Saved. Keep the file somewhere safe.'); })],
      ['Later', () => {}],
    ]);
  }
  const b = await tsk.backupInfo().catch(() => ({}));
  if (b.dir) return; // backed up automatically
  s.backupNudged = new Date().toISOString();
  saveUser(['settings']);
  showNudge('<b>Keep a copy of your notes?</b><p>Choose a backup folder (for example inside OneDrive) and your notes, highlights and prayers are copied there automatically.</p>', [
    ['Choose a folder…', () => tsk.backupChoose()],
    ['Later', () => {}],
  ]);
}
{
  // after the start screen and anything else has had its turn: wait until nothing is open
  const prevInit = window.v3Init;
  window.v3Init = (u) => {
    if (prevInit) prevInit(u);
    let tries = 0;
    const t = setInterval(() => {
      tries++;
      if (tries > 300) return clearInterval(t);
      if (tries < 4 || !state.books.length || !$('#modal').hidden || !$('#tour').hidden) return;
      clearInterval(t);
      nextNudge();
    }, 2000);
  };
}
// a backup saved from Settings counts too
$('#modal').addEventListener('click', (e) => {
  if (e.target.closest('[data-st="backup"]')) {
    state.settings.lastBackup = new Date().toISOString();
    saveUser(['settings']);
  }
});
