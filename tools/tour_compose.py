"""Put new phone screenshots (from tools/tour_capture.py) into the existing tour slides in media/tour.
    python3 tools/tour_compose.py SHOTDIR
Keeps each slide's caption band, replaces the phone picture below it, and draws the gold tap dot.
CAPTIONS rewrites a slide's title (and sub-line) when the app has changed under it."""
import json, sys
from PIL import Image, ImageDraw, ImageFont

TOUR = 'media/tour'
BOLD = '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf'
REG = '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf'
NAVY, GREY, GOLD = (31, 58, 107), (91, 100, 118), (184, 137, 43)
BAND_BG, LOW_BG = (254, 253, 249), (244, 241, 234)
RULE_Y = 324                        # the gold rule under the caption ends here
PX, PY, PW, PH = 156, 348, 499, 1080  # where the phone picture goes (390x844 scaled)

CAPTIONS = {
    44: ('Home', 'Start here each day: continue reading, your reading plan, search, study, your prayer list and memory verses.'),
    48: ('More', 'Old Testament in the New, Study methods, Key words, Journal, Timeline, Settings, How to… and About.'),
}

def wrap(draw, text, font, width):
    words, lines, cur = text.split(), [], ''
    for w in words:
        t = f'{cur} {w}'.strip()
        if draw.textlength(t, font=font) <= width:
            cur = t
        else:
            lines.append(cur)
            cur = w
    return lines + [cur]

def caption(img, title, sub):
    d = ImageDraw.Draw(img)
    tf, sf = ImageFont.truetype(BOLD, 42), ImageFont.truetype(REG, 28.5)
    if sub is None:
        d.rectangle([40, 80, 800, 140], fill=BAND_BG)
    else:
        d.rectangle([40, 80, 800, RULE_Y - 8], fill=BAND_BG)
        for i, line in enumerate(wrap(d, sub, sf, 810 - 106)):
            d.text((54, 142 + i * 39), line, font=sf, fill=GREY)
    d.text((52, 80), title, font=tf, fill=NAVY)

def compose(n, shot, dot):
    img = Image.open(f'{TOUR}/{n:02d}.jpg').convert('RGB')
    d = ImageDraw.Draw(img)
    d.rectangle([0, RULE_Y, 810, 1440], fill=LOW_BG)
    if n in CAPTIONS:
        caption(img, *CAPTIONS[n])
    # a soft edge, then the phone picture with rounded corners and a hairline
    shadow = Image.new('L', (PW + 16, PH + 16), 0)
    ImageDraw.Draw(shadow).rounded_rectangle([8, 10, PW + 8, PH + 10], 22, fill=40)
    from PIL import ImageFilter
    img.paste((205, 198, 184), (PX - 8, PY - 8), shadow.filter(ImageFilter.GaussianBlur(6)))
    pic = Image.open(shot).convert('RGB').resize((PW, PH), Image.LANCZOS)
    mask = Image.new('L', (PW, PH), 0)
    ImageDraw.Draw(mask).rounded_rectangle([0, 0, PW - 1, PH - 1], 20, fill=255)
    img.paste(pic, (PX, PY), mask)
    d = ImageDraw.Draw(img)
    d.rounded_rectangle([PX - 1, PY - 1, PX + PW, PY + PH], 21, outline=(214, 207, 192), width=2)
    if dot:
        x, y = PX + dot[0] * PW / 390, PY + dot[1] * PH / 844
        over = Image.new('RGBA', img.size, (0, 0, 0, 0))
        od = ImageDraw.Draw(over)
        od.ellipse([x - 20, y - 20, x + 20, y + 20], fill=GOLD + (80,), outline=GOLD + (255,), width=4)
        od.ellipse([x - 6, y - 6, x + 6, y + 6], fill=GOLD + (255,))
        img = Image.alpha_composite(img.convert('RGBA'), over).convert('RGB')
    img.save(f'{TOUR}/{n:02d}.jpg', quality=80, progressive=True)

if __name__ == '__main__':
    src = sys.argv[1]
    meta = json.load(open(f'{src}/steps.json'))
    for k, v in sorted(meta.items(), key=lambda kv: int(kv[0])):
        compose(int(k), f'{src}/{int(k):02d}.png', v.get('dot'))
        print('slide', k)
