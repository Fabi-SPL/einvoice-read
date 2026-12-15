// Reads German e-invoices (XRechnung: UBL or CII syntax, and ZUGFeRD or Factur-X PDFs with CII inside) with plain code.
// No model, no XML library, no PDF library.
// usage: node einvoice-read.mjs <folder with .xml and .pdf, read with every folder below it, or one such file> [out.json]
import fs from "node:fs"
import path from "node:path"
import crypto from "node:crypto"
import { invoiceFromPdf, rootOf } from "./pdf.mjs"

const arg = process.argv[2]
const out = process.argv[3]
let dir = arg, only = null
if (!arg) { console.error("usage: node einvoice-read.mjs <folder or file> [out.json]"); process.exitCode = 2 }
else if (!fs.existsSync(arg)) { console.error(`folder or file not found: ${arg}`); process.exitCode = 2 }
else if (fs.statSync(arg).isFile()) { dir = path.dirname(arg); only = path.basename(arg) }

const tag = (n) => `(?:[A-Za-z0-9_.-]+:)?${n}`
// XML writes & as &amp; and may write any character by its number; a value is only read once those are turned back
const ENT = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" }
const plain = (v) => v.replace(/&(?:#x([0-9a-fA-F]+)|#([0-9]+)|(amp|lt|gt|quot|apos));/g, (_, h, d, e) => (e ? ENT[e] : String.fromCodePoint(h ? parseInt(h, 16) : Number(d))))
const first = (s, n) => { const m = s.match(new RegExp(`<${tag(n)}(?:\\s[^>]*)?>([^<]*)</${tag(n)}>`)); return m ? plain(m[1].trim()) : null }
const block = (s, n) => { const m = s.match(new RegExp(`<${tag(n)}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag(n)}>`)); return m ? m[1] : "" }
const count = (s, n) => (s.match(new RegExp(`<${tag(n)}(?:\\s[^>]*)?>`, "g")) || []).length
const num = (v) => (v == null || v === "" ? null : Number(v))
const day = (v) => { if (!v) return null; const d = v.replace(/\D/g, ""); return d.length === 8 ? `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}` : v.slice(0, 10) }

// an XML file may declare its own encoding (XML 1.0, section 4.3.3): read UTF-16 and any declared label, and name a file that does not decode instead of reading wrong letters
function decodeXml(b) {
  if (!b.length) return { why: "the file is empty" }
  const label = (b[0] === 0xff && b[1] === 0xfe) || (b[0] === 0x3c && b[1] === 0) ? "utf-16le" : (b[0] === 0xfe && b[1] === 0xff) || (b[0] === 0 && b[1] === 0x3c) ? "utf-16be" : (b.subarray(0, 200).toString("latin1").match(/^(?:\xEF\xBB\xBF)?<\?xml[^>]*encoding=["']([^"']+)/) || [])[1] || "utf-8"
  try { return { s: new TextDecoder(label, { fatal: true }).decode(b) } } catch { return { why: `the file does not decode as ${label}, the encoding it declares or UTF-8` } }
}

function ubl(s) {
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

function cii(s) {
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
  // a firm's export often sorts invoices into month folders: read every folder below, and name each file that is not .xml or .pdf
  const walk = (rel) => fs.readdirSync(path.join(dir, rel), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.posix.join(rel, e.name)) : e.isFile() ? [path.posix.join(rel, e.name)] : []))
  const all = only ? [only] : walk("").sort()
  const files = all.filter((f) => /\.(xml|pdf)$/i.test(f)), skipped = all.filter((f) => !/\.(xml|pdf)$/i.test(f))
  const must = ["number", "issued", "seller", "buyer", "currency", "net", "tax", "gross", "payable"]
  const rows = []
  const t0 = process.hrtime.bigint()
  for (const f of files) {
    let r
    if (/\.pdf$/i.test(f)) {
      // a ZUGFeRD or Factur-X PDF: take the CII invoice out of it, then read it like any CII file
      const got = invoiceFromPdf(fs.readFileSync(path.join(dir, f)))
      // XML reads a line end written as CR LF or CR as one LF (XML 1.0, section 2.11), so a name broken over two lines reads the same
      const s = got.xml ? got.xml.toString("utf8").replace(/^﻿/, "").replace(/\r\n?/g, "\n") : ""
      r = got.xml ? cii(s) : { syntax: null }
      Object.assign(r, { from: "pdf", embedded: got.name ?? null, attachments: got.attachments, xmlSha256: got.xml ? crypto.createHash("sha256").update(got.xml).digest("hex") : null })
      if (got.why) r.why = got.why
    } else {
      const got = decodeXml(fs.readFileSync(path.join(dir, f)))
      const s = got.why ? "" : got.s.replace(/\r\n?/g, "\n")
      // decided by the first element, not by the first 2000 characters: a long comment above it hid CII before
      r = got.why ? { syntax: null, why: got.why } : rootOf(s) === "CrossIndustryInvoice" ? cii(s) : ubl(s)
    }
    r.file = f
    r.missing = must.filter((k) => r[k] == null || r[k] === "")
    r.sumOk = r.net != null && r.tax != null && r.gross != null ? Math.abs(r.net + r.tax - r.gross) < 0.005 : null
    rows.push(r)
  }
  const ms = Number(process.hrtime.bigint() - t0) / 1e6
  const full = rows.filter((r) => r.missing.length === 0)
  const sumChecked = rows.filter((r) => r.sumOk !== null)
  const summary = {
    files: rows.length,
    notXmlOrPdf: skipped.length,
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
  for (const r of rows.filter((r) => r.syntax).slice(0, 3)) console.log("  e.g.", r.file, "|", r.number, "|", r.issued, "|", r.seller, "->", r.buyer, "|", r.net, "+", r.tax, "=", r.gross, r.currency, "| lines", r.lines)
  if (!files.length) console.log(`  found no .xml or .pdf in ${arg}`)
  const ext = {}
  for (const f of skipped) ext[path.extname(f).toLowerCase() || "no extension"] = (ext[path.extname(f).toLowerCase() || "no extension"] || 0) + 1
  if (skipped.length) console.log(`  not read: ${skipped.length} file(s) that are not .xml or .pdf (${Object.entries(ext).map(([x, n]) => `${x} ${n}`).join(", ")})`)
  if (out) fs.writeFileSync(out, JSON.stringify({ summary, rows }, null, 1))
}
