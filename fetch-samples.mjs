// Downloads the 72 business cases of the KoSIT XRechnung test suite at one fixed commit and checks every file by its SHA-256.
// usage: node fetch-samples.mjs <folder>   (a file that is already there with the right hash is not fetched again)
import fs from "node:fs"
import path from "node:path"
import crypto from "node:crypto"

// a second argument names another list of the same shape, e.g. samples-pdf.json
const list = process.argv[3] ? path.resolve(process.argv[3]) : new URL("./samples.json", import.meta.url)
const { repo, commit, files } = JSON.parse(fs.readFileSync(list, "utf8"))
const sha = (b) => crypto.createHash("sha256").update(b).digest("hex")
const dir = process.argv[2]

async function get(p) {
  let why = ""
  for (let i = 0; i < 3; i += 1) {
    try {
      const r = await fetch(`https://raw.githubusercontent.com/${repo}/${commit}/${p.split("/").map(encodeURIComponent).join("/")}`, { signal: AbortSignal.timeout(60000) })
      if (r.ok) return { buf: Buffer.from(await r.arrayBuffer()) }
      why = `http ${r.status}`
    } catch (e) { why = String(e.cause?.code || e.name) }
    await new Promise((done) => setTimeout(done, 500 * (i + 1)))
  }
  return { why }
}

if (!dir) {
  console.error("usage: node fetch-samples.mjs <folder>")
  process.exitCode = 2
} else {
  fs.mkdirSync(dir, { recursive: true })
  const own = new Set(files.map((f) => path.basename(f.path)))
  const strange = fs.readdirSync(dir).filter((f) => !own.has(f))
  let fetched = 0, kept = 0, bad = 0
  if (strange.length) { console.error(`the folder holds ${strange.length} other file(s), for example ${strange[0]}; give an empty folder`); bad = strange.length }
  else {
    for (let i = 0; i < files.length; i += 8) {
      await Promise.all(files.slice(i, i + 8).map(async (f) => {
        const at = path.join(dir, path.basename(f.path))
        if (fs.existsSync(at) && sha(fs.readFileSync(at)) === f.sha256) { kept += 1; return }
        const { buf, why } = await get(f.path)
        if (!buf) { bad += 1; console.error(`not downloaded: ${f.path} (${why})`); return }
        if (sha(buf) !== f.sha256) { bad += 1; console.error(`not the file we measured: ${f.path}`); return }
        fs.writeFileSync(at, buf)
        fetched += 1
      }))
    }
  }
  console.log(`samples  ${fetched} downloaded, ${kept} already here, ${bad} failed, of ${files.length} (${repo} at ${commit.slice(0, 7)})`)
  if (bad) process.exitCode = 1
}
