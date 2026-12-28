"""Build an original, editable field journal for exercise 08."""
from math import cos, pi, sin
from pathlib import Path
from random import Random

from reportlab.lib.colors import HexColor, white
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.pdfgen.canvas import Canvas

root = Path(__file__).resolve().parents[2]
font = TTFont('TCW', str(root / 'public/form.ttf'))
pdfmetrics.registerFont(font)
c = Canvas(str(Path(__file__).with_name('journal.pdf')),
           pagesize=(595, 842), invariant=True)
c.setTitle('观星手记 · 旅人档案')
c.setAuthor('TRPG 车卡工坊')
ink, sky = HexColor('#153343'), HexColor('#112A40')
blue, dusk = HexColor('#23586C'), HexColor('#43798A')
muted, border = HexColor('#486579'), HexColor('#9BADB2')
paper, tint = HexColor('#FAF8F3'), HexColor('#EAF0EF')
gold, brass = HexColor('#FFDA8F'), HexColor('#855B24')


def label(x, y, text, size=12, color=ink, face='TCW', centered=False):
    if face == 'TCW':
        missing = {ch for ch in text if ord(ch) not in font.face.charWidths}
        if missing:
            raise ValueError(f'Missing glyphs: {missing}')
    c.setFillColor(color)
    c.setFont(face, size)
    (c.drawCentredString if centered else c.drawString)(x, y, text)


def line(x, y, end, color=border, width=0.6):
    c.setStrokeColor(color)
    c.setLineWidth(width)
    c.line(x, y, end, y)


def shape(points, color):
    path = c.beginPath()
    path.moveTo(*points[0])
    for point in points[1:]:
        path.lineTo(*point)
    path.close()
    c.setFillColor(color)
    c.drawPath(path, stroke=0, fill=1)


def star(x, y, r):
    shape([(x + cos(i*pi/4) * r * (0.24 if i % 2 else 0.83),
            y + sin(i*pi/4) * r * (0.24 if i % 2 else 1))
           for i in range(8)], gold)


def heading(y, n, name):
    label(41, y+1, n, 11, brass, 'Helvetica-Bold')
    label(68, y, name, 16)
    line(68 + len(name)*16 + 20, y+5, 554)


def field(key, x, y, w, h=34, length=8):
    c.acroForm.textfield(name=key, x=x, y=y, width=w, height=h,
                         borderWidth=0.7, borderColor=border, textColor=ink,
                         fillColor=white, fontSize=15, maxlen=length, fieldFlags='')


# Hand-drawn skyline and a tiny constellation across the mountain pass.
c.setFillColor(paper)
c.rect(0, 0, 595, 842, stroke=0, fill=1)
c.setFillColor(sky)
c.rect(0, 701, 595, 141, stroke=0, fill=1)
rng = Random(17)
for _ in range(77):
    x, y = rng.uniform(14, 580), rng.uniform(726, 834)
    if x < 251 and y < 819:
        continue
    c.setFillColor(rng.choice([gold, white, dusk]))
    c.circle(x, y, rng.uniform(0.29, 0.95), stroke=0, fill=1)
for r in (57, 62):
    c.setStrokeColor(dusk)
    c.setLineWidth(0.5)
    c.circle(448, 768, r, stroke=1, fill=0)
constellation = [(268, 757), (313, 788), (371, 782), (425, 812),
                 (471, 792), (506, 798), (555, 767)]
c.setStrokeColor(HexColor('#8A986F'))
c.lines([(*a, *b) for a, b in zip(constellation, constellation[1:])])
for (x, y), r in zip(constellation, [3, 5, 4, 8, 4, 4, 6]):
    star(x, y, r)
c.setFillColor(gold)
c.circle(473, 758, 16, stroke=0, fill=1)
c.setFillColor(sky)
c.circle(479, 764, 14.5, stroke=0, fill=1)
shape([(170, 701), (298, 736), (334, 727), (392, 760), (446, 728),
       (484, 737), (532, 718), (595, 746), (595, 701)], dusk)
shape([(202, 701), (353, 750), (402, 717), (445, 736), (494, 713),
       (556, 748), (595, 728), (595, 701)], blue)
shape([(0, 701), (91, 710), (176, 707), (250, 724), (318, 712),
       (388, 727), (425, 709), (490, 717), (576, 735), (595, 732),
       (595, 701)], HexColor('#122536'))
line(0, 701, 595, gold, 2.1)
label(42, 811, 'F I E L D    J O U R N A L     /     0 8', 8.5, gold, 'Helvetica-Bold')
label(40, 759, '观星手记', 36, white)
label(43, 731, '旅人档案    ·    研习记录', 12, gold)

heading(657, '01', '旅人信息')
label(42, 620, '姓名', 12, muted)
label(315, 620, '随行职务', 12, muted)
field('traveller', 42, 569, 252, 38, 48)
field('post', 315, 569, 238, 38, 24)

heading(527, '02', '灵感与预算')
for i, (key, title) in enumerate([('rolled', '采用的骰点'), ('insight', '灵感最终值'), ('budget', '研习点预算')]):
    x = 42 + 177*i
    label(x, 491, title, 12, muted)
    field(key, x, 444, 157)
for i, (key, title) in enumerate([('observer', '观星员'), ('scribe', '抄录员')]):
    x = 42 + 105*i
    c.acroForm.checkbox(name=key, x=x, y=406, size=16, buttonStyle='check',
                        borderColor=border, borderWidth=0.8, fillColor=white,
                        textColor=ink, fieldFlags='')
    label(x+24, 409, title, 11)
label(306, 409, '灵感最终值 × 4 ＝ 研习点预算', 11, muted)

heading(361, '03', '研习项目')
c.setFillColor(tint)
c.roundRect(42, 242, 511, 96, 7, stroke=0, fill=1)
for x, key, title in [(56, 'investigate', '调查最终值'), (181, 'note', '记录最终值'),
                      (306, 'paid', '已花费'), (431, 'remaining', '剩余点数')]:
    label(x, 309, title, 11, muted)
    field(key, x, 257, 108)
label(43, 219, '项目最终值包含基础值。已花费与剩余点数按本次研习点结算。', 10.5, muted)

heading(171, '04', '沿途见闻')
c.acroForm.textfield(name='memo', x=42, y=71, width=511, height=78,
                     borderWidth=0.7, borderColor=border, textColor=ink,
                     fillColor=white, fontSize=12, maxlen=120, fieldFlags='multiline')
star(47, 37, 6)
label(64, 33, 'TRPG 车卡工坊    /    观星手记', 10, muted)
label(497, 33, '01    /    01', 10, brass, 'Helvetica-Bold')
c.showPage()
c.save()
