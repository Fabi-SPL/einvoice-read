// Reads German e-invoices (XRechnung: UBL or CII syntax) with plain code. No model, no XML library.
// usage: node einvoice-read.mjs <folder with .xml> [out.json]
import fs from "node:fs"
import path from "node:path"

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
const num = (v) => (v == null || v === "" ? null : Number(v))
const day = (v) => { if (!v) return null; const d = v.replace(/\D/g, ""); return d.length === 8 ? `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}` : v.slice(0, 10) }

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
  const files = fs.readdirSync(dir).filter((f) => f.toLowerCase().endsWith(".xml")).sort()
  const must = ["number", "issued", "seller", "buyer", "currency", "net", "tax", "gross", "payable"]
  const rows = []
  const t0 = process.hrtime.bigint()
  for (const f of files) {
    const s = fs.readFileSync(path.join(dir, f), "utf8")
    const isCii = /CrossIndustryInvoice/.test(s.slice(0, 2000))
    const r = isCii ? cii(s) : ubl(s)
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
    ubl: rows.filter((r) => r.syntax === "UBL").length,
    cii: rows.filter((r) => r.syntax === "CII").length,
    allNineFieldsRead: full.length,
    totalsChecked: sumChecked.length,
    totalsAddUp: sumChecked.filter((r) => r.sumOk).length,
    withIban: rows.filter((r) => r.iban).length,
    withDueDate: rows.filter((r) => r.due).length,
    msTotal: Math.round(ms * 10) / 10,
    msPerFile: rows.length ? Math.round((ms / rows.length) * 100) / 100 : null,
    modelCalls: 0,
  }
  console.log(JSON.stringify(summary, null, 1))
  for (const r of rows.filter((r) => r.missing.length || r.sumOk === false)) console.log("  gap:", r.file, "missing", r.missing.join(",") || "-", "| sum ok", r.sumOk)
  for (const r of rows.slice(0, 3)) console.log("  e.g.", r.file, "|", r.number, "|", r.issued, "|", r.seller, "->", r.buyer, "|", r.net, "+", r.tax, "=", r.gross, r.currency, "| lines", r.lines)
  if (out) fs.writeFileSync(out, JSON.stringify({ summary, rows }, null, 1))
}
