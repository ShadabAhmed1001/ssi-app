pkill -f 'fake_tally.py 9112'; rm -rf /tmp/t3; mkdir -p /tmp/t3; cp -r /tmp/t2/pe /tmp/t3/; rm -rf /tmp/t3/pe/app/helper-out; mkdir -p /tmp/t3/inv /tmp/t3/helper; cd /tmp/t3
cp /home/claude/x/helper/ssi-tally-helper.ps1 helper/; cp /tmp/t2/fake-td.json tally-data.json; cp /tmp/t2/tally-sales.json /tmp/t2/tally-ledgers.json .; cp /home/claude/x/helper/test/fake_tally.py .
cp /tmp/t2/fake-td.json pe/app/tally-data.json; echo '2026-12-10 09:30 shadab' > pe/excel-now.txt
python3 - <<'EOF'
src=open('/home/claude/x/inv94/tally-sales-APP-0017-2026-12-05.xml.txt',encoding='utf-8').read()
new=src.replace('94/26-27','96/26-27').replace('APP-0017','APP-0019')
open('/tmp/t3/inv/tally-sales-APP-0019.xml','w',encoding='utf-8').write(new)
import re,json,glob
bad=new.replace('96/26-27','97/26-27').replace('APP-0019','APP-0020')
bad=re.sub(r'<PARTYLEDGERNAME>[^<]*</PARTYLEDGERNAME>','<PARTYLEDGERNAME>BADCO</PARTYLEDGERNAME>',bad)
open('/tmp/t3/inv/tally-sales-APP-0020.xml','w',encoding='utf-8').write(bad)
open('/tmp/t3/inv/tally-sales-junk.xml','w').write('hello'); open('/tmp/t3/inv/tally-sales-APP-0017.xml','w',encoding='utf-8').write(src)
open('/tmp/t3/inv/tally-update-1.xml','w').write('<ENVELOPE><VOUCHER ACTION="Alter" TAGNAME="Voucher Number" TAGVALUE="1/26-27" VCHTYPE="SALE"></VOUCHER></ENVELOPE>')
open('/tmp/t3/inv/tally-update-2.xml','w').write('<ENVELOPE><VOUCHER ACTION="Alter" TAGVALUE="DUPTEST"></VOUCHER></ENVELOPE>')
for f in glob.glob('/tmp/t3/pe/app/entries/E*TEST.json')+glob.glob('/tmp/t3/pe/app/entries/E6X.json'):
    d=json.load(open(f)); x=d['data']
    if d['type']=='chem_purchase':
        eid=f.split('/')[-1][:-5]
        x['xml']='<TALLYMESSAGE xmlns:UDF="TallyUDF"><VOUCHER VCHTYPE="Purchase" ACTION="Create"><DATE>'+x['date'].replace('-','')+'</DATE><VOUCHERNUMBER>{VNO}</VOUCHERNUMBER><REFERENCE>'+x['ref']+'</REFERENCE><PARTYLEDGERNAME>'+x['party']+'</PARTYLEDGERNAME><NARRATION>test [APP '+eid+']</NARRATION><LEDGERENTRIES.LIST><LEDGERNAME>'+x['party']+'</LEDGERNAME><ISDEEMEDPOSITIVE>No</ISDEEMEDPOSITIVE><AMOUNT>'+str(x['total'])+'</AMOUNT><ISPARTYLEDGER>Yes</ISPARTYLEDGER></LEDGERENTRIES.LIST></VOUCHER></TALLYMESSAGE>'
        json.dump(d,open(f,'w'))
json.dump({'type':'chem_purchase','data':{'party':'BADCO','ref':'Z1','date':'2026-12-09','total':10,'xml':'<TALLYMESSAGE><VOUCHER VCHTYPE="Purchase" ACTION="Create"><VOUCHERNUMBER>{VNO}</VOUCHERNUMBER><PARTYLEDGERNAME>BADCO</PARTYLEDGERNAME></VOUCHER></TALLYMESSAGE>'},'status':'pending','created_at':'2026-12-09T14:00:00Z'},open('/tmp/t3/pe/app/entries/E7BAD.json','w'))
EOF
(python3 fake_tally.py 9112 > fake.log 2>&1 &); sleep 1
