// Checks how the reader handles a firm's own export, on a folder it builds from the KoSIT test invoices:
// month folders, files it must leave out and name, XML files in UTF-16 and ISO-8859-1, one that does not decode,
// an empty file, and one file read on its own.   usage: node test-own.mjs [reader.mjs]
// Exit 0 only when every line reads ok. The folder is built under the system's temp folder and removed after.
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { spawnSync } from "node:child_process"
import { fileURLToPath } from "node:url"

const here = path.dirname(fileURLToPath(import.meta.url))
const reader = path.resolve(process.argv[2] || path.join(here, "einvoice-read.mjs"))
const VALUES = ["syntax", "number", "issued", "seller", "buyer", "currency", "net", "tax", "gross", "payable"]
const samples = path.join(here, "samples")

function read(target) {
  const out = path.join(os.tmpdir(), `einvoice-own-${process.pid}-${Math.random().toString(36).slice(2)}.json`)
  const run = spawnSync(process.execPath, [reader, target, out], { encoding: "utf8" })
  if (run.status !== 0 || !fs.existsSync(out)) return { status: run.status, summary: {}, rows: [], err: (run.stderr || "").split("\n").find((l) => l.trim()) || "" }
  const got = JSON.parse(fs.readFileSync(out, "utf8"))
  fs.rmSync(out)
  return { status: 0, ...got }
}
const same = (a, b) => !!a && !!b && VALUES.every((k) => a[k] === b[k])
const differs = (a, b) => (!a ? "no row" : VALUES.filter((k) => a[k] !== b[k]).map((k) => `${k} ${JSON.stringify(a[k])} not ${JSON.stringify(b[k])}`).join("; "))

function main() {
  if (spawnSync(process.execPath, [path.join(here, "fetch-samples.mjs"), samples], { stdio: "ignore" }).status !== 0) return console.error("NOT RUN: the test files are not complete"), 1
  const base = read(samples)
  if (base.status !== 0) return console.error(`NOT RUN: the reader stopped on the plain test folder: ${base.err}`), 1
  const orig = new Map(base.rows.map((r) => [r.file, r]))
  const text = (f) => fs.readFileSync(path.join(samples, f), "utf8").replace(/^﻿/, "")
  const ubl = base.rows.find((r) => r.syntax === "UBL" && r.missing.length === 0)
  const cii = base.rows.find((r) => r.syntax === "CII" && r.missing.length === 0)
  // a sample whose seller or buyer has letters beyond ASCII and whose whole text fits ISO-8859-1
  const umlaut = base.rows.find((r) => /[^\x00-\x7f]/.test(`${r.seller}${r.buyer}`) && [...text(r.file)].every((c) => c.charCodeAt(0) <= 255))
  if (!ubl || !cii || !umlaut) return console.error("NOT RUN: the test folder has no UBL, CII or non-ASCII sample to build from"), 1

  const root = fs.mkdtempSync(path.join(os.tmpdir(), "einvoice-own-"))
  const put = (rel, bytes) => { fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true }); fs.writeFileSync(path.join(root, rel), bytes) }
  const declare = (s, enc) => `<?xml version="1.0" encoding="${enc}"?>` + s.replace(/^<\?xml[^>]*\?>/, "")
  const P = {
    ubl: `2026-11/${ubl.file}`,
    cii: `2026-12/Rechnungen/${cii.file}`,
    utf16: "2026-10/utf16.xml",
    latin1: "2026-12/latin1.xml",
    broken: "2026-10/declares-utf8-but-is-latin1.xml",
    empty: "leer.xml",
  }
  put(P.ubl, fs.readFileSync(path.join(samples, ubl.file)))
  put(P.cii, fs.readFileSync(path.join(samples, cii.file)))
  put(P.utf16, Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(declare(text(ubl.file), "UTF-16"), "utf16le")]))
  put(P.latin1, Buffer.from(declare(text(umlaut.file), "ISO-8859-1"), "latin1"))
  put(P.broken, Buffer.from(declare(text(umlaut.file), "UTF-8"), "latin1"))
  put(P.empty, Buffer.alloc(0))
  put("2026-11/Rechnung per Mail.eml", "From: buchhaltung@example.com\nSubject: Rechnung\n\n(attachment)\n")
  put("export.zip", Buffer.from([0x50, 0x4b, 0x03, 0x04]))

  const all = read(root)
  const one = read(path.join(root, P.ubl))
  fs.rmSync(root, { recursive: true, force: true })
  const row = new Map((all.rows || []).map((r) => [r.file, r]))
  const checks = [
    ["the reader ran on the folder", all.status === 0, all.err],
    ["every folder below is read: 6 XML files in 4 folders", all.summary.files === 6, `files ${all.summary.files}`],
    ["the 2 other files are left out and counted", all.summary.notXmlOrPdf === 2, `notXmlOrPdf ${all.summary.notXmlOrPdf}`],
    ["a UBL invoice in a month folder reads as the original", same(row.get(P.ubl), orig.get(ubl.file)), differs(row.get(P.ubl), orig.get(ubl.file))],
    ["a CII invoice two folders down reads as the original", same(row.get(P.cii), orig.get(cii.file)), differs(row.get(P.cii), orig.get(cii.file))],
    ["a UTF-16 file reads as the original", same(row.get(P.utf16), orig.get(ubl.file)), differs(row.get(P.utf16), orig.get(ubl.file))],
    [`an ISO-8859-1 file keeps its letters (${umlaut.seller})`, same(row.get(P.latin1), orig.get(umlaut.file)), differs(row.get(P.latin1), orig.get(umlaut.file))],
    ["a file that does not decode is named, not read with wrong letters", /does not decode/.test(row.get(P.broken)?.why || "") && row.get(P.broken)?.seller == null, `why ${JSON.stringify(row.get(P.broken)?.why)} seller ${JSON.stringify(row.get(P.broken)?.seller)}`],
    ["an empty file is named", row.get(P.empty)?.why === "the file is empty", `why ${JSON.stringify(row.get(P.empty)?.why)}`],
    ["one file on its own is read", one.status === 0 && one.summary.files === 1 && same(one.rows[0], orig.get(ubl.file)), one.status === 0 ? `files ${one.summary.files}` : one.err],
  ]
  for (const [what, ok, why] of checks) console.log(`${ok ? "ok    " : "NOT OK"} ${what}${ok ? "" : `: ${why}`}`)
  const bad = checks.filter((c) => !c[1]).length
  console.log(bad ? `\nOWN FOLDER: ${bad} of ${checks.length} checks did not hold` : `\nOWN FOLDER: all ${checks.length} checks hold`)
  return bad ? 1 : 0
}
process.exitCode = main()
