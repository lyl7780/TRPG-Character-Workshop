"""Prepare a renamed, static Chinese test face from @embedpdf/fonts-sc 1.0.0."""
from fontTools.ttLib import TTFont
from fontTools.fontBuilder import FontBuilder
from fontTools.pens.ttGlyphPen import TTGlyphPen
from fontTools.pens.cu2quPen import Cu2QuPen
from pathlib import Path
from shutil import copyfile

base = Path('tmp/package')
source = TTFont(base/'fonts/NotoSansHans-DemiLight.otf')
cmap = source.getBestCmap()
# Keep every GB2312 character, ASCII and common punctuation available for later edits.
chars = set(range(32,127)) | set(range(0x3000,0x3040)) | set(range(0x2000,0x2060))
for row in range(0xa1,0xf8):
    for col in range(0xa1,0xff):
        chars.update(map(ord,bytes([row,col]).decode('gb2312','ignore')))
chars.update(map(ord,'澈苏遥'))
mapping = {c:cmap[c] for c in sorted(chars) if c in cmap}
order = ['.notdef'] + sorted(set(mapping.values()))
builder = FontBuilder(1000,isTTF=True)
builder.setupGlyphOrder(order)
builder.setupCharacterMap(mapping)
gs = source.getGlyphSet()
glyphs = {}
for name in order:
    pen = TTGlyphPen(None)
    gs[name].draw(Cu2QuPen(pen,1,reverse_direction=True))
    glyphs[name] = pen.glyph()
builder.setupGlyf(glyphs)
builder.setupHorizontalMetrics({name:source['hmtx'][name] for name in order})
builder.setupHorizontalHeader(ascent=900,descent=-120)
builder.setupNameTable({'familyName':'TCW Form SC','styleName':'Regular','fullName':'TCW Form SC Regular',
    'psName':'TCWFormSC-Regular','copyright':source['name'].getDebugName(0),
    'licenseDescription':'SIL Open Font License, Version 1.1'})
builder.setupOS2(sTypoAscender=900,sTypoDescender=-120,usWinAscent=1160,usWinDescent=300)
builder.setupPost()
builder.font['head'].created=builder.font['head'].modified=3800000000
builder.font.recalcTimestamp=False
builder.save('public/form.ttf')
copyfile(base/'LICENSE','public/OFL.txt')
print(len(mapping), 'characters')
