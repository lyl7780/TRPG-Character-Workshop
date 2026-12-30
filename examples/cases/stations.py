"""Exercise 11. Choose --revised for the changed project or --open for the extension kit."""
from argparse import ArgumentParser
from pathlib import Path

from reportlab.lib.colors import HexColor, white
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.pdfgen.canvas import Canvas

parser = ArgumentParser()
variant = parser.add_mutually_exclusive_group()
variant.add_argument('--revised', action='store_true')
variant.add_argument('--open', action='store_true')
args = parser.parse_args()
name = 'stations-open' if args.open else 'stations-revised' if args.revised else 'stations'
root = Path(__file__).resolve().parents[2]
font = TTFont('TCW', str(root / 'public/form.ttf'))
pdfmetrics.registerFont(font)
c = Canvas(str(Path(__file__).with_name(name + '.pdf')), pagesize=(595, 842), invariant=True)
c.setAuthor('TRPG 车卡工坊')
c.setTitle('双港手册 · 分站研习')
ink, quiet, line, paper, green, warm, gold, blue = map(HexColor, [
    '#123643', '#425F68', '#96AFB6', '#FAFAF5', '#166857', '#9D4E30', '#FBD39A', '#4A858E'])


def label(x, y, text, size=12, color=ink, face='TCW'):
    if face == 'TCW':
        for ch in text:
            if ord(ch) not in font.face.charWidths:
                raise ValueError(f'Missing glyph: {ch}')
    c.setFont(face, size)
    c.setFillColor(color)
    c.drawString(x, y, text)


def field(name, x, y, width, length=8):
    c.acroForm.textfield(name=name, x=x, y=y, width=width, height=30, maxlen=length,
                         fontSize=15, fillColor=white, borderColor=line, borderWidth=.7,
                         textColor=ink, fieldFlags='')


def stroke(a, b, x, y, color=line, width=.7):
    c.setStrokeColor(color)
    c.setLineWidth(width)
    c.line(a, b, x, y)


def poly(color, *vertices):
    path = c.beginPath()
    path.moveTo(*vertices[0])
    for v in vertices[1:]:
        path.lineTo(*v)
    path.close()
    c.setFillColor(color)
    c.drawPath(path, fill=1, stroke=0)


def lamp(x, y, scale):
    c.saveState()
    c.translate(x, y)
    c.scale(scale, scale)
    poly(paper, (-10, 0), (-5, 40), (5, 40), (10, 0))
    poly(blue, (-8, 14), (-7, 22), (7, 28), (8, 20))
    c.setFillColor(gold)
    c.rect(-5, 42, 10, 8, fill=1, stroke=0)
    poly(gold, (-8, 51), (0, 58), (8, 51))
    stroke(-8, 40, 8, 40, paper, 1.8)
    stroke(-2, 2, -2, 10, ink, 3)
    c.restoreState()


# Two lanterns and a plotted course across the channel.
c.setFillColor(paper)
c.rect(0, 0, 595, 842, fill=1, stroke=0)
c.setFillColor(ink)
c.rect(0, 709, 595, 133, fill=1, stroke=0)
c.setFillColor(gold)
c.circle(432, 789, 28, fill=1, stroke=0)
for i in range(3):
    start = 338+11*i
    stroke(start, 804-5*i, start+45, 804-5*i, blue, 1.1)
poly(HexColor('#26566A'), (220, 709), (306, 747), (342, 760), (388, 748),
     (451, 766), (496, 759), (561, 778), (595, 789), (595, 709))
poly(blue, (232, 709), (331, 747), (419, 739), (531, 757), (595, 758), (595, 709))
for i in range(15):
    x = 321+(i*79) % 194
    y = 713+(i*13) % 24
    stroke(x, y, x+9+(i*23) % 19, y, HexColor('#83B0B1'), .7)
c.setDash(3, 4)
c.setStrokeColor(gold)
c.setLineWidth(1.25)
c.bezier(304, 746, 352, 684, 473, 770, 551, 762)
c.setDash()
poly(ink, (165, 709), (241, 741), (297, 754), (339, 723), (352, 709))
poly(ink, (481, 709), (511, 746), (544, 764), (583, 763), (595, 771), (595, 709))
lamp(283, 749, 1.05)
lamp(555, 762, .74)
for x, y in [(334, 728), (386, 727), (475, 750)]:
    c.setFillColor(gold)
    c.circle(x, y, 2.6, fill=1, stroke=0)
label(38, 810, 'H A R B O U R    L O G   /   1 1', 10, gold, 'Helvetica-Bold')
label(37, 764, '双港手册', 33, white)
label(39, 734, '分站记录    /    研习与任务', 12, gold)

label(38, 665, '旅人姓名', 14)
field('traveller', 113, 654, 236, 60)
label(373, 671, '两站分别记录，研习点独立使用。', 11, quiet)
label(373, 652, '两站的任务和投入一起计入本领。', 11, quiet)


def station(prefix, top, title, number, color):
    c.setFillColor(color)
    c.roundRect(39, top-3, 24, 22, 4, fill=1, stroke=0)
    label(45, top+4, number, 10, white, 'Helvetica-Bold')
    label(74, top, title, 17, color)
    stroke(153, top+6, 556, top+6)
    label(40, top-30, '手记', 11, quiet)
    field(prefix+'Note', 40, top-70, 515, 80)
    label(40, top-98, '随行任务', 11, quiet)
    field(prefix+'Task', 40, top-137, 111, 30)
    for j, (task, name) in enumerate([('scout', '踏勘'), ('guide', '领航')]):
        x = 165+60*j
        c.acroForm.checkbox(name=prefix+'_'+task, x=x, y=top-129, size=14,
                            borderWidth=.7, buttonStyle='check', borderColor=line,
                            fillColor=white, textColor=ink, fieldFlags='')
        label(x+19, top-126, name, 11)
    for j, (part, name) in enumerate([('budget', '研习预算'), ('paid', '已花费'), ('remaining', '剩余')]):
        x = 301+j*88
        label(x, top-98, name, 11, quiet)
        field(prefix+'_'+part, x, top-137, 78)


station('dawn', 606, '晨湾登记', '01', green)
station('dusk', 420, '暮港登记', '02', warm)
label(40, 230, '旅途本领', 17)
stroke(121, 236, 556, 236)
c.setFillColor(HexColor('#E7F0ED'))
c.roundRect(40, 142, 515, 65, 7, fill=1, stroke=0)
for i, (part, name) in enumerate([('chart', '测绘'), ('sail', '航行')]):
    x = 59+i*257
    label(x, 169, name, 15)
    field(part, x+60, 159, 160)
if args.open:
    label(40, 111, '测绘与航行的基础值取自本次规则组合，任务与研习点另计。', 11, quiet)
    label(40, 90, '任务栏填写实际选择。选择其他任务时，踏勘和领航两项都不勾选。', 11, quiet)
elif args.revised:
    label(40, 111, '测绘基础为 1，航行基础为 2。两站踏勘各增加 1 点测绘。', 11, quiet)
    label(40, 90, '晨湾领航增加 1 点航行，暮港领航增加 2 点航行。暮港测绘最多投入 2 点。', 11, quiet)
else:
    label(40, 106, '测绘基础为 1，航行基础为 2。每次选择踏勘或领航，分别为对应的本领增加 1 点。', 11, quiet)
stroke(40, 63, 555, 63)
label(40, 32, 'TRPG 车卡工坊    /    双港手册', 10, quiet)
label(507, 32, '01  /  01', 10, green, 'Helvetica-Bold')
c.showPage()
c.save()
