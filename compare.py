# compares the helper's files (helper-out) with Excel's (app); prints differences per table
import json, sys, os
def L(f): return json.load(open(f, encoding='utf-8-sig'))
xd, hd = sys.argv[1], sys.argv[2]
def same(a, b):
    if isinstance(a, (int, float)) or isinstance(b, (int, float)):
        try: return abs(float(a or 0) - float(b or 0)) < 0.006
        except: return str(a) == str(b)
    if isinstance(a, str) and isinstance(b, str) and '|' in a:      # lines: numbers compared as numbers
        pa, pb = a.split('~^~'), b.split('~^~')
        if len(pa) != len(pb): return False
        for x, y in zip(pa, pb):
            fx, fy = x.split('|'), y.split('|')
            if len(fx) != len(fy): return False
            for u, v in zip(fx, fy):
                try:
                    if abs(float(u) - float(v)) > 0.006: return False
                except ValueError:
                    if u.strip() != v.strip(): return False
        return True
    return (a or '') == (b or '')
def cmp(name, xs, hs, key, cols=None):
    X = {key(r): r for r in xs}; Hh = {key(r): r for r in hs}
    miss = [k for k in X if k not in Hh]; extra = [k for k in Hh if k not in X]; diff = []
    for k in X:
        if k in Hh:
            a, b = X[k], Hh[k]
            if isinstance(a, dict):
                bad = [c for c in a if c in b and not same(a[c], b[c])]
            else:
                bad = [cols[i] if cols else i for i in range(min(len(a), len(b))) if not same(a[i], b[i])]
            if bad: diff.append((k, bad, a, b))
    ok = not miss and not extra and not diff
    print(f"{'OK ' if ok else 'XX '} {name}: Excel {len(X)}, helper {len(Hh)}, missing {len(miss)}, extra {len(extra)}, different {len(diff)}")
    for k in miss[:3]: print('     missing:', k)
    for k in extra[:3]: print('     extra:', k)
    for k, bad, a, b in diff[:4]:
        print('     differs', k, bad)
        for c in bad[:3]:
            i = c if isinstance(c, int) else (cols.index(c) if cols and c in cols else c)
            print('        excel :', repr(a[i])[:200]); print('        helper:', repr(b[i])[:200])
    return ok
x, h = L(os.path.join(xd, 'tally-data.json')), L(os.path.join(hd, 'tally-data.json'))
T = lambda d, t: d['tables'][t]
allok = True
for t, k in [('tally_parties', 0), ('tally_items', 0), ('tally_sales', 0), ('tally_purchases', 0), ('tally_creditors', 0)]:
    xt, ht = T(x, t), T(h, t)
    rows = [r for r in xt['rows'] if r[k]]; hrows = [r for r in ht['rows'] if r[k]]
    allok &= cmp(t, rows, hrows, lambda r: r[k].upper() if t != 'tally_purchases' else r[0], xt['cols'])
xm = dict(T(x, 'tally_meta')['rows']); hm = dict(T(h, 'tally_meta')['rows'])
for k in ['company', 'fy', 'last_sale_no', 'last_purchase_no']:
    ok = str(xm.get(k)) == str(hm.get(k)); allok &= ok
    print(('OK ' if ok else 'XX '), 'meta', k, xm.get(k), hm.get(k))
allok &= cmp('chemicals (rate, Tally stock)', x['chemicals'], h['chemicals'], lambda r: r[0].upper(), ['name', 'rate', 'stock'])
xs, hs = L(os.path.join(xd, 'tally-sales.json')), L(os.path.join(hd, 'tally-sales.json'))
allok &= cmp('sale bills', xs['rows'], hs['rows'], lambda r: r['guid'])
xl, hl = L(os.path.join(xd, 'tally-ledgers.json')), L(os.path.join(hd, 'tally-ledgers.json'))
allok &= cmp('ledger parties', xl['parties'], hl['parties'], lambda r: r[0].upper(), ['name', 'grp', 'ob', 'cb', 'gstin', 'parent'])
allok &= cmp('ledger entries', xl['rows'], hl['rows'], lambda r: (r[7], r[3].upper(), round(r[4], 2)), ['date', 'type', 'vno', 'party', 'dr', 'ref', 'narr', 'guid'])
ok = xl['vtypes'] == hl['vtypes']; allok &= ok; print(('OK ' if ok else 'XX '), 'voucher types', len(xl['vtypes']), len(hl['vtypes']))
print('ALL MATCH' if allok else 'DIFFERENCES FOUND')
