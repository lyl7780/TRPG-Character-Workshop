"""Rebuild the original interactive Mist Mail exercise, using the bundled OFL font."""
from math import cos, sin, pi
from pathlib import Path
from reportlab.lib.colors import HexColor, white
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.pdfgen.canvas import Canvas

root = Path(__file__).resolve().parents[2]
font = TTFont("TCW", str(root / "public/form.ttf"))
pdfmetrics.registerFont(font)
c = Canvas(str(Path(__file__).with_name("mist-mail.pdf")), pagesize=(595, 842), invariant=True)
c.setAuthor("TRPG Character Workshop")
c.setTitle("雾海来信 · 航海手记")
ink, teal, mist, rust, sky, gold, pale, edge = map(HexColor, [
    "#142F3A", "#136864", "#65888B", "#9F4326",
    "#BADBD1", "#F9BC76", "#FAF8EF", "#90ADA7"])


def label(x, y, text, size=12, color=ink, face="TCW"):
    if face == "TCW":
        for ch in text:
            if ord(ch) not in font.face.charWidths:
                raise ValueError(f"Missing glyph: {ch}")
    c.setFillColor(color)
    c.setFont(face, size)
    c.drawString(x, y, text)


def line(x, y, a, b, color=edge, width=.8):
    c.setLineWidth(width)
    c.setStrokeColor(color)
    c.line(x, y, a, b)


def rect(x, y, w, h, color):
    c.setFillColor(color)
    c.rect(x, y, w, h, fill=1, stroke=0)


def poly(color, *points):
    p = c.beginPath()
    p.moveTo(*points[0])
    for xy in points[1:]:
        p.lineTo(*xy)
    p.close()
    c.setFillColor(color)
    c.drawPath(p, stroke=0, fill=1)


def field(key, caption, x, y, width, length, height=37):
    label(x, y+height+10, caption)
    c.acroForm.textfield(name=key, x=x, y=y, width=width, height=height, maxlen=length,
                         fontSize=14, fillColor=white, borderColor=edge, borderWidth=.7,
                         textColor=ink, fieldFlags="multiline" if height > 50 else "")


def heading(top, n, zh, en):
    rect(40, top-5, 27, 22, teal)
    label(47, top+1, n, 11, white, "Helvetica-Bold")
    label(78, top-1, zh, 17)
    label(166, top, en, 9, teal, "Helvetica-Bold")
    line(278, top+5, 555, top+5)


def swell(x, y, w, h, color, width):
    c.setStrokeColor(color)
    c.setLineWidth(width)
    c.bezier(x, y, x+w*.38, y+h, x+w*.62, y-h, x+w, y)


rect(0, 0, 595, 842, pale)
rect(0, 690, 595, 152, ink)
# A gull carries a folded letter over the moonlit sea.
c.setFillColor(gold)
c.circle(469, 773, 44, stroke=0, fill=1)
for i in range(15):
    y = 698+i*4.1
    x = 194+13*i
    swell(x, y, 595-x, 10+2*i, [teal, mist, sky][i % 3], .75)
for x, y, w in [(309, 797, 63), (347, 789, 50), (555, 808, 24), (507, 795, 51)]:
    line(x, y, x+w, y, mist, .9)
poly(white, (332, 799), (398, 773), (421, 753), (401, 741))
poly(sky, (332, 799), (388, 764), (401, 741), (408, 746))
poly(white, (354, 725), (407, 758), (435, 761), (447, 752),
     (429, 751), (407, 738), (385, 742))
poly(white, (402, 754), (439, 807), (514, 823), (454, 790), (420, 749))
poly(sky, (420, 749), (443, 799), (514, 823), (454, 790))
poly(rust, (441, 758), (459, 750), (443, 751))
c.setFillColor(ink)
c.circle(434, 757, 1.7, stroke=0, fill=1)
c.saveState()
c.translate(454, 749)
c.rotate(-12)
rect(-21, -26, 42, 26, pale)
line(-21, 0, 0, -15, rust, 1.2)
line(21, 0, 0, -15, rust, 1.2)
c.setFillColor(rust)
c.circle(0, -14, 3, stroke=0, fill=1)
c.restoreState()
label(40, 807, "M I S T   M A I L     /     0 1", 10, gold, "Helvetica-Bold")
label(38, 755, "雾海来信", 38, white)
label(41, 719, "航海手记     /     寄往潮汐之间", 13, sky)
heading(645, "01", "值守记录", "ON WATCH")
field("name", "姓名", 40, 548, 218, 50)
label(287, 595, "值守班次")
for key, text, x in [("day", "白班", 287), ("night", "夜班", 361)]:
    c.acroForm.checkbox(name=key, x=x, y=558, size=16, borderWidth=.8,
                        buttonStyle="check", borderColor=edge, fillColor=white,
                        textColor=teal, fieldFlags="")
    label(x+22, 561, text, 13)
field("sight", "辨向", 455, 548, 100, 8)
heading(497, "02", "海上见闻", "INCOMING MAIL")
field("story", "收到的来信", 40, 400, 194, 100)
field("beacon", "航标", 251, 400, 145, 100)
field("friend", "同行人", 413, 400, 142, 100)
label(40, 376, "港口领取的便笺没有航标。", 10, teal)
heading(328, "03", "回信手稿", "THE REPLY")
field("reply", "写下回信", 40, 115, 515, 160, 155)
label(480, 280, "160", 10, teal, "Helvetica-Bold")
label(504, 280, "字以内", 10, teal)
line(40, 89, 555, 89)
label(40, 61, "每一封信都值得等待", 12, teal)
label(40, 41, "TRPG CHARACTER WORKSHOP     /     MIST MAIL", 8, ink, "Helvetica-Bold")
for i in range(5):
    swell(276+i*7, 47+i*5, 189-i*11, 17, mist, .8)
# Postal cancellation at the foot of the letter.
c.saveState()
c.translate(522, 54)
c.rotate(12)
c.setStrokeColor(rust)
for radius in [23, 29]:
    c.circle(0, 0, radius, stroke=1, fill=0)
for i in range(24):
    a = i*pi/12
    line(25*cos(a), 25*sin(a), 27*cos(a), 27*sin(a), rust, 1)
label(-13, -5, "雾海", 13, rust)
line(-12, 11, 12, 11, rust)
line(-12, -10, 12, -10, rust)
c.restoreState()
c.showPage()
c.save()
