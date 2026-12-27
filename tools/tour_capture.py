"""Phone screenshots for the full tour slides (media/tour). Serve the app on localhost:8765 first:
    python3 -m http.server 8765
then: python3 tools/tour_capture.py OUTDIR [slide numbers...]
Each step sets the app up, takes a 390x844 screenshot at 2x, and records where the gold "tap here" dot goes
(the element named by `tap`, if any) in OUTDIR/steps.json. tools/tour_compose.py turns them into slides."""
import asyncio, json, sys, os
from playwright.async_api import async_playwright

URL = 'http://localhost:8765/index.html'
R = "closeModal(); document.querySelector('#wordcard').hidden = true; document.body.classList.remove('m-search'); try{hideVerseBar()}catch(e){}; setView('read');"

def sel(vid, bar=False):  # select a verse the way a tap does; bar: show the verse bar too
    js = f"[...document.querySelectorAll('#readerInner .verse')].find(v => v.querySelector('.vn').textContent.trim() === '{vid % 1000}').click();"
    if bar:
        js += " setTimeout(() => { document.querySelector('#mStudyPill').hidden = false; paintVerseBar(); }, 300);"
    return js

STEPS = {
  3:  dict(js=R + "go({book:43,ch:3})"),
  4:  dict(js=R + "go({book:43,ch:3})", tap="document.querySelector('#mRef')"),
  6:  dict(js=R + "go({book:43,ch:3})", tap="document.querySelector('.listen-btn')"),
  7:  dict(js=R + "go({book:43,ch:3,vs:16})", after=sel(43003016, True), tap="document.querySelector('[data-va=study]')"),
  8:  dict(js=R + "go({book:43,ch:3,vs:16})", after=sel(43003016, True) + "setTimeout(() => document.querySelector('[data-va=highlight]').click(), 500)", tap="document.querySelector('[data-va=kwmark]')"),
  9:  dict(js=R + "go({book:43,ch:3,vs:16})", after=sel(43003016, True) + "setTimeout(() => document.querySelector('[data-va=share]').click(), 500)", tap="document.querySelector('[data-va=shareImage]')"),
  11: dict(js=R + "go({book:43,ch:3,vs:16})", after=sel(43003016) + "document.querySelector('[data-va=study]').click()"),
  12: dict(js=R + "go({book:43,ch:3,vs:16})", after=sel(43003016) + "document.querySelector('[data-va=study]').click()", tap="document.querySelector('#pane-refs .ref')"),
  13: dict(js=R + "go({book:43,ch:3,vs:16})", after=sel(43003016) + "document.querySelector('[data-va=study]').click()", tap="[...document.querySelectorAll('.stools button')][1]"),
  14: dict(js=R + "go({book:23,ch:7,vs:14})", after=sel(23007014) + "document.querySelector('[data-va=study]').click()", tap="document.querySelector('.vquoted a, .vquoted button, .vquoted [data-r], .vquoted .ref')"),
  16: dict(js=R + "go({book:43,ch:3,vs:16})", after=sel(43003016) + "document.querySelector('[data-va=study]').click()", tap="document.querySelector('.tabs [data-tab=words]')"),
  17: dict(js=R + "go({book:43,ch:3,vs:16})", after=sel(43003016) + "document.querySelector('[data-va=study]').click(); switchTab('words')", tap="[...document.querySelectorAll('#pane-words button')].find(b=>/Interlinear/.test(b.textContent))"),
  18: dict(js=R + "go({book:43,ch:3,vs:16})", after=sel(43003016) + "document.querySelector('[data-va=study]').click(); switchTab('words')", tap="wordEl('loved')"),
  19: dict(js=R + "go({book:43,ch:3,vs:16})", after=sel(43003016) + "document.querySelector('[data-va=study]').click(); switchTab('words')", after2="clickWord('loved')", tap="document.querySelector('#wordcard [data-sn]')"),
  20: dict(js=R + "go({book:43,ch:3,vs:16})", after=sel(43003016) + "document.querySelector('[data-va=study]').click(); switchTab('words'); openStrong('G25')"),
  21: dict(js=R + "go({book:43,ch:3,vs:16})", after=sel(43003016) + "document.querySelector('[data-va=study]').click(); switchTab('words'); openStrong('G25')", after2="openLex()", tap="document.querySelector('#wsLex a[data-r]')"),
  24: dict(js=R + "go({book:43,ch:3,vs:16})", after=sel(43003016) + "document.querySelector('[data-va=study]').click()", after2="switchTab('topics')", tap="document.querySelector('.tabs [data-tab=topics]')"),
  25: dict(js=R + "go({book:44,ch:13,vs:4})", after=sel(44013004) + "document.querySelector('[data-va=study]').click()", after2="switchTab('places')", tap="document.querySelector('.tabs [data-tab=places]')", wait=3500),
  26: dict(js=R + "go({book:43,ch:3,vs:3})", after=sel(43003003) + "document.querySelector('[data-va=study]').click()", after2="switchTab('people')", tap="document.querySelector('.tabs [data-tab=people]')", wait=2500),
  30: dict(js=R + "go({book:50,ch:4})", tap="document.querySelector('#kwBar .kwchip')"),
  33: dict(js=R + "go({book:50,ch:4})", tap="document.querySelector('#mSearchBtn')"),
  34: dict(js=R + "go({book:50,ch:4})", after="doSearch('love')", tap="document.querySelector('.srch-b1')", wait=3000),
  35: dict(js=R + "go({book:50,ch:4})", after="doSearch('love')", after2="scrollStats()", wait=3000),
  36: dict(js=R + "go({book:50,ch:4})", after="doSearch('anxious')", tap="document.querySelector('.sim-online')", wait=3000),
  44: dict(js=R + "go({book:43,ch:3}); setTimeout(()=>openToday(), 600)", wait=2200),
  46: dict(js=R + "go({book:43,ch:3}); setView('notes'); switchTab('marks'); try{showMarksView('all')}catch(e){}", wait=1800),
  48: dict(js=R + "openMenu()"),
}

HELPERS = r"""
window.wordEl = (w) => { const box = document.querySelector('#pane-words') || document; const walker = document.createTreeWalker(box, NodeFilter.SHOW_TEXT);
  let n; while ((n = walker.nextNode())) { const i = n.textContent.search(new RegExp('\\b' + w + '\\b')); if (i >= 0) { const r = document.createRange(); r.setStart(n, i); r.setEnd(n, i + w.length); const span = document.createElement('span'); r.surroundContents(span); return span; } } return null; };
window.clickWord = (w) => { const s = wordEl(w); if (s) s.click(); };
window.openLex = () => { const d = document.querySelector('#wsLex details, #wsLex summary, #wsLex button'); if (d) d.click(); const x = document.querySelector('#wsLex'); if (x) x.scrollIntoView({block:'start'}); };
window.doSearch = (q) => { document.body.classList.add('m-search'); const i = document.querySelector('#searchInput'); i.value = q; document.querySelector('#searchForm').requestSubmit(); };
window.scrollStats = () => { const p = document.querySelector('#pane-search'); const h = [...p.querySelectorAll('*')].find(e => /How often/.test(e.textContent) && e.children.length < 3); if (h) h.scrollIntoView({block:'start'}); };
"""

SEED = r"""
state.settings.tourDone = true; state.settings.howToSeen = true; state.settings.homeScreenHelped = '2026-01-01'; state.settings.backupNudged = new Date().toISOString();
state.settings.lastBackup = new Date(Date.now() - 9 * 864e5).toISOString(); state.settings.name = 'Chris';
try { v32.tour = null; } catch (e) {}
state.kwmarks = { 50: [{ id: 'k1', label: 'rejoice', forms: ['rejoice', 'rejoiced', 'rejoicing', 'joy'], c: 0, s: '☀︎', notes: {} }] };
state.prayers = [{ id: 1, text: 'Healing for George', cat: PRAYER_CATS[0], added: '2026-12-01', answered: null }];
state.plan = { id: 'year', start: new Date(Date.now() - 3 * 864e5).toISOString().slice(0, 10), done: [0, 1], doneAt: {} }; state.plans = [];
saveUser(['settings', 'kwmarks', 'notes', 'prayers', 'plan', 'plans']);
closeModal();
"""

async def main(out, only):
    os.makedirs(out, exist_ok=True)
    meta = json.load(open(f'{out}/steps.json')) if os.path.exists(f'{out}/steps.json') else {}
    async with async_playwright() as p:
        b = await p.chromium.launch()
        ctx = await b.new_context(viewport={'width': 390, 'height': 844}, device_scale_factor=2, service_workers='block',
                                  is_mobile=True, has_touch=True)
        pg = await ctx.new_page()
        errs = []
        pg.on('pageerror', lambda e: errs.append(str(e)))
        await pg.goto(URL)
        await pg.wait_for_function('typeof state !== "undefined" && state.books && state.books.length > 0', timeout=120000)
        await pg.add_style_tag(content='#tour{display:none!important} #mBack{display:none!important} #nudge, .nudge{display:none!important} .toast{display:none!important}')
        await pg.wait_for_timeout(1500)
        await pg.evaluate(SEED)
        await pg.evaluate(HELPERS)
        await pg.evaluate("go({book:50,ch:1})"); await pg.wait_for_timeout(1500)
        await pg.evaluate("(() => { const v = state.chapter.verses.find(x => x.vs === 4); state.notes = { [v.id]: 'Paul prays for them with joy.' }; saveUser(['notes']); renderMarks(); })()")
        await pg.wait_for_timeout(800)
        for n, st in STEPS.items():
            if only and n not in only:
                continue
            await pg.evaluate("closeModal()")
            await pg.evaluate(f"(() => {{ try {{ {st['js']} }} catch (e) {{ return 'ERR ' + e.message; }} }})()")
            await pg.wait_for_timeout(1300)
            for k in ('after', 'after2'):
                if st.get(k):
                    r = await pg.evaluate(f"(() => {{ try {{ {st[k]} }} catch (e) {{ return 'ERR ' + e.message; }} }})()")
                    if r: print(n, k, r)
                    await pg.wait_for_timeout(1200)
            await pg.wait_for_timeout(st.get('wait', 600))
            dot = None
            if st.get('tap'):
                r = await pg.evaluate(f"(() => {{ const e = {st['tap']}; if (!e) return null; const r = e.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; }})()")
                if r and 0 <= r[1] <= 844:
                    dot = r
                else:
                    print('no tap target for', n)
            await pg.screenshot(path=f'{out}/{n:02d}.png')
            meta[str(n)] = {'dot': dot}
            print('shot', n, dot)
        print('errors', errs)
        await b.close()
    json.dump(meta, open(f'{out}/steps.json', 'w'), indent=1)

if __name__ == '__main__':
    asyncio.run(main(sys.argv[1], [int(x) for x in sys.argv[2:]]))
