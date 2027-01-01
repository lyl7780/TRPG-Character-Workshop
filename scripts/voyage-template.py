"""Build the original A4 AcroForm used by the long-text exercise."""
from pathlib import Path
from reportlab.lib.colors import HexColor, white
from reportlab.lib.pagesizes import A4
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.pdfgen import canvas

ROOT = Path(__file__).resolve().parents[1]
pdfmetrics.registerFont(TTFont("Workshop", str(ROOT / "public/form.ttf")))
out = ROOT / "examples/cases/voyage.pdf"
w, h = A4
page = canvas.Canvas(str(out), pagesize=A4, invariant=True)
page.setTitle("航迹手册")
page.setAuthor("TRPG 车卡工坊")
ink = HexColor("#162B39")
teal = HexColor("#065D5B")
muted = HexColor("#485D69")
border = HexColor("#B9CBCF")
wash = HexColor("#EBF6F4")
margin = 42
right = w - margin

def label(x, top, message, size=11, color=ink, end=False):
    page.setFont("Workshop", size)
    page.setFillColor(color)
    if end:
        page.drawRightString(x, h - top, message)
    else:
        page.drawString(x, h - top, message)

def box(x, top, length, height, fill):
    page.setFillColor(fill)
    page.rect(x, h - top - height, length, height, stroke=0, fill=1)

def heading(top, number, title):
    box(margin, top, right-margin, 27, wash)
    label(margin+11, top+18, number+"     "+title, 11, teal)

def field(name, title, x, top, length, height=32, count=80, multiline=False):
    label(x, top, title, 11, muted)
    page.acroForm.textfield(name=name, x=x, y=h-top-height-9, width=length,
        height=height, fillColor=white, borderColor=border, borderWidth=.8,
        textColor=ink, fontSize=13, maxlen=count,
        fieldFlags="multiline" if multiline else "", annotationFlags="print")

box(margin,41,4,16,teal)
label(margin+12,53,"航迹手册   /   01",11,teal)
label(right,53,"雾港水道测绘队",11,muted,True)
box(margin,69,right-margin,.8,border)
label(margin,110,"出航记录",25)
label(right,108,"填写后请与当次航海日志一同保存",10,muted,True)
heading(140,"01","当值船员")
field("Crew","姓名",margin,199,215)
field("Post","船上职务",margin+232,199,right-margin-232)
page.acroForm.checkbox(name="Pilot",x=margin,y=h-284,size=17,buttonStyle="check",
    borderColor=border,fillColor=white,textColor=ink,borderWidth=1,
    checked=False,fieldFlags="",annotationFlags="print")
label(margin+26,280,"担任领航员",11)
heading(313,"02","装备与联络")
field("Equipment","随身物品",margin,371,right-margin)
field("Signals","联络灯号",margin,449,215)
field("Morale","士气",margin+232,449,132)
field("Listen","聆听",margin+381,449,right-margin-381)
heading(528,"03","航行笔记")
label(margin,587,"记录航路、水深与返航情况",11,muted)
label(right,587,"原框上限 48 字符",10,muted,True)
page.acroForm.textfield(name="Notes",x=margin,y=h-674,width=right-margin,
    height=76,fillColor=white,borderColor=border,borderWidth=.8,textColor=ink,
    fontSize=13,maxlen=48,fieldFlags="multiline",annotationFlags="print")
label(margin,702,"若笔记框内有页码提示，请翻至相应附页查看正文。",10,muted)
box(margin,h-59,right-margin,.8,border)
label(margin,h-39,"原创练习   /   航迹手册",10,muted)
label(right,h-39,"第 1 页",10,ink,True)
page.showPage()
page.save()
print(out.name, out.stat().st_size, "bytes")
