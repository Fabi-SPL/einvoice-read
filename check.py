"""A second reader, written apart from the first: Python's own XML parser, following the path each field has in the standard
(BT-1, 2, 5, 27, 44, 109, 110, 112, 115). It compares every value with result.json and names each difference.
usage: python3 check.py samples result.json      (Python 3.8 or newer, nothing to install; exit 0 only when all values are equal)"""
import json, os, sys
import xml.etree.ElementTree as ET

folder, res = sys.argv[1], json.load(open(sys.argv[2], encoding='utf-8'))
rows = {r['file']: r for r in res['rows']}


def txt(n, path):
    e = n.find(path)
    return None if e is None or e.text is None else e.text.strip()


def amount(n, path, cur):
    es = n.findall(path)
    own = [e for e in es if e.get('currencyID') == cur] or [e for e in es if e.get('currencyID') is None]
    return float(own[0].text) if own else None


def ubl(r):
    cur = txt(r, '{*}DocumentCurrencyCode')
    t = r.find('{*}LegalMonetaryTotal')
    party = lambda p: txt(r, f'{{*}}{p}/{{*}}Party/{{*}}PartyLegalEntity/{{*}}RegistrationName')
    return dict(number=txt(r, '{*}ID'), issued=txt(r, '{*}IssueDate'), currency=cur, seller=party('AccountingSupplierParty'),
                buyer=party('AccountingCustomerParty'), net=float(txt(t, '{*}TaxExclusiveAmount')),
                tax=amount(r, '{*}TaxTotal/{*}TaxAmount', cur), gross=float(txt(t, '{*}TaxInclusiveAmount')),
                payable=float(txt(t, '{*}PayableAmount')))


def cii(r):
    s = r.find('{*}SupplyChainTradeTransaction')
    a, h = s.find('{*}ApplicableHeaderTradeAgreement'), s.find('{*}ApplicableHeaderTradeSettlement')
    m = h.find('{*}SpecifiedTradeSettlementHeaderMonetarySummation')
    cur = txt(h, '{*}InvoiceCurrencyCode')
    d = txt(r, '{*}ExchangedDocument/{*}IssueDateTime/{*}DateTimeString')
    return dict(number=txt(r, '{*}ExchangedDocument/{*}ID'), issued=f'{d[:4]}-{d[4:6]}-{d[6:8]}', currency=cur,
                seller=txt(a, '{*}SellerTradeParty/{*}Name'), buyer=txt(a, '{*}BuyerTradeParty/{*}Name'),
                net=float(txt(m, '{*}TaxBasisTotalAmount')), tax=amount(m, '{*}TaxTotalAmount', cur),
                gross=float(txt(m, '{*}GrandTotalAmount')), payable=float(txt(m, '{*}DuePayableAmount')))


ok = bad = fields = 0
for f in sorted(os.listdir(folder)):
    if not f.lower().endswith('.xml'):
        continue
    root = ET.parse(os.path.join(folder, f)).getroot()
    want = (cii if root.tag.endswith('}CrossIndustryInvoice') else ubl)(root)
    got, diff = rows.get(f), []
    for k, v in want.items():
        fields += 1
        g = None if got is None else got.get(k)
        same = abs(g - v) < 1e-9 if isinstance(v, float) and isinstance(g, (int, float)) else g == v
        if not same:
            diff.append(f'{k}: parser {v!r}, script {g!r}')
    if diff:
        bad += 1
        print('DIFF', f, '|', ' ; '.join(diff))
    else:
        ok += 1
print(f'files equal in all nine fields {ok}, files with a difference {bad}, field values compared {fields}, rows in the result {len(rows)}')
sys.exit(1 if bad or ok != len(rows) else 0)
