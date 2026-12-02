/**
 * Virtual printer: speaks enough of the Evolis language to rehearse a print without hardware.
 * Every completed card is decoded back to an image and handed to `onVirtualCard`.
 */
const { StreamDecoder } = require("../simulator.cjs");

const QUERY_REPLIES = {
  Rtp: "Virtual Badgy200",
  Rsn: "VIRTUAL0001",
  Rfv: "0000",
  Rr: "YMCKO",
  "Rco;l": "100"
};

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * @param {{ onVirtualCard?: (rgba: Uint8Array) => void|Promise<void>, rotation?: "cw"|"ccw", cardDelayMs?: number }} ctx
 */
function createVirtualTransport(ctx = {}) {
  let open = false;
  let decoder = null;
  let rx = [];
  let delay = 0;

  return {
    async open() {
      open = true;
      decoder = new StreamDecoder({ rotation: ctx.rotation || "cw" });
      rx = [];
    },
    async write(buf) {
      if (!open) throw new Error("Virtual printer is not open.");
      for (const ev of decoder.push(buf)) {
        if (ev.type === "command") {
          rx.push(Buffer.from((QUERY_REPLIES[ev.text] ?? "OK") + "\0", "latin1"));
          if (ev.text === "Se") delay += ctx.cardDelayMs || 0;
        } else if (ev.type === "panel") {
          rx.push(Buffer.from("OK\0", "latin1"));
        } else if (ev.type === "card" && ctx.onVirtualCard) {
          await ctx.onVirtualCard(ev.rgba);
        }
      }
    },
    async read(timeoutMs) {
      if (rx.length === 0) {
        await sleep(Math.max(0, timeoutMs));
        if (rx.length === 0) return Buffer.alloc(0);
      }
      if (delay > 0) {
        const wait = delay;
        delay = 0;
        await sleep(wait);
      }
      const out = Buffer.concat(rx);
      rx = [];
      return out;
    },
    async close() {
      open = false;
    }
  };
}

module.exports = { createVirtualTransport, QUERY_REPLIES };
