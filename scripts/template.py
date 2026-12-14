"""Generate the original F1 AcroForm. End users only need the packaged template."""
import sys
from pathlib import Path
from reportlab.pdfgen.canvas import Canvas
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.lib.colors import HexColor, white
pdfmetrics.registerFont(TTFont('TCW','public/form.ttf'))
journey = '--journey' in sys.argv
name = '远行手记' if journey else '星灯档案'
target = Path('examples/journey/record.pdf' if journey else 'examples/starlight/pdf/standard.pdf')
target.parent.mkdir(parents=True,exist_ok=True)
c=Canvas(str(target),pagesize=(595,842),invariant=True)
c.setTitle(name + ' · 角色卡')
c.setAuthor('TRPG 车卡工坊')
ink=HexColor('#153932' if journey else '#162537')
gold=HexColor('#ffcf79')
muted=HexColor('#496178')
line=HexColor('#93a6b8')
def label(x,y,s,size=13,color=ink,font='TCW'):
    c.setFillColor(color)
    c.setFont(font,size)
    c.drawString(x,y,s)
def section(y,title):
    label(44,y,title,16)
    c.setStrokeColor(line)
    c.line(164,y+5,551,y+5)
def field(key,title,x,y,w,h=38):
    label(x,y+h+10,title,12,muted)
    c.acroForm.textfield(name=key,x=x,y=y,width=w,height=h,borderWidth=0.8,
        borderColor=line,textColor=ink,fillColor=white,fontSize=14,
        maxlen=120 if h>40 else 24,fieldFlags='multiline' if h>40 else '')
c.setFillColor(ink)
c.rect(0,710,595,132,fill=1,stroke=0)
label(44,794,'J O U R N E Y    /    0 1' if journey else 'S T A R L I G H T    /    0 1',11,gold,'Helvetica-Bold')
label(42,742,name,34,white)
label(426,750,'旅行者 / 角色卡' if journey else '天文台 / 角色卡',16,gold)
c.setStrokeColor(gold)
for x,y,r in [(330,778,13),(300,754,4),(362,798,5),(380,760,3)]:
    c.line(x-r,y,x+r,y)
    c.line(x,y-r,x,y+r)
section(656,'01   基本资料')
field('Hero.Name','姓名',44,558,304)
field('Hero.Inspiration','灵感',372,558,179)
c.acroForm.checkbox(name='Hero.Observer',x=45,y=504,size=22,buttonStyle='check',borderColor=line,fillColor=white,textColor=ink,fieldFlags='')
label(80,509,'观星员',14)
section(445,'02   研习成果')
field('Skill.Observe','调查' if journey else '观测',44,345,242)
field('Skill.Note','记录',310,345,241)
section(287,'03   个人档案')
field('Hero.Story','故乡' if journey else '背景',44,105,507,121)
c.line(44,72,551,72)
label(44,46,'TRPG 车卡工坊    /    ' + name + (' ' if journey else '   1.0.0'),11,muted)
label(502,46,'01   /   01',10,muted)
c.showPage()
c.save()

