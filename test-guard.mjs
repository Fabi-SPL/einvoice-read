// Does one bad file leave the others alone? Six files made to keep the reader busy without end, or to fill its memory,
// stand in a folder in front of one good invoice. Each must get a row with its reason, and the good one must be read.
//   node test-guard.mjs        (after node run.mjs, which downloads the samples; takes about a minute, two files run into the time limit)
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import zlib from "node:zlib"
import { spawnSync } from "node:child_process"
import { fileURLToPath } from "node:url"

const here = path.dirname(fileURLToPath(import.meta.url))
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "einvoice-guard-")), out = path.join(dir, "out.json")
const pdf = (...parts) => Buffer.concat([Buffer.from("%PDF-1.7\n"), ...parts.map((p) => Buffer.from(p)), Buffer.from("\ntrailer << /Root 1 0 R >>\n%%EOF\n")])
const stream = (num, dict, data) => Buffer.concat([Buffer.from(`${num} 0 obj\n<< ${dict} /Length ${data.length} >>\nstream\n`), data, Buffer.from("\nendstream\nendobj\n")])
const nested = zlib.deflateSync(zlib.deflateSync(Buffer.from("<CrossIndustryInvoice>" + "<a>".repeat(5e6))))
const bad = {
  "1-list-of-ten-trillion.pdf": [pdf(stream(4, "/Type /ObjStm /N 10000000000000 /First 4 /Filter /FlateDecode", zlib.deflateSync(Buffer.from("5 0 << /A 1 >>")))), /no attachment/],
  "2-nested-in-a-pdf.pdf": [pdf("2 0 obj\n<< /Type /Filespec /UF (factur-x.xml) /EF << /F 3 0 R >> >>\nendobj\n", stream(3, "/Type /EmbeddedFile /Filter [/FlateDecode /FlateDecode]", nested)), /nested more than 100/],
  "3-nested.xml": [Buffer.from("<Invoice>" + "<a>".repeat(2e7)), /nested more than 100/],
  "4-never-closed.pdf": [pdf("1 0 obj<<\n".repeat(3e5)), /longer than 20 seconds/],
  "5-digits.pdf": [pdf("7".repeat(3e6)), /longer than 20 seconds/],
  // one very big piece of memory at once: this one ended the whole run while the reader was only a thread of it
  "6-long-name.pdf": [pdf(`2 0 obj\n<< /Type /Filespec /UF (${"A".repeat(6e7)}) /EF << /F 3 0 R >> >>\nendobj\n`, stream(3, "/Type /EmbeddedFile", Buffer.from("<a/>"))), /more than 512 MB/],
}
for (const [name, [bytes]] of Object.entries(bad)) fs.writeFileSync(path.join(dir, name), bytes)
fs.copyFileSync(path.join(here, "samples", "01.01a-INVOICE_ubl.xml"), path.join(dir, "7-good.xml"))
const run = spawnSync(process.execPath, [path.resolve(process.argv[2] ?? path.join(here, "einvoice-read.mjs")), dir, out], { encoding: "utf8", timeout: 180000 })
const rows = fs.existsSync(out) ? JSON.parse(fs.readFileSync(out, "utf8")).rows : []
let off = 0
for (const [name, [bytes, want]] of Object.entries(bad)) {
  const row = rows.find((r) => r.file === name), ok = Boolean(row && want.test(row.why || ""))
  if (!ok) off += 1
  console.log(name.padEnd(28), String(bytes.length).padStart(9), "bytes ", ok ? "right" : "WRONG", row ? row.why : "no row")
}
const good = rows.find((r) => r.file === "7-good.xml"), fine = Boolean(good && good.missing.length === 0 && good.sumOk)
if (!fine) off += 1
console.log("7-good.xml".padEnd(28), "".padStart(9), "      ", fine ? "right" : "WRONG", good ? `number ${good.number}` : "no row")
fs.rmSync(dir, { recursive: true, force: true })
console.log(off ? `BAD FILES: ${off} of 7 wrong, the reader ended with ${run.status ?? run.signal}` : "BAD FILES: all 7 files right")
process.exitCode = off ? 1 : 0
