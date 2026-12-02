/**
 * Print diagnostics: one JSON-lines file per print session.
 * Never records image data or people's names — only command headers, sizes and raw printer replies.
 */
const fs = require("node:fs");
const path = require("node:path");

const MAX_LOGS = 20;
const LOG_RE = /^print-\d{8}-\d{6}(-\d+)?\.log$/;

function stamp(date) {
  const p = (n) => String(n).padStart(2, "0");
  return (
    `${date.getFullYear()}${p(date.getMonth() + 1)}${p(date.getDate())}` +
    `-${p(date.getHours())}${p(date.getMinutes())}${p(date.getSeconds())}`
  );
}

/** Describes bytes sent to the printer without their payload. */
function summariseWrite(buf) {
  const head = buf.subarray(0, 16).toString("latin1");
  const m = /^\x1bDb;([a-z]);(\d+);/.exec(head);
  if (m) return { panel: m[1], levels: Number(m[2]), bytes: buf.length };
  const commands = buf
    .toString("latin1")
    .split("\r")
    .map((s) => s.replace(/^\x1b/, ""))
    .filter(Boolean);
  return { commands };
}

function listSync(dir) {
  try {
    return fs
      .readdirSync(dir)
      .filter((n) => LOG_RE.test(n))
      .sort()
      .reverse()
      .map((n) => path.join(dir, n));
  } catch {
    return [];
  }
}

/** Newest first. */
async function listSessionLogs(dir) {
  return listSync(dir);
}

function prune(dir) {
  for (const old of listSync(dir).slice(MAX_LOGS)) {
    try {
      fs.unlinkSync(old);
    } catch {
      /* ignore */
    }
  }
}

function createSessionLog({ dir, appVersion, platform }) {
  let filePath = "";
  let open = true;
  try {
    fs.mkdirSync(dir, { recursive: true });
    const base = `print-${stamp(new Date())}`;
    filePath = path.join(dir, `${base}.log`);
    for (let n = 2; fs.existsSync(filePath); n++) filePath = path.join(dir, `${base}-${n}.log`);
    fs.writeFileSync(filePath, "");
  } catch {
    open = false;
  }

  function log(event, data = {}) {
    if (!open) return;
    try {
      fs.appendFileSync(filePath, JSON.stringify({ t: new Date().toISOString(), event, ...data }) + "\n");
    } catch {
      /* diagnostics must never break printing */
    }
  }

  log("session", { appVersion, platform, node: process.version, arch: process.arch });
  if (open) prune(dir);

  return {
    log,
    path: filePath,
    close() {
      open = false;
    }
  };
}

module.exports = { MAX_LOGS, createSessionLog, summariseWrite, listSessionLogs };
