"""Build the two editable PDF faces from @embedpdf/fonts-sc 1.0.0 (fontTools 4.69.1)."""
import base64
from hashlib import sha256
import json
from fontTools.ttLib import TTFont
from fontTools.fontBuilder import FontBuilder
from fontTools.pens.ttGlyphPen import TTGlyphPen
from fontTools.pens.cu2quPen import Cu2QuPen
from pathlib import Path
from shutil import copyfile

base = Path('tmp/package')
otf = base / 'fonts/NotoSansHans-DemiLight.otf'
license_file = base / 'LICENSE'
if (sha256(otf.read_bytes()).hexdigest() != 'f3e035dbcb69d828d6b61f9ea42f87f361977252ec398b8afaed484b50723472'
        or sha256(license_file.read_bytes()).hexdigest() != 'cea028c0b5185b804ae79f1eab96ca5ee469d61d44925972a2379430890bbec1'):
    raise ValueError('Unexpected source font or license')
source = TTFont(otf)
cmap = source.getBestCmap()
# Keep all previously supported GB2312 characters, plus middle dots,
# accented names, kana, punctuation, symbols and full-width forms.
chars = set(range(32, 127)) | set(range(0xa0, 0x530))
chars.update(range(0x1e00, 0x1f00))
chars.update(range(0x2000, 0x3100))
chars.update(range(0xff00, 0xffef))
for row in range(0xa1,0xf8):
    for col in range(0xa1,0xff):
        chars.update(map(ord,bytes([row,col]).decode('gb2312','ignore')))
chars.update(map(ord,'澈苏遥'))
basic = chars & cmap.keys()
start, end = 0x3400, 0xa000
extra = (set(range(start, end)) & cmap.keys()) - basic

# Convert each outline only once. The two faces share metrics and outlines.
gs = source.getGlyphSet()
glyphs = {}
for name in ['.notdef'] + sorted({cmap[c] for c in basic | extra}):
    pen = TTGlyphPen(None)
    gs[name].draw(Cu2QuPen(pen,1,reverse_direction=True))
    glyphs[name] = pen.glyph()

def build(filename, family, points):
    # PDF forms use an identity CID and a single ToUnicode value per glyph.
    # If the font reuses a radical's glyph for a Chinese character, pdf-lib
    # can export e.g. ⼈ (U+2F08) as the only mapping for 人 (U+4EBA).
    # Keep every code point independently addressable for external editors.
    mapping = {}
    originals = {name: name for name in ['.notdef'] + sorted({cmap[c] for c in points})}
    used = set()
    for c in sorted(points):
        name = cmap[c]
        if name in used:
            alias = f'alias{c:04X}'
            originals[alias] = name
            name = alias
        used.add(name)
        mapping[c] = name
    order = list(originals)
    assert len(order) == len(points) + 1
    builder = FontBuilder(1000, isTTF=True)
    builder.setupGlyphOrder(order)
    builder.setupCharacterMap(mapping)
    builder.setupGlyf({name: glyphs[ref] for name, ref in originals.items()})
    builder.setupHorizontalMetrics({name: source['hmtx'][ref] for name, ref in originals.items()})
    builder.setupHorizontalHeader(ascent=900, descent=-120)
    builder.setupNameTable({
        'familyName': family, 'styleName': 'Regular', 'fullName': family + ' Regular',
        'psName': family.replace(' ', '') + '-Regular',
        'copyright': source['name'].getDebugName(0),
        'licenseDescription': 'SIL Open Font License, Version 1.1',
    })
    builder.setupOS2(sTypoAscender=900, sTypoDescender=-120, usWinAscent=1160, usWinDescent=300)
    builder.setupPost()
    builder.font['head'].created = builder.font['head'].modified = 3800000000
    builder.font.recalcTimestamp = False
    builder.save(filename)
    print(filename, len(mapping), 'characters', sha256(Path(filename).read_bytes()).hexdigest())

build('public/form.ttf', 'TCW Form SC', basic)
build('public/form-wide.ttf', 'TCW Form Wide SC', basic | extra)
copyfile(license_file, 'public/OFL.txt')

# Each bit describes a code point covered only by the larger face. Choose
# before fetching, without sending any user-supplied text to a font service.
bits = bytearray((end - start) // 8)
for c in extra:
    bits[(c - start) // 8] |= 1 << ((c - start) % 8)
index = {'start': start, 'bits': base64.b64encode(bits).decode('ascii')}
Path('src/formCoverage.json').write_bytes((json.dumps(index, indent=2) + '\n').encode('ascii'))
