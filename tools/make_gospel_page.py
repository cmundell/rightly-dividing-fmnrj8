"""Writes gospel.html, the page The Gospel's Share button links to, from data/gospel.json.
Word for word from the tract "A Heavenly Home", as in the app: nothing here is reworded.
Run from the repository folder: python3 tools/make_gospel_page.py"""
import json, html
SITE = 'https://cmundell.github.io/rightly-dividing-fmnrj8/'
g = json.load(open('data/gospel.json', encoding='utf-8'))
e = html.escape
secs = ''.join(
    f'<section><h3>{e(s["head"])}</h3><blockquote>{e(s["quote"])} <cite>{e(s["ref"])}</cite></blockquote>'
    + ''.join(f'<p>{e(t)}</p>' for t in s['p']) + '</section>' for s in g['sections'])
desc = f'{g["meaning"]} {g["intro"]}' if g.get('meaning') else g['intro']
page = f'''<!doctype html>
<html lang="en"><head><meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<meta name="robots" content="noindex, noarchive" />
<title>{e(g["title"])}</title>
<meta name="description" content="{e(desc)}" />
<meta property="og:type" content="article" />
<meta property="og:title" content="{e(g["title"])}" />
<meta property="og:description" content="{e(desc)}" />
<meta property="og:url" content="{SITE}gospel.html" />
<meta property="og:image" content="{SITE}data/gospel-share.jpg" />
<meta property="og:image:width" content="1200" /><meta property="og:image:height" content="630" />
<meta name="twitter:card" content="summary_large_image" />
<link rel="icon" href="icon-192.png" />
<style>
body {{ margin: 0; background: #f4f1ea; color: #1c2333; font: 17px/1.6 'Segoe UI', system-ui, sans-serif; }}
main {{ max-width: 640px; margin: 0 auto; padding: 28px 20px 40px; background: #fffdf9; min-height: 100vh; box-sizing: border-box; }}
h1 {{ font: 700 34px Cambria, Georgia, serif; margin: 8px 0 2px; text-align: center; color: #1f3a6b; }}
.meaning {{ font: italic 18px Cambria, Georgia, serif; color: #8a6414; text-align: center; margin: 0 0 18px; }}
h2 {{ font: italic 600 22px Cambria, Georgia, serif; color: #1f3a6b; margin: 6px 0; }}
h3 {{ font-size: 18px; color: #1f3a6b; margin: 22px 0 4px; }}
blockquote {{ font: italic 19px/1.55 Cambria, Georgia, serif; color: #162b52; border-left: 3px solid #b8892b; margin: 8px 0 10px; padding: 2px 0 2px 14px; }}
cite {{ font: normal 600 14px 'Segoe UI', system-ui, sans-serif; color: #8a6414; white-space: nowrap; }}
.close {{ font-weight: 600; text-align: center; margin: 24px 0 14px; }}
.film {{ display: flex; align-items: center; gap: 14px; padding: 14px 16px; border: 1px solid #e1dccf; border-radius: 14px; color: #1c2333; text-decoration: none; }}
.play {{ flex: none; width: 44px; height: 44px; border-radius: 50%; background: #1f3a6b; color: #fff; display: grid; place-items: center; }}
.film small {{ display: block; color: #5b6476; }}
</style></head>
<body><main>
<h1>{e(g["title"])}</h1>
{f'<p class="meaning">{e(g["meaning"])}</p>' if g.get("meaning") else ''}
<h2>{e(g["name"])}</h2>
<p>{e(g["intro"])}</p>
{secs}
{f'<p class="close">{e(g["closing"])}</p>' if g.get("closing") else ''}
<a class="film" href="{e(g["film"]["url"])}"><span class="play"><svg viewBox="0 0 24 24" width="22" height="22"><path d="M8 5.5v13l10.5-6.5z" fill="currentColor"/></svg></span>
<span><b>Watch {e(g["film"]["title"])}</b><small>{e(g["film"]["by"])} · YouTube</small></span></a>
</main></body></html>
'''
open('gospel.html', 'w', encoding='utf-8').write(page)
print('gospel.html written')
