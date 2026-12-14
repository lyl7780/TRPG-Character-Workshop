"""Check the original F1, engine/browser exports and a PDF.js external save."""
from pathlib import Path
from pypdf import PdfReader
import pypdf
import sys

def verify(path, name, story="", sharing=False, inspiration='12', observe='7', note='3', checked=True):
    filled = bool(name) or sharing
    reader = PdfReader(path)
    fields = reader.get_fields()
    expected = {
        'Hero.Name': name,
        'Hero.Observer': '/Yes' if filled and checked else '/Off',
        'Hero.Inspiration': inspiration if filled else '',
        'Hero.Story': story,
        'Skill.Observe': observe if filled else '',
        'Skill.Note': note if filled else ''
    }
    assert set(fields) == set(expected)
    assert not int(fields['Hero.Name'].get('/Ff',0)) & 1
    assert not reader.attachments
    seen = set()
    for page in reader.pages:
        for annotation in page['/Annots']:
            widget=annotation.get_object()
            if widget['/Subtype'] != '/Widget':
                continue
            field=widget.get('/Parent',annotation).get_object()
            key=field['/T']
            assert key not in seen
            seen.add(key)
            assert (fields[key].get('/V') or '') == expected[key], key
            assert (widget.get('/V',field.get('/V')) or '') == expected[key], key
            normal=widget['/AP']['/N']
            if key=='Hero.Observer':
                assert widget['/AS']==expected[key]
                normal=normal[widget['/AS']]
            assert normal.get_data(), key
    assert seen==set(expected)
    if sharing:
        assert not reader.xmp_metadata
        assert all('TCW772' not in str(value) for value in (reader.metadata or {}).values())
        for page in reader.pages:
            assert 'TCW772' not in page.extract_text()
        for marker in ('林澈', 'TCW772', '私密备注'):
            for encoding in ('utf-8','utf-16-be','utf-16-le'):
                code = marker.encode(encoding)
                raw = Path(path).read_bytes()
                assert code not in raw and code.hex().encode() not in raw.lower()
    print(path, len(seen),'widgets OK',name or ('shared' if sharing else 'blank'))

sys.stdout.reconfigure(encoding='utf-8')
print('pypdf',pypdf.__version__)
verify('examples/starlight/pdf/standard.pdf','')
for file in ['filled','browser','edited']:
    verify('output/pdf/'+file+'.pdf', '苏遥' if file=='edited' else '林澈')
assert Path('output/pdf/browser.pdf').read_bytes()==Path('output/pdf/filled.pdf').read_bytes()
verify('output/pdf/share.pdf','',sharing=True)
verify('output/pdf/adjusted.pdf','林澈','在山顶记录星光。')
assert Path('output/pdf/share.pdf').read_bytes()==Path('output/pdf/share-reference.pdf').read_bytes()
journey = Path('output/studio/journey.pdf')
if journey.exists():
    verify('examples/journey/record.pdf','')
    stat = PdfReader(journey).get_fields()['Hero.Inspiration']['/V']
    assert 2 <= int(stat) <= 12
    verify(journey, '苏遥', '山城', inspiration=stat, observe='10', note='1')
conditions = Path('output/studio/conditions.pdf')
if conditions.exists():
    stat = PdfReader(conditions).get_fields()['Hero.Inspiration']['/V']
    assert 3 <= int(stat) <= 18
    verify(conditions, '苏遥', inspiration=stat, observe='12', note='1')
multiple = Path('output/studio/multiple.pdf')
if multiple.exists():
    verify(multiple, '月白', '18', inspiration='3', observe='40', note='12', checked=False)
