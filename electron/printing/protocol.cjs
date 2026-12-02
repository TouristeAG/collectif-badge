/**
 * Evolis card-printer command language: framing and bit packing.
 * See docs/printing/evolis-protocol.md. No I/O here.
 */

const ESC = 0x1b;
const CR = 0x0d;

/** Card raster: 1016 × 648 px landscape, sent as 1016 lines of 648 dots (portrait). */
const CARD = Object.freeze({ WIDTH: 1016, HEIGHT: 648, DOTS_PER_LINE: 648, LINES: 1016 });
const DOTS = CARD.DOTS_PER_LINE * CARD.LINES;

/** Payload sizes: 7 bits per dot for Y/M/C, 1 bit per dot for K/O. */
const PANEL_BYTES = Object.freeze({ COLOR: Math.ceil((DOTS * 7) / 8), MONO: DOTS / 8 });

/** `ESC` + text + `CR`. */
function command(text) {
  return Buffer.concat([Buffer.from([ESC]), Buffer.from(text, "latin1"), Buffer.from([CR])]);
}

/** `ESC Db;<panel>;<levels>;` + raw data + `CR`. */
function panelCommand(panel, levels, data) {
  return Buffer.concat([
    Buffer.from([ESC]),
    Buffer.from(`Db;${panel};${levels};`, "latin1"),
    data,
    Buffer.from([CR])
  ]);
}

/** Packs 7-bit values (0..127) back to back, most significant bit first. */
function pack7(values) {
  const out = Buffer.alloc(Math.ceil((values.length * 7) / 8));
  let acc = 0;
  let bits = 0;
  let o = 0;
  for (let i = 0; i < values.length; i++) {
    acc = (acc << 7) | (values[i] & 0x7f);
    bits += 7;
    while (bits >= 8) {
      bits -= 8;
      out[o++] = (acc >> bits) & 0xff;
    }
    acc &= (1 << bits) - 1;
  }
  if (bits > 0) out[o] = (acc << (8 - bits)) & 0xff;
  return out;
}

function unpack7(data, count) {
  const out = new Uint8Array(count);
  let acc = 0;
  let bits = 0;
  let i = 0;
  for (let o = 0; o < count; o++) {
    while (bits < 7) {
      acc = (acc << 8) | (i < data.length ? data[i] : 0);
      i++;
      bits += 8;
    }
    bits -= 7;
    out[o] = (acc >> bits) & 0x7f;
    acc &= (1 << bits) - 1;
  }
  return out;
}

/** Packs 0/1 dots, 8 per byte, most significant bit first. */
function pack1(bitsIn) {
  const out = Buffer.alloc(Math.ceil(bitsIn.length / 8));
  for (let i = 0; i < bitsIn.length; i++) {
    if (bitsIn[i]) out[i >> 3] |= 0x80 >> (i & 7);
  }
  return out;
}

function unpack1(data, count) {
  const out = new Uint8Array(count);
  for (let i = 0; i < count; i++) {
    out[i] = (data[i >> 3] & (0x80 >> (i & 7))) !== 0 ? 1 : 0;
  }
  return out;
}

/** Printer replies are ASCII strings terminated by NUL. Returns complete replies and the unterminated tail. */
function parseReplies(chunk) {
  const replies = [];
  let start = 0;
  for (let i = 0; i < chunk.length; i++) {
    if (chunk[i] !== 0x00) continue;
    const text = chunk.subarray(start, i).toString("latin1").trim();
    if (text) replies.push(text);
    start = i + 1;
  }
  return { replies, rest: Buffer.from(chunk.subarray(start)) };
}

module.exports = {
  ESC,
  CR,
  CARD,
  PANEL_BYTES,
  command,
  panelCommand,
  pack7,
  unpack7,
  pack1,
  unpack1,
  parseReplies
};
