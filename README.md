# einvoice-read

We read German e-invoices with plain code: XRechnung in UBL or CII, and ZUGFeRD or Factur-X PDFs with the CII invoice inside. No model, no XML library, no PDF library, nothing to install. You need Node 18 or newer.

Deutsch: [README.de.md](README.de.md)

## Run it

```
git clone https://github.com/Fabi-SPL/einvoice-read
cd einvoice-read
node run.mjs
```

The command downloads two sets of public test invoices at one fixed commit each, checks every file by its SHA-256, reads them and compares each count and each value with ours:

- 72 XRechnung files of the KoSIT test suite (XML).
- 131 files of the ZUGFeRD corpus: 104 ZUGFeRD or Factur-X PDFs from six folders of the corpus, one plain PDF invoice with no XML in it, and the 26 XML files the corpus publishes beside 26 of the PDFs.

To read your own files: `node einvoice-read.mjs <folder> out.json` reads every `.xml` and `.pdf` in the folder.

## What you should see

```
XRechnung, XML
samples  72 downloaded, 0 already here, 0 failed, of 72 (itplr-kosit/xrechnung-testsuite at 1ce1daf)
files                72                 same
allNineFieldsRead    72                 same
totalsAddUp          72                 same
sha256OfValues       8a763e44441ef6ab   same

ZUGFeRD and Factur-X, PDF
samples  131 downloaded, 0 already here, 0 failed, of 131 (ZUGFeRD/corpus at 02d4b56)
files                131                same
cii                  130                same
allNineFieldsRead    130                same
totalsAddUp          130                same
pdf                  105                same
pdfWithInvoice       104                same
pdfWithoutInvoice    1                  same
minimumOrBasicWl     11                 same
pdfPairs             26                 same
pairsSameXml         22                 same
pairsSameValues      22                 same
sha256OfValues       77095b43e218c711   same

SAME: every count and every value is the one we published
```

(Shortened here; the run prints every line of `expected.json` and `expected-pdf.json`.) The exit code is 0 only when all of it is the same. `result.json` and `result-pdf.json` then hold one row per file.

Nine fields per invoice: number, issue date, seller, buyer, currency, net, tax, total and the amount to pay. For every file the script also checks that net plus tax equals the total. A PDF row also names the attachment the invoice came from, every attachment of the PDF, the profile (for example `urn:cen.eu:en16931:2017`) and the SHA-256 of the XML taken out. A PDF without an invoice gets a row that says why.

## How a PDF is read

A ZUGFeRD 2 or Factur-X PDF carries the invoice as an attachment named `factur-x.xml`, `zugferd-invoice.xml` or `xrechnung.xml`. `pdf.mjs` finds the attachments, also those listed inside compressed object streams, unpacks the one with that name (Flate, with Node's own zlib) and reads it only when its first element is `CrossIndustryInvoice`. An encrypted PDF, a ZUGFeRD 1.0 invoice and an attachment packed with another filter are reported, not guessed.

A file above 64 MB, and a PDF whose packed streams unpack to more than 16 MB in one stream or 64 MB in all, is reported and not read. The same goes for a file that keeps the reader busy for more than 20 seconds or needs more than 512 MB of JavaScript memory. The biggest stream the reader opens in the 105 sample PDFs unpacks to 1.3 MB. A file that cannot be read becomes a row with its reason, and the files after it are still read: a second process does the reading, so a bad file can end that process and not the run. `node test-guard.mjs` puts six bad files in front of a good invoice and checks every row.

## Are the values right, or only filled?

- `python3 check.py samples result.json` is a second reader for the XRechnung set, written apart from the first, with Python's own XML parser. It compares all 648 values: `files equal in all nine fields 72, files with a difference 0`. It found two wrong values in our own first version, a buyer's name with an ampersand left as `&amp;`, fixed here.
- For the PDFs we took the attachments out a second time with pypdf 5.1.0, a separate PDF library, and named the root element with Python's XML parser: the same invoice bytes in 104 of 104 PDFs, and no invoice in the plain one. That check needs pypdf, so it is not part of `run.mjs`.
- For 26 PDFs the corpus publishes the XML beside them. In 22 the XML is the PDF's own invoice: the same text once line ends are made equal, and the same nine values. The other 4 (`XRECHNUNG_*`) are a later version of the same invoice, XRechnung 3.0 dated 2024 against XRechnung 2.1 dated 2018 inside the PDF, so their issue dates differ. We publish 22 of 26 as it is.
- Reading the corpus showed one fault in our first version: it decided CII or UBL from the first 2,000 characters, and the official ZUGFeRD samples open with a licence comment longer than that, so CII files read as UBL. We now decide by the first element. The XRechnung results did not change.
- A value counts only at its own place in the invoice. Our earlier versions took the first element with the right name, so a total left in a comment in front of the real one was read instead: 305.37 where the invoice says 1305.37. Now a comment, an extension or a foreign block is never read as a value, and a file that is not well-formed, brings its own DOCTYPE or states one total twice is reported with the reason and not read. `node test-hidden.mjs` builds 20 test files from two KoSIT samples and checks each one.

## What this does not show

- These are test files and samples, not a company's inbox.
- The 72 XRechnung files are the business cases of the KoSIT suite, 66 of the standard and 6 of its extension. The suite also holds 14 technical cases, which are not in this run. We read them once on 1 December 2026: 13 with all nine fields, and one that states no tax total.
- ZUGFeRD 1.0 PDFs are recognised and reported, not read. Scans, photos and PDFs without an XML attachment are outside it.
- 11 of the PDFs use the profiles MINIMUM or BASIC WL. They carry no invoice lines; we count them apart.
- The script reads the fields. It does not validate an invoice against the rules of the standard. KoSIT publishes a validator for that: https://github.com/itplr-kosit/validator
- It is not bookkeeping software.

## Connecting it to your books

This script reads e-invoices; it does not book them. For firms we build the part around it, on their own systems:

- Incoming: from the mailbox your invoices arrive in to the books or ERP you keep. This reader sits in the middle, and what the pipeline cannot read, a scan for example, goes on a list for a person with the reason.
- Outgoing: from the system your invoices are made in to an XRechnung or ZUGFeRD invoice. If your turnover in 2026 was above 800,000 euros, your invoices to other businesses in Germany for sales from 1 January 2027 are e-invoices, with exceptions your tax adviser knows for your case. For the outgoing side our public code is einvoice-write: https://github.com/Fabi-SPL/einvoice-write

The offer is new. Write to hello@keled.de with the bookkeeping or invoicing software you use and how many invoices come in and go out each month. More about us: https://keled.de

## The test files

The XRechnung files belong to KoSIT (Koordinierungsstelle für IT-Standards) and are published under Apache-2.0 at https://github.com/itplr-kosit/xrechnung-testsuite. The PDFs and their XML are from the ZUGFeRD corpus, Apache-2.0, at https://github.com/ZUGFeRD/corpus. All of them are downloaded when you run the command. None of them is part of this repository.

## Licence

Apache-2.0 for our code, see `LICENSE`.

Keled · Software and AI engineering
