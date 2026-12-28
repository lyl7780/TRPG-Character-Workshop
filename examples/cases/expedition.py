"""Regenerate the original one-page form for the conditional funding exercise."""
from math import cos, pi, sin
from pathlib import Path

from reportlab.lib.colors import HexColor, white
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.pdfgen.canvas import Canvas

root = Path(__file__).resolve().parents[2]
face = TTFont('TCW', str(root / 'public/form.ttf'))
pdfmetrics.registerFont(face)
c = Canvas(str(Path(__file__).with_suffix('.pdf')), pagesize=(595, 842), invariant=True)
c.setAuthor('TRPG 车卡工坊')
c.setTitle('旅团调令 · 岗位与训练')
ink, muted, line = map(HexColor, ['#193F3A', '#486458', '#93ABA0'])
forest, spruce, sea = map(HexColor, ['#123D39', '#285E52', '#559887'])
gold, rust = map(HexColor, ['#FFCF89', '#995125'])
paper, tint = map(HexColor, ['#FCF9F1', '#E8EFE8'])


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


def heading(y, n, text):
    label(39, y+1, n, 11, rust, 'Helvetica-Bold')
    label(66, y, text, 16)
    rule(84+16*len(text), y+5, 556)


def field(name, x, y, w, h=30, length=8):
    c.acroForm.textfield(name=name, x=x, y=y, width=w, height=h, maxlen=length,
                         fontSize=15, fillColor=white, borderColor=line,
                         borderWidth=0.7, textColor=ink, fieldFlags='')


c.setFillColor(paper)
c.rect(0, 0, 595, 842, stroke=0, fill=1)
c.setFillColor(forest)
c.rect(0, 710, 595, 132, stroke=0, fill=1)
# Draw contours and a surveyed route independently of the form widgets.
c.saveState()
clip = c.beginPath()
clip.rect(215, 710, 380, 132)
c.clipPath(clip, fill=0, stroke=0)
for cx, cy, depth, slope in [(375, 761, 14, -0.11), (604, 868, 12, 0.18)]:
    for j in range(depth):
        contour = c.beginPath()
        for i in range(113):
            angle = 2*pi*i/112
            r = (13+8*j)*(1+0.08*cos(4*angle+j/10)+0.2*sin(3*angle))
            x, y = r*cos(angle)*1.46, r*sin(angle)*0.85
            (contour.moveTo if i == 0 else contour.lineTo)(cx+x, cy+y+slope*x)
        contour.close()
        c.setStrokeColor(spruce if j % 4 else HexColor('#387765'))
        c.setLineWidth(0.6 if j % 4 else 1)
        c.drawPath(contour)
c.restoreState()
points = [(253, 739), (302, 783), (361, 768), (424, 810), (472, 762)]
c.setStrokeColor(gold)
c.setLineWidth(1.3)
c.setDash(3, 3)
c.lines([(*a, *b) for a, b in zip(points, points[1:])])
c.setDash()
for x, y in points:
    c.setFillColor(forest)
    c.circle(x, y, 4, fill=1, stroke=1)
    c.setFillColor(gold)
    c.circle(x, y, 1.1, fill=1, stroke=0)
c.saveState()
c.translate(523, 774)
c.rotate(-17)
c.setLineWidth(0.75)
c.setStrokeColor(gold)
c.setFillColor(forest)
c.circle(0, 0, 32, fill=1, stroke=1)
for i in range(32):
    c.rotate(360/32)
    c.line(0, 24 if i % 4 == 0 else 28, 0, 32)
for i in range(4):
    length = 29 if i % 2 == 0 else 20
    for side, color in [(-1, gold), (1, sea)]:
        shape = c.beginPath()
        shape.moveTo(0, 0)
        shape.lineTo(6*side, 6)
        shape.lineTo(0, length)
        shape.close()
        c.setFillColor(color)
        c.drawPath(shape, stroke=0, fill=1)
    c.rotate(90)
label(0, 38, 'N', 9, gold, 'Helvetica-Bold', center=True)
c.restoreState()
label(41, 812, 'E X P E D I T I O N     /     0 9', 9, gold, 'Helvetica-Bold')
label(38, 761, '旅团调令', 36, white)
label(41, 734, '远行分队    ·    岗位与训练', 12, gold)
rule(0, 710, 595, gold, 2.5)

heading(664, '01', '旅团档案')
label(40, 633, '姓名', 12, muted)
label(308, 633, '随行岗位', 12, muted)
field('traveller', 40, 587, 249, 35, 50)
field('role', 308, 587, 247, 35, 24)

heading(544, '02', '训练成果')
for x, key, text, base in [(40, 'survey', '勘察', 10), (308, 'note', '记录', 5)]:
    c.setFillColor(tint)
    c.roundRect(x, 450, 247, 71, 6, stroke=0, fill=1)
    label(x+15, 490, text, 16)
    label(x+15, 466, '基础值  '+str(base), 10.5, muted)
    label(x+103, 480, '最终值', 11, muted)
    field(key, x+148, 467, 83, 36)

heading(408, '03', '点数收支')
columns = [('budget', '预算'), ('paid', '已花费'), ('remaining', '剩余点数')]
c.setFillColor(spruce)
c.rect(40, 351, 515, 34, stroke=0, fill=1)
label(56, 363, '点数池', 12, white)
for i, (_, title) in enumerate(columns):
    label(231+126*i, 363, title, 12, white, center=True)
for j, (pool, name) in enumerate([('general', '通用点'), ('special', '专修点'),
                                  ('office', '文书点'), ('hours', '工时')]):
    bottom = 300-j*51
    if j % 2 == 0:
        c.setFillColor(tint)
        c.rect(40, bottom, 515, 51, stroke=0, fill=1)
    label(56, bottom+20, name, 13)
    for i, (metric, _) in enumerate(columns):
        field(pool+'_'+metric, 180+126*i, bottom+10, 102, 31)
rule(40, 147, 555)
label(40, 117, '空白表示当前岗位未启用该池。剩余点数为 0 表示已用完。', 11, muted)
label(40, 94, '换岗时保留通用点。可在工坊的购点明细中核对每笔投入和退回。', 11, muted)
rule(40, 67, 555, line)
label(40, 37, 'TRPG 车卡工坊    /    旅团调令', 10, muted)
label(504, 37, '01   /   01', 10, rust, 'Helvetica-Bold')
c.showPage()
c.save()
