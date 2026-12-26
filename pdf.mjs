// Takes the invoice XML out of a ZUGFeRD or Factur-X PDF with plain code. No PDF library, nothing to install.
// A ZUGFeRD 2 or Factur-X PDF is a PDF/A-3 file with the invoice attached as factur-x.xml (or zugferd-invoice.xml,
// or xrechnung.xml). We find the attachments, unpack the one with that name and check that it is a CII invoice.
import zlib from "node:zlib"

const NAMES = ["factur-x.xml", "zugferd-invoice.xml", "xrechnung.xml"]

// index just after the literal string that opens at s[i] === "("
function stringEnd(s, i) {
  let depth = 0
  for (; i < s.length; i += 1) {
    if (s[i] === "\\") i += 1
    else if (s[i] === "(") depth += 1
    else if (s[i] === ")" && (depth -= 1) === 0) return i + 1
  }
  return s.length
}

// index just after the dictionary that opens at s[i] === "<<", or -1
function dictEnd(s, i) {
  let depth = 0
  while (i < s.length) {
    const c = s[i]
    if (c === "(") i = stringEnd(s, i)
    else if (c === "<" && s[i + 1] === "<") { depth += 1; i += 2 }
    else if (c === "<") { const e = s.indexOf(">", i); i = e < 0 ? s.length : e + 1 }
    else if (c === ">" && s[i + 1] === ">") { depth -= 1; i += 2; if (depth === 0) return i }
    else i += 1
  }
  return -1
}

// a PDF string, literal (...) or hex <...>, as text; UTF-16 with its byte order mark is read as such
function text(t) {
  const bytes = []
  if (t[0] === "<") {
    const h = t.slice(1, -1).replace(/\s/g, "")
    for (let i = 0; i < h.length; i += 2) bytes.push(parseInt(h[i] + (h[i + 1] || "0"), 16))
  } else {
    const b = t.slice(1, -1), esc = { n: 10, r: 13, t: 9, b: 8, f: 12 }
    for (let i = 0; i < b.length; i += 1) {
      if (b[i] !== "\\") { bytes.push(b.charCodeAt(i) & 255); continue }
      i += 1
      const c = b[i]
      if (c in esc) bytes.push(esc[c])
      else if (/[0-7]/.test(c)) { let o = c; while (o.length < 3 && /[0-7]/.test(b[i + 1] || "")) { i += 1; o += b[i] } bytes.push(parseInt(o, 8) & 255) }
      else if (c === "\r") { if (b[i + 1] === "\n") i += 1 }
      else if (c !== "\n" && c !== undefined) bytes.push(c.charCodeAt(0) & 255)
    }
  }
  const buf = Buffer.from(bytes)
  if (buf[0] === 0xfe && buf[1] === 0xff) { let o = ""; for (let i = 2; i + 1 < buf.length; i += 2) o += String.fromCharCode((buf[i] << 8) | buf[i + 1]); return o }
  if (buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf) return buf.subarray(3).toString("utf8")
  return buf.toString("latin1")
}

// the string a key holds at the top of a dictionary, e.g. /UF (factur-x.xml)
function stringOf(d, key) {
  const m = new RegExp(`/${key}(?![A-Za-z0-9#])\\s*`).exec(d)
  if (!m) return null
  const i = m.index + m[0].length
  if (d[i] === "(") return text(d.slice(i, stringEnd(d, i)))
  if (d[i] === "<" && d[i + 1] !== "<") return text(d.slice(i, d.indexOf(">", i) + 1))
  return null
}

// How far one PDF may unpack. The biggest stream this script opens in the 105 sample PDFs unpacks to 1.3 MB, and an
// invoice is kilobytes. Without a cap, a 905 byte PDF packed twice made the reader hold 1 GB, and an attachment that unpacks past
// 512 MB stopped the whole folder.
export const MAX_STREAM = 16 * 1048576
export const MAX_UNPACKED = 64 * 1048576
const TOO_BIG = `it unpacks to more than ${MAX_STREAM / 1048576} MB in one stream or ${MAX_UNPACKED / 1048576} MB in all, far more than an invoice needs`

// budget: { left } bytes this PDF may still unpack; set budget.over when a stream hits the cap
function unpack(dict, raw, budget) {
  const f = (dict.match(/\/Filter\s*(\[[^\]]*\]|\/[A-Za-z0-9]+)/) || [])[1] || ""
  let b = raw
  for (const x of f.match(/\/[A-Za-z0-9]+/g) || []) {
    if (x === "/FlateDecode" || x === "/Fl") {
      const cap = Math.min(MAX_STREAM, budget.left)
      try {
        if (cap < 1) throw Object.assign(new RangeError("nothing left to unpack"), { code: "ERR_BUFFER_TOO_LARGE" })
        b = zlib.inflateSync(b, { finishFlush: zlib.constants.Z_SYNC_FLUSH, maxOutputLength: cap })
      } catch (e) {
        if (e.code !== "ERR_BUFFER_TOO_LARGE") throw e
        budget.over = TOO_BIG
        throw new Error(TOO_BIG)
      }
      budget.left -= b.length
    } else throw new Error(`the attachment is packed with ${x.slice(1)}, which this script does not unpack`)
  }
  return b
}

// every object of the file: its dictionary and, for a stream, where its bytes are
function objects(s, budget) {
  const objs = new Map()
  const re = /(\d+)\s+(\d+)\s+obj\b/g
  let m
  while ((m = re.exec(s))) {
    let i = m.index + m[0].length
    while (/\s/.test(s[i] || "")) i += 1
    if (!(s[i] === "<" && s[i + 1] === "<")) continue
    const e = dictEnd(s, i)
    if (e < 0) continue
    const o = { dict: s.slice(i, e) }
    re.lastIndex = e
    const st = /^\s*stream(\r\n|\n|\r)/.exec(s.slice(e, e + 20))
    if (st) {
      const start = e + st[0].length
      // the length is a number in the dictionary or in an object of its own (/Length 3 0 R)
      const len = /\/Length(?![A-Za-z0-9])\s+(\d+)(?:\s+(\d+)\s+R)?/.exec(o.dict)
      let n = len && len[2] == null ? Number(len[1]) : NaN
      if (len && len[2] != null) { const v = new RegExp(`(?:^|\\D)${len[1]}\\s+${len[2]}\\s+obj\\s*(\\d+)\\s*endobj`).exec(s); if (v) n = Number(v[1]) }
      let end = -1
      if (Number.isFinite(n) && /^\s*endstream/.test(s.slice(start + n, start + n + 20))) end = start + n
      if (end < 0) {
        // no length we can trust: up to endstream, without the line end that stands before it
        const k = s.indexOf("endstream", start)
        end = k < 0 ? s.length : k
        if (s[end - 1] === "\n") end -= 1
        if (s[end - 1] === "\r") end -= 1
      }
      o.data = [start, end]
      re.lastIndex = end
    }
    objs.set(Number(m[1]), o)
  }
  // objects packed inside object streams (PDF 1.5 and newer): their dictionaries can hold the attachment list
  for (const o of [...objs.values()]) {
    if (!o.data || !/\/Type\s*\/ObjStm/.test(o.dict)) continue
    let t
    try { t = unpack(o.dict, Buffer.from(s.slice(o.data[0], o.data[1]), "latin1"), budget).toString("latin1") } catch { continue }
    const first = Number((o.dict.match(/\/First\s+(\d+)/) || [])[1])
    const n = Number((o.dict.match(/\/N\s+(\d+)/) || [])[1])
    const head = t.slice(0, first).trim().split(/\s+/).map(Number)
    // /N is the file's own word for how many there are; the list itself says how many can be
    for (let k = 0; k < n && 2 * k + 1 < head.length; k += 1) {
      const num = head[2 * k], at = first + head[2 * k + 1]
      if (objs.has(num) || !Number.isFinite(at)) continue
      const i = t.indexOf("<<", at)
      if (i < 0 || t.slice(at, i).trim() !== "") continue
      const e = dictEnd(t, i)
      if (e > 0) objs.set(num, { dict: t.slice(i, e) })
    }
  }
  return objs
}

// the name of an XML document's first element, after its declaration, comments and doctype, however long they are
// (the official ZUGFeRD samples open with a licence comment of several thousand characters)
const OPEN = "<!\x2d\x2d", SHUT = "\x2d\x2d>"
export function rootOf(x) {
  let i = 0
  for (;;) {
    while (i < x.length && /[\s﻿]/.test(x[i])) i += 1
    if (x.startsWith("<?", i)) { const e = x.indexOf("?>", i); if (e < 0) return null; i = e + 2 }
    else if (x.startsWith(OPEN, i)) { const e = x.indexOf(SHUT, i + 4); if (e < 0) return null; i = e + 3 }
    else if (x.startsWith("<!", i)) { const e = x.indexOf(">", i); if (e < 0) return null; i = e + 1 }
    else break
  }
  const m = /^<(?:[A-Za-z0-9_.-]+:)?([A-Za-z0-9_.-]+)/.exec(x.slice(i, i + 300))
  return m ? m[1] : null
}

// { xml: Buffer, name, attachments } when a CII invoice is inside, else { why, attachments }
export function invoiceFromPdf(buf) {
  const s = buf.toString("latin1")
  if (!s.slice(0, 1024).includes("%PDF-")) return { why: "not a PDF", attachments: [] }
  if (/(?:trailer\s*<<|\/Type\s*\/XRef)[\s\S]{0,4000}?\/Encrypt(?![A-Za-z])/.test(s)) return { why: "the PDF is encrypted", attachments: [] }
  const budget = { left: MAX_UNPACKED, over: null }
  const objs = objects(s, budget)
  const files = []
  for (const o of objs.values()) {
    const ef = /\/EF\s*<<([\s\S]*?)>>/.exec(o.dict)
    if (!ef) continue
    const ref = /\/(?:UF|F)\s+(\d+)\s+\d+\s+R/.exec(ef[1])
    if (!ref) continue
    const rest = o.dict.replace(ef[0], "")
    files.push({ name: stringOf(rest, "UF") || stringOf(rest, "F") || "", ref: Number(ref[1]) })
  }
  const attachments = [...new Set(files.map((f) => f.name))]
  const rank = (f) => { const k = NAMES.indexOf(f.name.toLowerCase()); return k < 0 ? NAMES.length : k }
  let tries = files.filter((f) => rank(f) < NAMES.length).sort((a, b) => rank(a) - rank(b))
  if (!tries.length) tries = files
  if (!files.length) for (const [num, o] of objs) if (o.data && /\/Type\s*\/EmbeddedFile/.test(o.dict)) tries.push({ name: "", ref: num })
  let old = null, broken = null
  for (const f of tries) {
    const o = objs.get(f.ref)
    if (!o || !o.data) continue
    let b
    try { b = unpack(o.dict, Buffer.from(s.slice(o.data[0], o.data[1]), "latin1"), budget) } catch (e) { broken = `${f.name || "an attachment"} cannot be unpacked: ${e.message}`; continue }
    const root = rootOf(b.toString("utf8"))
    if (root === "CrossIndustryInvoice") return { xml: b, name: f.name, attachments }
    if (root === "CrossIndustryDocument") old = `${f.name} is ZUGFeRD 1.0, which this script does not read`
  }
  if (old || broken) return { why: old || broken, attachments }
  if (budget.over) return { why: `not read: ${budget.over}`, attachments }
  return { why: files.length ? `none of its ${attachments.length} attachment(s) is a CII invoice` : "no invoice inside: the PDF has no attachment", attachments }
}
