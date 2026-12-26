// One command: download the test invoices, read them, compare the result with ours.   node run.mjs
// Two sets: the 72 XRechnung XML files of the KoSIT test suite, and 131 files of the ZUGFeRD corpus (105 PDFs, 26 XML).
// Exit 0 only when every count and every value of both sets is the one we published and the own folder check (test-own.mjs) holds.
import fs from "node:fs"
import path from "node:path"
import crypto from "node:crypto"
import { spawnSync } from "node:child_process"
import { fileURLToPath } from "node:url"
import { invoiceFromPdf } from "./pdf.mjs"

const here = path.dirname(fileURLToPath(import.meta.url))
const step = (script, args, quiet) => spawnSync(process.execPath, [path.join(here, script), ...args], { stdio: ["ignore", quiet ? "ignore" : "inherit", "inherit"] }).status === 0
const sha = (b) => crypto.createHash("sha256").update(b).digest("hex")
const FIELDS = ["file", "syntax", "number", "issued", "seller", "buyer", "currency", "net", "tax", "gross", "payable"]
const SETS = [
  { name: "XRechnung, XML", list: "samples.json", folder: "samples", result: "result.json", expected: "expected.json" },
  { name: "ZUGFeRD and Factur-X, PDF", list: "samples-pdf.json", folder: "samples-pdf", result: "result-pdf.json", expected: "expected-pdf.json" },
]

function runSet(set) {
  console.log(`\n${set.name}`)
  const folder = path.join(here, set.folder), result = path.join(here, set.result)
  if (!step("fetch-samples.mjs", [folder, path.join(here, set.list)])) return console.error("NOT RUN: the test files are not complete"), 1
  if (!step("einvoice-read.mjs", [folder, result], true)) return console.error("NOT RUN: the reader stopped"), 1
  const { summary, rows } = JSON.parse(fs.readFileSync(result, "utf8"))
  const got = { ...summary, sha256OfValues: sha(JSON.stringify(rows.map((r) => FIELDS.map((k) => r[k])))) }
  // the corpus also publishes the invoice of 26 PDFs as <name>.cii.xml: we compare the XML we take out of the PDF
  // with it (line ends made equal) and the nine values read from both
  const byFile = new Map(rows.map((r) => [r.file, r]))
  const pairs = rows.filter((r) => r.from === "pdf" && byFile.has(r.file.replace(/\.pdf$/i, ".cii.xml")))
  if (pairs.length) {
    const flat = (b) => b.toString("utf8").replace(/\r\n?/g, "\n")
    got.pdfPairs = pairs.length
    got.pairsSameXml = pairs.filter((r) => {
      const x = invoiceFromPdf(fs.readFileSync(path.join(folder, r.file))).xml
      return x && flat(x) === flat(fs.readFileSync(path.join(folder, r.file.replace(/\.pdf$/i, ".cii.xml"))))
    }).length
    got.pairsSameValues = pairs.filter((r) => { const p = byFile.get(r.file.replace(/\.pdf$/i, ".cii.xml")); return FIELDS.slice(2).every((k) => r[k] === p[k]) }).length
  }
  fs.writeFileSync(result.replace(/\.json$/, "-measured.json"), JSON.stringify(got, null, 1) + "\n")
  const want = JSON.parse(fs.readFileSync(path.join(here, set.expected), "utf8"))
  let off = 0
  for (const [k, v] of Object.entries(want)) {
    const same = got[k] === v
    if (!same) off += 1
    const show = (x) => (typeof x === "string" ? x.slice(0, 16) : x)
    console.log(`${k.padEnd(20)} ${String(show(got[k])).padEnd(18)} ${same ? "same" : `NOT THE SAME, ours is ${show(v)}`}`)
  }
  console.log(`read in              ${summary.msTotal} ms, all ${summary.files} files`)
  return off
}

function main() {
  if (Number(process.versions.node.split(".")[0]) < 18) return console.error(`Node 18 or newer is needed, this is ${process.version}`), 2
  console.log(`node     ${process.version} on ${process.platform} ${process.arch}`)
  let off = 0
  for (const set of SETS) off += runSet(set)
  // a firm's own export: month folders, files left out, declared encodings, one file (test-own.mjs builds it from the KoSIT samples)
  console.log("\nOwn export folder")
  if (!step("test-own.mjs", [])) off += 1
  console.log(off ? `\nDIFFERENT: ${off} line(s) are not what we published` : "\nSAME: every count and every value is the one we published")
  return off ? 1 : 0
}
process.exitCode = main()
