/**
 * Inverse of encoder.cjs: reads an Evolis command stream and rebuilds the card image.
 * Used by the virtual printer and by tests to prove what we send is what we meant.
 */
const { ESC, CR, CARD, PANEL_BYTES, unpack7, unpack1 } = require("./protocol.cjs");

const DOTS = CARD.DOTS_PER_LINE * CARD.LINES;
const MAX_HEADER = 256;

/** Portrait dye planes → landscape RGBA. */
function composeCard(planes, rotation) {
  const W = CARD.WIDTH;
  const H = CARD.HEIGHT;
  const PW = CARD.DOTS_PER_LINE;
  const cw = rotation !== "ccw";
  const out = new Uint8Array(W * H * 4);
  const { y, m, c, k } = planes;
  for (let sy = 0; sy < H; sy++) {
    for (let sx = 0; sx < W; sx++) {
      const dx = cw ? PW - 1 - sy : sy;
      const dy = cw ? sx : W - 1 - sx;
      const d = dy * PW + dx;
      const o = (sy * W + sx) * 4;
      if (k && k[d]) {
        out[o] = out[o + 1] = out[o + 2] = 0;
      } else {
        out[o] = 255 - Math.round(((c ? c[d] : 0) * 255) / 127);
        out[o + 1] = 255 - Math.round(((m ? m[d] : 0) * 255) / 127);
        out[o + 2] = 255 - Math.round(((y ? y[d] : 0) * 255) / 127);
      }
      out[o + 3] = 255;
    }
  }
  return out;
}

class StreamDecoder {
  constructor({ rotation = "cw" } = {}) {
    this.rotation = rotation;
    this._header = [];
    this._payload = null;
    this._payloadFill = 0;
    this._panel = null;
    this._expectCr = false;
    this._planes = {};
    this._commands = [];
  }

  /** @returns {Array<object>} events: command | panel | card */
  push(chunk) {
    const events = [];
    let i = 0;
    while (i < chunk.length) {
      if (this._payload) {
        const n = Math.min(chunk.length - i, this._payload.length - this._payloadFill);
        chunk.copy(this._payload, this._payloadFill, i, i + n);
        this._payloadFill += n;
        i += n;
        if (this._payloadFill === this._payload.length) {
          this._finishPanel(events);
        }
        continue;
      }
      const byte = chunk[i++];
      if (this._expectCr) {
        this._expectCr = false;
        if (byte === CR) continue;
      }
      if (byte === ESC && this._header.length === 0) continue;
      if (byte === CR) {
        const text = Buffer.from(this._header).toString("latin1");
        this._header = [];
        if (text) this._finishCommand(text, events);
        continue;
      }
      this._header.push(byte);
      if (byte === 0x3b /* ; */ && this._header.length >= 5) {
        const text = Buffer.from(this._header).toString("latin1");
        const match = /^Db;([a-z]);(\d+);$/.exec(text);
        if (match) {
          const levels = Number(match[2]);
          this._panel = { name: match[1], levels };
          this._payload = Buffer.alloc(levels === 2 ? PANEL_BYTES.MONO : PANEL_BYTES.COLOR);
          this._payloadFill = 0;
          this._header = [];
        }
      }
      if (this._header.length > MAX_HEADER) {
        throw new Error("Simulator: command header too long (stream out of sync).");
      }
    }
    return events;
  }

  _finishPanel(events) {
    const { name, levels } = this._panel;
    const data = this._payload;
    this._payload = null;
    this._panel = null;
    this._expectCr = true;
    this._planes[name] = levels === 2 ? unpack1(data, DOTS) : unpack7(data, DOTS);
    this._commands.push(`Db;${name};${levels}`);
    events.push({ type: "panel", name, levels, data });
  }

  _finishCommand(text, events) {
    this._commands.push(text);
    events.push({ type: "command", text });
    if (text === "Ss") {
      this._planes = {};
    } else if (text === "Se") {
      events.push({
        type: "card",
        rgba: composeCard(this._planes, this.rotation),
        commands: this._commands
      });
      this._planes = {};
      this._commands = [];
    }
  }
}

/** Decodes a stream holding one card side. */
function decodeFace(bytes, rotation = "cw") {
  const card = new StreamDecoder({ rotation }).push(bytes).find((e) => e.type === "card");
  if (!card) throw new Error("Simulator: no complete card in the stream.");
  return { commands: card.commands, rgba: card.rgba };
}

module.exports = { StreamDecoder, decodeFace, composeCard };
