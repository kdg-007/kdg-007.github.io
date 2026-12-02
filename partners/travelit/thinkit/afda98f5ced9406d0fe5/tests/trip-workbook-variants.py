"""Synthetic OOXML only: a trip workbook laid out the way people write them (title banner above the header,
alternative column names, date ranges like "05–06 Dec"). No user data or real bookings."""
import sys,zipfile
from xml.sax.saxutils import escape
def cell(ref,value,style=None):
    s=f' s="{style}"' if style else ''
    if isinstance(value,str):return f'<c r="{ref}"{s} t="inlineStr"><is><t>{escape(value)}</t></is></c>'
    return f'<c r="{ref}"{s}><v>{value}</v></c>'
def row(n,values,styles=None,start=0):
    return f'<row r="{n}">'+''.join(cell(f'{chr(65+start+i)}{n}',v,(styles or {}).get(i)) for i,v in enumerate(values) if v!='')+'</row>'
date,time,dur={3:1},{4:2},{2:3}
activity=['<row r="1">'+cell('A1','SAMPLE VALLEY | 05–07 DECEMBER 2026 | REV 2')+cell('M1','GANTT · TARGET TIMES')+'</row>',
  row(2,['Code','Activity','Duration','Date','Start','Finish','Type','Predecessor','Place ID','Check','Details / contingency','Cost (₱)'])]
plan=[('1.01','Drive to the first town',4/24,46361,3.5/24,'Transport','PX01','Leave early. | Map: https://example.org/m1'),
      ('1.02','Breakfast stop',0.75/24,46361,7.5/24,'Meal','PX02','Cash only.'),
      ('2.01','Heritage walk',2/24,46362,9/24,'Tour','PX02','Guide-led.'),
      ('3.01','Drive home',5/24,46363,8/24,'Transport','PX01','')]
if len(sys.argv)>2 and sys.argv[2]=='busy':  # one long day: fourteen stops, each with a few lines of notes
    long='Sample note about parking and timing; check opening hours; carry cash; keep the child seat ready | Map: https://example.org/busy'
    plan=[(f'1.{k+1:02d}',f'Busy day stop {k+1}',0.75/24,46361,(4+k)/24,['Transport','Meal','Tour'][k%3],f'PB{k%6}',long) for k in range(14)]+plan[2:]
    busy_places=[row(4+k,[f'Close place {k+1}',15.5+k*0.0004,121.0+k*0.0003,f'PB{k}','Sight','','','','']) for k in range(6)]
for i,(code,title,d,day,start,kind,place,notes) in enumerate(plan,3):
    activity.append(row(i,[code,title,d,day,start,start+d,kind,'',place,'OK',notes,0],{2:3,3:1,4:2,5:2}))
busy_places=globals().get('busy_places',[])
sheets={
 'Activity':activity,
 'Cost Estimate':[row(1,['Category','Item / basis','Estimated cost (₱)','Notes','Activity Code','Date','Confirmed paid (₱)']),
                  row(2,['Tour','Guided walk','1200','Sample','2.01',46362,600],{5:1}),row(3,['Meals','Breakfast stop',500,'Sample','1.02',46361,0],{5:1}),
                  '<row r="5">'+cell('B5','TOTAL PLANNED')+'<c r="C5"><f>SUM(C2:C3)</f><v>1700</v></c></row>',
                  '<row r="6">'+cell('B6','REMAINING PROVISION')+'<c r="C6"><f>C5-G2</f><v>1100</v></c></row>'],
 'Hotels & Bookings':[row(1,['Date(s)','Reservation / service','Location','Contact','Status','Details to confirm','Budget (₱)','Source / booking link']),
                      row(2,['05–06 Dec','Sample Inn','Town centre','Front desk','CONFIRMED','Check-in after 14:00',3000,'Sample']),
                      row(3,['06–07 Dec','Sample Lodge','Hill road','Front desk','NOT BOOKED','Reserve family room',2500,'Sample'])],
 'Places & Maps':[row(1,['Place','Latitude','Longitude','Place ID','Category','Navigation note','Coordinate source URL','Address','Map link','Contact','Hours / access']),
                  row(2,['Sample town','','','PX01','Origin','Start and finish','','Sample town','https://example.org/p1']),
                  row(3,['Sample café',15.5,121.0,'PX02','Dining','Opens 07:00','https://example.org/s2','Main road','https://example.org/p2','0900 000 0000','07:00–21:00'])]+busy_places,
 'Packing List':[row(1,['Category','Item','Quantity','Notes','Status']),row(2,['Documents','IDs','1 set','Keep handy','Not packed'])],
 'Review & Decisions':[row(1,['Priority','Scope','Issue / finding','Required decision or verification','Status']),row(2,['HIGH','Lodge','Room not booked.','Reserve a family room.','OPEN'])],
 'Sources & Import Guide':[row(1,['Topic','Source / instruction','URL / evidence']),row(2,['Lodge','Sample listing','https://example.org/lodge'])],
 'Trip Summary':[row(1,['Date / metric','Plan / value','Status / instruction']),row(2,['Trip','Sample Valley | Rev 2','Dec 5–7 2026'])],
}
styles='<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts count="3"><numFmt numFmtId="164" formatCode="yyyy-mm-dd"/><numFmt numFmtId="165" formatCode="hh:mm"/><numFmt numFmtId="166" formatCode="[h]:mm"/></numFmts><fonts count="1"><font/></fonts><fills count="1"><fill/></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="4"><xf/><xf numFmtId="164" applyNumberFormat="1"/><xf numFmtId="165" applyNumberFormat="1"/><xf numFmtId="166" applyNumberFormat="1"/></cellXfs></styleSheet>'
names=list(sheets)
ns='xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"'
parts={'[Content_Types].xml':'<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/></Types>',
 '_rels/.rels':'<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>',
 'xl/workbook.xml':f'<workbook {ns}><sheets>'+''.join(f'<sheet name="{escape(n)}" sheetId="{i}" r:id="rId{i}"/>' for i,n in enumerate(names,1))+'</sheets></workbook>',
 'xl/_rels/workbook.xml.rels':'<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'+''.join(f'<Relationship Id="rId{i}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet{i}.xml"/>' for i in range(1,len(names)+1))+f'<Relationship Id="rIdS" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>',
 'xl/styles.xml':styles}
for i,n in enumerate(names,1):parts[f'xl/worksheets/sheet{i}.xml']=f'<worksheet {ns}><sheetData>'+''.join(sheets[n])+'</sheetData></worksheet>'
with zipfile.ZipFile(sys.argv[1],'w',zipfile.ZIP_DEFLATED) as z:
    for k,v in parts.items():z.writestr(k,v)
