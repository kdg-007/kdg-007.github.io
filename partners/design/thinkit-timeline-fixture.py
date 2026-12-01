#!/usr/bin/env python3
"""Writes a small ThinkIt Timeline workbook (standard library only): milestones, eras, a source key and a sheet to skip."""
import sys, zipfile
from xml.sax.saxutils import escape

SHEETS = {
    'Milestones': [
        ['Date', 'Title', 'Notes', 'Points', 'Category', 'Source', 'Era'],
        ['2600–2500 BCE*', 'Great Pyramid', 'Built for Khufu at Giza.', 'Limestone; Granite chambers', 'Monuments', 'A', 'Ancient'],
        ['447–432 BCE', 'Parthenon', 'Doric temple on the Acropolis.', 'Pentelic marble', 'Temples', 'A', 'Ancient'],
        ['118–128 CE', 'Pantheon', 'Unreinforced concrete dome.', 'Oculus', 'Temples', 'B', 'Ancient'],
        [1889, 'Eiffel Tower', 'Wrought-iron lattice tower for the World’s Fair.', 'Paris', 'Monuments', 'B', 'Modern'],
        ['1930s', 'Art Deco skyscrapers', '', 'New York', 'Monuments', 'B', 'Modern'],
    ],
    'Eras': [['Era', 'Indicative period', 'Scope'], ['Ancient', '3000 BCE–500 CE', 'Stone and concrete.'], ['Modern', '1800–2000', 'Iron, steel and glass.']],
    'Source key': [['Key', 'Reference', 'URL'], ['A', 'Ancient buildings index', 'https://example.org/a'], ['B', 'Modern buildings index', 'https://example.org/b']],
    'Import instructions': [['Item', 'Guidance'], ['Purpose', 'Test workbook.']],
}

def col(i):
    s = ''
    i += 1
    while i:
        i, r = divmod(i - 1, 26)
        s = chr(65 + r) + s
    return s

def sheet_xml(rows):
    out = []
    for r, row in enumerate(rows, 1):
        cells = []
        for c, v in enumerate(row):
            ref = f'{col(c)}{r}'
            if isinstance(v, (int, float)):
                cells.append(f'<c r="{ref}"><v>{v}</v></c>')
            elif v != '':
                cells.append(f'<c r="{ref}" t="inlineStr"><is><t>{escape(v)}</t></is></c>')
        out.append(f'<row r="{r}">{"".join(cells)}</row>')
    return ('<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
            f'<sheetData>{"".join(out)}</sheetData></worksheet>')

names = list(SHEETS)
with zipfile.ZipFile(sys.argv[1], 'w', zipfile.ZIP_DEFLATED) as z:
    z.writestr('[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
               '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>'
               '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>'
               + ''.join(f'<Override PartName="/xl/worksheets/sheet{i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>' for i in range(len(names)))
               + '</Types>')
    z.writestr('_rels/.rels', '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
               '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>')
    z.writestr('xl/workbook.xml', '<?xml version="1.0" encoding="UTF-8"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" '
               'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>'
               + ''.join(f'<sheet name="{escape(n)}" sheetId="{i + 1}" r:id="rId{i + 1}"/>' for i, n in enumerate(names)) + '</sheets></workbook>')
    z.writestr('xl/_rels/workbook.xml.rels', '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
               + ''.join(f'<Relationship Id="rId{i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet{i + 1}.xml"/>' for i in range(len(names)))
               + '</Relationships>')
    for i, n in enumerate(names):
        z.writestr(f'xl/worksheets/sheet{i + 1}.xml', sheet_xml(SHEETS[n]))
