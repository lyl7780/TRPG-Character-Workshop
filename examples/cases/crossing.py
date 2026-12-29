"""Generate exercise 10 or its migration variants with --variant port / rates."""
from argparse import ArgumentParser
from math import sin
from pathlib import Path

from reportlab.lib.colors import HexColor, white
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.pdfgen.canvas import Canvas

parser = ArgumentParser()
parser.add_argument('--variant', choices=['base', 'port', 'rates'], default='base')
variant = parser.parse_args().variant
name = 'crossing' + ('' if variant == 'base' else '-' + variant)
root = Path(__file__).resolve().parents[2]
face = TTFont('TCW', str(root / 'public/form.ttf'))
pdfmetrics.registerFont(face)
c = Canvas(str(Path(__file__).with_name(name + '.pdf')), pagesize=(595, 842), invariant=True)
c.setAuthor('TRPG 车卡工坊')
c.setTitle('渡口行记 · 随行记录')
ink, muted, line, rust = map(HexColor, ['#152F49', '#425976', '#93ADBD', '#98411E'])
sky, water, surf, sand = map(HexColor, ['#1B374B', '#255572', '#679BA9', '#FFCE96'])
paper, tint = map(HexColor, ['#FAF9F3', '#EBF0EF'])


def label(x, y, text, size=12, color=ink, font='TCW', center=False):
    if font == 'TCW':
        for ch in text:
            if ord(ch) not in face.face.charWidths:
                raise ValueError(f'Missing glyph: {ch}')
    c.setFont(font, size)
    c.setFillColor(color)
    (c.drawCentredString if center else c.drawString)(x, y, text)


def rule(x, y, end, color=line, width=0.6):
    c.setStrokeColor(color)
    c.setLineWidth(width)
    c.line(x, y, end, y)


def section(y, index, title):
    label(39, y+1, index, 11, rust, 'Helvetica-Bold')
    label(66, y, title, 16)
    rule(84+16*len(title), y+5, 556)


def field(name, x, y, w, h=29, length=8):
    c.acroForm.textfield(name=name, x=x, y=y, width=w, height=h, maxlen=length,
                         fontSize=15, fillColor=white, borderColor=line,
                         borderWidth=0.7, textColor=ink, fieldFlags='')


def polygon(color, *points):
    path = c.beginPath()
    path.moveTo(*points[0])
    for point in points[1:]:
        path.lineTo(*point)
    path.close()
    c.setFillColor(color)
    c.drawPath(path, fill=1, stroke=0)


c.setFillColor(paper)
c.rect(0, 0, 595, 842, stroke=0, fill=1)
c.setFillColor(sky)
c.rect(0, 706, 595, 136, stroke=0, fill=1)
# A hand-drawn estuary at sunset. All marks are original vector shapes.
c.setFillColor(sand)
c.circle(463, 777, 32, stroke=0, fill=1)
for x, y, w in [(317, 793, 20), (335, 800, 14), (489, 815, 19), (510, 807, 12)]:
    c.setStrokeColor(sand)
    c.setLineWidth(0.9)
    c.bezier(x-w/2, y, x-w*.3, y+1, x-1, y-1, x, y-3)
    c.bezier(x, y-3, x+1, y, x+w*.24, y+1, x+w*.5, y)
polygon(HexColor('#496C7A'), (259, 750), (315, 767), (357, 760),
        (388, 770), (439, 755), (507, 778), (551, 770), (595, 787), (595, 741))
polygon(water, (222, 706), (295, 752), (354, 740), (456, 749),
        (595, 763), (595, 706))
for i in range(5):
    y = 711+i*6
    path = c.beginPath()
    path.moveTo(280, y)
    for x in range(281, 597, 3):
        path.lineTo(x, y+1.6*sin(.053*x+i*.72))
    c.setLineWidth(0.5)
    c.setStrokeColor(surf)
    c.drawPath(path)
for i, width in enumerate([33, 21, 14, 22, 13]):
    rule(463-width/2+sin(i)*5, 743-4*i, 463+width/2+sin(i)*5, sand, 1.4)
polygon(sky, (150, 706), (262, 762), (297, 751), (310, 736), (356, 711), (397, 706))
polygon(sky, (502, 706), (546, 722), (568, 744), (595, 748), (595, 706))
polygon(sand, (394, 748), (417, 784), (417, 748))
polygon(paper, (421, 776), (436, 748), (421, 748))
polygon(ink, (384, 745), (445, 745), (435, 737), (393, 737))
rule(388, 744, 443, sand, 1.1)
label(39, 809, 'P A S S A G E    /    1 0', 10, sand, 'Helvetica-Bold')
label(38, 763, '渡口行记', 32, white)
label(40, 731, '随行记录    /    语言与研习', 12, sand)

section(670, '01', '旅人档案')
identity = [('traveller', '姓名', 50), ('note', '旅途代号', 40)]
if variant == 'port':
    identity.append(('port', '目的港', 50))
width = 249 if len(identity) == 2 else 161
for i, (key, title, length) in enumerate(identity):
    x = 40+i*(width+(17 if len(identity) == 2 else 16))
    label(x, 642, title, 11, muted)
    field(key, x, 601, width, 33, length)
section(563, '02', '通行语言')
label(40, 537, '已选语言', 11, muted)
field('languages', 40, 495, 515, 33, 100)
for i, (key, title) in enumerate([('coast', '海湾语'), ('ridge', '山岭语'),
                                   ('river', '河谷语'), ('sand', '沙原语'), ('reed', '泽地语')]):
    x = 41+111*i
    c.acroForm.checkbox(name=key, x=x, y=460, size=16, buttonStyle='check',
                         borderColor=line, borderWidth=0.8, fillColor=white,
                         textColor=ink, fieldFlags='')
    label(x+24, 463, title, 11)
section(414, '03', '出行本领')
c.setFillColor(tint)
c.roundRect(40, 329, 515, 66, 6, fill=1, stroke=0)
for x, key, title in [(55, 'interpret', '传译'), (322, 'guide', '向导')]:
    label(x, 357, title, 15)
    field(key, x+64, 345, 154, 34)
section(285, '04', '点数与工时')
for i, title in enumerate(['预算', '已花费', '剩余']):
    label(217+133*i, 254, title, 11, muted, center=True)
for y, pool, title in [(201, 'study', '研习点'), (153, 'hours', '工时')]:
    label(44, y+9, title, 13)
    for i, metric in enumerate(['budget', 'paid', 'remaining']):
        field(pool+'_'+metric, 158+133*i, y, 118, 32)
rule(40, 131, 555)
rate = 1 if variant == 'rates' else 2
label(40, 103, f'每投入 1 点研习点，同时花费 {rate} 工时。', 11, muted)
hint = ('每 5 点传译会为向导增加 1 点。' if variant == 'rates' else
        '再次进入行前准备时，已确认的语言和研习记录会保留。')
label(40, 81, hint, 11, muted)
rule(40, 61, 555)
label(40, 31, 'TRPG 车卡工坊    /    渡口行记', 10, muted)
label(504, 31, '01   /   01', 10, rust, 'Helvetica-Bold')
c.showPage()
c.save()
