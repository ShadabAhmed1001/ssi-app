import sqlite3, base64, shutil, sys
open('/tmp/ssi-empty.db','wb').write(base64.b64decode(open(__import__('os').path.join(__import__('os').path.dirname(__file__),'../../appdb.txt')).read().strip()))
shutil.copy('/tmp/ssi-empty.db','/tmp/ssi-xss.db'); c=sqlite3.connect('/tmp/ssi-xss.db')
Q = sys.argv[1] if len(sys.argv) > 1 else 'dq'
def P(k):
    if Q == 'sq': return "Q%d' onfocus='window.__xss=1' data-xss='%d" % (k,k)
    return "Q%d\"'><img src=x onerror=\"window.__xss=1\"><b data-xss=\"%d\">" % (k,k)
k=0
for (n,) in c.execute("select name from sqlite_master where type='table'").fetchall():
    if n=='meta': continue
    cols=c.execute(f'pragma table_info("{n}")').fetchall()
    for r in range(3):
        vals=[]
        for (_,cn,ty,*_) in cols:
            k+=1
            if ty in ('REAL','INTEGER'): vals.append(r+1 if cn in ('id','seq','order_id','line_id','version','versions') else 10+r)
            elif any(s in cn for s in ('closed','voided','short_on','archived','chem_')): vals.append(None)
            elif cn=='state': vals.append('OPEN')
            elif cn in ('profit',): vals.append(None)
            elif any(s in cn for s in ('date','_on','_at','since')): vals.append('2026-12-0%d' % (r+1))
            elif cn in ('rows','anchors','details','lines','ledgers','meta'): vals.append(None)
            elif cn in ('stage','to_stage','from_stage'): vals.append('Liming')
            elif cn=='status': vals.append('ok')
            elif cn in ('lot_no',): vals.append('L%d' % r)
            else: vals.append(P(k))
        c.execute(f'insert into "{n}" values ({",".join("?"*len(vals))})', vals)
c.commit(); c.close()
open('/tmp/ssi-xss.b64','w').write(base64.b64encode(open('/tmp/ssi-xss.db','rb').read()).decode())
