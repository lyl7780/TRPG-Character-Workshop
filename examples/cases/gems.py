"""Rebuild the original, fillable gem worksheet from the Studio example."""
import json
import math
from pathlib import Path

from reportlab.lib.colors import HexColor, white
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.pdfgen.canvas import Canvas

root = Path(__file__).resolve().parents[2]
data = json.loads((root / 'templates/studio.json').read_text('utf-8'))['swapDeck']
stones = data['tables'][0]['rows']
bonus = {e['source']: e['add'] for e in data['rules']['effects'] if e['field'] == 'pair'}
font = TTFont('TCW', str(root / 'public/form.ttf'))
pdfmetrics.registerFont(font)

paper = HexColor('#FCF9F2')
ink, deep = HexColor('#183B40'), HexColor('#0A353C')
muted, border = HexColor('#526C6A'), HexColor('#9FAFAA')
line, pale = HexColor('#D3DAD1'), HexColor('#E2ECE5')
gold, brass = HexColor('#F9D58A'), HexColor('#987238')
c = Canvas(str(Path(__file__).with_name('gems.pdf')), pagesize=(595, 842), invariant=True)
c.setTitle('宝石匣 · 饰品记录卡')
c.setAuthor('TRPG 车卡工坊')


def label(x, y, text, size=12, color=ink, face='TCW', align='left'):
    if face == 'TCW':
        missing = {ch for ch in text if ord(ch) not in font.face.charWidths}
        if missing:
            raise ValueError(f'Missing glyphs: {missing}')
    c.setFillColor(color)
    c.setFont(face, size)
    draw = c.drawCentredString if align == 'center' else c.drawString
    draw(x, y, text)


def rule(x, y, end, color=line, thickness=0.7):
    c.setStrokeColor(color)
    c.setLineWidth(thickness)
    c.line(x, y, end, y)


def polygon(points, fill, edge=None):
    path = c.beginPath()
    path.moveTo(*points[0])
    for point in points[1:]:
        path.lineTo(*point)
    path.close()
    c.setFillColor(fill)
    if edge:
        c.setLineWidth(0.65)
        c.setStrokeColor(edge)
    c.drawPath(path, stroke=bool(edge), fill=1)


def star(x, y, size):
    polygon([(x + math.cos(i*math.pi/4)*size*(0.22 if i%2 else 0.78),
              y + math.sin(i*math.pi/4)*size*(0.22 if i%2 else 1))
             for i in range(8)], gold)


def stone(x, y, radius, palette, sides=6, angle=0, width=0.82, outline=white):
    c.saveState()
    c.translate(x, y)
    c.rotate(angle)
    c.scale(width, 1)
    outer = [(radius*math.sin(2*math.pi*i/sides), radius*math.cos(2*math.pi*i/sides))
             for i in range(sides)]
    inner = [(a*0.54, b*0.54) for a,b in outer]
    colors = [HexColor('#'+s) for s in palette.split()]
    for i in range(sides):
        polygon([outer[i-1], outer[i], inner[i]], colors[(i+1)%4])
        polygon([inner[i], inner[i-1], outer[i-1]], colors[(i+3)%4])
    polygon(inner, colors[4], outline)
    c.setLineWidth(0.7)
    c.setStrokeColor(outline)
    c.lines([(*p,*outer[i-1]) for i,p in enumerate(outer)])
    c.restoreState()


def field(key, title, x, y, width, limit):
    label(x, y+54, title, 12, muted)
    c.acroForm.textfield(name=key, x=x, y=y, width=width, height=39,
                         borderWidth=0.7, borderColor=border, textColor=ink,
                         fillColor=white, fontSize=14, maxlen=limit, fieldFlags='')


c.setFillColor(paper)
c.rect(0, 0, 595, 842, stroke=0, fill=1)
c.setFillColor(deep)
c.rect(0, 694, 595, 148, stroke=0, fill=1)
rule(0, 694, 595, gold, 2.5)
label(43, 794, 'G E M    A R C H I V E      /      0 1', 10, gold, 'Helvetica-Bold')
label(40, 734, '宝石匣', 39, white)
c.setStrokeColor(brass)
c.setLineWidth(1)
c.line(180, 732, 180, 759)
label(200, 740, '饰品记录卡', 16, gold)
c.setStrokeColor(HexColor('#488078'))
c.setLineWidth(0.6)
for r in [52, 58]:
    c.circle(459, 768, r)
rule(341, 768, 391, brass)
rule(527, 768, 560, brass)
for point in [(364,768,6), (402,787,4), (513,743,8), (535,792,5), (459,826,5), (459,710,5)]:
    star(*point)
stone(459, 768, 44, '126D76 4AC7BC 21777D ABE5D5 279C94', 8, -16, 0.76, gold)
star(476, 792, 8)
star(442, 752, 4)

field('character_name', '角色名', 43, 593, 331, 48)
field('shine', '光泽总值', 396, 593, 156, 8)
field('main_gems', '主石', 43, 511, 331, 60)
field('accent_gem', '配石', 396, 511, 156, 24)
label(43, 462, '宝石清单', 18)
rule(136, 469, 552, border)
c.setFillColor(white)
c.roundRect(43, 108, 509, 331, 8, stroke=0, fill=1)
c.setFillColor(pale)
c.roundRect(43, 404, 509, 35, 8, stroke=0, fill=1)
c.rect(43, 404, 509, 12, stroke=0, fill=1)
label(64, 416, '宝石', 11)
for x,text in [(323,'单颗光泽'), (419,'主石'), (501,'配石')]:
    label(x, 416, text, 11, ink, align='center')
cuts = {
    'violet': ('7846A1 B996DD 9361C0 D5C0EE AB7FCE',6,-12,0.84),
    'moon': ('6796B5 B4DAEB 8CB5D1 E1F0F0 B3DBEB',10,12,0.86),
    'jade': ('6BA895 BEE2C4 98B8A2 D0EDDB A9D6BE',8,22.5,0.86),
    'lapis': ('11407D 4885BE 1C549D 79B5D2 2863A5',6,28,0.94),
    'obsidian': ('192D40 506378 34475B 8192A3 233546',4,0,0.82),
}
for i,row in enumerate(stones):
    y=374-i*59
    key=row['id']
    if i:
        rule(59, y+29.5, 536)
    stone(77, y, 19, *cuts[key])
    label(111, y+3, row['name'], 14)
    label(111, y-14, row['description'], 10, muted)
    label(323, y-5, '+'+str(bonus[key]), 14, ink, 'Helvetica-Bold', 'center')
    for x,group in [(419,'pair'), (501,'accent')]:
        c.acroForm.checkbox(name=group+'_'+key, x=x-9, y=y-9, size=18, buttonStyle='check',
                            borderColor=border, borderWidth=0.8, fillColor=white,
                            textColor=deep, fieldFlags='')
c.setStrokeColor(border)
c.setLineWidth(0.7)
c.roundRect(43, 108, 509, 331, 8, stroke=1, fill=0)
label(43, 82, '只统计最终采用的主石和配石。未取得配石时，配石栏留空。', 10.5, muted)
rule(43, 58, 552)
label(43, 34, 'TRPG 车卡工坊    /    宝石匣', 10, muted)
label(489, 34, '01     /     01', 10, brass, 'Helvetica-Bold')
c.showPage()
c.save()
