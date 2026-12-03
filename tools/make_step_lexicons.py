"""STEP Bible brief lexicons (TBESG: Abbott-Smith; TBESH: abridged BDB), CC BY 4.0 STEPBible.org / Tyndale House,
keyed by plain Strong's numbers for Rightly Dividing. Kept: the dictionary text only. Left out: the 'a Part of' and
'a Name of' variants, and person/place descriptions from STEP's proper-names data (written with AI help), which
carry phrases such as 'first mentioned at'. Only New Testament references become links: Old Testament references in
Abbott-Smith follow the Greek Old Testament's numbering (e.g. its Psalms), which differs from the KJV."""
import re, json, sqlite3, sys
SRC = sys.argv[1]
db = sqlite3.connect('/tmp/tsk.db')
have = {r[0] for r in db.execute('select id from strongs')}
NT = {'Mat':40,'Mrk':41,'Luk':42,'Jhn':43,'Act':44,'Rom':45,'1Co':46,'2Co':47,'Gal':48,'Eph':49,'Php':50,'Col':51,'1Th':52,'2Th':53,'1Ti':54,'2Ti':55,'Tit':56,'Phm':57,'Heb':58,'Jas':59,'1Pe':60,'2Pe':61,'1Jn':62,'2Jn':63,'3Jn':64,'Jud':65,'Jude':65,'Rev':66}
AI_MARKS = re.compile(r'first mentioned at|only mentioned at|living at the time of|^\s*<BR>\s*(Combined with|Another name of)', re.I)
def clean(t, greek):
    t = t.strip()
    # references: innermost <ref='Bk.c.v'>label</ref> -> link when a New Testament verse, else plain text
    def ref(m):
        attr, label = m.group(1), m.group(2)
        mm = re.match(r'^([1-3]?[A-Za-z]+)\.(\d+)\.(\d+)', attr)
        if greek and mm and mm.group(1) in NT:
            return f'<a data-r="{NT[mm.group(1)]}.{mm.group(2)}.{mm.group(3)}">{label}</a>'
        return label
    for _ in range(4):
        t2 = re.sub(r"<ref='([^']*)'>((?:(?!<ref=)(?!</ref>).)*)</ref>", ref, t)
        if t2 == t: break
        t = t2
    t = re.sub(r'</?ref[^>]*>', '', t)
    t = re.sub(r'<BR\s*/?>|<br\s*/?>', '<br>', t)
    t = t.replace('__', '')
    # only b, i, br and our links
    t = re.sub(r'<(?!/?(b|i|br|a)\b)[^>]*>', '', t)
    t = re.sub(r'(<br>\s*){2,}', '<br>', t).strip()
    t = re.sub(r'^(<br>\s*)+|(\s*<br>)+$', '', t)
    return t
out = {}
for fn, pre in [('TBESG', 'G'), ('TBESH', 'H')]:
    import glob
    f = glob.glob(f'{SRC}/Lexicons/{fn}*.txt')[0]
    lex = {}
    for line in open(f, encoding='utf-8-sig'):
        if not re.match(rf'^{pre}\d{{4}}\t', line): continue
        c = line.rstrip('\n').split('\t')
        if len(c) < 8: continue
        sid = f"{pre}{int(c[0][1:5])}"
        if sid not in have or c[0][5:]: continue   # only plain Strong's numbers the app uses
        if 'a Part of' in c[1] or 'a Name of' in c[1]: continue
        if AI_MARKS.search(c[7]): continue
        text = clean(c[7], pre == 'G')
        if not text: continue
        # Hebrew senses carry their own gloss first (": lover<br>…") and a cross-note last ("Also means: …"):
        # the outline itself is the same, so keep it once
        text = re.sub(r'^:[^<]*<br>', '', text)
        core = re.sub(r'<br>Also means:.*$', '', text)
        e = lex.setdefault(sid, [])
        if not any(re.sub(r'<br>Also means:.*$', '', x['t']) == core for x in e): e.append({'g': c[6].strip(), 't': core})
    out[pre] = lex
    print(pre, len(lex), 'entries of', sum(1 for h in have if h[0] == pre))
for pre, name in [('G', 'lex-greek'), ('H', 'lex-hebrew')]:
    s = json.dumps(out[pre], ensure_ascii=False, separators=(',', ':'))
    open(f'/tmp/lexbuild/{name}.json', 'w', encoding='utf-8').write(s)
    print(name, len(s.encode()) // 1024, 'KB')
