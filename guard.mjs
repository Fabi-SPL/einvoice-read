// One bad file must not stop the files after it. A second process reads them one by one and sends each row back. When a file takes
// too long or needs too much memory, that process ends, the file gets a row with the reason, and a new process reads on.
// It is a process and not a thread: a thread that asks for one very big piece of memory at its limit takes the whole run with it.
import { fork } from "node:child_process"
import { on } from "node:events"
import { Worker } from "node:worker_threads"

// the slowest of the 203 test files takes well under a second
export const MAX_SECONDS = 20
export const MAX_MEMORY = 512
const SECOND = "EINVOICE_READ_SECOND_PROCESS"
const isSecond = process.env[SECOND] === "1"

// in the second process: the files, as the first one sends them; in the first process: none
export async function* asked() {
  if (!isSecond) return
  // the clock runs beside the reader, so it ends a busy process also when the first one is gone
  const clock = new Worker(`let t
    require("node:worker_threads").parentPort.on("message", (busy) => { clearTimeout(t); if (busy) t = setTimeout(() => process.kill(process.pid, "SIGKILL"), ${MAX_SECONDS * 1000}) })`, { eval: true })
  clock.unref()
  process.on("disconnect", () => process.exit())
  for await (const [file] of on(process, "message")) { clock.postMessage(true); yield file; clock.postMessage(false) }
}

export async function guarded(script, files, lost) {
  const rows = []
  let second = null, done
  const start = () => {
    second = fork(script, process.argv.slice(2), { env: { ...process.env, [SECOND]: "1" }, execArgv: [`--max-old-space-size=${MAX_MEMORY}`], stdio: ["ignore", "ignore", "ignore", "ipc"] })
    second.on("message", (row) => done({ row })).on("error", (error) => done({ error })).on("exit", (code, signal) => { second = null; done({ memory: code === 134 || signal === "SIGABRT" }) })
  }
  for (const f of files) {
    if (!second) start()
    const from = Date.now()
    const got = await new Promise((resolve) => { done = resolve; second.send(f, () => {}) })
    if (got.error) throw got.error
    rows.push(got.row ?? lost(f, got.memory ? `it needs more than ${MAX_MEMORY} MB of memory, far more than an invoice needs`
      : Date.now() - from >= MAX_SECONDS * 1000 ? `it took longer than ${MAX_SECONDS} seconds, far longer than an invoice needs` : "the reader stopped at this file"))
  }
  second?.kill()
  return rows
}
