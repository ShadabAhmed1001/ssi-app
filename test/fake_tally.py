import json, re, sys
from http.server import BaseHTTPRequestHandler, HTTPServer
from xml.sax.saxutils import escape as E
L=lambda f: json.load(open(f,encoding='utf-8-sig'))
TD=L('tally-data.json'); TS=L('tally-sales.json'); TL=L('tally-ledgers.json')
T={k:[dict(zip(v['cols'],r)) for r in v['rows']] for k,v in TD['tables'].items()}
EXTRA={'DUPTEST':[{'vno':'DUPTEST','vtype':'SALE'}]*2}
POSTS=[]
OPEN=sys.argv[2].split('|') if len(sys.argv)>2 else ['S. S. International']
def a(t,v): return f'<{t}>{E(str(v))}</{t}>'
def env(body): return '<ENVELOPE><HEADER><VERSION>1</VERSION><STATUS>1</STATUS></HEADER><BODY><DESC></DESC><DATA><COLLECTION>'+body+'</COLLECTION></DATA></BODY></ENVELOPE>'
def num(x):
    return ('%.2f'%float(x)) if x not in (None,'') else ''
def build(id_):
    o=[]
    if id_=='PLC': return env(''.join(f'<COMPANY NAME="{E(c)}"/>' for c in OPEN))
    if id_=='TLG': return env('<GROUP NAME="Sundry Debtors">'+a('PARENT','')+'</GROUP><GROUP NAME="Export Debtors">'+a('PARENT','Sundry Debtors')+'</GROUP>')
    if id_=='TLL':
        for i,p in enumerate(T['tally_parties']):
            if not p['name']: continue
            par='Export Debtors' if i%2 else 'Sundry Debtors'
            addr=''.join(a('ADDRESS',x.strip()) for x in (p['address'] or '').split(',') if x.strip())
            o.append(f'<LEDGER NAME="{E(p["name"])}">'+a('PARENT',par)+a('PARTYGSTIN',p['gstin'] or '')+a('LEDSTATENAME','')+'<LEDMAILINGDETAILS.LIST><ADDRESS.LIST>'+addr+'</ADDRESS.LIST>'+a('STATE',p['state'] or '')+a('PINCODE',p['pincode'] or '')+'</LEDMAILINGDETAILS.LIST></LEDGER>')
        o.append('<LEDGER NAME="Some Expense">'+a('PARENT','Indirect Expenses')+'</LEDGER>')
        return env(''.join(o))
    if id_=='TLI':
        st={c[0].upper():c for c in TD['chemicals']}
        for it in T['tally_items']:
            c=st.get(it['name'].upper()); u=(it['unit'] or 'kgs.')
            bal=f'<CLOSINGBALANCE>{num(c[2])} {E(u)}</CLOSINGBALANCE><CLOSINGRATE>{num(c[1])}/{E(u)}</CLOSINGRATE>' if c and c[2] is not None else ''
            o.append(f'<STOCKITEM NAME="{E(it["name"])}">'+a('PARENT',it['grp'])+a('BASEUNITS',it['unit'])+'<HSNDETAILS.LIST>'+a('HSNCODE',it['hsn'] or '')+'</HSNDETAILS.LIST>'+bal+'</STOCKITEM>')
        return env(''.join(o))
    if id_=='TLV':
        return env(''.join('<VOUCHER>'+a('VOUCHERNUMBER',s['vno'])+a('DATE',s['vdate'])+a('VOUCHERTYPENAME',s['vtype'])+a('PARTYLEDGERNAME',s['party'])+a('REFERENCE',s['ref'] or '')+'</VOUCHER>' for s in T['tally_sales']))
    if id_=='TPP':
        for p in T['tally_purchases']:
            if not p['guid']: continue
            inv=''
            for ln in (p['lines'] or '').split('~^~'):
                if not ln: continue
                x=ln.split('|'); u='kgs.'
                inv+='<ALLINVENTORYENTRIES.LIST>'+a('STOCKITEMNAME',x[0])+a('ACTUALQTY',f' {num(x[1])} {u}')+a('RATE',f'{num(x[2])}/{u}')+(a('DISCOUNT',x[3]) if float(x[3] or 0) else '')+a('AMOUNT','-'+num(x[4]))+'</ALLINVENTORYENTRIES.LIST>'
            o.append('<VOUCHER>'+a('DATE',p['vdate'])+a('VOUCHERNUMBER',p['vno'])+a('VOUCHERTYPENAME','Purchase')+a('PARTYLEDGERNAME',p['party'])+a('REFERENCE',p['ref'] or '')+a('NARRATION',p['narration'] or '')+a('GUID',p['guid'])+'<ALLLEDGERENTRIES.LIST>'+a('LEDGERNAME',p['party'])+a('AMOUNT',num(p['amount']))+'</ALLLEDGERENTRIES.LIST>'+inv+'</VOUCHER>')
        return env(''.join(o))
    if id_=='TPL':
        return env(''.join(f'<LEDGER NAME="{E(c["name"])}">'+a('PARTYGSTIN',c['gstin'] or '')+a('LEDSTATENAME',c['state'] or '')+'</LEDGER>' for c in T['tally_creditors'] if c['name']))
    if id_=='TPS':
        for s in TS['rows']:
            m=dict(x.split('=',1) for x in s['meta'].split('~^~'))
            led='<ALLLEDGERENTRIES.LIST>'+a('LEDGERNAME',s['party'])+a('AMOUNT','-'+num(s['amount']))+'</ALLLEDGERENTRIES.LIST>'
            for l in (s['ledgers'] or '').split('~^~'):
                if l: n,v=l.rsplit('|',1); led+='<ALLLEDGERENTRIES.LIST>'+a('LEDGERNAME',n)+a('AMOUNT',num(v))+'</ALLLEDGERENTRIES.LIST>'
            inv=''
            for l in (s['lines'] or '').split('~^~'):
                if not l: continue
                x=l.split('|'); u=x[6] if len(x)>6 else ''
                ds=''.join(a('BASICUSERDESCRIPTION',d) for d in x[5].split(' / ') if d) if len(x)>5 else ''
                inv+='<ALLINVENTORYENTRIES.LIST>'+a('STOCKITEMNAME',x[0])+a('ACTUALQTY',f' {num(x[1])} {u}')+a('RATE',f'{num(x[2])}/{u}')+(a('DISCOUNT',x[3]) if float(x[3] or 0) else '')+a('AMOUNT',num(x[4]))+('<BASICUSERDESCRIPTION.LIST>'+ds+'</BASICUSERDESCRIPTION.LIST>' if ds else '')+'</ALLINVENTORYENTRIES.LIST>'
            addr=''.join(a('BASICBUYERADDRESS',x.strip()) for x in m.get('addr','').split(',') if x.strip())
            ew='<EWAYBILLDETAILS.LIST>'+a('BILLNUMBER',m.get('eway',''))+a('BILLDATE',m.get('ewaydate',''))+a('UPDATEDDATE',m.get('ewgen',''))+a('VALIDUPTO',m.get('ewvalid',''))+a('SUBTYPE',m.get('ewsub',''))+'<CONSIGNORADDRESS.LIST>'+a('CONSIGNORADDRESS',m.get('ewfromaddr',''))+'</CONSIGNORADDRESS.LIST>'+a('CONSIGNORPLACE',m.get('ewfromplace',''))+a('CONSIGNORPINCODE',m.get('ewfrompin',''))+a('SHIPPEDFROMSTATE',m.get('ewfromst',''))+'<CONSIGNEEADDRESS.LIST>'+a('CONSIGNEEADDRESS',m.get('ewtoaddr',''))+'</CONSIGNEEADDRESS.LIST>'+a('CONSIGNEEPLACE',m.get('ewtoplace',''))+a('CONSIGNEEPINCODE',m.get('ewtopin',''))+a('SHIPPEDTOSTATE',m.get('ewtost',''))+'<TRANSPORTDETAILS.LIST>'+a('DISTANCE',m.get('ewdist',''))+a('TRANSPORTMODE',m.get('ewmode',''))+a('TRANSPORTERID',m.get('ewtid',''))+a('TRANSPORTERNAME',m.get('ewtname',''))+a('VEHICLENUMBER',m.get('ewveh',''))+'</TRANSPORTDETAILS.LIST></EWAYBILLDETAILS.LIST>'
            o.append('<VOUCHER>'+a('DATE',s['vdate'])+a('VOUCHERNUMBER',s['vno'])+a('VOUCHERTYPENAME',s['vtype'])+a('PARTYLEDGERNAME',s['party'])+a('REFERENCE',s['ref'])+a('REFERENCEDATE',m.get('refdate',''))+a('NARRATION',s['narration'])+a('GUID',s['guid'])+a('PARTYGSTIN',m.get('gstin',''))+a('STATENAME',m.get('state',''))+a('PLACEOFSUPPLY',m.get('pos',''))+'<BASICBUYERADDRESS.LIST>'+addr+'</BASICBUYERADDRESS.LIST>'+a('PARTYPINCODE',m.get('pin',''))+a('BASICSHIPPEDBY',m.get('shipby',''))+a('BASICSHIPVESSELNO',m.get('vehicle',''))+a('BILLOFLADINGNO',m.get('lr',''))+a('BILLOFLADINGDATE',m.get('lrdate',''))+a('BASICFINALDESTINATION',m.get('dest',''))+a('BASICSHIPDOCUMENTNO',m.get('dispdoc',''))+a('BASICORDERREF',m.get('order',''))+ew+led+inv+'</VOUCHER>')
        return env(''.join(o))
    if id_ in ('PLPD','PLPC'):
        g=id_[-1]
        return env(''.join(f'<LEDGER NAME="{E(p[0])}">'+a('PARENT',p[5] if len(p)>5 else '')+a('OPENINGBALANCE',num(-p[2]))+a('CLOSINGBALANCE',num(-p[3]))+a('PARTYGSTIN',p[4])+'</LEDGER>' for p in TL['parties'] if p[1]==g))
    if id_=='PLT':
        return env(''.join(f'<VOUCHERTYPE NAME="{E(k)}">'+a('PARENT',v if v!=k else '')+'</VOUCHERTYPE>' for k,v in TL['vtypes'].items()))
    if id_=='PLV':
        by={}
        for r in TL['rows']: by.setdefault(r[7] or id(r),[]).append(r)
        for g,rs in by.items():
            r=rs[0]
            o.append('<VOUCHER>'+a('DATE',r[0])+a('VOUCHERNUMBER',r[2])+a('VOUCHERTYPENAME',r[1])+a('REFERENCE',r[5])+a('NARRATION',r[6])+a('GUID',r[7])+''.join('<ALLLEDGERENTRIES.LIST>'+a('LEDGERNAME',x[3])+a('AMOUNT',num(-x[4]))+'</ALLLEDGERENTRIES.LIST>' for x in rs)+'<ALLLEDGERENTRIES.LIST>'+a('LEDGERNAME','Sales')+a('AMOUNT','1.00')+'</ALLLEDGERENTRIES.LIST></VOUCHER>')
        return env(''.join(o))
    return env('')
class H(BaseHTTPRequestHandler):
    def do_POST(s):
        b=s.rfile.read(int(s.headers['Content-Length'])).decode('utf-8')
        if '<TALLYREQUEST>Import Data</TALLYREQUEST>' in b or '<TALLYREQUEST>Import</TALLYREQUEST>' in b or 'ACTION="Create"' in b or 'ACTION="Alter"' in b or 'ACTION="Delete"' in b:
            g=lambda t: (re.search('<'+t+'>([^<]*)</'+t+'>',b) or [None,''])[1]
            res={'CREATED':0,'ALTERED':0,'DELETED':0,'ERRORS':0}; err=''
            POSTS.append(b[:300])
            if 'ACTION="Delete"' in b:
                rid=re.search(r'REMOTEID="([^"]*)"',b)
                if rid:  # this fake Tally only takes the second shape
                    before=len(T['tally_purchases']); T['tally_purchases'][:]=[x for x in T['tally_purchases'] if x['guid']!=rid.group(1)]
                    res['DELETED']=before-len(T['tally_purchases'])
            elif 'ACTION="Alter"' in b:
                res['ALTERED']=1
            elif 'VCHTYPE="Purchase"' in b:
                party=g('PARTYLEDGERNAME')
                if party=='BADCO': res['ERRORS']=1; err='<LINEERROR>Ledger BADCO does not exist!</LINEERROR>'
                else:
                    amt=float(re.search(r'<ISPARTYLEDGER>Yes</ISPARTYLEDGER>',b) and re.search(r'<LEDGERNAME>'+re.escape(party)+r'</LEDGERNAME><ISDEEMEDPOSITIVE>No</ISDEEMEDPOSITIVE><AMOUNT>([^<]*)</AMOUNT>',b).group(1) or 0)
                    T['tally_purchases'].append({'guid':'fake-guid-%d'%len(POSTS),'vno':g('VOUCHERNUMBER'),'vdate':g('DATE'),'party':party,'ref':g('REFERENCE'),'amount':amt,'narration':g('NARRATION'),'app_id':'','lines':''})
                    res['CREATED']=1
            else:  # a sales invoice file from the app
                vno=g('VOUCHERNUMBER'); party=g('PARTYLEDGERNAME')
                if party=='BADCO': res['ERRORS']=1; err='<LINEERROR>Ledger BADCO does not exist!</LINEERROR>'
                else: TS['rows'].append({'guid':'fake-sale-%d'%len(POSTS),'vno':vno,'vdate':g('DATE'),'party':party,'ref':g('REFERENCE'),'amount':0,'narration':'','lines':'','ledgers':'','vtype':'SALE','meta':'gstin='}); res['CREATED']=1
            out=('<RESPONSE>'+''.join('<%s>%d</%s>'%(k,v,k) for k,v in res.items())+'<EXCEPTIONS>0</EXCEPTIONS>'+err+'</RESPONSE>').encode('utf-16')
            s.send_response(200); s.end_headers(); s.wfile.write(out); return
        id_=re.search(r'<ID>([^<]*)</ID>',b).group(1)
        if 'SVCURRENTCOMPANY' in b and id_!='PLC':
            c=re.search(r'<SVCURRENTCOMPANY>([^<]*)</SVCURRENTCOMPANY>',b).group(1).replace('&amp;','&')
            if c not in OPEN:
                out=('<RESPONSE>Could not set \'SVCurrentCompany\' to \''+c+'\'</RESPONSE>').encode('utf-16')  # utf-16 with BOM
                s.send_response(200); s.end_headers(); s.wfile.write(out); return
        if id_=='TAC':  # invoice update check: how many sales carry this number
            import html
            f=html.unescape(re.search(r'<SYSTEM TYPE="Formulae" NAME="TACF">(.*?)</SYSTEM>',b,re.S).group(1))
            m=re.search(r'\$VoucherNumber = "([^"]*)"',f)
            hit=[x for x in TS['rows'] if x['vno']==m.group(1) and x['vtype']=='SALE']+EXTRA.get(m.group(1),[])
            out=env(''.join('<VOUCHER>'+a('VOUCHERNUMBER',x['vno'])+a('VOUCHERTYPENAME',x['vtype'])+'</VOUCHER>' for x in hit)).encode('utf-16')
            s.send_response(200); s.send_header('Content-Type','text/xml; charset=UTF-16'); s.end_headers(); s.wfile.write(out); return
        if id_=='TLR':  # duplicate check: by invoice number (sales) or by reference
            import html
            f=html.unescape(re.search(r'<SYSTEM TYPE="Formulae" NAME="TLRF">(.*?)</SYSTEM>',b,re.S).group(1))
            m=re.search(r'\$VoucherNumber = "([^"]*)"',f); r=re.search(r'\$Reference = "([^"]*)"',f)
            hit=[x for x in TS['rows'] if x['vno'] and ((m and x['vno']==m.group(1) and x['vtype']=='SALE') or (r and not m and x['ref']==r.group(1)))]
            out=env(''.join('<VOUCHER>'+a('VOUCHERNUMBER',x['vno'])+a('REFERENCE',x['ref'])+a('VOUCHERTYPENAME',x['vtype'])+a('PARTYLEDGERNAME',x['party'])+'</VOUCHER>' for x in hit[:1])).encode('utf-16')
            s.send_response(200); s.send_header('Content-Type','text/xml; charset=UTF-16'); s.end_headers(); s.wfile.write(out); return
        out=build(id_).encode('utf-16')
        s.send_response(200); s.send_header('Content-Type','text/xml; charset=UTF-16'); s.end_headers(); s.wfile.write(out)
    def log_message(s,*a): pass
HTTPServer(('127.0.0.1',int(sys.argv[1])),H).serve_forever()
