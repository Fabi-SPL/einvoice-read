// One command: download the test invoices, read them, compare the result with ours.   node run.mjs
// Exit 0 only when every count and every one of the 648 values is the one we published.
import fs from "node:fs"
import path from "node:path"
import crypto from "node:crypto"
import { spawnSync } from "node:child_process"
import { fileURLToPath } from "node:url"

const here = path.dirname(fileURLToPath(import.meta.url))
const samples = path.join(here, "samples"), result = path.join(here, "result.json")
const step = (script, args, quiet) => spawnSync(process.execPath, [path.join(here, script), ...args], { stdio: ["ignore", quiet ? "ignore" : "inherit", "inherit"] }).status === 0
const FIELDS = ["file", "syntax", "number", "issued", "seller", "buyer", "currency", "net", "tax", "gross", "payable"]

function main() {
  if (Number(process.versions.node.split(".")[0]) < 18) return console.error(`Node 18 or newer is needed, this is ${process.version}`), 2
  console.log(`node     ${process.version} on ${process.platform} ${process.arch}`)
  if (!step("fetch-samples.mjs", [samples])) return console.error("NOT RUN: the test files are not complete"), 1
  if (!step("einvoice-read.mjs", [samples, result], true)) return console.error("NOT RUN: the reader stopped"), 1
  const { summary, rows } = JSON.parse(fs.readFileSync(result, "utf8"))
  const want = JSON.parse(fs.readFileSync(path.join(here, "expected.json"), "utf8"))
  const got = { ...summary, sha256OfValues: crypto.createHash("sha256").update(JSON.stringify(rows.map((r) => FIELDS.map((k) => r[k])))).digest("hex") }
  let off = 0
  for (const [k, v] of Object.entries(want)) {
    const same = got[k] === v
    if (!same) off += 1
    const show = (x) => (typeof x === "string" ? x.slice(0, 16) : x)
    console.log(`${k.padEnd(20)} ${String(show(got[k])).padEnd(18)} ${same ? "same" : `NOT THE SAME, ours is ${show(v)}`}`)
  }
  console.log(`read in              ${summary.msTotal} ms, all ${summary.files} files`)
  console.log(off ? `DIFFERENT: ${off} line(s) are not what we published` : "SAME: every count and every value is the one we published")
  return off ? 1 : 0
}
process.exitCode = main()
