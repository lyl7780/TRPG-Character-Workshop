"""Check the original F1, engine/browser exports and a PDF.js external save."""
from pathlib import Path
from io import BytesIO
from pypdf import PdfReader, PdfWriter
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

# Pool settlement must agree with both the form tree and visible widgets.
def verify_journal(path, numbers=None):
    doc = PdfReader(path)
    assert len(doc.pages) == 1 and not doc.attachments
    assert '观星手记' in doc.pages[0].extract_text()
    fields = doc.get_fields()
    expected = dict.fromkeys(['traveller', 'post', 'memo', 'rolled', 'insight', 'investigate',
                              'note', 'budget', 'paid', 'remaining'], '')
    expected.update(observer='/Off', scribe='/Off')
    if numbers:
        assert int(numbers['paid']) + int(numbers['remaining']) == int(numbers['budget'])
        expected.update(traveller='青屿', post='抄录员', scribe='/Yes', rolled='9', insight='9')
        expected.update(numbers)
    assert set(fields) == set(expected)
    seen = set()
    for ref in doc.pages[0]['/Annots']:
        widget = ref.get_object()
        assert widget['/Subtype'] == '/Widget'
        field = widget.get('/Parent', ref).get_object()
        name = field['/T']
        assert name not in seen
        seen.add(name)
        value = expected[name]
        assert (fields[name].get('/V') or '') == value, name
        assert (widget.get('/V', field.get('/V')) or '') == value, name
        assert not int(fields[name].get('/Ff', 0)) & 1
        normal = widget['/AP']['/N']
        if fields[name]['/FT'] == '/Btn':
            assert widget['/AS'] == value
            normal = normal[value]
        assert normal.get_data(), name
    assert seen == set(expected)
    print(path, len(seen), 'widgets OK', 'filled' if numbers else 'blank')


def verify_editor_cmap(path):
    import re
    doc = PdfReader(path)
    fonts = doc.trailer['/Root']['/AcroForm']['/DR']['/Font']
    generated = [fonts[k] for k in fonts if k.startswith('/TCWForm')]
    assert len(generated) == 1
    mapping = generated[0]['/ToUnicode'].get_data().decode('ascii')
    char_to_code = {int(cp, 16): cid for cid, cp in re.findall(r'<([0-9A-F]{4})> <([0-9A-F]{4})>', mapping)}
    text = '人月木山日水火文金青⼈'
    assert len({char_to_code[ord(ch)] for ch in text}) == len(text)
    return char_to_code


def verify_editor_save(path):
    # Check the new appearance stream as well as /V. Saving the text alone
    # can succeed even if the reader substitutes a box for 人 (or a radical).
    codes = verify_editor_cmap(path)
    writer = PdfWriter(clone_from=path)
    changes = {'traveller': '新人', 'remaining': '15'}
    writer.update_page_form_field_values(None, changes, auto_regenerate=False)
    stream = BytesIO()
    writer.write(stream)
    stream.seek(0)
    edited = PdfReader(stream)
    fields = edited.get_fields()
    assert fields['paid']['/V'] == '16'
    seen = set()
    for ref in edited.pages[0]['/Annots']:
        widget = ref.get_object()
        name = widget.get('/Parent', ref).get_object()['/T']
        if name in changes:
            text = changes[name]
            assert fields[name]['/V'] == text
            encoded = ''.join(codes[ord(ch)] for ch in text)
            data = widget['/AP']['/N'].get_data()
            assert ('<' + encoded.lower() + '>').encode('ascii') in data.lower()
            seen.add(name)
    assert seen == set(changes)
    print(path, 'external form edit and saved appearances OK')


verify_journal('examples/cases/journal.pdf')
refund = Path('output/studio/journal-refund.pdf')
surplus = Path('output/studio/journal-surplus.pdf')
if refund.exists() or surplus.exists():
    verify_journal(refund, dict(investigate='4', note='35', budget='36', paid='36', remaining='0',
                                memo='月亮落下时，山道的尽头亮起了一盏灯。'))
    verify_journal(surplus, dict(investigate='2', note='17', budget='36', paid='16', remaining='20'))
    verify_editor_save(surplus)
for path in ['output/pdf/filled.pdf', 'output/pdf/wide.pdf']:
    verify_editor_cmap(path)
    print(path, 'independent Unicode mappings OK')


def verify_expedition(path, role=None):
    doc = PdfReader(path)
    assert len(doc.pages) == 1 and not doc.attachments
    assert '旅团调令' in doc.pages[0].extract_text()
    fields = doc.get_fields()
    expected = dict.fromkeys(['traveller', 'role', 'survey', 'note'], '')
    if role:
        expected.update(traveller='青屿', role=role,
                        survey='15' if role == '勘察员' else '12',
                        note='5' if role == '勘察员' else '6')
    for pool, values in [('general', (2, 2, 0)), ('special', (3, 3, 0)),
                         ('office', (1, 1, 0)),
                         ('hours', (4, 4, 0) if role == '勘察员' else (4, 2, 2))]:
        skip = (not role or (pool == 'special' and role == '记录员')
                or (pool == 'office' and role == '勘察员'))
        for metric, value in zip(['budget', 'paid', 'remaining'], values):
            expected[pool+'_'+metric] = '' if skip else str(value)
    assert set(fields) == set(expected)
    seen = set()
    for ref in doc.pages[0]['/Annots']:
        widget = ref.get_object()
        field = widget.get('/Parent', ref).get_object()
        name = field['/T']
        assert name not in seen
        seen.add(name)
        assert (fields[name].get('/V') or '') == expected[name], name
        assert (widget.get('/V', field.get('/V')) or '') == expected[name], name
        assert not int(fields[name].get('/Ff', 0)) & 1
        normal = widget['/AP']['/N'].get_data()
        assert normal, name
        if not expected[name]:
            import re
            # An empty value must not hide a previous value in its appearance.
            assert not re.search(rb'(<[0-9a-fA-F]+>|\\([^)]+\\))\\s*Tj', normal), name
    assert seen == set(expected)
    print(path, len(seen), 'widgets OK', role or 'blank')


verify_expedition('examples/cases/expedition.pdf')
before = Path('output/studio/expedition-observer.pdf')
after = Path('output/studio/expedition-scribe.pdf')
if before.exists() or after.exists():
    verify_expedition(before, '勘察员')
    verify_expedition(after, '记录员')


def verify_crossing(path, choice=None):
    """Check the value tree, widget appearances and multilingual selection order."""
    doc = PdfReader(path)
    assert len(doc.pages) == 1 and not doc.attachments
    text = doc.pages[0].extract_text()
    rate = 1 if choice in ('migrated', 'growth') or 'crossing-rates' in str(path) else 2
    assert '渡口行记' in text and f'同时花费 {rate} 工时' in text
    if rate == 1:
        assert '每 5 点传译会为向导增加 1 点' in text
    keep = choice == 'keep'
    values = dict.fromkeys(['traveller', 'note', 'languages', 'interpret', 'guide'], '')
    if choice:
        values.update(traveller='青屿', note='北风' if keep else '青鹭',
                      languages='海湾语、河谷语、' + ('山岭语' if keep else '沙原语'),
                      interpret='9' if keep else '8', guide='4' if keep else '5')
    for pool, amount in [('study', '3'), ('hours', '6')]:
        for metric in ['budget', 'paid', 'remaining']:
            values[pool+'_'+metric] = ('0' if metric == 'remaining' else amount) if choice else ''
    if choice == 'repaired' or 'crossing-port' in str(path):
        assert '目的港' in text
        values.update(port='星湾' if choice else '')
    if choice in ('migrated', 'growth'):
        values.update(interpret='10', guide='7', hours_paid='3', hours_remaining='3')
    if choice == 'growth':
        values.update(interpret='15', guide='8')
    flags = ['coast', 'ridge', 'river', 'sand', 'reed']
    checked = {'coast', 'river', 'ridge' if keep else 'sand'} if choice else set()
    for key in flags:
        values[key] = '/Yes' if key in checked else '/Off'
    verify_editable_widgets(doc, path, values, flags, choice)


def verify_editable_widgets(doc, path, values, flags, choice):
    fields = doc.get_fields()
    assert set(fields) == set(values)
    seen = set()
    for ref in doc.pages[0]['/Annots']:
        widget = ref.get_object()
        field = widget.get('/Parent', ref).get_object()
        key = field['/T']
        assert key not in seen
        seen.add(key)
        assert widget['/Subtype'] == '/Widget'
        assert not int(fields[key].get('/Ff', 0)) & 1
        assert (fields[key].get('/V') or '') == values[key], key
        assert (widget.get('/V', field.get('/V')) or '') == values[key], key
        normal = widget['/AP']['/N']
        if key in flags:
            assert widget['/AS'] == values[key], key
            normal = normal[widget['/AS']]
        assert normal.get_data(), key
    assert seen == set(values)
    print(path, len(seen), 'widgets OK', choice or 'blank')


verify_crossing('examples/cases/crossing.pdf')
verify_crossing('examples/cases/crossing-port.pdf')
verify_crossing('examples/cases/crossing-rates.pdf')
cancel = Path('output/studio/crossing-cancel.pdf')
keep = Path('output/studio/crossing-keep.pdf')
if cancel.exists() or keep.exists():
    verify_crossing(cancel, 'cancel')
    verify_crossing(keep, 'keep')

migrated = Path('output/studio/crossing-migration.pdf')
repaired = Path('output/studio/crossing-repair.pdf')
if migrated.exists() or repaired.exists():
    verify_crossing(migrated, 'migrated')
    verify_crossing(repaired, 'repaired')

growth = Path('output/studio/growth-crossing.pdf')
trial_growth = Path('output/studio/growth-trial.pdf')
grown_budget = Path('output/studio/growth-journal.pdf')
if growth.exists() or trial_growth.exists() or grown_budget.exists():
    verify_crossing(growth, 'growth')
    verify_crossing(trial_growth, 'growth')
    verify_journal(grown_budget, dict(investigate='4', note='35', insight='10', budget='40', paid='36',
                                      remaining='4', memo='月亮落下时，山道的尽头亮起了一盏灯。'))

checked_growth = Path('output/studio/checked-growth.pdf')
checked_trial = Path('output/studio/checked-trial.pdf')
if checked_growth.exists() or checked_trial.exists():
    for output in [checked_growth, checked_trial]:
        verify_journal(output, dict(investigate='6', note='36', insight='13', budget='52', paid='36',
                                    remaining='16', memo='月亮落下时，山道的尽头亮起了一盏灯。'))

campaign_growth = Path('output/studio/campaign-growth.pdf')
if campaign_growth.exists():
    verify_journal(campaign_growth, dict(investigate='4', note='35', insight='13', budget='52', paid='36',
                                         remaining='16', memo='月亮落下时，山道的尽头亮起了一盏灯。'))

def verify_stations(path, outcome=None):
    """Check both independent budgets, the printed rule and the task widgets."""
    doc = PdfReader(path)
    assert len(doc.pages) == 1 and not doc.attachments
    text = doc.pages[0].extract_text()
    assert all(phrase in text for phrase in ('双港手册', '晨湾登记', '暮港登记', '旅途本领'))
    revised = 'stations-revised' in str(path)
    combined = 'stations-open' in str(path) or 'extension-' in str(path)
    if combined:
        assert '取自本次规则组合' in text and '踏勘和领航两项都不勾选' in text
    else:
        assert ('暮港领航增加 2 点航行' if revised else '分别为对应的本领增加 1 点') in text
    keep = not combined and outcome in ('player', 'keep')
    values = dict(traveller='青屿', chart='7' if keep else '4',
                  sail='3' if keep else '7' if revised else '6')
    if combined:
        values.update(chart='9' if outcome == 'upgrade' else '8',
                      sail='7' if outcome == 'lamp' else '8')
    flags = []
    for prefix, budget, note, scout in [
            ('dawn', '2', '灯塔外的浅滩', True),
            ('dusk', '3', '潮水转向' if keep else '潮水向东', keep)]:
        values[prefix + 'Note'] = note
        other = prefix == 'dusk' and outcome == 'lamp'
        values[prefix + 'Task'] = '守灯' if other else '踏勘' if scout else '领航'
        values[prefix + '_budget'] = values[prefix + '_paid'] = budget
        values[prefix + '_remaining'] = '0'
        for task, check in [('scout', scout), ('guide', not scout and not other)]:
            key = prefix + '_' + task
            flags.append(key)
            values[key] = '/Yes' if outcome and check else '/Off'
    if not outcome:
        values.update({key: '' for key in values if key not in flags})
    verify_editable_widgets(doc, path, values, flags, outcome)


verify_stations('examples/cases/stations.pdf')
verify_stations('examples/cases/stations-revised.pdf')
verify_stations('examples/cases/stations-open.pdf')
combination_files = {s: Path('output/studio/extension-' + s + '.pdf')
                     for s in ('player', 'lamp', 'upgrade')}
if any(p.exists() for p in combination_files.values()):
    for outcome, path in combination_files.items():
        verify_stations(path, outcome)
station_files = {s: Path('output/studio/stations-' + s + '.pdf')
                 for s in ('cancel', 'keep', 'player', 'revised')}
if any(p.exists() for p in station_files.values()):
    for outcome, path in station_files.items():
        verify_stations(path, outcome)


def verify_mist_mail(path, outcome=None):
    doc = PdfReader(path)
    assert len(doc.pages) == 1 and not doc.attachments
    assert '雾海来信' in doc.pages[0].extract_text()
    values = dict(name='', sight='', story='', beacon='', friend='', reply='',
                  day='/Off', night='/Off')
    if outcome:
        story, beacon, friend, sight, reply = {
            'day': ('鸥羽信封', '白塔', '守塔人', '5', '我会沿着羽毛的方向寻找那座岛。'),
            'night': ('午夜铃声', '回声浮标', '领航员', '5', '两短一长，愿你也听到我的回音。'),
            'manual': ('港口便笺', '', '邮差', '2', '一封普通的回信，请寄往港口。')
        }[outcome]
        values.update(name='白露', story=story, beacon=beacon, friend=friend, sight=sight, reply=reply)
        values['night' if outcome == 'night' else 'day'] = '/Yes'
    verify_editable_widgets(doc, path, values, ['day', 'night'], outcome)
    assert int(doc.get_fields()['reply']['/Ff']) & (1 << 12)


verify_mist_mail('examples/cases/mist-mail.pdf')
mail_files = {s: Path('output/studio/mist-mail-' + s + '.pdf') for s in ('day', 'night', 'manual')}
if any(path.exists() for path in mail_files.values()):
    for outcome, path in mail_files.items():
        verify_mist_mail(path, outcome)


def verify_voyage(path, mode):
    reader=PdfReader(path)
    fields=reader.get_fields()
    actual={k: f.get('/V') or '' for k,f in fields.items()}
    count={'blank':1, 'long':2, 'many':3, 'share':1}[mode]
    assert len(reader.pages)==count
    assert len(actual)==7+count
    canonical=reader.trailer['/Root']['/AcroForm']
    if mode!='blank':
        assert not canonical.get('/NeedAppearances')
        assert actual['Listen']=='4' and actual['Pilot']=='/Yes'
        assert int(fields['Listen']['/Ff']) & 1
    seen=set()
    for i,page in enumerate(reader.pages):
        for ref in page.get('/Annots',[]):
            widget=ref.get_object()
            if widget['/Subtype']!='/Widget':
                continue
            chain=[widget]
            while '/Parent' in chain[-1]:
                chain.append(chain[-1]['/Parent'].get_object())
            key='.'.join(str(n['/T']) for n in reversed(chain) if '/T' in n)
            assert key not in seen and key in fields, key
            assert any(n.indirect_reference==fields[key].indirect_reference for n in chain), key
            value=next((n.get('/V') for n in chain if '/V' in n), None)
            assert (value or '')==actual[key], key
            normal=widget['/AP']['/N']
            if fields[key]['/FT']=='/Btn':
                assert widget['/AS']==value
                normal=normal[value]
            assert normal.get_data(), key
            if i:
                assert key=='TCW_Appendix_1_'+str(i)
                flags=int(fields[key]['/Ff'])
                assert flags & 4096 and not (flags & 1)
                assert len(page['/Annots'])==1
            seen.add(key)
    assert seen==set(actual)
    if mode=='blank':
        assert all(v in ('','/Off') for v in actual.values())
    if mode=='share':
        for name in ['Crew','Post','Equipment','Signals','Notes']:
            assert not actual[name]
        raw=Path(path).read_bytes()
        for text in ('黎照','夜航笔记','防水灯、绳尺','回到雾港','领航员'):
            for encoding in ('utf-8','utf-16-be','utf-16-le'):
                data=text.encode(encoding)
                assert data not in raw and data.hex().encode('ascii') not in raw.lower(), text
    if mode in ('long','many'):
        keys=['TCW_Appendix_1_'+str(i) for i in range(1,count)]
        original=('夜航笔记\n'+'\n'.join('第'+str(i)+'段，涨潮时靠近南侧，沿白塔灯光穿过浅滩。' for i in range(1,17))+'\n终点，回到雾港。'
                  if mode=='long' else '\n'.join('第 '+str(i)+' 段。' for i in range(1,50)))
        assert ''.join(actual[k] for k in keys)==original
        assert actual['Notes']==('详见第 2 页' if mode=='long' else '详见第 2-3 页')
        # Write through a second PDF implementation, then check the glyphs in
        # the new appearance as well as the form tree and untouched neighbour.
        codes=verify_editor_cmap(path)
        writer=PdfWriter(clone_from=path)
        changed='晴空归航'
        writer.update_page_form_field_values(None,{keys[0]:changed},auto_regenerate=False)
        buffer=BytesIO()
        writer.write(buffer)
        buffer.seek(0)
        updated=PdfReader(buffer)
        current=updated.get_fields()
        for key in actual:
            assert (current[key].get('/V') or '')==(changed if key==keys[0] else actual[key])
        annotation=updated.pages[1]['/Annots'][0].get_object()
        assert annotation.get('/V',annotation.get('/Parent').get_object().get('/V'))==changed
        encoded=''.join(codes[ord(ch)] for ch in changed).lower().encode('ascii')
        assert encoded in annotation['/AP']['/N'].get_data().lower()
    print(path,len(actual),'widgets OK',mode)

verify_voyage('examples/cases/voyage.pdf','blank')
for kind in ['long','many','share']:
    file='output/studio/voyage-'+kind+'.pdf'
    if Path(file).exists():
        verify_voyage(file,kind)
