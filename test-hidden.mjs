// Does the reader report the total that is in the invoice when an old one is left where a reader might take it by mistake?
// Two KoSIT samples, one UBL and one CII, get their total raised by 1,000 euros; each file leaves the old total in another place.
//   node test-hidden.mjs        (after node run.mjs, which downloads the samples; exit 0 only when every file reads right)
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { spawnSync } from "node:child_process"
import { fileURLToPath } from "node:url"

const here = path.dirname(fileURLToPath(import.meta.url))
const reader = path.resolve(process.argv[2] ?? path.join(here, "einvoice-read.mjs"))
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "einvoice-hidden-"))
const want = {}

for (const [syntax, file, tag, around] of [["ubl", "01.12a-INVOICE_ubl.xml", "cbc:TaxInclusiveAmount", "cac:LegalMonetaryTotal"], ["cii", "01.12a-INVOICE_uncefact.xml", "ram:GrandTotalAmount", "ram:ApplicableHeaderTradeSettlement"]]) {
  const xml = fs.readFileSync(path.join(here, "samples", file), "utf8").replace(/\r/g, "")
  const [whole, open, old, close] = xml.match(new RegExp(`(<${tag}[^>]*>)([^<]*)(</${tag}>)`))
  const [block] = xml.match(new RegExp(`<${around}>[\\s\\S]*?</${around}>`))
  const now = (Number(old) + 1000).toFixed(2), raised = `${open}${now}${close}`
  const put = (name, value, text) => { fs.writeFileSync(path.join(dir, `${syntax}-${name}.xml`), text); want[`${syntax}-${name}.xml`] = value }
  const swap = (t) => xml.replace(whole, () => t)
  put("as-it-stands", old, xml)
  put("raised", now, swap(raised))
  put("old-in-a-comment", now, swap(`<!-- ${whole} -->${raised}`))
  put("old-in-a-processing-instruction", now, swap(`<?old ${whole}?>${raised}`))
  put("old-in-cdata", now, swap(`<![CDATA[${whole}]]>${raised}`))
  put("raised-as-cdata", now, swap(`${open}<![CDATA[${now}]]>${close}`))
  put("old-in-a-block-of-its-own", now, swap(raised).replace(/<(?:cac:AccountingSupplierParty|ram:ApplicableHeaderTradeAgreement)>/, (m) => `<x:Old xmlns:x="urn:example:old">${block}</x:Old>${m}`))
  // no safe answer: these are refused with a reason
  put("both-totals", "refused", swap(`${whole}${raised}`))
  put("own-doctype", "refused", swap(`${open}&p;${close}`).replace(/^(<\?xml[^>]*\?>)?/, (h) => `${h}<!DOCTYPE x [<!ENTITY p "${now}">]>`))
  put("never-closed", "refused", swap(raised).replace(/<\/[A-Za-z]*:?(?:Invoice|CrossIndustryInvoice)>\s*$/, ""))
}

const out = path.join(dir, "out.json")
const run = spawnSync(process.execPath, [reader, dir, out], { encoding: "utf8" })
const rows = fs.existsSync(out) ? JSON.parse(fs.readFileSync(out, "utf8")).rows : []
if (!rows.length) console.log(`the reader wrote no rows: ${run.stderr.slice(0, 300)}`)
let wrong = 0
for (const [file, value] of Object.entries(want)) {
  const r = rows.find((x) => x.file === file) ?? {}, got = r.gross == null ? "refused" : r.gross.toFixed(2)
  const right = got === value && (got !== "refused" || Boolean(r.why))
  if (!right) wrong += 1
  console.log(`${file.padEnd(42)} ${got.padEnd(10)} ${right ? "right" : (got === value ? "WRONG, no reason given" : value === "refused" ? "WRONG, this file has no safe answer" : `WRONG, the invoice says ${value}`)}${r.why ? `  (${r.why})` : ""}`)
}
fs.rmSync(dir, { recursive: true, force: true })
console.log(wrong || !rows.length ? `HIDDEN TOTALS: ${wrong} of ${Object.keys(want).length} files read wrong` : `HIDDEN TOTALS: all ${Object.keys(want).length} files read right`)
process.exitCode = wrong || !rows.length ? 1 : 0
