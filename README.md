# einvoice-read

We read German e-invoices (XRechnung, written in UBL or CII) with plain code. No model, no XML library, nothing to install. You need Node 18 or newer.

## Run it

```
git clone https://github.com/Fabi-SPL/einvoice-read
cd einvoice-read
node run.mjs
```

The command downloads 72 test invoices of the KoSIT XRechnung test suite at one fixed commit, checks every file by its SHA-256, reads them and compares each count and each value with ours.

## What you should see

```
samples  72 downloaded, 0 already here, 0 failed, of 72 (itplr-kosit/xrechnung-testsuite at 1ce1daf)
files                72                 same
ubl                  38                 same
cii                  34                 same
allNineFieldsRead    72                 same
totalsAddUp          72                 same
withIban             62                 same
withDueDate          47                 same
modelCalls           0                  same
sha256OfValues       8a763e44441ef6ab   same
SAME: every count and every value is the one we published
```

The exit code is 0 only when all of it is the same. `result.json` then holds one row per file.

Nine fields per invoice: number, issue date, seller, buyer, currency, net, tax, total and the amount to pay. For every file the script also checks that net plus tax equals the total.

## Are the values right, or only filled?

```
python3 check.py samples result.json
```

`check.py` is a second reader, written apart from the first. It uses Python's own XML parser and compares all 648 values:

```
files equal in all nine fields 72, files with a difference 0, field values compared 648, rows in the result 72
```

It found two wrong values in our own first version: a buyer's name with an ampersand in it, left as `&amp;`. That is fixed here.

## What this does not show

- These are official test files, not a company's inbox.
- The 72 files are the business cases of the suite, 66 of the standard and 6 of its extension. The suite also holds 14 technical cases, which are not in this run. We read them once on 1 December 2026: 13 with all nine fields, and one that states no tax total.
- Scans, photos and loose PDFs are outside it. A ZUGFeRD PDF carries CII XML inside; taking it out of the PDF is not part of this script.
- The script reads the fields. It does not validate an invoice against the rules of the standard. KoSIT publishes a validator for that: https://github.com/itplr-kosit/validator
- It is not bookkeeping software.

## The test files

They belong to KoSIT (Koordinierungsstelle für IT-Standards) and are published under Apache-2.0 at https://github.com/itplr-kosit/xrechnung-testsuite. They are downloaded when you run the command. None of them is part of this repository.

## Licence

Apache-2.0 for our code, see `LICENSE`.

Keled · Software and AI engineering
