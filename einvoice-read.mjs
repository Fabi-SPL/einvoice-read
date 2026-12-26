// Reads German e-invoices (XRechnung: UBL or CII syntax, and ZUGFeRD or Factur-X PDFs with CII inside) with plain code.
// No model, no XML library, no PDF library.
// usage: node einvoice-read.mjs <folder with .xml and .pdf> [out.json]
import fs from "node:fs"
import path from "node:path"
import crypto from "node:crypto"
import { invoiceFromPdf, rootOf } from "./pdf.mjs"
import { asked, guarded } from "./guard.mjs"

// the biggest of the 203 test files holds 2.2 MB; past 512 MB a file cannot even be held as one string
const MAX_FILE = 64 * 1048576
const dir = process.argv[2]
const out = process.argv[3]
if (!dir || !fs.existsSync(dir)) { console.error("usage: node einvoice-read.mjs <folder> [out.json]"); process.exitCode = 2 }

const tag = (n) => `(?:[A-Za-z0-9_.-]+:)?${n}`
// XML writes & as &amp; and may write any character by its number; a value is only read once those are turned back
const ENT = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" }
const plain = (v) => v.replace(/&(?:#x([0-9a-fA-F]+)|#([0-9]+)|(amp|lt|gt|quot|apos));/g, (_, h, d, e) => (e ? ENT[e] : String.fromCodePoint(h ? parseInt(h, 16) : Number(d))))
const first = (s, n) => { const m = s.match(new RegExp(`<${tag(n)}(?:\\s[^>]*)?>([^<]*)</${tag(n)}>`)); return m ? plain(m[1].trim()) : null }
const block = (s, n) => { const m = s.match(new RegExp(`<${tag(n)}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag(n)}>`)); return m ? m[1] : "" }
const count = (s, n) => (s.match(new RegExp(`<${tag(n)}(?:\\s[^>]*)?>`, "g")) || []).length
// an amount as XML Schema writes it (xsd:decimal); "12 EUR" or "1e3" is none, and a line without one is named
const num = (v) => (v != null && /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(v) ? Number(v) : null)
const day = (v) => { if (!v) return null; const d = v.replace(/\D/g, ""); return d.length === 8 ? `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}` : v.slice(0, 10) }

// what this script reads, and where it stands in the file
const LEAF = {}
const leaves = (names) => Object.fromEntries(names.split(" ").map((n) => [n, LEAF]))
const PARTY = { Party: { PartyName: leaves("Name"), PartyTaxScheme: leaves("CompanyID"), PartyLegalEntity: leaves("RegistrationName") } }
const UBL = {
  ...leaves("ID IssueDate DueDate DocumentCurrencyCode InvoiceLine CreditNoteLine"), AccountingSupplierParty: PARTY, AccountingCustomerParty: PARTY,
  PaymentMeans: { PayeeFinancialAccount: leaves("ID") }, TaxTotal: leaves("TaxAmount"), LegalMonetaryTotal: leaves("TaxExclusiveAmount TaxInclusiveAmount PayableAmount"),
}
const CII = {
  ExchangedDocumentContext: { GuidelineSpecifiedDocumentContextParameter: leaves("ID") },
  ExchangedDocument: { ID: LEAF, IssueDateTime: leaves("DateTimeString") },
  SupplyChainTradeTransaction: {
    IncludedSupplyChainTradeLineItem: LEAF,
    ApplicableHeaderTradeAgreement: { SellerTradeParty: { Name: LEAF, SpecifiedTaxRegistration: leaves("ID") }, BuyerTradeParty: leaves("Name") },
    ApplicableHeaderTradeSettlement: {
      InvoiceCurrencyCode: LEAF, SpecifiedTradePaymentTerms: { DueDateDateTime: leaves("DateTimeString") },
      SpecifiedTradeSettlementPaymentMeans: { PayerPartyDebtorFinancialAccount: leaves("IBANID"), PayeePartyCreditorFinancialAccount: leaves("IBANID") },
      SpecifiedTradeSettlementHeaderMonetarySummation: leaves("TaxBasisTotalAmount TaxTotalAmount GrandTotalAmount DuePayableAmount"),
    },
  },
}
const READS = { Invoice: UBL, CreditNote: UBL, CrossIndustryInvoice: CII }
// these may stand more than once in a valid invoice; the first one is read, as before
const MANY = new Set("InvoiceLine CreditNoteLine IncludedSupplyChainTradeLineItem PartyName PartyTaxScheme PartyLegalEntity PaymentMeans TaxTotal SpecifiedTaxRegistration SpecifiedTradePaymentTerms SpecifiedTradeSettlementPaymentMeans TaxTotalAmount".split(" "))

// One walk through the file, the way an XML reader sees it: a comment and a processing instruction are no text, CDATA is plain
// text (XML 1.0, sections 2.5 to 2.7), and what stands anywhere else than READS says is left out. So a price in a comment, in an
// extension or in another block of the line never stands in for the one that is paid. What no XML reader would take, a DOCTYPE,
// which can give any value another meaning, and a value that stands twice are refused with the reason.
const local = (n) => n.slice(n.indexOf(":") + 1)
function onlyWhatIsRead(s) {
  const no = (why) => { throw new Error(why) }
  const bad = () => no(`it is not well-formed, near character ${i + 1}`)
  const to = (mark, from) => { const at = s.indexOf(mark, from); if (at < 0) bad(); return at }
  const esc = (t) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;")
  const NAME = /[^\s<>"'=/&]+/y, ATTR = /\s+([^\s<>"'=/&]+)\s*=\s*(?:"([^"<]*)"|'([^'<]*)')/y, END = /\s*(\/?)>/y
  const take = (re, at) => { re.lastIndex = at; return re.exec(s) }
  const out = [], stack = []
  let i = s.charCodeAt(0) === 0xfeff ? 1 : 0, roots = 0
  while (i < s.length) {
    const top = stack[stack.length - 1], lt = s.indexOf("<", i), text = s.slice(i, lt < 0 ? s.length : lt)
    if (top ? top.reads : text.trim()) { if (!top) bad(); out.push(text) }
    if (lt < 0) break
    if (s.startsWith("<!--", lt)) i = to("-->", lt + 4) + 3
    else if (s.startsWith("<?", lt)) i = to("?>", lt + 2) + 2
    else if (s.startsWith("<![CDATA[", lt)) {
      const end = to("]]>", lt + 9)
      if (!top) bad()
      if (top.reads) out.push(esc(s.slice(lt + 9, end)))
      i = end + 3
    } else if (s.startsWith("<!", lt)) no("it brings its own DOCTYPE, which an e-invoice does not need")
    else if (s[lt + 1] === "/") {
      const end = to(">", lt), name = s.slice(lt + 2, end).trimEnd()
      if (!top || top.name !== name) bad()
      stack.pop()
      if (top.reads) out.push(`</${local(name)}>`)
      i = end + 1
    } else {
      const m = take(NAME, lt + 1)
      if (!m) bad()
      const name = m[0], n = local(name), attrs = new Map()
      i = NAME.lastIndex
      for (let a = take(ATTR, i); a; a = take(ATTR, i)) {
        if (attrs.has(a[1])) bad()
        attrs.set(a[1], a[2] ?? a[3])
        i = ATTR.lastIndex
      }
      const end = take(END, i)
      if (!end) bad()
      i = END.lastIndex
      if (!top && (roots += 1) > 1) bad()
      const from = top ? top.reads : READS
      const reads = from && Object.hasOwn(from, n) ? from[n] : null
      if (reads && top) {
        if (top.seen.has(n) && !MANY.has(n)) no(`${n} stands twice in ${local(top.name)}`)
        top.seen.add(n)
      }
      const open = () => out.push(`<${n}${[...attrs].map(([k, v]) => ` ${k}="${v.replace(/"/g, "&quot;").replace(/>/g, "&gt;")}"`).join("")}>`)
      if (end[1]) { if (reads && reads !== LEAF) { open(); out.push(`</${n}>`) } } // <a/> is <a></a>; an empty value is no value
      else if (stack.length > 99) no("it is nested more than 100 elements deep, far more than an invoice needs")
      else { stack.push({ name, reads, seen: new Set() }); if (reads) open() }
    }
  }
  if (stack.length) bad()
  return out.join("")
}

function ubl(xml) {
  const s = onlyWhatIsRead(xml)
  const seller = block(s, "AccountingSupplierParty"), buyer = block(s, "AccountingCustomerParty"), total = block(s, "LegalMonetaryTotal")
  const head = s.slice(0, s.search(new RegExp(`<${tag("AccountingSupplierParty")}`)) >>> 0)
  return {
    syntax: "UBL",
    number: first(head, "ID"),
    issued: day(first(head, "IssueDate")),
    due: day(first(head, "DueDate") || first(s, "DueDate")),
    seller: first(seller, "RegistrationName") || first(block(seller, "PartyName"), "Name"),
    sellerVat: first(block(seller, "PartyTaxScheme"), "CompanyID"),
    buyer: first(buyer, "RegistrationName") || first(block(buyer, "PartyName"), "Name"),
    currency: first(head, "DocumentCurrencyCode"),
    net: num(first(total, "TaxExclusiveAmount")),
    tax: num(first(block(s, "TaxTotal"), "TaxAmount")),
    gross: num(first(total, "TaxInclusiveAmount")),
    payable: num(first(total, "PayableAmount")),
    iban: first(block(s, "PayeeFinancialAccount"), "ID"),
    lines: count(s, "InvoiceLine") + count(s, "CreditNoteLine"),
  }
}

function cii(xml) {
  const s = onlyWhatIsRead(xml)
  const doc = block(s, "ExchangedDocument"), agree = block(s, "ApplicableHeaderTradeAgreement"), settle = block(s, "ApplicableHeaderTradeSettlement")
  const seller = block(agree, "SellerTradeParty"), buyer = block(agree, "BuyerTradeParty"), sum = block(settle, "SpecifiedTradeSettlementHeaderMonetarySummation")
  const vat = seller.match(new RegExp(`<${tag("ID")}\\s[^>]*schemeID="VA"[^>]*>([^<]*)<`))
  return {
    syntax: "CII",
    profile: first(block(s, "GuidelineSpecifiedDocumentContextParameter"), "ID"),
    number: first(doc, "ID"),
    issued: day(first(block(doc, "IssueDateTime"), "DateTimeString")),
    due: day(first(block(settle, "DueDateDateTime"), "DateTimeString")),
    seller: first(seller, "Name"),
    sellerVat: vat ? vat[1].trim() : null,
    buyer: first(buyer, "Name"),
    currency: first(settle, "InvoiceCurrencyCode"),
    net: num(first(sum, "TaxBasisTotalAmount")),
    tax: num(first(sum, "TaxTotalAmount")),
    gross: num(first(sum, "GrandTotalAmount")),
    payable: num(first(sum, "DuePayableAmount")),
    iban: first(settle, "IBANID"),
    lines: count(s, "IncludedSupplyChainTradeLineItem"),
  }
}

if (process.exitCode !== 2) {
  const files = fs.readdirSync(dir).filter((f) => /\.(xml|pdf)$/i.test(f)).sort()
  const must = ["number", "issued", "seller", "buyer", "currency", "net", "tax", "gross", "payable"]
  const rows = []
  const t0 = process.hrtime.bigint()
  // the files are read in a second process, so a file that hangs or fills the memory ends that process and not the run
  for await (const f of asked()) {
    let r
    const isPdf = /\.pdf$/i.test(f)
    try {
      const size = fs.statSync(path.join(dir, f)).size
      if (size > MAX_FILE) r = { syntax: null, why: `not read: the file holds ${(size / 1048576).toFixed(1)} MB, more than the ${MAX_FILE / 1048576} MB this script reads` }
      else if (isPdf) {
        // a ZUGFeRD or Factur-X PDF: take the CII invoice out of it, then read it like any CII file
        const got = invoiceFromPdf(fs.readFileSync(path.join(dir, f)))
        // XML reads a line end written as CR LF or CR as one LF (XML 1.0, section 2.11), so a name broken over two lines reads the same
        const s = got.xml ? got.xml.toString("utf8").replace(/^﻿/, "").replace(/\r\n?/g, "\n") : ""
        r = got.xml ? cii(s) : { syntax: null }
        Object.assign(r, { from: "pdf", embedded: got.name ?? null, attachments: got.attachments, xmlSha256: got.xml ? crypto.createHash("sha256").update(got.xml).digest("hex") : null })
        if (got.why) r.why = got.why
      } else {
        const s = fs.readFileSync(path.join(dir, f), "utf8").replace(/\r\n?/g, "\n")
        // decided by the first element, not by the first 2000 characters: a long comment above it hid CII before
        const isCii = rootOf(s) === "CrossIndustryInvoice"
        r = isCii ? cii(s) : ubl(s)
      }
    } catch (e) {
      // a file that cannot be read becomes a row with its reason; it never ends the run for the files after it
      r = { syntax: null, why: `not read: ${e.message}` }
    }
    if (isPdf) r.from = "pdf"
    r.file = f
    r.missing = must.filter((k) => r[k] == null || r[k] === "")
    r.sumOk = r.net != null && r.tax != null && r.gross != null ? Math.abs(r.net + r.tax - r.gross) < 0.005 : null
    process.send(r)
  }
  rows.push(...(await guarded(new URL(import.meta.url), files, (f, why) => ({ syntax: null, why: `not read: ${why}`, ...(/\.pdf$/i.test(f) ? { from: "pdf" } : {}), file: f, missing: must, sumOk: null }))))
  const ms = Number(process.hrtime.bigint() - t0) / 1e6
  const full = rows.filter((r) => r.missing.length === 0)
  const sumChecked = rows.filter((r) => r.sumOk !== null)
  const summary = {
    files: rows.length,
    ubl: rows.filter((r) => r.syntax === "UBL").length,
    cii: rows.filter((r) => r.syntax === "CII").length,
    allNineFieldsRead: full.length,
    totalsChecked: sumChecked.length,
    totalsAddUp: sumChecked.filter((r) => r.sumOk).length,
    withIban: rows.filter((r) => r.iban).length,
    withDueDate: rows.filter((r) => r.due).length,
    pdf: rows.filter((r) => r.from === "pdf").length,
    pdfWithInvoice: rows.filter((r) => r.from === "pdf" && r.syntax).length,
    pdfWithoutInvoice: rows.filter((r) => r.from === "pdf" && !r.syntax).length,
    // MINIMUM and BASIC WL carry no invoice lines, so we count them apart
    minimumOrBasicWl: rows.filter((r) => /:(minimum|basicwl)$/i.test(r.profile || "")).length,
    msTotal: Math.round(ms * 10) / 10,
    msPerFile: rows.length ? Math.round((ms / rows.length) * 100) / 100 : null,
    modelCalls: 0,
  }
  console.log(JSON.stringify(summary, null, 1))
  for (const r of rows.filter((r) => r.missing.length || r.sumOk === false)) console.log("  gap:", r.file, "missing", r.missing.join(",") || "-", "| sum ok", r.sumOk, r.why ? `| ${r.why}` : "")
  for (const r of rows.slice(0, 3)) console.log("  e.g.", r.file, "|", r.number, "|", r.issued, "|", r.seller, "->", r.buyer, "|", r.net, "+", r.tax, "=", r.gross, r.currency, "| lines", r.lines)
  if (out) fs.writeFileSync(out, JSON.stringify({ summary, rows }, null, 1))
}
