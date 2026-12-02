/**
 * The printer's own status. With status reporting switched on (`Pps;1`, its power-on state),
 * a Badgy200 answers every USB read with a small binary frame:
 *
 *   00 00 00 10 | config | information | warning | error | 3 trailing bytes
 *
 * a 4-byte big-endian length (16) followed by four 32-bit big-endian flag words. The flag
 * values are those published in the Evolis SDK headers. Measured on a real Badgy200.
 *
 * `Pps;0`, which every print job sends first, switches this off — which is why the printer
 * looked mute after its first print.
 */
const { command } = require("./protocol.cjs");

const HEADER = Buffer.from([0x00, 0x00, 0x00, 0x10]);
const DEFAULT_TIMEOUT_MS = 600;

const INF = { RIBBON_LOW: 0x00080000, PRINTING: 0x00000080, BUSY: 0x00000001 };
const WAR = {
  FEEDER_EMPTY: 0x01000000,
  RIBBON_ENDED: 0x00080000,
  COVER_OPEN: 0x00020000,
  NO_RIBBON: 0x00010000,
  UNSUPPORTED_RIBBON: 0x00008000
};

const ERR = [
  [0x04000000, "ribbon", "ribbonError"],
  [0x00400000, "ribbon", "badRibbon"],
  [0x00200000, "ribbon", "ribbonEnded"],
  [0x08000000, "feeder", "feederError"],
  [0x02000000, "cover", "coverOpen"],
  [0x01000000, "card", "mechanical"]
];

/**
 * What stopped a card, from the error word. null when the word is clear.
 * `code` is the family shown to the user; `raw` is the precise cause.
 */
function describeError(errorWord) {
  if (!errorWord) return null;
  for (const [flag, code, raw] of ERR) if ((errorWord & flag) !== 0) return { code, raw };
  return { code: "unknown", raw: "error" };
}

/** @returns {{config:number, information:number, warning:number, error:number} | null} */
function parseStatusFrame(buf) {
  for (let at = buf.indexOf(HEADER); at >= 0; at = buf.indexOf(HEADER, at + 1)) {
    if (at + 20 > buf.length) return null;
    return {
      config: buf.readUInt32BE(at + 4),
      information: buf.readUInt32BE(at + 8),
      warning: buf.readUInt32BE(at + 12),
      error: buf.readUInt32BE(at + 16)
    };
  }
  return null;
}

const has = (word, flag) => (word & flag) !== 0;

/**
 * @returns {{ state: "ready"|"busy"|"feederEmpty"|"coverOpen"|"noRibbon"|"ribbonEnded"|"error",
 *             ribbonLow: boolean, blocking: boolean, words: object }}
 *   `blocking`: a card cannot be printed until someone acts on the printer.
 */
function describeStatus(words) {
  let state = "ready";
  if (has(words.warning, WAR.COVER_OPEN)) state = "coverOpen";
  else if (has(words.warning, WAR.NO_RIBBON) || has(words.warning, WAR.UNSUPPORTED_RIBBON)) state = "noRibbon";
  else if (has(words.warning, WAR.RIBBON_ENDED)) state = "ribbonEnded";
  else if (has(words.warning, WAR.FEEDER_EMPTY)) state = "feederEmpty";
  else if (words.error !== 0) state = "error";
  else if (has(words.information, INF.PRINTING) || has(words.information, INF.BUSY)) state = "busy";
  return {
    state,
    ribbonLow: has(words.information, INF.RIBBON_LOW),
    blocking: state !== "ready" && state !== "busy",
    words
  };
}

/**
 * Switches status reporting on and reads one status frame from an open transport.
 * Reporting is left on: a print job switches it off itself before sending a card.
 * @returns the described status, or null when the printer sends no status frame.
 */
async function readStatus(transport, { timeoutMs = DEFAULT_TIMEOUT_MS } = {}) {
  await transport.write(command("Pps;1"));
  const deadline = Date.now() + timeoutMs;
  let seen = Buffer.alloc(0);
  for (;;) {
    const left = deadline - Date.now();
    const chunk = await transport.read(Math.max(0, Math.min(left, 100)));
    if (chunk && chunk.length) {
      seen = Buffer.concat([seen, chunk]).subarray(-256);
      const words = parseStatusFrame(seen);
      if (words) return describeStatus(words);
    } else if (left > 0) {
      await new Promise((resolve) => setTimeout(resolve, Math.min(15, left)));
    }
    if (Date.now() >= deadline) return null;
  }
}

module.exports = { parseStatusFrame, describeStatus, describeError, readStatus };
