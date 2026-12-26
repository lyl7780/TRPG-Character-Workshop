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
verify('output/pdf/wide.pdf','蘇瀾·Éva','南湾 · 木栈桥尽头的蓝色信箱')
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

shared_tables = Path('output/studio/custom-tables.pdf')
if shared_tables.exists():
    verify(shared_tables,'晴岚','流云、晨雾',inspiration='2',observe='6',note='')

author = Path('output/studio/journey-author.pdf')
if author.exists():
    verify(author,'陆桥','雾港',inspiration='9',observe='7',note='2')

form = Path('output/studio/journey-form.pdf')
if form.exists():
    verify(form,'陆桥','雾港',inspiration='9',observe='7',note='3')

graded = Path('output/studio/graded.pdf')
if graded.exists():
    verify(graded,'青槐','望山镇',inspiration='9',observe='7',note='3')

derived = Path('output/studio/derived.pdf')
if derived.exists():
    stat = PdfReader(derived).get_fields()['Hero.Inspiration']['/V']
    assert 2 <= int(stat) <= 12
    verify(derived, '青槐', '望山镇', inspiration=stat, observe='2', note='-1')

rolls = Path('output/studio/table-rolls.pdf')
if rolls.exists():
    verify(rolls, '白舟', inspiration='6', observe='7', note='17', checked=False)

branches = Path('output/studio/branches.pdf')
if branches.exists():
    verify(branches, '溪桥', inspiration='7', observe='1', note='10', checked=False)

lookup = Path('output/studio/lookup.pdf')
if lookup.exists():
    verify(lookup, '行舟', '一枚罗盘', inspiration='6', observe='1', note='3')

settlement = Path('output/studio/settlement.pdf')
if settlement.exists():
    verify(settlement, '澄霁', '1', inspiration='2', observe='6', note='1', checked=False)

grouped = Path('output/studio/grouped-purchase.pdf')
if grouped.exists():
    verify(grouped, '云石', '3', inspiration='5', observe='5', note='3', checked=False)

groups = Path('output/studio/choice-groups.pdf')
if groups.exists():
    verify(groups, '晴川', '风灯、绷带、夹板', inspiration='1', observe='2', note='2', checked=False)
exclusions = Path('output/studio/exclusions.pdf')
if exclusions.exists():
    verify(exclusions, '南星', '长杖、绳梯、头灯', inspiration='4', observe='2', note='4')
prerequisites = Path('output/studio/prerequisites.pdf')
if prerequisites.exists():
    verify(prerequisites, '小满', '夜行、听雷', inspiration='1', observe='4', note='1', checked=False)
thresholds = Path('output/studio/thresholds.pdf')
if thresholds.exists():
    verify(thresholds, '清野', '远望、留力', inspiration='12', observe='4', note='5', checked=False)
tagged = Path('output/studio/tagged-dice.pdf')
if tagged.exists():
    verify(tagged, '星禾', '交辉', inspiration='14', observe='7', note='7')
deck = Path('output/studio/deck.pdf')
if deck.exists():
    verify(deck, '夏林', '水壶、毯子', inspiration='7', observe='水壶、毯子', note='', checked=False)
weighted = Path('output/studio/weighted.pdf')
if weighted.exists():
    verify(weighted, '海青', '海玻璃、琥珀', inspiration='8', observe='8', note='贝壳')
swap = Path('output/studio/swap.pdf')
if swap.exists():
    verify(swap, '玉衡', '黑曜、白玉', inspiration='12', observe='12', note='青金', checked=False)

# PDF-lib also produces hierarchical field names. The name is shared across
# two pages and the second one has a nonzero crop origin and a 90° rotation.
mapped = Path('output/studio/mapped.pdf')
if mapped.exists():
    doc = PdfReader(mapped)
    fields = doc.get_fields()
    assert len(doc.pages) == 3 and doc.pages[1].rotation == 90
    assert list(doc.pages[1].cropbox) == [30, 70, 430, 650]
    score = fields['Core.Score']['/V']
    assert 2 <= int(score) <= 12 and int(fields['Core.Score']['/Ff']) & 1
    expected = {'Core.Name': '苏遥', 'Core.Score': score, 'Core.Role': '/Yes'}
    assert len(fields['Core.Name']['/Kids']) == 2
    found = {key: [] for key in expected}
    for number, page in enumerate(doc.pages, start=1):
        for annotation in page.get('/Annots', []):
            widget = annotation.get_object()
            parent = widget
            parts = []
            while True:
                if '/T' in parent:
                    parts.insert(0, parent['/T'])
                if '/Parent' not in parent:
                    break
                parent = parent['/Parent']
            key = '.'.join(parts)
            value = expected.get(key, '')
            assert (fields[key].get('/V') or '') == value, key
            direct = widget.get('/Parent', annotation).get_object()
            assert (widget.get('/V', direct.get('/V')) or '') == value, key
            if key in expected:
                found[key].append(number)
                normal = widget['/AP']['/N']
                if key == 'Core.Role':
                    assert widget['/AS'] == value
                    normal = normal[value]
                assert normal.get_data(), key
    assert found == {'Core.Name': [1, 2], 'Core.Score': [1], 'Core.Role': [1]}
    print(mapped, 'shared fields, rotation and appearances OK')

# Authored with Studio's PDF-to-components tool and played in a clean profile.
batch = Path('output/studio/batch-form.pdf')
if batch.exists():
    doc = PdfReader(batch)
    fields = doc.get_fields()
    assert len(doc.pages) == 2 and doc.pages[1].rotation == 90
    roll = fields['Roll']['/V']
    assert 2 <= int(roll) <= 12 and int(fields['Roll']['/Ff']) & 1
    expected = {'Traveler.Name': '云杉', 'Roll': roll, 'Tag': '西岸', 'Details': '',
                'Mark.1': '/Yes', 'Mark.2': '/Off', 'Mark.3': '/Yes'}
    assert bool(int(fields['Traveler.Name']['/Ff']) & 2)
    for key, value in expected.items():
        field = fields[key]
        assert (field.get('/V') or '') == value, key
        assert len(field['/Kids']) == (2 if key == 'Traveler.Name' else 1)
        for ref in field['/Kids']:
            widget = ref.get_object()
            normal = widget['/AP']['/N']
            if key.startswith('Mark.'):
                assert widget['/AS'] == value
                normal = normal[value]
            assert normal.get_data(), key
    print(batch, 'batch mapping, mixed fields and shared appearances OK')

# Both distributions of the gem worksheet have one widget per field.
def verify_gems(path, name='', main='', accent='', shine='', selected=()):
    pdf = PdfReader(path)
    assert len(pdf.pages) == 1 and not pdf.attachments
    fields = pdf.get_fields()
    expected = {'character_name': name, 'main_gems': main, 'accent_gem': accent, 'shine': shine}
    for kind in ('pair', 'accent'):
        for gem in ('violet', 'moon', 'jade', 'lapis', 'obsidian'):
            key = kind + '_' + gem
            expected[key] = '/Yes' if key in selected else '/Off'
    assert set(fields) == set(expected)
    assert '宝石匣' in pdf.pages[0].extract_text()
    seen = set()
    for ref in pdf.pages[0]['/Annots']:
        widget = ref.get_object()
        assert widget['/Subtype'] == '/Widget'
        field = widget.get('/Parent', ref).get_object()
        key = field['/T']
        assert key not in seen
        seen.add(key)
        value = expected[key]
        assert (fields[key].get('/V') or '') == value, key
        assert (widget.get('/V', field.get('/V')) or '') == value, key
        assert not int(fields[key].get('/Ff', 0)) & 1
        normal = widget['/AP']['/N']
        if fields[key]['/FT'] == '/Btn':
            assert widget['/AS'] == value and set(normal) == {'/Yes', '/Off'}, key
            normal = normal[value]
        assert normal.get_data(), key
    assert seen == set(expected)
    print(path, len(seen), 'widgets OK', name or 'blank')


verify_gems('examples/cases/gems.pdf')
pair = Path('output/studio/gems-pair.pdf')
empty = Path('output/studio/gems-empty.pdf')
if pair.exists() or empty.exists():
    verify_gems(pair, '青屿', '黑曜、白玉', '青金', '12',
                ('pair_obsidian', 'pair_jade', 'accent_lapis'))
    verify_gems(empty, '青屿', '白玉、青金', '', '7', ('pair_jade', 'pair_lapis'))
